import { Router } from 'express';
import { z } from 'zod';
import bcrypt from 'bcryptjs';
import { randomBytes } from 'node:crypto';
import { prisma } from '../db.js';
import { modules } from '../config/modules.js';
import { ADMISSION_NUMBER_FIELD, getAdmissionNumber, nextAdmissionNumber, normalizeAdmissionNumber } from '../utils/admissionNumbers.js';
import { normalizeStudentData, validateStudentData } from '../utils/students.js';
import { ensureSchoolAndChart, postBalancedEntry } from './accounting.js';
import { createHash } from 'node:crypto';
import { createStagedPayment, normalizeChannel } from '../services/paymentService.js';
import { resolveRequestSchool, resolveUserSchoolId, moduleSchoolWhere } from '../utils/schoolScope.js';
import { ACCOUNT_TOKEN_PURPOSE, createAccountToken, sendAccountLink } from '../services/accountLinks.js';
const router = Router();
const ADMIN_FOLLOWUP_ROLES = ['BURSAR','HEADTEACHER','SYSTEM_ADMIN','DIRECTOR'];
const payloadSchema = z.object({ title: z.string().trim().min(1).max(180), data: z.record(z.string(), z.any()) });
async function createFinancialReviewAlert(record,module,userId,{message,severity='WARNING',failed=false,errorCode=null}) {
  const title=failed?'Financial ledger posting failed':'Financial record needs accounting review';
  await prisma.$transaction(async tx=>{
    await tx.notification.createMany({data:ADMIN_FOLLOWUP_ROLES.map(targetRole=>({schoolId:record.schoolId,targetRole,severity,title,message:`${record.title}: ${message}`,entity:module,entityId:record.id}))});
    await tx.auditLog.create({data:{userId,action:failed?'FINANCIAL_LEDGER_POST_FAILED':'FINANCIAL_RECORD_NEEDS_REVIEW',entity:module,entityId:record.id,details:{severity,errorCode,message}}});
  });
}
async function getStudentAdmissionNumbers(db = prisma, schoolId, excludeId) {
  const rows = await db.moduleRecord.findMany({ where: { module: 'students', schoolId, deletedAt: null, ...(excludeId ? { id: { not: excludeId } } : {}) }, select: { data: true } });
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
  res.type(record.photo.mimeType).set('Cache-Control', 'private, no-store').send(Buffer.from(record.photo.data));
});

