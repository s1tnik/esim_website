import { config } from 'dotenv';
import { tsimConfig, tsimCatalogConfig, TSIM_SANDBOX_URL, TSIM_PRODUCTION_URL } from '../src/lib/supplier/config';
import { TsimClient, TsimError } from '../src/lib/supplier/tsim';

config({ path: ['.env.local', '.env'], quiet: true });
async function main() {
  let settings;
  try { settings = process.argv.includes('--catalog') ? tsimCatalogConfig() : tsimConfig(); }
  catch (error) {
    console.error(error instanceof Error ? error.message : 'Некорректная конфигурация TSim');
    process.exitCode = 1;
    return;
  }
  // This probe never purchases, even when the application's purchase flag is enabled.
  const client = new TsimClient({ ...settings, allowPurchases: false });
  console.log(`TSim: ${settings.baseUrl === TSIM_SANDBOX_URL ? 'sandbox' : settings.baseUrl === TSIM_PRODUCTION_URL ? 'production read-only' : 'custom API host'}. Проверка без закупки.`);
  await client.listPlans(1, 1);
  console.log('TSim: авторизация и запрос каталога успешны. Закупки не выполнялись.');
  console.log('Выдача профиля и связь этим запросом не проверяются.');
}
main().catch((error: unknown) => {
  console.error(error instanceof TsimError ? `TSim: ${error.kind}${error.httpStatus ? `; HTTP ${error.httpStatus}` : ''}${error.providerCode !== undefined ? `; API code ${error.providerCode}` : ''}. Проверка доступа не пройдена. Ответ поставщика и секреты скрыты.` : 'TSim: проверка не выполнена.');
  process.exitCode = 1;
});
