import test from 'node:test';
import assert from 'node:assert/strict';
import { canAccessPaymentRoute } from '../src/utils/contributionAccess.js';
import { roleCan } from '../src/config/permissions.js';

test('storekeepers can read the scoped contribution roster and balance report', () => {
  assert.equal(canAccessPaymentRoute({ role: 'STOREKEEPER', method: 'GET', path: '/in-kind/roster' }), true);
  assert.equal(canAccessPaymentRoute({ role: 'STOREKEEPER', method: 'GET', path: '/in-kind/balances' }), true);
  assert.equal(canAccessPaymentRoute({ role: 'STOREKEEPER', method: 'GET', path: '/in-kind/requirements' }), true);
});

test('storekeepers can stage only in-kind receipts, never financial payments or verification', () => {
  assert.equal(canAccessPaymentRoute({ role: 'STOREKEEPER', method: 'POST', path: '/', channel: 'IN_KIND' }), true);
  assert.equal(canAccessPaymentRoute({ role: 'STOREKEEPER', method: 'POST', path: '/in-kind/requirements', channel: undefined }), false);
  assert.equal(canAccessPaymentRoute({ role: 'STOREKEEPER', method: 'POST', path: '/', channel: 'CASH' }), false);
  assert.equal(canAccessPaymentRoute({ role: 'STOREKEEPER', method: 'POST', path: '/pay_123/verify' }), false);
  assert.equal(canAccessPaymentRoute({ role: 'TEACHER', method: 'POST', path: '/', channel: 'IN_KIND' }), false);
});

test('finance roles retain the existing payment-route access', () => {
  for (const role of ['SYSTEM_ADMIN', 'HEADTEACHER', 'BURSAR', 'DIRECTOR']) {
    assert.equal(canAccessPaymentRoute({ role, method: 'POST', path: '/', channel: 'CASH' }), true);
  }
});

test('storekeeper contribution access is granted by the central permission map', () => {
  assert.equal(roleCan('STOREKEEPER', 'contributions:receive'), true);
  assert.equal(roleCan('STOREKEEPER', 'contributions:view'), true);
  assert.equal(roleCan('TEACHER', 'contributions:receive'), false);
  assert.equal(roleCan('TEACHER', 'contributions:view'), false);
  assert.equal(roleCan('BURSAR', 'contributions:configure'), true);
  assert.equal(roleCan('HEADTEACHER', 'contributions:configure'), true);
  assert.equal(roleCan('STOREKEEPER', 'contributions:configure'), false);
  assert.equal(roleCan('TEACHER', 'contributions:configure'), false);
  assert.equal(canAccessPaymentRoute({ role: 'SYSTEM_OWNER', method: 'POST', path: '/in-kind/requirements' }), true);
  assert.equal(canAccessPaymentRoute({ role: 'STOREKEEPER', method: 'POST', path: '/in-kind/requirements' }), false);
});
