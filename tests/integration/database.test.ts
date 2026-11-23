import { publicPlans } from "../../src/lib/catalog/database";
import { createGuestSession } from "../../src/lib/checkout/access";
import { createOrder } from "../../src/lib/checkout/orders";
import { receiptOrder } from "../../src/lib/checkout/receipt";
import {
  startPayment,
  applyPayment,
  processWebhook,
} from "../../src/lib/payments/service";
import type { PaymentConfig } from "../../src/lib/payments/config";
import type {
  PaymentGateway,
  ProviderPayment,
  CreatePaymentBody,
} from "../../src/lib/payments/yookassa";
import {
  AuthError,
  requestLogin,
  previewLogin,
  verifyLogin,
  sessionUser,
  revokeSession,
  setPassword,
  passwordLogin,
} from "../../src/lib/auth/service";
import { hashToken } from "../../src/lib/auth/crypto";
import { ownedOrder, ownedOrders } from "../../src/lib/account/orders";
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { config } from "dotenv";
import { Client } from "pg";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../../src/generated/prisma/client";

config({ path: [".env.local", ".env"], quiet: true });
// Independent of DATABASE_URL: tests never reset or migrate the application database.
const adminUrl = process.env.TEST_DATABASE_URL;
if (!adminUrl)
  throw new Error(
    "Set TEST_DATABASE_URL to a dedicated PostgreSQL test account with CREATEDB.",
  );
const databaseName = `esim_test_${randomUUID().replaceAll("-", "")}`;
const databaseUrl = new URL(adminUrl);
databaseUrl.pathname = `/${databaseName}`;
const admin = new Client({ connectionString: adminUrl });
let db: PrismaClient;
let created = false;

function migrate() {
  execFileSync(
    process.execPath,
    ["node_modules/prisma/build/index.js", "migrate", "deploy"],
    {
      env: { ...process.env, DATABASE_URL: databaseUrl.toString() },
      stdio: "pipe",
    },
  );
}

before(async () => {
  await admin.connect();
  // Identifier is generated internally from a fixed prefix and UUID, never from user input.
  await admin.query(`CREATE DATABASE "${databaseName}"`);
  created = true;
  migrate();
  db = new PrismaClient({
    adapter: new PrismaPg({ connectionString: databaseUrl.toString() }),
    log: [],
  });
});
after(async () => {
  await db?.$disconnect();
  if (created)
    await admin.query(`DROP DATABASE "${databaseName}" WITH (FORCE)`);
  await admin.end();
});

async function fixture(units = 1) {
  const user = await db.user.create({
    data: { email: `${randomUUID()}@example.test` },
  });
  const plan = await db.plan.create({
    data: {
      supplierPlanId: randomUUID(),
      name: "Test plan",
      durationDays: 7,
      dataAllowanceMb: "1024",
      costAmount: "1.25",
      costCurrency: "USD",
    },
  });
  const order = await db.order.create({
    data: {
      userId: user.id,
      totalMinor: units * 59000,
      items: {
        create: Array.from({ length: units }, (_, position) => ({
          planId: plan.id,
          position,
          planName: plan.name,
          supplierPlanId: plan.supplierPlanId,
          unitPriceMinor: 59000,
          durationDays: 7,
          dataAllowanceMb: "1024",
          isDaily: false,
        })),
      },
    },
    include: { items: { orderBy: { position: "asc" } } },
  });
  return { user, plan, order };
}

const uniqueViolation = (error: unknown) =>
  (error as { code?: string }).code === "P2002";

test("migration deploy can run twice without changing existing data", async () => {
  const { user } = await fixture();
  migrate();
  assert.equal(
    (await db.user.findUniqueOrThrow({ where: { id: user.id } })).email,
    user.email,
  );
  const migrations = await db.$queryRaw<
    Array<{ count: bigint }>
  >`SELECT count(*) FROM "_prisma_migrations" WHERE finished_at IS NOT NULL`;
  assert.equal(Number(migrations[0].count), 3);
});

