import { z } from 'zod';
import { adminUser, catalogFailure } from '@/lib/admin/http';
import { rollbackCatalog } from '@/lib/admin/catalog-service';
import { getDb } from '@/lib/db/client';
import { jsonPrivate, checkOrigin, readAuthJson } from '@/lib/auth/http';
export const maxDuration = 120;
export async function POST(request: Request) {
  try {
    if (!checkOrigin(request)) return jsonPrivate({ message: 'Запрос отклонён.' }, 403);
    const user = await adminUser();
    if (!user) return jsonPrivate({ message: 'Нет доступа.' }, 404);
    const body = z.object({ versionId: z.uuid() }).strict().safeParse(await readAuthJson(request));
    if (!body.success) return jsonPrivate({ message: 'Проверьте версию.' }, 400);
    return jsonPrivate(await rollbackCatalog(getDb(), user.id, body.data.versionId));
  } catch (error) { return catalogFailure(error); }
}
