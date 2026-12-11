import { test } from 'node:test';
import assert from 'node:assert/strict';
import { contentPayload } from '../src/lib/content/schema';
import { defaultDevices } from '../src/lib/devices/defaults';
import { deviceVerdict, normalizeModel, searchDevices } from '../src/lib/devices/schema';
const group = (id: string) => defaultDevices.groups.find(group => group.id === id)!;
test('reviewed device catalogue validates sources and rejects duplicate model aliases, unsafe URLs and invalid dates', () => {
  assert.ok(contentPayload.safeParse(defaultDevices).success);
  const bad = structuredClone(defaultDevices); bad.groups.push({ ...bad.groups[0], id: 'duplicate-models' });
  assert.equal(contentPayload.safeParse(bad).success, false);
  for (const url of ['http://support.apple.com/a', 'https://support.apple.com.evil.test/a', 'https://user:pass@support.apple.com/a', 'javascript:alert(1)']) {
    const data = structuredClone(defaultDevices); data.groups[0].sources[0].url = url; assert.equal(contentPayload.safeParse(data).success, false);
  }
  const dates = structuredClone(defaultDevices); dates.groups[0].sources[0].checkedOn = '2026-02-31'; assert.equal(contentPayload.safeParse(dates).success, false);
});
test('phone search normalizes Russian names and plus variants without confusing FE or making absent models unsupported', () => {
  assert.equal(normalizeModel('Самсунг Galaxy S23+'), normalizeModel('Samsung Galaxy S23 Plus'));
  assert.ok(searchDevices(defaultDevices.groups, 'айфон 13').some(row => row.model === 'iPhone 13'));
  assert.equal(searchDevices(defaultDevices.groups, 'Galaxy S21 FE').length, 0);
  assert.equal(searchDevices(defaultDevices.groups, 'unknown-phone-999').length, 0);
  assert.ok(searchDevices(defaultDevices.groups, 'S23', 'Samsung').every(row => row.group.brand === 'Samsung'));
});
test('regional and carrier exceptions override a listed model; unknown conditions never confirm compatibility', () => {
  assert.equal(deviceVerdict(group('iphone-regional'), 'china', 'unlocked').status, 'UNSUPPORTED');
  assert.equal(deviceVerdict(group('iphone-regional'), 'hkmo', 'unlocked').status, 'CHECK');
  assert.equal(deviceVerdict(group('iphone-hk-exceptions'), 'hkmo', 'unlocked').status, 'LISTED');
  assert.equal(deviceVerdict(group('pixel-3a'), 'japan', 'unlocked').status, 'UNSUPPORTED');
  assert.equal(deviceVerdict(group('pixel-3a'), 'other', 'unlocked').status, 'CHECK');
  assert.equal(deviceVerdict(group('pixel-modern'), 'unknown', 'unlocked').status, 'CHECK');
  assert.equal(deviceVerdict(group('pixel-modern'), 'other', 'locked').status, 'CHECK');
  assert.equal(deviceVerdict(group('pixel-modern'), 'other', 'unknown').status, 'CHECK');
  assert.equal(deviceVerdict(group('pixel-modern'), 'other', 'unlocked').status, 'LISTED');
});
