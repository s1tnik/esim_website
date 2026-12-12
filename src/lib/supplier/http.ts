import { jsonPrivate } from '@/lib/auth/http';
import { SupplierCatalogError } from './sync';
import { tsimCatalogConfig, TSIM_PRODUCTION_URL } from './config';
export function supplierSyncSettings() {
  if (process.env.TSIM_CATALOG_SYNC_ENABLED !== 'true') throw new SupplierCatalogError('unavailable');
  const settings = tsimCatalogConfig();
  if (settings.baseUrl !== TSIM_PRODUCTION_URL) throw new SupplierCatalogError('unavailable');
  return settings;
}
export function supplierFailure(error: unknown) {
  if (error instanceof SupplierCatalogError) {
    if (error.kind === 'forbidden') return jsonPrivate({ message: 'Не найдено.' }, 404);
    if (error.kind === 'conflict') return jsonPrivate({ message: 'Состояние изменилось или действует пауза после обновления. Обновите список перед повтором.' }, 409);
    if (error.kind === 'invalid') return jsonPrivate({ message: 'Проверьте параметры. Выгрузка ограничена 50 000 строк без усечения.' }, 400);
    return jsonPrivate({ message: 'Выбранные тарифы поставщика ещё не обновлены или синхронизация не настроена. Последние данные сохранены.' }, 503);
  }
  return jsonPrivate({ message: 'Не удалось подтвердить действие. Обновите список перед повтором; прежние данные сохранены.' }, 503);
}
