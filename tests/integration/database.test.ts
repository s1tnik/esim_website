import { CredentialVault } from '../../src/lib/fulfillment/credentials';
import { requestEmailCode, verifyEmailCode, finishCodeLogin, changeEmail, updateProfile } from "../../src/lib/auth/codes";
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
import { readdirSync } from "node:fs";
import { config } from "dotenv";
import { Client } from "pg";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../../src/generated/prisma/client";

config({ path: [".env.local", ".env"], quiet: true });
// Independent of DATABASE_URL: tests never reset or migrate the application database.
process.env.AUTH_CODE_SECRET ??= "integration-test-code-secret-at-least-32-characters";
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
    Array<{ migration_name: string }>
  >`SELECT migration_name FROM "_prisma_migrations" WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL`;
  const expected = readdirSync('prisma/migrations', { withFileTypes: true })
    .filter(entry => entry.isDirectory()).map(entry => entry.name).sort();
  assert.deepEqual(migrations.map(row => row.migration_name).sort(), expected);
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
  assert.equal(rows[0].items[0].esim, null);
  const profile = await db.esim.create({ data: { orderItemId: first.order.items[0].id, supplierAccountId: 'private-test-account', deviceId: randomUUID(), credentialsEncrypted: Buffer.from('encrypted-only'), encryptionKeyVersion: 'test-v1' } });
  const visible = await ownedOrder(db, first.user.id, first.order.id);
  assert.deepEqual(visible!.items[0].esim, { id: profile.id });
  const serialized = JSON.stringify(visible);
  assert.equal(serialized.includes('credentialsEncrypted'), false);
  assert.equal(serialized.includes('private-test-account'), false);
  assert.equal(serialized.includes('deviceId'), false);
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
  await db.guestSession.update({ where: { id: guest.id }, data: { verifiedEmail: input.email, emailVerifiedAt: new Date() } });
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
  assert.equal(await db.bonusLot.count({ where: { orderItemId: item.id } }), 0);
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

test('order preserves complete public tariff conditions after retail catalog changes', async () => {
  const sale = await saleFixture();
  await db.country.upsert({ where: { code: 'EG' }, create: { code: 'EG', nameRu: 'Египет', region: 'Африка' }, update: {} });
  await db.plan.update({ where: { id: sale.input.planId }, data: {
    description: 'Original terms', unlimited: true, networkTypes: ['4G/LTE', '5G'], hotspotAllowed: false,
    activationWindowDays: 90, highSpeedDailyMb: '2048', throttledSpeedValue: '512', throttledSpeedUnit: 'Kbps',
    coverages: { create: { countryCode: 'EG', operators: ['Example operator'] } },
  } });
  const publicBefore = (await publicPlans(db)).find(p => p.id === sale.input.planId)!;
  assert.equal(publicBefore.unlimited, true);
  assert.equal(publicBefore.highSpeedDailyGb, 2);
  assert.deepEqual(publicBefore.operators, ['Example operator']);
  const order = await createOrder(db, sale.access, sale.input);
  await db.plan.update({ where: { id: sale.input.planId }, data: { description: 'Revised terms', activationWindowDays: 30, unlimited: false, networkTypes: ['4G'], hotspotAllowed: true } });
  const item = await db.orderItem.findFirstOrThrow({ where: { orderId: order.id } });
  const snapshot = item.tariffSnapshot as Record<string, unknown>;
  assert.equal(snapshot.version, 1);
  assert.equal(snapshot.description, 'Original terms');
  assert.equal(snapshot.activationWindowDays, 90);
  assert.equal(snapshot.unlimited, true);
  assert.equal(snapshot.hotspotAllowed, false);
  assert.deepEqual(snapshot.networkTypes, ['4G/LTE', '5G']);
  assert.deepEqual(snapshot.throttledSpeed, { value: 512, unit: 'Kbps' });
  assert.deepEqual(snapshot.coverages, [{ code: 'EG', name: 'Египет', operators: ['Example operator'] }]);
  assert.equal('costAmount' in snapshot, false);
  assert.equal('supplierPlanId' in snapshot, false);
  assert.equal((await publicPlans(db)).find(p => p.id === sale.input.planId)?.description, 'Revised terms');
  await assert.rejects(db.plan.update({ where: { id: sale.input.planId }, data: { activationWindowDays: 0 } }));
  await assert.rejects(db.plan.update({ where: { id: sale.input.planId }, data: { throttledSpeedUnit: 'unknown' } }));
});

test('email codes require valid proof, record failed attempts and cannot be consumed twice', async () => {
  const email = `otp-${randomUUID()}@example.test`;
  let code = '';
  const issued = await requestEmailCode(db, { email, purpose: 'LOGIN', binding: 'login' }, async (_, value) => { code = value; });
  assert.match(code, /^\d{6}$/);
  assert.equal(await db.user.findUnique({ where: { email } }), null);
  const stored = await db.emailCodeChallenge.findUniqueOrThrow({ where: { id: issued.challengeId } });
  assert.notEqual(stored.codeHash, code);
  await assert.rejects(requestEmailCode(db, { email, purpose: 'LOGIN', binding: 'login' }, async () => {}));
  const wrong = code === '000000' ? '000001' : '000000';
  for (let i = 0; i < 5; i++) await assert.rejects(verifyEmailCode(db, { challengeId: issued.challengeId, code: wrong, purpose: 'LOGIN', binding: 'login' }));
  assert.equal((await db.emailCodeChallenge.findUniqueOrThrow({ where: { id: issued.challengeId } })).attempts, 5);
  await assert.rejects(verifyEmailCode(db, { challengeId: issued.challengeId, code, purpose: 'LOGIN', binding: 'login' }));
  const nextEmail = `otp-${randomUUID()}@example.test`;
  const next = await requestEmailCode(db, { email: nextEmail, purpose: 'LOGIN', binding: 'login' }, async (_, value) => { code = value; });
  const results = await Promise.allSettled([1, 2].map(() => verifyEmailCode(db, { challengeId: next.challengeId, code, purpose: 'LOGIN', binding: 'login' })));
  assert.equal(results.filter(r => r.status === 'fulfilled').length, 1);
  const proof = (results.find(r => r.status === 'fulfilled') as PromiseFulfilledResult<{ proof: string }>).value.proof;
  await assert.rejects(finishCodeLogin(db, proof), error => error instanceof AuthError && error.kind === 'registration_required');
  const session = await finishCodeLogin(db, proof, { name: 'Анна', marketing: false });
  assert.equal(session.user.name, 'Анна');
  assert.equal((await db.user.findUniqueOrThrow({ where: { id: session.user.id } })).marketingSubscribed, false);
  await assert.rejects(finishCodeLogin(db, proof, { name: 'Other', marketing: true }));
  assert.equal(await db.consentEvent.count({ where: { userId: session.user.id } }), 1);
});
test('guest checkout rejects absent, foreign and expired email confirmation', async () => {
  const sale = await saleFixture();
  await db.guestSession.update({ where: { id: sale.guest.id }, data: { verifiedEmail: null, emailVerifiedAt: null } });
  await assert.rejects(createOrder(db, sale.access, sale.input));
  let code = '';
  const request = await requestEmailCode(db, { email: sale.input.email, purpose: 'CHECKOUT', binding: sale.guest.id }, async (_, value) => { code = value; });
  const other = await createGuestSession(db);
  await assert.rejects(verifyEmailCode(db, { challengeId: request.challengeId, code, purpose: 'CHECKOUT', binding: other.id }));
  await verifyEmailCode(db, { challengeId: request.challengeId, code, purpose: 'CHECKOUT', binding: sale.guest.id });
  await assert.rejects(createOrder(db, sale.access, { ...sale.input, email: 'other@example.test' }));
  const order = await createOrder(db, sale.access, sale.input);
  assert.ok((await db.order.findUniqueOrThrow({ where: { id: order.id } })).buyerEmailVerifiedAt);
  await db.guestSession.update({ where: { id: sale.guest.id }, data: { emailVerifiedAt: new Date(Date.now() - 16 * 60_000) } });
  await assert.rejects(createOrder(db, sale.access, { ...sale.input, key: randomUUID() }));
});
test('profile email change requires both mailboxes and retains orders under the same user ID', async () => {
  const user = await db.user.create({ data: { email: `old-${randomUUID()}@example.test`, name: 'Original' } });
  const login = await requestLogin(db, user.email, async () => {});
  assert.ok(login.expiresAt);
  const currentToken = 'a'.repeat(64), otherToken = 'b'.repeat(64);
  const current = await db.session.create({ data: { userId: user.id, tokenHash: hashToken(currentToken), expiresAt: new Date(Date.now() + 600_000) } });
  const other = await db.session.create({ data: { userId: user.id, tokenHash: hashToken(otherToken), expiresAt: new Date(Date.now() + 600_000) } });
  const order = await db.order.create({ data: { userId: user.id, totalMinor: 10000 } });
  const nextEmail = `new-${randomUUID()}@example.test`;
  await assert.rejects(requestEmailCode(db, { email: nextEmail, purpose: 'EMAIL_NEW', binding: user.id }, async () => {}));
  let code = '';
  const old = await requestEmailCode(db, { email: user.email, purpose: 'EMAIL_OLD', binding: user.id }, async (_, value) => { code = value; });
  const proof = await verifyEmailCode(db, { challengeId: old.challengeId, code, purpose: 'EMAIL_OLD', binding: user.id });
  const next = await requestEmailCode(db, { email: nextEmail, purpose: 'EMAIL_NEW', binding: user.id, oldProof: proof.proof }, async (_, value) => { code = value; });
  const verified = await verifyEmailCode(db, { challengeId: next.challengeId, code, purpose: 'EMAIL_NEW', binding: user.id });
  await changeEmail(db, user.id, verified.proof, current.id);
  assert.equal((await db.user.findUniqueOrThrow({ where: { id: user.id } })).email, nextEmail);
  assert.equal((await db.order.findUniqueOrThrow({ where: { id: order.id } })).userId, user.id);
  assert.equal(await db.session.findUnique({ where: { id: other.id } }), null);
  await updateProfile(db, user.id, 'Новое имя', true);
  assert.equal((await db.user.findUniqueOrThrow({ where: { id: user.id } })).marketingSubscribed, true);
  assert.equal(await db.consentEvent.count({ where: { userId: user.id } }), 1);
  await updateProfile(db, user.id, 'Ещё имя', true);
  assert.equal(await db.consentEvent.count({ where: { userId: user.id } }), 1);
});

test('catalog publication is atomic, invalidates old price IDs and can roll back without rewriting orders', async () => {
  const { retailWorkbook } = await import('../../src/lib/admin/catalog-workbook');
  const { stageCatalog, publishCatalog, rollbackCatalog, exportRetailRows } = await import('../../src/lib/admin/catalog-service');
  const sale = await saleFixture();
  const actor = await db.user.create({ data: { email: `${randomUUID()}@example.test`, role: 'ADMIN' } });
  const code = `TEST-${randomUUID()}`;
  await db.plan.update({ where: { id: sale.plan.id }, data: { letoCode: code } });
  const order = await createOrder(db, sale.access, sale.input);
  const row = { letoCode: code, supplier: sale.plan.supplier, supplierPlanId: sale.plan.supplierPlanId, coverages: [{ code: 'EG', operators: ['Example'] }], name: 'Revised tariff', description: 'New retail terms', durationDays: 7, dataAllowanceMb: '1024', isDaily: false, unlimited: false, amountMinor: 70001, published: true, networkTypes: ['5G'], activationWindowDays: 90, hotspotAllowed: true, highSpeedDailyMb: null, throttledSpeedValue: null, throttledSpeedUnit: null };
  const staged = await stageCatalog(db, actor.id, await retailWorkbook([row]), 'prices.xlsx');
  const stale = await stageCatalog(db, actor.id, await retailWorkbook([{ ...row, amountMinor: 90000 }]), 'stale.xlsx');
  assert.equal(staged.changes[0].previousPriceMinor, 59123);
  assert.equal((await db.price.findUniqueOrThrow({ where: { id: sale.price.id } })).active, true);
  await publishCatalog(db, actor.id, staged.versionId);
  await publishCatalog(db, actor.id, staged.versionId);
  assert.equal((await db.price.findUniqueOrThrow({ where: { id: sale.price.id } })).active, false);
  assert.equal(await db.price.count({ where: { planId: sale.plan.id, active: true } }), 1);
  await assert.rejects(publishCatalog(db, actor.id, stale.versionId));
  const item = await db.orderItem.findFirstOrThrow({ where: { orderId: order.id } });
  assert.equal(item.unitPriceMinor, 59123);
  const exported = (await exportRetailRows(db)).find(p => p.letoCode === code)!;
  assert.equal(exported.amountMinor, 70001);
  const unchanged = await stageCatalog(db, actor.id, await retailWorkbook([exported]), 'same.xlsx');
  assert.equal(unchanged.changes[0].action, 'Без изменений');
  await rollbackCatalog(db, actor.id, staged.versionId);
  await rollbackCatalog(db, actor.id, staged.versionId);
  assert.equal((await db.price.findFirstOrThrow({ where: { planId: sale.plan.id, active: true } })).amountMinor, 59123);
  assert.equal((await db.orderItem.findUniqueOrThrow({ where: { id: item.id } })).unitPriceMinor, 59123);
  const fresh = { ...row, letoCode: `NEW-${randomUUID()}`, supplierPlanId: randomUUID() };
  const next = await stageCatalog(db, actor.id, await retailWorkbook([fresh]), 'new.xlsx');
  await publishCatalog(db, actor.id, next.versionId);
  const added = await db.plan.findUniqueOrThrow({ where: { letoCode: fresh.letoCode } });
  assert.equal(added.published, true); assert.equal(added.supplierActive, false); assert.equal(added.costAmount, null);
  assert.equal((await db.plan.findUniqueOrThrow({ where: { id: sale.plan.id } })).published, true);
  await rollbackCatalog(db, actor.id, next.versionId);
  assert.equal((await db.plan.findUniqueOrThrow({ where: { id: added.id } })).published, false);
});

async function paidFulfillmentFixture() {
  const sale = await saleFixture(), gateway = new TestGateway();
  const order = await createOrder(db, sale.access, sale.input);
  await startPayment(db, sale.access, order.id, payConfig, gateway);
  await applyPayment(db, gateway.succeed(), payConfig);
  const item = await db.orderItem.findFirstOrThrow({ where: { orderId: order.id } });
  return { ...sale, order, item };
}
test('fulfillment claims concurrently once and stores only encrypted activation data', async () => {
  const { processFulfillment } = await import('../../src/lib/fulfillment/service');
  const { MockSupplier } = await import('../../src/lib/fulfillment/supplier');
  const { CredentialVault, credentialContext } = await import('../../src/lib/fulfillment/credentials');
  const sale = await paidFulfillmentFixture();
  const vault = new CredentialVault({ v1: Buffer.alloc(32, 7) }, 'v1');
  class CountedSupplier extends MockSupplier { calls = 0; override async subscribe(id: string) { this.calls++; return super.subscribe(id); } }
  const supplier = new CountedSupplier();
  await Promise.all([processFulfillment(db, supplier, vault, sale.item.id), processFulfillment(db, supplier, vault, sale.item.id)]);
  assert.equal(supplier.calls, 1);
  const esim = await db.esim.findUniqueOrThrow({ where: { orderItemId: sale.item.id } });
  assert.equal(Buffer.from(esim.credentialsEncrypted).includes(Buffer.from('LPA:')), false);
  const decrypted = vault.decrypt(esim.credentialsEncrypted, esim.encryptionKeyVersion, credentialContext(sale.item.id, esim.supplier, esim.supplierAccountId));
  assert.equal(decrypted.mode, 'mock');
  assert.equal((await db.order.findUniqueOrThrow({ where: { id: sale.order.id } })).status, 'DELIVERED');
  assert.equal(await db.outbox.count({ where: { topic: 'deliver.esim', aggregateId: sale.item.id } }), 1);
  await db.outbox.updateMany({ where: { aggregateId: sale.item.id, topic: 'fulfill.test' }, data: { status: 'PENDING', availableAt: new Date() } });
  await processFulfillment(db, supplier, vault, sale.item.id);
  assert.equal(supplier.calls, 1);
  assert.equal((await db.bonusLot.findUniqueOrThrow({ where: { orderItemId: sale.item.id } })).frozenAt, null);
  assert.equal(await db.esim.count({ where: { orderItemId: sale.item.id } }), 1);
});
test('unknown procurement is reconciled without a second subscription after lease recovery', async () => {
  const { processFulfillment } = await import('../../src/lib/fulfillment/service');
  const { MockSupplier } = await import('../../src/lib/fulfillment/supplier');
  const { CredentialVault } = await import('../../src/lib/fulfillment/credentials');
  const sale = await paidFulfillmentFixture();
  const vault = new CredentialVault({ v1: Buffer.alloc(32, 8) }, 'v1');
  class LostResponseSupplier extends MockSupplier {
    calls = 0;
    override async subscribe(id: string): Promise<{ topupId: string }> { this.calls++; throw new Error('simulated accepted order with lost response'); }
    override async reconcile(id: string) { return { topupId: `mock-${id}` }; }
  }
  const supplier = new LostResponseSupplier();
  await processFulfillment(db, supplier, vault, sale.item.id);
  assert.equal((await db.supplierOperation.findUniqueOrThrow({ where: { orderItemId: sale.item.id } })).status, 'UNKNOWN');
  assert.ok((await db.bonusLot.findUniqueOrThrow({ where: { orderItemId: sale.item.id } })).frozenAt);
  await db.outbox.updateMany({ where: { aggregateId: sale.item.id, topic: 'fulfill.test' }, data: { availableAt: new Date() } });
  await processFulfillment(db, supplier, vault, sale.item.id);
  assert.equal(supplier.calls, 1);
  assert.equal((await db.bonusLot.findUniqueOrThrow({ where: { orderItemId: sale.item.id } })).frozenAt, null);
  assert.equal(await db.esim.count({ where: { orderItemId: sale.item.id } }), 1);
  assert.equal((await db.order.findUniqueOrThrow({ where: { id: sale.order.id } })).status, 'DELIVERED');
});
test('an unpaid order cannot acquire a supplier profile from an injected queue job', async () => {
  const { processFulfillment } = await import('../../src/lib/fulfillment/service');
  const { MockSupplier } = await import('../../src/lib/fulfillment/supplier');
  const { CredentialVault } = await import('../../src/lib/fulfillment/credentials');
  const sale = await saleFixture(), order = await createOrder(db, sale.access, sale.input);
  const item = await db.orderItem.findFirstOrThrow({ where: { orderId: order.id } });
  await db.outbox.create({ data: { aggregateId: item.id, topic: 'fulfill.test', dedupKey: `unpaid:${item.id}` } });
  await processFulfillment(db, new MockSupplier(), new CredentialVault({ v1: Buffer.alloc(32, 9) }, 'v1'), item.id);
  assert.equal(await db.supplierOperation.count({ where: { orderItemId: item.id } }), 0);
  assert.equal(await db.esim.count({ where: { orderItemId: item.id } }), 0);
});

