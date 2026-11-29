import test from 'node:test';
import assert from 'node:assert/strict';
import { matchImportRow, matchStudentName, normalizeStudentName } from '../src/utils/studentNameMatching.js';

const roster = [
  { id: 'one', title: 'LEARNER ONE', data: { 'Full name': 'Mary Wanjiku Njoroge', 'Admission number': 'NZ-001' } },
  { id: 'two', title: 'LEARNER TWO', data: { 'Full name': 'Mary Wanjiku Njoki', 'Admission number': 'NZ-002' } }
];

test('normalizes case, whitespace, accents, and name token order', () => {
  assert.equal(normalizeStudentName('  Njoroge   MARY Wanjiku '), 'mary njoroge wanjiku');
  const result = matchStudentName('  NJOROGE  mary WANJIKU ', roster);
  assert.equal(result.status, 'MATCHED');
  assert.equal(result.matchedStudentId, 'one');
});

test('marks partial and competing matches for review rather than silently matching', () => {
  const partial = matchStudentName('Mary Wanjiku', roster);
  assert.equal(partial.status, 'AMBIGUOUS');
  assert.equal(partial.matchedStudentId, null);
  assert.equal(partial.candidates.length, 2);
});

test('leaves a name with no plausible match unmatched', () => {
  const result = matchStudentName('Peter Otieno', roster);
  assert.equal(result.status, 'UNMATCHED');
  assert.equal(result.matchedStudentId, null);
});

test('requires confirmation when the admission number conflicts with a strong name match', () => {
  const result = matchImportRow({ 'Student name': 'Mary Wanjiku Njoroge', 'Admission number': 'NZ-002' }, roster);
  assert.equal(result.status, 'REVIEW');
  assert.equal(result.matchedStudentId, null);
  assert.deepEqual(result.candidates.map(candidate => candidate.id).sort(), ['one', 'two']);
});

test('matches split first, middle, and last name columns without auto-selecting partial IDs', () => {
  const result = matchImportRow({ 'First Name': 'MARY', 'Middle Name': 'WANJIKU', Surname: 'NJOROGE', 'Adm No': 'NZ-001' }, roster);
  assert.equal(result.status, 'MATCHED');
  assert.equal(result.matchedStudentId, 'one');
});
