import ExcelJS from 'exceljs';
import type { SupplierLedgerReport } from './report';
export async function supplierLedgerWorkbook(report: SupplierLedgerReport) {
  const book = new ExcelJS.Workbook(), meta = book.addWorksheet('Условия');
  meta.addRows([['Журнал', report.account.label], ['Источник', 'Ручной ввод владельца, без автоматического импорта'], ['Режим', report.account.testMode ? 'Тестовый' : 'Боевой'], ['Валюта', report.account.currency], ['Валютные суммы', 'В миллионных долях валютной единицы'], ['Рублёвые суммы', 'В целых копейках, неизвестные оставлены пустыми'], ['Оценка', 'FACT — внесённый факт, ESTIMATE — оценка, UNKNOWN — неизвестно'], ['Прибыль', 'Не рассчитывается'], ['Автоматическая сверка', 'Не подключена']]);
  const sheet = book.addWorksheet('Движения'); sheet.addRow(['Номер','Дата UTC','Вид','Валюта, миллионные','Стоимость, коп.','Оценка','Остаток, миллионные','Стоимость остатка, коп.','Качество остатка','Канал','Операция закупки','Исходная закупка','Внешняя ссылка/ID','Комментарий']);
  for (const entry of [...report.entries].reverse()) sheet.addRow([entry.sequence, entry.occurredAt, entry.kind, entry.amountAtoms, entry.rubCostMinor, entry.valuation, entry.balanceAtoms, entry.balanceRubMinor, entry.balanceQuality, entry.channel, entry.operationId, entry.originalPurchaseId, entry.reference, entry.reason]);
  for (const table of book.worksheets) { table.getRow(1).font = { bold: true }; table.views = [{ state: 'frozen', ySplit: 1 }]; table.columns.forEach(column => { column.width = 25; }); }
  return book.xlsx.writeBuffer();
}