test('staff queue redacts contacts and credentials and retries only existing procurement or failed mail', async () => {
  const { staffOrders, retryStaffJob } = await import('../../src/lib/admin/orders');
  const sale = await paidFulfillmentFixture();
  const support = await db.user.create({ data: { email: `${randomUUID()}@example.test`, role: 'SUPPORT' } });
  await db.order.update({ where: { id: sale.order.id }, data: { status: 'NEEDS_REVIEW' } });
  const dto = (await staffOrders(db, 'SUPPORT')).find(order => order.id === sale.order.id)!;
  assert.ok(dto);
  const json = JSON.stringify(dto);
  for (const field of ['buyerEmail', 'userId', 'supplierPlanId', 'credentialsEncrypted', 'supplierAccountId', 'costAmount', 'deviceId']) assert.equal(json.includes(`"${field}"`), false);
  await assert.rejects(staffOrders(db, 'BUYER'));
  await assert.rejects(retryStaffJob(db, support, sale.item.id, 'reconcile'));
  const operation = await db.supplierOperation.create({ data: { orderItemId: sale.item.id, supplier: 'mock', supplierAccountId: 'local-simulator', status: 'UNKNOWN' } });
  await db.outbox.updateMany({ where: { aggregateId: sale.item.id }, data: { status: 'FAILED', attempts: 20 } });
  await retryStaffJob(db, support, sale.item.id, 'reconcile');
  assert.equal((await db.supplierOperation.findUniqueOrThrow({ where: { id: operation.id } })).status, 'UNKNOWN');
  assert.equal(await db.supplierOperation.count({ where: { orderItemId: sale.item.id } }), 1);
  assert.equal((await db.outbox.findFirstOrThrow({ where: { aggregateId: sale.item.id } })).status, 'PENDING');
  await assert.rejects(retryStaffJob(db, support, sale.item.id, 'mail'));
  await db.outbox.updateMany({ where: { aggregateId: sale.item.id }, data: { status: 'RUNNING', lockedUntil: new Date(Date.now() + 60_000) } });
  await assert.rejects(retryStaffJob(db, support, sale.item.id, 'reconcile'));
});

test('email failure retries the same profile and local delivery stores no plaintext activation code', async () => {
  const { processFulfillment } = await import('../../src/lib/fulfillment/service');
  const { processEsimMail } = await import('../../src/lib/fulfillment/mail');
  const { MockSupplier } = await import('../../src/lib/fulfillment/supplier');
  const { CredentialVault } = await import('../../src/lib/fulfillment/credentials');
  const { readdir, readFile, unlink } = await import('node:fs/promises');
  const sale = await paidFulfillmentFixture(), vault = new CredentialVault({ v1: Buffer.alloc(32, 4) }, 'v1');
  await processFulfillment(db, new MockSupplier(), vault, sale.item.id);
  const oldMode = process.env.AUTH_MAIL_MODE, oldOrigin = process.env.APP_URL;
  try {
    process.env.AUTH_MAIL_MODE = 'file'; process.env.APP_URL = 'https://mail-test.invalid';
    // File delivery is forbidden on a non-local origin, without contacting any mail server.
    await processEsimMail(db, vault, sale.item.id);
    assert.equal((await db.delivery.findFirstOrThrow({ where: { orderItemId: sale.item.id } })).status, 'FAILED');
    assert.equal(await db.esim.count({ where: { orderItemId: sale.item.id } }), 1);
    process.env.APP_URL = 'http://localhost:3000';
    await db.outbox.updateMany({ where: { aggregateId: sale.item.id, topic: 'deliver.esim' }, data: { availableAt: new Date() } });
    await processEsimMail(db, vault, sale.item.id);
    assert.equal((await db.delivery.findFirstOrThrow({ where: { orderItemId: sale.item.id } })).status, 'SENT');
    assert.equal(await processEsimMail(db, vault, sale.item.id), false);
    assert.equal(await db.supplierOperation.count({ where: { orderItemId: sale.item.id } }), 1);
    let records = 0;
    for (const name of await readdir('.local/mail')) {
      const path = `.local/mail/${name}`, raw = await readFile(path, 'utf8'), mail = JSON.parse(raw);
      if (mail.orderId !== sale.order.id) continue;
      records++; assert.equal(raw.includes('LPA:'), false); assert.equal(mail.type, 'esim');
      await unlink(path);
    }
    assert.equal(records, 1);
  } finally {
    if (oldMode === undefined) delete process.env.AUTH_MAIL_MODE; else process.env.AUTH_MAIL_MODE = oldMode;
    if (oldOrigin === undefined) delete process.env.APP_URL; else process.env.APP_URL = oldOrigin;
  }
});

async function bonusSeed(userId: string, planId: string, points: number, dates?: { availableAt: Date; expiresAt: Date }) {
  const order = await db.order.create({ data: { userId, totalMinor: 10000, paidAt: new Date(Date.now() - 30 * 86400000), status: 'DELIVERED', items: { create: { planId, position: 0, planName: 'Historical bonus source', supplierPlanId: 'private', unitPriceMinor: 10000, cashPaidMinor: 10000, durationDays: 7, isDaily: false } } }, include: { items: true } });
  const lot = await db.bonusLot.create({ data: { orderItemId: order.items[0].id, amount: points, remaining: points, availableAt: dates?.availableAt ?? new Date(Date.now() - 86400000), expiresAt: dates?.expiresAt ?? new Date(Date.now() + 300 * 86400000) } });
  return { order, item: order.items[0], lot };
}
async function bonusConsumer(userId: string, planId: string, points: number) {
  return db.order.create({ data: { userId, totalMinor: 100000 - points * 100, items: { create: { planId, position: 0, planName: 'Bonus consumer', supplierPlanId: 'private', unitPriceMinor: 100000, cashPaidMinor: 100000 - points * 100, bonusSpentPoints: points, durationDays: 7, isDaily: false } } }, include: { items: true } });
}
test('paid orders earn one pending bonus lot atomically and tier applies to the next purchase', async () => {
  const { loyaltyAccount } = await import('../../src/lib/loyalty/account');
  const sale = await saleFixture(), access = { userId: sale.user.id };
  const order = await createOrder(db, access, { ...sale.input, email: sale.user.email });
  assert.equal(await db.bonusLot.count({ where: { orderItem: { orderId: order.id } } }), 0);
  const gateway = new TestGateway(); await startPayment(db, access, order.id, payConfig, gateway);
  const remote = gateway.succeed();
  await Promise.all([applyPayment(db, remote, payConfig), applyPayment(db, remote, payConfig)]);
  const lot = await db.bonusLot.findFirstOrThrow({ where: { orderItem: { orderId: order.id } } });
  assert.equal(lot.amount, 29); assert.equal(lot.remaining, 29);
  const paid = await db.order.findUniqueOrThrow({ where: { id: order.id } });
  assert.equal(lot.availableAt.getTime() - paid.paidAt!.getTime(), 15 * 86400000);
  assert.equal(await db.bonusEntry.count({ where: { lotId: lot.id, kind: 'EARN' } }), 1);
  const state = await loyaltyAccount(db, sale.user.id);
  assert.equal(state.availablePoints, 0); assert.equal(state.pendingPoints, 29); assert.equal(state.lifetimeNetCashMinor, 59123);
});
test('parallel discounted checkouts cannot reserve the same points; cancellation restores once', async () => {
  const { cancelUnstartedOrder } = await import('../../src/lib/checkout/cancel');
  const { loyaltyAccount } = await import('../../src/lib/loyalty/account');
  const sale = await saleFixture(), source = await bonusSeed(sale.user.id, sale.plan.id, 60), access = { userId: sale.user.id };
  const input = { ...sale.input, email: sale.user.email, bonusPoints: 60, expectedTotalMinor: 53223 };
  const attempts = await Promise.allSettled([createOrder(db, access, { ...input, key: randomUUID() }), createOrder(db, access, { ...input, key: randomUUID() })]);
  const success = attempts.filter(x => x.status === 'fulfilled'); assert.equal(success.length, 1);
  const id = (success[0] as PromiseFulfilledResult<{ id: string }>).value.id;
  assert.equal((await db.bonusLot.findUniqueOrThrow({ where: { id: source.lot.id } })).remaining, 1);
  assert.equal((await loyaltyAccount(db, sale.user.id)).reservedPoints, 59);
  await cancelUnstartedOrder(db, id, access); await cancelUnstartedOrder(db, id, access);
  assert.equal((await db.bonusLot.findUniqueOrThrow({ where: { id: source.lot.id } })).remaining, 60);
  assert.equal(await db.bonusEntry.count({ where: { lotId: source.lot.id, kind: 'RESTORE' } }), 1);
});
test('coupon and bonus shares match the frozen fiscal receipt; a verified cancellation releases both', async () => {
  const sale = await saleFixture(), access = { userId: sale.user.id };
  await bonusSeed(sale.user.id, sale.plan.id, 200);
  const coupon = await db.coupon.create({ data: { code: `SAVE-${randomUUID()}`.toUpperCase(), type: 'PERCENT', value: 10, enabled: true, startsAt: new Date(Date.now() - 1000), endsAt: new Date(Date.now() + 86400000), planIds: [sale.plan.id] } });
  const order = await createOrder(db, access, { ...sale.input, email: sale.user.email, couponCode: coupon.code, bonusPoints: 200, expectedTotalMinor: 47911 });
  const item = await db.orderItem.findFirstOrThrow({ where: { orderId: order.id } });
  assert.equal(item.couponDiscountMinor, 5912); assert.equal(item.bonusSpentPoints, 53); assert.equal(item.cashPaidMinor, 47911); assert.equal(item.bonusEarnedPoints, 23);
  const gateway = new TestGateway(); await startPayment(db, access, order.id, payConfig, gateway);
  assert.equal(gateway.attempts[0].body.receipt.items[0].amount.value, '479.11');
  const remote = gateway.cancel(); await applyPayment(db, remote, payConfig); await applyPayment(db, remote, payConfig);
  assert.equal((await db.couponUse.findUniqueOrThrow({ where: { orderId: order.id } })).status, 'RELEASED');
  assert.equal((await db.bonusLot.findFirstOrThrow({ where: { orderItem: { order: { userId: sale.user.id, paidAt: { not: null } } } } })).remaining, 200);
});
test('unknown payment keeps reservations after order expiry; unstarted expired checkout releases them', async () => {
  const { expireUnstartedOrders } = await import('../../src/lib/checkout/cancel');
  const sale = await saleFixture(), source = await bonusSeed(sale.user.id, sale.plan.id, 100), access = { userId: sale.user.id };
  const first = await createOrder(db, access, { ...sale.input, email: sale.user.email, bonusPoints: 20 });
  const second = await createOrder(db, access, { ...sale.input, key: randomUUID(), email: sale.user.email, bonusPoints: 20 });
  const gateway = new TestGateway(); gateway.failAfterAcceptance = true;
  await assert.rejects(startPayment(db, access, first.id, payConfig, gateway));
  await db.order.updateMany({ where: { id: { in: [first.id, second.id] } }, data: { expiresAt: new Date(Date.now() - 1000) } });
  await expireUnstartedOrders(db);
  assert.equal((await db.order.findUniqueOrThrow({ where: { id: first.id } })).status, 'PENDING_PAYMENT');
  assert.equal((await db.order.findUniqueOrThrow({ where: { id: second.id } })).status, 'CANCELED');
  assert.equal((await db.bonusLot.findUniqueOrThrow({ where: { id: source.lot.id } })).remaining, 80);
});
test('restoring expired bonus preserves its original expiry and does not make it spendable', async () => {
  const { reservePoints, lockLoyalty } = await import('../../src/lib/loyalty/ledger');
  const { cancelUnstartedOrder } = await import('../../src/lib/checkout/cancel');
  const { loyaltyAccount } = await import('../../src/lib/loyalty/account');
  const sale = await saleFixture(), expiresAt = new Date(Date.now() - 86400000);
  const source = await bonusSeed(sale.user.id, sale.plan.id, 10, { availableAt: new Date(Date.now() - 30 * 86400000), expiresAt });
  const consumer = await bonusConsumer(sale.user.id, sale.plan.id, 10);
  await db.$transaction(async tx => { await lockLoyalty(tx, sale.user.id); await reservePoints(tx, sale.user.id, consumer.items[0].id, 10, new Date(expiresAt.getTime() - 86400000)); });
  await cancelUnstartedOrder(db, consumer.id, { userId: sale.user.id });
  const lot = await db.bonusLot.findUniqueOrThrow({ where: { id: source.lot.id } });
  assert.equal(lot.remaining, 10); assert.equal(lot.expiresAt.getTime(), expiresAt.getTime());
  assert.equal((await loyaltyAccount(db, sale.user.id)).availablePoints, 0);
});
for (const cancelFunding of [false, true]) test(`refund of spent accrual unwinds original debt funding; funding lot canceled=${cancelFunding}`, async () => {
  const { reservePoints, reverseItemBonuses } = await import('../../src/lib/loyalty/ledger');
  const { cancelUnstartedOrder } = await import('../../src/lib/checkout/cancel');
  const { loyaltyAccount } = await import('../../src/lib/loyalty/account');
  const sale = await saleFixture(), first = await bonusSeed(sale.user.id, sale.plan.id, 100);
  const consumer = await bonusConsumer(sale.user.id, sale.plan.id, 100);
  await db.$transaction(tx => reservePoints(tx, sale.user.id, consumer.items[0].id, 100));
  const funding = await bonusSeed(sale.user.id, sale.plan.id, 100);
  await db.$transaction(async tx => {
    await tx.orderItem.update({ where: { id: first.item.id }, data: { refundedAt: new Date() } });
    await reverseItemBonuses(tx, first.item.id);
  });
  assert.equal((await db.bonusLot.findUniqueOrThrow({ where: { id: funding.lot.id } })).remaining, 0);
  if (cancelFunding) await db.$transaction(async tx => {
    await tx.orderItem.update({ where: { id: funding.item.id }, data: { refundedAt: new Date() } });
    await reverseItemBonuses(tx, funding.item.id);
  });
  await cancelUnstartedOrder(db, consumer.id, { userId: sale.user.id });
  const state = await loyaltyAccount(db, sale.user.id);
  assert.equal(state.debtPoints, 0); assert.equal(state.availablePoints, cancelFunding ? 0 : 100);
  assert.equal((await db.bonusLot.findUniqueOrThrow({ where: { id: first.lot.id } })).remaining, 0);
});
test('first-purchase coupons reserve across different codes and cannot be bypassed with another guest session', async () => {
  const { cancelUnstartedOrder } = await import('../../src/lib/checkout/cancel');
  const sale = await saleFixture(), another = await createGuestSession(db);
  await db.guestSession.update({ where: { id: another.id }, data: { verifiedEmail: sale.input.email, emailVerifiedAt: new Date() } });
  const codes = [];
  for (let i = 0; i < 2; i++) codes.push((await db.coupon.create({ data: { code: `WELCOME-${randomUUID()}`.toUpperCase(), type: 'FIXED', value: 1000, firstPurchase: true, enabled: true, startsAt: new Date(Date.now() - 1000), endsAt: new Date(Date.now() + 86400000), planIds: [] } })).code);
  const attempts = await Promise.allSettled([createOrder(db, sale.access, { ...sale.input, couponCode: codes[0] }), createOrder(db, { guestSessionId: another.id }, { ...sale.input, key: randomUUID(), couponCode: codes[1] })]);
  assert.equal(attempts.filter(x => x.status === 'fulfilled').length, 1);
  const first = (attempts.find(x => x.status === 'fulfilled') as PromiseFulfilledResult<{ id: string }>).value;
  const used = await db.couponUse.findUniqueOrThrow({ where: { orderId: first.id }, include: { coupon: true, order: true } });
  await cancelUnstartedOrder(db, first.id, { guestSessionId: used.order.guestSessionId! });
  const second = await createOrder(db, sale.access, { ...sale.input, key: randomUUID(), couponCode: codes.find(code => code !== used.coupon.code) });
  const gateway = new TestGateway(); await startPayment(db, sale.access, second.id, payConfig, gateway); await applyPayment(db, gateway.succeed(), payConfig);
  await assert.rejects(createOrder(db, sale.access, { ...sale.input, key: randomUUID(), couponCode: used.coupon.code }));
  assert.equal((await db.couponUse.findUniqueOrThrow({ where: { orderId: second.id } })).status, 'CONSUMED');
});
test('a coupon global usage limit survives concurrent buyers and stale quoted totals cannot charge more', async () => {
  const a = await saleFixture(), b = await saleFixture();
  const coupon = await db.coupon.create({ data: { code: `LAST-${randomUUID()}`.toUpperCase(), type: 'PERCENT', value: 10, enabled: true, maxUses: 1, startsAt: new Date(Date.now() - 1000), endsAt: new Date(Date.now() + 86400000), planIds: [] } });
  const attempts = await Promise.allSettled([createOrder(db, a.access, { ...a.input, couponCode: coupon.code }), createOrder(db, b.access, { ...b.input, couponCode: coupon.code })]);
  assert.equal(attempts.filter(x => x.status === 'fulfilled').length, 1);
  assert.equal(await db.couponUse.count({ where: { couponId: coupon.id } }), 1);
  await assert.rejects(createOrder(db, a.access, { ...a.input, key: randomUUID(), expectedTotalMinor: 1 }));
});


test('bonus journal cannot be rewritten or deleted and failed ownership cannot spend points', async () => {
  const { reservePoints } = await import('../../src/lib/loyalty/ledger');
  const sale = await saleFixture(), source = await bonusSeed(sale.user.id, sale.plan.id, 100);
  const record = await db.bonusEntry.create({ data: { lotId: source.lot.id, eventKey: `seed:${source.lot.id}`, kind: 'EARN', points: 100 } });
  await assert.rejects(db.bonusEntry.update({ where: { id: record.id }, data: { points: 200 } }));
  await assert.rejects(db.bonusEntry.delete({ where: { id: record.id } }));
  const other = await fixture(), consumer = await bonusConsumer(other.user.id, sale.plan.id, 10);
  await assert.rejects(db.$transaction(tx => reservePoints(tx, sale.user.id, consumer.items[0].id, 10)));
  assert.equal((await db.bonusLot.findUniqueOrThrow({ where: { id: source.lot.id } })).remaining, 100);
});


test('marketplace payment cannot earn website bonuses or raise the website tier', async () => {
  const { earnOrderBonuses } = await import('../../src/lib/loyalty/ledger');
  const { loyaltyAccount } = await import('../../src/lib/loyalty/account');
  const sale = await saleFixture();
  const order = await db.order.create({ data: { userId: sale.user.id, channel: 'YANDEX_MARKET', channelAccountId: 'seller', externalOrderId: randomUUID(), status: 'DELIVERED', totalMinor: 1000000, paidAt: new Date(), pricingSnapshot: { version: 1 }, items: { create: { planId: sale.plan.id, position: 0, planName: 'Marketplace', supplierPlanId: 'private', unitPriceMinor: 1000000, cashPaidMinor: 1000000, bonusEarnedPoints: 500, durationDays: 7, isDaily: false } } } });
  await db.$transaction(tx => earnOrderBonuses(tx, order.id, new Date()));
  assert.equal(await db.bonusLot.count({ where: { orderItem: { orderId: order.id } } }), 0);
  const balance = await loyaltyAccount(db, sale.user.id);
  assert.equal(balance.lifetimeNetCashMinor, 0); assert.equal(balance.tier.code, 'TOURIST');
});


