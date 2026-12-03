import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../db.js';
import { normalizeProfileImage } from '../services/profileImage.js';
import { resolveAssetSchoolId, schoolAssetKey } from '../services/schoolAssets.js';

const router = Router();
const MAX_BYTES = 3 * 1024 * 1024;
const imageSchema = z.object({
  fileName: z.string().trim().min(1).max(180),
  mimeType: z.enum(['image/png','image/jpeg','image/webp']),
  dataBase64: z.string().min(1).max(4 * Math.ceil(MAX_BYTES / 3)).regex(/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/)
});
const profileImageSchema = z.object({
  fileName: z.string().trim().min(1).max(180),
  dataBase64: z.string().min(1).max(4 * Math.ceil(MAX_BYTES / 3)).regex(/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/)
});

async function normalizeAssetImage(parsed, label, res) {
  try {
    return await normalizeProfileImage(Buffer.from(parsed.dataBase64, 'base64'), label);
  } catch (error) {
    if (error?.name !== 'ProfileImageError') throw error;
    res.status(400).json({ message: error.message });
    return null;
  }
}

router.get('/profile', async (req, res) => {
  const user = await prisma.user.findUnique({ where: { id: req.user.id }, select: { id: true, name: true, email: true, role: true, schoolId: true, isActive: true, phone: true, address: true, emergencyContact: true, createdAt: true, updatedAt: true } });
  if (!user) return res.status(404).json({ message: 'Profile not found.' });
  res.json({ user });
});

router.get('/profile-picture', async (req, res) => {
  const asset = await prisma.schoolAsset.findUnique({ where: { key: `profile-picture-${req.user.id}` } });
  if (!asset) return res.status(204).end();
  res.type(asset.mimeType).set('Cache-Control', 'private, no-store').send(Buffer.from(asset.data));
});

router.put('/profile-picture', async (req, res) => {
  const parsed = profileImageSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: 'Upload a PNG, JPG, or WebP profile picture.' });
  let normalized;
  try {
    normalized = await normalizeProfileImage(Buffer.from(parsed.data.dataBase64, 'base64'));
  } catch (error) {
    if (error?.name === 'ProfileImageError') return res.status(400).json({ message: error.message });
    throw error;
  }
  const profilePictureUrl = await prisma.$transaction(async (tx) => {
    const saved = await tx.schoolAsset.upsert({ where: { key: `profile-picture-${req.user.id}` }, create: { key: `profile-picture-${req.user.id}`, fileName: parsed.data.fileName, mimeType: normalized.mimeType, data: normalized.data, createdById: req.user.id }, update: { fileName: parsed.data.fileName, mimeType: normalized.mimeType, data: normalized.data, createdById: req.user.id } });
    const url = `/api/assets/profile-picture?v=${saved.updatedAt.getTime()}`;
    await tx.user.update({ where: { id: req.user.id }, data: { profilePhotoUrl: url } });
    await tx.auditLog.create({ data: { userId: req.user.id, action: 'UPDATE_PROFILE_PICTURE', entity: 'User', entityId: req.user.id, details: { fileName: saved.fileName, mimeType: normalized.mimeType } } });
    return url;
  });
  res.json({ profilePictureUrl });
});

router.delete('/profile-picture', async (req, res) => {
  await prisma.$transaction([
    prisma.schoolAsset.deleteMany({ where: { key: `profile-picture-${req.user.id}` } }),
    prisma.user.update({ where: { id: req.user.id }, data: { profilePhotoUrl: null } }),
    prisma.auditLog.create({ data: { userId: req.user.id, action: 'REMOVE_PROFILE_PICTURE', entity: 'User', entityId: req.user.id } })
  ]);
  res.json({ removed: true });
});

router.get('/personal-theme', async (req, res) => {
  const asset = await prisma.schoolAsset.findUnique({ where: { key: `personal-theme-${req.user.id}` } });
  if (!asset) return res.json({ mode: 'system', colors: null });
  try { res.json(JSON.parse(Buffer.from(asset.data).toString('utf8'))); } catch { res.status(500).json({ message: 'The personal theme could not be loaded.' }); }
});

