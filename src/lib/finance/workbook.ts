import ExcelJS from 'exceljs';
import type { FinanceReport } from './report';
export async function financeWorkbook(report: FinanceReport) {
  const book = new ExcelJS.Workbook(); book.creator = 'LETO';
  const meta = book.addWorksheet('Условия');
  meta.addRows([['Отчёт', 'Подтверждённое движение денег сайта'], ['С', report.filters.from], ['По включительно', report.filters.to], ['Часовой пояс', 'UTC'], ['Режим', report.filters.mode === 'test' ? 'Тестовые операции' : 'Боевые операции'], ['Построен', report.generatedAt], ['Единица денежных сумм', 'Целые копейки, сохранены текстом без потери точности'], ['Расходы / комиссии / прибыль', 'Не определены; не входят в этот отчёт'], ['Сверка', 'На момент построения, вне границ выбранного периода'], ['Возвраты без корректных реквизитов', report.invalidConfirmedRefunds]]);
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
