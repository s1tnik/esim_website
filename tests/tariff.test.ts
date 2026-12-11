import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tariffCategory, plansForDuration, dataLabel } from '../src/lib/catalog/tariff';
import { plans } from '../src/lib/catalog';

test('categories use exact daily amount and respect explicit unlimited flag', () => {
  const plan = { gb: 6.999, days: 7 };
  assert.equal(tariffCategory(plan), 'Старт');
  assert.equal(tariffCategory({ ...plan, gb: 7 }), 'Комфорт');
  assert.equal(tariffCategory({ ...plan, gb: 14 }), 'Комфорт');
  assert.equal(tariffCategory({ ...plan, gb: 14.001 }), 'Для работы');
  assert.equal(tariffCategory({ ...plan, gb: 1.5, isDaily: true }), 'Комфорт');
  assert.equal(tariffCategory({ ...plan, gb: 1, unlimited: true }), 'Безлимит');
  assert.equal(tariffCategory({ ...plan, gb: null }), null);
  assert.notEqual(dataLabel({ gb: null }), 'Безлимитный интернет');
});
test('duration selection excludes unavailable plans and orders by retail price without mutating input', () => {
  const sample = [
    { ...plans[0], id: 'b', days: 7, price: 500 },
    { ...plans[0], id: 'a', days: 7, price: 100 },
    { ...plans[0], id: 'hidden', days: 7, price: 1, purchasable: false },
    { ...plans[0], id: 'long', days: 30, price: 200 },
  ];
  assert.deepEqual(plansForDuration(sample, 7).map(p => p.id), ['a', 'b']);
  assert.deepEqual(plansForDuration(sample, 15), []);
  assert.equal(sample[0].id, 'b');
});
