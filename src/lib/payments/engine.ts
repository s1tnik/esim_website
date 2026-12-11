import { configuredShopTimeZone } from '@/lib/refund-claims/time';
import { earnOrderBonuses } from "@/lib/loyalty/ledger";
import { releaseOrderPromotions } from "@/lib/checkout/cancel";
import { randomUUID } from "node:crypto";
import type { PrismaClient, Prisma } from "@/generated/prisma/client";
import { CheckoutError } from "@/lib/checkout/orders";
import { orderAccessWhere, type BuyerAccess } from "@/lib/checkout/access";
import { PaymentError } from './config';
import { parsePayment, type Gateway, type PaymentState, type PaymentIntent } from './contracts';

export async function startPayment(
  db: PrismaClient,
  access: BuyerAccess,
  orderId: string,
  gateway: Gateway,
) {
  const attempt = await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Order" WHERE id = ${orderId}::uuid FOR UPDATE`;
    const order = await tx.order.findFirst({
      where: { id: orderId, channel: "WEBSITE", ...orderAccessWhere(access) },
      include: {
        items: { orderBy: { position: "asc" } },
        payments: { orderBy: { createdAt: "desc" } },
      },
    });
    if (!order) throw new CheckoutError("not_found");
    const now = new Date();
    const windowStart = new Date(Math.floor(now.getTime() / 60_000) * 60_000);
    const rateKey = `payment:${orderId}`;
    const previousRate = await tx.authRateLimit.findUnique({
      where: { key: rateKey },
    });
    const sameWindow =
      previousRate?.windowStart.getTime() === windowStart.getTime();
    if (sameWindow && previousRate.count >= 12)
      throw new CheckoutError("rate_limit");
    await tx.authRateLimit.upsert({
      where: { key: rateKey },
      create: {
        key: rateKey,
        count: 1,
        windowStart,
        expiresAt: new Date(windowStart.getTime() + 60_000),
      },
      update: {
        count: sameWindow ? { increment: 1 } : 1,
        windowStart,
        expiresAt: new Date(windowStart.getTime() + 60_000),
      },
    });

    if (order.status === "NEEDS_REVIEW") throw new PaymentError("needs_review");
    if (order.status === "CANCELED" || order.status === "REFUNDED")
      throw new PaymentError("canceled");
    if (!order.buyerEmailVerifiedAt) throw new CheckoutError("email_unverified");
    const existing = order.payments[0];
    if (!existing && await tx.plan.count({ where: { id: { in: order.items.map(item => item.planId) }, supplier: 'tsim', supplierActive: false, lastSyncedAt: { not: null } } })) {
      throw new CheckoutError('not_available');
    }
    if (existing) {
      if (existing.provider !== gateway.provider || existing.providerAccountId !== gateway.accountId || existing.testMode !== gateway.testMode || !existing.testMode || (existing.requestFormat && existing.requestFormat !== gateway.paymentFormat))
        throw new PaymentError("needs_review");
      if (
        !existing.providerPaymentId &&
        existing.createStartedAt &&
        Date.now() - existing.createStartedAt.getTime() > gateway.createReplayWindowMs
      ) {
        await tx.order.update({
          where: { id: orderId },
          data: { status: "NEEDS_REVIEW" },
        });
        return { needsReview: true as const };
      }
      return { payment: existing };
    }
    if (
      order.status !== "PENDING_PAYMENT" ||
      !order.buyerEmail ||
      order.currency !== "RUB" ||
      order.items.length === 0
    )
      throw new PaymentError("needs_review");
    if (order.expiresAt < new Date()) {
      await releaseOrderPromotions(tx, orderId);
      await tx.order.update({ where: { id: orderId }, data: { status: 'CANCELED' } });
      return { expired: true as const };
    }
    if (
      order.items.some(item => (item.cashPaidMinor ?? item.unitPriceMinor) <= 0) ||
      order.items.reduce((sum, item) => sum + (item.cashPaidMinor ?? item.unitPriceMinor), 0) !==
      order.totalMinor
    )
      throw new PaymentError("verification_failed");
    const id = randomUUID();
    if (!gateway.testMode) throw new PaymentError('not_configured');
    const intent: PaymentIntent = {
      version: 1, orderId: order.id, attemptId: id, amountMinor: order.totalMinor, currency: 'RUB',
      description: `eSIM: заказ ${order.id.slice(0, 8)}`, returnUrl: `${gateway.appOrigin}/orders/${order.id}`, email: order.buyerEmail,
      items: order.items.map(item => ({ id: item.id, title: item.planName, amountMinor: item.cashPaidMinor ?? item.unitPriceMinor, quantity: 1 })),
    };
    const prepared = gateway.preparePayment(intent);
    if (prepared.format !== gateway.paymentFormat) throw new PaymentError('invalid_response');
    const body = prepared.body;
    /* Old wire formats are exclusively the adapter's responsibility. */
    const payment = await tx.payment.create({
      data: {
        id,
        orderId,
        provider: gateway.provider,
        providerAccountId: gateway.accountId,
        requestFormat: prepared.format,
        intentSnapshot: intent as unknown as Prisma.InputJsonValue,
        idempotencyKey: randomUUID(),
        amountMinor: order.totalMinor,
        currency: "RUB",
        testMode: true,
        requestBody: body as unknown as Prisma.InputJsonValue,
        createStartedAt: new Date(),
      },
    });
    return { payment, fresh: true };
  });
  if ("expired" in attempt) throw new PaymentError("canceled");
  if ("needsReview" in attempt) throw new PaymentError("needs_review");
  const local = attempt.payment;
  if (local.status === "SUCCEEDED")
    return { status: local.status, confirmationUrl: null };
  if (!local.providerPaymentId && !('fresh' in attempt) && gateway.createReplayWindowMs <= 0) throw new PaymentError('needs_review');
  // A lost response is retried with the exact frozen request and the exact same provider key.
  const remote = parsePayment(local.providerPaymentId
    ? await gateway.getPayment(local.providerPaymentId)
    : await gateway.createPayment(
        local.requestBody as Prisma.InputJsonValue,
        local.idempotencyKey,
      ));
  if (
    remote.attemptId !== local.id ||
    remote.orderId !== orderId ||
    (local.providerPaymentId && remote.id !== local.providerPaymentId)
  )
    throw new PaymentError("verification_failed");
  await applyPayment(db, remote, gateway);
  const saved = await db.payment.findUniqueOrThrow({
    where: { id: local.id },
    select: { status: true, confirmationUrl: true },
  });
  return {
    status: saved.status,
    confirmationUrl: saved.status === "PENDING" ? saved.confirmationUrl : null,
  };
}