const bulkImportSchema = z.object({ records: z.array(z.object({ title: z.string().trim().max(180).optional(), data: z.record(z.string(), z.any()) })).min(1).max(500) });
router.post('/students/import', async (req, res) => {
  const config = modules.students;
  if (!config.roles.includes(req.user.role)) return res.status(403).json({ message: 'Access denied.' });
  if (req.user.role === 'BURSAR') return res.status(403).json({ message: 'Bursar student access is read-only.' });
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
  const rows = await prisma.moduleRecord.findMany({ where: schoolWhere, orderBy: { updatedAt: 'desc' }, take: req.params.module === 'students' ? 2000 : req.params.module === 'examinations' ? 500 : 200, ...(req.params.module === 'students' ? { include: { photo: { select: { updatedAt: true } } } } : {}) });
  let moduleConfig = config;
  if (req.params.module === 'examinations') {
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
  if(req.params.module==='payments'){
    const data=parsed.data.data||{};const school=await ensureSchoolAndChart(prisma,await resolveRequestSchool(req));const admission=String(data['Student admission number']||data['Admission number']||'').trim().toUpperCase();const students=await prisma.moduleRecord.findMany({where:{module:'students',schoolId:school.id,deletedAt:null},select:{id:true,data:true}});const student=students.find(item=>String(item.data?.['Admission number']||'').trim().toUpperCase()===admission);if(!student)return res.status(400).json({message:'Choose a student with a registered admission number.'});const method=normalizeChannel(data.Method||data['Payment method']);const reference=String(data['Transaction code']||data.Reference||data['Receipt number']||'').trim();const legacyIdempotency='legacy-'+createHash('sha256').update(JSON.stringify({userId:req.user.id,admission,method,amount:data['Amount (KES)']??data.Amount,reference,date:data.Date||'',title:parsed.data.title})).digest('hex');try{const result=await createStagedPayment({school,userId:req.user.id,recordTitle:parsed.data.title,input:{studentRecordId:student.id,channel:method,transactionCode:reference,amount:Number(data['Amount (KES)']??data.Amount??0),cashAmount:data['Cash amount']!==undefined?Number(data['Cash amount']):undefined,cashbook:'BANK',allocation:String(data['Fee type']||'TUITION').toUpperCase(),item:String(data['In-kind item']||'').toUpperCase().replace(/ /g,'_')||undefined,quantity:data.Quantity?Number(data.Quantity):undefined,unit:data.Unit,unitValue:data['Unit value (KES)']!==undefined?Number(data['Unit value (KES)']):undefined,deliveryReference:data['Delivery note reference'],explanation:data.Explanation||data['Payment explanation'],idempotencyKey:legacyIdempotency}});if(result.conflict)return res.status(409).json({message:'Payment collision detected. It was not posted; check Payment Verification and follow-up alerts.',payment:result.payment,concern:result.concern});const row=await prisma.moduleRecord.findFirst({where:{id:result.payment.paymentRecordId,schoolId:school.id}});return res.status(result.idempotent?200:201).json({record:row,payment:result.payment,accounting:{posted:false,message:'Payment is staged and must be verified before it changes the ledger or student balance.'}});}catch(error){return res.status(error.status||400).json({message:error.message||'Payment could not be staged.'});}
  }
  let row;
  if (req.params.module === 'students') {
    const studentData = normalizeStudentData(parsed.data.data);
    const validationErrors = validateStudentData(studentData);
    if (validationErrors.length) return res.status(400).json({ message: validationErrors.join(' ') });
    const title = parsed.data.title.toUpperCase();
  const schoolId = await resolveUserSchoolId(req.user);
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
      await tx.auditLog.create({ data: { userId: req.user.id, action: 'CREATE', entity: req.params.module, entityId: created.id, details:{title:created.title,fields:Object.keys(created.data||{})} } });
      return { row: created };
    });
    if (result.duplicate) return res.status(409).json({ message: `Admission number ${getAdmissionNumber(parsed.data.data)} is already in use. The next available number is ${result.nextAdmissionNumber}.`, nextAdmissionNumber: result.nextAdmissionNumber });
    row = result.row;
  } else {
    row = await prisma.$transaction(async (tx) => {
      const schoolId = await resolveUserSchoolId(req.user);
      const created = await tx.moduleRecord.create({ data: { module: req.params.module, ...parsed.data, createdById: req.user.id, schoolId } });
      await tx.auditLog.create({ data: { userId: req.user.id, action: 'CREATE', entity: req.params.module, entityId: created.id, details:{title:created.title,fields:Object.keys(created.data||{})} } });
      return created;
    });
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
  if (!existing) return res.status(404).json({ message: 'Record not found.' });
  if (['fees','payments','expenses'].includes(req.params.module)) {
    const managed=await findManagedPayment(existing,req.params.module);if(managed)return res.status(409).json({message:`This payment is managed by verification (${managed.status}). Resolve or verify it in Payment Verification before making a correction.`});
    const posted=await findPostedFinancialJournal(existing,req.params.module);
    if(posted)return res.status(409).json({message:`This transaction is posted as journal ${posted.entryNumber}. Correct it with a reversal in Accounting before changing the source record.`});
  }
  let row;
  if (req.params.module === 'students' && parsed.data.data) {
    const studentData = normalizeStudentData({ ...existing.data, ...parsed.data.data });
    const validationErrors = validateStudentData(studentData);
    if (validationErrors.length) return res.status(400).json({ message: validationErrors.join(' ') });
    const updateData = { ...parsed.data, ...(parsed.data.title ? { title: parsed.data.title.toUpperCase() } : {}), data: studentData };
    const result = await prisma.$transaction(async (tx) => {
      await lockAdmissionNumberSequence(tx, existing.schoolId);
      const values = await getStudentAdmissionNumbers(tx, existing.schoolId, existing.id);
      const proposed = getAdmissionNumber(studentData);
      const duplicate = proposed && values.some((value) => normalizeAdmissionNumber(value) === normalizeAdmissionNumber(proposed));
      if (duplicate) return { duplicate: true };
      const updated = await tx.moduleRecord.update({ where: { id: existing.id }, data: updateData });
      await tx.recordHistory.create({ data: { recordId: existing.id, userId: req.user.id, action: 'UPDATE', before: { title: existing.title, data: existing.data }, after: { title: updated.title, data: updated.data }, reason: parsed.data.reason || null } });
      await tx.auditLog.create({ data: { userId: req.user.id, action: 'UPDATE', entity: req.params.module, entityId: updated.id, details:{fields:Object.keys(parsed.data.data||{}),titleChanged:Boolean(parsed.data.title)} } });
      return { row: updated };
    });
    if (result.duplicate) return res.status(409).json({ message: `Admission number ${getAdmissionNumber(parsed.data.data)} is already in use.` });
    row = result.row;
  } else {
    row = await prisma.$transaction(async (tx) => {
      const updated = await tx.moduleRecord.update({ where: { id: existing.id }, data: parsed.data });
      await tx.recordHistory.create({ data: { recordId: existing.id, userId: req.user.id, action: 'UPDATE', before: { title: existing.title, data: existing.data }, after: { title: updated.title, data: updated.data }, reason: parsed.data.reason || null } });
      await tx.auditLog.create({ data: { userId: req.user.id, action: 'UPDATE', entity: req.params.module, entityId: updated.id, details:{fields:Object.keys(parsed.data.data||{}),titleChanged:Boolean(parsed.data.title)} } });
      return updated;
    });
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
