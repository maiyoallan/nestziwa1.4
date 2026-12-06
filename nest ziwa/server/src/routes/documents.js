import { Router } from 'express';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { prisma } from '../db.js';
import { resolveRequestSchool } from '../utils/schoolScope.js';
import { MAX_STUDENT_DOCUMENT_BYTES, STUDENT_DOCUMENT_CATEGORIES, validateStudentDocumentUpload } from '../utils/studentDocuments.js';

const router = Router();
const accessRoles = ['SYSTEM_OWNER','SYSTEM_ADMIN','HEADTEACHER','ADMISSIONS'];
const portalRoles = ['PARENT','STUDENT'];
const reviewerRoles = ['SYSTEM_OWNER','SYSTEM_ADMIN','HEADTEACHER'];
const safeMetadata = row => {
  const { data: _data, relatedRecord, ...metadata } = row;
  return { ...metadata, ...(relatedRecord ? { record: { id: relatedRecord.id, type: relatedRecord.module === 'hr' ? 'STAFF' : 'STUDENT', name: relatedRecord.data?.['Full name'] || relatedRecord.title, identifier: relatedRecord.data?.[relatedRecord.module === 'hr' ? 'Staff number' : 'Admission number'] || '' } } : {}) };
};
const scopedFile = (req, id, schoolId) => prisma.studentDocumentFile.findFirst({
  where: { id, schoolId },
  include: { relatedRecord: { select: { id: true, title: true, data: true, module: true, schoolId: true, deletedAt: true } }, uploadedBy: { select: { id: true, name: true } }, reviewedBy: { select: { id: true, name: true } } }
});
function sendAttachment(res, file) {
  const asciiName = file.fileName.replace(/[^A-Za-z0-9._-]/g, '_') || 'student-document';
  res.set({
    'Content-Type': file.mimeType,
    'Content-Disposition': `attachment; filename="${asciiName}"; filename*=UTF-8''${encodeURIComponent(file.fileName)}`,
    'Content-Length': String(file.sizeBytes),
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'private, no-store',
    'Content-Security-Policy': 'sandbox'
  });
  res.send(Buffer.from(file.data));
}
async function canPortalViewStudent(req, student, schoolId) {
  if (!student || student.module !== 'students' || student.schoolId !== schoolId || student.deletedAt) return false;
  if (req.user.role === 'STUDENT') {
    const link = await prisma.studentAccount.findUnique({ where: { userId: req.user.id }, select: { recordId: true } });
    return link?.recordId === student.id;
  }
  if (req.user.role !== 'PARENT' || req.user.schoolId !== schoolId) return false;
  const email = String(req.user.email || '').trim().toLowerCase();
  if (!email) return false;
  const guardians = await prisma.moduleRecord.findMany({ where: { schoolId, module: 'guardians', deletedAt: null }, select: { data: true } });
  const admissions = guardians.filter(row => String(row.data?.Email || '').trim().toLowerCase() === email)
    .flatMap(row => String(row.data?.['Student admission number'] || row.data?.['Admission number'] || '').split(/[,;\s]+/))
    .map(value => value.trim().toUpperCase()).filter(Boolean);
  return admissions.includes(String(student.data?.['Admission number'] || '').trim().toUpperCase());
}

router.use((req, res, next) => {
  if (![...accessRoles,...portalRoles].includes(req.user?.role)) return res.status(403).json({ message: 'Student document access is restricted to authorized school staff and linked families.' });
  next();
});

router.get('/people', async (req, res) => {
  if (!accessRoles.includes(req.user.role)) return res.status(403).json({ message: 'Student and staff roster access is restricted to authorized school staff.' });
  const school = await resolveRequestSchool(req);
  const includeStaff = ['SYSTEM_OWNER','SYSTEM_ADMIN','HEADTEACHER'].includes(req.user.role);
  const records = await prisma.moduleRecord.findMany({
    where: { schoolId: school.id, module: { in: includeStaff ? ['students','hr'] : ['students'] }, deletedAt: null },
    select: { id: true, module: true, title: true, data: true }, orderBy: { updatedAt: 'desc' }, take: 2500
  });
  res.json({ people: records.map(row => ({ id: row.id, recordType: row.module === 'hr' ? 'STAFF' : 'STUDENT', title: row.title, data: row.data })) });
});

