import test from 'node:test';
import assert from 'node:assert/strict';
import { feeSchedulePreviewToken, feeScheduleStudents, feeScheduleTotal } from '../src/utils/feeSchedules.js';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));

test('fee schedules target active students in the requested class and include legacy blank statuses', () => {
  const roster = [
    { id: 'a', data: { 'Admission number': 'A-1', Class: 'Grade 1', Status: 'ACTIVE' } },
    { id: 'b', data: { 'Admission number': 'B-1', Class: 'GRADE 1', Status: '' } },
    { id: 'c', data: { 'Admission number': 'C-1', Class: 'Grade 2', Status: 'ACTIVE' } },
    { id: 'd', data: { 'Admission number': 'D-1', Class: 'Grade 1', Status: 'TRANSFERRED OUT' } },
    { id: 'e', data: { 'Admission number': '', Class: 'Grade 1', Status: 'ACTIVE' } },
  ];
  assert.deepEqual(feeScheduleStudents(roster, ' grade 1 ').map(row => row.id), ['a', 'b']);
  assert.deepEqual(feeScheduleStudents(roster, '*').map(row => row.id), ['a', 'b', 'c']);
});

test('fee schedule preview token changes when amount, scope, or active roster changes', () => {
  const schedule = { id: 's1', className: 'GRADE 1', feeType: 'TUITION', term: 'TERM 1', academicYear: 2027, amount: '500.00', dueAt: null };
  const roster = [{ id: 'student-1', data: { 'Admission number': 'A1', Class: 'GRADE 1', Status: 'ACTIVE' } }];
  const token = feeSchedulePreviewToken(schedule, roster);
  assert.equal(feeSchedulePreviewToken(schedule, roster), token);
  assert.notEqual(feeSchedulePreviewToken({ ...schedule, amount: '600.00' }, roster), token);
  assert.notEqual(feeSchedulePreviewToken(schedule, [...roster, { id: 'student-2', data: { 'Admission number': 'A2', Class: 'GRADE 1' } }]), token);
});

test('fee schedule totals round to cents', () => {
  assert.equal(feeScheduleTotal('10.10', 3), 30.3);
});

test('fee schedule charge API is school-scoped, transactional, idempotent, and posts into existing fee ledgers', async () => {
  const route = await readFile(path.resolve(here, '..', 'src', 'routes', 'feeSchedules.js'), 'utf8');
  const schema = await readFile(path.resolve(here, '..', 'prisma', 'schema.prisma'), 'utf8');
  const migration = await readFile(path.resolve(here, '..', 'prisma', 'migrations', '20261206230000_fee_schedules', 'migration.sql'), 'utf8');
  assert.match(route, /resolveRequestSchool\(req\)/);
  assert.match(route, /schoolId: school\.id, module: 'students', deletedAt: null/);
  assert.match(route, /FOR UPDATE/);
  assert.match(route, /Serializable/);
  assert.match(route, /feeScheduleCharge\.create/);
  assert.match(route, /sourceType: 'LEGACY_FEES'/);
  assert.match(route, /feeSchedulePreviewToken\(schedule, students\) !== requestBody\.data\.previewToken/);
  assert.match(route, /'Fee schedule ID': schedule\.id/);
  assert.match(schema, /model FeeScheduleCharge/);
  assert.match(schema, /@@unique\(\[feeScheduleId, studentRecordId\]\)/);
  assert.match(migration, /FeeScheduleCharge_schoolId_studentRecordId_fkey/);
  assert.match(migration, /FeeScheduleCharge_feeScheduleId_studentRecordId_key/);
});
