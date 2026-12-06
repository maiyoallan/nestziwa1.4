import test from 'node:test';
import assert from 'node:assert/strict';
import { consumeMfaRecoveryCode, createMfaRecoveryCodes } from '../src/utils/mfaRecoveryCodes.js';

test('recovery codes are random, formatted for reading, and stored as hashes', () => {
  const first = createMfaRecoveryCodes();
  const second = createMfaRecoveryCodes();
  assert.equal(first.codes.length, 10);
  assert.match(first.codes[0], /^[A-F0-9]{4}(-[A-F0-9]{4}){7}$/);
  assert.equal(first.hashes[0].length, 64);
  assert.notEqual(first.hashes[0], first.codes[0]);
  assert.notDeepEqual(first.codes, second.codes);
});

test('a recovery code is accepted once and consumed from the remaining set', () => {
  const issued = createMfaRecoveryCodes(2);
  const firstUse = consumeMfaRecoveryCode(issued.hashes, issued.codes[0].toLowerCase());
  assert.equal(firstUse.valid, true);
  assert.equal(firstUse.remaining.length, 1);
  assert.equal(consumeMfaRecoveryCode(firstUse.remaining, issued.codes[0]).valid, false);
  assert.equal(consumeMfaRecoveryCode(firstUse.remaining, issued.codes[1]).valid, true);
});

test('malformed recovery codes do not match valid stored hashes', () => {
  const issued = createMfaRecoveryCodes(1);
  assert.equal(consumeMfaRecoveryCode(issued.hashes, 'not-a-code').valid, false);
});
