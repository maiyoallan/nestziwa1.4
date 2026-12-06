import test from 'node:test';
import assert from 'node:assert/strict';
import { contributionRequirementsOverlap, hasManualContributionExpectation, requirementClassName, studentMatchesContributionRequirement } from '../src/utils/contributionRequirements.js';

test('requirement classes normalize and wildcard requirements cover active roster students', () => {
  assert.equal(requirementClassName(' grade 3 '), 'GRADE 3');
  assert.equal(requirementClassName(''), '*');
  assert.equal(studentMatchesContributionRequirement({ data: { 'Admission number': 'A1', Class: 'Grade 3' } }, { className: '*' }), true);
  assert.equal(studentMatchesContributionRequirement({ data: { 'Admission number': 'A2', Class: 'Grade 4', Status: 'ACTIVE' } }, { className: ' grade 3 ' }), false);
});

test('non-active or unnumbered students are excluded when applying requirements', () => {
  for (const status of ['PENDING ADMISSION', 'TRANSFERRED OUT', 'GRADUATED', 'WITHDRAWN', 'SUSPENDED']) {
    assert.equal(studentMatchesContributionRequirement({ data: { 'Admission number': 'A1', Class: 'GRADE 3', Status: status } }, { className: '*' }), false);
  }
  assert.equal(studentMatchesContributionRequirement({ data: { Class: 'GRADE 3' } }, { className: '*' }), false);
  assert.equal(studentMatchesContributionRequirement({ data: { 'Admission number': 'A1', Class: 'GRADE 3', Status: 'ENROLLED' } }, { className: 'GRADE 3' }), true);
  assert.equal(studentMatchesContributionRequirement({ data: { 'Admission number': 'A2', Class: 'GRADE 3', Status: 'TRANSFERRED IN' } }, { className: 'GRADE 3' }), true);
});

test('matching manual expectations are preserved instead of duplicated by template application', () => {
  const requirement = { item: 'MAIZE', unit: 'KG' };
  const pledges = [
    { studentRecordId: 'one', item: 'MAIZE', unit: 'KG', status: 'EXPECTED', requirementId: null },
    { studentRecordId: 'two', item: 'BEANS', unit: 'KG', status: 'EXPECTED', requirementId: null },
    { studentRecordId: 'three', item: 'MAIZE', unit: 'KG', status: 'CANCELLED', requirementId: null },
    { studentRecordId: 'four', item: 'MAIZE', unit: 'KG', status: 'EXPECTED', requirementId: 'old-template' }
  ];
  assert.equal(hasManualContributionExpectation(pledges, 'one', requirement), true);
  assert.equal(hasManualContributionExpectation(pledges, 'two', requirement), false);
  assert.equal(hasManualContributionExpectation(pledges, 'three', requirement), false);
  assert.equal(hasManualContributionExpectation(pledges, 'four', requirement), false);
});

test('school-wide and class requirements cannot overlap for the same item, unit, and period', () => {
  const base = { item: 'MAIZE', unit: 'KG', period: '2026 TERM 1' };
  assert.equal(contributionRequirementsOverlap({ ...base, className: '*' }, { ...base, className: 'GRADE 3' }), true);
  assert.equal(contributionRequirementsOverlap({ ...base, className: 'GRADE 3' }, { ...base, className: 'GRADE 3' }), true);
  assert.equal(contributionRequirementsOverlap({ ...base, className: 'GRADE 3' }, { ...base, className: 'GRADE 4' }), false);
  assert.equal(contributionRequirementsOverlap({ ...base, className: 'GRADE 3' }, { ...base, className: 'GRADE 3', period: '2026 TERM 2' }), false);
});
