import { config } from 'dotenv';
import { tsimConfig } from '../src/lib/supplier/config';
import { TsimClient, TsimError } from '../src/lib/supplier/tsim';

config({ path: ['.env.local', '.env'], quiet: true });
async function main() {
  let settings;
  try { settings = tsimConfig(); }
  catch (error) {
    console.error(error instanceof Error ? error.message : 'Некорректная конфигурация TSim');
    process.exitCode = 1;
    return;
  }
  // This probe never purchases, even when the application's purchase flag is enabled.
  const client = new TsimClient({ ...settings, allowPurchases: false });
  await client.listPlans(1, 1);
  console.log('TSim: авторизация и запрос каталога успешны. Закупки не выполнялись.');
  console.log('Тип аккаунта (тестовый/боевой) этим запросом не определяется.');
}
main().catch((error: unknown) => {
  console.error(error instanceof TsimError ? `TSim: ${error.kind}. Проверьте доступы и адрес API.` : 'TSim: проверка не выполнена.');
  process.exitCode = 1;
});
