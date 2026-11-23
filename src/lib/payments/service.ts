import { randomUUID } from "node:crypto";
import type { PrismaClient, Prisma } from "@/generated/prisma/client";
import { CheckoutError } from "@/lib/checkout/orders";
import { orderAccessWhere, type BuyerAccess } from "@/lib/checkout/access";
import { PaymentError, type PaymentConfig } from "./config";
import {
  minorValue,
  safeConfirmationUrl,
  type CreatePaymentBody,
  type PaymentGateway,
  type ProviderPayment,
} from "./yookassa";

const RETRY_WINDOW_MS = 23 * 60 * 60_000; // Shorter than YooKassa's 24-hour idempotency guarantee.
export async function startPayment(
  db: PrismaClient,
  access: BuyerAccess,
  orderId: string,
  config: PaymentConfig,
  gateway: PaymentGateway,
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
    const existing = order.payments[0];
    if (existing) {
      if (existing.providerAccountId !== config.shopId || !existing.testMode)
        throw new PaymentError("needs_review");
      if (
        !existing.providerPaymentId &&
        existing.createStartedAt &&
        Date.now() - existing.createStartedAt.getTime() > RETRY_WINDOW_MS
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
    if (
      order.items.reduce((sum, item) => sum + item.unitPriceMinor, 0) !==
      order.totalMinor
    )
      throw new PaymentError("verification_failed");
    const id = randomUUID();
    const body: CreatePaymentBody = {
      amount: { value: minorValue(order.totalMinor), currency: "RUB" },
      capture: true,
      description: `eSIM: заказ ${order.id.slice(0, 8)}`,
      confirmation: {
        type: "redirect",
        return_url: `${config.appOrigin}/orders/${order.id}`,
      },
      metadata: { order_id: order.id, local_payment_id: id },
      receipt: {
        customer: { email: order.buyerEmail },
        items: order.items.map((item) => ({
          description: item.planName.slice(0, 128),
          quantity: 1,
          measure: "piece",
          amount: { value: minorValue(item.unitPriceMinor), currency: "RUB" },
          vat_code: config.vatCode,
          payment_mode: config.paymentMode,
          payment_subject: config.subject,
        })),
      },
    };
    const payment = await tx.payment.create({
      data: {
        id,
        orderId,
        providerAccountId: config.shopId,
        idempotencyKey: randomUUID(),
        amountMinor: order.totalMinor,
        currency: "RUB",
        testMode: true,
        requestBody: body as unknown as Prisma.InputJsonValue,
        createStartedAt: new Date(),
      },
    });
    return { payment };
  });
  if ("needsReview" in attempt) throw new PaymentError("needs_review");
  const local = attempt.payment;
  if (local.status === "SUCCEEDED")
    return { status: local.status, confirmationUrl: null };
  // A lost response is retried with the exact frozen request and the exact same provider key.
  const remote = local.providerPaymentId
    ? await gateway.get(local.providerPaymentId)
    : await gateway.create(
        local.requestBody as unknown as CreatePaymentBody,
        local.idempotencyKey,
      );
  if (
    remote.metadata.local_payment_id !== local.id ||
    remote.metadata.order_id !== orderId ||
    (local.providerPaymentId && remote.id !== local.providerPaymentId)
  )
    throw new PaymentError("verification_failed");
  await applyPayment(db, remote, config);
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
  remote: ProviderPayment,
  config: PaymentConfig,
) {
  const local = await db.payment.findUnique({
    where: { id: remote.metadata.local_payment_id },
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
      remote.metadata.order_id !== order.id ||
      remote.recipient.account_id !== config.shopId ||
      payment.providerAccountId !== config.shopId ||
      remote.test !== true ||
      !payment.testMode ||
      remote.amount.currency !== payment.currency ||
      remote.amount.currency !== order.currency ||
      remote.amount.value !== minorValue(payment.amountMinor) ||
      payment.amountMinor !== order.totalMinor ||
      (payment.providerPaymentId && payment.providerPaymentId !== remote.id)
    )
      throw new PaymentError("verification_failed");
    if (remote.status === "succeeded" && !remote.paid)
      throw new PaymentError("verification_failed");
    const confirmationUrl = remote.confirmation?.confirmation_url
      ? safeConfirmationUrl(remote.confirmation.confirmation_url, config)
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
    if (remote.status === "pending" || remote.status === "waiting_for_capture")
      return { ignored: false };
    const now = new Date();
    const dedupKey = `${remote.id}:${remote.status}`;
    await tx.webhookEvent.upsert({
      where: {
        provider_accountId_dedupKey: {
          provider: "yookassa",
          accountId: config.shopId,
          dedupKey,
        },
      },
      create: {
        provider: "yookassa",
        accountId: config.shopId,
        dedupKey,
        eventType: `payment.${remote.status}`,
        referenceId: remote.id,
        processedAt: now,
      },
      update: { processedAt: now },
    });
    if (remote.status === "canceled") {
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
      data: { status: "PAID", paidAt: now },
    });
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
  config: PaymentConfig,
  gateway: PaymentGateway,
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
    await startPayment(db, access, orderId, config, gateway);
}
export async function processWebhook(
  db: PrismaClient,
  gateway: PaymentGateway,
  config: PaymentConfig,
  id: string,
) {
  // The notification body only supplies an ID. All financial facts come from the authenticated GET.
  const remote = await gateway.get(id);
  if (remote.id !== id) throw new PaymentError("verification_failed");
  return applyPayment(db, remote, config);
}
