import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../db.js';
import { getImportStudentName, matchImportRow } from '../utils/studentNameMatching.js';
import { resolveUserSchoolId, moduleSchoolWhere } from '../utils/schoolScope.js';
import { materializeRequirementsForStudent } from '../services/contributionRequirements.js';

const router = Router();
const reviewRoles = ['SYSTEM_OWNER','SYSTEM_ADMIN', 'HEADTEACHER','DEPUTY_HEADTEACHER', 'BURSAR'];
const forwardRoles = ['SYSTEM_OWNER','SYSTEM_ADMIN', 'HEADTEACHER','DEPUTY_HEADTEACHER', 'BURSAR'];
const kinds = ['students', 'fees', 'balances'];
const sheetSchema = z.object({
  name: z.string().trim().min(1).max(100),
  rows: z.array(z.array(z.any()).max(200)).max(2001),
  displayRows: z.array(z.array(z.any()).max(200)).max(2001).optional(),
  styles: z.array(z.array(z.any()).max(200)).max(2001).optional(),
  columnWidths: z.array(z.any()).max(200).optional(),
  rowHeights: z.array(z.any()).max(2001).optional(),
  merges: z.array(z.any()).max(2000).optional()
});
const createBatchSchema = z.object({
  fileName: z.string().trim().min(1).max(180),
  fileType: z.enum(['.xlsx', '.xls', '.csv']),
  kind: z.enum(kinds),
  academicYear: z.string().trim().regex(/^(19|20|21|22)\d{2}$/),
  term: z.string().trim().min(1).max(40),
  selectedSheetName: z.string().trim().min(1).max(100),
  sourceFileBase64: z.string().min(1).max(4_194_304),
  sheets: z.array(sheetSchema).min(1).max(20)
});

function isReviewer(req, res, next) {
  if (!reviewRoles.includes(req.user.role)) return res.status(403).json({ message: 'Financial import access denied.' });
  next();
}

function isBursar(req, res, next) {
  if (req.user.role !== 'BURSAR') return res.status(403).json({ message: 'Only a bursar can edit or merge imported financial sheets.' });
  next();
}

function isForwarder(req, res, next) {
  if (!forwardRoles.includes(req.user.role)) return res.status(403).json({ message: 'You do not have permission to forward financial imports.' });
  next();
}

function headersFor(row) {
  const seen = new Map();
  return row.map((value, index) => {
    const base = String(value ?? '').trim() || `Column ${index + 1}`;
    const count = (seen.get(base) || 0) + 1;
    seen.set(base, count);
    return count === 1 ? base : `${base} (${count})`;
  });
}

function valuesFor(headers, row) {
  return Object.fromEntries(headers.map((header, index) => [header, row[index] ?? '']));
}

function withoutFile(batch) {
  const { originalFile, ...publicBatch } = batch;
  return publicBatch;
}

async function findStudents(user) {
  const schoolWhere = await moduleSchoolWhere(user, { module: 'students', deletedAt: null });
  return prisma.moduleRecord.findMany({
    where: schoolWhere,
    select: { id: true, title: true, data: true },
    orderBy: { title: 'asc' },
    take: 5000
  });
}

function classifyRow(values, students) {
  return matchImportRow(values, students);
}

router.use(isReviewer);

router.get('/', async (req, res) => {
  const filters = z.object({
    academicYear: z.string().regex(/^(19|20|21|22)\d{2}$/).optional(),
    term: z.string().trim().min(1).max(40).optional()
  }).safeParse(req.query);
  if (!filters.success) return res.status(400).json({ message: 'Enter a valid academic year and/or term filter.' });
  const schoolWhere = await moduleSchoolWhere(req.user, {});
  const batches = await prisma.importBatch.findMany({
    where: {
      ...(schoolWhere.schoolId ? { schoolId: schoolWhere.schoolId } : {}),
      ...(filters.data.academicYear ? { academicYear: filters.data.academicYear } : {}),
      ...(filters.data.term ? { term: { equals: filters.data.term, mode: 'insensitive' } } : {})
    },
    select: {
      id: true, fileName: true, fileType: true, kind: true, academicYear: true, term: true,
      selectedSheetName: true, createdAt: true, updatedAt: true,
      createdBy: { select: { id: true, name: true, role: true } },
      _count: { select: { rows: true, forwards: true } }
    },
    orderBy: { createdAt: 'desc' },
    take: 200
  });
  res.json({ batches });
});

router.get('/students', async (req, res) => {
  const students = await findStudents(req.user);
  res.json({
    students: students.map(student => ({
      id: student.id,
      name: String(student.data?.['Full name'] || student.data?.['Student name'] || student.title || ''),
      admissionNumber: String(student.data?.['Admission number'] || '')
    }))
  });
});

