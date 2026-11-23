// Local test double only. This module is never imported by the application.
import { createServer } from "node:http";
import { randomUUID } from "node:crypto";
import type {
  CreatePaymentBody,
  ProviderPayment,
} from "../../src/lib/payments/yookassa";
const records = new Map<
  string,
  { body: CreatePaymentBody; payment: ProviderPayment }
>();
const keys = new Map<string, string>();
const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", "http://127.0.0.1:3101");
  const json = (body: unknown, status = 200) => {
    res.writeHead(status, { "Content-Type": "application/json" });
    res.end(JSON.stringify(body));
  };
  if (url.pathname === "/health") {
    json({ ok: true });
    return;
  }
  if (
    url.pathname.startsWith("/v3/") &&
    req.headers.authorization !==
      `Basic ${Buffer.from("test-shop:test_e2e").toString("base64")}`
  ) {
    json({ error: "unauthorized" }, 401);
    return;
  }
  if (req.method === "POST" && url.pathname === "/v3/payments") {
    let text = "";
    for await (const chunk of req) text += chunk;
    const body = JSON.parse(text) as CreatePaymentBody;
    const key = String(req.headers["idempotence-key"]);
    const previous = keys.get(key);
    if (previous) {
      const record = records.get(previous)!;
      if (JSON.stringify(record.body) !== JSON.stringify(body)) {
        json({ error: "conflict" }, 409);
        return;
      }
      json(record.payment);
      return;
    }
    const id = randomUUID();
    const payment: ProviderPayment = {
      id,
      status: "pending",
      paid: false,
      test: true,
      amount: body.amount,
      recipient: { account_id: "test-shop" },
      metadata: body.metadata,
      confirmation: {
        type: "redirect",
        confirmation_url: `http://127.0.0.1:3101/checkout/${id}`,
      },
    };
    records.set(id, { body, payment });
    keys.set(key, id);
    json(payment);
    return;
  }
  if (req.method === "GET" && url.pathname.startsWith("/v3/payments/")) {
    const record = records.get(url.pathname.split("/").at(-1)!);
    json(record?.payment ?? { error: "not_found" }, record ? 200 : 404);
    return;
  }
  if (url.pathname.startsWith("/checkout/")) {
    const id = url.pathname.split("/").at(-1)!;
    const record = records.get(id);
    if (!record) {
      json({ error: "not_found" }, 404);
      return;
    }
    if (req.method === "POST") {
      record.payment.status = "succeeded";
      record.payment.paid = true;
      await fetch("http://localhost:3100/api/webhooks/yookassa", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "notification",
          event: "payment.succeeded",
          object: { id },
        }),
      });
      res.writeHead(303, { Location: record.body.confirmation.return_url });
      res.end();
      return;
    }
    res.writeHead(200, { "Content-Type": "text/html;charset=utf-8" });
    res.end(
      '<!doctype html><html lang="ru"><title>Имитация оплаты</title><body><h1>Локальная проверка платежа</h1><p>Это тестовый сервер. Настоящие деньги не используются.</p><form method="post"><button>Подтвердить тестовую оплату</button></form></body></html>',
    );
    return;
  }
  json({ error: "not_found" }, 404);
});
server.listen(3101, "127.0.0.1");
