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
