import { defineConfig } from "@playwright/test";
if (!process.env.E2E_DATABASE_URL)
  throw new Error("Use npm run test:e2e to provision an isolated database.");
const baseURL = process.env.E2E_PRODUCTION_IMAGE ? "https://localhost:3100" : "http://localhost:3100";
const mockPayments = process.env.E2E_PAYMENT_PROVIDER === "mock";
export default defineConfig({
  ...(mockPayments ? { testMatch: "**/refunds.spec.ts" } : { testIgnore: "**/refunds.spec.ts" }),
  testDir: "./tests/e2e",
  workers: 1,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  use: {
    baseURL,
    ignoreHTTPSErrors: Boolean(process.env.E2E_PRODUCTION_IMAGE),
    browserName: "chromium",
    trace: "off",
  },
  webServer: [
    {
      command: mockPayments ? "npx tsx tests/helpers/mock-payments-server.ts" : "npx tsx tests/helpers/yookassa-server.ts",
      url: "http://127.0.0.1:3101/health",
      reuseExistingServer: false,
      env: { PAYMENT_MOCK_TOKEN: "test_mock_server" },
    },
    {
      command: process.env.E2E_PRODUCTION_IMAGE ? "bash tests/helpers/production-server.sh" : `npm run dev -- --port 3100${process.env.E2E_USE_WEBPACK === "true" ? " --webpack" : ""}`,
      url: `${baseURL}/login`,
      ignoreHTTPSErrors: Boolean(process.env.E2E_PRODUCTION_IMAGE),
      timeout: 120_000,
      reuseExistingServer: false,
      env: {
        ...(process.env.E2E_PRODUCTION_IMAGE ? { E2E_PRODUCTION_IMAGE: process.env.E2E_PRODUCTION_IMAGE } : {}),
        DATABASE_URL: process.env.E2E_DATABASE_URL,
        APP_URL: baseURL,
        SHOP_TIME_ZONE: "Europe/Moscow",
        SUPPORT_CHAT_MODE: "manual",
        SUPPORT_PURGE_JOURNAL: `.local/support-${new URL(process.env.E2E_DATABASE_URL!).pathname.slice(1)}.jsonl`,
        AUTH_MAIL_MODE: "file",
        ESIM_ENCRYPTION_KEY: "BwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwc=",
        ESIM_ENCRYPTION_KEY_VERSION: "v1",
        AUTH_CODE_SECRET: "e2e-only-code-secret-at-least-32-characters",
        NEXT_TELEMETRY_DISABLED: "1",
        CATALOG_MODE: "database",
        TSIM_CATALOG_SYNC_ENABLED: "true",
        TSIM_CATALOG_BASE_URL: "https://api.tsimtech.com",
        TSIM_CATALOG_ACCOUNT: "e2e-catalog",
        TSIM_CATALOG_SECRET: "unused-e2e-secret",
        MARKETPLACE_MODE: "mock",
        PAYMENT_PROVIDER: mockPayments ? "mock" : "yookassa-test",
        PAYMENT_MOCK_URL: "http://127.0.0.1:3101/mock/",
        PAYMENT_MOCK_TOKEN: "test_mock_server",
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
