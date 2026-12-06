import test from 'node:test';
import assert from 'node:assert/strict';
import { validateStudentData } from '../src/utils/students.js';

const student = {
  'Full name': 'Amina Example',
  Class: 'GRADE 4',
  Section: 'PRIMARY',
  Status: 'ACTIVE',
};

test('student admission supports compatible residence, transport and funding classifications', () => {
  assert.deepEqual(validateStudentData({
    ...student,
    'Residence type': 'FULL BOARDING',
    'Transport status': 'TRANSPORT STUDENT',
    'Funding categories': ['SCHOLARSHIP', 'BURSARY'],
  }), []);
});

test('student classifications reject unknown values and malformed funding lists', () => {
  const errors = validateStudentData({
    ...student,
    'Residence type': 'BOARDING MAYBE',
    'Transport status': 'BUS MAYBE',
    'Funding categories': 'SCHOLARSHIP',
  });
  assert.equal(errors.length, 3);
});

test('student classifications remain optional for existing admission records', () => {
  assert.deepEqual(validateStudentData(student), []);
});

test('Senior School Grades 10 to 12 require the Senior School section', () => {
  assert.deepEqual(validateStudentData({ ...student, Class: 'GRADE 10', Section: 'SENIOR SCHOOL' }), []);
  assert.ok(validateStudentData({ ...student, Class: 'GRADE 10', Section: 'JUNIOR SCHOOL' }).some(error => error.includes('Senior School')));
});

test('school-registered class and stream options can extend static classes', () => {
  const options = { classes: ['FORM 1'], sections: ['SECONDARY'], streams: ['NORTH'], streamsByClass: { 'FORM 1|SECONDARY': ['NORTH'] } };
  assert.deepEqual(validateStudentData({ ...student, Class: 'FORM 1', Section: 'SECONDARY', Stream: 'NORTH' }, options), []);
  assert.ok(validateStudentData({ ...student, Class: 'FORM 1', Section: 'SECONDARY', Stream: 'SOUTH' }, options).some(error => error.includes('not registered for FORM 1')));
});
