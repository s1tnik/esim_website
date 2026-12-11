import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import {
  YookassaClient,
  minorValue,
  safeConfirmationUrl,
  type CreatePaymentBody,
} from "../src/lib/payments/yookassa";
import { paymentConfig, type PaymentConfig } from "../src/lib/payments/config";
const config: PaymentConfig = {
  shopId: "test-shop",
  secret: "test_fake",
  appOrigin: "https://store.example",
  apiBase: "https://api.yookassa.ru/v3/",
  vatCode: 1,
  subject: "service",
  testMode: true,
  paymentMode: "full_payment",
};
test("money formatting preserves kopecks and rejects unsafe values", () => {
  assert.equal(minorValue(1), "0.01");
  assert.equal(minorValue(59123), "591.23");
  assert.equal(minorValue(100), "1.00");
  for (const value of [0, -1, 1.2, Infinity, Number.MAX_SAFE_INTEGER + 1])
    assert.throws(() => minorValue(value));
});
test("payment client uses Basic authentication and stable idempotence key", async () => {
  const id = randomUUID(),
    order = randomUUID(),
    payment = randomUUID(),
    key = randomUUID();
  const body = {
    amount: { value: "591.23", currency: "RUB" },
    capture: true,
    description: "Test",
    confirmation: {
      type: "redirect",
      return_url: `https://store.example/orders/${order}`,
    },
    metadata: { order_id: order, local_payment_id: payment },
    receipt: {
      customer: { email: "buyer@example.test" },
      items: [
        {
          description: "Test",
          quantity: 1,
          measure: "piece",
          amount: { value: "591.23", currency: "RUB" },
          vat_code: 1,
          payment_mode: "full_payment",
          payment_subject: "service",
        },
      ],
    },
  } satisfies CreatePaymentBody;
  const fetcher: typeof fetch = async (url, init) => {
    assert.equal(url.toString(), "https://api.yookassa.ru/v3/payments");
    assert.equal(init?.redirect, "error");
    const headers = new Headers(init?.headers);
    assert.equal(headers.get("Idempotence-Key"), key);
    assert.equal(
      headers.get("Authorization"),
      `Basic ${Buffer.from("test-shop:test_fake").toString("base64")}`,
    );
    assert.deepEqual(JSON.parse(String(init?.body)), body);
    return Response.json({
      id,
      status: "pending",
      paid: false,
      test: true,
      amount: body.amount,
      recipient: { account_id: "test-shop" },
      metadata: body.metadata,
    });
  };
  assert.equal(
    (await new YookassaClient(config, fetcher).create(body, key)).id,
    id,
  );
});
test("redirects and malformed provider responses cannot be used as payment confirmations", async () => {
  assert.equal(
    safeConfirmationUrl("https://yoomoney.ru/checkout?id=test", config),
    "https://yoomoney.ru/checkout?id=test",
  );
  for (const url of [
    "javascript:alert(1)",
    "https://yoomoney.ru.attacker.example/",
    "https://attacker.example/",
    "https://user:pass@yoomoney.ru/",
    "http://yoomoney.ru/",
  ])
    assert.throws(() => safeConfirmationUrl(url, config));
  const client = new YookassaClient(config, async () =>
    Response.json({ status: "succeeded", paid: true }),
  );
  await assert.rejects(client.get(randomUUID()));
});
test("live-money mode is rejected even if credentials exist", () => {
  const original = process.env.PAYMENTS_MODE;
  process.env.PAYMENTS_MODE = "live";
  try {
    assert.throws(() => paymentConfig());
  } finally {
    if (original === undefined) delete process.env.PAYMENTS_MODE;
    else process.env.PAYMENTS_MODE = original;
  }
});


test("Ozon selection never enables the legacy gateway even when old YooKassa keys remain", () => {
  const env = { PAYMENT_PROVIDER: 'ozon', PAYMENTS_MODE: 'test', YOOKASSA_SHOP_ID: 'legacy-shop', YOOKASSA_SECRET_KEY: 'test_legacy', APP_URL: 'http://localhost:3000', YOOKASSA_VAT_CODE: '1', YOOKASSA_PAYMENT_SUBJECT: 'service', YOOKASSA_PAYMENT_MODE: 'full_payment' };
  assert.throws(() => paymentConfig(env));
  assert.equal(paymentConfig({ ...env, PAYMENT_PROVIDER: 'yookassa-test' }).shopId, 'legacy-shop');
  assert.throws(() => paymentConfig({ ...env, PAYMENT_PROVIDER: undefined }));
});
