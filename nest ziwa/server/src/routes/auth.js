import { Router } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { createHash, createHmac, randomBytes, randomUUID } from 'node:crypto';
import { z } from 'zod';
import { prisma } from '../db.js';
import { authenticate } from '../middleware/auth.js';
import { passwordResetAccountLimit } from '../middleware/accountRateLimits.js';
import { ACCOUNT_TOKEN_PURPOSE, createAccountToken, hashAccountToken, sendAccountLink } from '../services/accountLinks.js';
import { isConfiguredFrontendOrigin } from '../services/frontendOrigins.js';
import { consumeMfaRecoveryCode, createMfaRecoveryCodes } from '../utils/mfaRecoveryCodes.js';
const router = Router();
const privilegedRoles = ['SYSTEM_OWNER','SYSTEM_ADMIN','HEADTEACHER','DEPUTY_HEADTEACHER','BURSAR','HR_OFFICER','DIRECTOR'];
function refreshHash(value) {
  return createHash('sha256').update(value).digest('hex');
}
function setRefreshCookie(res, value, expiresAt) {
  const secure = process.env.NODE_ENV === 'production';
  const sameSite = secure ? 'None' : 'Lax';
  res.setHeader('Set-Cookie', `nz_refresh=${encodeURIComponent(value)}; HttpOnly; Path=/api/auth; SameSite=${sameSite}; Expires=${expiresAt.toUTCString()}${secure ? '; Secure' : ''}`);
}
function clearRefreshCookie(res) {
  const secure = process.env.NODE_ENV === 'production';
  const sameSite = secure ? 'None' : 'Lax';
  res.setHeader('Set-Cookie', `nz_refresh=; HttpOnly; Path=/api/auth; SameSite=${sameSite}; Max-Age=0${secure ? '; Secure' : ''}`);
}
function readRefreshCookie(req) {
  const pair = String(req.headers.cookie || '').split(';').map(value => value.trim()).find(value => value.startsWith('nz_refresh='));
  if (!pair) return null;
  try { return decodeURIComponent(pair.slice('nz_refresh='.length)); } catch { return ''; }
}
function safeEmail(value) {
  return String(value || '').trim().toLowerCase();
}
function isStrongPassword(value) {
  return String(value).length >= 12
    && /[a-z]/.test(value)
    && /[A-Z]/.test(value)
    && /\d/.test(value)
    && /[^A-Za-z0-9]/.test(value);
}
function base32Decode(value) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const cleaned = String(value || '').toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = '';
  for (const character of cleaned) bits += alphabet.indexOf(character).toString(2).padStart(5, '0');
  const bytes = [];
  for (let index = 0; index + 8 <= bits.length; index += 8) bytes.push(parseInt(bits.slice(index, index + 8), 2));
  return Buffer.from(bytes);
}
function base32Encode(buffer) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = '';
  for (const byte of buffer) bits += byte.toString(2).padStart(8, '0');
  let output = '';
  for (let index = 0; index < bits.length; index += 5) output += alphabet[parseInt(bits.slice(index, index + 5).padEnd(5, '0'), 2)];
  return output;
}
function verifyTotp(secret, code) {
  if (!secret || !/^\d{6}$/.test(String(code || ''))) return false;
  const counter = Math.floor(Date.now() / 30000);
  for (const offset of [-1, 0, 1]) {
    const buffer = Buffer.alloc(8);
    buffer.writeBigUInt64BE(BigInt(counter + offset));
    const digest = createHmac('sha1', base32Decode(secret)).update(buffer).digest();
    const offsetByte = digest[digest.length - 1] & 15;
    const otp = ((digest.readUInt32BE(offsetByte) & 0x7fffffff) % 1000000).toString().padStart(6, '0');
    if (otp === String(code)) return true;
  }
  return false;
}
async function recordLoginAttempt(email, success, ipAddress, userId = null) {
  await prisma.loginAttempt.create({ data: { email: safeEmail(email), success, ipAddress, userId } });
}
async function createSession(user, req) {
  const accessJti = randomUUID();
  const refreshToken = randomBytes(48).toString('base64url');
  const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
  await prisma.authSession.create({
    data: {
      userId: user.id,
      accessJti,
      refreshHash: refreshHash(refreshToken),
      expiresAt,
      ipAddress: req.ip,
      userAgent: req.get('user-agent') || null
    }
  });
  const token = jwt.sign({ sub: user.id, role: user.role, jti: accessJti }, process.env.JWT_SECRET, { expiresIn: '8h' });
  return { token, refreshToken, expiresAt };
}
router.post('/login', async (req, res) => {
  const parsed = z.object({ email: z.string().email(), password: z.string().min(8), mfaCode: z.string().regex(/^\d{6}$/).optional(), recoveryCode: z.string().max(30).optional() }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: 'Enter a valid email and password.' });
  const email = safeEmail(parsed.data.email);
  const user = await prisma.user.findUnique({ where: { email } });
  if (user?.lockedUntil && user.lockedUntil > new Date()) {
    await recordLoginAttempt(email, false, req.ip, user.id);
    return res.status(423).json({ message: 'This account is temporarily locked after repeated failed sign-in attempts.' });
  }
  if (!user || !user.isActive || !(await bcrypt.compare(parsed.data.password, user.passwordHash))) {
    if (user) {
      const attempts = user.failedLoginAttempts + 1;
      const lock = attempts >= 10 ? { failedLoginAttempts: attempts, lockedUntil: new Date(Date.now() + 15 * 60 * 1000) } : { failedLoginAttempts: attempts };
      await prisma.$transaction([
        prisma.user.update({ where: { id: user.id }, data: lock }),
        prisma.loginAttempt.create({ data: { email, success: false, ipAddress: req.ip, userId: user.id } })
      ]);
    } else {
      await recordLoginAttempt(email, false, req.ip);
    }
    return res.status(401).json({ message: 'Incorrect email or password.' });
  }
  if (privilegedRoles.includes(user.role) && user.mfaEnabled) {
    let factorVerified = verifyTotp(user.mfaSecret, parsed.data.mfaCode);
    if (!factorVerified && parsed.data.recoveryCode) {
      const consumed = await prisma.$transaction(async tx => {
        const rows = await tx.$queryRaw`SELECT "mfaRecoveryCodes" FROM "User" WHERE "id" = ${user.id} FOR UPDATE`;
        if (!rows.length) return false;
        const result = consumeMfaRecoveryCode(rows[0].mfaRecoveryCodes, parsed.data.recoveryCode);
        if (!result.valid) return false;
        await tx.user.update({ where: { id: user.id }, data: { mfaRecoveryCodes: result.remaining } });
        await tx.auditLog.create({ data: { userId: user.id, action: 'MFA_RECOVERY_CODE_USED', entity: 'User', entityId: user.id, ipAddress: req.ip } });
        return true;
      });
      factorVerified = consumed;
    }
    if (!factorVerified) {
      await recordLoginAttempt(email, false, req.ip, user.id);
      return res.status(403).json({ message: 'Enter a valid authenticator code or an unused recovery code.', mfaRequired: true });
    }
  }
  await prisma.$transaction([
    prisma.user.update({ where: { id: user.id }, data: { failedLoginAttempts: 0, lockedUntil: null } }),
    prisma.loginAttempt.create({ data: { email, success: true, ipAddress: req.ip, userId: user.id } })
  ]);
  const session = await createSession(user, req);
  await prisma.auditLog.create({ data: { userId: user.id, action: 'LOGIN', entity: 'User', entityId: user.id, ipAddress: req.ip } });
  setRefreshCookie(res, session.refreshToken, session.expiresAt);
  res.json({
    token: session.token,
    ...(process.env.NODE_ENV !== 'production' ? { refreshToken: session.refreshToken } : {}),
    expiresAt: session.expiresAt,
    user: { id: user.id, name: user.name, email: user.email, role: user.role, mustChangePassword: user.mustChangePassword, mfaEnabled: user.mfaEnabled }
  });
});
router.get('/me', authenticate, (req, res) => res.json({ user: req.user }));
router.post('/logout', authenticate, async (req,res) => {
  await prisma.$transaction([
    prisma.authSession.updateMany({ where: { userId: req.user.id, accessJti: req.user.jti, revokedAt: null }, data: { revokedAt: new Date() } }),
    prisma.auditLog.create({data:{userId:req.user.id,action:'LOGOUT',entity:'User',entityId:req.user.id,ipAddress:req.ip}})
  ]);
  clearRefreshCookie(res);
  res.json({loggedOut:true});
});
router.post('/mfa/setup', authenticate, async (req, res) => {
  if (!privilegedRoles.includes(req.user.role)) return res.status(403).json({ message: 'MFA enrollment is restricted to privileged accounts.' });
  const existing = await prisma.user.findUnique({ where: { id: req.user.id }, select: { mfaEnabled: true } });
  if (existing?.mfaEnabled) return res.status(409).json({ message: 'MFA is already enabled. Use your recovery codes or ask an administrator to reset enrollment before setting up a new authenticator.' });
  const secret = base32Encode(randomBytes(20));
  await prisma.user.update({ where: { id: req.user.id }, data: { mfaSecret: secret, mfaEnabled: false, mfaRecoveryCodes: [] } });
  await prisma.auditLog.create({ data: { userId: req.user.id, action: 'MFA_SETUP_STARTED', entity: 'User', entityId: req.user.id, ipAddress: req.ip } });
  res.json({ secret, issuer: 'Nest Ziwa School Management', accountName: req.user.email });
});
router.post('/mfa/enable', authenticate, async (req, res) => {
  if (!privilegedRoles.includes(req.user.role)) return res.status(403).json({ message: 'MFA enrollment is restricted to privileged accounts.' });
  const parsed = z.object({ code: z.string().regex(/^\d{6}$/) }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: 'Enter a six-digit authenticator code.' });
  const user = await prisma.user.findUnique({ where: { id: req.user.id } });
  if (!user?.mfaSecret || user.mfaEnabled) return res.status(409).json({ message: 'Start a new MFA setup before enabling it.' });
  if (!verifyTotp(user.mfaSecret, parsed.data.code)) return res.status(400).json({ message: 'The authenticator code is incorrect or expired.' });
  const recovery = createMfaRecoveryCodes();
  await prisma.$transaction([
    prisma.user.update({ where: { id: user.id }, data: { mfaEnabled: true, mfaRecoveryCodes: recovery.hashes } }),
    prisma.auditLog.create({ data: { userId: user.id, action: 'MFA_ENABLED', entity: 'User', entityId: user.id, ipAddress: req.ip } })
  ]);
  res.json({ mfaEnabled: true, recoveryCodes: recovery.codes });
});
router.post('/mfa/recovery-codes', authenticate, async (req, res) => {
  if (!privilegedRoles.includes(req.user.role)) return res.status(403).json({ message: 'MFA recovery is restricted to privileged accounts.' });
  const parsed = z.object({ code: z.string().regex(/^\d{6}$/) }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: 'Enter the current six-digit authenticator code to regenerate recovery codes.' });
  const user = await prisma.user.findUnique({ where: { id: req.user.id } });
  if (!user?.mfaEnabled || !verifyTotp(user.mfaSecret, parsed.data.code)) return res.status(403).json({ message: 'A valid current authenticator code is required.' });
  const recovery = createMfaRecoveryCodes();
  await prisma.$transaction([
    prisma.user.update({ where: { id: user.id }, data: { mfaRecoveryCodes: recovery.hashes } }),
    prisma.auditLog.create({ data: { userId: user.id, action: 'MFA_RECOVERY_CODES_REGENERATED', entity: 'User', entityId: user.id, ipAddress: req.ip } })
  ]);
  res.json({ recoveryCodes: recovery.codes });
});
router.post('/refresh', async (req, res) => {
  const parsed = z.object({ refreshToken: z.string().min(20).max(200).optional() }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: 'A valid refresh token is required.' });
  const cookieToken = readRefreshCookie(req);
  const cookieAuthenticated = cookieToken !== null;
  if (cookieAuthenticated && !isConfiguredFrontendOrigin(req.get('origin'))) {
    return res.status(403).json({ message: 'The request origin is not allowed.' });
  }
  const suppliedToken = cookieAuthenticated ? cookieToken : parsed.data.refreshToken;
  if (!suppliedToken) return res.status(401).json({ message: 'Refresh session expired or revoked.' });
  const hash = refreshHash(suppliedToken);
  const session = await prisma.authSession.findUnique({ where: { refreshHash: hash }, include: { user: true } });
  if (!session || session.revokedAt || session.expiresAt <= new Date() || !session.user.isActive) {
    return res.status(401).json({ message: 'Refresh session expired or revoked.' });
  }
  const renewed = await prisma.$transaction(async tx => {
    const now = new Date();
    const claimed = await tx.authSession.updateMany({
      where: { id: session.id, refreshHash: hash, revokedAt: null, expiresAt: { gt: now } },
      data: { revokedAt: now }
    });
    if (claimed.count !== 1) return null;
    const activeUser = await tx.user.findFirst({ where: { id: session.userId, isActive: true } });
    if (!activeUser) return null;
    const accessJti = randomUUID();
    const refreshToken = randomBytes(48).toString('base64url');
    const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
    const replacement = await tx.authSession.create({
      data: {
        userId: session.userId,
        accessJti,
        refreshHash: refreshHash(refreshToken),
        expiresAt,
        replacedById: session.id,
        ipAddress: req.ip,
        userAgent: req.get('user-agent') || null
      }
    });
    await tx.auditLog.create({ data: { userId: activeUser.id, action: 'REFRESH_SESSION', entity: 'AuthSession', entityId: replacement.id, ipAddress: req.ip } });
    return { accessJti, refreshToken, expiresAt, user: activeUser };
  });
  if (!renewed) return res.status(401).json({ message: 'Refresh session expired or revoked.' });
  const token = jwt.sign({ sub: session.userId, role: renewed.user.role, jti: renewed.accessJti }, process.env.JWT_SECRET, { expiresIn: '8h' });
  setRefreshCookie(res, renewed.refreshToken, renewed.expiresAt);
  res.json({
    token,
    ...(process.env.NODE_ENV !== 'production' ? { refreshToken: renewed.refreshToken } : {}),
    expiresAt: renewed.expiresAt,
    user: { id: renewed.user.id, name: renewed.user.name, email: renewed.user.email, role: renewed.user.role, mustChangePassword: renewed.user.mustChangePassword, mfaEnabled: renewed.user.mfaEnabled }
  });
});
router.post('/change-password', authenticate, async (req, res) => {
  const parsed = z.object({ currentPassword: z.string().min(8), newPassword: z.string().min(12).max(100) }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: 'Enter your current password and a strong new password of at least 12 characters.' });
  if (!isStrongPassword(parsed.data.newPassword)) return res.status(400).json({ message: 'Use 12 characters with uppercase, lowercase, a number, and a symbol.' });
  const user = await prisma.user.findUnique({ where: { id: req.user.id } });
  if (!user || !(await bcrypt.compare(parsed.data.currentPassword, user.passwordHash))) return res.status(401).json({ message: 'Current password is incorrect.' });
  if (parsed.data.currentPassword === parsed.data.newPassword) return res.status(400).json({ message: 'Choose a new password that is different from your current one.' });
  const updated = await prisma.$transaction(async tx => {
    const saved = await tx.user.update({ where: { id: user.id }, data: { passwordHash: await bcrypt.hash(parsed.data.newPassword, 12), mustChangePassword: false } });
    await tx.authSession.updateMany({ where: { userId: user.id, accessJti: { not: req.user.jti }, revokedAt: null }, data: { revokedAt: new Date() } });
    await tx.passwordResetToken.updateMany({ where: { userId: user.id, purpose: ACCOUNT_TOKEN_PURPOSE.PASSWORD_RESET, usedAt: null }, data: { usedAt: new Date() } });
    await tx.auditLog.create({ data: { userId: user.id, action: 'CHANGE_PASSWORD', entity: 'User', entityId: user.id } });
    return saved;
  });
  res.json({ user: { id: updated.id, name: updated.name, email: updated.email, role: updated.role, mustChangePassword: false } });
});
router.post('/password-reset/request', passwordResetAccountLimit, async (req, res) => {
  const parsed = z.object({ email: z.string().email() }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: 'Enter a valid account email.' });
  const email = safeEmail(parsed.data.email);
  const user = await prisma.user.findUnique({ where: { email } });
  if (user?.isActive) {
    const issued = createAccountToken(60 * 60 * 1000);
    const tokenRecord = await prisma.$transaction(async tx => {
      await tx.passwordResetToken.updateMany({ where: { userId: user.id, purpose: ACCOUNT_TOKEN_PURPOSE.PASSWORD_RESET, usedAt: null }, data: { usedAt: new Date() } });
      return tx.passwordResetToken.create({ data: { userId: user.id, purpose: ACCOUNT_TOKEN_PURPOSE.PASSWORD_RESET, tokenHash: issued.tokenHash, expiresAt: issued.expiresAt } });
    });
    try {
      await sendAccountLink({ to: user.email, name: user.name, token: issued.token, purpose: ACCOUNT_TOKEN_PURPOSE.PASSWORD_RESET, expiresAt: issued.expiresAt });
      await prisma.auditLog.create({ data: { userId: user.id, action: 'PASSWORD_RESET_EMAIL_ACCEPTED', entity: 'User', entityId: user.id, ipAddress: req.ip } });
    } catch (error) {
      await prisma.$transaction([
        prisma.passwordResetToken.updateMany({ where: { id: tokenRecord.id, usedAt: null }, data: { usedAt: new Date() } }),
        prisma.auditLog.create({ data: { userId: user.id, action: 'PASSWORD_RESET_EMAIL_FAILED', entity: 'User', entityId: user.id, details: { code: error.code || 'SMTP_DELIVERY_FAILED' }, ipAddress: req.ip } })
      ]);
    }
  }
  res.json({ message: 'If the account exists, password reset instructions have been prepared.' });
});
async function completeAccountToken(req, res, purpose) {
  const parsed = z.object({ token: z.string().regex(/^[A-Za-z0-9_-]{43}$/), newPassword: z.string().min(12).max(100) }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: 'Enter a valid link token and strong new password.' });
  if (!isStrongPassword(parsed.data.newPassword)) return res.status(400).json({ message: 'Use 12 characters with uppercase, lowercase, a number, and a symbol.' });
  const tokenHash = hashAccountToken(parsed.data.token);
  const reset = await prisma.passwordResetToken.findUnique({ where: { tokenHash }, include: { user: true } });
  const now = new Date();
  if (!reset || reset.purpose !== purpose || reset.usedAt || reset.expiresAt <= now || !reset.user
    || (purpose === ACCOUNT_TOKEN_PURPOSE.ACTIVATION && (reset.user.isActive || !reset.user.mustChangePassword))) {
    return res.status(400).json({ message: 'This account link is invalid, expired, or already used.' });
  }
  const completed = await prisma.$transaction(async tx => {
    const consumed = await tx.passwordResetToken.updateMany({ where: { id: reset.id, purpose, usedAt: null, expiresAt: { gt: now } }, data: { usedAt: now } });
    if (consumed.count !== 1) return false;
    if (purpose === ACCOUNT_TOKEN_PURPOSE.PASSWORD_RESET && !reset.user.isActive) return false;
    const accountUpdated = await tx.user.updateMany({
      where: {
        id: reset.userId,
        ...(purpose === ACCOUNT_TOKEN_PURPOSE.ACTIVATION
          ? { isActive: false, mustChangePassword: true }
          : { isActive: true })
      },
      data: {
        passwordHash: await bcrypt.hash(parsed.data.newPassword, 12),
        mustChangePassword: false,
        ...(purpose === ACCOUNT_TOKEN_PURPOSE.ACTIVATION ? { isActive: true } : {}),
        failedLoginAttempts: 0,
        lockedUntil: null
      }
    });
    if (accountUpdated.count !== 1) return false;
    await tx.passwordResetToken.updateMany({ where: { userId: reset.userId, purpose, usedAt: null }, data: { usedAt: now } });
    await tx.authSession.updateMany({ where: { userId: reset.userId, revokedAt: null }, data: { revokedAt: now } });
    await tx.auditLog.create({ data: { userId: reset.userId, action: purpose === ACCOUNT_TOKEN_PURPOSE.ACTIVATION ? 'ACCOUNT_ACTIVATED' : 'PASSWORD_RESET_COMPLETED', entity: 'User', entityId: reset.userId, ipAddress: req.ip } });
    return true;
  });
  if (!completed) return res.status(400).json({ message: 'This account link is invalid, expired, or already used.' });
  res.json({ message: purpose === ACCOUNT_TOKEN_PURPOSE.ACTIVATION ? 'Account activated. Sign in with your new password.' : 'Password reset completed. Sign in again.' });
}
router.post('/activation/confirm', async (req, res) => completeAccountToken(req, res, ACCOUNT_TOKEN_PURPOSE.ACTIVATION));
router.post('/password-reset/confirm', async (req, res) => completeAccountToken(req, res, ACCOUNT_TOKEN_PURPOSE.PASSWORD_RESET));
export default router;