test("database rejects orphaned order items and invalid money", async () => {
  const { plan, order } = await fixture();
  await assert.rejects(
    db.orderItem.create({
      data: {
        orderId: randomUUID(),
        planId: plan.id,
        position: 0,
        planName: "Orphan",
        supplierPlanId: plan.supplierPlanId,
        unitPriceMinor: 100,
        durationDays: 7,
        isDaily: false,
      },
    }),
    (error: unknown) => (error as { code?: string }).code === "P2003",
  );
  await assert.rejects(
    db.order.update({ where: { id: order.id }, data: { totalMinor: -1 } }),
  );
  assert.equal(
    (await db.order.findUniqueOrThrow({ where: { id: order.id } })).totalMinor,
    59000,
  );
});

test("changing a plan does not rewrite the purchased price or conditions", async () => {
  const { plan, order } = await fixture();
  await db.plan.update({
    where: { id: plan.id },
    data: { name: "Changed plan", durationDays: 30, costAmount: "9.99" },
  });
  const item = await db.orderItem.findUniqueOrThrow({
    where: { id: order.items[0].id },
  });
  assert.equal(item.planName, "Test plan");
  assert.equal(item.durationDays, 7);
  assert.equal(item.unitPriceMinor, 59000);
});

test("only one current retail price per plan and currency", async () => {
  const { plan } = await fixture();
  await db.price.create({
    data: { planId: plan.id, amountMinor: 59000, active: true },
  });
  await assert.rejects(
    db.price.create({
      data: { planId: plan.id, amountMinor: 69000, active: true },
    }),
    uniqueViolation,
  );
  await db.price.create({
    data: { planId: plan.id, amountMinor: 49000, active: false },
  });
});

test("external orders are unique within a marketplace seller account", async () => {
  const data = {
    channel: "YANDEX_MARKET" as const,
    channelAccountId: "campaign-1",
    externalOrderId: randomUUID(),
    totalMinor: 59000,
  };
  await db.order.create({ data });
  await assert.rejects(db.order.create({ data }), uniqueViolation);
  await db.order.create({ data: { ...data, channelAccountId: "campaign-2" } });
});

test("payment identifiers and completed charges cannot be duplicated", async () => {
  const { order } = await fixture();
  const data = {
    orderId: order.id,
    providerAccountId: "shop-1",
    providerPaymentId: randomUUID(),
    idempotencyKey: randomUUID(),
    amountMinor: 59000,
  };
  const first = await db.payment.create({ data });
  await assert.rejects(
    db.payment.create({ data: { ...data, idempotencyKey: randomUUID() } }),
    uniqueViolation,
  );
  await assert.rejects(
    db.payment.update({
      where: { id: first.id },
      data: { status: "SUCCEEDED" },
    }),
  );
  await db.payment.update({
    where: { id: first.id },
    data: { status: "SUCCEEDED", verifiedAt: new Date() },
  });
  const second = await db.payment.create({
    data: {
      ...data,
      providerPaymentId: randomUUID(),
      idempotencyKey: randomUUID(),
    },
  });
  await assert.rejects(
    db.payment.update({
      where: { id: second.id },
      data: { status: "SUCCEEDED", verifiedAt: new Date() },
    }),
    uniqueViolation,
  );
});

test("simultaneous webhook deliveries create one event and one outbox task", async () => {
  const referenceId = randomUUID();
  const event = {
    provider: "yookassa",
    accountId: "shop-1",
    dedupKey: `${referenceId}:succeeded`,
    eventType: "payment.succeeded",
    referenceId,
  };
  const results = await Promise.allSettled([
    db.webhookEvent.create({ data: event }),
    db.webhookEvent.create({ data: event }),
  ]);
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  const job = {
    dedupKey: `fulfill:${referenceId}`,
    topic: "fulfill",
    aggregateId: referenceId,
  };
  const jobs = await Promise.allSettled([
    db.outbox.create({ data: job }),
    db.outbox.create({ data: job }),
  ]);
  assert.equal(jobs.filter((r) => r.status === "fulfilled").length, 1);
});