router.get('/', async (req, res) => {
  const school = await resolveRequestSchool(req);
  const relatedRecordId = String(req.query.relatedRecordId || req.query.studentRecordId || '').trim();
  const portal = portalRoles.includes(req.user.role);
  if (portal && !relatedRecordId) return res.status(400).json({ message: 'Choose one linked student record to view documents.' });
  let personRecord = null;
  if (relatedRecordId) {
    personRecord = await prisma.moduleRecord.findFirst({ where: { id: relatedRecordId, module: { in: ['students','hr'] }, schoolId: school.id }, select: { id: true, schoolId: true, data: true, module: true, deletedAt: true } });
    if (!personRecord || (portal && !await canPortalViewStudent(req, personRecord, school.id))) return res.status(404).json({ message: 'Record not found or not linked to this account.' });
    if (personRecord.module === 'hr' && !['SYSTEM_OWNER','SYSTEM_ADMIN','HEADTEACHER'].includes(req.user.role)) return res.status(404).json({ message: 'Record not found in this school.' });
    if (personRecord.deletedAt) return res.status(404).json({ message: 'Record not found in this school.' });
  }
  const rows = await prisma.studentDocumentFile.findMany({
    where: { schoolId: school.id, ...(relatedRecordId ? { relatedRecordId } : {}), ...(portal ? { status: 'APPROVED' } : {}), ...(req.user.role === 'ADMISSIONS' ? { relatedRecord: { module: 'students' } } : {}) },
    include: { relatedRecord: { select: { id: true, title: true, data: true, module: true } }, uploadedBy: { select: { id: true, name: true } }, reviewedBy: { select: { id: true, name: true } } },
    orderBy: [{ createdAt: 'desc' }, { version: 'desc' }], take: 500
  });
  res.json({ documents: rows.map(safeMetadata), categories: STUDENT_DOCUMENT_CATEGORIES, maxBytes: MAX_STUDENT_DOCUMENT_BYTES });
});

