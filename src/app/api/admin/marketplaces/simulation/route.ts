import { z } from 'zod';
import { adminUser } from '@/lib/admin/http';
import { jsonPrivate, checkOrigin, readAuthJson } from '@/lib/auth/http';
import { getDb } from '@/lib/db/client';
import { requireMarketSimulation, importMockYandexOrderInTransaction, mockMarketSnapshot, MarketSimulationError } from '@/lib/marketplaces/simulation';
export async function GET() {
  const user = await adminUser(); if (!user) return jsonPrivate({ message: 'Не найдено.' }, 404);
  try { requireMarketSimulation(); } catch { return jsonPrivate({ enabled: false, orders: [] }); }
  try {
    const orders = await getDb().order.findMany({ where: { channel: 'YANDEX_MARKET', channelAccountId: { startsWith: 'mock-yandex:' } }, orderBy: { createdAt: 'desc' }, take: 30, select: { id: true, status: true, totalMinor: true, currency: true, createdAt: true, expiresAt: true, items: { orderBy: { position: 'asc' }, select: { id: true, position: true, planName: true, unitIndex: true, externalItemId: true, esim: { select: { id: true } }, deliveries: { where: { destination: 'yandex-mock' }, select: { status: true } } } } } });
    return jsonPrivate({ enabled: true, orders });
  } catch { return jsonPrivate({ message: 'Не удалось прочитать тестовую очередь.' }, 503); }
}
const schema = z.object({ offerId: z.uuid(), quantity: z.number().int().min(1).max(10), key: z.uuid() }).strict();
export async function POST(request: Request) {
  if (!checkOrigin(request)) return jsonPrivate({ message: 'Запрос отклонён.' }, 403);
  const user = await adminUser(); if (!user) return jsonPrivate({ message: 'Не найдено.' }, 404);
  const body = schema.safeParse(await readAuthJson(request, 16384)); if (!body.success) return jsonPrivate({ message: 'Проверьте товар и количество.' }, 400);
  try {
    requireMarketSimulation(); const db = getDb(), data = body.data;
    const result = await db.$transaction(async tx => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`market-scenario:${data.key}`}, 0))`;
    const mapping = await tx.marketplaceOffer.findUnique({ where: { id: data.offerId } });
    if (!mapping || mapping.channel !== 'YANDEX_MARKET') throw new MarketSimulationError('mapping_missing');
    const orderId = (BigInt(`0x${data.key.replaceAll('-', '').slice(0, 12)}`) + 1n).toString();
    const previous = await tx.order.findFirst({ where: { channel: 'YANDEX_MARKET', channelAccountId: `mock-yandex:${mapping.channelAccountId}`, externalOrderId: orderId } });
    let input;
    if (previous) {
      input = mockMarketSnapshot(previous).input;
      if (input.simulationKey !== data.key || input.items.length !== 1 || input.items[0].offerId !== mapping.externalOfferId || input.items[0].quantity !== data.quantity) throw new MarketSimulationError('conflict');
    } else {
      const now = new Date(), until = new Date(now); until.setUTCDate(until.getUTCDate() + 30);
      input = { simulationKey: data.key, campaignId: mapping.channelAccountId, orderId, fake: true, status: 'PROCESSING', paymentType: 'PREPAID', deliveryType: 'EMAIL', currency: 'RUB', processingAt: now.toISOString(), activateTill: until.toISOString().slice(0, 10), items: [{ id: '1', offerId: mapping.externalOfferId, quantity: data.quantity, cashMinor: data.quantity * 100000 }] };
    }
    return importMockYandexOrderInTransaction(tx, user.id, input);
    });
    return jsonPrivate(result, 201);
  } catch (error) {
    if (error instanceof MarketSimulationError) return jsonPrivate({ message: error.kind === 'disabled' ? 'Симулятор доступен только локально при MARKETPLACE_MODE=mock.' : error.kind === 'conflict' ? 'Этот ключ уже относится к другому составу заказа.' : 'Проверьте привязку. Для Маркета магазин должен иметь числовой campaignId; импорт просроченного заказа не допускается.' }, error.kind === 'disabled' ? 503 : 409);
    return jsonPrivate({ message: 'Результат неизвестен. Повторите с тем же ключом; второй заказ не создавайте.' }, 503);
  }
}
