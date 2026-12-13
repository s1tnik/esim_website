import ExcelJS from 'exceljs';
import { formatMinor } from './filters';
import type { FinanceReport } from './report';
export async function financeWorkbook(report: FinanceReport) {
  const book = new ExcelJS.Workbook(); book.creator = 'LETO';
  const meta = book.addWorksheet('Условия');
  meta.addRows([['Отчёт', 'Подтверждённое движение денег сайта'], ['С', report.filters.from], ['По включительно', report.filters.to], ['Часовой пояс', 'UTC'], ['Режим', report.filters.mode === 'test' ? 'Тестовые операции' : 'Боевые операции'], ['Построен', report.generatedAt], ['Единица денежных сумм', 'Целые копейки, сохранены текстом без потери точности'], ['Комиссии эквайринга', 'Источник фактических комиссий пока не подключён'], ['Сверка', 'На момент построения, вне границ выбранного периода'], ['Возвраты без корректных реквизитов', report.invalidConfirmedRefunds]]);
  // Excel keeps 15 significant decimal digits; preserve larger totals as exact text.
  const rub = (minor: string | null) => {
    if (minor === null) return null;
    return minor.replace(/^-/, '').length <= 15 ? Number(minor) / 100 : formatMinor(minor).replace(/\s/g, '');
  };
  const tariffs = book.addWorksheet('Сводка eSIM');
  tariffs.addRow(['Тариф', 'Продано, шт.', 'Продажи, ₽', 'Возвращено, шт.', 'Возвраты, ₽', 'Учтённая закупка, ₽', 'Продажи без стоимости, шт.', 'Эквайринг, ₽']);
  for (const row of report.items.totals) {
    tariffs.addRow([row.planName ?? 'Все тарифы', row.sold, rub(row.salesMinor), row.refunded, rub(row.refundsMinor), rub(row.procurementMinor), row.missingProcurement, null]);
  }
  for (const column of [3, 5, 6, 8]) tariffs.getColumn(column).numFmt = '0.00';
  const items = book.addWorksheet('Операции по eSIM');
  items.addRow(['Дата покупки UTC', 'Номер заказа', 'Страна', 'Интернет, МБ', 'Срок, дней', 'Операция',
    'Сумма, ₽', 'Способ оплаты', 'Эквайринг, ₽', 'Корректировка эквайринга, ₽', 'Закупочная стоимость, ₽', 'Компенсация TSim, ₽']);
  for (const row of report.items.rows) {
    const method = row.paymentMethod === 'card' ? 'Карта' : row.paymentMethod === 'sbp' ? 'СБП' : null;
    const purchase = row.kind === 'PURCHASE';
    items.addRow([row.paidAt, row.orderId, row.countries,
      row.allowanceMb && row.isDaily ? `${row.allowanceMb} в день` : row.allowanceMb, row.durationDays,
      purchase ? 'Покупка' : 'Возврат', rub(row.amountMinor), method, null, null,
      purchase ? rub(row.procurementMinor) : null, purchase ? null : rub(row.compensationMinor)]);
  }
  for (const column of [7, 9, 10, 11, 12]) items.getColumn(column).numFmt = '0.00';
  meta.addRows([
    ['Отчёт по eSIM', 'Продажи сайта в рублях по дате оплаты, возвраты по дате подтверждения возврата'],
    ['Закупки', 'По связанным записям TSim. Стоимость отражается в строке продажи'],
    ['Компенсации', 'По состоянию журнала на дату отчёта, в строке возврата покупателю'],
    ['Пустые суммы', 'Нет подтверждённых данных либо показатель неприменим'],
    ['Бонусы покупателей', 'Баланс на дату построения отчёта по выбранному режиму'],
    ['Доступно', report.customerBonuses.available],
    ['Ожидает начисления', report.customerBonuses.pending],
    ['Заморожено', report.customerBonuses.frozen],
    ['Долг', report.customerBonuses.debt],
  ]);
  const summary = book.addWorksheet('Деньги');
  summary.addRow(['Провайдер', 'Валюта', 'Оплаты', 'Заказы', 'Возвраты', 'Поступления, коп.', 'Возвраты, коп.', 'Разница, коп.']);
  for (const row of report.summary) summary.addRow([row.provider, row.currency, row.payments, row.orders, row.refunds, row.receivedMinor, row.returnedMinor, row.netMinor]);
  const events = book.addWorksheet('Операции');
  events.addRow(['Дата UTC', 'Вид', 'ID операции', 'Заказ', 'Провайдер', 'Валюта', 'Сумма, коп.']);
  for (const row of report.events) events.addRow([row.occurredAt, row.kind === 'PAYMENT' ? 'Оплата' : 'Возврат', row.id, row.orderId, row.provider, row.currency, row.amountMinor]);
  const bonuses = book.addWorksheet('Бонусный журнал'); bonuses.addRow(['Вид записи', 'Бонусы со знаком', 'Записи']);
  for (const row of report.bonuses) bonuses.addRow([row.kind, row.points, row.entries]);
  const adjustments = book.addWorksheet('Скидки при покупке'); adjustments.addRow(['Валюта', 'Списано бонусов', 'Промокоды, коп.']);
  for (const row of report.purchaseAdjustments) adjustments.addRow([row.currency, row.spentPoints, row.couponDiscountMinor]);
  const checks = book.addWorksheet('Сверка'); checks.addRow(['Провайдер', 'Валюта', 'Платежи с расхождением', 'Абсолютное расхождение, коп.']);
  for (const row of report.reconciliation) checks.addRow([row.provider, row.currency, row.payments, row.differenceMinor]);
  // Every cell is a literal string/number; provider text is never interpreted as an Excel formula or link.
  for (const sheet of book.worksheets) { sheet.views = [{ state: 'frozen', ySplit: 1 }]; sheet.getRow(1).font = { bold: true }; sheet.columns.forEach(column => { column.width = 28; }); }
  return book.xlsx.writeBuffer();
}