export async function applyPayment(
  db: PrismaClient,
  incoming: PaymentState,
  gateway: Gateway,
) {
  const remote = parsePayment(incoming);
  const local = await db.payment.findUnique({
    where: { id: remote.attemptId },
    select: { id: true, orderId: true },
  });
  if (!local) return { ignored: true };
  return db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Order" WHERE id = ${local.orderId}::uuid FOR UPDATE`;
    const payment = await tx.payment.findUniqueOrThrow({
      where: { id: local.id },
    });
    const order = await tx.order.findUniqueOrThrow({
      where: { id: local.orderId },
      include: { items: { select: { id: true } } },
    });
    if (
      remote.orderId !== order.id ||
      remote.accountId !== gateway.accountId ||
      payment.providerAccountId !== gateway.accountId ||
      remote.testMode !== true ||
      !payment.testMode ||
      payment.provider !== gateway.provider || remote.provider !== gateway.provider || gateway.testMode !== true ||
      remote.currency !== payment.currency ||
      remote.currency !== order.currency ||
      remote.amountMinor !== payment.amountMinor ||
      payment.amountMinor !== order.totalMinor ||
      (payment.providerPaymentId && payment.providerPaymentId !== remote.id)
    )
      throw new PaymentError("verification_failed");
    if ((remote.status === "SUCCEEDED" && !remote.settled) || (remote.status === 'CANCELED' && remote.settled))
      throw new PaymentError("verification_failed");
    const confirmationUrl = remote.confirmationUrl
      ? gateway.validateConfirmationUrl(remote.confirmationUrl)
      : undefined;
    // Never downgrade a completed payment due to an older notification/read response.
    if (payment.status === "SUCCEEDED" || payment.status === "REFUNDED")
      return { ignored: false };
    await tx.payment.update({
      where: { id: payment.id },
      data: {
        providerPaymentId: remote.id,
        ...(confirmationUrl ? { confirmationUrl } : {}),
      },
    });
    if (remote.status === "PENDING" || remote.status === "AUTHORIZED")
      return { ignored: false };
    const now = new Date();
    const dedupKey = `${remote.id}:${remote.status}`;
    await tx.webhookEvent.upsert({
      where: {
        provider_accountId_dedupKey: {
          provider: gateway.provider,
          accountId: gateway.accountId,
          dedupKey,
        },
      },
      create: {
        provider: gateway.provider,
        accountId: gateway.accountId,
        dedupKey,
        eventType: `payment.${remote.status}`,
        referenceId: remote.id,
        processedAt: now,
      },
      update: { processedAt: now },
    });
    if (remote.status === "CANCELED") {
      if (!order.paidAt && ['PENDING_PAYMENT', 'CANCELED'].includes(order.status)) await releaseOrderPromotions(tx, order.id);
      await tx.payment.update({
        where: { id: payment.id },
        data: { status: "CANCELED", verifiedAt: now },
      });
      if (order.status === "PENDING_PAYMENT")
        await tx.order.update({
          where: { id: order.id },
          data: { status: "CANCELED" },
        });
      return { ignored: false };
    }
    if (order.status !== "PENDING_PAYMENT") {
      await tx.order.update({
        where: { id: order.id },
        data: { status: "NEEDS_REVIEW" },
      });
      return { ignored: false };
    }
    await tx.payment.update({
      where: { id: payment.id },
      data: { status: "SUCCEEDED", verifiedAt: now, confirmationUrl: null },
    });
    await tx.order.update({
      where: { id: order.id },
      data: { status: "PAID", paidAt: now, refundTimeZone: order.refundTimeZone ?? configuredShopTimeZone() },
    });
    await earnOrderBonuses(tx, order.id, now);
    await tx.couponUse.updateMany({ where: { orderId: order.id, status: 'RESERVED' }, data: { status: 'CONSUMED' } });
    for (const item of order.items)
      await tx.outbox.upsert({
        where: { dedupKey: `fulfill:${item.id}` },
        create: {
          dedupKey: `fulfill:${item.id}`,
          topic: "fulfill.test",
          aggregateId: item.id,
        },
        update: {},
      });
    await tx.auditLog.create({
      data: {
        action: "payment.verified",
        entityType: "Order",
        entityId: order.id,
      },
    });
    return { ignored: false };
  });
}
export async function reconcileOrder(
  db: PrismaClient,
  access: BuyerAccess,
  orderId: string,
  gateway: Gateway,
) {
  const order = await db.order.findFirst({
    where: { id: orderId, ...orderAccessWhere(access) },
    select: {
      id: true,
      payments: {
        take: 1,
        orderBy: { createdAt: "desc" },
        select: { id: true },
      },
    },
  });
  if (!order) throw new CheckoutError("not_found");
  if (order.payments.length)
    await startPayment(db, access, orderId, gateway);
}
export async function processWebhook(
  db: PrismaClient,
  gateway: Gateway,
  id: string,
) {
  // The notification body only supplies an ID. All financial facts come from the authenticated GET.
  const remote = await gateway.getPayment(id);
  if (remote.id !== id) throw new PaymentError("verification_failed");
  return applyPayment(db, remote, gateway);
}
