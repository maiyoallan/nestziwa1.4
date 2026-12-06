export function requirementClassName(value) {
  const normalized = String(value ?? '').trim().toUpperCase();
  return normalized || '*';
}

export function contributionRequirementsOverlap(left, right) {
  return left?.item === right?.item
    && String(left?.unit || '').toUpperCase() === String(right?.unit || '').toUpperCase()
    && String(left?.period || '').trim().toUpperCase() === String(right?.period || '').trim().toUpperCase()
    && (requirementClassName(left?.className) === '*'
      || requirementClassName(right?.className) === '*'
      || requirementClassName(left?.className) === requirementClassName(right?.className));
}

export function studentMatchesContributionRequirement(student, requirement) {
  const data = student?.data || {};
  const status = String(data.Status || '').trim().toUpperCase();
  const admission = String(data['Admission number'] || '').trim();
  if (!admission || (status && !['ACTIVE', 'ENROLLED', 'TRANSFERRED IN'].includes(status))) return false;
  const targetClass = requirementClassName(requirement?.className);
  return targetClass === '*' || requirementClassName(data.Class) === targetClass;
}

export function hasManualContributionExpectation(pledges, studentRecordId, requirement) {
  return pledges.some(pledge => pledge.studentRecordId === studentRecordId
    && pledge.requirementId == null
    && pledge.item === requirement.item
    && String(pledge.unit).toUpperCase() === String(requirement.unit).toUpperCase()
    && String(pledge.status || '').toUpperCase() !== 'CANCELLED');
}
