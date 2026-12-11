import { test } from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import { retailWorkbook, readRetailWorkbook, CatalogError, type RetailRow } from '../src/lib/admin/catalog-workbook';
export const sampleRow: RetailRow = {
  letoCode: 'EG-7-1', supplier: 'tsim', supplierPlanId: 'example-sku', coverages: [{ code: 'EG', operators: ['Example'] }],
  name: 'Египет 1 ГБ', description: 'Карты и сообщения', durationDays: 7, dataAllowanceMb: '1024',
  isDaily: false, unlimited: false, amountMinor: 59123, published: true, networkTypes: ['4G/LTE'],
  activationWindowDays: 90, hotspotAllowed: null, highSpeedDailyMb: null, throttledSpeedValue: null, throttledSpeedUnit: null,
};
test('Excel template round-trip preserves kopecks, coverage and unknown conditions', async () => {
  const parsed = await readRetailWorkbook(await retailWorkbook([sampleRow]));
  assert.deepEqual(parsed, [sampleRow]);
  assert.equal(parsed[0].amountMinor, 59123);
});
test('one invalid row or formula rejects the entire workbook with row numbers', async () => {
  const buffer = await retailWorkbook([sampleRow, { ...sampleRow, letoCode: 'BAD', supplierPlanId: 'other', amountMinor: -1 }]);
  await assert.rejects(readRetailWorkbook(buffer), error => error instanceof CatalogError && error.rows[0].row === 3);
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(await retailWorkbook([sampleRow]) as unknown as ExcelJS.Buffer);
  book.getWorksheet('Тарифы')!.getCell('K2').value = { formula: '1+1', result: 2 };
  await assert.rejects(readRetailWorkbook(Buffer.from(await book.xlsx.writeBuffer())), error => error instanceof CatalogError && error.rows[0].message.includes('Формулы'));
  await assert.rejects(readRetailWorkbook(Buffer.alloc(2 * 1024 * 1024 + 1)));
});
