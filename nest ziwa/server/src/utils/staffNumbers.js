export const STAFF_NUMBER_FIELD = 'Staff number';

export function normalizeStaffNumber(value) {
  return String(value ?? '').trim().replace(/\s+/g, '').toUpperCase();
}

export function nextStaffNumber(values, year = new Date().getFullYear()) {
  const pattern = new RegExp(`^NZS-STAFF-${year}-(\\d+)$`, 'i');
  const highest = values.reduce((max, value) => {
    const match = normalizeStaffNumber(value).match(pattern);
    return match ? Math.max(max, Number(match[1])) : max;
  }, 0);
  return `NZS-STAFF-${year}-${String(highest + 1).padStart(4, '0')}`;
}
