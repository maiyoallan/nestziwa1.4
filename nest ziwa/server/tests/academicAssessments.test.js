import test from 'node:test';
import assert from 'node:assert/strict';
import { assessmentResultKey, CBC_ACHIEVEMENT_LEVELS, normalizeAssessmentData, validateAssessmentData } from '../src/utils/academicAssessments.js';

test('CBC achievement descriptors use official EE, ME, AE and BE labels', () => {
  assert.deepEqual(CBC_ACHIEVEMENT_LEVELS, {
    EE: 'Exceeding Expectations', ME: 'Meeting Expectations',
    AE: 'Approaching Expectations', BE: 'Below Expectations',
  });
});

test('assessment normalization standardizes frameworks and achievement codes', () => {
  assert.deepEqual(normalizeAssessmentData({ 'Assessment framework': ' cbc ', 'Achievement level': 'ee', 'Rank by': 'percentage' }), {
    'Assessment framework': 'CBC', 'Achievement level': 'EE', 'Rank by': 'PERCENTAGE',
  });
});

test('CBC assessments require a valid achievement descriptor', () => {
  assert.deepEqual(validateAssessmentData({ 'Assessment framework': 'CBC', 'Achievement level': 'ME', Subject: 'Mathematics', 'Competency evidence': 'Explained the strategy independently.' }), []);
  assert.match(validateAssessmentData({ 'Assessment framework': 'CBC' }).join(' '), /Choose an achievement level/);
  assert.match(validateAssessmentData({ 'Assessment framework': 'CBC', 'Achievement level': 'EX' }).join(' '), /Achievement level must be one of/);
  assert.match(validateAssessmentData({ 'Assessment framework': 'CBC', 'Achievement level': 'ME', Subject: 'Mathematics' }).join(' '), /Record competency evidence/);
});

test('numeric results reject invalid or out-of-range scores while legacy partial rows remain editable', () => {
  assert.deepEqual(validateAssessmentData({ Score: 32, 'Maximum score': 40 }), []);
  assert.match(validateAssessmentData({ Score: 41, 'Maximum score': 40 }).join(' '), /cannot be greater/);
  assert.match(validateAssessmentData({ Score: 2, 'Maximum score': 0 }).join(' '), /greater than zero/);
  assert.deepEqual(validateAssessmentData({ Assessment: 'Legacy assessment' }), []);
});

test('new assessment results require linked identity fields and use a normalized duplicate key', () => {
  const assessment = { Assessment: 'Term 1 Exam', Subject: 'Mathematics', Class: 'Grade 5', 'Student admission number': 'NZ-001', Term: 'Term 1', 'Academic year': '2026', Score: 18, 'Maximum score': 20 };
  assert.deepEqual(validateAssessmentData(assessment, { requireIdentity: true }), []);
  assert.equal(assessmentResultKey(assessment), assessmentResultKey({ ...assessment, Assessment: ' TERM 1 EXAM ', Class: 'GRADE   5' }));
  assert.equal(assessmentResultKey({ Assessment: 'Incomplete' }), null);
  assert.match(validateAssessmentData({ Assessment: 'Exam' }, { requireIdentity: true }).join(' '), /Student admission number is required/);
});
