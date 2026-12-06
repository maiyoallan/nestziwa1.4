import { Router } from 'express';
import { z } from 'zod';
import bcrypt from 'bcryptjs';
import { randomBytes } from 'node:crypto';
import { prisma } from '../db.js';
import { modules, STUDENT_CLASSES, STUDENT_SECTIONS } from '../config/modules.js';
import { ADMISSION_NUMBER_FIELD, getAdmissionNumber, nextAdmissionNumber, normalizeAdmissionNumber } from '../utils/admissionNumbers.js';
import { STAFF_NUMBER_FIELD, nextStaffNumber, normalizeStaffNumber } from '../utils/staffNumbers.js';
import { normalizeStudentData, validateStudentData } from '../utils/students.js';
import { ensureSchoolAndChart, postBalancedEntry } from './accounting.js';
import { createHash } from 'node:crypto';
import { createStagedPayment, normalizeChannel } from '../services/paymentService.js';
import { resolveRequestSchool, resolveUserSchoolId, moduleSchoolWhere } from '../utils/schoolScope.js';
import { ACCOUNT_TOKEN_PURPOSE, createAccountToken, sendAccountLink } from '../services/accountLinks.js';
import { academicRecordMatchesAssignments, assignmentMatchesStudent, teacherAssignments, teacherCanReadStudent, teacherCanWriteRecord } from '../utils/academicScope.js';
import { assessmentResultKey, normalizeAssessmentData, validateAssessmentData } from '../utils/academicAssessments.js';
import { integrateNewStudent, resyncStudentAdmission } from '../services/studentIntegration.js';
const router = Router();
const ADMIN_FOLLOWUP_ROLES = ['BURSAR','HEADTEACHER','SYSTEM_ADMIN','DIRECTOR'];
const payloadSchema = z.object({ title: z.string().trim().min(1).max(180), data: z.record(z.string(), z.any()), reason: z.string().trim().min(5).max(500).optional() });
const clean = value => String(value || '').trim();
const normalized = value => clean(value).toLocaleLowerCase().replace(/\s+/g, ' ');
async function schoolClassCatalog(schoolId) {
  const rows = await prisma.moduleRecord.findMany({ where: { schoolId, module: 'classes', deletedAt: null }, select: { data: true } });
  const active = rows.map(row => row.data || {}).filter(data => clean(data.Status).toUpperCase() !== 'INACTIVE');
  const distinct = values => [...new Set(values.map(value => clean(value).toUpperCase()).filter(Boolean))].sort();
  if (!rows.length) return { classes: STUDENT_CLASSES, sections: STUDENT_SECTIONS, streams: [], streamsByClass: {}, configured: false };
  const classes = distinct(active.map(data => data['Class name']));
  const sections = distinct(active.map(data => data.Section));
  const streams = distinct(active.map(data => data.Stream));
  const classSectionKeys = [...new Set(active.map(data => `${clean(data['Class name']).toUpperCase()}|${clean(data.Section).toUpperCase()}`))];
  const streamsByClass = Object.fromEntries(classSectionKeys.map(key => {
    const [className, section] = key.split('|');
    return [key, distinct(active.filter(data => clean(data['Class name']).toUpperCase() === className && clean(data.Section).toUpperCase() === section).map(data => data.Stream))];
  }));
  return { classes, sections, streams, streamsByClass, configured: true };
}
function normalizeClassRegisterData(data = {}) {
  const result = { ...data };
  for (const field of ['Class name', 'Section', 'Stream', 'Academic year', 'Status']) if (typeof result[field] === 'string') result[field] = result[field].trim().toUpperCase();
  return result;
}
function validateClassRegisterData(data = {}) {
  const errors = [];
  if (!clean(data['Class name'])) errors.push('Class name is required.');
  if (!STUDENT_SECTIONS.includes(clean(data.Section).toUpperCase())) errors.push(`Section must be one of: ${STUDENT_SECTIONS.join(', ')}.`);
  if (data.Status && !['ACTIVE', 'INACTIVE'].includes(clean(data.Status).toUpperCase())) errors.push('Class status must be ACTIVE or INACTIVE.');
  if (/^GRADE (10|11|12)$/.test(clean(data['Class name']).toUpperCase()) && clean(data.Section).toUpperCase() !== 'SENIOR SCHOOL') errors.push('Grades 10 to 12 must be registered in Senior School.');
  return errors;
}
function sameClassRegisterKey(left, right) {
  return ['Class name', 'Section', 'Stream', 'Academic year'].every(field => normalized(left?.[field]) === normalized(right?.[field]));
}
function attendanceView(entry) {
  const studentData = entry.student?.data || {};
  const name = studentData['Full name'] || entry.student?.title || '';
  return {
    id: entry.id, module: 'attendance', title: `${entry.status} - ${name}`,
    data: {
      Student: name, 'Student record ID': entry.studentRecordId,
      'Student admission number': studentData['Admission number'] || '',
      Class: entry.className, Section: entry.section || '',
      Date: entry.date.toISOString().slice(0, 10), Status: entry.status, Remarks: entry.remarks || ''
    },
    schoolId: entry.schoolId, createdById: entry.recordedById,
    createdAt: entry.createdAt, updatedAt: entry.updatedAt, deletedAt: entry.archivedAt
  };
}
async function resolveAttendanceStudent(schoolId, data) {
  const identity = clean(data['Student record ID'] || data.Student || data['Student admission number'] || data['Admission number']);
  if (!identity) throw Object.assign(new Error('Choose a student from the assigned school roster.'), { status: 400 });
  const students = await prisma.moduleRecord.findMany({
    where: { schoolId, module: 'students', deletedAt: null },
    select: { id: true, title: true, data: true }
  });
  const identityUpper = identity.toLocaleUpperCase();
  let matches = students.filter(student => student.id === identity || clean(student.data?.['Admission number']).toLocaleUpperCase() === identityUpper);
  if (!matches.length) matches = students.filter(student => normalized(student.data?.['Full name'] || student.title) === normalized(identity) && normalized(student.data?.Class) === normalized(data.Class));
  if (matches.length !== 1) throw Object.assign(new Error(matches.length ? 'This student name matches more than one record. Select the student from the searchable roster.' : 'Select an active student from this school.'), { status: 400 });
  const student = matches[0];
  if (normalized(student.data?.Class) !== normalized(data.Class)) throw Object.assign(new Error('The selected student is not enrolled in this class.'), { status: 400 });
  return student;
}
function parseAttendanceDate(value) {
  const dateText = clean(value);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateText)) return null;
  const date = new Date(`${dateText}T00:00:00.000Z`);
  return Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== dateText ? null : date;
}
const sensitiveStudentField = /medical|health|emergency|allerg|medication|diagnos|disability|guardian|parent|phone|email|address/i;
const sensitiveStudentRoles = new Set(['SYSTEM_OWNER','SYSTEM_ADMIN','HEADTEACHER','ADMISSIONS','DIRECTOR','PARENT','STUDENT']);
function studentRecordForViewer(record, user) {
  if (sensitiveStudentRoles.has(user?.role)) return record;
  return { ...record, data: Object.fromEntries(Object.entries(record.data || {}).filter(([key]) => !sensitiveStudentField.test(key))) };
}
async function createFinancialReviewAlert(record,module,userId,{message,severity='WARNING',failed=false,errorCode=null}) {
  const title=failed?'Financial ledger posting failed':'Financial record needs accounting review';
  await prisma.$transaction(async tx=>{
    await tx.notification.createMany({data:ADMIN_FOLLOWUP_ROLES.map(targetRole=>({schoolId:record.schoolId,targetRole,severity,title,message:`${record.title}: ${message}`,entity:module,entityId:record.id}))});
    await tx.auditLog.create({data:{userId,action:failed?'FINANCIAL_LEDGER_POST_FAILED':'FINANCIAL_RECORD_NEEDS_REVIEW',entity:module,entityId:record.id,details:{severity,errorCode,message}}});
  });
}
async function getStudentAdmissionNumbers(db = prisma, schoolId, excludeId) {
  const rows = await db.moduleRecord.findMany({ where: { module: 'students', schoolId, ...(excludeId ? { id: { not: excludeId } } : {}) }, select: { data: true } });
  return rows.map((row) => getAdmissionNumber(row.data)).filter(Boolean);
}
async function lockAdmissionNumberSequence(tx, schoolId) {
  const lockKey = `nest-ziwa-student-admission-number:${schoolId}`;
  await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${lockKey})::bigint)::text AS locked`;
}
async function autoPostFinanceRecord(record,module,userId){
 if(!['fees','payments','expenses'].includes(module))return null;
 const data=record.data||{},status=String(data.Status||data.Approval||'').toUpperCase();
 if(module==='expenses'&&!['PAID','POSTED'].includes(status))return {posted:false,message:'Expense saved and awaiting approval/payment; it was not posted to the ledger.'};
 if(module==='fees'&&['CANCELLED','WAIVED','REJECTED'].includes(status))return {posted:false,message:'Inactive fee record was saved without a journal posting.'};
 if(['fees','payments'].includes(module)&&!String(data['Student admission number']||data['Admission number']||'').trim())return {posted:false,message:'Add the student admission number before creating a fee or payment ledger entry.'};
 const amount=Number(data['Amount (KES)']??data.Amount);if(!Number.isFinite(amount)||amount<=0)return {posted:false,message:'Record saved, but a positive amount is required before accounting can post it.'};
 const school=record.schoolId?await prisma.school.findFirst({where:{id:record.schoolId,isActive:true}}):null;if(!school)throw Object.assign(new Error('Financial record is not linked to an active school.'),{status:403});await ensureSchoolAndChart(prisma,school);const accounts=await prisma.ledgerAccount.findMany({where:{schoolId:school.id,code:{in:['1000','1010','1020','1100','4000','5000']}}});const byCode=new Map(accounts.map(account=>[account.code,account]));const method=String(data.Method||'').toUpperCase();const cashCode=module==='expenses'?(method.includes('CASH')?'1000':method.includes('PETTY')?'1010':'1020'):(module==='payments'&&method.includes('CASH')?'1000':module==='payments'&&method.includes('PETTY')?'1010':'1020');const cash=byCode.get(cashCode);
 let lines,description;
 if(module==='fees'){description=`Fee charge: ${record.title}`;lines=[{accountId:byCode.get('1100').id,debit:amount},{accountId:byCode.get('4000').id,credit:amount}];}
 else if(module==='payments'){description=`Fee payment: ${record.title}`;lines=[{accountId:cash.id,debit:amount,cashbook:cashCode==='1000'?'MAIN':cashCode==='1010'?'PETTY':'BANK'},{accountId:byCode.get('1100').id,credit:amount}];}
 else{description=`Paid expense: ${record.title}`;lines=[{accountId:byCode.get('5000').id,debit:amount},{accountId:cash.id,credit:amount,cashbook:cashCode==='1000'?'MAIN':cashCode==='1010'?'PETTY':'BANK'}];}
 const dateValue=data.Date||data['Date paid']||data['Payment date'];const transactionDate=dateValue?new Date(dateValue):new Date();
 const entry=await prisma.$transaction(tx=>postBalancedEntry(tx,{school,description,sourceType:`LEGACY_${module.toUpperCase()}`,sourceId:record.id,createdById:userId,transactionDate,lines}));return {posted:true,entryNumber:entry.entryNumber};
}
async function findPostedFinancialJournal(record,module){
 const matches=[{sourceType:`LEGACY_${module.toUpperCase()}`,sourceId:record.id}];
 const bankTransactionId=module==='payments'?record.data?.['Bank transaction id']:null;
 if(bankTransactionId)matches.push({sourceType:'BANK',sourceId:String(bankTransactionId)});
 return prisma.journalEntry.findFirst({where:{schoolId:record.schoolId,OR:matches}});
}
async function findManagedPayment(record,module){
 const paymentId=module==='payments'?record.data?.['Payment transaction id']:null;
 return paymentId?prisma.paymentTransaction.findFirst({where:{id:String(paymentId),schoolId:record.schoolId}}):null;
}

router.get('/admission-number/suggest', async (req, res) => {
  const config = modules.students;
  if (!config.roles.includes(req.user.role)) return res.status(403).json({ message: 'Access denied.' });
  const schoolId = await resolveUserSchoolId(req.user);
  const values = await getStudentAdmissionNumbers(prisma, schoolId);
  res.json({ nextAdmissionNumber: nextAdmissionNumber(values) });
});

router.post('/students/:recordId/student-account', async (req, res) => {
  if (!['SYSTEM_ADMIN','HEADTEACHER'].includes(req.user.role)) return res.status(403).json({ message: 'Only school administrators can create student logins.' });
  const parsed = z.object({ email: z.string().email().transform((value) => value.trim().toLowerCase()) }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: 'Enter a valid student email address.' });
  const schoolId = await resolveUserSchoolId(req.user);
  const record = await prisma.moduleRecord.findFirst({ where: { id: req.params.recordId, module: 'students', schoolId, deletedAt: null } });
  if (!record) return res.status(404).json({ message: 'Student record not found.' });
  const email = parsed.data.email;
  const recordLink = await prisma.studentAccount.findUnique({ where: { recordId: record.id }, include: { user: true } });
  if (recordLink) {
    if (recordLink.user.email === email) return res.json({ email, linked: true, mustChangePassword: recordLink.user.mustChangePassword });
    return res.status(409).json({ message: 'This student record is already linked to another login.' });
  }
  const issued = createAccountToken(24 * 60 * 60 * 1000);
  let activationUser = null;
  const result = await prisma.$transaction(async (tx) => {
    let account = await tx.user.findUnique({ where: { email } });
    if (account && account.role !== 'STUDENT') return { conflict: 'That email belongs to a non-student account.' };
    if (account?.schoolId && account.schoolId !== schoolId) return { conflict: 'That student account belongs to a different school.' };
    if (!account) {
      account = await tx.user.create({
        data: {
          name: String(record.data?.['Full name'] || record.title).toUpperCase(),
          email,
          role: 'STUDENT',
          schoolId,
          passwordHash: await bcrypt.hash(randomBytes(48).toString('base64url'), 12),
          isActive: false,
          mustChangePassword: true
        }
      });
      activationUser = account;
    }
    const existingLink = await tx.studentAccount.findUnique({ where: { userId: account.id } });
    if (existingLink && existingLink.recordId !== record.id) return { conflict: 'This student login is already linked to another student.' };
    if (!existingLink) await tx.studentAccount.create({ data: { userId: account.id, recordId: record.id } });
    await tx.auditLog.create({ data: { userId: req.user.id, action: 'LINK_STUDENT_ACCOUNT', entity: 'students', entityId: record.id } });
    if (activationUser) {
      await tx.passwordResetToken.create({
        data: { userId: activationUser.id, purpose: ACCOUNT_TOKEN_PURPOSE.ACTIVATION, tokenHash: issued.tokenHash, expiresAt: issued.expiresAt }
      });
    }
    return { existingLink, mustChangePassword: account.mustChangePassword, user: account };
  });
  if (result.conflict) return res.status(409).json({ message: result.conflict });
  if (activationUser) {
    try {
      await sendAccountLink({ to: activationUser.email, name: activationUser.name, token: issued.token, purpose: ACCOUNT_TOKEN_PURPOSE.ACTIVATION, expiresAt: issued.expiresAt });
      await prisma.auditLog.create({ data: { userId: req.user.id, action: 'ACCOUNT_ACTIVATION_EMAIL_ACCEPTED', entity: 'User', entityId: activationUser.id } });
    } catch (error) {
      await prisma.$transaction([
        prisma.passwordResetToken.updateMany({ where: { userId: activationUser.id, purpose: ACCOUNT_TOKEN_PURPOSE.ACTIVATION, tokenHash: issued.tokenHash, usedAt: null }, data: { usedAt: new Date() } }),
        prisma.auditLog.create({ data: { userId: req.user.id, action: 'ACCOUNT_ACTIVATION_EMAIL_FAILED', entity: 'User', entityId: activationUser.id, details: { code: error.code || 'SMTP_DELIVERY_FAILED' } } })
      ]);
      return res.status(503).json({ message: 'Student account created inactive, but the activation email was not accepted. Configure email delivery and resend the activation link.' });
    }
  }
  res.status(result.existingLink ? 200 : 201).json({ email, linked: true, mustChangePassword: result.mustChangePassword, ...(activationUser ? { activationEmail: 'accepted' } : {}) });
});

router.post('/students/:recordId/photo', async (req, res) => {
  if (req.user.role === 'BURSAR') return res.status(403).json({ message: 'Bursar student access is read-only.' });
  if (req.user.role === 'TEACHER') return res.status(403).json({ message: 'Teachers cannot change student profile photos.' });
  if (req.user.role === 'STUDENT') {
    const link = await prisma.studentAccount.findUnique({ where: { userId: req.user.id } });
    if (!link || link.recordId !== req.params.recordId) return res.status(403).json({ message: 'You can only upload a photo to your own student record.' });
  } else if (!modules.students.roles.includes(req.user.role)) return res.status(403).json({ message: 'Access denied.' });
  const parsed = z.object({ fileName: z.string().min(1).max(180), mimeType: z.enum(['image/jpeg','image/png','image/webp']), dataBase64: z.string().min(1) }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: 'Upload a PNG, JPG, or WebP student photo.' });
  const schoolWhere = await moduleSchoolWhere(req.user, { id: req.params.recordId, module: 'students', deletedAt: null });
  const record = await prisma.moduleRecord.findFirst({ where: schoolWhere });
  if (!record) return res.status(404).json({ message: 'Student record not found.' });
  const bytes = Buffer.from(parsed.data.dataBase64, 'base64');
  if (!bytes.length || bytes.length > 3 * 1024 * 1024) return res.status(400).json({ message: 'Student photos must be smaller than 3 MB.' });
  const photo = await prisma.$transaction(async (tx) => {
    const saved = await tx.studentPhoto.upsert({
      where: { recordId: record.id },
      create: { recordId: record.id, fileName: parsed.data.fileName.replace(/[\\/]/g, '_'), mimeType: parsed.data.mimeType, data: bytes },
      update: { fileName: parsed.data.fileName.replace(/[\\/]/g, '_'), mimeType: parsed.data.mimeType, data: bytes }
    });
    await tx.auditLog.create({ data: { userId: req.user.id, action: 'UPLOAD_STUDENT_PHOTO', entity: 'students', entityId: record.id, details: { fileName: saved.fileName } } });
    return saved;
  });
  res.json({ photoUrl: `/api/records/students/${record.id}/photo?v=${photo.updatedAt.getTime()}` });
});

router.get('/students/:recordId/photo', async (req, res) => {
  const schoolWhere = await moduleSchoolWhere(req.user, { id: req.params.recordId, module: 'students', deletedAt: null });
  const record = await prisma.moduleRecord.findFirst({ where: schoolWhere, include: { photo: true } });
  if (!record?.photo) return res.status(404).json({ message: 'Student photo not found.' });
  if (req.user.role === 'STUDENT') {
    const link = await prisma.studentAccount.findUnique({ where: { userId: req.user.id } });
    if (!link || link.recordId !== record.id) return res.status(403).json({ message: 'Access denied.' });
  } else if (!modules.students.roles.includes(req.user.role)) return res.status(403).json({ message: 'Access denied.' });
  else if (req.user.role === 'TEACHER' && !await teacherCanReadStudent(req.user, record)) return res.status(403).json({ message: 'This student is outside your assigned classes.' });
  res.type(record.photo.mimeType).set('Cache-Control', 'private, no-store').send(Buffer.from(record.photo.data));
});

const bulkImportSchema = z.object({ records: z.array(z.object({ title: z.string().trim().max(180).optional(), data: z.record(z.string(), z.any()) })).min(1).max(500) });
router.post('/students/import', async (req, res) => {
  const config = modules.students;
  if (!config.roles.includes(req.user.role)) return res.status(403).json({ message: 'Access denied.' });
  if (['BURSAR','TEACHER'].includes(req.user.role)) return res.status(403).json({ message: 'Your role cannot import student records.' });
  const parsed = bulkImportSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: 'Upload between 1 and 500 student rows with the provided template.' });

  const prepared = parsed.data.records.map((record, index) => ({
    rowNumber: index + 2,
    title: (record.title || 'NEW STUDENT').trim().toUpperCase(),
    data: normalizeStudentData(record.data)
  }));
  const schoolId = await resolveUserSchoolId(req.user);
  const rowErrors = prepared.flatMap((record) => validateStudentData(record.data).map((message) => `Row ${record.rowNumber}: ${message}`));
  if (rowErrors.length) return res.status(400).json({ message: rowErrors.slice(0, 12).join(' '), errors: rowErrors });

  const result = await prisma.$transaction(async (tx) => {
    await lockAdmissionNumberSequence(tx, schoolId);
    const values = await getStudentAdmissionNumbers(tx, schoolId);
    const used = new Set(values.map(normalizeAdmissionNumber));
    const assigned = [];
    for (const record of prepared) {
      const provided = getAdmissionNumber(record.data);
      const admissionNumber = provided || nextAdmissionNumber(values);
      const normalized = normalizeAdmissionNumber(admissionNumber);
      if (used.has(normalized)) return { duplicate: true, rowNumber: record.rowNumber, admissionNumber, nextAdmissionNumber: nextAdmissionNumber(values) };
      used.add(normalized);
      values.push(admissionNumber);
      record.data[ADMISSION_NUMBER_FIELD] = admissionNumber;
      const created = await tx.moduleRecord.create({ data: { module: 'students', title: record.title || 'NEW STUDENT', data: record.data, createdById: req.user.id, schoolId } });
      await integrateNewStudent(tx, { schoolId, student: created, userId: req.user.id });
      assigned.push(created);
    }
    await tx.auditLog.createMany({ data: assigned.map((record) => ({ userId: req.user.id, action: 'CREATE', entity: 'students', entityId: record.id })) });
    return { records: assigned };
  });
  if (result.duplicate) return res.status(409).json({ message: `Row ${result.rowNumber}: admission number ${result.admissionNumber} is already in use. The next available number is ${result.nextAdmissionNumber}.`, nextAdmissionNumber: result.nextAdmissionNumber });
  res.status(201).json({ imported: result.records.length, records: result.records });
});

router.get('/:module', async (req, res) => {
  const config = modules[req.params.module];
  if (!config) return res.status(404).json({ message: 'Unknown module.' });
  if (req.user.role === 'STUDENT') {
    const link = await prisma.studentAccount.findUnique({ where: { userId: req.user.id }, include: { record: true } });
    if (!link || !link.record || link.record.deletedAt) return res.status(403).json({ message: 'Your student account is not linked to an active school record. Contact the school office.' });
    if (req.params.module === 'students') return res.json({ module: config, records: [link.record] });
    if (req.params.module === 'examinations') {
      const admissionNumber = normalizeAdmissionNumber(getAdmissionNumber(link.record.data));
      const rows = await prisma.moduleRecord.findMany({ where: { module: 'examinations', schoolId: link.record.schoolId, deletedAt: null }, orderBy: { updatedAt: 'desc' }, take: 500 });
      const records = rows.filter((row) => Object.entries(row.data || {}).some(([key, value]) => /student admission number|admission number/i.test(key) && normalizeAdmissionNumber(value) === admissionNumber));
      return res.json({ module: config, records });
    }
    return res.status(403).json({ message: 'Student accounts can only view their own profile and results.' });
  }
  if (!config.roles.includes(req.user.role)) return res.status(403).json({ message: 'Access denied.' });
  const schoolWhere = await moduleSchoolWhere(req.user, { module: req.params.module, deletedAt: null });
  let rows = await prisma.moduleRecord.findMany({ where: schoolWhere, orderBy: { updatedAt: 'desc' }, take: req.params.module === 'students' ? 2000 : req.params.module === 'examinations' ? 500 : 200, ...(req.params.module === 'students' ? { include: { photo: { select: { updatedAt: true } } } } : {}) });
  if (req.params.module === 'attendance') {
    const schoolId = (await resolveRequestSchool(req)).id;
    const attendance = await prisma.schoolAttendance.findMany({
      where: { schoolId, archivedAt: null }, include: { student: { select: { id: true, title: true, data: true } } },
      orderBy: [{ date: 'desc' }, { createdAt: 'desc' }], take: 2000
    });
    rows = [...attendance.map(attendanceView), ...rows].sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt)).slice(0, 2000);
  }
  if (req.user.role === 'TEACHER') {
    const schoolId = await resolveUserSchoolId(req.user);
    const assignments = await teacherAssignments(req.user, schoolId);
    if (req.params.module === 'students') rows = rows.filter(student => assignments.some(assignment => assignmentMatchesStudent(assignment, student.data)));
    else if (req.params.module === 'academics') rows = rows.filter(record => assignments.some(assignment => assignment.id === record.id));
    else if (req.params.module === 'examinations') rows = rows.filter(record => academicRecordMatchesAssignments(record, assignments, req.user));
    else if (req.params.module === 'attendance') rows = rows.filter(record => assignments.some(assignment => assignmentMatchesStudent(assignment, record.data)));
    else if (req.params.module === 'timetable') rows = rows.filter(record => String(record.data?.Teacher || '').trim().toLowerCase() === String(req.user.name || '').trim().toLowerCase());
  }
  if (req.params.module === 'students') rows = rows.map(record => studentRecordForViewer(record, req.user));
  let moduleConfig = config;
  if (req.params.module === 'students') {
    const schoolId = (await resolveRequestSchool(req)).id;
    let catalog = await schoolClassCatalog(schoolId);
    if (req.user.role === 'TEACHER' && catalog.configured) {
      const assignments = await teacherAssignments(req.user, schoolId);
      const assigned = assignments.map(row => row.data || {});
      const assignedClasses = new Set(assigned.map(data => clean(data.Class || data['Class name']).toUpperCase()).filter(Boolean));
      const classRecords = await prisma.moduleRecord.findMany({ where: { schoolId, module: 'classes', deletedAt: null }, select: { data: true } });
      const eligible = classRecords.map(row => row.data || {}).filter(data => assignedClasses.has(clean(data['Class name']).toUpperCase()));
      catalog = {
        ...catalog,
        classes: [...assignedClasses],
        sections: [...new Set(eligible.map(data => clean(data.Section).toUpperCase()).filter(Boolean))],
        streams: [...new Set(eligible.map(data => clean(data.Stream).toUpperCase()).filter(Boolean))],
      };
    }
    moduleConfig = { ...config, options: { ...config.options, Class: catalog.classes, Section: catalog.sections, Stream: catalog.streams }, ...(catalog.configured ? { selectFields: ['Class', 'Section', 'Stream'] } : {}), fieldHelp: { ...config.fieldHelp, Class: catalog.configured ? 'Choose a class registered and active for this school.' : config.fieldHelp?.Class } };
  } else if (req.params.module === 'examinations') {
    const teacherSchoolIds = req.user.role === 'DIRECTOR'
      ? (await prisma.schoolLink.findMany({ where: { directorId: req.user.id }, select: { schoolId: true } })).map(link => link.schoolId)
      : [req.user.schoolId].filter(Boolean);
    const teachers = await prisma.user.findMany({ where: { schoolId: { in: teacherSchoolIds }, role: 'TEACHER', isActive: true }, select: { name: true }, orderBy: { name: 'asc' }, take: 300 });
    moduleConfig = { ...config, options: { ...config.options, 'Assigned teacher': teachers.map((teacher) => teacher.name) } };
  }
  res.json({ module: moduleConfig, records: rows });
});
router.post('/:module', async (req, res) => {
  const config = modules[req.params.module];
  if (!config) return res.status(404).json({ message: 'Unknown module.' });
  if (!config.roles.includes(req.user.role)) return res.status(403).json({ message: 'Access denied.' });
  if (req.params.module === 'students' && req.user.role === 'BURSAR') return res.status(403).json({ message: 'Bursar student access is read-only.' });
  const parsed = payloadSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: 'A title and record data are required.' });
  let assessmentSchoolId;
  if (req.params.module === 'classes') {
    const classData = normalizeClassRegisterData({ ...parsed.data.data, Status: parsed.data.data.Status || 'ACTIVE' });
    const validationErrors = validateClassRegisterData(classData);
    if (validationErrors.length) return res.status(400).json({ message: validationErrors.join(' ') });
    parsed.data.data = classData;
  }
  if (req.params.module === 'examinations') {
    parsed.data.data = normalizeAssessmentData(parsed.data.data);
    const errors = validateAssessmentData(parsed.data.data, { requireIdentity: true });
    if (errors.length) return res.status(400).json({ message: errors.join(' ') });
    const school = await resolveRequestSchool(req);
    try { await resolveAttendanceStudent(school.id, parsed.data.data); }
    catch (error) { return res.status(error.status || 400).json({ message: error.message || 'Choose an active student in this class and school.' }); }
    assessmentSchoolId = school.id;
  }
  if (req.user.role === 'TEACHER') {
    const schoolId = await resolveUserSchoolId(req.user);
    if (!await teacherCanWriteRecord(req.user, req.params.module, parsed.data.data, schoolId)) return res.status(403).json({ message: 'Teachers may record attendance or assessments only for classes and subjects assigned to them.' });
  }
  if(req.params.module==='payments'){
    const data=parsed.data.data||{};const school=await ensureSchoolAndChart(prisma,await resolveRequestSchool(req));const admission=String(data['Student admission number']||data['Admission number']||'').trim().toUpperCase();const students=await prisma.moduleRecord.findMany({where:{module:'students',schoolId:school.id,deletedAt:null},select:{id:true,data:true}});const student=students.find(item=>String(item.data?.['Admission number']||'').trim().toUpperCase()===admission);if(!student)return res.status(400).json({message:'Choose a student with a registered admission number.'});const method=normalizeChannel(data.Method||data['Payment method']);const reference=String(data['Transaction code']||data.Reference||data['Receipt number']||'').trim();const legacyIdempotency='legacy-'+createHash('sha256').update(JSON.stringify({userId:req.user.id,admission,method,amount:data['Amount (KES)']??data.Amount,reference,date:data.Date||'',title:parsed.data.title})).digest('hex');try{const result=await createStagedPayment({school,userId:req.user.id,recordTitle:parsed.data.title,input:{studentRecordId:student.id,channel:method,transactionCode:reference,amount:Number(data['Amount (KES)']??data.Amount??0),cashAmount:data['Cash amount']!==undefined?Number(data['Cash amount']):undefined,cashbook:'BANK',allocation:String(data['Fee type']||'TUITION').toUpperCase(),item:String(data['In-kind item']||'').toUpperCase().replace(/ /g,'_')||undefined,quantity:data.Quantity?Number(data.Quantity):undefined,unit:data.Unit,unitValue:data['Unit value (KES)']!==undefined?Number(data['Unit value (KES)']):undefined,deliveryReference:data['Delivery note reference'],explanation:data.Explanation||data['Payment explanation'],idempotencyKey:legacyIdempotency}});if(result.conflict)return res.status(409).json({message:'Payment collision detected. It was not posted; check Payment Verification and follow-up alerts.',payment:result.payment,concern:result.concern});const row=await prisma.moduleRecord.findFirst({where:{id:result.payment.paymentRecordId,schoolId:school.id}});return res.status(result.idempotent?200:201).json({record:row,payment:result.payment,accounting:{posted:false,message:'Payment is staged and must be verified before it changes the ledger or student balance.'}});}catch(error){return res.status(error.status||400).json({message:error.message||'Payment could not be staged.'});}
  }
  if (req.params.module === 'attendance') {
    const schoolId = (await resolveRequestSchool(req)).id;
    const date = parseAttendanceDate(parsed.data.data.Date);
    const status = clean(parsed.data.data.Status).toUpperCase();
    if (!date || !['PRESENT','ABSENT','LATE','EXCUSED'].includes(status)) return res.status(400).json({ message: 'Enter a valid attendance date and status.' });
    const student = await resolveAttendanceStudent(schoolId, parsed.data.data);
    if (!await teacherCanWriteRecord(req.user, 'attendance', { ...parsed.data.data, Class: student.data?.Class, Section: student.data?.Section }, schoolId)) return res.status(403).json({ message: 'Teachers may mark attendance only for students in their assigned classes.' });
    try {
      const entry = await prisma.$transaction(async tx => {
        const saved = await tx.schoolAttendance.create({ data: {
          schoolId, studentRecordId: student.id, date, className: String(student.data?.Class || parsed.data.data.Class),
          section: String(student.data?.Section || '') || null, status, remarks: clean(parsed.data.data.Remarks) || null, recordedById: req.user.id
        }, include: { student: { select: { id: true, title: true, data: true } } } });
        await tx.auditLog.create({ data: { schoolId, userId: req.user.id, action: 'RECORD_ATTENDANCE', entity: 'SchoolAttendance', entityId: saved.id, details: { studentRecordId: student.id, date: parsed.data.data.Date, status } } });
        return saved;
      });
      return res.status(201).json({ record: attendanceView(entry), attendance: entry });
    } catch (error) {
      if (error.code === 'P2002') return res.status(409).json({ message: 'Attendance has already been recorded for this student on that date. Edit the existing entry instead.' });
      throw error;
    }
  }
  let row;
  if (req.params.module === 'students') {
    const studentData = normalizeStudentData(parsed.data.data);
    const school = await resolveRequestSchool(req);
    const catalog = await schoolClassCatalog(school.id);
    const validationErrors = validateStudentData(studentData, catalog);
    if (validationErrors.length) return res.status(400).json({ message: validationErrors.join(' ') });
    const title = parsed.data.title.toUpperCase();
  const schoolId = school.id;
  const result = await prisma.$transaction(async (tx) => {
    await lockAdmissionNumberSequence(tx, schoolId);
    const values = await getStudentAdmissionNumbers(tx, schoolId);
      const data = { ...studentData };
      const submitted = getAdmissionNumber(data);
      const admissionNumber = submitted || nextAdmissionNumber(values);
      if (values.some((value) => normalizeAdmissionNumber(value) === normalizeAdmissionNumber(admissionNumber))) {
        return { duplicate: true, nextAdmissionNumber: nextAdmissionNumber(values) };
      }
      data[ADMISSION_NUMBER_FIELD] = admissionNumber;
      const created = await tx.moduleRecord.create({ data: { module: req.params.module, title, data, createdById: req.user.id, schoolId } });
      if (req.params.module === 'students') await integrateNewStudent(tx, { schoolId, student: created, userId: req.user.id });
      await tx.auditLog.create({ data: { userId: req.user.id, action: 'CREATE', entity: req.params.module, entityId: created.id, details:{title:created.title,fields:Object.keys(created.data||{})} } });
      return { row: created };
    });
    if (result.duplicate) return res.status(409).json({ message: `Admission number ${getAdmissionNumber(parsed.data.data)} is already in use. The next available number is ${result.nextAdmissionNumber}.`, nextAdmissionNumber: result.nextAdmissionNumber });
    row = result.row;
  } else {
    const createdResult = await prisma.$transaction(async (tx) => {
      const schoolId = assessmentSchoolId || (await resolveRequestSchool(req)).id;
      let recordPayload = parsed.data;
      if (req.params.module === 'hr') {
        await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${schoolId}), hashtext('staff-number-sequence'))`;
        const existingStaff = await tx.moduleRecord.findMany({ where: { schoolId, module: 'hr' }, select: { data: true } });
        const values = existingStaff.map(record => record.data?.[STAFF_NUMBER_FIELD]).filter(Boolean);
        const submitted = String(parsed.data.data?.[STAFF_NUMBER_FIELD] || '').trim();
        const staffNumber = submitted || nextStaffNumber(values);
        if (values.some(value => normalizeStaffNumber(value) === normalizeStaffNumber(staffNumber))) {
          return { duplicateStaffNumber: true, staffNumber, nextStaffNumber: nextStaffNumber(values) };
        }
        recordPayload = { ...parsed.data, data: { ...(parsed.data.data || {}), [STAFF_NUMBER_FIELD]: staffNumber } };
      }
      if (req.params.module === 'examinations') {
        await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${schoolId}), hashtext('assessment-results'))`;
        const key = assessmentResultKey(parsed.data.data);
        const existingResults = await tx.moduleRecord.findMany({ where: { schoolId, module: 'examinations', deletedAt: null }, select: { data: true } });
        if (existingResults.some(record => assessmentResultKey(record.data || {}) === key)) return { duplicateAssessment: true };
      }
      if (req.params.module === 'classes' && clean(parsed.data.data.Status).toUpperCase() !== 'INACTIVE') {
        await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${schoolId}), hashtext('classes-register'))`;
        const current = await tx.moduleRecord.findMany({ where: { schoolId, module: 'classes', deletedAt: null }, select: { id: true, data: true } });
        if (current.some(record => clean(record.data?.Status).toUpperCase() !== 'INACTIVE' && sameClassRegisterKey(record.data, parsed.data.data))) return { duplicate: true };
      }
      const created = await tx.moduleRecord.create({ data: { module: req.params.module, ...recordPayload, createdById: req.user.id, schoolId } });
      await tx.auditLog.create({ data: { userId: req.user.id, action: 'CREATE', entity: req.params.module, entityId: created.id, details:{title:created.title,fields:Object.keys(created.data||{})} } });
      return { row: created };
    });
    if (createdResult.duplicateStaffNumber) return res.status(409).json({ message: `Staff number ${createdResult.staffNumber} is already in use. The next available number is ${createdResult.nextStaffNumber}.`, nextStaffNumber: createdResult.nextStaffNumber });
    if (createdResult.duplicateAssessment) return res.status(409).json({ message: 'A result already exists for this student, assessment, subject, class, term, and academic year. Edit the existing result instead.' });
    if (createdResult.duplicate) return res.status(409).json({ message: 'An active class with this class, section, stream, and academic year already exists.' });
    row = createdResult.row;
  }
  let accounting=null;
  if(['fees','payments','expenses'].includes(req.params.module)){
    try{accounting=await autoPostFinanceRecord(row,req.params.module,req.user.id);if(accounting&&!accounting.posted)await createFinancialReviewAlert(row,req.params.module,req.user.id,{message:accounting.message});}
    catch(error){accounting={posted:false,message:'Record saved, but ledger posting failed. Administration follow-up is required.'};console.error(JSON.stringify({level:'error',event:'finance_ledger_post_failed',recordId:row.id,module:req.params.module,code:error?.code||null}));await createFinancialReviewAlert(row,req.params.module,req.user.id,{message:accounting.message,severity:'HIGH',failed:true,errorCode:error?.code||'UNKNOWN'});}
  }
  res.status(201).json({ record: row, accounting });
});
router.patch('/:module/:id', async (req, res) => {
  const config = modules[req.params.module];
  if (!config) return res.status(404).json({ message: 'Unknown module.' });
  if (!config.roles.includes(req.user.role)) return res.status(403).json({ message: 'Access denied.' });
  if (req.params.module === 'students' && req.user.role === 'BURSAR') return res.status(403).json({ message: 'Bursar student access is read-only.' });
  const parsed = payloadSchema.partial().safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: 'Invalid record data.' });
  const schoolWhere = await moduleSchoolWhere(req.user, { id: req.params.id, module: req.params.module, deletedAt: null });
  const existing = await prisma.moduleRecord.findFirst({ where: schoolWhere });
  if (!existing && req.params.module === 'attendance') {
    const schoolId = (await resolveRequestSchool(req)).id;
    const attendance = await prisma.schoolAttendance.findFirst({ where: { id: req.params.id, schoolId, archivedAt: null }, include: { student: { select: { id: true, title: true, data: true } } } });
    if (!attendance) return res.status(404).json({ message: 'Record not found.' });
    const merged = { ...attendanceView(attendance).data, ...(parsed.data.data || {}) };
    if (clean(merged['Student record ID']) !== attendance.studentRecordId || normalized(merged.Class) !== normalized(attendance.className)) return res.status(400).json({ message: 'The student and class on an attendance entry are fixed. Archive the entry and record the correct student if it was entered incorrectly.' });
    const date = parseAttendanceDate(merged.Date);
    const status = clean(merged.Status).toUpperCase();
    if (!date || !['PRESENT','ABSENT','LATE','EXCUSED'].includes(status)) return res.status(400).json({ message: 'Enter a valid attendance date and status.' });
    if (!await teacherCanWriteRecord(req.user, 'attendance', { ...merged, Class: attendance.className, Section: attendance.section }, schoolId)) return res.status(403).json({ message: 'Teachers may change attendance only for their assigned classes.' });
    try {
      const updated = await prisma.$transaction(async tx => {
        const saved = await tx.schoolAttendance.update({ where: { id: attendance.id }, data: { date, status, remarks: clean(merged.Remarks) || null }, include: { student: { select: { id: true, title: true, data: true } } } });
        await tx.auditLog.create({ data: { schoolId, userId: req.user.id, action: 'UPDATE_ATTENDANCE', entity: 'SchoolAttendance', entityId: saved.id, details: { date: merged.Date, status } } });
        return saved;
      });
      return res.json({ record: attendanceView(updated) });
    } catch (error) {
      if (error.code === 'P2002') return res.status(409).json({ message: 'Attendance already exists for this student on that date.' });
      throw error;
    }
  }
  if (!existing) return res.status(404).json({ message: 'Record not found.' });
  const changeReason = parsed.data.reason || null;
  const { reason: _changeReason, ...recordUpdate } = parsed.data;
  if (req.params.module === 'examinations') {
    const mergedAssessment = normalizeAssessmentData({ ...(existing.data || {}), ...(parsed.data.data || {}) });
    const errors = validateAssessmentData(mergedAssessment);
    if (errors.length) return res.status(400).json({ message: errors.join(' ') });
    const changedData = Object.keys(parsed.data.data || {}).some(key => JSON.stringify((existing.data || {})[key]) !== JSON.stringify(parsed.data.data[key]));
    const changed = changedData || (parsed.data.title !== undefined && parsed.data.title !== existing.title);
    if (changed && !changeReason) return res.status(400).json({ message: 'Provide a correction reason of at least five characters when changing an assessment result.' });
    const nextKey = assessmentResultKey(mergedAssessment);
    if (nextKey && nextKey !== assessmentResultKey(existing.data || {})) {
      try { await resolveAttendanceStudent(existing.schoolId, mergedAssessment); }
      catch (error) { return res.status(error.status || 400).json({ message: error.message || 'Choose an active student in this class and school.' }); }
    }
    if (parsed.data.data) { parsed.data.data = mergedAssessment; recordUpdate.data = mergedAssessment; }
  }
  if (req.params.module === 'classes' && parsed.data.data) {
    const classData = normalizeClassRegisterData({ ...existing.data, ...parsed.data.data });
    const validationErrors = validateClassRegisterData(classData);
    if (validationErrors.length) return res.status(400).json({ message: validationErrors.join(' ') });
    parsed.data.data = classData;
  }
  if (req.user.role === 'TEACHER') {
    const schoolId = await resolveUserSchoolId(req.user);
    const nextData = { ...(existing.data || {}), ...(parsed.data.data || {}) };
    if (!await teacherCanWriteRecord(req.user, req.params.module, nextData, schoolId)) return res.status(403).json({ message: 'Teachers may change only attendance or assessments for classes and subjects assigned to them.' });
  }
  if (['fees','payments','expenses'].includes(req.params.module)) {
    const managed=await findManagedPayment(existing,req.params.module);if(managed)return res.status(409).json({message:`This payment is managed by verification (${managed.status}). Resolve or verify it in Payment Verification before making a correction.`});
    const posted=await findPostedFinancialJournal(existing,req.params.module);
    if(posted)return res.status(409).json({message:`This transaction is posted as journal ${posted.entryNumber}. Correct it with a reversal in Accounting before changing the source record.`});
  }
  let row;
  if (req.params.module === 'students' && parsed.data.data) {
    const studentData = normalizeStudentData({ ...existing.data, ...parsed.data.data });
    const catalog = await schoolClassCatalog(existing.schoolId);
    const validationOptions = {
      ...catalog,
      classes: [...new Set([...catalog.classes, ...(studentData.Class === existing.data?.Class ? [studentData.Class] : [])])],
      sections: [...new Set([...catalog.sections, ...(studentData.Section === existing.data?.Section ? [studentData.Section] : [])])],
      streams: [...new Set([...catalog.streams, ...(studentData.Stream === existing.data?.Stream && studentData.Stream ? [studentData.Stream] : [])])],
      streamsByClass: { ...catalog.streamsByClass, ...(studentData.Class === existing.data?.Class && studentData.Section === existing.data?.Section && studentData.Stream ? { [`${studentData.Class}|${studentData.Section}`]: [...new Set([...(catalog.streamsByClass?.[`${studentData.Class}|${studentData.Section}`] || []), studentData.Stream])] } : {}) }
    };
    const validationErrors = validateStudentData(studentData, validationOptions);
    if (validationErrors.length) return res.status(400).json({ message: validationErrors.join(' ') });
    const updateData = { ...recordUpdate, ...(parsed.data.title ? { title: parsed.data.title.toUpperCase() } : {}), data: studentData };
    const result = await prisma.$transaction(async (tx) => {
      await lockAdmissionNumberSequence(tx, existing.schoolId);
      const values = await getStudentAdmissionNumbers(tx, existing.schoolId, existing.id);
      const proposed = getAdmissionNumber(studentData);
      const duplicate = proposed && values.some((value) => normalizeAdmissionNumber(value) === normalizeAdmissionNumber(proposed));
      if (duplicate) return { duplicate: true };
      const updated = await tx.moduleRecord.update({ where: { id: existing.id }, data: updateData });
      await integrateNewStudent(tx, { schoolId: existing.schoolId, student: updated, userId: req.user.id });
      await resyncStudentAdmission(tx, { schoolId: existing.schoolId, studentRecordId: existing.id, before: existing.data, after: updated.data, userId: req.user.id });
      await tx.recordHistory.create({ data: { recordId: existing.id, userId: req.user.id, action: 'UPDATE', before: { title: existing.title, data: existing.data }, after: { title: updated.title, data: updated.data }, reason: changeReason } });
      await tx.auditLog.create({ data: { userId: req.user.id, action: 'UPDATE', entity: req.params.module, entityId: updated.id, details:{fields:Object.keys(parsed.data.data||{}),titleChanged:Boolean(parsed.data.title)} } });
      return { row: updated };
    });
    if (result.duplicate) return res.status(409).json({ message: `Admission number ${getAdmissionNumber(parsed.data.data)} is already in use.` });
    row = result.row;
  } else {
    const updateResult = await prisma.$transaction(async (tx) => {
      if (req.params.module === 'examinations') {
        await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${existing.schoolId}), hashtext('assessment-results'))`;
        const key = assessmentResultKey(recordUpdate.data || existing.data || {});
        if (key) {
          const current = await tx.moduleRecord.findMany({ where: { schoolId: existing.schoolId, module: 'examinations', deletedAt: null, id: { not: existing.id } }, select: { data: true } });
          if (current.some(record => assessmentResultKey(record.data || {}) === key)) return { duplicateAssessment: true };
        }
      }
      if (req.params.module === 'classes' && clean(parsed.data.data?.Status ?? existing.data?.Status).toUpperCase() !== 'INACTIVE') {
        await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${existing.schoolId}), hashtext('classes-register'))`;
        const current = await tx.moduleRecord.findMany({ where: { schoolId: existing.schoolId, module: 'classes', deletedAt: null, id: { not: existing.id } }, select: { id: true, data: true } });
        if (current.some(record => clean(record.data?.Status).toUpperCase() !== 'INACTIVE' && sameClassRegisterKey(record.data, parsed.data.data || existing.data))) return { duplicate: true };
      }
      const updated = await tx.moduleRecord.update({ where: { id: existing.id }, data: recordUpdate });
      await tx.recordHistory.create({ data: { recordId: existing.id, userId: req.user.id, action: 'UPDATE', before: { title: existing.title, data: existing.data }, after: { title: updated.title, data: updated.data }, reason: changeReason } });
      await tx.auditLog.create({ data: { userId: req.user.id, action: 'UPDATE', entity: req.params.module, entityId: updated.id, details:{fields:Object.keys(parsed.data.data||{}),titleChanged:Boolean(parsed.data.title)} } });
      return { row: updated };
    });
    if (updateResult.duplicateAssessment) return res.status(409).json({ message: 'A result already exists for this student, assessment, subject, class, term, and academic year. Update the existing result instead.' });
    if (updateResult.duplicate) return res.status(409).json({ message: 'An active class with this class, section, stream, and academic year already exists.' });
    row = updateResult.row;
  }
  let accounting=null;
  if(['fees','payments','expenses'].includes(req.params.module)){
    try{accounting=await autoPostFinanceRecord(row,req.params.module,req.user.id);if(accounting&&!accounting.posted)await createFinancialReviewAlert(row,req.params.module,req.user.id,{message:accounting.message});}
    catch(error){accounting={posted:false,message:'Record saved, but ledger posting failed. Administration follow-up is required.'};console.error(JSON.stringify({level:'error',event:'finance_ledger_post_failed',recordId:row.id,module:req.params.module,code:error?.code||null}));await createFinancialReviewAlert(row,req.params.module,req.user.id,{message:accounting.message,severity:'HIGH',failed:true,errorCode:error?.code||'UNKNOWN'});}
  }
  res.json({ record: row, accounting });
});
router.delete('/:module/:id', async (req, res) => {
  const config = modules[req.params.module];
  if (!config) return res.status(404).json({ message: 'Unknown module.' });
  if (!['SYSTEM_OWNER','SYSTEM_ADMIN','HEADTEACHER'].includes(req.user.role)) return res.status(403).json({ message: 'Only authorized administrators can archive records.' });
  const schoolWhere = await moduleSchoolWhere(req.user, { id: req.params.id, module: req.params.module, deletedAt: null });
  const existing = await prisma.moduleRecord.findFirst({ where: schoolWhere });
  if (!existing && req.params.module === 'attendance') {
    const schoolId = (await resolveRequestSchool(req)).id;
    const entry = await prisma.schoolAttendance.findFirst({ where: { id: req.params.id, schoolId, archivedAt: null } });
    if (!entry) return res.status(404).json({ message: 'Record not found.' });
    const reason = String(req.body?.reason || req.query?.reason || 'Archived by authorized administrator');
    await prisma.$transaction([
      prisma.schoolAttendance.update({ where: { id: entry.id }, data: { archivedAt: new Date(), archivedById: req.user.id, archiveReason: reason } }),
      prisma.auditLog.create({ data: { schoolId, userId: req.user.id, action: 'ARCHIVE_ATTENDANCE', entity: 'SchoolAttendance', entityId: entry.id, details: { reason } } })
    ]);
    return res.json({ message: 'Attendance record archived and retained in history.' });
  }
  if (!existing) return res.status(404).json({ message: 'Record not found.' });
  if (['fees','payments','expenses'].includes(req.params.module)) {
    const managed=await findManagedPayment(existing,req.params.module);if(managed)return res.status(409).json({message:`This payment is managed by verification (${managed.status}) and cannot be deleted here.`});
    const posted=await findPostedFinancialJournal(existing,req.params.module);
    if(posted)return res.status(409).json({message:`This transaction is posted as journal ${posted.entryNumber}. Reverse the journal before attempting a correction.`});
  }
  await prisma.$transaction(async (tx) => {
    await tx.moduleRecord.update({ where: { id: existing.id }, data: { deletedAt: new Date(), deletedById: req.user.id, deleteReason: String(req.body?.reason || req.query?.reason || 'Archived by authorized administrator') } });
    await tx.recordHistory.create({ data: { recordId: existing.id, userId: req.user.id, action: 'ARCHIVE', before: { title: existing.title, data: existing.data }, after: { deletedAt: new Date(), deletedById: req.user.id }, reason: String(req.body?.reason || req.query?.reason || 'Archived by authorized administrator') } });
    await tx.auditLog.create({ data: { userId: req.user.id, action: 'ARCHIVE', entity: req.params.module, entityId: existing.id, details:{title:existing.title,fields:Object.keys(existing.data||{})} } });
  });
  res.json({ message: 'Record archived. It can be restored by an authorized administrator.' });
});
router.post('/:module/:id/restore', async (req, res) => {
  const config = modules[req.params.module];
  if (!config) return res.status(404).json({ message: 'Unknown module.' });
  if (!['SYSTEM_OWNER','SYSTEM_ADMIN','HEADTEACHER'].includes(req.user.role)) return res.status(403).json({ message: 'Only authorized administrators can restore records.' });
  const schoolWhere = await moduleSchoolWhere(req.user, { id: req.params.id, module: req.params.module, deletedAt: { not: null } });
  const existing = await prisma.moduleRecord.findFirst({ where: schoolWhere });
  if (!existing && req.params.module === 'attendance') {
    const schoolId = (await resolveRequestSchool(req)).id;
    const entry = await prisma.schoolAttendance.findFirst({ where: { id: req.params.id, schoolId, archivedAt: { not: null } } });
    if (!entry) return res.status(404).json({ message: 'Archived attendance record not found.' });
    const saved = await prisma.$transaction(async tx => {
      const restoredEntry = await tx.schoolAttendance.update({ where: { id: entry.id }, data: { archivedAt: null, archivedById: null, archiveReason: null }, include: { student: { select: { id: true, title: true, data: true } } } });
      await tx.auditLog.create({ data: { schoolId, userId: req.user.id, action: 'RESTORE_ATTENDANCE', entity: 'SchoolAttendance', entityId: entry.id, details: { reason: String(req.body?.reason || 'Restored by authorized administrator') } } });
      return restoredEntry;
    });
    return res.json({ record: attendanceView(saved), message: 'Attendance record restored.' });
  }
  if (!existing) return res.status(404).json({ message: 'Archived record not found.' });
  const restored = await prisma.$transaction(async tx => {
    const row = await tx.moduleRecord.update({ where: { id: existing.id }, data: { deletedAt: null, deletedById: null, deleteReason: null } });
    await tx.recordHistory.create({ data: { recordId: existing.id, userId: req.user.id, action: 'RESTORE', before: { deletedAt: existing.deletedAt, deletedById: existing.deletedById }, after: { deletedAt: null }, reason: String(req.body?.reason || 'Restored by authorized administrator') } });
    await tx.auditLog.create({ data: { userId: req.user.id, action: 'RESTORE', entity: req.params.module, entityId: existing.id, details: { reason: String(req.body?.reason || 'Restored by authorized administrator') } } });
    return row;
  });
  res.json({ record: restored, message: 'Record restored.' });
});
router.get('/drafts/:module', async (req, res) => {
  if (!modules[req.params.module]) return res.status(404).json({ message: 'Unknown module.' });
  const drafts = await prisma.recordDraft.findMany({
    where: { ownerId: req.user.id, module: req.params.module, status: 'DRAFT', OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] },
    orderBy: { updatedAt: 'desc' },
    take: 100
  });
  res.json({ drafts });
});
router.put('/drafts/:module', async (req, res) => {
  if (!modules[req.params.module]) return res.status(404).json({ message: 'Unknown module.' });
  const parsed = z.object({
    recordId: z.string().nullable().optional(),
    title: z.string().max(180).nullable().optional(),
    data: z.record(z.string(), z.any()),
    status: z.enum(['DRAFT','SAVED','SAVE_FAILED','PENDING_SYNC','SUBMITTED']).default('DRAFT')
  }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: 'A valid record draft is required.' });
  const recordId = parsed.data.recordId || null;
  if (recordId) {
    const ownedWhere = await moduleSchoolWhere(req.user, { id: recordId, module: req.params.module, deletedAt: null });
    const owned = await prisma.moduleRecord.findFirst({ where: ownedWhere });
    if (!owned) return res.status(404).json({ message: 'The source record could not be found.' });
  }
  const existingDraft = await prisma.recordDraft.findFirst({
    where: recordId
      ? { ownerId: req.user.id, module: req.params.module, recordId }
      : { ownerId: req.user.id, module: req.params.module, recordId: null }
  });
  const draft = existingDraft
    ? await prisma.recordDraft.update({
      where: { id: existingDraft.id },
      data: { title: parsed.data.title, data: parsed.data.data, status: parsed.data.status, expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000) }
    })
    : await prisma.recordDraft.create({
      data: {
      ownerId: req.user.id,
      module: req.params.module,
      recordId,
      title: parsed.data.title,
      data: parsed.data.data,
      status: parsed.data.status,
      expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000)
      }
    });
  res.status(200).json({ draft, savedAt: draft.updatedAt });
});
export default router;
