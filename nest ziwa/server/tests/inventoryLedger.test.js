import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateProcurementReceipt, calculateStockCount, inKindStockItemCode, isValidStockQuantity, nextStockBalance, stockMovementError } from '../src/utils/inventoryLedger.js';

test('stock quantities accept non-negative values up to three decimal places', () => {
  assert.equal(isValidStockQuantity(0, { allowZero: true }), true);
  assert.equal(isValidStockQuantity(12.125), true);
  assert.equal(isValidStockQuantity(12.1234), false);
  assert.equal(isValidStockQuantity(-1, { allowZero: true }), false);
});

test('receipts and issues follow their correct balance direction', () => {
  assert.equal(nextStockBalance(4.25, 1.125, 'IN'), 5.375);
  assert.equal(nextStockBalance(4.25, 1.125, 'OUT'), 3.125);
  assert.equal(stockMovementError('RECEIPT', 'OUT'), 'Receipts increase stock.');
  assert.equal(stockMovementError('ISSUE', 'IN'), 'Issues decrease stock.');
  assert.equal(stockMovementError('ADJUSTMENT', 'OUT'), '');
});

test('stock issues cannot produce a negative balance', () => {
  assert.throws(() => nextStockBalance(1, 1.001, 'OUT'), { status: 409 });
});

test('procurement receipts support partial delivery and stop at the ordered quantity', () => {
  assert.deepEqual(calculateProcurementReceipt(10, 0, 4), { received: 4, remaining: 6, complete: false });
  assert.deepEqual(calculateProcurementReceipt(10, 4, 6), { received: 10, remaining: 0, complete: true });
  assert.throws(() => calculateProcurementReceipt(10, 9, 1.001), { status: 409 });
});

test('in-kind stock item codes are stable, normalized and include the unit', () => {
  assert.equal(inKindStockItemCode('REAM_PAPER', 'ream'), 'INKIND-REAM-PAPER-REAM');
  assert.notEqual(inKindStockItemCode('MAIZE', 'BAG'), inKindStockItemCode('MAIZE', 'KG'));
});

test('physical counts calculate exact millesimal variances and direction', () => {
  assert.deepEqual(calculateStockCount(10.125, 8.5), { expected: 10.125, counted: 8.5, variance: -1.625, direction: 'OUT', quantity: 1.625 });
  assert.deepEqual(calculateStockCount(0, 0), { expected: 0, counted: 0, variance: 0, direction: null, quantity: 0 });
  assert.deepEqual(calculateStockCount(2, 2.001), { expected: 2, counted: 2.001, variance: 0.001, direction: 'IN', quantity: 0.001 });
  assert.throws(() => calculateStockCount(1, 0.0001));
});