router.put('/personal-theme', async (req, res) => {
  const parsed = z.object({ mode: z.enum(['system','light','dark','school','custom']), colors: z.object({ green: z.string().regex(/^#[0-9a-fA-F]{6}$/), sky: z.string().regex(/^#[0-9a-fA-F]{6}$/), primary: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(), secondary: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(), accent: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(), background: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional() }).nullable() }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: 'Choose a valid appearance preference.' });
  const data = Buffer.from(JSON.stringify(parsed.data));
  await prisma.$transaction(async (tx) => {
    await tx.schoolAsset.upsert({ where: { key: `personal-theme-${req.user.id}` }, create: { key: `personal-theme-${req.user.id}`, fileName: 'personal-theme.json', mimeType: 'application/json', data, createdById: req.user.id }, update: { fileName: 'personal-theme.json', mimeType: 'application/json', data, createdById: req.user.id } });
    await tx.auditLog.create({ data: { userId: req.user.id, action: 'UPDATE_PERSONAL_THEME', entity: 'User', entityId: req.user.id } });
  });
  res.json(parsed.data);
});

router.get('/theme', async (req, res) => {
  const schoolId = await resolveAssetSchoolId(req.user, req.query.schoolId);
  const asset = await prisma.schoolAsset.findUnique({ where: { key: schoolAssetKey(schoolId, 'theme') } });
  if (!asset) return res.json({ green: '#15803D', sky: '#0284C7' });
  res.set('Cache-Control', 'private, no-store').json(JSON.parse(Buffer.from(asset.data).toString('utf8')));
});

router.put('/theme', async (req, res) => {
  if (!['SYSTEM_ADMIN','HEADTEACHER'].includes(req.user.role)) return res.status(403).json({ message: 'Only school administrators can change website colours.' });
  const parsed = z.object({ green: z.string().regex(/^#[0-9a-fA-F]{6}$/), sky: z.string().regex(/^#[0-9a-fA-F]{6}$/) }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: 'Choose valid green and sky blue colours.' });
  const schoolId = await resolveAssetSchoolId(req.user);
  const key = schoolAssetKey(schoolId, 'theme');
  const data = Buffer.from(JSON.stringify({ green: parsed.data.green, sky: parsed.data.sky }));
  await prisma.$transaction(async (tx) => {
    await tx.schoolAsset.upsert({ where: { key }, create: { key, fileName: 'school-theme.json', mimeType: 'application/json', data, createdById: req.user.id }, update: { fileName: 'school-theme.json', mimeType: 'application/json', data, createdById: req.user.id } });
    await tx.auditLog.create({ data: { userId: req.user.id, action: 'UPDATE', entity: 'School Theme' } });
  });
  res.json({ theme: parsed.data });
});

router.get('/logo', async (req, res) => {
  const schoolId = await resolveAssetSchoolId(req.user, req.query.schoolId);
  const asset = await prisma.schoolAsset.findUnique({ where: { key: schoolAssetKey(schoolId, 'logo') } });
  if (!asset) return res.status(204).end();
  res.type(asset.mimeType).set('Cache-Control', 'private, no-store').send(Buffer.from(asset.data));
});

router.put('/logo', async (req, res) => {
  if (!['SYSTEM_ADMIN','HEADTEACHER'].includes(req.user.role)) return res.status(403).json({ message: 'Only school administrators can change the school logo.' });
  const parsed = imageSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: 'Upload a PNG, JPG, or WebP logo.' });
  const normalized = await normalizeAssetImage(parsed.data, 'school logo', res);
  if (!normalized) return;
  const schoolId = await resolveAssetSchoolId(req.user);
  const key = schoolAssetKey(schoolId, 'logo');
  const asset = await prisma.$transaction(async (tx) => {
    const saved = await tx.schoolAsset.upsert({
      where: { key },
      create: { key, fileName: 'school-logo.webp', mimeType: normalized.mimeType, data: normalized.data, createdById: req.user.id },
      update: { fileName: 'school-logo.webp', mimeType: normalized.mimeType, data: normalized.data, createdById: req.user.id }
    });
    await tx.auditLog.create({ data: { userId: req.user.id, action: 'UPLOAD_SCHOOL_LOGO', entity: 'SchoolAsset', entityId: saved.id, details: { fileName: saved.fileName } } });
    return saved;
  });
  res.json({ logoVersion: asset.updatedAt.getTime() });
});

router.put('/signature', async (req, res) => {
  if (['STUDENT','PARENT'].includes(req.user.role)) return res.status(403).json({ message: 'Access denied.' });
  const parsed = imageSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: 'Upload a PNG, JPG, or WebP signature.' });
  const normalized = await normalizeAssetImage(parsed.data, 'signature', res);
  if (!normalized) return;
  const asset = await prisma.$transaction(async (tx) => {
    const saved = await tx.schoolAsset.upsert({
      where: { key: `signature-${req.user.id}` },
      create: { key: `signature-${req.user.id}`, fileName: 'signature.webp', mimeType: normalized.mimeType, data: normalized.data, createdById: req.user.id },
      update: { fileName: 'signature.webp', mimeType: normalized.mimeType, data: normalized.data, createdById: req.user.id }
    });
    await tx.auditLog.create({ data: { userId: req.user.id, action: 'UPLOAD_SIGNATURE', entity: 'SchoolAsset', entityId: saved.id, details: { fileName: saved.fileName } } });
    return saved;
  });
  res.json({ signatureUrl: `/api/assets/signature?v=${asset.updatedAt.getTime()}` });
});

router.get('/signature', async (req, res) => {
  const asset = await prisma.schoolAsset.findUnique({ where: { key: `signature-${req.user.id}` } });
  if (!asset) return res.status(204).end();
  res.type(asset.mimeType).set('Cache-Control', 'private, no-store').send(Buffer.from(asset.data));
});

router.put('/stamp', async (req, res) => {
  if (!['SYSTEM_ADMIN','HEADTEACHER'].includes(req.user.role)) return res.status(403).json({ message: 'Only school administrators can update the official stamp.' });
  const parsed = imageSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: 'Upload a cleaned PNG, JPG, or WebP stamp.' });
  const normalized = await normalizeAssetImage(parsed.data, 'school stamp', res);
  if (!normalized) return;
  const schoolId = await resolveAssetSchoolId(req.user);
  const key = schoolAssetKey(schoolId, 'stamp');
  const asset = await prisma.$transaction(async (tx) => {
    const saved = await tx.schoolAsset.upsert({
      where: { key },
      create: { key, fileName: 'school-stamp.webp', mimeType: normalized.mimeType, data: normalized.data, createdById: req.user.id },
      update: { fileName: 'school-stamp.webp', mimeType: normalized.mimeType, data: normalized.data, createdById: req.user.id }
    });
    await tx.auditLog.create({ data: { userId: req.user.id, action: 'UPLOAD_SCHOOL_STAMP', entity: 'SchoolAsset', entityId: saved.id, details: { fileName: saved.fileName } } });
    return saved;
  });
  res.json({ stampVersion: asset.updatedAt.getTime() });
});
router.get('/stamp', async (req, res) => {
  if (['STUDENT','PARENT'].includes(req.user.role)) return res.status(403).json({ message: 'Access denied.' });
  const schoolId = await resolveAssetSchoolId(req.user, req.query.schoolId);
  const asset = await prisma.schoolAsset.findUnique({ where: { key: schoolAssetKey(schoolId, 'stamp') } });
  if (!asset) return res.status(204).end();
  res.type(asset.mimeType).set('Cache-Control', 'private, no-store').send(Buffer.from(asset.data));
});

router.get('/whatsapp-settings', async (req, res) => {
  if (['STUDENT','PARENT'].includes(req.user.role)) return res.status(403).json({ message: 'Access denied.' });
  const schoolId = await resolveAssetSchoolId(req.user, req.query.schoolId);
  const asset = await prisma.schoolAsset.findUnique({ where: { key: schoolAssetKey(schoolId, 'whatsapp-settings') } });
  res.json(asset ? JSON.parse(Buffer.from(asset.data).toString('utf8')) : { schoolNumber: '', classInviteLinks: {} });
});
router.put('/whatsapp-settings', async (req, res) => {
  if (!['SYSTEM_ADMIN','HEADTEACHER'].includes(req.user.role)) return res.status(403).json({ message: 'Only school administrators can update WhatsApp contact settings.' });
  const parsed = z.object({
    schoolNumber: z.string().trim().max(32).regex(/^$|^\+?[0-9 ().-]{8,25}$/),
    classInviteLinks: z.record(z.string(), z.string().url()).default({})
  }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: 'Enter a valid WhatsApp number and optional WhatsApp class-group invitation links.' });
  for (const link of Object.values(parsed.data.classInviteLinks)) {
    try {
      const url = new URL(link);
      if (url.origin !== 'https://chat.whatsapp.com' || url.username || url.password) return res.status(400).json({ message: 'Class group links must use https://chat.whatsapp.com/.' });
    } catch {
      return res.status(400).json({ message: 'Enter valid class group links.' });
    }
  }
  const schoolId = await resolveAssetSchoolId(req.user);
  const key = schoolAssetKey(schoolId, 'whatsapp-settings');
  const settings = { schoolNumber: parsed.data.schoolNumber.replace(/[ ().-]/g, ''), classInviteLinks: parsed.data.classInviteLinks };
  await prisma.$transaction(async (tx) => {
    const saved = await tx.schoolAsset.upsert({
      where: { key },
      create: { key, fileName: 'whatsapp-settings.json', mimeType: 'application/json', data: Buffer.from(JSON.stringify(settings)), createdById: req.user.id },
      update: { fileName: 'whatsapp-settings.json', mimeType: 'application/json', data: Buffer.from(JSON.stringify(settings)), createdById: req.user.id }
    });
    await tx.auditLog.create({ data: { userId: req.user.id, action: 'UPDATE_WHATSAPP_SETTINGS', entity: 'SchoolAsset', entityId: saved.id } });
  });
  res.json(settings);
});

export default router;
