import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { applyPaymentToCharges } from '../src/utils/paymentApplications.js';

const here = path.dirname(fileURLToPath(import.meta.url));

test('verified payment splits oldest-first across matching fee records after prior payments', () => {
  const charges = [
    { id: 'old', module: 'fees', createdAt: new Date('2026-01-01'), data: { 'Fee type': 'TUITION', Amount: 500 } },
    { id: 'new', module: 'fees', createdAt: new Date('2026-02-01'), data: { 'Fee type': 'TUITION', Amount: 400 } },
    { id: 'transport', module: 'fees', createdAt: new Date('2026-01-01'), data: { 'Fee type': 'TRANSPORT', Amount: 900 } },
    { id: 'cancelled', module: 'fees', createdAt: new Date('2025-01-01'), data: { 'Fee type': 'TUITION', Amount: 900, Status: 'CANCELLED' } },
  ];
  const priorPayments = [{ module: 'payments', data: { 'Fee type': 'TUITION', Amount: 300, Status: 'PAID', 'Verification status': 'VERIFIED_BALANCED' } }];
  assert.deepEqual(applyPaymentToCharges({ charges, priorPayments, paymentAmount: 700, allocation: 'TUITION' }), {
    applications: [{ feeRecordId: 'old', amount: 200 }, { feeRecordId: 'new', amount: 400 }],
    unappliedAmount: 100,
  });
});

test('in-kind, pending, reversed, and other-allocation payments do not consume fee charges', () => {
  const charges = [{ id: 'fee', module: 'fees', data: { 'Fee type': 'TRANSPORT', Amount: 200 } }];
  const priorPayments = [
    { module: 'payments', data: { 'Fee type': 'TRANSPORT', Amount: 100, Status: 'PAID', 'Verification status': 'PENDING_VERIFICATION' } },
    { module: 'payments', data: { 'Fee type': 'TRANSPORT', Amount: 100, Status: 'REVERSED' } },
    { module: 'payments', data: { 'Fee type': 'TRANSPORT', Amount: 100, Method: 'IN-KIND', 'In-kind item': 'MAIZE' } },
    { module: 'payments', data: { 'Fee type': 'TUITION', Amount: 100, Status: 'PAID' } },
  ];
  assert.deepEqual(applyPaymentToCharges({ charges, priorPayments, paymentAmount: 75, allocation: 'TRANSPORT' }), {
    applications: [{ feeRecordId: 'fee', amount: 75 }],
    unappliedAmount: 0,
  });
});

test('payment verification persists same-school invoice applications in the same transaction', async () => {
  const route = await readFile(path.resolve(here, '..', 'src', 'routes', 'payments.js'), 'utf8');
  const schema = await readFile(path.resolve(here, '..', 'prisma', 'schema.prisma'), 'utf8');
  const migration = await readFile(path.resolve(here, '..', 'prisma', 'migrations', '20261206235900_payment_applications', 'migration.sql'), 'utf8');
  assert.match(route, /pg_advisory_xact_lock\(hashtext\(\$\{school\.id\}\), hashtext\(\$\{`fee-application:/);
  assert.match(route, /applyPaymentToCharges/);
  assert.match(route, /paymentApplication\.createMany/);
  assert.match(schema, /model PaymentApplication/);
  assert.match(migration, /PaymentApplication_append_only/);
  assert.match(migration, /PaymentApplication_schoolId_feeRecordId_fkey/);
});
