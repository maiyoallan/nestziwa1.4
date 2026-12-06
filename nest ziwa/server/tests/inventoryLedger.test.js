import test from 'node:test';
import assert from 'node:assert/strict';
import { isValidStockQuantity, nextStockBalance, stockMovementError } from '../src/utils/inventoryLedger.js';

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
