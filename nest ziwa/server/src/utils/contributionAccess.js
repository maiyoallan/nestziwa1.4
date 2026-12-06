import { roleCan } from '../config/permissions.js';

const financeRoles = new Set(['SYSTEM_ADMIN', 'HEADTEACHER', 'BURSAR', 'DIRECTOR']);
const storekeeperReadPaths = new Set(['/in-kind/balances', '/in-kind/roster']);

export function canAccessPaymentRoute({ role, method, path, channel }) {
  if (financeRoles.has(role)) return true;
  if (method === 'GET' && storekeeperReadPaths.has(path)) return roleCan(role, 'contributions:view');
  if (method === 'POST' && path === '/' && channel === 'IN_KIND') return roleCan(role, 'contributions:receive');
  return false;
}