router.get('/recipients', async (req, res) => {
  const schoolWhere = await moduleSchoolWhere(req.user, {});
  const users = await prisma.user.findMany({
    where: { isActive: true, role: { in: forwardRoles }, ...(schoolWhere.schoolId ? { schoolId: schoolWhere.schoolId } : {}) },
    select: { id: true, name: true, role: true, email: true },
    orderBy: [{ role: 'asc' }, { name: 'asc' }]
  });
  res.json({ users });
});

router.post('/', isBursar, async (req, res) => {
  const parsed = createBatchSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: 'Provide a supported workbook, academic year, term, and at least one sheet.' });
  const input = parsed.data;
  const sourceFile = Buffer.from(input.sourceFileBase64, 'base64');
  if (!sourceFile.length || sourceFile.length > 3 * 1024 * 1024) return res.status(413).json({ message: 'Excel uploads must be 3 MB or smaller.' });
  const excelZip = sourceFile.length >= 4 && sourceFile.subarray(0, 4).equals(Buffer.from([0x50,0x4b,0x03,0x04]));
  const excelOld = sourceFile.length >= 8 && sourceFile.subarray(0, 8).equals(Buffer.from([0xd0,0xcf,0x11,0xe0,0xa1,0xb1,0x1a,0xe1]));
  const csvText = input.fileType === '.csv' && sourceFile.toString('utf8').length > 0;
  if ((input.fileType === '.xlsx' && !excelZip) || (input.fileType === '.xls' && !excelOld) || (input.fileType === '.csv' && !csvText)) {
    return res.status(400).json({ message: 'The file content does not match the declared Excel or CSV format.' });
  }
  if (!input.sheets.some(sheet => sheet.name === input.selectedSheetName)) return res.status(400).json({ message: 'Select a sheet included in the uploaded workbook.' });
  const totalRows = input.sheets.reduce((total, sheet) => total + sheet.rows.length, 0);
  if (totalRows > 2000) return res.status(400).json({ message: 'A workbook can contain up to 2,000 rows across its sheets.' });
  const totalCells = input.sheets.reduce((total, sheet) => total + sheet.rows.reduce((count, row) => count + row.length, 0), 0);
  if (totalCells > 100_000) return res.status(400).json({ message: 'A workbook can contain up to 100,000 cells across its sheets.' });
  const schoolId = await resolveUserSchoolId(req.user);
  const students = await findStudents(req.user);
  const batch = await prisma.$transaction(async tx => {
    const created = await tx.importBatch.create({
      data: {
        fileName: input.fileName,
        fileType: input.fileType,
        kind: input.kind,
        academicYear: input.academicYear,
        term: input.term,
        selectedSheetName: input.selectedSheetName,
        sheets: input.sheets,
        originalFile: sourceFile,
        schoolId,
        createdById: req.user.id
      }
    });
    const rows = [];
    for (const sheet of input.sheets) {
      if (!sheet.rows.length) continue;
      const headers = headersFor(sheet.rows[0]);
      for (let rowIndex = 1; rowIndex < sheet.rows.length; rowIndex++) {
        const values = valuesFor(headers, sheet.rows[rowIndex]);
        if (!Object.values(values).some(value => String(value ?? '').trim())) continue;
        const match = sheet.name === input.selectedSheetName
          ? classifyRow(values, students)
          : { status: 'UNMATCHED', matchedStudentId: null, candidates: [] };
        rows.push({
          batchId: created.id,
          sheetName: sheet.name,
          rowIndex,
          headers,
          originalValues: values,
          values,
          matchStatus: match.status,
          matchCandidates: match.candidates,
          matchedStudentId: match.matchedStudentId
        });
      }
    }
    if (rows.length) await tx.importRow.createMany({ data: rows });
    await tx.auditLog.create({
      data: {
        userId: req.user.id, action: 'CREATE_IMPORT_BATCH', entity: 'ImportBatch', entityId: created.id,
        details: { fileName: created.fileName, kind: created.kind, academicYear: created.academicYear, term: created.term, rows: rows.length }
      }
    });
    return { ...created, rowsCreated: rows.length };
  });
  res.status(201).json({ batch: withoutFile(batch) });
});

