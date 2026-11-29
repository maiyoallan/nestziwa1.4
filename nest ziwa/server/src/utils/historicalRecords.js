export function isCurrentAcademicRecord(data, currentYear = new Date().getFullYear()) {
  if (!data || typeof data !== 'object') return true;
  const academicYear = String(
    data['Academic year'] ??
    data['Academic Year'] ??
    data['Year'] ??
    ''
  ).trim();
  return !academicYear || academicYear === String(currentYear);
}
