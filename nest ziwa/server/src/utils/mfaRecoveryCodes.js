import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

export function createMfaRecoveryCodes(count = 10) {
  const codes = Array.from({ length: count }, () => randomBytes(16).toString('hex').toUpperCase().match(/.{4}/g).join('-'));
  return { codes, hashes: codes.map(hashMfaRecoveryCode) };
}

export function hashMfaRecoveryCode(code) {
  const normalized = String(code || '').replace(/[\s-]/g, '').toUpperCase();
  return createHash('sha256').update(normalized).digest('hex');
}

export function consumeMfaRecoveryCode(hashes, code) {
  const normalized = String(code || '').replace(/[\s-]/g, '').toUpperCase();
  if (!/^[A-F0-9]{32}$/.test(normalized) || !Array.isArray(hashes)) return { valid: false, remaining: hashes };
  const candidate = Buffer.from(hashMfaRecoveryCode(normalized), 'hex');
  const index = hashes.findIndex(hash => {
    if (typeof hash !== 'string' || !/^[a-f0-9]{64}$/i.test(hash)) return false;
    return timingSafeEqual(candidate, Buffer.from(hash, 'hex'));
  });
  if (index < 0) return { valid: false, remaining: hashes };
  return { valid: true, remaining: hashes.filter((_, current) => current !== index) };
}
