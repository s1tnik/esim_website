import { test, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { mkdir, readdir, readFile, unlink } from "node:fs/promises";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../../src/generated/prisma/client";
const db = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.E2E_DATABASE_URL! }),
});
test.afterAll(async () => {
  await db.$disconnect();
});
async function getMail(email: string) {
  for (const filename of (await readdir(".local/mail")).filter((file) =>
    file.endsWith(".json"),
  )) {
    const path = `.local/mail/${filename}`;
    const mail = JSON.parse(await readFile(path, "utf8"));
    if (mail.to === email) {
      await unlink(path);
      return mail as { to: string; link: string };
    }
  }
  throw new Error("Test mail not found");
}

test("registration by email, optional password, logout and password login", async ({
  page,
  context,
}) => {
  test.setTimeout(180_000);
  const email = `e2e-${randomUUID()}@example.test`;
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/account");
  await expect(page).toHaveURL(/\/login$/);
  await page.getByRole("tab", { name: "По ссылке", exact: true }).click();
  await page.getByLabel("Электронная почта", { exact: true }).fill(email);
  await page.getByRole("button", { name: "Получить ссылку" }).click();
  await expect(page.getByRole("status")).toContainText("Письмо отправлено");
  expect(await db.user.findUnique({ where: { email } })).toBeNull();
  const mail = await getMail(email);
  await page.goto(mail.link);
  await expect(page.getByLabel("Ваша почта")).toHaveValue(email);
  expect(await db.user.findUnique({ where: { email } })).toBeNull();
  await page.getByLabel("Ваше имя (необязательно)", { exact: true }).fill("Тестовый покупатель");
  await page
    .getByRole("button", { name: "Создать аккаунт", exact: true })
    .click();
  await expect(page).toHaveURL(/\/account$/);
  await expect(page.locator("header").getByRole("button", {name:"Меню профиля", exact:true})).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Пока нет подключений" }),
  ).toBeVisible();
  const cookie = (await context.cookies()).find(
    (item) => item.name === "esim_session",
  );
  expect(cookie?.httpOnly).toBe(true);
  expect(cookie?.sameSite).toBe("Lax");
  const me = await page.request.get("/api/v1/me");
  expect(me.headers()["cache-control"]).toContain("no-store");
  const profile = await me.json();
  expect(profile.user.email).toBe(email);
  expect(profile.user.passwordHash).toBeUndefined();
  await page.getByRole("tab", { name: "Настройки" }).click();
  const password = "A sufficiently long test password!";
  await page.getByLabel("Новый пароль", { exact: true }).fill(password);
  await page.getByLabel("Повторите пароль").fill(password);
  await page.getByRole("button", { name: "Добавить пароль" }).click();
  await expect(page.getByRole("status")).toContainText("Пароль сохранён");
  await mkdir(".local/qa", { recursive: true });
  await page.screenshot({
    path: ".local/qa/account-desktop.png",
    fullPage: true,
    caret: "initial",
  });
  const admin = await page.goto("/admin");
  expect(admin?.status()).toBe(404);
  await page.goto("/account");
  await page.getByRole("button", { name: "Выйти", exact: true }).click();
  await expect(page).toHaveURL(/\/login$/);
  expect((await page.request.get("/api/v1/me")).status()).toBe(401);
  await expect(page.locator("header").getByRole("link", {name:"Войти", exact:true})).toBeVisible();
  await page.getByRole("tab", { name: "С паролем" }).click();
  await page.getByLabel("Электронная почта", { exact: true }).fill(email);
  await page.getByLabel("Пароль", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Войти", exact: true }).click();
  await expect(page).toHaveURL(/\/account$/);
  await page.setViewportSize({width:390,height:844});
  await page.getByRole('button',{name:'Открыть меню',exact:true}).click();
  await expect(page.getByRole('navigation',{name:'Мобильная навигация'}).getByRole('link',{name:'Личный кабинет',exact:true})).toBeVisible();
  await page.keyboard.press('Escape');
  await page.goto(mail.link);
  await expect(
    page.getByRole("alert").filter({ hasText: "Ссылка недействительна" }),
  ).toContainText("Ссылка недействительна");
  expect(errors).toEqual([]);
});

test("mobile form, styles, foreign origin rejection and private orders", async ({
  page,
}) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/login");
  await page.getByRole("tab", { name: "По ссылке", exact: true }).click();
  const input = page.getByLabel("Электронная почта", { exact: true });
  await expect(input).toBeVisible();
  expect(
    await input.evaluate((el) => getComputedStyle(el).borderTopWidth),
  ).toBe("1px");
  expect(
    await page
      .getByRole("button", { name: "Получить ссылку" })
      .evaluate((el) => getComputedStyle(el).backgroundColor),
  ).toBe("rgb(255, 216, 61)");
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  await mkdir(".local/qa", { recursive: true });
  await page.screenshot({
    path: ".local/qa/login-mobile.png",
    fullPage: true,
    caret: "initial",
  });
  expect((await page.request.get("/api/v1/orders")).status()).toBe(401);
  expect(
    (
      await page.request.post("/api/auth/request", {
        headers: { Origin: "https://foreign.example" },
        data: { email: "test@example.test" },
      })
    ).status(),
  ).toBe(403);
  expect((await page.request.get("/api/auth/verify")).status()).toBe(405);
  await page.goto("/");
  await expect(
    page.getByRole("heading", { level: 1, name: /Интернет для/ }),
  ).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: ".local/qa/storefront-mobile.png",
    fullPage: true,
    caret: "initial",
  });
});
