function normalizeTokens(value) {
  return String(value ?? '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
}

export function normalizeStudentName(value) {
  return normalizeTokens(value).sort().join(' ');
}

function normalizeAdmissionNumber(value) {
  return String(value ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}

function getStudentName(student) {
  const data = student.data || {};
  return data['Full name'] || data['Student name'] || data.Name || student.title || '';
}

function getImportName(values) {
  const entries = Object.entries(values || {});
  const name = entries.find(([key]) => {
    const compact = key.toLowerCase().replace(/[^a-z]/g, '');
    return ['fullname', 'studentname', 'studentfullname', 'learnername', 'learnerfullname', 'pupilname', 'childname', 'name', 'nameofstudent'].includes(compact);
  });
  if (name) return String(name[1] ?? '');
  const parts = ['first', 'middle', 'last'].map(part => {
    const entry = entries.find(([key]) => {
      const compact = key.toLowerCase().replace(/[^a-z]/g, '');
      return part === 'first' ? ['firstname', 'givenname'].includes(compact)
        : part === 'middle' ? ['middlename'].includes(compact)
          : ['lastname', 'surname', 'familyname'].includes(compact);
    });
    return entry?.[1] ?? '';
  }).filter(value => String(value).trim());
  return parts.join(' ');
}

export function getImportStudentName(values) {
  return getImportName(values);
}

function getImportAdmissionNumber(values) {
  const entry = Object.entries(values || {}).find(([key]) => {
    const compact = key.toLowerCase().replace(/[^a-z]/g, '');
    return ['admissionnumber', 'studentadmissionnumber', 'admissionno', 'admno', 'admnumber'].includes(compact);
  });
  return entry?.[1] ?? '';
}

export function matchStudentName(name, students) {
  const tokens = normalizeTokens(name);
  if (!tokens.length) return { status: 'UNMATCHED', matchedStudentId: null, candidates: [] };

  const incoming = [...tokens].sort().join(' ');
  const ranked = students.map(student => {
    const candidateTokens = normalizeTokens(getStudentName(student));
    const candidate = [...candidateTokens].sort().join(' ');
    const overlap = tokens.filter(token => candidateTokens.includes(token)).length;
    const score = overlap / Math.max(tokens.length, candidateTokens.length, 1);
    return {
      id: student.id,
      name: String(getStudentName(student)),
      admissionNumber: String(student.data?.['Admission number'] || ''),
      score,
      exact: incoming === candidate
    };
  }).filter(candidate => candidate.exact || (tokens.length > 1 && candidate.score >= 0.5))
    .sort((a, b) => Number(b.exact) - Number(a.exact) || b.score - a.score || a.name.localeCompare(b.name));

  const exact = ranked.filter(candidate => candidate.exact);
  if (exact.length === 1) {
    return { status: 'MATCHED', matchedStudentId: exact[0].id, candidates: exact.slice(0, 8) };
  }
  if (exact.length > 1) {
    return { status: 'AMBIGUOUS', matchedStudentId: null, candidates: exact.slice(0, 8) };
  }
  if (!ranked.length) return { status: 'UNMATCHED', matchedStudentId: null, candidates: [] };

  const topScore = ranked[0].score;
  const closeMatches = ranked.filter(candidate => topScore - candidate.score < 0.1);
  return {
    status: closeMatches.length > 1 ? 'AMBIGUOUS' : 'REVIEW',
    matchedStudentId: null,
    candidates: ranked.slice(0, 8)
  };
}

export function matchImportRow(values, students) {
  const nameMatch = matchStudentName(getImportName(values), students);
  const admissionNumber = normalizeAdmissionNumber(getImportAdmissionNumber(values));
  if (!admissionNumber) return nameMatch;

  const byAdmission = students.filter(student =>
    normalizeAdmissionNumber(student.data?.['Admission number']) === admissionNumber
  ).map(student => ({
    id: student.id,
    name: String(getStudentName(student)),
    admissionNumber: String(student.data?.['Admission number'] || ''),
    score: 1
  }));
  if (nameMatch.status === 'MATCHED') {
    const namedStudent = nameMatch.candidates[0];
    const storedAdmission = normalizeAdmissionNumber(namedStudent.admissionNumber);
    if (storedAdmission && (storedAdmission !== admissionNumber || !byAdmission.some(candidate => candidate.id === namedStudent.id))) {
      const candidates = [...nameMatch.candidates];
      for (const candidate of byAdmission) if (!candidates.some(item => item.id === candidate.id)) candidates.push(candidate);
      return { status: 'REVIEW', matchedStudentId: null, candidates: candidates.slice(0, 8) };
    }
    return nameMatch;
  }
  if (byAdmission.length) {
    const candidates = [...byAdmission];
    for (const candidate of nameMatch.candidates) if (!candidates.some(item => item.id === candidate.id)) candidates.push(candidate);
    return { status: 'REVIEW', matchedStudentId: null, candidates: candidates.slice(0, 8) };
  }
  return nameMatch;
}
