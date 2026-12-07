import { createHash } from 'node:crypto';

export function validateTransportPeriod({ billingCycle, periodKey, periodStart, periodEnd }) {
  const start = new Date(periodStart), end = new Date(periodEnd);
  if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime()) || end < start) return 'Enter a valid period start and end date.';
  const days = Math.floor((Date.UTC(end.getUTCFullYear(), end.getUTCMonth(), end.getUTCDate()) - Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), start.getUTCDate())) / 86400000) + 1;
  if (billingCycle === 'MONTH') {
    const keyMatches = /^\d{4}-(0[1-9]|1[0-2])$/.test(periodKey) && periodKey === `${start.getUTCFullYear()}-${String(start.getUTCMonth() + 1).padStart(2, '0')}`;
    const lastDay = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth() + 1, 0)).getUTCDate();
    if (!keyMatches || start.getUTCDate() !== 1 || end.getUTCFullYear() !== start.getUTCFullYear() || end.getUTCMonth() !== start.getUTCMonth() || end.getUTCDate() !== lastDay || days < 28 || days > 31) return 'Monthly billing requires its YYYY-MM key and the complete calendar month.';
  }
  if (billingCycle === 'YEAR') {
    const keyMatches = /^\d{4}$/.test(periodKey) && periodKey === String(start.getUTCFullYear());
    const yearDays = (Date.UTC(start.getUTCFullYear() + 1, 0, 1) - Date.UTC(start.getUTCFullYear(), 0, 1)) / 86400000;
    if (!keyMatches || start.getUTCMonth() !== 0 || start.getUTCDate() !== 1 || end.getUTCFullYear() !== start.getUTCFullYear() || end.getUTCMonth() !== 11 || end.getUTCDate() !== 31 || days !== yearDays) return 'Annual billing requires the matching YYYY key and complete calendar year.';
  }
  if (billingCycle === 'TERM') {
    const keyYear = periodKey.match(/^TERM [1-3] (\d{4})$/)?.[1];
    if (!keyYear || keyYear !== String(start.getUTCFullYear()) || end.getUTCFullYear() !== start.getUTCFullYear() || days < 70 || days > 150) return 'Term billing requires a TERM 1/2/3 YYYY key and a 70–150 day period within that year.';
  }
  return null;
}

export function transportBillingCandidates(assignments, billingCycle, periodStart, periodEnd, alreadyBilled = new Set()) {
  const start = new Date(periodStart), end = new Date(periodEnd);
  return (assignments || []).filter(row => {
    const amount = Number(row.feeAmount);
    const assignedAt = new Date(row.assignedAt);
    const endedAt = row.endedAt ? new Date(row.endedAt) : null;
    const studentStatus = String(row.studentRecord?.data?.Status || '').trim().toUpperCase();
    const studentActive = !studentStatus || ['ACTIVE', 'ENROLLED', 'TRANSFERRED IN'].includes(studentStatus);
    const coveredWholePeriod = assignedAt <= start && (row.status === 'ACTIVE' && !endedAt || endedAt && endedAt >= end);
    return row.billingCycle === billingCycle && Number.isFinite(amount) && amount > 0 && studentActive && coveredWholePeriod && !alreadyBilled.has(row.id);
  }).sort((a, b) => a.id.localeCompare(b.id));
}

export function transportBillingTotal(candidates) {
  const cents = (candidates || []).reduce((sum, row) => sum + Math.round(Number(row.feeAmount) * 100), 0);
  return cents / 100;
}

export function duplicateTransportBillingStudents(candidates) {
  const seen = new Set(), duplicates = new Set();
  for (const row of candidates || []) {
    if (seen.has(row.studentRecordId)) duplicates.add(row.studentRecordId);
    seen.add(row.studentRecordId);
  }
  return [...duplicates];
}

export function transportBillingPreviewToken({ schoolId, billingCycle, periodKey, periodStart, periodEnd, dueAt = null }, candidates) {
  const data = {
    schoolId, billingCycle, periodKey, periodStart: new Date(periodStart).toISOString(),
    periodEnd: new Date(periodEnd).toISOString(), dueAt: dueAt ? new Date(dueAt).toISOString() : null,
    assignments: candidates.map(row => ({ id: row.id, studentRecordId: row.studentRecordId, studentAdmission: row.studentRecord?.data?.['Admission number'] || '', studentName: row.studentRecord?.data?.['Full name'] || row.studentRecord?.title || '', studentClass: row.studentRecord?.data?.Class || '', feeAmount: String(row.feeAmount), billingCycle: row.billingCycle, status: row.status, assignedAt: new Date(row.assignedAt).toISOString(), endedAt: row.endedAt ? new Date(row.endedAt).toISOString() : null })).sort((a, b) => a.id.localeCompare(b.id)),
  };
  return createHash('sha256').update(JSON.stringify(data)).digest('hex');
}
