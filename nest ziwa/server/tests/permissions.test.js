import test from 'node:test';
import assert from 'node:assert/strict';
import { roleCan } from '../src/config/permissions.js';

test('system owner has all permissions', () => {
  assert.equal(roleCan('SYSTEM_OWNER', 'payroll:approve'), true);
});

test('bursar has finance and import permissions', () => {
  assert.equal(roleCan('BURSAR', 'finance:approve'), true);
  assert.equal(roleCan('BURSAR', 'imports:edit'), true);
});

test('teacher cannot access unrestricted finance permissions', () => {
  assert.equal(roleCan('TEACHER', 'finance:approve'), false);
});

test('student cannot view another student record or finance data', () => {
  assert.equal(roleCan('STUDENT', 'student-portal:own'), true);
  assert.equal(roleCan('STUDENT', 'finance:view'), false);
});

test('inventory permissions preserve storekeeper work while separating approval and finance access', () => {
  assert.equal(roleCan('STOREKEEPER', 'inventory:view'), true);
  assert.equal(roleCan('STOREKEEPER', 'inventory:edit'), true);
  assert.equal(roleCan('STOREKEEPER', 'inventory-count:approve'), false);
  assert.equal(roleCan('BURSAR', 'inventory:view'), true);
  assert.equal(roleCan('BURSAR', 'inventory:edit'), false);
  assert.equal(roleCan('DIRECTOR', 'inventory:edit'), false);
  assert.equal(roleCan('SYSTEM_ADMIN', 'inventory-count:approve'), true);
});
