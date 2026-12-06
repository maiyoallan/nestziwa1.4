import test from 'node:test';
import assert from 'node:assert/strict';
import { academicRecordMatchesAssignments, assignmentMatchesStudent, isTeacherAssignmentForUser } from '../src/utils/academicScope.js';

const teacher = { id: 'teacher-1', name: 'Jane Teacher', email: 'jane@example.school' };

test('teacher assignment matching is case and whitespace insensitive', () => {
  assert.equal(isTeacherAssignmentForUser({ Teacher: '  JANE   TEACHER ' }, teacher), true);
  assert.equal(isTeacherAssignmentForUser({ Teacher: 'other teacher' }, teacher), false);
});

test('student visibility requires a matching assigned class and section', () => {
  const assignment = { data: { Teacher: teacher.name, Class: 'GRADE 4', Section: 'PRIMARY' } };
  assert.equal(assignmentMatchesStudent(assignment, { Class: 'GRADE 4', Section: 'PRIMARY' }), true);
  assert.equal(assignmentMatchesStudent(assignment, { Class: 'GRADE 4', Section: 'JUNIOR SCHOOL' }), false);
  assert.equal(assignmentMatchesStudent(assignment, { Class: 'GRADE 5', Section: 'PRIMARY' }), false);
});

test('stream assignments narrow teacher access within a class and section', () => {
  const assignment = { data: { Class: 'GRADE 4', Section: 'PRIMARY', Stream: 'NORTH' } };
  assert.equal(assignmentMatchesStudent(assignment, { Class: 'GRADE 4', Section: 'PRIMARY', Stream: 'NORTH' }), true);
  assert.equal(assignmentMatchesStudent(assignment, { Class: 'GRADE 4', Section: 'PRIMARY', Stream: 'SOUTH' }), false);
  assert.equal(assignmentMatchesStudent(assignment, { Class: 'GRADE 4', Section: 'PRIMARY' }), false);
});

test('teacher academic record visibility is limited by assignment and subject', () => {
  const assignments = [
    { data: { Teacher: teacher.name, Class: 'GRADE 4', Section: 'PRIMARY', Subject: 'MATHEMATICS' } }
  ];
  assert.equal(academicRecordMatchesAssignments({ data: { Class: 'GRADE 4', Section: 'PRIMARY', Subject: 'MATHEMATICS', 'Assigned teacher': teacher.name } }, assignments, teacher), true);
  assert.equal(academicRecordMatchesAssignments({ data: { Class: 'GRADE 4', Section: 'PRIMARY', Subject: 'ENGLISH', 'Assigned teacher': teacher.name } }, assignments, teacher), false);
  assert.equal(academicRecordMatchesAssignments({ data: { Class: 'GRADE 5', Section: 'PRIMARY', Subject: 'MATHEMATICS', 'Assigned teacher': teacher.name } }, assignments, teacher), false);
});
