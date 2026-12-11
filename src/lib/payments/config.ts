export class PaymentError extends Error {
  constructor(
    public readonly kind:
      | "not_configured"
      | "unavailable"
      | "invalid_response"
      | "verification_failed"
      | "needs_review"
      | "canceled",
  ) {
    super(kind);
  }
}
export type PaymentConfig = {
  shopId: string;
  secret: string;
  appOrigin: string;
  apiBase: string;
  vatCode: number;
  subject: "service" | "payment" | "another";
  testMode: true;
  paymentMode: "full_payment" | "full_prepayment";
};
export function paymentConfig(env: Record<string, string | undefined> = process.env): PaymentConfig {
  // Legacy adapter is opt-in for existing tests only. Ozon cannot silently fall back to YooKassa.
  if (
    env.PAYMENT_PROVIDER !== "yookassa-test" ||
    env.PAYMENTS_MODE !== "test" ||
    !env.YOOKASSA_SHOP_ID ||
    !env.YOOKASSA_SECRET_KEY?.startsWith("test_") ||
    !env.APP_URL
  )
    throw new PaymentError("not_configured");
  const app = new URL(env.APP_URL);
  if (
    app.username ||
    app.password ||
    app.pathname !== "/" ||
    app.search ||
    app.hash ||
    !["http:", "https:"].includes(app.protocol)
  )
    throw new PaymentError("not_configured");
  if (env.NODE_ENV === "production" && app.protocol !== "https:")
    throw new PaymentError("not_configured");
  const apiBase =
    env.YOOKASSA_TEST_API_URL ?? "https://api.yookassa.ru/v3/";
  if (apiBase !== "https://api.yookassa.ru/v3/") {
    const mock = new URL(apiBase);
    if (
      env.NODE_ENV === "production" ||
      !["localhost", "127.0.0.1", "[::1]"].includes(mock.hostname) ||
      mock.protocol !== "http:" ||
      mock.username ||
      mock.password ||
      mock.pathname !== "/v3/" ||
      mock.search ||
      mock.hash
    )
      throw new PaymentError("not_configured");
  }
  const vatCode = Number(env.YOOKASSA_VAT_CODE);
  const subject = env.YOOKASSA_PAYMENT_SUBJECT;
  const paymentMode = env.YOOKASSA_PAYMENT_MODE;
  if (!["full_payment", "full_prepayment"].includes(paymentMode ?? ""))
    throw new PaymentError("not_configured");
  if (
    !Number.isInteger(vatCode) ||
    vatCode < 1 ||
    vatCode > 12 ||
    !["service", "payment", "another"].includes(subject ?? "")
  )
    throw new PaymentError("not_configured");
  return {
    shopId: env.YOOKASSA_SHOP_ID,
    secret: env.YOOKASSA_SECRET_KEY,
    appOrigin: app.origin,
    apiBase,
    vatCode,
    subject: subject as PaymentConfig["subject"],
    testMode: true,
    paymentMode: paymentMode as PaymentConfig["paymentMode"],
  };
}
export function paymentsAvailable() {
  try {
    paymentConfig();
    return true;
  } catch {
    return false;
  }
}