test("a failed transaction cannot save paid without its outbox job", async () => {
  const { order } = await fixture();
  const dedupKey = `fulfill:${order.items[0].id}`;
  await db.outbox.create({
    data: { dedupKey, topic: "fulfill", aggregateId: order.items[0].id },
  });
  await assert.rejects(
    db.$transaction(async (tx) => {
      await tx.order.update({
        where: { id: order.id },
        data: { status: "PAID", paidAt: new Date() },
      });
      await tx.outbox.create({
        data: { dedupKey, topic: "fulfill", aggregateId: order.items[0].id },
      });
    }),
  );
  assert.equal(
    (await db.order.findUniqueOrThrow({ where: { id: order.id } })).status,
    "PENDING_PAYMENT",
  );
  assert.equal(await db.outbox.count({ where: { dedupKey } }), 1);
});

test("two units have independent profiles; duplicate device and repeat purchase are blocked", async () => {
  const { order } = await fixture(2);
  const firstItem = order.items[0].id;
  const secondItem = order.items[1].id;
  await db.supplierOperation.create({
    data: {
      orderItemId: firstItem,
      supplierAccountId: "test-account",
      status: "UNKNOWN",
      attempts: 1,
    },
  });
  await assert.rejects(
    db.supplierOperation.create({
      data: { orderItemId: firstItem, supplierAccountId: "test-account" },
    }),
    uniqueViolation,
  );
  const esim = {
    orderItemId: firstItem,
    supplierAccountId: "test-account",
    deviceId: randomUUID(),
    credentialsEncrypted: Buffer.from("test-ciphertext"),
    encryptionKeyVersion: "test-key-v1",
  };
  await db.esim.create({ data: esim });
  await assert.rejects(
    db.esim.create({ data: { ...esim, orderItemId: secondItem } }),
    uniqueViolation,
  );
  await db.esim.create({
    data: { ...esim, orderItemId: secondItem, deviceId: randomUUID() },
  });
  const delivery = { orderItemId: firstItem, destination: "email" };
  await db.delivery.create({ data: delivery });
  await assert.rejects(db.delivery.create({ data: delivery }), uniqueViolation);
  await assert.rejects(db.order.delete({ where: { id: order.id } }));
});

// Exercise the real auth service against PostgreSQL; mail is captured in-memory.
async function loginLink(email: string) {
  let token = "";
  await requestLogin(db, email, async (_email, value) => {
    token = value;
  });
  assert.match(token, /^[a-f0-9]{64}$/);
  return token;
}

test("mail link pre-fills verified email without creating an account or consuming the link", async () => {
  const email = `${randomUUID()}@example.test`;
  const token = await loginLink(`  ${email.toUpperCase()}  `);
  assert.equal(await db.user.findUnique({ where: { email } }), null);
  assert.deepEqual(await previewLogin(db, token), {
    email,
    isNewAccount: true,
  });
  assert.deepEqual(await previewLogin(db, token), {
    email,
    isNewAccount: true,
  });
  const challenge = await db.loginChallenge.findUniqueOrThrow({
    where: { tokenHash: hashToken(token) },
  });
  assert.notEqual(challenge.tokenHash, token);
  assert.equal(challenge.consumedAt, null);
  const session = await verifyLogin(db, token);
  assert.equal(session.user.email, email);
  assert.equal(session.user.role, "BUYER");
  assert.equal((await sessionUser(db, session.token))?.id, session.user.id);
  await assert.rejects(verifyLogin(db, token));
  await revokeSession(db, session.token);
  assert.equal(await sessionUser(db, session.token), null);
});

test("concurrent link consumption succeeds once and expired or tampered links are rejected", async () => {
  const token = await loginLink(`${randomUUID()}@example.test`);
  const results = await Promise.allSettled([
    verifyLogin(db, token),
    verifyLogin(db, token),
  ]);
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  await assert.rejects(verifyLogin(db, randomUUID()));
  await assert.rejects(previewLogin(db, "a".repeat(64)));
  const expired = await loginLink(`${randomUUID()}@example.test`);
  await db.loginChallenge.update({
    where: { tokenHash: hashToken(expired) },
    data: { expiresAt: new Date(Date.now() - 1000) },
  });
  await assert.rejects(verifyLogin(db, expired));
});

