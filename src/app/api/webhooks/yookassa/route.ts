import { z } from "zod";
import { readAuthJson, jsonPrivate } from "@/lib/auth/http";
import { getDb } from "@/lib/db/client";
import { paymentConfig } from "@/lib/payments/config";
import { YookassaClient } from "@/lib/payments/yookassa";
import { processWebhook } from "@/lib/payments/service";
export async function POST(request: Request) {
  const body = z
    .object({
      type: z.literal("notification"),
      event: z.string(),
      object: z.object({ id: z.uuid() }),
    })
    .safeParse(await readAuthJson(request));
  if (!body.success) return jsonPrivate({ ok: false }, 400);
  if (!["payment.succeeded", "payment.canceled"].includes(body.data.event))
    return jsonPrivate({ ok: true });
  try {
    const config = paymentConfig();
    await processWebhook(
      getDb(),
      new YookassaClient(config),
      config,
      body.data.object.id,
    );
    return jsonPrivate({ ok: true });
  } catch {
    return jsonPrivate({ ok: false }, 503);
  }
}
