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
export function paymentConfig(): PaymentConfig {
  // Real-money charging remains unavailable until fulfillment and fiscal settings are validated.
  if (
    process.env.PAYMENTS_MODE !== "test" ||
    !process.env.YOOKASSA_SHOP_ID ||
    !process.env.YOOKASSA_SECRET_KEY?.startsWith("test_") ||
    !process.env.APP_URL
  )
    throw new PaymentError("not_configured");
  const app = new URL(process.env.APP_URL);
  if (
    app.username ||
    app.password ||
    app.pathname !== "/" ||
    app.search ||
    app.hash ||
    !["http:", "https:"].includes(app.protocol)
  )
    throw new PaymentError("not_configured");
  if (process.env.NODE_ENV === "production" && app.protocol !== "https:")
    throw new PaymentError("not_configured");
  const apiBase =
    process.env.YOOKASSA_TEST_API_URL ?? "https://api.yookassa.ru/v3/";
  if (apiBase !== "https://api.yookassa.ru/v3/") {
    const mock = new URL(apiBase);
    if (
      process.env.NODE_ENV === "production" ||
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
  const vatCode = Number(process.env.YOOKASSA_VAT_CODE);
  const subject = process.env.YOOKASSA_PAYMENT_SUBJECT;
  const paymentMode = process.env.YOOKASSA_PAYMENT_MODE;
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
    shopId: process.env.YOOKASSA_SHOP_ID,
    secret: process.env.YOOKASSA_SECRET_KEY,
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
