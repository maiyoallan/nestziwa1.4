import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { prisma } from '../db.js';
import { ACCOUNT_TOKEN_PURPOSE, createAccountToken, sendAccountLink } from '../services/accountLinks.js';
import { activationTargetLimit, adminAccountLinkIpLimit, passwordResetTargetLimit, mfaResetTargetLimit } from '../middleware/accountRateLimits.js';

const router = Router();
const staffRoles = ['SYSTEM_ADMIN','HEADTEACHER','DEPUTY_HEADTEACHER','EXAM_OFFICER','DIRECTOR','BURSAR','HR_OFFICER','TEACHER','ADMISSIONS','STOREKEEPER','TRANSPORT_MANAGER','DRIVER'];
const managers = ['SYSTEM_OWNER','SYSTEM_ADMIN'];

function requireManager(req, res, next) {
  if (!managers.includes(req.user.role)) return res.status(403).json({ message: 'Only system owner or administrator accounts can manage staff logins.' });
  next();
}

async function schoolScope(req) {
  if (req.user.role === 'SYSTEM_OWNER') return {};
  if (!req.user.schoolId) return null;
  const school = await prisma.school.findFirst({ where: { id: req.user.schoolId, isActive: true }, select: { id: true } });
  return school ? { schoolId: school.id } : null;
}

async function findManagedUser(req, id) {
  const scope = await schoolScope(req);
  if (!scope) return null;
  const target = await prisma.user.findFirst({ where: { id, ...scope } });
  if (!target || (req.user.role === 'SYSTEM_ADMIN' && ['SYSTEM_OWNER','SYSTEM_ADMIN'].includes(target.role))) return null;
  return target;
}

async function issueLink(req, user, purpose) {
  const lifetime = purpose === ACCOUNT_TOKEN_PURPOSE.ACTIVATION ? 24 * 60 * 60 * 1000 : 60 * 60 * 1000;
  const issued = createAccountToken(lifetime);
  const created = await prisma.$transaction(async tx => {
    if (purpose === ACCOUNT_TOKEN_PURPOSE.ACTIVATION) {
      const eligible = await tx.user.updateMany({
        where: { id: user.id, isActive: false, mustChangePassword: true },
        data: { isActive: false, mustChangePassword: true }
      });
      if (eligible.count !== 1) {
        throw Object.assign(new Error('This account is not awaiting activation.'), { status: 400, code: 'ACCOUNT_NOT_AWAITING_ACTIVATION' });
      }
    }
    await tx.passwordResetToken.updateMany({ where: { userId: user.id, purpose, usedAt: null }, data: { usedAt: new Date() } });
    const tokenRecord = await tx.passwordResetToken.create({
      data: { userId: user.id, purpose, tokenHash: issued.tokenHash, expiresAt: issued.expiresAt }
    });
    if (purpose === ACCOUNT_TOKEN_PURPOSE.ACTIVATION) {
      await tx.authSession.updateMany({ where: { userId: user.id, revokedAt: null }, data: { revokedAt: new Date() } });
    }
    await tx.auditLog.create({
      data: {
        userId: req.user.id,
        action: purpose === ACCOUNT_TOKEN_PURPOSE.ACTIVATION ? 'ACCOUNT_ACTIVATION_LINK_ISSUED' : 'ADMIN_PASSWORD_RESET_REQUESTED',
        entity: 'User',
        entityId: user.id
      }
    });
    return tokenRecord;
  });
  try {
    await sendAccountLink({ to: user.email, name: user.name, token: issued.token, purpose, expiresAt: issued.expiresAt });
    await prisma.auditLog.create({
      data: {
        userId: req.user.id,
        action: purpose === ACCOUNT_TOKEN_PURPOSE.ACTIVATION ? 'ACCOUNT_ACTIVATION_EMAIL_ACCEPTED' : 'ADMIN_PASSWORD_RESET_EMAIL_ACCEPTED',
        entity: 'User',
        entityId: user.id
      }
    });
    return { accepted: true };
  } catch (error) {
    await prisma.$transaction([
      prisma.passwordResetToken.updateMany({ where: { id: created.id, usedAt: null }, data: { usedAt: new Date() } }),
      prisma.auditLog.create({
        data: {
          userId: req.user.id,
          action: purpose === ACCOUNT_TOKEN_PURPOSE.ACTIVATION ? 'ACCOUNT_ACTIVATION_EMAIL_FAILED' : 'ADMIN_PASSWORD_RESET_EMAIL_FAILED',
          entity: 'User',
          entityId: user.id,
          details: { code: error.code || 'SMTP_DELIVERY_FAILED' }
        }
      })
    ]);
    throw Object.assign(new Error('The account email was not accepted. The account remains unchanged or inactive; correct email configuration and retry.'), { status: 503 });
  }
}

