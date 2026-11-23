import { defineConfig } from "@playwright/test";
if (!process.env.E2E_DATABASE_URL)
  throw new Error("Use npm run test:e2e to provision an isolated database.");
export default defineConfig({
  testDir: "./tests/e2e",
  workers: 1,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  use: {
    baseURL: "http://localhost:3100",
    browserName: "chromium",
    trace: "off",
  },
  webServer: [
    {
      command: "npx tsx tests/helpers/yookassa-server.ts",
      url: "http://127.0.0.1:3101/health",
      reuseExistingServer: false,
    },
    {
      command: "npm run dev -- --port 3100",
      url: "http://localhost:3100/login",
      timeout: 120_000,
      reuseExistingServer: false,
      env: {
        DATABASE_URL: process.env.E2E_DATABASE_URL,
        APP_URL: "http://localhost:3100",
        AUTH_MAIL_MODE: "file",
        NEXT_TELEMETRY_DISABLED: "1",
        CATALOG_MODE: "database",
        PAYMENTS_MODE: "test",
        YOOKASSA_SHOP_ID: "test-shop",
        YOOKASSA_SECRET_KEY: "test_e2e",
        YOOKASSA_VAT_CODE: "1",
        YOOKASSA_PAYMENT_SUBJECT: "service",
        YOOKASSA_PAYMENT_MODE: "full_payment",
        YOOKASSA_TEST_API_URL: "http://127.0.0.1:3101/v3/",
      },
    },
  ],
});
