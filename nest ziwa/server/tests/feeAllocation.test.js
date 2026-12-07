import test from 'node:test';
import assert from 'node:assert/strict';
import { addFeeLedgerRow, emptyFeeBuckets, feeAllocationBalance, feeAllocationForRecord, normalizeFeeAllocation } from '../src/utils/feeAllocation.js';

test('normalizes supported allocation values and classifies legacy rows', () => {
  assert.equal(normalizeFeeAllocation('other fees'), 'OTHER_FEES');
  assert.equal(normalizeFeeAllocation('transport'), 'TRANSPORT');
  assert.equal(feeAllocationForRecord({ data: { 'Fee type': 'OTHER_FEES' } }), 'OTHER_FEES');
  assert.equal(feeAllocationForRecord({ title: 'TRANSPORT CHARGES', data: {} }), 'TRANSPORT');
  assert.equal(feeAllocationForRecord({ title: 'Term 1 fees', data: {} }), 'TUITION');
});

test('keeps fee charges and verified payments in matching allocation buckets', () => {
  const buckets = emptyFeeBuckets();
  addFeeLedgerRow(buckets, { module: 'fees', data: { 'Fee type': 'OTHER_FEES', Amount: 2400 } });
  addFeeLedgerRow(buckets, { module: 'payments', data: { 'Fee type': 'OTHER_FEES', Amount: 500, 'Verification status': 'VERIFIED_BALANCED' } });
  addFeeLedgerRow(buckets, { module: 'payments', data: { 'Fee type': 'OTHER_FEES', Amount: 100, 'Verification status': 'PENDING' } });
  addFeeLedgerRow(buckets, { module: 'fees', title: 'Tuition', data: { Amount: 10000 } });
  assert.equal(feeAllocationBalance(buckets, 'OTHER_FEES'), 1900);
  assert.equal(feeAllocationBalance(buckets, 'TUITION'), 10000);
});

test('excludes cancelled charges and void payments and clamps overpaid allocation to zero', () => {
  const buckets = emptyFeeBuckets();
  addFeeLedgerRow(buckets, { module: 'fees', data: { 'Fee type': 'TRANSPORT', Amount: 50, Status: 'CANCELLED' } });
  addFeeLedgerRow(buckets, { module: 'payments', data: { 'Fee type': 'TRANSPORT', Amount: 300, Status: 'VOID' } });
  addFeeLedgerRow(buckets, { module: 'fees', data: { 'Fee type': 'TRANSPORT', Amount: 200 } });
  addFeeLedgerRow(buckets, { module: 'payments', data: { 'Fee type': 'TRANSPORT', Amount: 250 } });
  assert.equal(feeAllocationBalance(buckets, 'TRANSPORT'), 0);
  assert.equal(buckets.TRANSPORT.paid, 250);
});

test('verified in-kind contribution value never reduces a monetary fee allocation', () => {
  const buckets = emptyFeeBuckets();
  addFeeLedgerRow(buckets, { module: 'fees', data: { 'Fee type': 'OTHER_FEES', Amount: 1000 } });
  addFeeLedgerRow(buckets, { module: 'payments', data: { 'Fee type': 'OTHER_FEES', Amount: 500, Method: 'IN-KIND', 'In-kind item': 'MAIZE', 'Verification status': 'VERIFIED_BALANCED' } });
  assert.equal(feeAllocationBalance(buckets, 'OTHER_FEES'), 1000);
  assert.equal(buckets.OTHER_FEES.paid, 0);
});
