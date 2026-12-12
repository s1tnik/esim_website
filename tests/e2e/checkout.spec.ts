import { processFulfillment } from "../../src/lib/fulfillment/service";
import { MockSupplier } from "../../src/lib/fulfillment/supplier";
import { CredentialVault } from "../../src/lib/fulfillment/credentials";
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
  test.setTimeout(180_000);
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
  await page.getByRole("checkbox",{name:/Я проверил/}).check();
  await page
    .getByRole("button", { name: "Оформить тестовый заказ", exact: true })
    .click();
  await expect(page.getByRole('dialog')).toBeVisible();
  expect(await db.order.count({ where: { buyerEmail: email } })).toBe(0);
  await page.getByRole('dialog').getByRole('button',{name:'Получить код',exact:true}).click();await expect(page.getByLabel('Код из письма',{exact:true})).toBeVisible();
  let checkoutCode = '';
  for (const name of await readdir('.local/mail')) {
    const mail = JSON.parse(await readFile(`.local/mail/${name}`, 'utf8'));
    if (mail.to === email && mail.code) { checkoutCode = mail.code; await unlink(`.local/mail/${name}`); }
  }
  expect(checkoutCode).toMatch(/^\d{6}$/);
  await page.getByLabel('Код из письма', { exact: true }).fill(checkoutCode);
  await page.getByRole('button', { name: 'Подтвердить код', exact: true }).click();
  await expect(page).toHaveURL(/\/orders\/[a-f0-9-]+$/,{timeout:60_000});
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
  await expect(page).toHaveURL(/127\.0\.0\.1:3101\/checkout/, { timeout: 30_000 });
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
  await processFulfillment(db, new MockSupplier(), new CredentialVault({ v1: Buffer.alloc(32, 7) }, 'v1'), items[0].id);
  const esim = await db.esim.findUniqueOrThrow({ where: { orderItemId: items[0].id } });
  expect((await page.request.get(`/api/v1/esims/${esim.id}`)).status()).toBe(200);
  const strangerProfile = await browser.newContext();
  expect((await strangerProfile.request.get(`http://localhost:3100/api/v1/esims/${esim.id}`)).status()).toBe(404);
  expect((await strangerProfile.request.get(`http://localhost:3100/api/v1/esims/${esim.id}/qr`)).status()).toBe(404);
  await strangerProfile.close();
  await page.goto(`/esims/${esim.id}`);
  await expect(page.getByText('Тестовая eSIM.', { exact: true })).toBeVisible();
  await expect(page.getByLabel('Код для ручной установки')).toHaveValue(/mock\.invalid/);
  const qr = await page.request.get(`/api/v1/esims/${esim.id}/qr`, { maxRetries: 1 });
  expect(qr.status()).toBe(200); expect(qr.headers()['cache-control']).toContain('no-store');
  await page.goto("/login");
  await page.getByRole("tab", { name: "По ссылке", exact: true }).click();
  await page.getByLabel("Электронная почта", { exact: true }).fill(email);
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
  await page.getByLabel("Ваше имя (необязательно)", { exact: true }).fill("Тестовый покупатель");
  await page
    .getByRole("button", { name: "Создать аккаунт", exact: true })
    .click();
  await expect(page).toHaveURL(/\/account$/);
  await page.getByRole("tab", { name: "Заказы", exact: true }).click();
  await expect(
    page.getByRole("link", { name: "Тестовый тариф Турция", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Выйти", exact: true }).click();
  await expect(page).toHaveURL(/\/login$/);
  expect(
    (await page.request.get(`/api/v1/orders/${orderId}/receipt`)).status(),
  ).toBe(404);
});
