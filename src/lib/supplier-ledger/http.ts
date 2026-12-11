import { jsonPrivate } from '@/lib/auth/http';
import { SupplierLedgerError } from './service';
export function supplierLedgerFailure(error: unknown) {
  if (error instanceof SupplierLedgerError) {
    if (error.kind === 'forbidden' || error.kind === 'not_found') return jsonPrivate({ message: 'Не найдено.' }, 404);
    if (error.kind === 'export_limit') return jsonPrivate({ message: 'В журнале больше 5 000 записей. Полный Excel пока недоступен; неполный файл не создан.' }, 413);
    if (error.kind === 'conflict') return jsonPrivate({ message: 'Журнал изменился, внешний ID уже записан или закупка относится к другому счёту/режиму. Обновите журнал.' }, 409);
    return jsonPrivate({ message: 'Проверьте суммы, дату и исходную закупку. Нельзя списать больше остатка, превысить компенсацию или изменить прошлый курс.' }, 400);
  }
  return jsonPrivate({ message: 'Не удалось подтвердить запись. Повторите с тем же ключом или обновите журнал перед новой операцией.' }, 503);
}
