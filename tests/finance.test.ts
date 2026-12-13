import { test } from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import { financeFilters, formatMinor } from '../src/lib/finance/filters';
import { financeWorkbook } from '../src/lib/finance/workbook';
import type { FinanceReport } from '../src/lib/finance/report';
test('finance filters use inclusive UTC days, a bounded range and explicit live/test separation', () => {
  const defaults = financeFilters({}, new Date('2026-12-09T23:59:59Z')); assert.equal(defaults.from, '2026-11-10'); assert.equal(defaults.to, '2026-12-09'); assert.equal(defaults.mode, 'live');
  const leap = financeFilters({ from: '2024-01-01', to: '2024-12-31', mode: 'test' }); assert.equal(leap.endDate.toISOString(), '2025-01-01T00:00:00.000Z'); assert.equal(leap.testMode, true);
  for (const raw of [{ from: '2026-02-31', to: '2026-03-01' }, { from: '2025-01-01', to: '2026-01-02' }, { from: '2026-12-10', to: '2026-12-09' }, { mode: 'all' }, { page: '0' }, { page: '1 OR 1=1' }, { from: '2026-01-01' }]) assert.throws(() => financeFilters(raw), /invalid_filter/);
});
test('financial totals preserve integer kopecks beyond floating-point precision', () => {
  assert.equal(formatMinor('100001'), '1\u00a0000,01'); assert.equal(formatMinor('-1'), '−0,01'); assert.equal(formatMinor('9223372036854775807').replaceAll('\u00a0', ''), '92233720368547758,07');
});
test('financial Excel exports store provider strings literally and retain exact large amounts', async () => {
  const provider = '=HYPERLINK("https://invalid.example", "x")';
  const report: FinanceReport = {
    items: { totals: [], rows: [{ eventId: 'purchase', itemId: 'item', orderId: 'order', planId: 'plan',
      planName: 'Plan', countries: 'Турция', allowanceMb: '1024', durationDays: 7, isDaily: false,
      kind: 'PURCHASE', paidAt: '2026-12-09T00:00:00Z', amountMinor: '10501',
      paymentMethod: 'sbp', procurementMinor: '5068', compensationMinor: null }] },
    customerBonuses: { available: '0', pending: '0', frozen: '0', debt: '0' },
    filters: { from: '2026-12-01', to: '2026-12-09', mode: 'test', page: 1, timezone: 'UTC' }, generatedAt: '2026-12-09T00:00:00Z', summary: [{ provider, currency: 'RUB', payments: '1', orders: '1', refunds: '0', receivedMinor: '9223372036854775807', returnedMinor: '0', netMinor: '9223372036854775807' }], events: [], bonuses: [], purchaseAdjustments: [], reconciliation: [], invalidConfirmedRefunds: '0', hasNext: false, costsKnown: false };
  const buffer = await financeWorkbook(report), book = new ExcelJS.Workbook(); await book.xlsx.load(buffer);
  const sheet = book.getWorksheet('Деньги')!; assert.equal(sheet.getCell('A2').value, provider); assert.equal(sheet.getCell('A2').type, ExcelJS.ValueType.String); assert.equal(sheet.getCell('F2').value, '9223372036854775807'); assert.equal(book.worksheets.length, 8);
  const items = book.getWorksheet('Операции по eSIM')!;
  assert.equal(items.getCell('C2').value, 'Турция');
  assert.equal(items.getCell('G2').value, 105.01);
  assert.equal(items.getCell('H2').value, 'СБП');
  assert.equal(items.getCell('I2').value, null);
  assert.equal(items.getCell('K2').value, 50.68);
});