test('elapsed pending period cannot unlock accrual for an undelivered position even if worker was down', async () => {
  const { loyaltyAccount } = await import('../../src/lib/loyalty/account');
  const sale = await saleFixture(), source = await bonusSeed(sale.user.id, sale.plan.id, 29);
  await db.order.update({ where: { id: source.order.id }, data: { status: 'PAID' } });
  let state = await loyaltyAccount(db, sale.user.id);
  assert.equal(state.availablePoints, 0); assert.equal(state.frozenPoints, 29);
  await db.esim.create({ data: { orderItemId: source.item.id, supplierAccountId: 'private-test', deviceId: randomUUID(), credentialsEncrypted: Buffer.from('encrypted-test'), encryptionKeyVersion: 'test' } });
  state = await loyaltyAccount(db, sale.user.id);
  assert.equal(state.availablePoints, 29); assert.equal(state.frozenPoints, 0);
});

class NeutralGateway {
  readonly provider = 'mock'; readonly accountId = 'local-simulator'; readonly testMode = true; readonly appOrigin = 'https://store.example'; readonly paymentFormat = 'neutral-test-v1';
  createReplayWindowMs = 23 * 60 * 60000;
  payments = new Map<string, import('../../src/lib/payments/contracts').PaymentState>();
  refundRecords = new Map<string, import('../../src/lib/payments/contracts').RefundState>();
  paymentCalls = 0; refundCalls = 0; loseRefund = false; refundResult: 'SUCCEEDED' | 'PENDING' | 'CANCELED' = 'SUCCEEDED';
  preparePayment(intent: import('../../src/lib/payments/contracts').PaymentIntent) { return { format: this.paymentFormat, body: intent as unknown as import('../../src/generated/prisma/client').Prisma.InputJsonValue }; }
  async createPayment(raw: import('../../src/generated/prisma/client').Prisma.InputJsonValue, key: string) {
    this.paymentCalls++; const intent = raw as unknown as import('../../src/lib/payments/contracts').PaymentIntent;
    if (!this.payments.has(key)) this.payments.set(key, { provider: this.provider, accountId: this.accountId, id: `payment-${randomUUID()}`, orderId: intent.orderId, attemptId: intent.attemptId, amountMinor: intent.amountMinor, currency: intent.currency, testMode: true, status: 'PENDING', settled: false, confirmationUrl: 'https://bank.example/checkout' });
    return structuredClone(this.payments.get(key)!);
  }
  async getPayment(id: string) { const payment = [...this.payments.values()].find(row => row.id === id); if (!payment) throw new Error('NOT_FOUND'); return structuredClone(payment); }
  validateConfirmationUrl(url: string) { if (new URL(url).origin !== 'https://bank.example') throw new Error('INVALID_URL'); return url; }
  succeed() { const row = [...this.payments.values()][0]; row.status = 'SUCCEEDED'; row.settled = true; row.confirmationUrl = null; return structuredClone(row); }
  refunds = {
    format: 'neutral-refund-test-v1', createReplayWindowMs: 23 * 60 * 60000,
    prepare: (intent: import('../../src/lib/payments/contracts').RefundIntent) => ({ format: 'neutral-refund-test-v1', body: intent as unknown as import('../../src/generated/prisma/client').Prisma.InputJsonValue }),
    create: async (raw: import('../../src/generated/prisma/client').Prisma.InputJsonValue, key: string) => {
      this.refundCalls++; const intent = raw as unknown as import('../../src/lib/payments/contracts').RefundIntent;
      if (!this.refundRecords.has(key)) this.refundRecords.set(key, { provider: this.provider, accountId: this.accountId, id: `refund-${randomUUID()}`, paymentId: intent.paymentId, refundId: intent.refundId, amountMinor: intent.amountMinor, currency: intent.currency, testMode: true, status: this.refundResult });
      if (this.loseRefund) { this.loseRefund = false; throw new Error('ACCEPTED_BUT_LOST_RESPONSE'); }
      return structuredClone(this.refundRecords.get(key)!);
    },
    get: async (id: string) => { const row = [...this.refundRecords.values()].find(row => row.id === id); if (!row) throw new Error('NOT_FOUND'); return structuredClone(row); },
    findByReference: async (id: string) => { const row = [...this.refundRecords.values()].find(row => row.refundId === id); return row ? structuredClone(row) : null; },
  };
}
async function neutralPaidOrder(options?: { points?: number; twoItems?: boolean }) {
  const engine = await import('../../src/lib/payments/engine');
  const sale = await saleFixture(), gateway = new NeutralGateway();
  const adminUser = await db.user.create({ data: { email: `${randomUUID()}@example.test`, role: 'ADMIN' } });
  const access = { userId: sale.user.id };
  let source = null;
  if (options?.points) source = await bonusSeed(sale.user.id, sale.plan.id, 100);
  const order = await createOrder(db, access, { ...sale.input, email: sale.user.email, bonusPoints: options?.points ?? 0 });
  if (options?.twoItems) {
    await db.orderItem.create({ data: { orderId: order.id, planId: sale.plan.id, position: 1, planName: 'Second position', supplierPlanId: 'private', unitPriceMinor: 10000, cashPaidMinor: 10000, bonusEarnedPoints: 5, durationDays: 7, isDaily: false } });
    await db.order.update({ where: { id: order.id }, data: { totalMinor: { increment: 10000 } } });
  }
  await engine.startPayment(db, access, order.id, gateway);
  await engine.applyPayment(db, gateway.succeed(), gateway);
  const saved = await db.order.findUniqueOrThrow({ where: { id: order.id }, include: { items: { orderBy: { position: 'asc' } }, payments: true } });
  return { sale, gateway, adminUser, access, order: saved, source };
}
test('neutral gateway persists opaque identifiers and validates provider before releasing a paid order', async () => {
  const engine = await import('../../src/lib/payments/engine'), sample = await neutralPaidOrder();
  assert.equal(sample.order.payments[0].provider, 'mock'); assert.ok(sample.order.payments[0].providerPaymentId?.startsWith('payment-'));
  const remote = sample.gateway.succeed();
  await assert.rejects(engine.applyPayment(db, { ...remote, provider: 'another' }, sample.gateway));
  await assert.rejects(engine.applyPayment(db, { ...remote, accountId: 'another' }, sample.gateway));
  await engine.applyPayment(db, remote, sample.gateway);
  assert.equal(await db.outbox.count({ where: { aggregateId: sample.order.items[0].id, topic: 'fulfill.test' } }), 1);
});
test('full refund confirms exact cash once and atomically restores and cancels original bonuses', async () => {
  const { requestRefund, processRefund, applyRefund } = await import('../../src/lib/payments/refunds');
  const sample = await neutralPaidOrder({ points: 50 });
  const input = { orderId: sample.order.id, itemIds: sample.order.items.map(item => item.id), key: randomUUID(), reason: 'Owner test' };
  const [a, b] = await Promise.all([requestRefund(db, sample.adminUser.id, input, sample.gateway), requestRefund(db, sample.adminUser.id, input, sample.gateway)]);
  assert.equal(a.id, b.id);
  await Promise.all([processRefund(db, sample.gateway, a.id), processRefund(db, sample.gateway, a.id)]);
  const remote = [...sample.gateway.refundRecords.values()][0]; await applyRefund(db, remote, sample.gateway);
  const payment = await db.payment.findUniqueOrThrow({ where: { id: sample.order.payments[0].id } });
  assert.equal(payment.status, 'REFUNDED'); assert.equal(payment.refundedMinor, sample.order.totalMinor); assert.equal(sample.gateway.refundCalls, 1);
  assert.equal((await db.order.findUniqueOrThrow({ where: { id: sample.order.id } })).status, 'REFUNDED');
  assert.equal((await db.bonusLot.findUniqueOrThrow({ where: { id: sample.source!.lot.id } })).remaining, 100);
  assert.ok((await db.bonusLot.findUniqueOrThrow({ where: { orderItemId: sample.order.items[0].id } })).canceledAt);
});
test('partial refund and simultaneous competing selection cannot return the same position twice', async () => {
  const { requestRefund, processRefund } = await import('../../src/lib/payments/refunds'); const sample = await neutralPaidOrder({ twoItems: true });
  const input = { orderId: sample.order.id, itemIds: [sample.order.items[0].id], key: randomUUID(), reason: 'Partial' };
  const results = await Promise.allSettled([requestRefund(db, sample.adminUser.id, input, sample.gateway), requestRefund(db, sample.adminUser.id, { ...input, key: randomUUID() }, sample.gateway)]);
  assert.equal(results.filter(row => row.status === 'fulfilled').length, 1);
  const first = (results.find(row => row.status === 'fulfilled') as PromiseFulfilledResult<{ id: string }>).value;
  await processRefund(db, sample.gateway, first.id);
  const payment = await db.payment.findUniqueOrThrow({ where: { id: sample.order.payments[0].id } });
  assert.equal(payment.status, 'SUCCEEDED'); assert.equal(payment.refundedMinor, sample.order.items[0].cashPaidMinor);
  assert.equal((await db.orderItem.findUniqueOrThrow({ where: { id: sample.order.items[1].id } })).refundedAt, null);
  const second = await requestRefund(db, sample.adminUser.id, { ...input, key: randomUUID(), itemIds: [sample.order.items[1].id] }, sample.gateway);
  await processRefund(db, sample.gateway, second.id);
  assert.equal((await db.payment.findUniqueOrThrow({ where: { id: payment.id } })).refundedMinor, sample.order.totalMinor);
});
test('lost refund response is reconciled without a second create; unknown result holds position and bonus', async () => {
  const { requestRefund, processRefund } = await import('../../src/lib/payments/refunds'); const sample = await neutralPaidOrder();
  sample.gateway.loseRefund = true;
  const refund = await requestRefund(db, sample.adminUser.id, { orderId: sample.order.id, itemIds: [sample.order.items[0].id], key: randomUUID(), reason: 'Lost response' }, sample.gateway);
  await processRefund(db, sample.gateway, refund.id);
  assert.equal((await db.refund.findUniqueOrThrow({ where: { id: refund.id } })).status, 'UNKNOWN');
  assert.equal((await db.refundItem.findFirstOrThrow({ where: { refundId: refund.id } })).status, 'RESERVED');
  assert.equal((await db.orderItem.findUniqueOrThrow({ where: { id: sample.order.items[0].id } })).refundedAt, null);
  await db.outbox.updateMany({ where: { aggregateId: refund.id }, data: { availableAt: new Date() } });
  await processRefund(db, sample.gateway, refund.id); assert.equal(sample.gateway.refundCalls, 1);
  assert.equal((await db.refund.findUniqueOrThrow({ where: { id: refund.id } })).status, 'SUCCEEDED');
});
test('buyer and support cannot request refunds; forged amount, account or payment cannot apply one', async () => {
  const { requestRefund, processRefund, applyRefund } = await import('../../src/lib/payments/refunds'); const sample = await neutralPaidOrder();
  const support = await db.user.create({ data: { email: `${randomUUID()}@example.test`, role: 'SUPPORT' } });
  const input = { orderId: sample.order.id, itemIds: [sample.order.items[0].id], key: randomUUID(), reason: 'Protected' };
  await assert.rejects(requestRefund(db, sample.sale.user.id, input, sample.gateway)); await assert.rejects(requestRefund(db, support.id, input, sample.gateway));
  await assert.rejects(requestRefund(db, sample.adminUser.id, { ...input, expectedMinor: 1 }, sample.gateway));
  const refund = await requestRefund(db, sample.adminUser.id, input, sample.gateway); sample.gateway.refundResult = 'PENDING'; await processRefund(db, sample.gateway, refund.id);
  const raw = [...sample.gateway.refundRecords.values()][0];
  for (const patch of [{ amountMinor: 1 }, { accountId: 'foreign' }, { provider: 'ozon' }, { paymentId: 'different' }, { testMode: false }]) await assert.rejects(applyRefund(db, { ...raw, ...patch, status: 'SUCCEEDED' }, sample.gateway));
  assert.equal((await db.payment.findUniqueOrThrow({ where: { id: sample.order.payments[0].id } })).refundedMinor, 0);
});
test('a verified canceled refund releases the position and resumes the same fulfillment, not a new purchase', async () => {
  const { requestRefund, processRefund } = await import('../../src/lib/payments/refunds'); const { processFulfillment } = await import('../../src/lib/fulfillment/service'); const { MockSupplier } = await import('../../src/lib/fulfillment/supplier'); const { CredentialVault } = await import('../../src/lib/fulfillment/credentials');
  const sample = await neutralPaidOrder(); sample.gateway.refundResult = 'CANCELED';
  const refund = await requestRefund(db, sample.adminUser.id, { orderId: sample.order.id, itemIds: [sample.order.items[0].id], key: randomUUID(), reason: 'Cancel refund' }, sample.gateway);
  const supplier = new MockSupplier(), vault = new CredentialVault({ v1: Buffer.alloc(32, 7) }, 'v1');
  await processFulfillment(db, supplier, vault, sample.order.items[0].id);
  assert.equal(await db.supplierOperation.count({ where: { orderItemId: sample.order.items[0].id } }), 0);
  await processRefund(db, sample.gateway, refund.id);
  assert.equal((await db.refundItem.findFirstOrThrow({ where: { refundId: refund.id } })).status, 'RELEASED');
  await db.outbox.updateMany({ where: { aggregateId: sample.order.items[0].id, topic: 'fulfill.test' }, data: { availableAt: new Date() } });
  await processFulfillment(db, supplier, vault, sample.order.items[0].id);
  assert.equal(await db.esim.count({ where: { orderItemId: sample.order.items[0].id } }), 1);
});

test('uncertain refund outside its replay policy remains reserved without another network mutation', async () => {
  const { requestRefund, processRefund } = await import('../../src/lib/payments/refunds'); const sample = await neutralPaidOrder();
  const gateway: import('../../src/lib/payments/contracts').Gateway = Object.assign(Object.create(sample.gateway), { refunds: { ...sample.gateway.refunds, createReplayWindowMs: 0, findByReference: undefined } });
  sample.gateway.loseRefund = true;
  const refund = await requestRefund(db, sample.adminUser.id, { orderId: sample.order.id, itemIds: [sample.order.items[0].id], key: randomUUID(), reason: 'Uncertain' }, gateway);
  await processRefund(db, gateway, refund.id); await db.outbox.updateMany({ where: { aggregateId: refund.id }, data: { availableAt: new Date() } });
  await processRefund(db, gateway, refund.id);
  assert.equal(sample.gateway.refundCalls, 1);
  assert.equal((await db.refund.findUniqueOrThrow({ where: { id: refund.id } })).status, 'NEEDS_REVIEW');
  assert.equal((await db.refundItem.findFirstOrThrow({ where: { refundId: refund.id } })).status, 'RESERVED');
});
test('a successful remote refund survives a local rollback and restores bonuses once after reconciliation', async () => {
  const { requestRefund, processRefund } = await import('../../src/lib/payments/refunds'); const sample = await neutralPaidOrder({ points: 50 });
  const refund = await requestRefund(db, sample.adminUser.id, { orderId: sample.order.id, itemIds: [sample.order.items[0].id], key: randomUUID(), reason: 'Rollback' }, sample.gateway);
  const failing = db.$extends({ query: { bonusEntry: { async create({ args, query }) { if (args.data.kind === 'ANNUL') throw new Error('simulated journal failure'); return query(args); } } } }) as unknown as PrismaClient;
  await processRefund(failing, sample.gateway, refund.id);
  assert.equal((await db.payment.findUniqueOrThrow({ where: { id: sample.order.payments[0].id } })).refundedMinor, 0);
  assert.equal((await db.orderItem.findUniqueOrThrow({ where: { id: sample.order.items[0].id } })).refundedAt, null);
  await db.outbox.updateMany({ where: { aggregateId: refund.id }, data: { availableAt: new Date() } }); await processRefund(db, sample.gateway, refund.id);
  assert.equal(sample.gateway.refundCalls, 1); assert.equal((await db.bonusLot.findUniqueOrThrow({ where: { id: sample.source!.lot.id } })).remaining, 100);
});

// Marketplace mappings are local drafts; they must never trigger supplier procurement.
import { saveOffer, listOffers, removeDraftOffer } from '../../src/lib/marketplaces/offers';
test('marketplace mapping is owner-only, idempotent and cannot retarget an external SKU', async () => {
  const owner = await db.user.create({ data: { email: `${randomUUID()}@example.test`, role: 'ADMIN' } });
  const support = await db.user.create({ data: { email: `${randomUUID()}@example.test`, role: 'SUPPORT' } });
  const { user, plan } = await fixture();
  const input = { channel: 'YANDEX_MARKET', channelAccountId: randomUUID(), externalOfferId: 'USA-7', planId: plan.id };
  await assert.rejects(saveOffer(db, support.id, input), /forbidden/); await assert.rejects(listOffers(db, user.id), /forbidden/);
  const before = await db.outbox.count();
  const saved = await Promise.all([saveOffer(db, owner.id, input), saveOffer(db, owner.id, input)]); assert.equal(saved[0].id, saved[1].id);
  const row = await db.marketplaceOffer.findUniqueOrThrow({ where: { id: saved[0].id } }); assert.equal(row.enabled, false);
  const second = await db.plan.create({ data: { supplierPlanId: randomUUID(), name: 'Another package', durationDays: 3 } });
  await assert.rejects(saveOffer(db, owner.id, { ...input, planId: second.id }), /conflict/);
  assert.notEqual((await saveOffer(db, owner.id, { ...input, channelAccountId: randomUUID() })).id, row.id);
  assert.notEqual((await saveOffer(db, owner.id, { ...input, channel: 'WB_DIGITAL' })).id, row.id);
  assert.equal(await db.outbox.count(), before);
  assert.equal(await db.auditLog.count({ where: { entityId: row.id, action: 'marketplace.offer_created' } }), 1);
  assert.ok((await listOffers(db, owner.id)).some(offer => offer.id === row.id));
});