router.get('/:id/original', async (req, res) => {
  const schoolWhere = await moduleSchoolWhere(req.user, {});
  const batch = await prisma.importBatch.findFirst({ where: { id: req.params.id, ...(schoolWhere.schoolId ? { schoolId: schoolWhere.schoolId } : {}) }, select: { fileName: true, fileType: true, originalFile: true } });
  if (!batch) return res.status(404).json({ message: 'Import batch not found.' });
  const mimeTypes = { '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', '.xls': 'application/vnd.ms-excel', '.csv': 'text/csv' };
  const safeName = batch.fileName.replace(/["\\/\r\n]/g, '_');
  res.type(mimeTypes[batch.fileType]).set('Content-Disposition', `attachment; filename="${safeName}"`).send(Buffer.from(batch.originalFile));
});

router.get('/:id', async (req, res) => {
  const schoolWhere = await moduleSchoolWhere(req.user, {});
  const batch = await prisma.importBatch.findFirst({
    where: { id: req.params.id, ...(schoolWhere.schoolId ? { schoolId: schoolWhere.schoolId } : {}) },
    include: {
      rows: { orderBy: [{ sheetName: 'asc' }, { rowIndex: 'asc' }] },
      createdBy: { select: { id: true, name: true, role: true } },
      forwards: { include: { sender: { select: { id: true, name: true, role: true } }, recipient: { select: { id: true, name: true, role: true } } }, orderBy: { sentAt: 'desc' } }
    }
  });
  if (!batch) return res.status(404).json({ message: 'Import batch not found.' });
  res.json({ batch: withoutFile(batch) });
});

router.patch('/:id/rows/:rowId', isBursar, async (req, res) => {
  const parsed = z.object({
    values: z.record(z.string(), z.any()),
    matchedStudentId: z.string().nullable().optional()
  }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: 'Provide valid row values and an optional confirmed student.' });
  const schoolWhere = await moduleSchoolWhere(req.user, {});
  const row = await prisma.importRow.findFirst({ where: { id: req.params.rowId, batchId: req.params.id, ...(schoolWhere.schoolId ? { batch: { schoolId: schoolWhere.schoolId } } : {}) }, include: { batch: true } });
  if (!row) return res.status(404).json({ message: 'Imported row not found.' });
  if (row.mergedAt) return res.status(409).json({ message: 'A merged row is locked to preserve its audit history.' });
  let match;
  if (Object.prototype.hasOwnProperty.call(parsed.data, 'matchedStudentId') && parsed.data.matchedStudentId) {
    const schoolWhere = await moduleSchoolWhere(req.user, { id: parsed.data.matchedStudentId, module: 'students' });
    const selected = await prisma.moduleRecord.findFirst({ where: schoolWhere, select: { id: true, title: true, data: true } });
    if (!selected) return res.status(400).json({ message: 'Choose a student from the school register.' });
    match = { status: 'MATCHED', matchedStudentId: selected.id, candidates: [{ id: selected.id, name: selected.data?.['Full name'] || selected.title, admissionNumber: selected.data?.['Admission number'] || '', score: 1 }] };
  } else {
    match = classifyRow(parsed.data.values, await findStudents(req.user));
  }
  const updated = await prisma.$transaction(async tx => {
    const saved = await tx.importRow.update({
      where: { id: row.id },
      data: {
        values: parsed.data.values,
        matchStatus: match.status,
        matchCandidates: match.candidates,
        matchedStudentId: match.matchedStudentId
      }
    });
    await tx.auditLog.create({
      data: {
        userId: req.user.id, action: 'EDIT_IMPORT_ROW', entity: 'ImportRow', entityId: row.id,
        details: { batchId: row.batchId, sheetName: row.sheetName, rowIndex: row.rowIndex, before: row.values, after: parsed.data.values, matchStatus: match.status, matchedStudentId: match.matchedStudentId }
      }
    });
    return saved;
  });
  res.json({ row: updated });
});

router.post('/:id/rows/:rowId/merge', isBursar, async (req, res) => {
  const schoolWhere = await moduleSchoolWhere(req.user, {});
  const row = await prisma.importRow.findFirst({ where: { id: req.params.rowId, batchId: req.params.id, ...(schoolWhere.schoolId ? { batch: { schoolId: schoolWhere.schoolId } } : {}) }, include: { batch: true } });
  if (!row) return res.status(404).json({ message: 'Imported row not found.' });
  if (row.mergedAt) return res.status(409).json({ message: 'This row has already been merged.' });
  if (!row.matchedStudentId) return res.status(400).json({ message: 'Confirm a matching student before merging this row.' });
  const result = await prisma.$transaction(async tx => {
    const student = await tx.moduleRecord.findFirst({ where: { id: row.matchedStudentId, module: 'students', ...(row.batch.schoolId ? { schoolId: row.batch.schoolId } : {}) } });
    if (!student) return { missingStudent: true };
    const claimed = await tx.importRow.updateMany({
      where: { id: row.id, mergedAt: null },
      data: { mergedAt: new Date(), mergedById: req.user.id, matchStatus: 'MERGED' }
    });
    if (!claimed.count) return { conflict: true };
    const archiveData = {
      ...row.values,
      'Student admission number': student.data?.['Admission number'] || '',
      'Academic year': row.batch.academicYear,
      Term: row.batch.term,
      'Import batch ID': row.batchId,
      'Import row ID': row.id,
      'Source sheet': row.sheetName
    };
    let mergedRecord = null;
    let studentChanges = null;
    if (row.batch.kind === 'students') {
      const currentYear = String(new Date().getFullYear());
      if (row.batch.academicYear === currentYear) {
        const fieldAliases = new Map([
          ['full name', 'Full name'], ['student name', 'Full name'], ['learner name', 'Full name'],
          ['section', 'Section'], ['class', 'Class'], ['date of birth', 'Date of birth'],
          ['status', 'Status']
        ]);
        studentChanges = {};
        for (const [key, value] of Object.entries(row.values || {})) {
          const target = fieldAliases.get(key.trim().toLowerCase());
          if (target && String(value ?? '').trim()) studentChanges[target] = value;
        }
        const importedName = getImportStudentName(row.values);
        if (importedName) studentChanges['Full name'] = importedName;
        delete studentChanges['Admission number'];
        if (Object.keys(studentChanges).length) {
          await tx.moduleRecord.update({
            where: { id: student.id },
            data: { data: { ...student.data, ...studentChanges }, title: String(studentChanges['Full name'] || student.title) }
          });
          await materializeRequirementsForStudent(tx, { schoolId: row.batch.schoolId, student: { ...student, data: { ...student.data, ...studentChanges } }, userId: req.user.id });
        }
      }
    } else {
      mergedRecord = await tx.moduleRecord.create({
        data: {
          module: 'fees',
          title: `IMPORTED ${row.batch.kind.toUpperCase()} ${row.batch.academicYear} ${row.batch.term} - ${student.title}`,
          data: archiveData,
          schoolId: row.batch.schoolId,
          createdById: req.user.id
        }
      });
    }
    const saved = await tx.importRow.update({
      where: { id: row.id },
      data: { mergedRecordId: mergedRecord?.id || null }
    });
    await tx.auditLog.create({
      data: {
        userId: req.user.id, action: 'MERGE_IMPORT_ROW', entity: 'ImportRow', entityId: row.id,
        details: {
          batchId: row.batchId, kind: row.batch.kind, academicYear: row.batch.academicYear, term: row.batch.term,
          sheetName: row.sheetName, rowIndex: row.rowIndex, studentId: student.id,
          studentChanges: studentChanges || {}, archivedRecordId: mergedRecord?.id || null, values: row.values
        }
      }
    });
    return { row: saved, mergedRecord, studentChanges };
  });
  if (result.conflict) return res.status(409).json({ message: 'This row has already been merged.' });
  if (result.missingStudent) return res.status(409).json({ message: 'The selected student is no longer available. Review the match and try again.' });
  res.json(result);
});

router.post('/:id/forward', isForwarder, async (req, res) => {
  const parsed = z.object({
    recipientId: z.string().optional(),
    recipientRole: z.enum(forwardRoles).optional()
  }).refine(value => Boolean(value.recipientId || value.recipientRole)).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: 'Choose an authorized recipient or role.' });
  const schoolWhere = await moduleSchoolWhere(req.user, {});
  const batch = await prisma.importBatch.findFirst({ where: { id: req.params.id, ...(schoolWhere.schoolId ? { schoolId: schoolWhere.schoolId } : {}) }, select: { id: true, fileName: true } });
  if (!batch) return res.status(404).json({ message: 'Import batch not found.' });
  let recipients;
  if (parsed.data.recipientId) {
    const user = await prisma.user.findFirst({ where: { id: parsed.data.recipientId, isActive: true, role: { in: forwardRoles } }, select: { id: true, name: true, role: true } });
    if (!user) return res.status(400).json({ message: 'The selected recipient is not an active authorized reviewer.' });
    recipients = [user];
  } else {
    recipients = await prisma.user.findMany({
      where: { role: parsed.data.recipientRole, isActive: true },
      select: { id: true, name: true, role: true }
    });
    if (!recipients.length) return res.status(404).json({ message: `No active ${parsed.data.recipientRole} recipients are available.` });
  }
  const forwards = await prisma.$transaction(async tx => {
    const saved = await tx.importForward.createMany({
      data: recipients.map(recipient => ({ batchId: batch.id, senderId: req.user.id, recipientId: recipient.id, status: 'SENT' }))
    });
    await tx.auditLog.create({
      data: {
        userId: req.user.id, action: 'FORWARD_IMPORT_BATCH', entity: 'ImportBatch', entityId: batch.id,
        details: { fileName: batch.fileName, recipientIds: recipients.map(user => user.id), recipientRoles: recipients.map(user => user.role), status: 'SENT' }
      }
    });
    return saved;
  });
  res.status(201).json({ forwarded: forwards.count, recipients });
});

export default router;
