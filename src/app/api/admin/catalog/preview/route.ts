import { adminUser, catalogFailure, readWorkbookBody } from '@/lib/admin/http';
import { stageCatalog } from '@/lib/admin/catalog-service';
import { getDb } from '@/lib/db/client';
import { jsonPrivate, checkOrigin } from '@/lib/auth/http';
export const maxDuration = 120;
export async function POST(request: Request) {
  try {
    if (!checkOrigin(request)) return jsonPrivate({ message: 'Запрос отклонён.' }, 403);
    const user = await adminUser();
    if (!user) return jsonPrivate({ message: 'Нет доступа.' }, 404);
    if (request.headers.get('content-type') !== 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet') return jsonPrivate({ message: 'Нужен файл XLSX.' }, 400);
    return jsonPrivate(await stageCatalog(getDb(), user.id, await readWorkbookBody(request), 'leto-prices.xlsx'));
  } catch (error) { return catalogFailure(error); }
}