test("mail rate limits survive concurrent requests and delivery errors invalidate the link", async () => {
  const email = `${randomUUID()}@example.test`;
  const results = await Promise.allSettled(
    Array.from({ length: 5 }, () => requestLogin(db, email, async () => {})),
  );
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 3);
  let failedToken = "";
  await assert.rejects(
    requestLogin(db, `${randomUUID()}@example.test`, async (_email, token) => {
      failedToken = token;
      throw new Error("mail down");
    }),
  );
  await assert.rejects(previewLogin(db, failedToken));
});

test("password is optional, hashed, usable for login and resettable through fresh email proof", async () => {
  const email = `${randomUUID()}@example.test`;
  const link = await loginLink(email);
  const session = await verifyLogin(db, link);
  const firstPassword = "A long unique test passphrase 1!";
  const nextPassword = "A different unique passphrase 2!";
  const secondSession = await verifyLogin(db, await loginLink(email));
  await setPassword(db, session.token, firstPassword);
  assert.equal(await sessionUser(db, secondSession.token), null);
  const credentials = await db.user.findUniqueOrThrow({ where: { email } });
  assert.ok(credentials.passwordHash?.startsWith("scrypt$"));
  assert.notEqual(credentials.passwordHash, firstPassword);
  const passwordSession = await passwordLogin(db, email, firstPassword);
  await assert.rejects(passwordLogin(db, email, "wrong password"));
  await assert.rejects(
    setPassword(db, passwordSession.token, nextPassword, "wrong password"),
  );
  const resetSession = await verifyLogin(db, await loginLink(email));
  await setPassword(db, resetSession.token, nextPassword);
  assert.equal(await sessionUser(db, passwordSession.token), null);
  assert.equal(await sessionUser(db, session.token), null);
  await assert.rejects(passwordLogin(db, email, firstPassword));
  const nextSession = await passwordLogin(db, email, nextPassword);
  assert.equal(nextSession.user.id, session.user.id);
});

test("password login is limited and expired sessions cannot change credentials", async () => {
  const email = `${randomUUID()}@example.test`;
  // Consume failed-login budget without password hashes in the database.
  for (let i = 0; i < 5; i++)
    await assert.rejects(passwordLogin(db, email, "incorrect password"));
  await assert.rejects(
    passwordLogin(db, email, "incorrect password"),
    (error: unknown) => (error as AuthError).kind === "rate_limit",
  );
  const session = await verifyLogin(
    db,
    await loginLink(`${randomUUID()}@example.test`),
  );
  await db.session.update({
    where: { tokenHash: hashToken(session.token) },
    data: { expiresAt: new Date(Date.now() - 1000) },
  });
  assert.equal(await sessionUser(db, session.token), null);
  await assert.rejects(
    setPassword(db, session.token, "This should never be saved!"),
  );
});

test("buyer queries exclude other customers orders, costs and activation secrets", async () => {
  const first = await fixture();
  const second = await fixture();
  assert.equal(await ownedOrder(db, first.user.id, second.order.id), null);
  assert.equal(await ownedOrder(db, first.user.id, randomUUID()), null);
  const rows = await ownedOrders(db, first.user.id);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].id, first.order.id);
  assert.deepEqual(
    Object.keys(rows[0]).sort(),
    ["createdAt", "currency", "id", "items", "status", "totalMinor"].sort(),
  );
  assert.equal("supplierPlanId" in rows[0].items[0], false);
  assert.equal("costAmount" in rows[0].items[0], false);
  assert.equal("esim" in rows[0].items[0], false);
});

