import { createHash } from 'node:crypto';

export function feeScheduleStudents(roster, targetClass = '*') {
  const normalizedTarget = String(targetClass || '*').trim().toUpperCase() || '*';
  return (roster || []).filter(row => {
    const data = row?.data || {};
    const status = String(data.Status || '').trim().toUpperCase();
    const admission = String(data['Admission number'] || '').trim();
    const className = String(data.Class || '').trim().toUpperCase();
    return Boolean(admission) && (!status || ['ACTIVE', 'ENROLLED', 'TRANSFERRED IN'].includes(status)) && (normalizedTarget === '*' || className === normalizedTarget);
  });
}

export function feeSchedulePreviewToken(schedule, students) {
  const inputs = {
    scheduleId: schedule.id, className: schedule.className, feeType: schedule.feeType,
    term: schedule.term, academicYear: schedule.academicYear, amount: String(schedule.amount),
    dueAt: schedule.dueAt?.toISOString?.() || null,
    students: students.map(row => row.id).sort(),
  };
  return createHash('sha256').update(JSON.stringify(inputs)).digest('hex');
}

export function feeScheduleTotal(amount, studentCount) {
  return Math.round(Number(amount) * 100 * Number(studentCount)) / 100;
}
