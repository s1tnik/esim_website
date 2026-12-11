import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { CredentialVault, credentialContext, type Credentials } from '../src/lib/fulfillment/credentials';
test('activation data is authenticated, bound to its order item and supports key rotation', () => {
  const key = randomBytes(32), context = credentialContext('item-1', 'mock', 'account');
  const value: Credentials = { lpa: 'LPA:1$mock.invalid$test-secret', iosInstallUrl: null, androidInstallUrl: null, mode: 'mock' };
  const first = new CredentialVault({ v1: key }, 'v1');
  const encrypted = first.encrypt(value, context);
  assert.equal(encrypted.bytes.includes(Buffer.from(value.lpa)), false);
  assert.deepEqual(first.decrypt(encrypted.bytes, 'v1', context), value);
  assert.throws(() => first.decrypt(encrypted.bytes, 'v1', credentialContext('item-2', 'mock', 'account')));
  const tampered = Buffer.from(encrypted.bytes); tampered[tampered.length - 1] ^= 1;
  assert.throws(() => first.decrypt(tampered, 'v1', context));
  const rotated = new CredentialVault({ v1: key, v2: randomBytes(32) }, 'v2');
  assert.deepEqual(rotated.decrypt(encrypted.bytes, 'v1', context), value);
  assert.equal(rotated.encrypt(value, context).version, 'v2');
});

test('unknown usage remains unknown; remaining traffic follows the purchased package and excludes daily and unlimited plans', async () => {
  const { trafficSummary } = await import('../src/lib/fulfillment/traffic');
  const input = { allowanceMb: '1024', usageMb: null, daily: false, unlimited: false };
  assert.equal(trafficSummary(input).remainingMb, null);
  assert.equal(trafficSummary({ ...input, usageMb: '0' }).remainingMb, '1024');
  assert.equal(trafficSummary({ ...input, usageMb: '125.25' }).remainingMb, '898.75');
  assert.equal(trafficSummary({ ...input, usageMb: '2000' }).remainingMb, '0');
  assert.equal(trafficSummary({ ...input, usageMb: '0', daily: true }).remainingMb, null);
  assert.equal(trafficSummary({ ...input, usageMb: '0', unlimited: true }).remainingMb, null);
  assert.equal(trafficSummary({ ...input, usageMb: 'NaN' }).remainingMb, null);
});
