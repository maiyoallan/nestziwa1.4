export const CBC_ACHIEVEMENT_LEVELS = Object.freeze({
  EE: 'Exceeding Expectations',
  ME: 'Meeting Expectations',
  AE: 'Approaching Expectations',
  BE: 'Below Expectations',
});

const clean = value => String(value ?? '').trim();

export function normalizeAssessmentData(data = {}) {
  const normalized = { ...data };
  for (const field of ['Assessment framework', 'Achievement level', 'Rank by']) {
    if (typeof normalized[field] === 'string') normalized[field] = normalized[field].trim().toUpperCase();
  }
  return normalized;
}

const normalizeKeyPart = value => clean(value).toLocaleUpperCase().replace(/\s+/g, ' ');

export function assessmentResultKey(data = {}) {
  const parts = [data.Assessment, data.Subject || data['Learning area'], data.Class, data['Student admission number'], data.Term, data['Academic year']].map(normalizeKeyPart);
  return parts.every(Boolean) ? parts.join('|') : null;
}

export function validateAssessmentData(data = {}, { requireIdentity = false } = {}) {
  const errors = [];
  const framework = clean(data['Assessment framework']).toUpperCase();
  if (framework && !['NUMERIC', 'CBC'].includes(framework)) errors.push('Assessment framework must be NUMERIC or CBC.');
  const level = clean(data['Achievement level']).toUpperCase();
  if (level && !Object.hasOwn(CBC_ACHIEVEMENT_LEVELS, level)) errors.push(`Achievement level must be one of: ${Object.keys(CBC_ACHIEVEMENT_LEVELS).join(', ')}.`);
  if (framework === 'CBC' && !level) errors.push('Choose an achievement level for a CBC assessment.');
  if (framework === 'CBC' && !clean(data['Learning area'] || data.Subject)) errors.push('Choose a learning area or subject for a CBC assessment.');
  if (framework === 'CBC' && !clean(data['Competency evidence'] || data.Remarks)) errors.push('Record competency evidence or teacher remarks for a CBC assessment.');
  if (requireIdentity) {
    for (const field of ['Assessment', 'Class', 'Student admission number', 'Term', 'Academic year']) if (!clean(data[field])) errors.push(`${field} is required for an assessment result.`);
    if (!clean(data.Subject || data['Learning area'])) errors.push('Choose a subject or learning area for this assessment.');
    if (framework !== 'CBC' && (!clean(data.Score) || !clean(data['Maximum score']))) errors.push('Numeric assessments require both a score and maximum score.');
  }

  const scoreText = clean(data.Score);
  const maxText = clean(data['Maximum score']);
  if (scoreText !== '' || maxText !== '') {
    const score = Number(scoreText), maximum = Number(maxText);
    if (!Number.isFinite(score) || score < 0) errors.push('Score must be a non-negative number.');
    if (!Number.isFinite(maximum) || maximum <= 0) errors.push('Maximum score must be greater than zero.');
    if (Number.isFinite(score) && Number.isFinite(maximum) && maximum > 0 && score > maximum) errors.push('Score cannot be greater than the maximum score.');
  }
  const rankBy = clean(data['Rank by']).toUpperCase();
  if (rankBy && !['PERCENTAGE', 'RAW SCORE', 'SUBJECT AVERAGE'].includes(rankBy)) errors.push('Choose a valid ranking method.');
  return errors;
}