const payConfig: PaymentConfig = {
  shopId: "test-shop",
  secret: "test_mock",
  appOrigin: "https://store.example",
  apiBase: "https://api.yookassa.ru/v3/",
  vatCode: 1,
  subject: "service",
  testMode: true,
  paymentMode: "full_payment",
};
class TestGateway implements PaymentGateway {
  created = new Map<
    string,
    { body: CreatePaymentBody; payment: ProviderPayment }
  >();
  attempts: Array<{ key: string; body: CreatePaymentBody }> = [];
  failAfterAcceptance = false;
  async create(body: CreatePaymentBody, key: string) {
    this.attempts.push({ key, body: structuredClone(body) });
    let saved = this.created.get(key);
    if (!saved) {
      saved = {
        body: structuredClone(body),
        payment: {
          id: randomUUID(),
          status: "pending",
          paid: false,
          test: true,
          amount: body.amount,
          recipient: { account_id: payConfig.shopId },
          metadata: body.metadata,
          confirmation: {
            type: "redirect",
            confirmation_url: "https://yoomoney.ru/test-checkout",
          },
        },
      };
      this.created.set(key, saved);
    }
    assert.deepEqual(saved.body, body);
    if (this.failAfterAcceptance) {
      this.failAfterAcceptance = false;
      throw new Error("simulated lost response");
    }
    return structuredClone(saved.payment);
  }
  async get(id: string) {
    const saved = [...this.created.values()].find(
      (value) => value.payment.id === id,
    );
    if (!saved) throw new Error("unknown payment");
    return structuredClone(saved.payment);
  }
  succeed() {
    const saved = [...this.created.values()][0];
    saved.payment.status = "succeeded";
    saved.payment.paid = true;
    return structuredClone(saved.payment);
  }
  cancel() {
    const saved = [...this.created.values()][0];
    saved.payment.status = "canceled";
    saved.payment.paid = false;
    return structuredClone(saved.payment);
  }
}
async function saleFixture() {
  const { user, plan } = await fixture();
  await db.plan.update({
    where: { id: plan.id },
    data: { supplierActive: true, published: true },
  });
  const price = await db.price.create({
    data: { planId: plan.id, amountMinor: 59123, active: true },
  });
  const guest = await createGuestSession(db);
  const input = {
    planId: plan.id,
    priceId: price.id,
    email: `${randomUUID()}@example.test`,
    key: randomUUID(),
  };
  return {
    user,
    plan,
    price,
    guest,
    input,
    access: { guestSessionId: guest.id },
  };
}

test("guest checkout needs no account, uses DB price and deduplicates concurrent submissions", async () => {
  const sale = await saleFixture();
  const [first, second] = await Promise.all([
    createOrder(db, sale.access, sale.input),
    createOrder(db, sale.access, sale.input),
  ]);
  assert.equal(first.id, second.id);
  const order = await db.order.findUniqueOrThrow({
    where: { id: first.id },
    include: { items: true },
  });
  assert.equal(order.userId, null);
  assert.equal(order.totalMinor, 59123);
  assert.equal(order.items[0].unitPriceMinor, 59123);
  await assert.rejects(
    createOrder(db, sale.access, {
      ...sale.input,
      email: "different@example.test",
    }),
  );
  const stranger = await createGuestSession(db);
  assert.equal(
    await receiptOrder(db, { guestSessionId: stranger.id }, first.id),
    null,
  );
  assert.equal(await receiptOrder(db, {}, first.id), null);
  const publicReceipt = await receiptOrder(db, sale.access, first.id);
  assert.equal(publicReceipt?.id, first.id);
  assert.equal("payments" in publicReceipt!, false);
  await db.guestSession.update({
    where: { id: sale.guest.id },
    data: { expiresAt: new Date(Date.now() - 1000) },
  });
  assert.equal(await receiptOrder(db, sale.access, first.id), null);
});

test("checkout rejects old prices, unpublished and scheduled-activation plans", async () => {
  const sale = await saleFixture();
  await db.price.update({
    where: { id: sale.price.id },
    data: { active: false },
  });
  await assert.rejects(createOrder(db, sale.access, sale.input));
  await db.price.update({
    where: { id: sale.price.id },
    data: { active: true },
  });
  await db.plan.update({
    where: { id: sale.plan.id },
    data: { published: false },
  });
  await assert.rejects(createOrder(db, sale.access, sale.input));
  await db.plan.update({
    where: { id: sale.plan.id },
    data: { published: true, scheduledActivation: true },
  });
  await assert.rejects(createOrder(db, sale.access, sale.input));
});

