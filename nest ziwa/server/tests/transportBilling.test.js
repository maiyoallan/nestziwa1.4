import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { duplicateTransportBillingStudents, transportBillingCandidates, transportBillingPreviewToken, transportBillingTotal, validateTransportPeriod } from '../src/utils/transportBilling.js';

const here = path.dirname(fileURLToPath(import.meta.url));

test('transport billing includes only students assigned for the full cycle and not already billed', () => {
  const start = new Date('2027-01-01T00:00:00.000Z'), end = new Date('2027-01-31T23:59:59.000Z');
  const row = (id, changes = {}) => ({ id, studentRecordId: `student-${id}`, feeAmount: '1250.50', billingCycle: 'MONTH', status: 'ACTIVE', assignedAt: new Date('2026-12-20T00:00:00.000Z'), endedAt: null, studentRecord: { data: { Status: 'ACTIVE' } }, ...changes });
  const eligible = transportBillingCandidates([
    row('valid'), row('late', { assignedAt: new Date('2027-01-10T00:00:00.000Z') }),
    row('ended-mid', { status: 'ENDED', endedAt: new Date('2027-01-15T00:00:00.000Z') }),
    row('ended-after', { status: 'ENDED', endedAt: new Date('2027-02-02T00:00:00.000Z') }),
    row('inactive-student', { studentRecord: { data: { Status: 'TRANSFERRED OUT' } } }),
    row('wrong-cycle', { billingCycle: 'TERM' }), row('zero', { feeAmount: '0' }),
  ], 'MONTH', start, end, new Set(['ended-after']));
  assert.deepEqual(eligible.map(item => item.id), ['valid']);
});

test('transport billing detects duplicate full-period assignments for one student', () => {
  assert.deepEqual(duplicateTransportBillingStudents([{ studentRecordId: 's1' }, { studentRecordId: 's2' }, { studentRecordId: 's1' }]), ['s1']);
});

test('transport billing period keys match calendar lengths and totals round per assignment to cents', () => {
  assert.equal(validateTransportPeriod({ billingCycle: 'MONTH', periodKey: '2027-02', periodStart: '2027-02-01T00:00:00.000Z', periodEnd: '2027-02-28T23:59:59.000Z' }), null);
  assert.notEqual(validateTransportPeriod({ billingCycle: 'MONTH', periodKey: '2027-03', periodStart: '2027-02-01T00:00:00.000Z', periodEnd: '2027-02-28T23:59:59.000Z' }), null);
  assert.equal(transportBillingTotal([{ feeAmount: '10.10' }, { feeAmount: '12.34' }]), 22.44);
  assert.equal(validateTransportPeriod({ billingCycle: 'YEAR', periodKey: '2028', periodStart: '2028-01-01T00:00:00.000Z', periodEnd: '2028-12-31T23:59:59.000Z' }), null);
  assert.notEqual(validateTransportPeriod({ billingCycle: 'YEAR', periodKey: '2027', periodStart: '2027-01-01T00:00:00.000Z', periodEnd: '2027-12-30T23:59:59.000Z' }), null);
});

test('transport billing preview token binds period, school, fare and assignments', () => {
  const context = { schoolId: 'school-a', billingCycle: 'TERM', periodKey: 'TERM 1 2027', periodStart: '2027-01-01T00:00:00.000Z', periodEnd: '2027-04-01T23:59:59.000Z' };
  const candidate = [{ id: 'assignment-a', studentRecordId: 'student-a', feeAmount: '9000.00', billingCycle: 'TERM', status: 'ACTIVE', assignedAt: '2026-12-01T00:00:00.000Z', endedAt: null }];
  const token = transportBillingPreviewToken(context, candidate);
  assert.equal(transportBillingPreviewToken(context, candidate), token);
  assert.notEqual(transportBillingPreviewToken({ ...context, schoolId: 'school-b' }, candidate), token);
  assert.notEqual(transportBillingPreviewToken(context, [{ ...candidate[0], feeAmount: '9500.00' }]), token);
});

test('transport billing creates school-scoped fee records and journals atomically with duplicate protection', async () => {
  const route = await readFile(path.resolve(here, '..', 'src', 'routes', 'transport.js'), 'utf8');
  const schema = await readFile(path.resolve(here, '..', 'prisma', 'schema.prisma'), 'utf8');
  const migration = await readFile(path.resolve(here, '..', 'prisma', 'migrations', '20261206235000_transport_billing', 'migration.sql'), 'utf8');
  const client = await readFile(path.resolve(here, '..', '..', 'client', 'src', 'TransportBillingWorkbench.jsx'), 'utf8');
  assert.match(route, /router\.post\('\/billing\/preview'/);
  assert.match(route, /router\.post\('\/billing\/apply'/);
  assert.match(route, /'Fee type': 'TRANSPORT'/);
  assert.match(route, /postBalancedEntry\(tx/);
  assert.match(route, /transportBilling\.create/);
  assert.match(route, /pg_advisory_xact_lock/);
  assert.match(schema, /@@unique\(\[schoolId, assignmentId, periodKey\]\)/);
  assert.match(migration, /TransportBilling_append_only/);
  assert.match(migration, /TransportBilling_schoolId_assignmentId_fkey/);
  assert.match(client, /Review a fresh transport billing preview|Preview assignments/);
  assert.match(client, /No partial-period proration is applied/);
});

test('Director transport UI scopes reads and writes to a linked school selection', async () => {
  const client = await readFile(path.resolve(here, '..', '..', 'client', 'src', 'TransportWorkbench.jsx'), 'utf8');
  assert.match(client, /request\('\/accounting\/schools'\)/);
  assert.match(client, /params\.set\('schoolId',schoolId\)/);
  assert.match(client, /JSON\.stringify\(\{\.\.\.body,schoolId\}\)/);
});