test('removing a draft is audited and cannot remove mapping history for an existing merchant order', async () => {
  const owner = await db.user.create({ data: { email: `${randomUUID()}@example.test`, role: 'ADMIN' } }); const { user, plan } = await fixture();
  const input = { channel: 'YANDEX_MARKET', channelAccountId: randomUUID(), externalOfferId: 'REMOVE-DRAFT', planId: plan.id };
  const first = await saveOffer(db, owner.id, input); await assert.rejects(removeDraftOffer(db, user.id, first.id), /forbidden/);
  await removeDraftOffer(db, owner.id, first.id); assert.equal(await db.marketplaceOffer.findUnique({ where: { id: first.id } }), null);
  assert.equal(await db.auditLog.count({ where: { entityId: first.id, action: 'marketplace.offer_draft_removed' } }), 1);
  const second = await saveOffer(db, owner.id, input); await db.order.create({ data: { channel: 'YANDEX_MARKET', channelAccountId: input.channelAccountId, externalOrderId: randomUUID(), totalMinor: 100 } });
  await assert.rejects(removeDraftOffer(db, owner.id, second.id), /conflict/);
});

import { importMockYandexOrder } from '../../src/lib/marketplaces/simulation';
import { provisionMockMarketUnit, deliverMockMarketOrder } from '../../src/lib/marketplaces/mock-worker';
import { LocalMarketGateway } from '../../src/lib/marketplaces/mock-gateway';
async function marketFixture() {
  process.env.MARKETPLACE_MODE = 'mock'; process.env.APP_URL = 'http://localhost:3000';
  const owner = await db.user.create({ data: { email: `${randomUUID()}@example.test`, role: 'ADMIN' } });
  const { plan } = await fixture(), campaignId = String(parseInt(randomUUID().slice(0, 8), 16) + 1), offerId = randomUUID();
  await saveOffer(db, owner.id, { channel: 'YANDEX_MARKET', channelAccountId: campaignId, externalOfferId: offerId, planId: plan.id });
  const until = new Date(); until.setUTCDate(until.getUTCDate() + 30);
  const input = { simulationKey: randomUUID(), campaignId, orderId: String(parseInt(randomUUID().slice(0, 8), 16) + 1), fake: true, status: 'PROCESSING', paymentType: 'PREPAID', deliveryType: 'EMAIL', currency: 'RUB', processingAt: new Date().toISOString(), activateTill: until.toISOString().slice(0, 10), items: [{ id: '1', offerId, quantity: 2, cashMinor: 100001 }] };
  return { owner, plan, input, vault: new CredentialVault({ v1: Buffer.alloc(32, 7) }, 'v1') };
}
test('mock marketplace import creates immutable unit snapshots once with no website payment or bonus', async () => {
  const { owner, plan, input } = await marketFixture();
  const rows = await Promise.all([importMockYandexOrder(db, owner.id, input), importMockYandexOrder(db, owner.id, input)]); assert.equal(rows[0].id, rows[1].id);
  const order = await db.order.findUniqueOrThrow({ where: { id: rows[0].id }, include: { items: { orderBy: { position: 'asc' } }, payments: true } });
  assert.deepEqual(order.items.map(item => [item.externalItemId, item.unitIndex, item.cashPaidMinor]), [['1', 0, 50001], ['1', 1, 50000]]); assert.equal(order.totalMinor, 100001); assert.equal(order.payments.length, 0); assert.equal(order.userId, null); assert.equal(order.buyerEmail, null);
  await db.plan.update({ where: { id: plan.id }, data: { name: 'Changed future package', durationDays: 99 } });
  assert.equal((await db.orderItem.findUniqueOrThrow({ where: { id: order.items[0].id } })).durationDays, 7);
  assert.equal(await db.outbox.count({ where: { topic: 'marketplace.provision.mock', aggregateId: { in: order.items.map(item => item.id) } } }), 2);
  assert.equal(await db.bonusLot.count({ where: { orderItemId: { in: order.items.map(item => item.id) } } }), 0);
  const mapping = await db.marketplaceOffer.findFirstOrThrow({ where: { externalOfferId: input.items[0].offerId, channelAccountId: input.campaignId } }); await assert.rejects(removeDraftOffer(db, owner.id, mapping.id), /conflict/);
  await assert.rejects(importMockYandexOrder(db, owner.id, { ...input, items: [{ ...input.items[0], cashMinor: 100002 }] }), /conflict/);
  const buyer = await db.user.create({ data: { email: `${randomUUID()}@example.test` } }); await assert.rejects(importMockYandexOrder(db, buyer.id, input), /forbidden/);
  await assert.rejects(importMockYandexOrder(db, owner.id, { ...input, orderId: String(Number(input.orderId) + 1), items: [{ ...input.items[0], offerId: 'MISSING' }] }), /mapping_missing/);
});
test('mock marketplace delivery records SENT separately from confirmed DELIVERED and never duplicates profiles', async () => {
  const { owner, input, vault } = await marketFixture(), saved = await importMockYandexOrder(db, owner.id, input);
  const items = await db.orderItem.findMany({ where: { orderId: saved.id }, orderBy: { position: 'asc' } });
  await Promise.all(items.map(item => provisionMockMarketUnit(db, vault, item.id)));
  assert.equal(await db.esim.count({ where: { orderItem: { orderId: saved.id } } }), 2);
  assert.equal(await db.order.findUniqueOrThrow({ where: { id: saved.id } }).then(row => row.status), 'FULFILLING');
  const gateway = new LocalMarketGateway(db);
  await deliverMockMarketOrder(db, vault, gateway, saved.id);
  assert.deepEqual((await db.delivery.findMany({ where: { orderItem: { orderId: saved.id } } })).map(row => row.status), ['SENT', 'SENT']);
  assert.notEqual((await db.order.findUniqueOrThrow({ where: { id: saved.id } })).status, 'DELIVERED');
  await db.outbox.updateMany({ where: { topic: 'marketplace.deliver.mock', aggregateId: saved.id }, data: { availableAt: new Date(0) } });
  await Promise.all([deliverMockMarketOrder(db, vault, gateway, saved.id), deliverMockMarketOrder(db, vault, gateway, saved.id)]);
  assert.equal((await db.order.findUniqueOrThrow({ where: { id: saved.id } })).status, 'DELIVERED');
  assert.equal(await db.delivery.count({ where: { orderItem: { orderId: saved.id }, status: 'CONFIRMED' } }), 2);
  assert.equal(await db.auditLog.count({ where: { entityId: saved.id, action: 'marketplace.mock_delivery_confirmed' } }), 1);
  assert.equal(await db.supplierOperation.count({ where: { orderItem: { orderId: saved.id }, supplier: 'mock', attempts: 1 } }), 2);
  const stored = JSON.stringify(await db.webhookEvent.findMany({ where: { accountId: `mock-yandex:${input.campaignId}` } })); assert.equal(stored.includes('LPA:'), false);
});
test('lost mock-market delivery response reconciles receipt without sending a second body or procuring again', async () => {
  const { owner, input, vault } = await marketFixture(), saved = await importMockYandexOrder(db, owner.id, input);
  for (const item of await db.orderItem.findMany({ where: { orderId: saved.id } })) await provisionMockMarketUnit(db, vault, item.id);
  const gateway = new LocalMarketGateway(db); let submits = 0;
  const lossy = { provider: 'local-yandex-simulator' as const, find: gateway.find.bind(gateway), submit: async (...args: Parameters<typeof gateway.submit>) => { submits++; await gateway.submit(...args); throw new Error('lost response'); } };
  await deliverMockMarketOrder(db, vault, lossy, saved.id);
  assert.equal((await db.order.findUniqueOrThrow({ where: { id: saved.id } })).status, 'NEEDS_REVIEW');
  await db.outbox.updateMany({ where: { topic: 'marketplace.deliver.mock', aggregateId: saved.id }, data: { availableAt: new Date(0) } });
  await deliverMockMarketOrder(db, vault, lossy, saved.id);
  assert.equal(submits, 1); assert.equal((await db.order.findUniqueOrThrow({ where: { id: saved.id } })).status, 'DELIVERED');
  assert.equal(await db.esim.count({ where: { orderItem: { orderId: saved.id } } }), 2);
});
test('disabled simulator leaves queued jobs untouched and expired mock orders cannot procure profiles', async () => {
  const { owner, input, vault } = await marketFixture();
  await assert.rejects(importMockYandexOrder(db, owner.id, { ...input, processingAt: new Date(Date.now() - 31 * 60000).toISOString() }), /expired/);
  const saved = await importMockYandexOrder(db, owner.id, input), item = await db.orderItem.findFirstOrThrow({ where: { orderId: saved.id } });
  process.env.MARKETPLACE_MODE = 'disabled'; await assert.rejects(provisionMockMarketUnit(db, vault, item.id), /disabled/); process.env.MARKETPLACE_MODE = 'mock';
  assert.equal((await db.outbox.findFirstOrThrow({ where: { aggregateId: item.id, topic: 'marketplace.provision.mock' } })).attempts, 0);
  await db.order.update({ where: { id: saved.id }, data: { expiresAt: new Date(0) } }); await provisionMockMarketUnit(db, vault, item.id);
  assert.equal(await db.esim.count({ where: { orderItemId: item.id } }), 0); assert.equal((await db.order.findUniqueOrThrow({ where: { id: saved.id } })).status, 'NEEDS_REVIEW');
});
test('an injected mock provision job cannot fulfill a website order or use a real supplier operation', async () => {
  const { vault } = await marketFixture(), { order } = await fixture();
  await db.outbox.create({ data: { topic: 'marketplace.provision.mock', aggregateId: order.items[0].id, dedupKey: randomUUID() } });
  await provisionMockMarketUnit(db, vault, order.items[0].id); assert.equal(await db.esim.count({ where: { orderItemId: order.items[0].id } }), 0); assert.equal(await db.supplierOperation.count({ where: { orderItemId: order.items[0].id } }), 0);
});

import { financeReport } from '../../src/lib/finance/report';
async function financeFixture(at: string, testMode = true, currency = 'RUB', amount = 100001, provider = `fin-${randomUUID().slice(0, 20)}`) {
  const owner = await db.user.create({ data: { email: `${randomUUID()}@example.test`, role: 'ADMIN' } });
  const plan = await db.plan.create({ data: { supplierPlanId: randomUUID(), name: 'Private finance tariff', durationDays: 7, costAmount: '99.00', costCurrency: 'USD' } });
  const order = await db.order.create({ data: { userId: owner.id, totalMinor: amount, currency, paidAt: new Date(at), status: 'DELIVERED', buyerEmail: 'sensitive-finance@example.test', items: { create: [{ position: 0, planId: plan.id, supplierPlanId: plan.supplierPlanId, planName: plan.name, unitPriceMinor: amount - 1, cashPaidMinor: amount - 1, durationDays: 7, isDaily: false }, { position: 1, planId: plan.id, supplierPlanId: plan.supplierPlanId, planName: plan.name, unitPriceMinor: 1, cashPaidMinor: 1, durationDays: 7, isDaily: false }] } }, include: { items: true } });
  const payment = await db.payment.create({ data: { orderId: order.id, provider, providerAccountId: 'private-merchant', providerPaymentId: randomUUID(), idempotencyKey: randomUUID(), amountMinor: amount, currency, testMode, status: 'SUCCEEDED', verifiedAt: new Date(at), requestBody: { private: 'do-not-export' } } });
  return { owner, order, payment };
}
async function financeRefund(sale: Awaited<ReturnType<typeof financeFixture>>, at: string, amount: number, status: 'SUCCEEDED' | 'UNKNOWN' = 'SUCCEEDED') {
  return db.refund.create({ data: { actorId: sale.owner.id, orderId: sale.order.id, paymentId: sale.payment.id, provider: sale.payment.provider, providerAccountId: sale.payment.providerAccountId, providerRefundId: status === 'SUCCEEDED' ? randomUUID() : null, requestKey: randomUUID(), fingerprint: 'f'.repeat(64), idempotencyKey: randomUUID(), amountMinor: amount, currency: sale.payment.currency, testMode: sale.payment.testMode, status, verifiedAt: status === 'SUCCEEDED' ? new Date(at) : null, reason: 'Private refund reason', requestBody: { private: 'do-not-export' }, requestFormat: 'test-only' } });
}
test('finance counts cash once per payment despite multiple units, separates modes and currencies and excludes unverified funds', async () => {
  const sale = await financeFixture('2040-01-02T00:00:00Z');
  await financeFixture('2040-01-02T00:00:00Z', false, 'RUB', 999, sale.payment.provider);
  await financeFixture('2040-01-02T00:00:00Z', true, 'USD', 12345, sale.payment.provider);
  const unverified = await financeFixture('2040-01-02T00:00:00Z', true, 'RUB', 200, sale.payment.provider); await db.payment.update({ where: { id: unverified.payment.id }, data: { status: 'PENDING', verifiedAt: null } });
  await db.order.create({ data: { channel: 'YANDEX_MARKET', channelAccountId: 'mock-yandex:finance', externalOrderId: randomUUID(), totalMinor: 999999, paidAt: new Date('2040-01-02T00:00:00Z'), status: 'DELIVERED' } });
  const report = await financeReport(db, sale.owner.id, { from: '2040-01-02', to: '2040-01-02', mode: 'test' });
  const rub = report.summary.find(row => row.provider === sale.payment.provider && row.currency === 'RUB')!; assert.equal(rub.receivedMinor, '100001'); assert.equal(rub.payments, '1'); assert.equal(rub.orders, '1');
  assert.equal(report.summary.find(row => row.provider === sale.payment.provider && row.currency === 'USD')!.receivedMinor, '12345'); assert.equal(report.events.some(row => row.orderId === unverified.order.id), false);
  const live = await financeReport(db, sale.owner.id, { from: '2040-01-02', to: '2040-01-02' }); assert.equal(live.summary.find(row => row.provider === sale.payment.provider)!.receivedMinor, '999');
  const json = JSON.stringify(report); for (const field of ['buyerEmail', 'providerAccountId', 'providerPaymentId', 'supplierPlanId', 'costAmount', 'requestBody', 'sensitive-finance', 'do-not-export']) assert.equal(json.includes(field), false);
});
test('finance attributes partial refunds to their confirmation date even when the purchase is outside the period', async () => {
  const sale = await financeFixture('2040-02-28T23:59:59.999Z');
  await financeRefund(sale, '2040-02-29T00:00:00Z', 20000); await financeRefund(sale, '2040-03-01T00:00:00Z', 30000); await financeRefund(sale, '2040-03-01T01:00:00Z', 1000, 'UNKNOWN');
  await db.payment.update({ where: { id: sale.payment.id }, data: { refundedMinor: 50000 } });
  const feb = await financeReport(db, sale.owner.id, { from: '2040-02-29', to: '2040-02-29', mode: 'test' }); const row = feb.summary.find(row => row.provider === sale.payment.provider)!;
  assert.equal(row.receivedMinor, '0'); assert.equal(row.returnedMinor, '20000'); assert.equal(row.netMinor, '-20000'); assert.equal(row.refunds, '1'); assert.equal(feb.reconciliation.some(row => row.provider === sale.payment.provider), false);
  const march = await financeReport(db, sale.owner.id, { from: '2040-03-01', to: '2040-03-01', mode: 'test' }); assert.equal(march.summary.find(row => row.provider === sale.payment.provider)!.returnedMinor, '30000');
});
test('finance warns about a legacy refund without a dated journal and rejects owner privilege bypass', async () => {
  const sale = await financeFixture('2041-01-01T00:00:00Z'); await db.payment.update({ where: { id: sale.payment.id }, data: { status: 'REFUNDED', refundedMinor: sale.payment.amountMinor } });
  const report = await financeReport(db, sale.owner.id, { from: '2041-01-01', to: '2041-01-01', mode: 'test' }); assert.equal(report.summary.find(row => row.provider === sale.payment.provider)!.returnedMinor, '0'); assert.equal(report.reconciliation.find(row => row.provider === sale.payment.provider)!.differenceMinor, String(sale.payment.amountMinor));
  const support = await db.user.create({ data: { email: `${randomUUID()}@example.test`, role: 'SUPPORT' } }); await assert.rejects(financeReport(db, support.id, {}), /forbidden/);
  await db.user.update({ where: { id: sale.owner.id }, data: { role: 'BUYER' } }); await assert.rejects(financeReport(db, sale.owner.id, {}), /forbidden/);
});
test('finance bonus journal uses its event date and source payment mode without doubling entries or calling reserves expenses', async () => {
  const sale = await financeFixture('2042-01-01T00:00:00Z');
  await db.orderItem.update({ where: { id: sale.order.items[0].id }, data: { unitPriceMinor: sale.order.items[0].unitPriceMinor + 623, bonusSpentPoints: 5, couponDiscountMinor: 123 } });
  const lot = await db.bonusLot.create({ data: { orderItemId: sale.order.items[0].id, amount: 10, remaining: 10, availableAt: new Date('2042-01-16T00:00:00Z'), expiresAt: new Date('2043-01-16T00:00:00Z') } });
  await db.bonusEntry.createMany({ data: [{ lotId: lot.id, eventKey: randomUUID(), kind: 'EARN', points: 10, createdAt: new Date('2042-01-01T00:00:00Z') }, { lotId: lot.id, eventKey: randomUUID(), kind: 'RESERVE', points: -4, createdAt: new Date('2042-01-02T00:00:00Z') }, { lotId: lot.id, eventKey: randomUUID(), kind: 'RESTORE', points: 4, createdAt: new Date('2042-01-02T23:59:59.999Z') }] });
  const report = await financeReport(db, sale.owner.id, { from: '2042-01-01', to: '2042-01-02', mode: 'test' }); assert.deepEqual(report.bonuses.map(row => [row.kind, row.points]), [['EARN', '10'], ['RESERVE', '-4'], ['RESTORE', '4']]); assert.equal(report.purchaseAdjustments[0].spentPoints, '5'); assert.equal(report.purchaseAdjustments[0].couponDiscountMinor, '123');
  assert.deepEqual((await financeReport(db, sale.owner.id, { from: '2042-01-01', to: '2042-01-02' })).bonuses, []);
});
test('finance excludes a confirmed refund from another merchant and flags its inconsistent identity', async () => {
  const sale = await financeFixture('2043-01-01T00:00:00Z'); const refund = await financeRefund(sale, '2043-01-02T00:00:00Z', 123); await db.refund.update({ where: { id: refund.id }, data: { providerAccountId: 'wrong-merchant' } });
  const report = await financeReport(db, sale.owner.id, { from: '2043-01-01', to: '2043-01-02', mode: 'test' }); assert.equal(report.summary.find(row => row.provider === sale.payment.provider)!.returnedMinor, '0'); assert.notEqual(report.invalidConfirmedRefunds, '0');
});
test('finance pagination preserves full totals and oversized exports fail instead of silently truncating', async () => {
  const owner = await db.user.create({ data: { email: `${randomUUID()}@example.test`, role: 'ADMIN' } }), date = new Date('2048-01-01T00:00:00Z'), provider = `fin-${randomUUID().slice(0, 20)}`, ids = Array.from({ length: 5001 }, () => randomUUID());
  await db.order.createMany({ data: ids.map(id => ({ id, userId: owner.id, totalMinor: 100, status: 'DELIVERED' as const, paidAt: date })) });
  await db.payment.createMany({ data: ids.map(orderId => ({ orderId, provider, providerAccountId: 'local', providerPaymentId: randomUUID(), idempotencyKey: randomUUID(), amountMinor: 100, testMode: true, status: 'SUCCEEDED' as const, verifiedAt: date })) });
  const filters = { from: '2048-01-01', to: '2048-01-01', mode: 'test' };
  const first = await financeReport(db, owner.id, filters), second = await financeReport(db, owner.id, { ...filters, page: '2' });
  assert.equal(first.events.length, 50); assert.equal(first.hasNext, true); assert.equal(first.summary.find(row => row.provider === provider)!.receivedMinor, '500100'); assert.equal(second.summary.find(row => row.provider === provider)!.receivedMinor, '500100'); assert.equal(first.events.some(row => second.events.some(other => other.id === row.id)), false);
  await assert.rejects(financeReport(db, owner.id, filters, 'export'), /export_limit/);
});

