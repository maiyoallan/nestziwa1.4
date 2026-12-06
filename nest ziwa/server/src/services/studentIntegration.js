import { materializeRequirementsForStudent } from './contributionRequirements.js';

const clean = value => String(value ?? '').trim();
const admissionValue = student => clean(student?.data?.['Admission number']);
const phoneDigits = value => {
  let digits = clean(value).replace(/\D/g, '');
  if (digits.startsWith('0') && digits.length === 10) digits = `254${digits.slice(1)}`;
  if (digits.length === 9) digits = `254${digits}`;
  return digits;
};

export async function syncStudentGuardian(tx, { schoolId, student, userId }) {
  const data = student?.data || {};
  const admissionNumber = clean(data['Admission number']).toUpperCase();
  const name = clean(data['Guardian name'] || data['Parent name']);
  const phone = clean(data['Guardian phone'] || data['Parent phone']);
  const email = clean(data['Guardian email'] || data['Parent email']).toLowerCase();
  const relationship = clean(data['Guardian relationship'] || data['Relationship']);
  if (!admissionNumber || (!name && !phone && !email)) return null;

  const candidates = await tx.moduleRecord.findMany({
    where: { schoolId, module: 'guardians', deletedAt: null },
    select: { id: true, title: true, data: true }
  });
  const admissionKey = value => clean(value).toUpperCase();
  const existing = candidates.find(row => {
    const guardian = row.data || {};
    if (admissionKey(guardian['Student admission number']) === admissionNumber) return true;
    if (email && clean(guardian.Email).toLowerCase() === email) return true;
    if (phone && phoneDigits(guardian.Phone) && phoneDigits(guardian.Phone) === phoneDigits(phone)) return true;
    return false;
  });

  const guardianData = {
    'Full name': name || existing?.data?.['Full name'] || existing?.title || 'GUARDIAN',
    Phone: phone || existing?.data?.Phone || existing?.data?.['Phone'] || '',
    Email: email || existing?.data?.Email || existing?.data?.['Email'] || '',
    Relationship: relationship || existing?.data?.Relationship || '',
    'Student admission number': admissionNumber
  };
  if (existing) {
    return tx.moduleRecord.update({
      where: { id: existing.id },
      data: { title: guardianData['Full name'], data: guardianData }
    });
  }
  if (!name || !phone) return null;
  const created = await tx.moduleRecord.create({
    data: { module: 'guardians', title: name, data: guardianData, schoolId, createdById: userId }
  });
  await tx.auditLog.create({
    data: { schoolId, userId, action: 'LINK_STUDENT_GUARDIAN', entity: 'guardians', entityId: created.id, details: { studentRecordId: student.id, admissionNumber } }
  });
  return created;
}

export async function integrateNewStudent(tx, { schoolId, student, userId }) {
  const requirements = await materializeRequirementsForStudent(tx, { schoolId, student, userId });
  const guardian = await syncStudentGuardian(tx, { schoolId, student, userId });
  return { requirements, guardian };
}

export async function resyncStudentAdmission(tx, { schoolId, studentRecordId, before, after, userId }) {
  const oldAdmission = clean(before?.['Admission number']).toUpperCase();
  const newAdmission = admissionValue({ data: after }).toUpperCase();
  if (!oldAdmission || !newAdmission || oldAdmission === newAdmission) return;

  const relatedModules = ['guardians', 'fees', 'payments', 'attendance', 'discipline', 'examinations', 'documents'];
  const related = await tx.moduleRecord.findMany({
    where: { schoolId, module: { in: relatedModules }, deletedAt: null },
    select: { id: true, module: true, data: true }
  });
  for (const row of related) {
    let changed = false;
    const data = { ...(row.data || {}) };
    for (const [key, value] of Object.entries(data)) {
      if (/admission number/i.test(key) && clean(value).toUpperCase() === oldAdmission) {
        data[key] = newAdmission;
        changed = true;
      }
    }
    if (changed) await tx.moduleRecord.update({ where: { id: row.id }, data: { data } });
  }

  await Promise.all([
    tx.paymentTransaction.updateMany({ where: { schoolId, studentRecordId, admissionNumber: oldAdmission }, data: { admissionNumber: newAdmission } }),
    tx.inKindPledge.updateMany({ where: { schoolId, studentRecordId }, data: { admissionNumber: newAdmission } }),
    tx.inKindMovement.updateMany({ where: { schoolId, studentRecordId }, data: { admissionNumber: newAdmission } }),
    tx.transportAssignment.updateMany({ where: { schoolId, studentRecordId }, data: { admissionNumber: newAdmission } }),
    tx.transportBilling.updateMany({ where: { schoolId, studentRecordId }, data: { admissionNumber: newAdmission } }),
    tx.sharedPaymentSplit.updateMany({ where: { schoolId, studentRecordId }, data: { admissionNumber: newAdmission } })
  ]);

  await tx.auditLog.create({
    data: { schoolId, userId, action: 'RESYNC_STUDENT_ADMISSION', entity: 'ModuleRecord', entityId: studentRecordId, details: { oldAdmission, newAdmission } }
  });
}
