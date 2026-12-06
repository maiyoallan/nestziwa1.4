import { prisma } from '../db.js';

const normalize = value => String(value || '').trim().toLocaleLowerCase().replace(/\s+/g, ' ');
const teacherValue = data => data?.Teacher || data?.['Assigned teacher'] || data?.['Teacher email'] || '';

export function isTeacherAssignmentForUser(data, user) {
  const teacher = normalize(teacherValue(data));
  return Boolean(teacher && [normalize(user?.name), normalize(user?.email)].filter(Boolean).includes(teacher));
}

export function assignmentMatchesStudent(assignment, studentData) {
  const assignedClass = normalize(assignment?.data?.Class || assignment?.data?.['Class name']);
  const studentClass = normalize(studentData?.Class);
  if (!assignedClass || !studentClass || assignedClass !== studentClass) return false;
  const assignedSection = normalize(assignment?.data?.Section);
  if (assignedSection && assignedSection !== normalize(studentData?.Section)) return false;
  const assignedStream = normalize(assignment?.data?.Stream);
  return !assignedStream || assignedStream === normalize(studentData?.Stream);
}

export function academicRecordMatchesAssignments(record, assignments, user) {
  const data = record?.data || {};
  const directTeacher = normalize(teacherValue(data));
  if (directTeacher && directTeacher !== normalize(user?.name) && directTeacher !== normalize(user?.email)) return false;
  return assignments.some(assignment => {
    if (!assignmentMatchesStudent(assignment, data)) return false;
    const assignedSubject = normalize(assignment.data?.Subject);
    const recordSubject = normalize(data.Subject);
    return !assignedSubject || !recordSubject || assignedSubject === recordSubject;
  });
}

export async function teacherAssignments(user, schoolId) {
  if (!schoolId || user?.role !== 'TEACHER') return [];
  const rows = await prisma.moduleRecord.findMany({
    where: { schoolId, module: 'academics', deletedAt: null },
    select: { id: true, data: true }
  });
  return rows.filter(row => isTeacherAssignmentForUser(row.data, user));
}

export async function teacherCanReadStudent(user, student) {
  const assignments = await teacherAssignments(user, student?.schoolId);
  return assignments.some(assignment => assignmentMatchesStudent(assignment, student?.data));
}

export async function teacherCanReadAcademicRecord(user, record, schoolId) {
  const assignments = await teacherAssignments(user, schoolId);
  return academicRecordMatchesAssignments(record, assignments, user);
}

export async function teacherCanWriteRecord(user, module, data, schoolId) {
  if (user?.role !== 'TEACHER') return true;
  if (!['attendance', 'examinations'].includes(module)) return false;
  const assignments = await teacherAssignments(user, schoolId);
  return assignments.some(assignment => {
    if (!assignmentMatchesStudent(assignment, data)) return false;
    if (module === 'attendance') return true;
    const assignedSubject = normalize(assignment.data?.Subject);
    const subject = normalize(data.Subject);
    return !assignedSubject || assignedSubject === subject;
  });
}