import { changeContent, contentDetail, contentVersionPreview, publishedContent } from '../../src/lib/content/service';
import { defaultContent } from '../../src/lib/content/defaults';
async function contentOwner() { return db.user.create({ data: { email: `${randomUUID()}@example.test`, role: 'ADMIN' } }); }
test('CMS draft is private until published; baseline rollback and repeated publication preserve history', async () => {
  const owner = await contentOwner(), body = defaultContent('faq'); body.intro = 'Private CMS first draft';
  const saved = await changeContent(db, owner.id, { action: 'save', key: 'faq', requestKey: randomUUID(), expectedRevision: 0, payload: body });
  assert.equal((await publishedContent(db, 'faq')).intro, defaultContent('faq').intro);
  const publish = { action: 'publish', key: 'faq', expectedRevision: saved.revision, requestKey: randomUUID(), versionId: saved.versionId };
  const result = await changeContent(db, owner.id, publish); assert.equal((await publishedContent(db, 'faq')).intro, body.intro); assert.deepEqual(await changeContent(db, owner.id, publish), result);
  const detail = await contentDetail(db, owner.id, 'faq'); assert.equal(detail.draft, null); assert.equal(detail.actions.length, 3);
  const baseline = detail.versions.find(version => version.number === 0)!;
  await changeContent(db, owner.id, { action: 'rollback', key: 'faq', expectedRevision: result.revision, requestKey: randomUUID(), versionId: baseline.id });
  assert.equal((await publishedContent(db, 'faq')).intro, defaultContent('faq').intro);
});
test('CMS concurrent draft editors cannot overwrite one another and stale or foreign versions cannot publish', async () => {
  const owner = await contentOwner(), base = defaultContent('installation');
  const commands = ['Editor A', 'Editor B'].map(intro => ({ action: 'save', key: 'installation', expectedRevision: 0, requestKey: randomUUID(), payload: { ...base, intro } }));
  const results = await Promise.allSettled(commands.map(command => changeContent(db, owner.id, command))); assert.equal(results.filter(result => result.status === 'fulfilled').length, 1);
  const index = results.findIndex(result => result.status === 'fulfilled'), winner = results[index]; if (winner.status !== 'fulfilled') throw new Error();
  assert.deepEqual(await changeContent(db, owner.id, commands[index]), winner.value);
  await assert.rejects(changeContent(db, owner.id, { action: 'publish', key: 'installation', expectedRevision: 0, requestKey: randomUUID(), versionId: winner.value.versionId }), /conflict/);
  const faq = await contentDetail(db, owner.id, 'faq');
  await assert.rejects(changeContent(db, owner.id, { action: 'publish', key: 'installation', expectedRevision: winner.value.revision, requestKey: randomUUID(), versionId: faq.published!.id }), /not_found/);
});
test('CMS rollback retains a newer draft, rejects never-published targets and DB protects immutable history/pointers', async () => {
  const owner = await contentOwner(), detail = await contentDetail(db, owner.id, 'installation');
  const first = await changeContent(db, owner.id, { action: 'publish', key: 'installation', expectedRevision: detail.revision, requestKey: randomUUID(), versionId: detail.draft!.id });
  const newer = await changeContent(db, owner.id, { action: 'save', key: 'installation', expectedRevision: first.revision, requestKey: randomUUID(), payload: { ...defaultContent('installation'), intro: 'A new private draft' } });
  const baseline = detail.versions.find(version => version.number === 0)!;
  const rolled = await changeContent(db, owner.id, { action: 'rollback', key: 'installation', expectedRevision: newer.revision, requestKey: randomUUID(), versionId: baseline.id });
  assert.equal((await contentDetail(db, owner.id, 'installation')).draft!.id, newer.versionId);
  await assert.rejects(changeContent(db, owner.id, { action: 'rollback', key: 'installation', expectedRevision: rolled.revision, requestKey: randomUUID(), versionId: newer.versionId }), /conflict/);
  await assert.rejects(db.contentVersion.update({ where: { id: newer.versionId }, data: { payload: {} } }));
  const action = await db.contentAction.findFirstOrThrow({ where: { versionId: newer.versionId } }); await assert.rejects(db.contentAction.delete({ where: { id: action.id } }));
  const faq = await contentDetail(db, owner.id, 'faq'); await assert.rejects(db.contentDocument.update({ where: { key: 'installation' }, data: { publishedVersionId: faq.published!.id } }));
  await assert.rejects(db.contentDocument.update({ where: { key: 'installation' }, data: { revision: 0 } }));
});
test('CMS checks current owner role and binds request keys to actor, document and exact command', async () => {
  const owner = await contentOwner(), detail = await contentDetail(db, owner.id, 'faq'), key = randomUUID();
  const command = { action: 'save', key: 'faq', expectedRevision: detail.revision, requestKey: key, payload: { ...defaultContent('faq'), intro: 'Owner only draft' } };
  const saved = await changeContent(db, owner.id, command);
  await assert.rejects(changeContent(db, owner.id, { ...command, payload: { ...command.payload, intro: 'Changed key reuse' } }), /conflict/);
  const another = await contentOwner(); await assert.rejects(changeContent(db, another.id, command), /conflict/);
  for (const role of ['SUPPORT', 'BUYER'] as const) {
    const user = await db.user.create({ data: { email: `${randomUUID()}@example.test`, role } });
    await assert.rejects(contentDetail(db, user.id, 'faq'), /forbidden/); await assert.rejects(contentVersionPreview(db, user.id, 'faq', saved.versionId), /forbidden/); await assert.rejects(changeContent(db, user.id, command), /forbidden/);
  }
  await db.user.update({ where: { id: owner.id }, data: { role: 'SUPPORT' } }); await assert.rejects(changeContent(db, owner.id, command), /forbidden/);
});
test('CMS audit failure rolls back the new version, pointer and action in one transaction', async () => {
  const owner = await contentOwner(), before = await contentDetail(db, owner.id, 'faq');
  await db.$executeRawUnsafe(`CREATE FUNCTION test_fail_content_audit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW."entityType" = 'ContentDocument' THEN RAISE EXCEPTION 'injected test failure'; END IF; RETURN NEW; END $$`);
  await db.$executeRawUnsafe('CREATE TRIGGER test_content_audit BEFORE INSERT ON "AuditLog" FOR EACH ROW EXECUTE FUNCTION test_fail_content_audit()');
  try { await assert.rejects(changeContent(db, owner.id, { action: 'save', key: 'faq', requestKey: randomUUID(), expectedRevision: before.revision, payload: { ...defaultContent('faq'), intro: 'Must not survive rollback' } })); }
  finally { await db.$executeRawUnsafe('DROP TRIGGER test_content_audit ON "AuditLog"'); await db.$executeRawUnsafe('DROP FUNCTION test_fail_content_audit()'); }
  const after = await contentDetail(db, owner.id, 'faq'); assert.equal(after.revision, before.revision); assert.equal(after.draft?.id, before.draft?.id); assert.equal(after.versions.length, before.versions.length); assert.equal(after.actions.length, before.actions.length);
});

import { infoKeys } from '../../src/lib/content/schema';
test('CMS information pages keep drafts private and publish/roll back their own original texts', async () => {
  const owner = await contentOwner();
  for (const key of infoKeys) {
    const initial = defaultContent(key); if (initial.kind !== 'article') throw new Error();
    const text = key === 'offer' ? `Оферта ${'Условия договора. '.repeat(7000).trimEnd()}` : `Private article ${key}`;
    const payload = { ...initial, paragraphs: [text], ...(key === 'offer' ? { bodyHtml: `<p><strong>${text}</strong></p>` } : {}) };
    const saved = await changeContent(db, owner.id, { action: 'save', key, expectedRevision: 0, requestKey: randomUUID(), payload });
    assert.deepEqual(await publishedContent(db, key), initial);
    const pub = await changeContent(db, owner.id, { action: 'publish', key, expectedRevision: saved.revision, requestKey: randomUUID(), versionId: saved.versionId });
    assert.deepEqual(await publishedContent(db, key), payload);
    const baseline = (await contentDetail(db, owner.id, key)).versions.find(version => version.number === 0)!;
    await changeContent(db, owner.id, { action: 'rollback', key, expectedRevision: pub.revision, requestKey: randomUUID(), versionId: baseline.id });
    assert.deepEqual(await publishedContent(db, key), initial);
  }
});
test('CMS information pages reject the wrong payload kind and cross-page publication/preview', async () => {
  const owner = await contentOwner(), about = await contentDetail(db, owner.id, 'about'), contacts = await contentDetail(db, owner.id, 'contacts');
  await assert.rejects(changeContent(db, owner.id, { action: 'save', key: 'about', expectedRevision: about.revision, requestKey: randomUUID(), payload: defaultContent('installation') }), /invalid/);
  await assert.rejects(changeContent(db, owner.id, { action: 'save', key: 'installation', expectedRevision: 0, requestKey: randomUUID(), payload: defaultContent('about') }), /invalid/);
  await assert.rejects(changeContent(db, owner.id, { action: 'publish', key: 'about', expectedRevision: about.revision, requestKey: randomUUID(), versionId: contacts.published!.id }), /not_found/);
  await assert.rejects(contentVersionPreview(db, owner.id, 'about', contacts.published!.id), /not_found/);
  await assert.rejects(db.contentDocument.create({ data: { key: 'unapproved-page' } }));
  assert.equal((await contentDetail(db, owner.id, 'about')).revision, about.revision);
});

import { postSupplierLedger } from '../../src/lib/supplier-ledger/service';
import { supplierLedgerAccounts, supplierLedgerReport } from '../../src/lib/supplier-ledger/report';
async function ledgerFixture(amount = '100', rubCost: string | null = '9000') {
  const owner = await contentOwner(), externalAccountId = randomUUID();
  const command = { action: 'create', requestKey: randomUUID(), label: 'Supplier accounting test', supplier: 'tsim', externalAccountId, currency: 'USD', testMode: true, amount, rubCost, estimated: false, reference: randomUUID(), reason: 'Opening fixture', occurredAt: '2020-01-01T00:00:00Z' };
  const created = await postSupplierLedger(db, owner.id, command);
  return { owner, externalAccountId, command, created };
}
async function ledgerPost(sample: Awaited<ReturnType<typeof ledgerFixture>>, kind: string, amount: string, extra: Record<string, unknown> = {}) {
  const last = await db.supplierLedgerEntry.findFirstOrThrow({ where: { accountId: sample.created.accountId }, orderBy: { sequence: 'desc' } });
  return postSupplierLedger(db, sample.owner.id, { action: 'entry', accountId: sample.created.accountId, expectedSequence: last.sequence, kind, amount, rubCost: null, estimated: false, reference: randomUUID(), reason: 'Fixture movement', occurredAt: '2020-01-02T00:00:00Z', requestKey: randomUUID(), operationId: null, originalPurchaseId: null, recordedPlanId: null, ...extra });
}
async function ledgerOperation(sample: Awaited<ReturnType<typeof ledgerFixture>>, marketplace = false) {
  const sale = await fixture();
  if (marketplace) await db.order.update({ where: { id: sale.order.id }, data: { channel: 'YANDEX_MARKET', channelAccountId: 'ledger-market', externalOrderId: randomUUID() } });
  return db.supplierOperation.create({ data: { orderItemId: sale.order.items[0].id, supplier: 'tsim', supplierAccountId: sample.externalAccountId, testMode: true, status: 'SUCCEEDED' }, include: { orderItem: true } });
}
test('finance exports paid units and later refunds with preserved TSim valuation', async () => {
  const sale = await financeFixture('2045-01-02T00:00:00Z');
  const item = sale.order.items[0];
  const sample = await ledgerFixture();
  const operation = await db.supplierOperation.create({ data: {
    orderItemId: item.id, supplier: 'tsim', supplierAccountId: sample.externalAccountId, testMode: true, status: 'SUCCEEDED',
  } });
  const purchase = await ledgerPost(sample, 'PURCHASE', '10', { operationId: operation.id });
  const command = { action: 'topup', accountId: sample.created.accountId, requestKey: randomUUID(), amount: '10', rubCost: '1100' };
  const topup = await postSupplierLedger(db, sample.owner.id, command);
  assert.deepEqual(await postSupplierLedger(db, sample.owner.id, command), topup);
  const balance = await db.supplierLedgerEntry.findUniqueOrThrow({ where: { id: topup.entryId } });
  assert.equal(balance.balanceRubMinor, 920000n);
  await ledgerPost(sample, 'COMPENSATION', '4', { originalPurchaseId: purchase.entryId, occurredAt: new Date().toISOString() });

  const refund = await financeRefund(sale, '2045-01-05T00:00:00Z', item.cashPaidMinor!);
  await db.refundItem.create({ data: {
    refundId: refund.id, orderItemId: item.id, status: 'REFUNDED', cashMinor: item.cashPaidMinor!, restorePoints: 0, cancelPoints: 0,
  } });
  const purchases = await financeReport(db, sale.owner.id, { from: '2045-01-02', to: '2045-01-02', mode: 'test' }, 'export');
  assert.equal(purchases.items.totals[0].sold, '2');
  assert.equal(purchases.items.totals[0].salesMinor, '100001');
  assert.equal(purchases.items.totals[0].procurementMinor, '90000');
  assert.equal(purchases.items.totals[0].missingProcurement, '1');
  const refunds = await financeReport(db, sale.owner.id, { from: '2045-01-05', to: '2045-01-05', mode: 'test' }, 'export');
  assert.equal(refunds.items.totals[0].sold, '0');
  assert.equal(refunds.items.totals[0].refunded, '1');
  assert.equal(refunds.items.rows[0].kind, 'REFUND');
  assert.equal(refunds.items.rows[0].paidAt, '2045-01-02T00:00:00.000Z');
  assert.equal(refunds.items.rows[0].compensationMinor, '36000');
});
test('supplier ledger freezes purchase cost and compensates at the original rate after later funding', async () => {
  const sample = await ledgerFixture();
  await ledgerPost(sample, 'TOPUP', '100', { rubCost: '11000' });
  const operation = await ledgerOperation(sample), purchase = await ledgerPost(sample, 'PURCHASE', '10', { operationId: operation.id, recordedPlanId: operation.orderItem.supplierPlanId });
  assert.equal((await db.supplierLedgerEntry.findUniqueOrThrow({ where: { id: purchase.entryId } })).rubCostMinor, 100000n);
  await ledgerPost(sample, 'TOPUP', '100', { rubCost: '14000' });
  const refund = await ledgerPost(sample, 'COMPENSATION', '7', { originalPurchaseId: purchase.entryId });
  assert.equal((await db.supplierLedgerEntry.findUniqueOrThrow({ where: { id: refund.entryId } })).rubCostMinor, 70000n);
  const original = await db.supplierLedgerEntry.findUniqueOrThrow({ where: { id: purchase.entryId } }); assert.equal(original.rubCostMinor, 100000n);
  await assert.rejects(ledgerPost(sample, 'COMPENSATION', '4', { originalPurchaseId: purchase.entryId }), /invalid/);
  const rest = await ledgerPost(sample, 'COMPENSATION', '3', { originalPurchaseId: purchase.entryId }); assert.equal((await db.supplierLedgerEntry.findUniqueOrThrow({ where: { id: rest.entryId } })).rubCostMinor, 30000n);
});
test('supplier ledger covers website and market charges, reveals duplicate operation IDs and SKU mismatches', async () => {
  const sample = await ledgerFixture(), web = await ledgerOperation(sample), market = await ledgerOperation(sample, true);
  await ledgerPost(sample, 'PURCHASE', '10', { operationId: web.id, recordedPlanId: web.orderItem.supplierPlanId });
  await ledgerPost(sample, 'PURCHASE', '10', { operationId: market.id, recordedPlanId: 'wrong-package' });
  await ledgerPost(sample, 'PURCHASE', '10', { operationId: web.id, recordedPlanId: web.orderItem.supplierPlanId });
  await ledgerPost(sample, 'FEE', '1', { operationId: web.id }); await ledgerPost(sample, 'PURCHASE', '1');
  const report = await supplierLedgerReport(db, sample.owner.id, sample.created.accountId); assert.equal(report.diagnostics.duplicateOperations.length, 1); assert.equal(report.diagnostics.duplicateOperations[0].charges, 2); assert.equal(report.diagnostics.wrongPackage, 1); assert.equal(report.diagnostics.unmatched, 1); assert.equal(report.diagnostics.missingMovements, 0);
  assert.ok(report.entries.some(entry => entry.channel === 'YANDEX_MARKET')); assert.ok(report.entries.some(entry => entry.channel === 'WEBSITE'));
});
test('supplier ledger replay and references are idempotent and parallel debits cannot overdraw or erase history', async () => {
  const sample = await ledgerFixture(); assert.deepEqual(await postSupplierLedger(db, sample.owner.id, sample.command), sample.created);
  const input = { action: 'entry', accountId: sample.created.accountId, expectedSequence: 1, kind: 'PURCHASE', amount: '80', rubCost: null, estimated: false, reference: 'same-charge', reason: 'Concurrent test', occurredAt: '2020-01-02T00:00:00Z', requestKey: randomUUID(), operationId: null, originalPurchaseId: null, recordedPlanId: null };
  const winner = await postSupplierLedger(db, sample.owner.id, input); assert.deepEqual(await postSupplierLedger(db, sample.owner.id, input), winner);
  await assert.rejects(postSupplierLedger(db, sample.owner.id, { ...input, requestKey: randomUUID(), expectedSequence: 2 }), /conflict/);
  const attempts = await Promise.allSettled([ledgerPost(sample, 'DEBIT', '15'), ledgerPost(sample, 'DEBIT', '15')]); assert.equal(attempts.filter(result => result.status === 'fulfilled').length, 1);
  const report = await supplierLedgerReport(db, sample.owner.id, sample.created.accountId); assert.equal(report.last!.balanceAtoms, '5000000');
  await assert.rejects(ledgerPost(sample, 'DEBIT', '6'), /invalid/); await assert.rejects(ledgerPost(sample, 'CREDIT', '1', { occurredAt: '2019-01-01T00:00:00Z', rubCost: '90' }), /conflict/);
  await assert.rejects(db.supplierLedgerEntry.update({ where: { id: winner.entryId }, data: { amountAtoms: 1n } })); await assert.rejects(db.supplierLedgerEntry.delete({ where: { id: winner.entryId } }));
});
test('supplier ledger keeps unknown valuation null, records a manual balance comparison and marks stale comparisons', async () => {
  const sample = await ledgerFixture('50', null), first = await ledgerPost(sample, 'PURCHASE', '10');
  assert.equal((await db.supplierLedgerEntry.findUniqueOrThrow({ where: { id: first.entryId } })).rubCostMinor, null);
  await ledgerPost(sample, 'CHECK', '39'); let report = await supplierLedgerReport(db, sample.owner.id, sample.created.accountId);
  assert.equal(report.check!.differenceAtoms, '1000000'); assert.equal(report.check!.current, true); assert.equal(report.last!.balanceRubMinor, null); assert.equal(report.diagnostics.unknownCosts, 1);
  await ledgerPost(sample, 'TOPUP', '1', { rubCost: '90' }); report = await supplierLedgerReport(db, sample.owner.id, sample.created.accountId); assert.equal(report.last!.balanceRubMinor, null); assert.equal(report.check!.current, false);
  await ledgerPost(sample, 'DEBIT', '41'); report = await supplierLedgerReport(db, sample.owner.id, sample.created.accountId); assert.equal(report.last!.balanceAtoms, '0'); assert.equal(report.last!.balanceRubMinor, '0');
});
test('supplier ledger rejects cross-account/mode links, wrong compensation origins and support access', async () => {
  const sample = await ledgerFixture(), other = await ledgerFixture(), op = await ledgerOperation(other);
  await assert.rejects(ledgerPost(sample, 'PURCHASE', '1', { operationId: op.id }), /conflict/);
  const ownOp = await ledgerOperation(sample); await db.supplierOperation.update({ where: { id: ownOp.id }, data: { testMode: false } }); await assert.rejects(ledgerPost(sample, 'PURCHASE', '1', { operationId: ownOp.id }), /conflict/); await db.supplierOperation.update({ where: { id: ownOp.id }, data: { testMode: null } }); await assert.rejects(ledgerPost(sample, 'PURCHASE', '1', { operationId: ownOp.id }), /conflict/);
  const another = await ledgerPost(other, 'PURCHASE', '1'); await assert.rejects(ledgerPost(sample, 'COMPENSATION', '1', { originalPurchaseId: another.entryId }), /not_found/);
  const support = await db.user.create({ data: { email: `${randomUUID()}@example.test`, role: 'SUPPORT' } });
  await assert.rejects(postSupplierLedger(db, support.id, sample.command), /forbidden/); await assert.rejects(supplierLedgerAccounts(db, support.id), /forbidden/); await assert.rejects(supplierLedgerReport(db, support.id, sample.created.accountId), /forbidden/);
});
test('supplier ledger audit failure leaves no account or initial entry behind', async () => {
  const owner = await contentOwner(), externalAccountId = randomUUID();
  await db.$executeRawUnsafe(`CREATE FUNCTION test_fail_supplier_audit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW."entityType" = 'SupplierLedgerEntry' THEN RAISE EXCEPTION 'injected test failure'; END IF; RETURN NEW; END $$`);
  await db.$executeRawUnsafe('CREATE TRIGGER test_supplier_audit BEFORE INSERT ON "AuditLog" FOR EACH ROW EXECUTE FUNCTION test_fail_supplier_audit()');
  try { await assert.rejects(postSupplierLedger(db, owner.id, { action: 'create', requestKey: randomUUID(), label: 'Must rollback', supplier: 'tsim', externalAccountId, currency: 'USD', testMode: true, amount: '100', rubCost: '9000', estimated: false, reference: randomUUID(), reason: 'Injected failure', occurredAt: '2020-01-01T00:00:00Z' })); }
  finally { await db.$executeRawUnsafe('DROP TRIGGER test_supplier_audit ON "AuditLog"'); await db.$executeRawUnsafe('DROP FUNCTION test_fail_supplier_audit()'); }
  assert.equal(await db.supplierLedgerAccount.count({ where: { externalAccountId } }), 0);
});

