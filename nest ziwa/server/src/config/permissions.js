export const PERMISSIONS = {
  SYSTEM_OWNER: '*',
  SYSTEM_ADMIN: ['users:*','settings:*','audit:*','records:*','documents:*','notifications:*','communications:*','report-cards:*','finance:*','contributions:*','inventory:*','inventory-count:approve','imports:*'],
  HEADTEACHER: ['users:view','users:teacher-list','settings:view','audit:view','records:*','documents:*','notifications:*','communications:*','report-cards:*','finance:view','finance:edit','finance:approve','contributions:view','contributions:receive','contributions:configure','inventory:view','inventory:edit','inventory-count:approve','imports:*'],
  DEPUTY_HEADTEACHER: ['records:*','finance:view','finance:approve','imports:view','imports:forward'],
  BURSAR: ['records:view','records:edit','records:transport:view','finance:*','contributions:*','inventory:view','notifications:view','notifications:create','notifications:resolve','imports:*','audit:view'],
  ADMISSIONS: ['records:students:*','records:guardians:*','records:documents:*','documents:view','documents:upload','documents:people','notifications:view','notifications:resolve','imports:view'],
  TEACHER: ['records:attendance:*','records:examinations:*','records:timetable:view','notifications:view','notifications:resolve','communications:*','report-cards:*','users:teacher-list','imports:view'],
  EXAM_OFFICER: ['records:examinations:*','records:reportcards:*','communications:*','report-cards:*','notifications:view','notifications:resolve','users:teacher-list','imports:view'],
  HR_OFFICER: ['records:hr:*','records:staff-attendance:*','payroll:view','payroll:edit'],
  STOREKEEPER: ['records:inventory:*','records:procurement:*','contributions:view','contributions:receive','inventory:*','notifications:view','notifications:resolve'],
  TRANSPORT_MANAGER: ['records:transport:*','finance:view','notifications:view','notifications:resolve'],
  DRIVER: ['records:transport:view-assigned','records:transport:view'],
  PARENT: ['student-portal:*','parent-portal:*','documents:portal'],
  STUDENT: ['student-portal:own','documents:portal'],
  DIRECTOR: ['schools:*','notifications:view','notifications:create','notifications:resolve','records:transport:view','payroll:disburse','finance:view','finance:edit','contributions:view','contributions:configure','inventory:view','audit:view','reports:*','imports:view','imports:forward']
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
