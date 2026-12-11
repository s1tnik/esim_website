import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calendarDeadline, configuredShopTimeZone } from '../src/lib/refund-claims/time';
test('refund deadlines use shop calendar days, including local purchase date and exclusive midnight', () => {
  assert.equal(calendarDeadline(new Date('2026-12-01T22:30:00Z'), 14, 'Europe/Moscow').toISOString(), '2026-12-16T21:00:00.000Z');
  assert.equal(calendarDeadline(new Date('2028-02-20T12:00:00Z'), 14, 'UTC').toISOString(), '2028-03-06T00:00:00.000Z');
  assert.equal(calendarDeadline(new Date('2026-12-01T12:00:00Z'), 10, 'UTC').toISOString(), '2026-12-12T00:00:00.000Z');
});
test('calendar refund deadlines respect daylight-saving shifts without fixed 24-hour arithmetic', () => {
  assert.equal(calendarDeadline(new Date('2026-03-01T17:00:00Z'), 14, 'America/New_York').toISOString(), '2026-03-16T04:00:00.000Z');
  assert.equal(calendarDeadline(new Date('2026-10-25T16:00:00Z'), 14, 'America/New_York').toISOString(), '2026-11-09T05:00:00.000Z');
});
test('shop timezone requires an explicit valid named zone', () => {
  for (const zone of [undefined, '', '+03:00', 'Mars/Shop']) assert.equal(configuredShopTimeZone({ SHOP_TIME_ZONE: zone }), null);
  assert.equal(configuredShopTimeZone({ SHOP_TIME_ZONE: 'Europe/Moscow' }), 'Europe/Moscow');
});
