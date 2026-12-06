import { roleCan } from '../config/permissions.js';

const financeRoles = new Set(['SYSTEM_ADMIN', 'HEADTEACHER', 'BURSAR', 'DIRECTOR']);
const storekeeperReadPaths = new Set(['/in-kind/balances', '/in-kind/roster']);

export function canAccessPaymentRoute({ role, method, path, channel }) {
  if (financeRoles.has(role)) return true;
  const configuresRequirements = (method === 'POST' && (path === '/in-kind/requirements' || /^\/in-kind\/requirements\/[^/]+\/apply$/.test(path)))
    || (method === 'PATCH' && /^\/in-kind\/requirements\/[^/]+$/.test(path));
  if (configuresRequirements) return roleCan(role, 'contributions:configure');
  if (method === 'GET' && (storekeeperReadPaths.has(path) || path === '/in-kind/requirements')) return roleCan(role, 'contributions:view');
  if (method === 'POST' && path === '/' && channel === 'IN_KIND') return roleCan(role, 'contributions:receive');
  return false;
}
