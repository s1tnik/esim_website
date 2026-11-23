import { test, expect } from "@playwright/test";
import { mkdir } from "node:fs/promises";
test("LETO storefront supports search, keyboard, themes and compact mobile navigation", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/");
  await expect(
    page.getByRole("heading", { level: 1, name: /Интернет для/ }),
  ).toBeVisible();
  await expect(page.locator('input[role="combobox"]')).toBeVisible();
  await expect(page.locator("h1")).not.toContainText("Новые места");
  await page
    .getByRole("combobox", { name: "Введите страну или город" })
    .fill("Istambul");
  const result = page
    .getByRole("option")
    .filter({ hasText: "Стамбул" })
    .first();
  await expect(result).toBeVisible({ timeout: 30_000 });
  await page.getByRole("combobox").press("ArrowDown");
  await page.getByRole("combobox").press("Enter");
  await expect(page).toHaveURL(/\/countries\/tr$/);
  await expect(
    page.getByRole("heading", { name: "Турция", exact: true }),
  ).toBeVisible();
  await page.goto("/");
  await page.getByRole("button", { name: "Переключить тему" }).click();
  await expect(page.locator("html")).toHaveClass(/dark/);
  await page.reload();
  await expect(page.locator("html")).toHaveClass(/dark/);
  await mkdir(".local/qa", { recursive: true });
  await page.screenshot({
    path: ".local/qa/leto-dark.png",
    fullPage: true,
    caret: "initial",
  });
  await page.getByRole("button", { name: "Переключить тему" }).click();
  await expect(page.locator("html")).not.toHaveClass(/dark/);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.screenshot({
    path: ".local/qa/leto-desktop.png",
    fullPage: true,
    caret: "initial",
  });
  await page.setViewportSize({ width: 390, height: 844 });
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
    path: ".local/qa/leto-mobile.png",
    fullPage: true,
    caret: "initial",
  });
  await page.getByRole("button", { name: "Открыть меню" }).click();
  await page
    .getByRole("dialog")
    .getByRole("link", { name: "Проверить совместимость", exact: true })
    .click();
  await expect(page).toHaveURL(/\/help\/compatibility$/);
  await page.getByRole("button", { name: "Да, есть", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("Это хороший признак");
  await page.goto("/help/faq#activation");
  await expect(page.locator("#activation")).toHaveAttribute("open", "");
  const links = await page.locator("a").allTextContents();
  expect(links.join(" ").toLowerCase()).not.toContain("калькулятор");
  expect(errors).toEqual([]);
});
