import { test } from 'node:test';
import assert from 'node:assert/strict';
import { signTsim, tsimHeaders } from '../src/lib/supplier/signature';

test('TSim signature matches the published PHP test vector', () => {
  assert.equal(signTsim('demo-account', 'dummy-secret', 'Abc123', '1775008029'), '0a8da90199e02c820b2f13e762a1e49ed2116bac24f50014575fc9a56b3e63ee');
});
test('headers contain a unique nonce and matching hex signature', () => {
  const a = tsimHeaders('account', 'secret');
  const b = tsimHeaders('account', 'secret');
  assert.notEqual(a['TSIM-NONCE'], b['TSIM-NONCE']);
  assert.match(a['TSIM-NONCE'], /^[a-f0-9]{32}$/);
  assert.match(a['TSIM-TIMESTAMP'], /^\d{10}$/);
  assert.equal(a['TSIM-SIGN'], signTsim('account', 'secret', a['TSIM-NONCE'], a['TSIM-TIMESTAMP']));
});