async function claimFixture(options?: { points?: number; twoItems?: boolean }) {
  const sample = await neutralPaidOrder(options);
  await db.order.update({ where: { id: sample.order.id }, data: { refundTimeZone: 'Europe/Moscow' } });
  const api = await import('../../src/lib/refund-claims/service');
  const read = await import('../../src/lib/refund-claims/read');
  const input = { orderItemId: sample.order.items[0].id, category: 'TECHNICAL', reason: 'Личные данные: secret-contact@example.test +79991234567 LPA:private', requestKey: randomUUID() };
  const buyer = { kind: 'buyer' as const, access: sample.access };
  return { ...sample, api, read, input, buyer };
}
async function claimAction(sample: Awaited<ReturnType<typeof claimFixture>>, id: string, action: string, message = '', gateway?: NeutralGateway) {
  const claim = await db.refundClaim.findUniqueOrThrow({ where: { id } });
  return sample.api.changeRefundClaim(db, sample.adminUser.id, { id, expectedRevision: claim.revision, action, message, requestKey: randomUUID() }, gateway);
}
test('refund claims accept one request per owned position with concurrent replay, immutable history and no bank call', async () => {
  const s = await claimFixture(); const results = await Promise.all([s.api.createRefundClaim(db, s.buyer, s.order.id, s.input), s.api.createRefundClaim(db, s.buyer, s.order.id, s.input)]);
  assert.equal(results[0].id, results[1].id); assert.equal(await db.refundClaim.count({ where: { orderId: s.order.id } }), 1); assert.equal(s.gateway.refundCalls, 0);
  const claim = await db.refundClaim.findUniqueOrThrow({ where: { id: results[0].id } }); assert.equal(claim.cashMinor, s.order.items[0].cashPaidMinor);
  await assert.rejects(s.api.createRefundClaim(db, s.buyer, s.order.id, { ...s.input, requestKey: randomUUID() }));
  await assert.rejects(db.$executeRaw`UPDATE "RefundClaimEvent" SET type = 'FORGED' WHERE "claimId" = ${claim.id}::uuid`);
  await assert.rejects(db.$executeRaw`UPDATE "RefundClaim" SET "firstContactAt" = now() WHERE id = ${claim.id}::uuid`);
  const outsider = await db.user.create({ data: { email: `${randomUUID()}@example.test` } });
  await assert.rejects(s.api.createRefundClaim(db, { kind: 'buyer', access: { userId: outsider.id } }, s.order.id, s.input));
  await assert.rejects(s.read.buyerRefundClaims(db, { userId: outsider.id }, s.order.id));
});
test('timely claims survive day 14; only the disputed position bonuses remain held after day 15', async () => {
  const s = await claimFixture({ twoItems: true }), paidAt = new Date('2026-01-01T12:00:00Z');
  await db.order.update({ where: { id: s.order.id }, data: { paidAt, status: 'DELIVERED' } });
  await db.bonusLot.updateMany({ where: { orderItem: { orderId: s.order.id } }, data: { availableAt: new Date('2026-01-16T12:00:00Z'), expiresAt: new Date('2027-01-16T12:00:00Z'), frozenAt: null } });
  const made = await s.api.createRefundClaim(db, s.buyer, s.order.id, s.input, new Date('2026-01-15T20:59:59Z'));
  const claim = await db.refundClaim.findUniqueOrThrow({ where: { id: made.id } }); assert.equal(claim.submitBefore.toISOString(), '2026-01-15T21:00:00.000Z');
  const { loyaltyStateTx } = await import('../../src/lib/loyalty/ledger'); const loyaltyState = (_db: typeof db, userId: string, now: Date) => db.$transaction(tx => loyaltyStateTx(tx, userId, now)); const later = new Date('2026-01-17T12:00:00Z');
  const state = await loyaltyState(db, s.sale.user.id, later); assert.ok(state.frozenPoints > 0); assert.equal(state.availablePoints, 5);
  const view = await s.read.buyerRefundClaims(db, s.access, s.order.id, later); assert.equal(view.claims[0].status, 'OPEN'); assert.ok(view.unavailable?.includes('Срок подачи'));
  await assert.rejects(s.api.createRefundClaim(db, s.buyer, s.order.id, { ...s.input, orderItemId: s.order.items[1].id, requestKey: randomUUID() }, later));
  await claimAction(s, made.id, 'reject', 'Отказ после проверки');
  assert.equal((await loyaltyState(db, s.sale.user.id, later)).frozenPoints, 0);
});
test('support records a past timely first contact and cannot decide or read any private free text', async () => {
  const s = await claimFixture(), support = await db.user.create({ data: { email: `${randomUUID()}@example.test`, role: 'SUPPORT' } });
  await db.order.update({ where: { id: s.order.id }, data: { paidAt: new Date('2026-01-01T12:00:00Z') } });
  const made = await s.api.createRefundClaim(db, { kind: 'staff', userId: support.id }, s.order.id, { ...s.input, orderId: s.order.id, firstContactAt: '2026-01-10T12:00:00Z' }, new Date('2026-02-01T12:00:00Z'));
  await s.api.changeRefundClaim(db, support.id, { id: made.id, expectedRevision: 1, action: 'note', message: 'private-note@example.test', requestKey: randomUUID() });
  await assert.rejects(s.api.changeRefundClaim(db, support.id, { id: made.id, expectedRevision: 2, action: 'approve', message: '', requestKey: randomUUID() }));
  await claimAction(s, made.id, 'approve', 'private-decision@example.test');
  const view = await s.read.staffRefundClaims(db, support.id, true), text = JSON.stringify(view); for (const secret of ['secret-contact','79991234567','LPA:private','private-note','private-decision', s.sale.user.email]) assert.ok(!text.includes(secret));
  const own = await s.read.staffRefundClaims(db, s.adminUser.id, true); assert.ok(JSON.stringify(own).includes('secret-contact'));
  const buyer = await s.read.buyerRefundClaims(db, s.access, s.order.id); assert.equal(buyer.claims[0].reason, null); assert.ok(!JSON.stringify(buyer).includes('private-note')); assert.ok(JSON.stringify(buyer).includes('private-decision'));
});
test('owner approval without gateway does not mark a claim refunded; the confirmed exact cash operation completes it once', async () => {
  const s = await claimFixture({ points: 50 }), made = await s.api.createRefundClaim(db, s.buyer, s.order.id, s.input);
  await claimAction(s, made.id, 'approve'); await assert.rejects(claimAction(s, made.id, 'fund'));
  let claim = await db.refundClaim.findUniqueOrThrow({ where: { id: made.id } }); assert.equal(claim.status, 'APPROVED'); assert.equal(claim.refundId, null);
  const { requestRefund, processRefund, applyRefund } = await import('../../src/lib/payments/refunds');
  await assert.rejects(requestRefund(db, s.adminUser.id, { orderId: s.order.id, itemIds: [s.input.orderItemId], key: randomUUID(), reason: 'Bypass' }, s.gateway));
  const command = { id: made.id, expectedRevision: claim.revision, action: 'fund', message: '', requestKey: randomUUID() };
  const [a,b] = await Promise.all([s.api.changeRefundClaim(db, s.adminUser.id, command, s.gateway), s.api.changeRefundClaim(db, s.adminUser.id, command, s.gateway)]); assert.equal(a.id,b.id);
  claim = await db.refundClaim.findUniqueOrThrow({ where: { id: made.id } }); assert.ok(claim.refundId); assert.equal(claim.status, 'APPROVED');
  const refund = await db.refund.findUniqueOrThrow({ where: { id: claim.refundId! } }); assert.equal(refund.amountMinor, claim.cashMinor); assert.ok(!refund.reason.includes('secret-contact')); assert.equal(s.gateway.refundCalls, 0);
  await processRefund(db, s.gateway, refund.id); await applyRefund(db, [...s.gateway.refundRecords.values()][0], s.gateway);
  claim = await db.refundClaim.findUniqueOrThrow({ where: { id: made.id } }); assert.equal(claim.status, 'COMPLETED'); assert.equal(s.gateway.refundCalls, 1);
  assert.equal(await db.refundClaimEvent.count({ where: { claimId: claim.id, type: 'REFUND_CONFIRMED' } }), 1);
  assert.equal((await db.bonusLot.findUniqueOrThrow({ where: { id: s.source!.lot.id } })).remaining, 100);
});
test('canceled and uncertain bank outcomes keep claims open; only verified cancellation allows owner reconsideration', async () => {
  const s = await claimFixture(), made = await s.api.createRefundClaim(db, s.buyer, s.order.id, s.input);
  await claimAction(s, made.id, 'approve'); await claimAction(s, made.id, 'fund', '', s.gateway);
  let claim = await db.refundClaim.findUniqueOrThrow({ where: { id: made.id } });
  await assert.rejects(claimAction(s, made.id, 'reopen'));
  s.gateway.refundResult = 'CANCELED'; const { processRefund } = await import('../../src/lib/payments/refunds'); await processRefund(db, s.gateway, claim.refundId!);
  claim = await db.refundClaim.findUniqueOrThrow({ where: { id: made.id } }); assert.equal(claim.status, 'APPROVED'); assert.equal(claim.completedAt, null);
  await claimAction(s, made.id, 'reopen', 'Повторно проверим'); await claimAction(s, made.id, 'reject', 'Отказ');
  claim = await db.refundClaim.findUniqueOrThrow({ where: { id: made.id } }); assert.equal(claim.refundId, null); assert.equal(claim.status, 'REJECTED');
  assert.equal(await db.refundClaimEvent.count({ where: { claimId: claim.id, type: 'REFUND_CANCELED' } }), 1);
});
test('zero-cash position claim completes without any bank refund while other positions stay paid', async () => {
  const s = await claimFixture({ twoItems: true, points: 50 });
  // Snapshot fixture: the first position is entirely covered by discount and reserved points.
  await db.orderItem.update({ where: { id: s.order.items[0].id }, data: { cashPaidMinor: 0, couponDiscountMinor: s.order.items[0].unitPriceMinor - s.order.items[0].bonusSpentPoints * 100 } });
  await db.orderItem.update({ where: { id: s.order.items[1].id }, data: { cashPaidMinor: s.order.totalMinor, unitPriceMinor: s.order.totalMinor } });
  const made = await s.api.createRefundClaim(db, s.buyer, s.order.id, s.input); await claimAction(s, made.id, 'approve'); await claimAction(s, made.id, 'fund');
  const claim = await db.refundClaim.findUniqueOrThrow({ where: { id: made.id } }); assert.equal(claim.status, 'COMPLETED'); assert.equal(claim.cashMinor, 0); assert.equal(claim.refundId, null);
  assert.equal(await db.refund.count({ where: { orderId: s.order.id } }), 0); assert.equal(s.gateway.refundCalls, 0);
  assert.equal((await db.bonusLot.findUniqueOrThrow({ where: { id: s.source!.lot.id } })).remaining, 100);
  assert.ok((await db.orderItem.findUniqueOrThrow({ where: { id: s.order.items[0].id } })).refundedAt); assert.equal((await db.orderItem.findUniqueOrThrow({ where: { id: s.order.items[1].id } })).refundedAt, null);
});
test('claim audit failure rolls back the case and rejects stale owner decisions without losing the first response', async () => {
  const s = await claimFixture();
  await db.$executeRawUnsafe(`CREATE FUNCTION fail_claim_audit_test() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.action = 'refund_claim.created' THEN RAISE EXCEPTION 'injected audit failure'; END IF; RETURN NEW; END $$`);
  await db.$executeRawUnsafe(`CREATE TRIGGER fail_claim_audit_test BEFORE INSERT ON "AuditLog" FOR EACH ROW EXECUTE FUNCTION fail_claim_audit_test()`);
  try { await assert.rejects(s.api.createRefundClaim(db, s.buyer, s.order.id, s.input)); assert.equal(await db.refundClaim.count({ where: { orderId: s.order.id } }), 0); }
  finally { await db.$executeRawUnsafe('DROP TRIGGER fail_claim_audit_test ON "AuditLog"'); await db.$executeRawUnsafe('DROP FUNCTION fail_claim_audit_test()'); }
  const made = await s.api.createRefundClaim(db, s.buyer, s.order.id, s.input);
  await claimAction(s, made.id, 'approve', 'First decision');
  await assert.rejects(s.api.changeRefundClaim(db, s.adminUser.id, { id: made.id, expectedRevision: 1, action: 'reject', message: 'Stale second decision', requestKey: randomUUID() }));
  assert.equal((await db.refundClaim.findUniqueOrThrow({ where: { id: made.id } })).publicDecision, 'First decision');
});

