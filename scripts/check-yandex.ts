import { config } from 'dotenv';
import { YandexOrdersReader, yandexConfig, YandexError } from '../src/lib/marketplaces/yandex';
config({ path: ['.env.local', '.env'], quiet: true });
async function main() {
  const page = await new YandexOrdersReader(yandexConfig()).page(true);
  console.log(JSON.stringify({ mode: 'read-only', testOrders: page.orders.map(order => ({ id: order.orderId, status: order.status, units: order.items.reduce((n, item) => n + item.count, 0), digitalDeliverySupported: order.digitalDeliverySupported, processing: order.processing })), hasNextPage: Boolean(page.nextPageToken) }, null, 2));
}
main().catch(error => { console.error(error instanceof YandexError ? `Проверка Маркета: ${error.kind}. Заказы не изменялись.` : 'Не удалось прочитать заказы Маркета.'); process.exitCode = 1; });
