export const PERMISSIONS = {
  SYSTEM_OWNER: '*',
  SYSTEM_ADMIN: ['users:*','settings:*','audit:*','records:*','finance:*','contributions:*','inventory:*','inventory-count:approve','imports:*'],
  HEADTEACHER: ['users:view','settings:view','audit:view','records:*','finance:view','finance:edit','finance:approve','contributions:view','contributions:receive','contributions:configure','inventory:view','inventory:edit','inventory-count:approve','imports:*'],
  DEPUTY_HEADTEACHER: ['records:*','finance:view','finance:approve','imports:view','imports:forward'],
  BURSAR: ['records:view','records:edit','finance:*','contributions:*','inventory:view','imports:*','audit:view'],
  ADMISSIONS: ['records:students:*','records:guardians:*','records:documents:*','imports:view'],
  TEACHER: ['records:attendance:*','records:examinations:*','records:timetable:view','imports:view'],
  EXAM_OFFICER: ['records:examinations:*','records:reportcards:*','imports:view'],
  HR_OFFICER: ['records:hr:*','records:staff-attendance:*','payroll:view','payroll:edit'],
  STOREKEEPER: ['records:inventory:*','records:procurement:*','contributions:view','contributions:receive','inventory:*'],
  TRANSPORT_MANAGER: ['records:transport:*','finance:view'],
  DRIVER: ['records:transport:view-assigned'],
  PARENT: ['student-portal:*','parent-portal:*'],
  STUDENT: ['student-portal:own'],
  DIRECTOR: ['schools:*','finance:view','finance:edit','contributions:view','contributions:configure','inventory:view','audit:view','reports:*','imports:view','imports:forward']
};

export function roleCan(role, permission) {
  const granted = PERMISSIONS[role];
  if (granted === '*') return true;
  if (!Array.isArray(granted)) return false;
  return granted.includes(permission) || granted.some(rule => {
    if (rule === permission) return true;
    if (!rule.endsWith(':*')) return false;
    const prefix = rule.slice(0, -1);
    return permission.startsWith(prefix);
  });
}

export function financeRoutePermission(method, path = '') {
  if (String(path).startsWith('/schools')) return 'schools:manage';
  return ['GET', 'HEAD', 'OPTIONS'].includes(String(method).toUpperCase()) ? 'finance:view' : 'finance:edit';
}
