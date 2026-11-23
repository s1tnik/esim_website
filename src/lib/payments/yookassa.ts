import { z } from "zod";
import { PaymentError, type PaymentConfig } from "./config";

export const providerPayment = z.object({
  id: z.string().uuid(),
  status: z.enum(["pending", "waiting_for_capture", "succeeded", "canceled"]),
  paid: z.boolean(),
  test: z.boolean(),
  amount: z.object({
    value: z.string().regex(/^\d+\.\d{2}$/),
    currency: z.string().length(3),
  }),
  recipient: z.object({ account_id: z.string() }),
  metadata: z.object({
    order_id: z.string().uuid(),
    local_payment_id: z.string().uuid(),
  }),
  confirmation: z
    .object({ type: z.string(), confirmation_url: z.string().url().optional() })
    .optional(),
});
export type ProviderPayment = z.infer<typeof providerPayment>;
export type CreatePaymentBody = {
  amount: { value: string; currency: "RUB" };
  capture: true;
  description: string;
  confirmation: { type: "redirect"; return_url: string };
  metadata: { order_id: string; local_payment_id: string };
  receipt: {
    customer: { email: string };
    items: Array<{
      description: string;
      quantity: number;
      measure: "piece";
      amount: { value: string; currency: "RUB" };
      vat_code: number;
      payment_mode: PaymentConfig["paymentMode"];
      payment_subject: PaymentConfig["subject"];
    }>;
  };
};
export interface PaymentGateway {
  create(body: CreatePaymentBody, key: string): Promise<ProviderPayment>;
  get(id: string): Promise<ProviderPayment>;
}
export class YookassaClient implements PaymentGateway {
  constructor(
    private config: PaymentConfig,
    private fetcher: typeof fetch = fetch,
  ) {}
  private async request(path: string, body?: CreatePaymentBody, key?: string) {
    let response: Response;
    try {
      response = await this.fetcher(new URL(path, this.config.apiBase), {
        method: body ? "POST" : "GET",
        headers: {
          Authorization: `Basic ${Buffer.from(`${this.config.shopId}:${this.config.secret}`).toString("base64")}`,
          "Content-Type": "application/json",
          ...(key ? { "Idempotence-Key": key } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(15_000),
        cache: "no-store",
        redirect: "error",
      });
    } catch {
      throw new PaymentError("unavailable");
    }
    if (!response.ok) throw new PaymentError("unavailable");
    try {
      return providerPayment.parse(await response.json());
    } catch {
      throw new PaymentError("invalid_response");
    }
  }
  create(body: CreatePaymentBody, key: string) {
    return this.request("payments", body, key);
  }
  get(id: string) {
    if (!z.uuid().safeParse(id).success)
      throw new PaymentError("invalid_response");
    return this.request(`payments/${id}`);
  }
}
export function minorValue(minor: number) {
  if (!Number.isSafeInteger(minor) || minor <= 0)
    throw new PaymentError("invalid_response");
  return `${Math.floor(minor / 100)}.${String(minor % 100).padStart(2, "0")}`;
}
export function safeConfirmationUrl(value: string, config: PaymentConfig) {
  const url = new URL(value);
  const official = ["yoomoney.ru", "yookassa.ru"].some(
    (host) => url.hostname === host || url.hostname.endsWith(`.${host}`),
  );
  const local =
    config.apiBase !== "https://api.yookassa.ru/v3/" &&
    url.origin === new URL(config.apiBase).origin;
  if (
    url.username ||
    url.password ||
    (!local && (url.protocol !== "https:" || !official))
  )
    throw new PaymentError("invalid_response");
  return url.toString();
}