router.get('/teachers', async (req, res) => {
  if (!['SYSTEM_ADMIN','HEADTEACHER','EXAM_OFFICER','TEACHER'].includes(req.user.role)) return res.status(403).json({ message: 'Access denied.' });
  const scope = await schoolScope(req);
  if (!scope) return res.status(403).json({ message: 'Your account is not assigned to an active school.' });
  const teachers = await prisma.user.findMany({ where: { ...scope, role: 'TEACHER', isActive: true }, select: { id: true, name: true }, orderBy: { name: 'asc' }, take: 300 });
  res.json({ teachers });
});

router.get('/', async (req, res) => {
  if (!managers.includes(req.user.role)) return res.status(403).json({ message: 'Only system owner or administrator accounts can manage staff logins.' });
  const scope = await schoolScope(req);
  if (!scope) return res.status(403).json({ message: 'Your account is not assigned to an active school.' });
  const users = await prisma.user.findMany({ where: scope, orderBy: { createdAt: 'desc' }, select: { id: true, name: true, email: true, role: true, schoolId: true, isActive: true, mustChangePassword: true, mfaEnabled: true, createdAt: true } });
  res.json({ users });
});

router.post('/', async (req, res) => {
  if (!managers.includes(req.user.role)) return res.status(403).json({ message: 'Only system owner or administrator accounts can create staff logins.' });
  const parsed = z.object({ name: z.string().trim().min(2).max(120), email: z.string().email().transform(value => value.trim().toLowerCase()), role: z.enum(staffRoles) }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: 'Enter a name, valid email, and staff role.' });
  if (req.user.role === 'SYSTEM_ADMIN' && parsed.data.role === 'SYSTEM_ADMIN') return res.status(403).json({ message: 'Only the system owner can create another system administrator.' });
  let schoolId = req.user.schoolId;
  if (!schoolId && req.user.role === 'SYSTEM_OWNER') {
    const defaultSchool = await prisma.school.findFirst({ where: { code: 'NEST-ZIWA', isActive: true }, select: { id: true } });
    schoolId = defaultSchool?.id;
  }
  const school = schoolId ? await prisma.school.findFirst({ where: { id: schoolId, isActive: true }, select: { id: true } }) : null;
  if (!school) return res.status(403).json({ message: 'A valid school assignment is required to create a staff account.' });
  if (await prisma.user.findUnique({ where: { email: parsed.data.email }, select: { id: true } })) return res.status(409).json({ message: 'An account already uses that email address.' });
  const issued = createAccountToken(24 * 60 * 60 * 1000);
  let user;
  try {
    user = await prisma.$transaction(async tx => {
      const created = await tx.user.create({
        data: {
          ...parsed.data,
          name: parsed.data.name.toUpperCase(),
          schoolId: school.id,
          passwordHash: await bcrypt.hash(randomBytes(48).toString('base64url'), 12),
          isActive: false,
          mustChangePassword: true
        }
      });
      await tx.passwordResetToken.create({
        data: { userId: created.id, purpose: ACCOUNT_TOKEN_PURPOSE.ACTIVATION, tokenHash: issued.tokenHash, expiresAt: issued.expiresAt }
      });
      await tx.auditLog.create({ data: { userId: req.user.id, action: 'CREATE_USER', entity: 'User', entityId: created.id } });
      return created;
    });
  } catch (error) {
    if (error?.code === 'P2002') return res.status(409).json({ message: 'An account already uses that email address.' });
    throw error;
  }
  try {
    await sendAccountLink({ to: user.email, name: user.name, token: issued.token, purpose: ACCOUNT_TOKEN_PURPOSE.ACTIVATION, expiresAt: issued.expiresAt });
    await prisma.auditLog.create({ data: { userId: req.user.id, action: 'ACCOUNT_ACTIVATION_EMAIL_ACCEPTED', entity: 'User', entityId: user.id } });
  } catch (error) {
    await prisma.$transaction([
      prisma.passwordResetToken.updateMany({ where: { userId: user.id, purpose: ACCOUNT_TOKEN_PURPOSE.ACTIVATION, tokenHash: issued.tokenHash, usedAt: null }, data: { usedAt: new Date() } }),
      prisma.auditLog.create({ data: { userId: req.user.id, action: 'ACCOUNT_ACTIVATION_EMAIL_FAILED', entity: 'User', entityId: user.id, details: { code: error.code || 'SMTP_DELIVERY_FAILED' } } })
    ]);
    return res.status(503).json({ message: 'Account created inactive, but the activation email was not accepted. Configure email delivery and resend the activation link.' });
  }
  res.status(201).json({ user: { id: user.id, name: user.name, email: user.email, role: user.role, schoolId: user.schoolId, isActive: false, mustChangePassword: true }, activationEmail: 'accepted' });
});