test("payment retries use one charge, same frozen receipt and correct kopecks after lost response", async () => {
  const sale = await saleFixture();
  const order = await createOrder(db, sale.access, sale.input);
  const gateway = new TestGateway();
  gateway.failAfterAcceptance = true;
  await assert.rejects(
    startPayment(db, sale.access, order.id, payConfig, gateway),
  );
  await startPayment(
    db,
    sale.access,
    order.id,
    { ...payConfig, vatCode: 2 },
    gateway,
  );
  assert.equal(gateway.created.size, 1);
  assert.equal(gateway.attempts.length, 2);
  assert.equal(gateway.attempts[0].key, gateway.attempts[1].key);
  assert.deepEqual(gateway.attempts[0].body, gateway.attempts[1].body);
  assert.equal(gateway.attempts[0].body.amount.value, "591.23");
  assert.equal(gateway.attempts[0].body.receipt.items[0].vat_code, 1);
  assert.equal(await db.payment.count({ where: { orderId: order.id } }), 1);
  assert.equal(
    (await db.order.findUniqueOrThrow({ where: { id: order.id } })).status,
    "PENDING_PAYMENT",
  );
  const stranger = await createGuestSession(db);
  await assert.rejects(
    startPayment(
      db,
      { guestSessionId: stranger.id },
      order.id,
      payConfig,
      gateway,
    ),
  );
});

test("verified successful payment and repeated notifications create one test fulfillment", async () => {
  const sale = await saleFixture();
  const order = await createOrder(db, sale.access, sale.input);
  const gateway = new TestGateway();
  await Promise.all([
    startPayment(db, sale.access, order.id, payConfig, gateway),
    startPayment(db, sale.access, order.id, payConfig, gateway),
  ]);
  assert.equal(gateway.created.size, 1);
  const remote = gateway.succeed();
  await Promise.all([
    processWebhook(db, gateway, payConfig, remote.id),
    processWebhook(db, gateway, payConfig, remote.id),
  ]);
  const saved = await db.order.findUniqueOrThrow({
    where: { id: order.id },
    include: { items: true, payments: true },
  });
  assert.equal(saved.status, "PAID");
  assert.ok(saved.paidAt);
  assert.equal(saved.payments[0].status, "SUCCEEDED");
  const jobs = await db.outbox.findMany({
    where: { aggregateId: saved.items[0].id },
  });
  assert.equal(jobs.length, 1);
  assert.equal(jobs[0].topic, "fulfill.test");
  assert.equal(
    await db.supplierOperation.count({
      where: { orderItemId: saved.items[0].id },
    }),
    0,
  );
  await applyPayment(
    db,
    { ...remote, status: "pending", paid: false },
    payConfig,
  );
  assert.equal(
    (await db.order.findUniqueOrThrow({ where: { id: order.id } })).status,
    "PAID",
  );
});

test("wrong amount, currency, shop, metadata, paid flag or real-money mode cannot confirm payment", async () => {
  const sale = await saleFixture();
  const order = await createOrder(db, sale.access, sale.input);
  const gateway = new TestGateway();
  await startPayment(db, sale.access, order.id, payConfig, gateway);
  const remote = gateway.succeed();
  const bad: Array<ProviderPayment> = [
    { ...remote, amount: { value: "0.01", currency: "RUB" } },
    { ...remote, amount: { value: remote.amount.value, currency: "USD" } },
    { ...remote, recipient: { account_id: "another-shop" } },
    { ...remote, metadata: { ...remote.metadata, order_id: randomUUID() } },
    { ...remote, id: randomUUID() },
    { ...remote, paid: false },
    { ...remote, test: false },
  ];
  for (const value of bad)
    await assert.rejects(applyPayment(db, value, payConfig));
  assert.equal(
    (await db.order.findUniqueOrThrow({ where: { id: order.id } })).status,
    "PENDING_PAYMENT",
  );
  assert.equal(
    await db.outbox.count({
      where: {
        dedupKey: {
          in: (
            await db.orderItem.findMany({
              where: { orderId: order.id },
              select: { id: true },
            })
          ).map((item) => `fulfill:${item.id}`),
        },
      },
    }),
    0,
  );
});

