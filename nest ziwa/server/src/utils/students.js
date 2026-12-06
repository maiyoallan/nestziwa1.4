import { STUDENT_CLASSES, STUDENT_SECTIONS, STUDENT_STATUSES, STUDENT_RESIDENCE_TYPES, STUDENT_TRANSPORT_TYPES, STUDENT_FUNDING_CATEGORIES } from '../config/modules.js';

export function normalizeStudentData(data = {}) {
  const normalized = {};
  for (const [key, value] of Object.entries(data)) {
    normalized[key.trim()] = typeof value === 'string' && /name|^(class|section|stream|status|admission number)$/i.test(key.trim())
      ? value.trim().toUpperCase()
      : value;
  }
  return normalized;
}

export function validateStudentData(data = {}, { classes = STUDENT_CLASSES, sections = STUDENT_SECTIONS, streams = null, streamsByClass = null } = {}) {
  const errors = [];
  if (!data['Full name']?.trim()) errors.push('Full name is required.');
  if (!classes.includes(data.Class)) errors.push(`Class must be one of: ${classes.join(', ')}.`);
  if (!sections.includes(data.Section)) errors.push(`Section must be one of: ${sections.join(', ')}.`);
  if (data.Stream && streams?.length && !streams.includes(data.Stream)) errors.push(`Stream must be one of: ${streams.join(', ')}.`);
  const classStreams = streamsByClass?.[`${data.Class}|${data.Section}`] ?? streamsByClass?.[data.Class];
  if (data.Stream && Array.isArray(classStreams) && !classStreams.includes(data.Stream)) errors.push(`Stream ${data.Stream} is not registered for ${data.Class}.`);
  if (/^GRADE (10|11|12)$/.test(data.Class || '') && data.Section !== 'SENIOR SCHOOL') errors.push('Grades 10 to 12 must be enrolled in the Senior School section.');
  if (!STUDENT_STATUSES.includes(data.Status)) errors.push(`Status must be one of: ${STUDENT_STATUSES.join(', ')}.`);
  if (data['Residence type'] && !STUDENT_RESIDENCE_TYPES.includes(data['Residence type'])) errors.push(`Residence type must be one of: ${STUDENT_RESIDENCE_TYPES.join(', ')}.`);
  if (data['Transport status'] && !STUDENT_TRANSPORT_TYPES.includes(data['Transport status'])) errors.push(`Transport status must be one of: ${STUDENT_TRANSPORT_TYPES.join(', ')}.`);
  if (data['Funding categories'] !== undefined && (!Array.isArray(data['Funding categories']) || data['Funding categories'].some(value => !STUDENT_FUNDING_CATEGORIES.includes(value)))) errors.push(`Funding categories must be selected from: ${STUDENT_FUNDING_CATEGORIES.join(', ')}.`);
  if (data['Date of birth'] && !/^\d{4}-\d{2}-\d{2}$/.test(String(data['Date of birth']))) errors.push('Date of birth must use YYYY-MM-DD.');
  if (data['Date of birth']) {
    const date = new Date(`${data['Date of birth']}T00:00:00Z`);
    if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== data['Date of birth']) errors.push('Date of birth is not a valid date.');
  }
  return errors;
}