async function supportFixture(){const sample=await fixture();const owner=await db.user.create({data:{email:`${randomUUID()}@example.test`,role:'ADMIN'}}),agent=await db.user.create({data:{email:`${randomUUID()}@example.test`,role:'SUPPORT'}});const api=await import('../../src/lib/support/service'),read=await import('../../src/lib/support/read');return {...sample,owner,agent,api,read,access:{userId:sample.user.id}};}
async function supportAction(s:Awaited<ReturnType<typeof supportFixture>>,id:string,action:string,extra:Record<string,unknown>={},actorId=s.owner.id){const row=await db.supportThread.findUniqueOrThrow({where:{id}});return s.api.staffSupportAction(db,actorId,id,{action,expectedRevision:row.revision,requestKey:randomUUID(),...extra});}
test('support guest delivery is durable and deduplicated; only the valid browser or subsequently proven account owns the dialogue',async()=>{
 const s=await supportFixture(),guest=await createGuestSession(db),other=await createGuestSession(db),access={guestSessionId:guest.id},input={category:'TROUBLE',text:'Роуминг включён, сети нет',requestKey:randomUUID()};
 const [a,b]=await Promise.all([s.api.startSupportThread(db,access,input),s.api.startSupportThread(db,access,input)]);assert.equal(a.id,b.id);assert.equal(await db.supportMessage.count({where:{threadId:a.id,sender:'BUYER'}}),1);
 await assert.rejects(s.read.buyerSupportDetail(db,{guestSessionId:other.id},a.id));await assert.rejects(s.api.startSupportThread(db,access,{...input,requestKey:randomUUID(),orderId:s.order.id}));
 await s.api.claimSupportGuest(db,{userId:s.user.id,guestSessionId:guest.id});assert.equal((await s.read.buyerSupportDetail(db,s.access,a.id)).id,a.id);await assert.rejects(s.read.buyerSupportDetail(db,access,a.id));
 const expired=await createGuestSession(db);await db.guestSession.update({where:{id:expired.id},data:{expiresAt:new Date(0)}});await assert.rejects(s.api.startSupportThread(db,{guestSessionId:expired.id},{...input,requestKey:randomUUID()}));
});
test('published FAQ waits three seconds, persists its snapshot and helpful feedback does not silently close a support thread',async()=>{
 const s=await supportFixture(),now=new Date(),made=await s.api.startSupportThread(db,s.access,{category:'ABOUT',faqId:'compatibility',requestKey:randomUUID()},now);
 let row=await s.read.buyerSupportDetail(db,s.access,made.id,undefined,new Date(now.getTime()+2999));assert.equal(row.messages.filter(m=>m.sender==='FAQ').length,0);assert.ok(row.pendingFaqUntil);
 row=await s.read.buyerSupportDetail(db,s.access,made.id,undefined,new Date(now.getTime()+3000));assert.equal(row.messages.filter(m=>m.sender==='FAQ').length,1);assert.equal(row.pendingFaqUntil,null);
 await s.api.buyerSupportAction(db,s.access,made.id,{action:'helpful',requestKey:randomUUID()});assert.equal((await db.supportThread.findUniqueOrThrow({where:{id:made.id}})).status,'SELF_SERVICE');
 await s.api.buyerSupportAction(db,s.access,made.id,{action:'close',requestKey:randomUUID()},new Date(now.getTime()+3001));assert.equal((await db.supportThread.findUniqueOrThrow({where:{id:made.id}})).closedBy,'BUYER');
 await assert.rejects(s.api.startSupportThread(db,s.access,{category:'PAYMENT',faqId:'compatibility',requestKey:randomUUID()}));
});
test('support DTO excludes originals and contacts; owner can publish a checked staff version and internal notes stay out of buyer SQL',async()=>{
 const s=await supportFixture(),secret='LPA:1$private.example$secret +79991234567 private-mail@example.test',made=await s.api.startSupportThread(db,s.access,{category:'INSTALLATION',text:secret,requestKey:randomUUID()});
 await supportAction(s,made.id,'take',{},s.agent.id);await supportAction(s,made.id,'note',{text:'Внутреннее обсуждение'},s.agent.id);await supportAction(s,made.id,'reply',{text:'Откройте настройки мобильной сети.'},s.agent.id);
 const staff=await s.read.staffSupportDetail(db,s.agent.id,made.id),owner=await s.read.staffSupportDetail(db,s.owner.id,made.id),buyer=await s.read.buyerSupportDetail(db,s.access,made.id);
 assert.ok(!JSON.stringify(staff).includes('private-mail'));assert.ok(!JSON.stringify(staff).includes('79991234567'));assert.ok(!JSON.stringify(staff).includes('LPA:'));assert.ok(!JSON.stringify(staff).includes(s.user.email));assert.ok(JSON.stringify(owner).includes(secret));assert.ok(!JSON.stringify(buyer).includes('Внутреннее обсуждение'));
 const original=owner.messages.find(m=>m.sender==='BUYER')!;await assert.rejects(supportAction(s,made.id,'review',{messageId:original.id,text:'Подключение не работает'},s.agent.id));await supportAction(s,made.id,'review',{messageId:original.id,text:'Подключение не работает'});
 assert.ok(JSON.stringify(await s.read.staffSupportDetail(db,s.agent.id,made.id)).includes('Подключение не работает'));assert.equal((await db.supportMessage.findUniqueOrThrow({where:{id:original.id}})).body,secret);
 await assert.rejects(db.supportMessage.update({where:{id:original.id},data:{body:'Перезаписано'}}));
});
test('two agents cannot claim or overwrite the same support revision and notifications are queued without message contents',async()=>{
 const s=await supportFixture(),second=await db.user.create({data:{email:`${randomUUID()}@example.test`,role:'SUPPORT'}}),made=await s.api.startSupportThread(db,s.access,{category:'PAYMENT',text:'Позовите сотрудника',requestKey:randomUUID()});
 const results=await Promise.allSettled([s.agent.id,second.id].map(actor=>s.api.staffSupportAction(db,actor,made.id,{action:'take',expectedRevision:1,requestKey:randomUUID()})));assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
 const row=await db.supportThread.findUniqueOrThrow({where:{id:made.id}});await assert.rejects(s.api.staffSupportAction(db,s.user.id,made.id,{action:'reply',text:'Запрещено',expectedRevision:row.revision,requestKey:randomUUID()}));await assert.rejects(s.api.staffSupportAction(db,row.agentId!,made.id,{action:'reply',text:'Устаревший ответ',expectedRevision:1,requestKey:randomUUID()}));
 const {processSupportNotification}=await import('../../src/lib/support/notifications');const sent:string[]=[];await Promise.all([processSupportNotification(db,async id=>{sent.push(id);},made.id),processSupportNotification(db,async id=>{sent.push(id);},made.id)]);assert.deepEqual(sent,[made.id]);
 const job=await db.outbox.findFirstOrThrow({where:{topic:'support.notify',aggregateId:made.id}});assert.equal(job.status,'COMPLETED');assert.ok(!JSON.stringify(job).includes('Позовите'));
});
test('support keeps pending fulfillment and cash refunds open, then permits confirmed closure without itself refunding or purchasing',async()=>{
 const payment=await neutralPaidOrder(),s=await supportFixture(),access={userId:payment.sale.user.id};
 const made=await s.api.startSupportThread(db,access,{category:'TROUBLE',text:'Оплата есть, профиль не выдан',orderId:payment.order.id,requestKey:randomUUID()});await supportAction(s,made.id,'take');await supportAction(s,made.id,'reply',{text:'Проверяем выдачу.'});
 await assert.rejects(s.api.buyerSupportAction(db,access,made.id,{action:'close',requestKey:randomUUID()}));
 const {requestRefund,processRefund}=await import('../../src/lib/payments/refunds');const refund=await requestRefund(db,payment.adminUser.id,{orderId:payment.order.id,itemIds:[payment.order.items[0].id],key:randomUUID(),reason:'Test refund'},payment.gateway);
 await assert.rejects(supportAction(s,made.id,'close'));await processRefund(db,payment.gateway,refund.id);await s.api.buyerSupportAction(db,access,made.id,{action:'close',requestKey:randomUUID()});assert.equal((await db.supportThread.findUniqueOrThrow({where:{id:made.id}})).status,'CLOSED');assert.equal(payment.gateway.refundCalls,1);
});
test('support read receipts and pagination preserve history, and recognized contacts never appear in staff history pages',async()=>{
 const s=await supportFixture(),made=await s.api.startSupportThread(db,s.access,{category:'USAGE',text:'Первое сообщение',requestKey:randomUUID()});const row=await db.supportThread.findUniqueOrThrow({where:{id:made.id}});
 await db.supportMessage.createMany({data:Array.from({length:105},(_,i)=>({threadId:row.id,seq:row.lastSeq+i+1,sender:i%2?'BUYER':'AGENT',body:`raw-${i} a@example.ru`,safeBody:`сообщение ${i}`}))});await db.supportThread.update({where:{id:row.id},data:{lastSeq:row.lastSeq+105}});
 const last=await s.read.buyerSupportDetail(db,s.access,row.id);assert.equal(last.messages.length,100);assert.ok(last.hasEarlier);const first=await s.read.buyerSupportDetail(db,s.access,row.id,last.earlierThan!);assert.equal(new Set([...first.messages,...last.messages].map(m=>m.seq)).size,row.lastSeq+105);
 await s.read.markSupportRead(db,{buyer:s.access},row.id,9999);assert.equal((await s.read.listBuyerSupport(db,s.access))[0].unread,0);
 const safe=await s.read.staffSupportDetail(db,s.agent.id,row.id);assert.ok(!JSON.stringify(safe).includes('a@example.ru'));await assert.rejects(s.read.markSupportRead(db,{buyer:{userId:s.owner.id}},row.id,1));
});
test('support retention protects disputes, purges ordinary closed chats and replays external tombstones after a database restore',async()=>{
 const {mkdtemp,writeFile,readFile,rm}=await import('node:fs/promises'),{tmpdir}=await import('node:os'),{join}=await import('node:path'),{cleanupSupportThreads,replaySupportPurges}=await import('../../src/lib/support/cleanup');
 const dir=await mkdtemp(join(tmpdir(),'leto-support-')),file=join(dir,'purges.jsonl');await writeFile(file,'',{mode:0o600});
 try{
 const s=await supportFixture(),input={category:'ABOUT',text:'Содержимое для удаления',requestKey:randomUUID()},made=await s.api.startSupportThread(db,s.access,input);await supportAction(s,made.id,'take');await supportAction(s,made.id,'reply',{text:'Решено'});await supportAction(s,made.id,'close');
 const held=await s.api.startSupportThread(db,s.access,{category:'REFUND',text:'Материалы претензии',requestKey:randomUUID()});await supportAction(s,held.id,'take');await supportAction(s,held.id,'reply',{text:'Решено'});await supportAction(s,held.id,'close');
 const snapshot=await db.supportThread.findUniqueOrThrow({where:{id:made.id},include:{messages:true,actions:true}});
 await cleanupSupportThreads(db,file);assert.equal(await db.supportThread.count({where:{id:made.id}}),0);assert.equal(await db.supportThread.count({where:{id:held.id}}),1);assert.equal(await db.supportMessage.count({where:{threadId:made.id}}),0);assert.ok(!(await readFile(file,'utf8')).includes('Содержимое'));
 await assert.rejects(s.api.startSupportThread(db,s.access,input));
 // Recreate a pre-cleanup backup snapshot. Replaying the independent ledger must remove it again.
 const {messages,actions,...thread}=snapshot;await db.supportThread.create({data:thread});await db.supportMessage.createMany({data:messages});await db.supportAction.createMany({data:actions});await replaySupportPurges(db,file);assert.equal(await db.supportThread.count({where:{id:made.id}}),0);
 await supportAction(s,held.id,'release',{text:'Претензия урегулирована, отдельное хранение завершено'});await cleanupSupportThreads(db,file);assert.equal(await db.supportThread.count({where:{id:held.id}}),0);
 }finally{await rm(dir,{recursive:true,force:true});}
});
test('support rate limits and audit failure cannot leave a message or queue entry without its confirmed event',async()=>{
 const s=await supportFixture(),input={category:'ABOUT',text:'Транзакционная проверка',requestKey:randomUUID()};
 await db.$executeRawUnsafe(`CREATE FUNCTION fail_support_audit_test() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.action='support.created' THEN RAISE EXCEPTION 'injected audit failure'; END IF; RETURN NEW; END $$`);await db.$executeRawUnsafe(`CREATE TRIGGER fail_support_audit_test BEFORE INSERT ON "AuditLog" FOR EACH ROW EXECUTE FUNCTION fail_support_audit_test()`);
 try{await assert.rejects(s.api.startSupportThread(db,s.access,input));assert.equal(await db.supportThread.count({where:{userId:s.user.id}}),0);}finally{await db.$executeRawUnsafe('DROP TRIGGER fail_support_audit_test ON "AuditLog"');await db.$executeRawUnsafe('DROP FUNCTION fail_support_audit_test()');}
 const now=new Date(),windowStart=new Date(Math.floor(now.getTime()/60000)*60000);await db.authRateLimit.create({data:{key:`support:${s.user.id}`,windowStart,count:30,expiresAt:new Date(now.getTime()+60000)}});await assert.rejects(s.api.startSupportThread(db,s.access,input,now));assert.equal(await db.supportThread.count({where:{userId:s.user.id}}),0);
});

test('TSim page import creates unpublished plans without retail prices and preserves editorial decisions on resync', async () => {
  const { importTsimCatalogPage } = await import('../../src/lib/supplier/import-catalog');
  const planId = randomUUID().replaceAll('-', '');
  const plan = { channel_dataplan_id: planId, channel_dataplan_name: 'Provider name', price: '1.390', currency: 'USD', status: '1', day: 1, data_allowance: '500', day_data_allowance: '500', is_daily: true, can_query: 1, topup_support: 1, scheduled_activation: 0, time_zone: 'UTC +8:00', coverages: [{ country_code: 'AF', telecom_operator: [] }] };
  const page = { total: 2, per_page: '1', current_page: 1, last_page: 2, data: [plan] };
  await importTsimCatalogPage(db, page);
  const row = await db.plan.findUniqueOrThrow({ where: { supplier_supplierPlanId: { supplier: 'tsim', supplierPlanId: planId } }, include: { prices: true, coverages: true } });
  assert.equal(row.published, false); assert.equal(row.prices.length, 0); assert.equal(row.costAmount?.toString(), '1.39'); assert.equal(row.isDaily, true); assert.equal(row.highSpeedDailyMb?.toString(), '500'); assert.equal(row.coverages[0].countryCode, 'AF');
  await db.plan.update({ where: { id: row.id }, data: { name: 'Curated name', published: true, description: 'Owner description', prices: { create: { currency: 'RUB', amountMinor: 9900, active: true } } } });
  await importTsimCatalogPage(db, { ...page, data: [{ ...plan, price: '1.400', status: '0' }] });
  const updated = await db.plan.findUniqueOrThrow({ where: { id: row.id }, include: { prices: true } });
  assert.equal(updated.name, 'Curated name'); assert.equal(updated.description, 'Owner description'); assert.equal(updated.published, true); assert.equal(updated.supplierActive, false); assert.equal(updated.prices[0].amountMinor, 9900); assert.equal(updated.costAmount?.toString(), '1.4');
  await assert.rejects(importTsimCatalogPage(db, { ...page, data: [plan, plan] }));
  assert.equal((await db.plan.findUniqueOrThrow({ where: { id: row.id } })).costAmount?.toString(), '1.4');
  await importTsimCatalogPage(db, { ...page, current_page: 2, data: [{ ...plan, channel_dataplan_id: randomUUID().replaceAll('-', '') }] });
  assert.equal((await db.plan.findUniqueOrThrow({ where: { id: row.id } })).supplierActive, false);
});

test('TSim zero allowance means unknown and cannot become a zero-MB daily package or violate the positive limit constraint', async () => {
  const { importTsimCatalogPage } = await import('../../src/lib/supplier/import-catalog');
  const planId = randomUUID().replaceAll('-', '');
  const raw = { total: 1, per_page: '100', current_page: 1, last_page: 1, data: [{ channel_dataplan_id: planId, channel_dataplan_name: 'Unspecified unlimited package', price: '6.020', currency: 'USD', status: '1', day: 1, data_allowance: 0, day_data_allowance: 0, is_daily: true, can_query: 1, topup_support: 1, scheduled_activation: 0, time_zone: 'UTC +8:00', coverages: [{ country_code: 'AF', telecom_operator: [] }] }] };
  await importTsimCatalogPage(db, raw);
  const row = await db.plan.findUniqueOrThrow({ where: { supplier_supplierPlanId: { supplier: 'tsim', supplierPlanId: planId } } });
  assert.equal(row.dataAllowanceMb, null); assert.equal(row.highSpeedDailyMb, null); assert.equal(row.unlimited, false); assert.equal(row.published, false);
});

test('device compatibility uses private owner drafts, correct payload type, publication and rollback without exposing edits to buyers', async () => {
  const { defaultDevices } = await import('../../src/lib/devices/defaults');
  const { publishedContent, contentDetail, changeContent } = await import('../../src/lib/content/service');
  const owner = await contentOwner();
  const support = await db.user.create({ data: { email: `${randomUUID()}@example.test`, role: 'SUPPORT' } });
  const original = await publishedContent(db, 'compatibility');
  const body = structuredClone(defaultDevices); body.title = 'Owner reviewed devices'; body.groups[0].regions.china = 'CHECK';
  await assert.rejects(changeContent(db, support.id, { action: 'save', key: 'compatibility', expectedRevision: 0, requestKey: randomUUID(), payload: body }));
  const saved = await changeContent(db, owner.id, { action: 'save', key: 'compatibility', expectedRevision: 0, requestKey: randomUUID(), payload: body });
  assert.equal((await publishedContent(db, 'compatibility')).title, original.title);
  const detail = await contentDetail(db, owner.id, 'compatibility');
  await changeContent(db, owner.id, { action: 'publish', key: 'compatibility', expectedRevision: saved.revision, requestKey: randomUUID(), versionId: saved.versionId });
  assert.equal((await publishedContent(db, 'compatibility')).title, body.title);
  const baseline = detail.versions.find(version => version.number === 0)!;
  const latest = await contentDetail(db, owner.id, 'compatibility');
  await changeContent(db, owner.id, { action: 'rollback', key: 'compatibility', expectedRevision: latest.revision, requestKey: randomUUID(), versionId: baseline.id });
  assert.equal((await publishedContent(db, 'compatibility')).title, original.title);
  await assert.rejects(changeContent(db, owner.id, { action: 'save', key: 'compatibility', expectedRevision: latest.revision + 1, requestKey: randomUUID(), payload: { kind: 'article', title: 'Wrong', intro: 'Wrong', paragraphs: ['Wrong'] } }));
});

