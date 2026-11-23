import { test, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { readdir, readFile, unlink, mkdir } from "node:fs/promises";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../../src/generated/prisma/client";
const db = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.E2E_DATABASE_URL! }),
});
test.afterAll(async () => {
  await db.$disconnect();
});
test("guest selects tariff, pays through gateway and claims the order after email proof", async ({
  page,
  browser,
}) => {
  const plan = await db.plan.create({
    data: {
      supplier: "demo",
      supplierPlanId: randomUUID(),
      name: "Тестовый тариф Турция",
      durationDays: 7,
      dataAllowanceMb: 1024,
      costAmount: "1",
      costCurrency: "USD",
      supplierActive: true,
      published: true,
      prices: { create: { amountMinor: 59123, active: true } },
    },
  });
  const email = `checkout-${randomUUID()}@example.test`;
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/checkout/${plan.id}`);
  await page.getByLabel("Email для заказа").fill(email);
  await page.getByRole("checkbox").check();
  await page
    .getByRole("button", { name: "Оформить тестовый заказ", exact: true })
    .click();
  await expect(page).toHaveURL(/\/orders\/[a-f0-9-]+$/);
  const orderId = new URL(page.url()).pathname.split("/").at(-1)!;
  await expect(page.getByText("Ожидает оплаты", { exact: true })).toBeVisible();
  expect((await page.request.get("/api/v1/me")).status()).toBe(401);
  const order = await db.order.findUniqueOrThrow({ where: { id: orderId } });
  expect(order.totalMinor).toBe(59123);
  expect(order.userId).toBeNull();
  const stranger = await browser.newContext();
  expect(
    (
      await stranger.request.get(
        `http://localhost:3100/api/v1/orders/${orderId}/receipt`,
      )
    ).status(),
  ).toBe(404);
  await stranger.close();
  await mkdir(".local/qa", { recursive: true });
  await page.screenshot({
    path: ".local/qa/receipt-mobile.png",
    fullPage: true,
    caret: "initial",
  });
  await page
    .getByRole("button", { name: "Перейти к тестовой оплате", exact: true })
    .click();
  await expect(page).toHaveURL(/127\.0\.0\.1:3101\/checkout/);
  await page
    .getByRole("button", { name: "Подтвердить тестовую оплату" })
    .click();
  await expect(page).toHaveURL(new RegExp(`/orders/${orderId}$`));
  await expect(page.getByText("Оплачен", { exact: true })).toBeVisible();
  const payment = await db.payment.findFirstOrThrow({ where: { orderId } });
  expect(payment.status).toBe("SUCCEEDED");
  await page.request.post("/api/webhooks/yookassa", {
    data: {
      type: "notification",
      event: "payment.succeeded",
      object: { id: payment.providerPaymentId },
    },
  });
  const items = await db.orderItem.findMany({ where: { orderId } });
  expect(
    await db.outbox.count({
      where: { aggregateId: { in: items.map((item) => item.id) } },
    }),
  ).toBe(1);
  expect(
    await db.supplierOperation.count({
      where: { orderItemId: { in: items.map((item) => item.id) } },
    }),
  ).toBe(0);
  await page.goto("/login");
  await page.getByLabel("Электронная почта").fill(email);
  await page.getByRole("button", { name: "Получить ссылку" }).click();
  await expect(page.getByRole("status")).toContainText("Письмо отправлено");
  let link = "";
  for (const name of await readdir(".local/mail")) {
    const path = `.local/mail/${name}`;
    const mail = JSON.parse(await readFile(path, "utf8"));
    if (mail.to === email) {
      link = mail.link;
      await unlink(path);
    }
  }
  expect(link).not.toBe("");
  await page.goto(link);
  await page
    .getByRole("button", { name: "Создать аккаунт", exact: true })
    .click();
  await expect(page).toHaveURL(/\/account$/);
  await page.getByRole("tab", { name: "Заказы", exact: true }).click();
  await expect(
    page.getByRole("link", { name: "Тестовый тариф Турция", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Выйти", exact: true }).click();
  expect(
    (await page.request.get(`/api/v1/orders/${orderId}/receipt`)).status(),
  ).toBe(404);
});
