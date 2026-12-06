import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { financeRoutePermission, roleCan } from '../src/config/permissions.js';

const here = path.dirname(fileURLToPath(import.meta.url));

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

test('accounting routes require view for reads, edit for mutations and school management for linking', () => {
  assert.equal(financeRoutePermission('GET', '/journals'), 'finance:view');
  assert.equal(financeRoutePermission('POST', '/journals'), 'finance:edit');
  assert.equal(financeRoutePermission('PATCH', '/periods/123/lock'), 'finance:edit');
  assert.equal(financeRoutePermission('POST', '/schools/link'), 'schools:manage');
  assert.equal(roleCan('DIRECTOR', financeRoutePermission('GET', '/journals')), true);
  assert.equal(roleCan('DIRECTOR', financeRoutePermission('POST', '/journals')), true);
  assert.equal(roleCan('DIRECTOR', financeRoutePermission('POST', '/schools/link')), true);
  assert.equal(roleCan('BURSAR', financeRoutePermission('POST', '/journals')), true);
});

test('central permissions preserve staff, notification, communications, and document role boundaries', () => {
  assert.equal(roleCan('SYSTEM_ADMIN', 'users:manage'), true);
  assert.equal(roleCan('HEADTEACHER', 'users:manage'), false);
  assert.equal(roleCan('HEADTEACHER', 'users:teacher-list'), true);
  assert.equal(roleCan('TEACHER', 'users:manage'), false);
  assert.equal(roleCan('TEACHER', 'communications:send'), true);
  assert.equal(roleCan('EXAM_OFFICER', 'report-cards:send'), true);
  assert.equal(roleCan('BURSAR', 'notifications:create'), true);
  assert.equal(roleCan('PARENT', 'notifications:view'), false);
  assert.equal(roleCan('DEPUTY_HEADTEACHER', 'notifications:view'), false);
  assert.equal(roleCan('ADMISSIONS', 'documents:upload'), true);
  assert.equal(roleCan('ADMISSIONS', 'documents:review'), false);
  assert.equal(roleCan('PARENT', 'documents:portal'), true);
  assert.equal(roleCan('PARENT', 'documents:review'), false);
  assert.equal(roleCan('SYSTEM_ADMIN', 'records:transport:edit'), true);
  assert.equal(roleCan('HEADTEACHER', 'records:transport:edit'), true);
  assert.equal(roleCan('TRANSPORT_MANAGER', 'records:transport:edit'), true);
  assert.equal(roleCan('BURSAR', 'records:transport:view'), true);
  assert.equal(roleCan('DRIVER', 'records:transport:view'), true);
  assert.equal(roleCan('DIRECTOR', 'records:transport:view'), true);
  assert.equal(roleCan('BURSAR', 'records:transport:edit'), false);
  assert.equal(roleCan('DIRECTOR', 'records:transport:edit'), false);
  assert.equal(roleCan('DIRECTOR', 'payroll:disburse'), true);
  assert.equal(roleCan('SYSTEM_ADMIN', 'payroll:disburse'), false);
});

test('legacy route families consult the central permission map for access decisions', async () => {
  const read = name => readFile(path.resolve(here, '..', 'src', 'routes', name), 'utf8');
  const [users, notifications, newsletters, reportCards, documents, transport, salaryRuns] = await Promise.all([
    read('users.js'), read('notifications.js'), read('newsletters.js'), read('reportCards.js'), read('documents.js'), read('transport.js'), read('salaryRuns.js'),
  ]);
  assert.match(users, /roleCan\(req\.user\.role, 'users:manage'\)/);
  assert.match(users, /roleCan\(req\.user\.role, 'users:teacher-list'\)/);
  assert.match(notifications, /notifications:view/);
  assert.match(newsletters, /communications:send/);
  assert.match(reportCards, /report-cards:edit/);
  assert.match(documents, /documents:review/);
  assert.match(transport, /roleCan\(req\.user\.role, permission\)/);
  assert.match(salaryRuns, /payroll:disburse/);
  assert.doesNotMatch(notifications, /const roles = \[/);
  assert.doesNotMatch(reportCards, /const roles = \[/);
});