function supplierPage(plans: unknown[], total = plans.length, page = 1, size = 100) { return { total, per_page: String(size), current_page: page, last_page: Math.ceil(total / size), data: plans }; }
function supplierPlan(id = randomUUID().replaceAll('-', '')) { return { channel_dataplan_id: id, channel_dataplan_name: 'Supplier tariff', price: '1.390', currency: 'USD', status: '1', day: 1, data_allowance: '500', day_data_allowance: '500', is_daily: true, can_query: 1, topup_support: 1, scheduled_activation: 0, time_zone: 'UTC +8:00', coverages: [{ country_code: 'AF', telecom_operator: [] }] }; }
const supplierSettings = { baseUrl: 'https://api.tsimtech.com', account: 'integration-read-only', secret: 'unused', allowPurchases: true };
async function newSupplierJob(ownerId: string) {
  // Cooldown is checked by the real request route/service; isolated fixtures create explicit jobs.
  return db.supplierCatalogSync.create({ data: { actorId: ownerId, sourceAccountId: supplierSettings.account, requestKey: randomUUID() } });
}
test('supplier full snapshot is atomic, preserves LETO conditions and paid snapshots, records cost changes and stops newly confirmed unavailable plans', async () => {
  const { runSupplierSync } = await import('../../src/lib/supplier/sync');
  const { importTsimCatalogPage } = await import('../../src/lib/supplier/import-catalog');
  const owner = await contentOwner(), p = supplierPlan();
  await importTsimCatalogPage(db, supplierPage([p]));
  const row = await db.plan.findUniqueOrThrow({ where: { supplier_supplierPlanId: { supplier: 'tsim', supplierPlanId: p.channel_dataplan_id } } });
  await db.plan.update({ where: { id: row.id }, data: { name: 'LETO curated', durationDays: 30, dataAllowanceMb: 9000, isDaily: false, highSpeedDailyMb: null, published: true, letoCode: 'TEST-'+randomUUID().slice(0,8), prices: { create: { currency: 'RUB', amountMinor: 9900, active: true } } } });
  await db.country.upsert({ where: { code: 'TR' }, create: { code: 'TR', nameRu: 'Турция', region: 'Европа' }, update: {} });
  await db.planCoverage.deleteMany({ where: { planId: row.id } });await db.planCoverage.create({ data: { planId: row.id, countryCode: 'TR', operators: ['Curated operator'] } });
  const order=await db.order.create({data:{userId:owner.id,totalMinor:9900,status:'PAID',paidAt:new Date(),items:{create:{planId:row.id,supplierPlanId:p.channel_dataplan_id,position:0,planName:'Saved buyer name',unitPriceMinor:9900,durationDays:30,isDaily:false,tariffSnapshot:{description:'Saved conditions'}}}},include:{items:true}});
  const job=await newSupplierJob(owner.id);
  await runSupplierSync(db,supplierSettings,job.id,async()=>supplierPage([{...p,price:'1.400',status:'0',day:2,channel_dataplan_name:'New supplier name'}]));
  const updated=await db.plan.findUniqueOrThrow({where:{id:row.id},include:{costChanges:true,prices:true,coverages:true}});
  assert.equal((await db.supplierCatalogSync.findUniqueOrThrow({where:{id:job.id}})).status,'SUCCEEDED');
  assert.equal(updated.name,'LETO curated');assert.equal(updated.durationDays,30);assert.equal(updated.dataAllowanceMb?.toString(),'9000');assert.equal(updated.isDaily,false);assert.equal(updated.coverages[0].countryCode,'TR');assert.deepEqual(updated.coverages[0].operators,['Curated operator']);assert.equal(updated.prices[0].amountMinor,9900);
  assert.equal(updated.supplierName,'New supplier name');assert.equal(updated.supplierActive,false);assert.equal(updated.costRevision,2);assert.equal(updated.costReviewedRevision,1);assert.equal(updated.costChanges[0].previousAmount?.toString(),'1.39');assert.equal(updated.costChanges[0].amount.toString(),'1.4');
  assert.equal((await db.orderItem.findUniqueOrThrow({where:{id:order.items[0].id}})).planName,'Saved buyer name');
  await assert.rejects(db.supplierCostChange.update({where:{id:updated.costChanges[0].id},data:{revision:10}}));
  const unchanged=await newSupplierJob(owner.id);await runSupplierSync(db,supplierSettings,unchanged.id,async()=>supplierPage([{...p,price:'1.400',status:'0'}]));assert.equal((await db.plan.findUniqueOrThrow({where:{id:row.id}})).costRevision,2);
});
test('supplier partial response, missing rows, provider error and failed audit cannot replace the last successful state or infer unavailability',async()=>{
 const {runSupplierSync}=await import('../../src/lib/supplier/sync');const {importTsimCatalogPage}=await import('../../src/lib/supplier/import-catalog');const owner=await contentOwner(),p=supplierPlan();await importTsimCatalogPage(db,supplierPage([p]));
 const row=await db.plan.findUniqueOrThrow({where:{supplier_supplierPlanId:{supplier:'tsim',supplierPlanId:p.channel_dataplan_id}}});
 for(const source of [async()=>{throw Error('private upstream diagnostic');},async()=>supplierPage([{...p,price:'2.000'}],2)]){
  const job=await newSupplierJob(owner.id);await runSupplierSync(db,supplierSettings,job.id,source);assert.equal((await db.supplierCatalogSync.findUniqueOrThrow({where:{id:job.id}})).status,'FAILED');assert.equal((await db.plan.findUniqueOrThrow({where:{id:row.id}})).costAmount?.toString(),'1.39');
 }
 const missing=await newSupplierJob(owner.id);await runSupplierSync(db,supplierSettings,missing.id,async()=>supplierPage([supplierPlan()]));assert.equal((await db.plan.findUniqueOrThrow({where:{id:row.id}})).supplierActive,true);
 await db.$executeRawUnsafe(`CREATE FUNCTION fail_supplier_sync_audit_test() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.action='supplier.catalog.synced' THEN RAISE EXCEPTION 'injected sync audit failure'; END IF; RETURN NEW; END $$`);await db.$executeRawUnsafe(`CREATE TRIGGER fail_supplier_sync_audit_test BEFORE INSERT ON "AuditLog" FOR EACH ROW EXECUTE FUNCTION fail_supplier_sync_audit_test()`);
 try{const job=await newSupplierJob(owner.id);await runSupplierSync(db,supplierSettings,job.id,async()=>supplierPage([{...p,price:'3.000',status:'0'}]));assert.equal((await db.supplierCatalogSync.findUniqueOrThrow({where:{id:job.id}})).status,'FAILED');assert.equal((await db.plan.findUniqueOrThrow({where:{id:row.id}})).supplierActive,true);assert.equal(await db.supplierCostChange.count({where:{planId:row.id}}),0);}finally{await db.$executeRawUnsafe('DROP TRIGGER fail_supplier_sync_audit_test ON "AuditLog"');await db.$executeRawUnsafe('DROP FUNCTION fail_supplier_sync_audit_test()');}
});
test('supplier price review is owner-only, idempotent and cannot clear a newer cost revision or change retail prices',async()=>{
 const {reviewSupplierPrice,supplierCatalogView,supplierExportRows}=await import('../../src/lib/supplier/admin');const {importTsimCatalogPage}=await import('../../src/lib/supplier/import-catalog');const owner=await contentOwner(),p=supplierPlan();await importTsimCatalogPage(db,supplierPage([p]));await importTsimCatalogPage(db,supplierPage([{...p,price:'2.000'}]));
 const row=await db.plan.findUniqueOrThrow({where:{supplier_supplierPlanId:{supplier:'tsim',supplierPlanId:p.channel_dataplan_id}}}),input={planId:row.id,revision:row.costRevision,requestKey:randomUUID()};
 const support=await db.user.create({data:{email:`${randomUUID()}@example.test`,role:'SUPPORT'}});for(const action of [()=>reviewSupplierPrice(db,support.id,input),()=>supplierCatalogView(db,support.id,{}),()=>supplierExportRows(db,support.id,{})])await assert.rejects(action());
 await db.plan.update({where:{id:row.id},data:{letoCode:'TEST-'+randomUUID()}});
 assert.ok((await supplierCatalogView(db,owner.id,{q:p.channel_dataplan_id,state:'changed'})).rows[0].changed);
 await reviewSupplierPrice(db,owner.id,input);await reviewSupplierPrice(db,owner.id,input);assert.equal(await db.supplierCostReview.count({where:{planId:row.id}}),1);
 await importTsimCatalogPage(db,supplierPage([{...p,price:'2.000',currency:'EUR'}]));
 await assert.rejects(reviewSupplierPrice(db,owner.id,{...input,requestKey:randomUUID()}));assert.equal((await db.plan.findUniqueOrThrow({where:{id:row.id}})).costReviewedRevision,input.revision);
 const current=await db.plan.findUniqueOrThrow({where:{id:row.id}});await reviewSupplierPrice(db,owner.id,{...input,revision:current.costRevision,requestKey:randomUUID()});assert.equal(await db.price.count({where:{planId:row.id}}),0);
});
test('supplier sync queue is owner-only and deduplicated; lease prevents concurrent reads and revoked owner cannot commit',async()=>{
 const {requestSupplierSync,runSupplierSync}=await import('../../src/lib/supplier/sync');const owner=await contentOwner(),key=randomUUID();
 await db.supplierCatalogSync.updateMany({where:{status:{in:['SUCCEEDED','FAILED']}},data:{finishedAt:new Date(Date.now()-61000)}});
 const created=await requestSupplierSync(db,owner.id,key,supplierSettings.account);assert.equal((await requestSupplierSync(db,owner.id,key,supplierSettings.account)).id,created.id);
 const other=await contentOwner();assert.equal((await requestSupplierSync(db,other.id,randomUUID(),supplierSettings.account)).id,created.id);
 let release!:()=>void,entered!:()=>void,calls=0;const gate=new Promise<void>(r=>{release=r;}),started=new Promise<void>(r=>{entered=r;});
 const task=runSupplierSync(db,supplierSettings,created.id,async()=>{calls++;entered();await gate;return supplierPage([supplierPlan()]);});await started;
 assert.equal(await runSupplierSync(db,supplierSettings,created.id,async()=>{throw Error('must not fetch twice');}),false);
 await db.user.update({where:{id:owner.id},data:{role:'SUPPORT'}});release();await task;
 assert.equal(calls,1);assert.equal((await db.supplierCatalogSync.findUniqueOrThrow({where:{id:created.id}})).status,'FAILED');
 await assert.rejects(requestSupplierSync(db,owner.id,randomUUID(),supplierSettings.account));
});
test('supplier workbook exports exact decimal strings, SKU/currency/timestamps and literal formula-like names; no truncation or retail mutation',async()=>{
 const {supplierExportRows}=await import('../../src/lib/supplier/admin');const {supplierWorkbook}=await import('../../src/lib/supplier/workbook');const {runSupplierSync}=await import('../../src/lib/supplier/sync');const ExcelJS=(await import('exceljs')).default;
 const owner=await contentOwner(),p=supplierPlan(),job=await newSupplierJob(owner.id);
 await runSupplierSync(db,supplierSettings,job.id,async()=>supplierPage([{...p,channel_dataplan_name:'=HYPERLINK("https://invalid.test","bad")',price:'12.345678'}]));
 await db.plan.update({where:{supplier_supplierPlanId:{supplier:'tsim',supplierPlanId:p.channel_dataplan_id}},data:{letoCode:'TEST-'+randomUUID()}});
 const data=await supplierExportRows(db,owner.id,{q:p.channel_dataplan_id});assert.equal(data.rows.length,1);
 const file=await supplierWorkbook(data.rows,data.successful.finishedAt!);await assert.rejects((await import('../../src/lib/admin/catalog-workbook')).readRetailWorkbook(file));
 const book=new ExcelJS.Workbook();await book.xlsx.load(file as never);const sheet=book.worksheets[0];assert.equal(sheet.getCell('B4').text,p.channel_dataplan_id);assert.equal(sheet.getCell('F4').text,'12.345678');assert.equal(sheet.getCell('G4').text,'USD');assert.equal(sheet.getCell('C4').type,ExcelJS.ValueType.String);assert.equal(sheet.getCell('C4').formula,undefined);assert.equal(await db.price.count({where:{planId:data.rows[0].id}}),0);
});
test('confirmed supplier unavailability blocks a new checkout and a first payment for an earlier unpaid order without deleting it',async()=>{
 const sale=await saleFixture();const order=await createOrder(db,sale.access,sale.input);await db.plan.update({where:{id:sale.plan.id},data:{supplierActive:false,lastSyncedAt:new Date()}});
 await assert.rejects(createOrder(db,sale.access,{...sale.input,key:randomUUID()}));
 const gateway=new TestGateway();await assert.rejects(startPayment(db,sale.access,order.id,payConfig,gateway));assert.equal(gateway.attempts.length,0);assert.equal(await db.payment.count({where:{orderId:order.id}}),0);assert.equal((await db.order.findUniqueOrThrow({where:{id:order.id}})).status,'PENDING_PAYMENT');
});
test('retail workbook cannot replace the supplier identity of a LETO code and source import gives new countries their known geography',async()=>{
 const {stageCatalog}=await import('../../src/lib/admin/catalog-service');const {retailWorkbook}=await import('../../src/lib/admin/catalog-workbook');const {importTsimCatalogPage}=await import('../../src/lib/supplier/import-catalog');
 const owner=await contentOwner(),p=supplierPlan();await importTsimCatalogPage(db,supplierPage([p]));const plan=await db.plan.findUniqueOrThrow({where:{supplier_supplierPlanId:{supplier:'tsim',supplierPlanId:p.channel_dataplan_id}}});
 const code='LOCK-'+randomUUID().slice(0,8);await db.plan.update({where:{id:plan.id},data:{letoCode:code}});
 const row={letoCode:code,supplier:'tsim',supplierPlanId:randomUUID().replaceAll('-',''),coverages:[{code:'AF',operators:[]}],name:'New identity',description:null,durationDays:7,dataAllowanceMb:'1024',isDaily:false,unlimited:false,amountMinor:10000,published:true,networkTypes:[],activationWindowDays:null,hotspotAllowed:null,highSpeedDailyMb:null,throttledSpeedValue:null,throttledSpeedUnit:null};
 await assert.rejects(stageCatalog(db,owner.id,await retailWorkbook([row]),'wrong-identity.xlsx'));assert.equal((await db.plan.findUniqueOrThrow({where:{id:plan.id}})).supplierPlanId,p.channel_dataplan_id);assert.equal((await db.country.findUniqueOrThrow({where:{code:'AF'}})).region,'Азия');
});

test('blank optional registration name works for both proofs and links without skipping consent',async()=>{
 const email=`nameless-${randomUUID()}@example.test`;let code='';const issued=await requestEmailCode(db,{email,purpose:'LOGIN',binding:'login'},async(_,value)=>{code=value;});const verified=await verifyEmailCode(db,{...issued,code,purpose:'LOGIN',binding:'login'});const session=await finishCodeLogin(db,verified.proof,{name:'   ',marketing:false});assert.equal(session.user.name,null);assert.equal(await db.consentEvent.count({where:{userId:session.user.id,enabled:false}}),1);await updateProfile(db,session.user.id,'',false);assert.equal((await db.user.findUniqueOrThrow({where:{id:session.user.id}})).name,null);
 let linkToken='';await requestLogin(db,`blank-link-${randomUUID()}@example.test`,async(_,value)=>{linkToken=value;});const linked=await verifyLogin(db,linkToken,undefined,{name:'',marketing:false,requireName:true});assert.equal((await db.user.findUniqueOrThrow({where:{id:linked.user.id}})).name,null);
});

test('private feedback requires the owned used profile, is editable without duplicates and snapshots public tariff details',async()=>{
 const {saveFeedback,ownedFeedback}=await import('../../src/lib/account/feedback');
 const user=await db.user.create({data:{email:`feedback-${randomUUID()}@example.test`}}),other=await db.user.create({data:{email:`other-feedback-${randomUUID()}@example.test`}}),plan=await db.plan.create({data:{supplierPlanId:randomUUID(),name:'Тариф отзыва',durationDays:7}});
 const order=await db.order.create({data:{userId:user.id,paidAt:new Date(),status:'DELIVERED',totalMinor:10000,items:{create:{planId:plan.id,planName:'Купленный тариф',supplierPlanId:plan.supplierPlanId,position:0,unitPriceMinor:10000,durationDays:7,isDaily:false,tariffSnapshot:{coverages:[{name:'Турция',code:'TR',operators:[]}]}}}} ,include:{items:true}});
 const esim=await db.esim.create({data:{orderItemId:order.items[0].id,supplier:'mock',supplierAccountId:'local',deviceId:randomUUID(),credentialsEncrypted:Buffer.from('opaque-test-fixture'),encryptionKeyVersion:'v1'}});
 await assert.rejects(saveFeedback(db,user.id,esim.id,{rating:5,comment:'До использования'}));await db.esim.update({where:{id:esim.id},data:{activatedAt:new Date(),usageMb:10}});
 await assert.rejects(saveFeedback(db,other.id,esim.id,{rating:5,comment:'Чужой профиль'}));await assert.rejects(ownedFeedback(db,other.id,esim.id));await assert.rejects(saveFeedback(db,user.id,esim.id,{rating:6,comment:''}));
 await saveFeedback(db,user.id,esim.id,{rating:5,comment:'Хорошая связь'});await saveFeedback(db,user.id,esim.id,{rating:4,comment:'Обновлённый отзыв'});assert.equal(await db.feedback.count({where:{orderItemId:order.items[0].id}}),1);const saved=await db.feedback.findUniqueOrThrow({where:{orderItemId:order.items[0].id}});assert.equal(saved.rating,4);assert.deepEqual(saved.countryNames,['Турция']);assert.equal(saved.tariffName,'Купленный тариф');assert.equal((await ownedFeedback(db,user.id,esim.id)).feedback?.comment,'Обновлённый отзыв');
});

test('staff binds a verified TSim profile once and resends only the email', async () => {
  const { staffOrders, retryStaffJob } = await import('../../src/lib/admin/orders');
  const { bindStaffProfile } = await import('../../src/lib/admin/bind-profile');
  const { CredentialVault } = await import('../../src/lib/fulfillment/credentials');
  const sale = await paidFulfillmentFixture(), other = await paidFulfillmentFixture();
  const owner = await db.user.create({ data: { email: `${randomUUID()}@example.test`, role: 'ADMIN' } });
  const support = await db.user.create({ data: { email: `${randomUUID()}@example.test`, role: 'SUPPORT' } });
  for (const purchase of [sale, other]) {
    await db.payment.updateMany({ where: { orderId: purchase.order.id }, data: { testMode: false } });
  }
  const customerEmail = `${randomUUID()}@example.test`;
  await db.order.update({ where: { id: sale.order.id }, data: { buyerEmail: customerEmail, paidAt: new Date(Date.now() - 6 * 60000) } });
  const ownerSearch = await staffOrders(db, 'ADMIN', 'all', customerEmail.toUpperCase());
  assert.equal(ownerSearch[0]?.id, sale.order.id);
  assert.deepEqual(await staffOrders(db, 'SUPPORT', 'all', customerEmail), []);
  assert.equal((await staffOrders(db, 'SUPPORT', 'all', sale.order.id.slice(0, 8)))[0]?.id, sale.order.id);
  assert.ok((await staffOrders(db, 'ADMIN')).some(order => order.id === sale.order.id && order.items[0].attention.length === 1));

  const deviceId = randomUUID();
  const credentials = { lpa: 'LPA:1$example.test$private-test-code', mode: 'tsim-production' as const, iosInstallUrl: null, androidInstallUrl: null };
  const reader = { accountId: 'live-tsim-test',
    reconcile: async () => { throw new Error('Manual binding must use supplied topup'); },
    profile: async (topupId: string) => ({ topupId, deviceId, credentials }),
  };
  const vault = new CredentialVault({ v1: Buffer.alloc(32, 7) }, 'v1');
  await assert.rejects(bindStaffProfile(db, support.id, sale.item.id, 'existing-topup', () => reader, vault), /FORBIDDEN/);
  const bind = () => bindStaffProfile(db, owner.id, sale.item.id, 'existing-topup', () => reader, vault);
  const result = await Promise.allSettled([bind(), bind()]);
  assert.equal(result.filter(outcome => outcome.status === 'fulfilled').length, 1);
  assert.equal(await db.esim.count({ where: { orderItemId: sale.item.id } }), 1);
  assert.equal(await db.outbox.count({ where: { aggregateId: sale.item.id, topic: 'deliver.esim' } }), 1);
  assert.equal((await db.order.findUniqueOrThrow({ where: { id: sale.order.id } })).status, 'DELIVERED');
  assert.equal((await db.outbox.findFirstOrThrow({ where: { aggregateId: sale.item.id, topic: 'fulfill.test' } })).status, 'COMPLETED');
  await assert.rejects(bindStaffProfile(db, owner.id, other.item.id, 'another-topup', () => reader, vault), /DUPLICATE_PROFILE/);
  assert.equal(await db.esim.count({ where: { orderItemId: other.item.id } }), 0);

  await db.delivery.updateMany({ where: { orderItemId: sale.item.id }, data: { status: 'SENT', sentAt: new Date() } });
  await db.outbox.updateMany({ where: { aggregateId: sale.item.id, topic: 'deliver.esim' }, data: { status: 'COMPLETED' } });
  await retryStaffJob(db, support, sale.item.id, 'mail');
  assert.equal((await db.delivery.findFirstOrThrow({ where: { orderItemId: sale.item.id } })).status, 'PENDING');
  assert.equal(await db.supplierOperation.count({ where: { orderItemId: sale.item.id } }), 1);
});
