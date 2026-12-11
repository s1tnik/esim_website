import ExcelJS from 'exceljs';
import type { SupplierPriceRow } from './admin';
import { supplierRow } from './admin';
export async function supplierWorkbook(rows: SupplierPriceRow[], synchronizedAt: Date) {
  const book = new ExcelJS.Workbook(); book.creator = 'LETO';
  const sheet = book.addWorksheet('Закупочные цены');
  sheet.addRow(['Данные TSim; розничные цены LETO этим файлом не меняются.']);
  sheet.addRow(['Последнее успешное полное обновление (UTC)', synchronizedAt.toISOString()]);
  sheet.addRow(['Код LETO','Код TSim','Название поставщика','Название LETO','Страны поставщика','Закупочная цена','Валюта','Прежняя закупка','Прежняя валюта','Цена изменилась','Дата изменения (UTC)','Обновлено из API (UTC)','Доступность','Дни поставщика','Объём поставщика (МБ)','Суточный','Суточный объём (МБ)']);
  for (const row of rows) {
    const view = supplierRow(row), data = (row.supplierSnapshot ?? {}) as Record<string, unknown>;
    const covers = Array.isArray(data.coverages) ? data.coverages.map(c => typeof c === 'object' && c && 'country_code' in c ? String(c.country_code) : '').join(', ') : '';
    // All values are literal strings. No formulas, executable links or automatic retail conversions.
    sheet.addRow([row.letoCode ?? '', row.supplierPlanId, row.supplierName ?? '',row.name,covers,view.cost ?? '',view.currency ?? '',view.previousCost ?? '',view.previousCurrency ?? '',view.changed ? 'Да' : 'Нет',view.changedAt ?? '',view.updatedAt ?? '',view.available === null ? 'Не проверена' : view.available ? 'Доступен' : 'Недоступен',String(data.day ?? ''),String(data.data_allowance ?? ''),data.is_daily === true ? 'Да' : 'Нет',String(data.day_data_allowance ?? '')]);
  }
  sheet.views = [{ state: 'frozen', ySplit: 3 }]; sheet.autoFilter = 'A3:Q3';
  sheet.columns.forEach(column => { column.width = 24; });
  sheet.getRow(3).font = { bold: true };
  return Buffer.from(await book.xlsx.writeBuffer());
}