router.post('/:id/activation-link', requireManager, adminAccountLinkIpLimit, activationTargetLimit, async (req, res) => {
  const user = await findManagedUser(req, req.params.id);
  if (!user) return res.status(404).json({ message: 'Account not found.' });
  if (user.isActive || !user.mustChangePassword) return res.status(400).json({ message: 'This account is not awaiting activation.' });
  const result = await issueLink(req, user, ACCOUNT_TOKEN_PURPOSE.ACTIVATION);
  res.json({ user: { id: user.id, email: user.email }, activationEmail: result.accepted ? 'accepted' : 'failed' });
});

router.patch('/:id/status', async (req, res) => {
  if (!managers.includes(req.user.role)) return res.status(403).json({ message: 'Only system owner or administrator accounts can change account status.' });
  const parsed = z.object({ isActive: z.boolean() }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: 'Choose a valid account status.' });
  const target = await findManagedUser(req, req.params.id);
  if (!target) return res.status(404).json({ message: 'Account not found.' });
  if (target.id === req.user.id) return res.status(400).json({ message: 'You cannot suspend or reactivate your own account.' });
  if (parsed.data.isActive && target.mustChangePassword) return res.status(400).json({ message: 'This account must be activated through its one-time email link.' });
  const updated = await prisma.$transaction(async tx => {
    const account = await tx.user.update({ where: { id: target.id }, data: { isActive: parsed.data.isActive } });
    await tx.authSession.updateMany({ where: { userId: target.id, revokedAt: null }, data: { revokedAt: new Date() } });
    if (!parsed.data.isActive) {
      await tx.passwordResetToken.updateMany({ where: { userId: target.id, usedAt: null }, data: { usedAt: new Date() } });
    }
    await tx.auditLog.create({ data: { userId: req.user.id, action: parsed.data.isActive ? 'REACTIVATE_USER' : 'SUSPEND_USER', entity: 'User', entityId: target.id, details: { targetEmail: target.email } } });
    return account;
  });
  res.json({ user: { id: updated.id, name: updated.name, email: updated.email, role: updated.role, isActive: updated.isActive } });
});

router.post('/:id/password-reset', requireManager, adminAccountLinkIpLimit, passwordResetTargetLimit, async (req, res) => {
  const target = await findManagedUser(req, req.params.id);
  if (!target) return res.status(404).json({ message: 'Account not found.' });
  if (target.id === req.user.id) return res.status(400).json({ message: 'Use the secure password-change workflow for your own account.' });
  if (!target.isActive) return res.status(400).json({ message: 'Reactivate this account before requesting a password reset.' });
  const result = await issueLink(req, target, ACCOUNT_TOKEN_PURPOSE.PASSWORD_RESET);
  res.json({ user: { id: target.id, name: target.name, email: target.email, role: target.role }, resetEmail: result.accepted ? 'accepted' : 'failed' });
});

router.post('/:id/mfa-reset', requireManager, adminAccountLinkIpLimit, mfaResetTargetLimit, async (req, res) => {
  const target = await findManagedUser(req, req.params.id);
  if (!target) return res.status(404).json({ message: 'Account not found.' });
  if (target.id === req.user.id) return res.status(400).json({ message: 'You cannot reset MFA on your own account. Use a saved recovery code or another system administrator.' });
  if (!target.mfaEnabled) return res.status(409).json({ message: 'MFA is not enabled for this account.' });
  const result = await prisma.$transaction(async tx => {
    const updated = await tx.user.update({ where: { id: target.id }, data: { mfaEnabled: false, mfaSecret: null, mfaRecoveryCodes: [] } });
    await tx.authSession.updateMany({ where: { userId: target.id, revokedAt: null }, data: { revokedAt: new Date() } });
    await tx.auditLog.create({ data: { schoolId: target.schoolId, userId: req.user.id, action: 'ADMIN_MFA_RESET', entity: 'User', entityId: target.id, details: { targetEmail: target.email }, ipAddress: req.ip } });
    return updated;
  });
  res.json({ user: { id: result.id, email: result.email, mfaEnabled: result.mfaEnabled }, message: 'MFA enrollment was reset. The staff member must sign in and enroll a new authenticator.' });
});

export default router;
