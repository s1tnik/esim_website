import { adminUser } from '@/lib/admin/http';
import { jsonPrivate, checkOrigin, readAuthJson } from '@/lib/auth/http';
import { getDb } from '@/lib/db/client';
import { listOffers, saveOffer, removeDraftOffer, OfferError } from '@/lib/marketplaces/offers';
function failure(error: unknown) {
  if (error instanceof OfferError) {
    if (error.kind === 'forbidden') return jsonPrivate({ message: 'Не найдено.' }, 404);
    return jsonPrivate({ message: error.kind === 'conflict' ? 'Привязка уже используется или артикул связан с другим тарифом. Изменения не сохранены.' : 'Проверьте канал, магазин, артикул и тариф.' }, 409);
  }
  return jsonPrivate({ message: 'Не удалось сохранить привязку. Обновите список перед повтором.' }, 503);
}
export async function GET() {
  const user = await adminUser(); if (!user) return jsonPrivate({ message: 'Не найдено.' }, 404);
  try { return jsonPrivate({ offers: await listOffers(getDb(), user.id) }); } catch (error) { return failure(error); }
}
export async function POST(request: Request) {
  if (!checkOrigin(request)) return jsonPrivate({ message: 'Запрос отклонён.' }, 403);
  const user = await adminUser(); if (!user) return jsonPrivate({ message: 'Не найдено.' }, 404);
  try { return jsonPrivate(await saveOffer(getDb(), user.id, await readAuthJson(request, 16384)), 201); } catch (error) { return failure(error); }
}

export async function DELETE(request: Request) {
  if (!checkOrigin(request)) return jsonPrivate({ message: 'Запрос отклонён.' }, 403);
  const user = await adminUser(); if (!user) return jsonPrivate({ message: 'Не найдено.' }, 404);
  try { const body = await readAuthJson(request, 16384) as { id?: unknown } | null; if (typeof body?.id !== 'string') throw new OfferError('invalid'); return jsonPrivate(await removeDraftOffer(getDb(), user.id, body.id)); } catch (error) { return failure(error); }
}
