import { z } from 'zod';
import { revalidatePath } from 'next/cache';
import { adminUser } from '@/lib/admin/http';
import { checkOrigin, readAuthJson, jsonPrivate } from '@/lib/auth/http';
import { getDb } from '@/lib/db/client';
import { contentKey } from '@/lib/content/schema';
import { changeContent, contentDetail, contentVersionPreview, ContentError } from '@/lib/content/service';
const maxRequestBytes = 8 * 1024 * 1024;
function failure(error: unknown) {
  if (error instanceof ContentError) {
    if (error.kind === 'forbidden' || error.kind === 'not_found') return jsonPrivate({ message: 'Не найдено.' }, 404);
    if (error.kind === 'conflict') return jsonPrivate({ message: 'Страница уже изменилась или действие недоступно. Обновите редактор перед повтором.' }, 409);
    return jsonPrivate({ message: 'Проверьте тексты, тип страницы, уникальные ID и ссылки HTTPS.' }, 400);
  }
  return jsonPrivate({ message: 'Не удалось подтвердить действие. Повторите с тем же ключом или обновите историю.' }, 503);
}
export async function GET(request: Request) {
  const user = await adminUser(); if (!user) return jsonPrivate({ message: 'Не найдено.' }, 404);
  const params = new URL(request.url).searchParams, key = contentKey.safeParse(params.get('key'));
  if (!key.success || [...params.keys()].some(name => !['key', 'version'].includes(name) || params.getAll(name).length !== 1)) return jsonPrivate({ message: 'Выберите страницу.' }, 400);
  try { const version = params.get('version'); if (version && !z.uuid().safeParse(version).success) throw new ContentError('invalid'); return jsonPrivate(version ? await contentVersionPreview(getDb(), user.id, key.data, version) : await contentDetail(getDb(), user.id, key.data)); } catch (error) { return failure(error); }
}
export async function POST(request: Request) {
  if (!checkOrigin(request)) return jsonPrivate({ message: 'Запрос отклонён.' }, 403);
  const user = await adminUser(); if (!user) return jsonPrivate({ message: 'Не найдено.' }, 404);
  if (Number(request.headers.get('content-length')) > maxRequestBytes) {
    return jsonPrivate({ message: 'Размер запроса превышает 8 МБ.' }, 413);
  }
  try { const result = await changeContent(getDb(), user.id, await readAuthJson(request, maxRequestBytes)); revalidatePath('/', 'layout'); return jsonPrivate(result); } catch (error) { return failure(error); }
}