router.post('/', async (req, res) => {
  if (!accessRoles.includes(req.user.role)) return res.status(403).json({ message: 'Only authorized school staff may upload student documents.' });
  const parsed = z.object({
    relatedRecordId: z.string().trim().min(1).max(100),
    category: z.enum(STUDENT_DOCUMENT_CATEGORIES),
    fileName: z.string().min(1).max(500),
    mimeType: z.string().min(1).max(120),
    base64: z.string().min(1).max(4 * 1024 * 1024),
    documentGroupId: z.string().regex(/^[A-Za-z0-9-]{1,64}$/).optional()
  }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: 'Enter a student, category, filename, and a document no larger than 3 MB.' });
  const content = validateStudentDocumentUpload(parsed.data);
  if (content.error) return res.status(400).json({ message: content.error });
  const school = await resolveRequestSchool(req);
  const person = await prisma.moduleRecord.findFirst({ where: { id: parsed.data.relatedRecordId, module: { in: ['students','hr'] }, schoolId: school.id, deletedAt: null }, select: { id: true, module: true } });
  if (!person) return res.status(404).json({ message: 'Student or staff record not found in this school.' });
  if (person.module === 'hr' && !['SYSTEM_OWNER','SYSTEM_ADMIN','HEADTEACHER'].includes(req.user.role)) return res.status(403).json({ message: 'Only school administrators may attach documents to staff records.' });
  const documentGroupId = parsed.data.documentGroupId || randomUUID();
  const saved = await prisma.$transaction(async tx => {
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${school.id}), hashtext(${documentGroupId}))`;
    const versions = await tx.studentDocumentFile.findMany({ where: { schoolId: school.id, documentGroupId }, orderBy: { version: 'desc' }, take: 1 });
    if (versions.length && versions[0].relatedRecordId !== person.id) throw Object.assign(new Error('A document version group cannot be moved to another person.'), { status: 409 });
    if (versions.length && versions[0].category !== parsed.data.category) throw Object.assign(new Error('A new version must keep the original document category.'), { status: 409 });
    if (versions[0]?.sha256 === content.sha256) throw Object.assign(new Error('This exact file is already recorded as the latest version.'), { status: 409 });
    const version = (versions[0]?.version || 0) + 1;
    const file = await tx.studentDocumentFile.create({ data: {
      schoolId: school.id, relatedRecordId: person.id, documentGroupId, version,
      category: parsed.data.category, fileName: content.fileName, mimeType: content.mimeType,
      sizeBytes: content.sizeBytes, sha256: content.sha256, data: content.bytes,
      status: 'PENDING_REVIEW', uploadedById: req.user.id
    } });
    await tx.auditLog.create({ data: { schoolId: school.id, userId: req.user.id, action: person.module === 'hr' ? 'UPLOAD_STAFF_DOCUMENT' : 'UPLOAD_STUDENT_DOCUMENT', entity: 'StudentDocumentFile', entityId: file.id, details: { relatedRecordId: person.id, recordType: person.module, category: file.category, version, sha256: file.sha256 } } });
    return file;
  });
  res.status(201).json({ document: safeMetadata(saved), message: 'Document uploaded to quarantine for review. Downloads are disabled until an authorized reviewer approves it.' });
});

router.post('/:id/review', async (req, res) => {
  if (!reviewerRoles.includes(req.user.role)) return res.status(403).json({ message: 'Only an administrator or headteacher may review quarantined documents.' });
  const parsed = z.object({ status: z.enum(['APPROVED','REJECTED']), note: z.string().trim().min(5).max(500) }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: 'Choose approve or reject and provide a review note of at least five characters.' });
  const school = await resolveRequestSchool(req);
  const file = await prisma.studentDocumentFile.findFirst({ where: { id: req.params.id, schoolId: school.id } });
  if (!file) return res.status(404).json({ message: 'Document not found.' });
  if (file.status !== 'PENDING_REVIEW') return res.status(409).json({ message: `This document is already ${file.status.toLowerCase()}.` });
  if (file.uploadedById === req.user.id) return res.status(403).json({ message: 'A different authorized staff member must review this upload.' });
  const updated = await prisma.$transaction(async tx => {
    const result = await tx.studentDocumentFile.updateMany({ where: { id: file.id, schoolId: school.id, status: 'PENDING_REVIEW' }, data: { status: parsed.data.status, reviewNote: parsed.data.note, reviewedById: req.user.id, reviewedAt: new Date() } });
    if (result.count !== 1) throw Object.assign(new Error('Another reviewer already processed this document.'), { status: 409 });
    const saved = await tx.studentDocumentFile.findFirst({ where: { id: file.id, schoolId: school.id }, include: { relatedRecord: { select: { id: true, title: true, data: true, module: true } }, uploadedBy: { select: { id: true, name: true } }, reviewedBy: { select: { id: true, name: true } } } });
    await tx.auditLog.create({ data: { schoolId: school.id, userId: req.user.id, action: parsed.data.status === 'APPROVED' ? 'APPROVE_STUDENT_DOCUMENT' : 'REJECT_STUDENT_DOCUMENT', entity: 'StudentDocumentFile', entityId: file.id, details: { version: file.version, sha256: file.sha256, note: parsed.data.note } } });
    return saved;
  });
  res.json({ document: safeMetadata(updated) });
});

router.get('/:id/review-download', async (req, res) => {
  if (!reviewerRoles.includes(req.user.role)) return res.status(403).json({ message: 'Document review access is restricted to administrators and headteachers.' });
  const school = await resolveRequestSchool(req);
  const file = await scopedFile(req, req.params.id, school.id);
  if (!file) return res.status(404).json({ message: 'Document not found.' });
  if (file.status !== 'PENDING_REVIEW') return res.status(409).json({ message: 'Only quarantined documents can be retrieved for review.' });
  await prisma.auditLog.create({ data: { schoolId: school.id, userId: req.user.id, action: 'REVIEW_DOWNLOAD_STUDENT_DOCUMENT', entity: 'StudentDocumentFile', entityId: file.id, details: { version: file.version, sha256: file.sha256 } } });
  sendAttachment(res, file);
});

router.get('/:id/download', async (req, res) => {
  const school = await resolveRequestSchool(req);
  const file = await scopedFile(req, req.params.id, school.id);
  if (!file) return res.status(404).json({ message: 'Document not found.' });
  if (file.relatedRecord.module === 'hr' && !['SYSTEM_OWNER','SYSTEM_ADMIN','HEADTEACHER'].includes(req.user.role)) return res.status(404).json({ message: 'Document not found.' });
  if (file.status !== 'APPROVED') return res.status(403).json({ message: 'This document is quarantined and has not been approved for download.' });
  if (portalRoles.includes(req.user.role) && !await canPortalViewStudent(req, file.relatedRecord, school.id)) return res.status(404).json({ message: 'Document not found or not linked to this account.' });
  await prisma.auditLog.create({ data: { schoolId: school.id, userId: req.user.id, action: 'DOWNLOAD_STUDENT_DOCUMENT', entity: 'StudentDocumentFile', entityId: file.id, details: { version: file.version, sha256: file.sha256 } } });
  sendAttachment(res, file);
});

export default router;
