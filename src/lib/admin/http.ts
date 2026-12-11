import 'server-only';
import { currentUser, jsonPrivate } from '@/lib/auth/http';
import { CatalogError } from './catalog-workbook';
export async function adminUser() {
  const user = await currentUser();
  return user?.role === 'ADMIN' ? user : null;
}
export function catalogFailure(error: unknown) {
  if (error instanceof CatalogError) return jsonPrivate({ message: error.message, errors: error.rows }, 400);
  return jsonPrivate({ message: 'Не удалось обработать прайс. Изменения не опубликованы.' }, 503);
}
export async function readWorkbookBody(request: Request) {
  const reader = request.body?.getReader();
  if (!reader) throw new CatalogError('Выберите XLSX-файл.');
  const chunks: Uint8Array[] = [];
  let length = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    length += value.byteLength;
    if (length > 2 * 1024 * 1024) { await reader.cancel(); throw new CatalogError('Файл больше 2 МБ.'); }
    chunks.push(value);
  }
  return Buffer.concat(chunks);
}
