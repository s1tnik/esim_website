import { z } from 'zod';
import { adminUser } from '@/lib/admin/http';
import { checkOrigin, jsonPrivate, readAuthJson } from '@/lib/auth/http';
import { getDb } from '@/lib/db/client';
import { bindStaffProfile } from '@/lib/admin/bind-profile';
import { credentialVault } from '@/lib/fulfillment/credentials';
import { tsimOrderReader } from '@/lib/fulfillment/tsim-adapter';
import { TsimError } from '@/lib/supplier/tsim';

const input = z.object({ itemId: z.uuid(), topupId: z.string().trim().min(1).max(128).regex(/^[^\s\x00-\x1f\x7f]+$/).optional() }).strict();

export async function POST(request: Request) {
  if (!checkOrigin(request)) return jsonPrivate({ message: 'Запрос отклонён.' }, 403);
  const user = await adminUser();
  if (!user) return jsonPrivate({ message: 'Не найдено.' }, 404);
  const data = input.safeParse(await readAuthJson(request));
  if (!data.success) return jsonPrivate({ message: 'Проверьте номер закупки TSim.' }, 400);
  try {
    const result = await bindStaffProfile(getDb(), user.id, data.data.itemId, data.data.topupId, tsimOrderReader, credentialVault());
    return jsonPrivate({ message: result.bound ? 'Профиль привязан. Письмо поставлено в очередь.' : 'Поставщик пока не вернул готовый профиль.' });
  } catch (error) {
    if (error instanceof Error && error.message === 'SUPPLIER_READ_NOT_CONFIGURED') {
      return jsonPrivate({ message: 'Чтение заказов для этого аккаунта TSim не настроено.' }, 503);
    }
    if (error instanceof TsimError) {
      return jsonPrivate({ message: 'TSim не подтвердил готовый профиль. Проверьте закупку в кабинете поставщика.' }, 502);
    }
    return jsonPrivate({ message: 'Профиль уже привязан, не соответствует заказу или позиция недоступна. Обновите карточку.' }, 409);
  }
}