test("canceled payments do not issue eSIM; unknown creation older than retry window needs review", async () => {
  const sale = await saleFixture();
  const order = await createOrder(db, sale.access, sale.input);
  const gateway = new TestGateway();
  await startPayment(db, sale.access, order.id, payConfig, gateway);
  await applyPayment(db, gateway.cancel(), payConfig);
  assert.equal(
    (await db.order.findUniqueOrThrow({ where: { id: order.id } })).status,
    "CANCELED",
  );
  const unknown = await saleFixture();
  const second = await createOrder(db, unknown.access, unknown.input);
  const lost = new TestGateway();
  lost.failAfterAcceptance = true;
  await assert.rejects(
    startPayment(db, unknown.access, second.id, payConfig, lost),
  );
  await db.payment.updateMany({
    where: { orderId: second.id },
    data: { createStartedAt: new Date(Date.now() - 24 * 60 * 60_000) },
  });
  await assert.rejects(
    startPayment(db, unknown.access, second.id, payConfig, lost),
  );
  assert.equal(lost.attempts.length, 1);
  assert.equal(
    (await db.order.findUniqueOrThrow({ where: { id: second.id } })).status,
    "NEEDS_REVIEW",
  );
});

test("proven email attaches guest orders without granting access from email alone", async () => {
  const sale = await saleFixture();
  const order = await createOrder(db, sale.access, sale.input);
  assert.equal(
    await db.user.findUnique({ where: { email: sale.input.email } }),
    null,
  );
  const session = await verifyLogin(db, await loginLink(sale.input.email));
  assert.equal((await ownedOrder(db, session.user.id, order.id))?.id, order.id);
  assert.equal(
    (await db.order.findUniqueOrThrow({ where: { id: order.id } })).userId,
    session.user.id,
  );
  assert.equal(await receiptOrder(db, sale.access, order.id), null);
});

test("failure to enqueue fulfillment rolls back the actual payment confirmation transaction", async () => {
  const sale = await saleFixture();
  const order = await createOrder(db, sale.access, sale.input);
  const gateway = new TestGateway();
  await startPayment(db, sale.access, order.id, payConfig, gateway);
  const remote = gateway.succeed();
  const item = await db.orderItem.findFirstOrThrow({
    where: { orderId: order.id },
  });
  const failing = db.$extends({
    query: {
      outbox: {
        async upsert({ args, query }) {
          if (args.create.aggregateId === item.id)
            throw new Error("simulated queue write failure");
          return query(args);
        },
      },
    },
  }) as unknown as PrismaClient;
  await assert.rejects(applyPayment(failing, remote, payConfig));
  assert.equal(
    (await db.order.findUniqueOrThrow({ where: { id: order.id } })).status,
    "PENDING_PAYMENT",
  );
  assert.equal(
    (await db.payment.findFirstOrThrow({ where: { orderId: order.id } }))
      .status,
    "PENDING",
  );
  assert.equal(await db.outbox.count({ where: { aggregateId: item.id } }), 0);
  await applyPayment(db, remote, payConfig);
  assert.equal(
    (await db.order.findUniqueOrThrow({ where: { id: order.id } })).status,
    "PAID",
  );
});

test("public catalog exposes all coverage countries and excludes supplier costs and inactive plans", async () => {
  const { plan } = await fixture();
  const hidden = await fixture();
  for (const [code, nameRu] of [
    ["TR", "Турция"],
    ["TH", "Таиланд"],
  ])
    await db.country.upsert({
      where: { code },
      create: { code, nameRu, region: "Азия" },
      update: {},
    });
  await db.plan.update({
    where: { id: plan.id },
    data: {
      published: true,
      supplierActive: true,
      prices: { create: { amountMinor: 59000, active: true } },
      coverages: {
        create: [
          { countryCode: "TR", operators: [] },
          { countryCode: "TH", operators: [] },
        ],
      },
    },
  });
  const rows = await publicPlans(db);
  const found = rows.find((p) => p.id === plan.id)!;
  assert.ok(found);
  assert.equal(found.coverages?.length, 2);
  assert.equal("costAmount" in found, false);
  assert.equal("supplierPlanId" in found, false);
  assert.equal(
    rows.some((p) => p.id === hidden.plan.id),
    false,
  );
});
