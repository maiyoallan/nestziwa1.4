import { studentMatchesContributionRequirement } from '../utils/contributionRequirements.js';

export async function materializeRequirementsForStudent(tx, { schoolId, student, userId }) {
  if (!schoolId || !student?.id || !studentMatchesContributionRequirement(student, { className: '*' })) return 0;
  const requirements = await tx.inKindRequirement.findMany({ where: { schoolId, status: 'APPLIED' } });
  const matching = requirements.filter(requirement => studentMatchesContributionRequirement(student, requirement));
  if (!matching.length) return 0;
  const existing = await tx.inKindPledge.findMany({
    where: { schoolId, studentRecordId: student.id, status: { not: 'CANCELLED' } },
    select: { requirementId: true, item: true, unit: true, status: true }
  });
  const creates = matching.filter(requirement => !existing.some(pledge => pledge.requirementId === requirement.id
    || (pledge.requirementId == null && pledge.item === requirement.item
      && String(pledge.unit).toUpperCase() === requirement.unit
      && String(pledge.status).toUpperCase() !== 'CANCELLED')))
    .map(requirement => ({
      schoolId, studentRecordId: student.id, createdById: userId, requirementId: requirement.id,
      admissionNumber: String(student.data?.['Admission number'] || '').trim().toUpperCase(),
      className: String(student.data?.Class || '').trim().toUpperCase(), item: requirement.item,
      quantity: requirement.quantity, unit: requirement.unit, unitValue: requirement.unitValue,
      expectedAt: requirement.dueAt, notes: `${requirement.period} contribution requirement`
    }));
  if (!creates.length) return 0;
  const result = await tx.inKindPledge.createMany({ data: creates, skipDuplicates: true });
  if (result.count) await tx.auditLog.create({ data: {
    schoolId, userId, action: 'MATERIALIZE_IN_KIND_REQUIREMENTS', entity: 'ModuleRecord', entityId: student.id,
    details: { pledgeCount: result.count, requirementIds: creates.slice(0, 100).map(row => row.requirementId) }
  } });
  return result.count;
}
