import test from 'node:test';
import assert from 'node:assert/strict';
import { nextStaffNumber, normalizeStaffNumber } from '../src/utils/staffNumbers.js';

test('staff identifiers are generated sequentially without rewriting old formats', () => {
  assert.equal(nextStaffNumber(['manual-001', 'NZS-STAFF-2026-0002'], 2026), 'NZS-STAFF-2026-0003');
  assert.equal(nextStaffNumber([], 2027), 'NZS-STAFF-2027-0001');
});

test('staff identifier normalization handles spacing and case', () => {
  assert.equal(normalizeStaffNumber(' nzs-staff-2026 - 0004 '), 'NZS-STAFF-2026-0004');
});
