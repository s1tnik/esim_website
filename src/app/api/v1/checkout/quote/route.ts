import { z } from 'zod';
import { checkOrigin, jsonPrivate, readAuthJson } from '@/lib/auth/http';
import { buyerAccess, checkoutFailure } from '@/lib/checkout/http';
import { getDb } from '@/lib/db/client';
import { pricingFields } from '@/lib/checkout/input';
import { checkoutPricing } from '@/lib/checkout/pricing';
export async function POST(request: Request) {
  if (!checkOrigin(request)) return jsonPrivate({ message: 'Запрос отклонён.' }, 403);
  const data = z.object(pricingFields).strict().safeParse(await readAuthJson(request));
  if (!data.success) return jsonPrivate({ message: 'Проверьте параметры заказа.' }, 400);
  try {
    const { access } = await buyerAccess();
    if (!access.userId && !access.guestSessionId) return jsonPrivate({ message: 'Подтвердите почту.' }, 401);
    const quote = await getDb().$transaction(async tx => {
      const scope = access.userId ?? access.guestSessionId; if (!scope) return null;
      // A shared DB counter limits brute-force coupon checks across requests and workers.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`quote:${scope}`}, 0))`;
      const now = new Date(), key = `quote:${scope}`;
      const rate = await tx.authRateLimit.findUnique({ where: { key } });
      if (rate && rate.expiresAt > now && rate.count >= 20) return null;
      await tx.authRateLimit.upsert({ where: { key }, create: { key, count: 1, windowStart: now, expiresAt: new Date(Date.now() + 60_000) }, update: rate && rate.expiresAt > now ? { count: { increment: 1 } } : { count: 1, windowStart: now, expiresAt: new Date(Date.now() + 60_000) } });
      // Return errors outside the transaction so failed coupon attempts still consume the rate limit.
      try { return { quote: (await checkoutPricing(tx, access, data.data)).quote }; }
      catch (error) { return { error }; }
    });
    if (!quote) return jsonPrivate({ message: 'Слишком много проверок. Повторите через минуту.' }, 429);
    if ('error' in quote) return checkoutFailure(quote.error);
    return jsonPrivate(quote);
  } catch (error) { return checkoutFailure(error); }
}
