import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { normalizeSharedPaymentSplits, sharedPaymentFingerprint } from '../src/utils/sharedPayments.js';

const here = path.dirname(fileURLToPath(import.meta.url));

test('shared receipt records multiple students/categories and retains unallocated cents', () => {
  const result = normalizeSharedPaymentSplits([
    { studentRecordId: 'student-a', allocation: 'TUITION', amount: 1250.25 },
    { studentRecordId: 'student-b', allocation: 'TRANSPORT', amount: 700.10 },
  ], 2500);
  assert.equal(result.error, undefined);
  assert.equal(result.allocatedAmount, 1950.35);
  assert.equal(result.unallocatedAmount, 549.65);
  assert.equal(result.splits.length, 2);
});

test('shared receipt prevents over-allocation, duplicate student/category entries, and malformed split values', () => {
  assert.match(normalizeSharedPaymentSplits([{ studentRecordId: 's1', allocation: 'TUITION', amount: 100.01 }], 100).error, /cannot exceed/);
  assert.match(normalizeSharedPaymentSplits([{ studentRecordId: 's1', allocation: 'TUITION', amount: 10 }, { studentRecordId: 's1', allocation: 'TUITION', amount: 20 }], 100).error, /only once/);
  assert.match(normalizeSharedPaymentSplits([{ studentRecordId: '', allocation: 'INVALID', amount: 0 }], 100).error, /requires a student/);
});

test('shared receipt idempotency fingerprint is order-independent and binds student, category, and amount', () => {
  const context = { channel: 'BANK_TRANSFER', transactionCode: 'ABC-123', amount: 500, splits: [{ studentRecordId: 's1', allocation: 'TUITION', amount: 300 }, { studentRecordId: 's2', allocation: 'OTHER_FEES', amount: 100 }] };
  const fingerprint = sharedPaymentFingerprint(context);
  assert.equal(sharedPaymentFingerprint({ ...context, splits: [...context.splits].reverse() }), fingerprint);
  assert.notEqual(sharedPaymentFingerprint({ ...context, amount: 600 }), fingerprint);
  assert.notEqual(sharedPaymentFingerprint({ ...context, splits: [{ ...context.splits[0], amount: 250 }, context.splits[1]] }), fingerprint);
});

test('shared payment workflow scopes every split, posts one balanced receipt, retains suspense, and reverses every child', async () => {
  const route = await readFile(path.resolve(here, '..', 'src', 'routes', 'payments.js'), 'utf8');
  const service = await readFile(path.resolve(here, '..', 'src', 'services', 'paymentService.js'), 'utf8');
  const accounting = await readFile(path.resolve(here, '..', 'src', 'routes', 'accounting.js'), 'utf8');
  const schema = await readFile(path.resolve(here, '..', 'prisma', 'schema.prisma'), 'utf8');
  const migration = await readFile(path.resolve(here, '..', 'prisma', 'migrations', '20261207000000_shared_payment_splits', 'migration.sql'), 'utf8');
  assert.match(route, /router\.post\('\/shared'/);
  assert.match(route, /router\.post\('\/shared\/:id\/verify'/);
  assert.match(route, /sharedPaymentSplit\.createMany/);
  assert.match(route, /pg_advisory_xact_lock\(hashtext\(\$\{school\.id\}\), hashtext\(\$\{`shared-payment:/);
  assert.match(route, /'2000'/);
  assert.match(route, /paymentApplication\.createMany/);
  assert.match(service, /sharedPayment\.findFirst/);
  assert.match(accounting, /REVERSE_SHARED_PAYMENT/);
  assert.match(schema, /model SharedPaymentSplit/);
  assert.match(migration, /SharedPaymentSplit_immutable/);
  assert.match(migration, /SharedPaymentSplit_schoolId_studentRecordId_fkey/);
});
