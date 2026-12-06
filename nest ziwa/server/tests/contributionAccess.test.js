import test from 'node:test';
import assert from 'node:assert/strict';
import { canAccessPaymentRoute } from '../src/utils/contributionAccess.js';

test('storekeepers can read the scoped contribution roster and balance report', () => {
  assert.equal(canAccessPaymentRoute({ role: 'STOREKEEPER', method: 'GET', path: '/in-kind/roster' }), true);
  assert.equal(canAccessPaymentRoute({ role: 'STOREKEEPER', method: 'GET', path: '/in-kind/balances' }), true);
});

test('storekeepers can stage only in-kind receipts, never financial payments or verification', () => {
  assert.equal(canAccessPaymentRoute({ role: 'STOREKEEPER', method: 'POST', path: '/', channel: 'IN_KIND' }), true);
  assert.equal(canAccessPaymentRoute({ role: 'STOREKEEPER', method: 'POST', path: '/', channel: 'CASH' }), false);
  assert.equal(canAccessPaymentRoute({ role: 'STOREKEEPER', method: 'POST', path: '/pay_123/verify' }), false);
  assert.equal(canAccessPaymentRoute({ role: 'TEACHER', method: 'POST', path: '/', channel: 'IN_KIND' }), false);
});

test('finance roles retain the existing payment-route access', () => {
  for (const role of ['SYSTEM_ADMIN', 'HEADTEACHER', 'BURSAR', 'DIRECTOR']) {
    assert.equal(canAccessPaymentRoute({ role, method: 'POST', path: '/', channel: 'CASH' }), true);
  }
});
