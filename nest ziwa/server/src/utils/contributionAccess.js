const financeRoles = new Set(['SYSTEM_ADMIN', 'HEADTEACHER', 'BURSAR', 'DIRECTOR']);
const storekeeperReadPaths = new Set(['/in-kind/balances', '/in-kind/roster']);

export function canAccessPaymentRoute({ role, method, path, channel }) {
  if (financeRoles.has(role)) return true;
  if (role !== 'STOREKEEPER') return false;
  if (method === 'GET' && storekeeperReadPaths.has(path)) return true;
  return method === 'POST' && path === '/' && channel === 'IN_KIND';
}
