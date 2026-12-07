import { Router } from 'express';
import { prisma } from '../db.js';
import { modules } from '../config/modules.js';
import { IN_KIND_ITEMS, ITEM_UNITS } from '../services/paymentService.js';
import { z } from 'zod';
import { isCurrentAcademicRecord } from '../utils/historicalRecords.js';
import { moduleSchoolWhere, resolveRequestSchool } from '../utils/schoolScope.js';
import { teacherCanReadStudent } from '../utils/academicScope.js';
import { addFeeLedgerRow, emptyFeeBuckets } from '../utils/feeAllocation.js';

const router = Router();
const admissionOf = record => String(record?.data?.['Admission number'] || '').trim().toUpperCase();
const isStudentLinkedData = (data, record) => {
  const id = String(data?.['Student record ID'] || data?.studentRecordId || '').trim();
  if (id) return id === record.id;
  const admission = String(data?.['Student admission number'] || data?.['Admission number'] || '').trim().toUpperCase();
  return Boolean(admission && admission === admissionOf(record));
};
const guardianAdmission = record => String(record?.data?.['Student admission number'] || record?.data?.['Admission number'] || '').split(/[,;\s]+/).map(value => value.trim().toUpperCase()).filter(Boolean);
const contactKeys = data => [
  data?.Email ? `e:${String(data.Email).trim().toLowerCase()}` : '',
  data?.Phone ? `p:${String(data.Phone).replace(/\D/g,'')}` : '',
  data?.['Phone number'] ? `p:${String(data['Phone number']).replace(/\D/g,'')}` : '',
  data?.['WhatsApp number'] ? `p:${String(data['WhatsApp number']).replace(/\D/g,'')}` : ''
].filter(key => key.length > 2);
async function parentAdmissions(user, schoolId) {
  const email = String(user.email || '').trim().toLowerCase();
  if (!email || !schoolId) return [];
  const guardians = await prisma.moduleRecord.findMany({ where: { schoolId, module: 'guardians', deletedAt: null }, select: { data: true } });
  const linked = guardians.filter(row => String(row.data?.Email || '').trim().toLowerCase() === email);
  return [...new Set(linked.flatMap(guardianAdmission))];
}

async function canReadStudent(req, record) {
  if (!record || record.module !== 'students') return false;
  if (req.user.role === 'STUDENT') {
    const link = await prisma.studentAccount.findUnique({ where: { userId: req.user.id } });
    return link?.recordId === record.id;
  }
  if (req.user.role === 'TEACHER') return teacherCanReadStudent(req.user, record);
  if (req.user.role === 'PARENT') return record.schoolId === req.user.schoolId && (await parentAdmissions(req.user, record.schoolId)).includes(admissionOf(record));
  return Boolean(modules.students.roles.includes(req.user.role) || ['BURSAR','TRANSPORT_MANAGER','DIRECTOR'].includes(req.user.role));
}

async function financialSummary(record, schoolId) {
  const admissionNumber = admissionOf(record);
  const [rows, pledges, movements, assignments] = await Promise.all([
    prisma.moduleRecord.findMany({ where: { schoolId, module: { in: ['fees','payments'] }, deletedAt: null }, select: { module: true, title: true, data: true } }),
    prisma.inKindPledge.findMany({ where: { schoolId, admissionNumber, status: { not: 'CANCELLED' } } }),
    prisma.inKindMovement.findMany({ where: { schoolId, admissionNumber } }),
    prisma.transportAssignment.findMany({ where: { schoolId, studentRecordId: record.id }, include: { vehicle: { include: { route: true } }, route: true }, orderBy: { assignedAt: 'desc' } })
  ]);
  const allocationBalances = emptyFeeBuckets();
  for (const row of rows) {
    const data = row.data || {};
    if (!isCurrentAcademicRecord(data)) continue;
    const currentAdmission = String(data['Student admission number'] || data['Admission number'] || '').trim().toUpperCase();
    if (currentAdmission !== admissionNumber) continue;
    addFeeLedgerRow(allocationBalances, row);
  }
  if (allocationBalances.TRANSPORT.fees === 0) allocationBalances.TRANSPORT.fees = assignments.filter(assignment => assignment.status === 'ACTIVE').reduce((sum, assignment) => sum + Number(assignment.feeAmount), 0);
  const fees = Object.values(allocationBalances).reduce((sum, bucket) => sum + bucket.fees, 0);
  const paid = Object.values(allocationBalances).reduce((sum, bucket) => sum + bucket.paid, 0);
  const { fees: transportFees, paid: transportPaid } = allocationBalances.TRANSPORT;
  const itemBalances = ['MAIZE','BEANS','MILLET','REAM_PAPER'].map(item => {
    const itemPledges = pledges.filter(row => row.item === item);
    const itemMovements = movements.filter(row => row.item === item);
    const units = [...new Set([...itemPledges.map(row => row.unit), ...itemMovements.map(row => row.unit)])];
    return { item, units: units.map(unit => {
      const expectedRows = itemPledges.filter(row => row.unit === unit);
      const receivedRows = itemMovements.filter(row => row.unit === unit);
      const pledged = expectedRows.reduce((sum, row) => sum + Number(row.quantity), 0);
      const received = receivedRows.reduce((sum, row) => sum + Number(row.quantity), 0);
      const expectedValue = expectedRows.length && expectedRows.every(row => row.unitValue != null)
        ? expectedRows.reduce((sum, row) => sum + Number(row.quantity) * Number(row.unitValue), 0) : null;
      const receivedValue = receivedRows.length && receivedRows.every(row => row.unitValue != null)
        ? receivedRows.reduce((sum, row) => sum + Number(row.totalValue), 0) : null;
      return { unit, pledged, received, balance: pledged - received, expectedValue, receivedValue, valueBalance: expectedValue == null || receivedValue == null ? null : expectedValue - receivedValue };
    }) };
  });
  return {
    fees, paid, balance: fees - paid,
    transportFees, transportPaid, transportBalance: transportFees - transportPaid,
    allocationBalances: Object.fromEntries(Object.entries(allocationBalances).map(([allocation, values]) => [allocation, { ...values, balance: values.fees - values.paid }])),
    itemBalances, transportAssignments: assignments
  };
}

async function buildHub(record, schoolId, viewer) {
  const admissionNumber = admissionOf(record);
  const canViewFinancial = ['SYSTEM_OWNER','SYSTEM_ADMIN','HEADTEACHER','BURSAR','DIRECTOR','PARENT','STUDENT'].includes(viewer?.role);
  const mayViewSensitive = ['SYSTEM_OWNER','SYSTEM_ADMIN','HEADTEACHER','ADMISSIONS','DIRECTOR','PARENT','STUDENT'].includes(viewer?.role);
  const isPortalViewer = ['PARENT','STUDENT'].includes(viewer?.role);
  const [photo, guardians, exams, financial, attendance, documents, documentFiles, discipline, history, transportOnly] = await Promise.all([
    prisma.studentPhoto.findUnique({ where: { recordId: record.id }, select: { updatedAt: true } }),
    prisma.moduleRecord.findMany({ where: { schoolId, module: 'guardians', deletedAt: null }, select: { id: true, title: true, data: true } }),
    prisma.moduleRecord.findMany({ where: { schoolId, module: 'examinations', deletedAt: null }, orderBy: { updatedAt: 'desc' }, take: 500 }),
    canViewFinancial ? financialSummary(record, schoolId) : Promise.resolve(null),
    prisma.schoolAttendance.findMany({ where: { schoolId, studentRecordId: record.id, archivedAt: null }, include: { recordedBy: { select: { name: true } } }, orderBy: { date: 'desc' }, take: 500 }),
    prisma.moduleRecord.findMany({ where: { schoolId, module: 'documents', deletedAt: null }, orderBy: { updatedAt: 'desc' }, take: 500 }),
    mayViewSensitive ? prisma.studentDocumentFile.findMany({
      where: { schoolId, relatedRecordId: record.id, ...(isPortalViewer ? { status: 'APPROVED' } : {}) },
      select: { id: true, documentGroupId: true, version: true, category: true, fileName: true, mimeType: true, sizeBytes: true, status: true, createdAt: true, reviewNote: true, reviewedBy: { select: { name: true } } },
      orderBy: [{ createdAt: 'desc' }, { version: 'desc' }], take: 100
    }) : Promise.resolve([]),
    prisma.moduleRecord.findMany({ where: { schoolId, module: 'discipline', deletedAt: null }, orderBy: { updatedAt: 'desc' }, take: 500 }),
    prisma.recordHistory.findMany({ where: { recordId: record.id }, include: { user: { select: { name: true, role: true } } }, orderBy: { createdAt: 'desc' }, take: 200 }),
    viewer?.role === 'TRANSPORT_MANAGER' ? prisma.transportAssignment.findMany({
      where: { schoolId, studentRecordId: record.id }, include: { vehicle: { include: { route: true } }, route: true }, orderBy: { assignedAt: 'desc' }
    }) : Promise.resolve([])
  ]);
  const linkedGuardians = guardians.filter(row => guardianAdmission(row).includes(admissionNumber));
  const siblingAdmissions = new Set(linkedGuardians.flatMap(guardianAdmission));
  if (viewer?.role === 'PARENT') {
    const email = String(viewer.email || '').trim().toLowerCase();
    siblingAdmissions.clear();
    if (record.schoolId === viewer.schoolId) guardians.filter(row => String(row.data?.Email || '').trim().toLowerCase() === email).flatMap(guardianAdmission).forEach(value => siblingAdmissions.add(value));
  } else if (viewer?.role === 'STUDENT' || viewer?.role === 'TEACHER') siblingAdmissions.clear();
  else {
    const currentKeys = new Set(linkedGuardians.flatMap(row => contactKeys(row.data || {})));
    if (currentKeys.size) for (const guardian of guardians) if (contactKeys(guardian.data || {}).some(key => currentKeys.has(key))) guardianAdmission(guardian).forEach(value => siblingAdmissions.add(value));
  }
  siblingAdmissions.delete(admissionNumber);
  const studentRows = siblingAdmissions.size ? await prisma.moduleRecord.findMany({ where: { schoolId, module: 'students', deletedAt: null }, select: { id: true, title: true, data: true } }) : [];
  const siblings = studentRows.filter(row => siblingAdmissions.has(admissionOf(row))).map(row => ({ id: row.id, title: row.title, data: row.data }));
  const results = exams.filter(row => String(row.data?.['Student admission number'] || row.data?.['Admission number'] || '').trim().toUpperCase() === admissionNumber);
  const linkedDocuments = documents.filter(row => isStudentLinkedData(row.data, record));
  const linkedDiscipline = discipline.filter(row => isStudentLinkedData(row.data, record));
  const classLabel = data => [data?.Class, data?.Section, data?.Stream ? `Stream ${data.Stream}` : ''].filter(Boolean).join(' · ');
  const classHistory = history.filter(row => ['Class','Section','Stream'].some(field => row.before?.data?.[field] !== row.after?.data?.[field])).map(row => ({
    id: row.id, from: classLabel(row.before?.data), to: classLabel(row.after?.data),
    date: row.createdAt, reason: row.reason || '', changedBy: row.user?.name || 'School staff'
  }));
  const profileRecord = mayViewSensitive ? record : {
    ...record,
    data: Object.fromEntries(Object.entries(record.data || {}).filter(([key]) => !/medical|health|emergency|allerg|medication|diagnos|disability|guardian|parent|phone|email|address/i.test(key)))
  };
  const mayViewGuardianContacts = mayViewSensitive;
  const visibleGuardians = linkedGuardians.map(row => ({
    name: row.data?.['Full name'] || row.title,
    ...(mayViewGuardianContacts ? { phone: row.data?.Phone || row.data?.['Phone number'] || row.data?.['WhatsApp number'] || '', email: row.data?.Email || '' } : {})
  }));
  const visibleDocuments = mayViewSensitive ? linkedDocuments : [];
  const visibleDiscipline = mayViewSensitive ? linkedDiscipline : [];
  const transportAssignments = financial?.transportAssignments || transportOnly.map(({ id, status, billingCycle, assignedAt, endedAt, vehicle, route }) => ({ id, status, billingCycle, assignedAt, endedAt, vehicle, route }));
  const visibleHistory = mayViewSensitive ? history : history.map(row => ({
    ...row,
    before: row.before ? { ...row.before, data: row.before.data ? Object.fromEntries(Object.entries(row.before.data).filter(([key]) => !/medical|health|emergency|allerg|medication|diagnos|disability|guardian|parent|phone|email|address/i.test(key))) : undefined } : null,
    after: row.after ? { ...row.after, data: row.after.data ? Object.fromEntries(Object.entries(row.after.data).filter(([key]) => !/medical|health|emergency|allerg|medication|diagnos|disability|guardian|parent|phone|email|address/i.test(key))) : undefined } : null
  }));
  return {
    record: profileRecord,
    photoUrl: photo ? `/api/student-hub/${record.id}/photo?v=${photo.updatedAt.getTime()}` : null,
    guardians: visibleGuardians,
    siblings, results, attendance, documents: visibleDocuments, documentFiles, discipline: visibleDiscipline,
    history: visibleHistory, classHistory, financialAccess: canViewFinancial, ...(financial || {}), transportAssignments
  };
}

router.get('/children', async (req, res) => {
  if (req.user.role !== 'PARENT') return res.status(403).json({ message: 'Parent access required.' });
  try {
    const school = await resolveRequestSchool(req);
    const admissions = await parentAdmissions(req.user, school.id);
    if (!admissions.length) return res.json({ children: [], message: 'No student records are linked to this login email. Contact the school office to update the parent email on the guardian record.' });
    const records = await prisma.moduleRecord.findMany({ where: { schoolId: school.id, module: 'students', deletedAt: null }, orderBy: { updatedAt: 'desc' } });
    const children = await Promise.all(records.filter(record => admissions.includes(admissionOf(record))).map(record => buildHub(record, school.id, req.user)));
    res.json({ children });
  } catch (error) { res.status(error.status || 500).json({ message: error.message || 'Parent child records could not be loaded.' }); }
});

router.post('/:recordId/food-pledge', async (req, res) => {
  if (req.user.role !== 'PARENT') return res.status(403).json({ message: 'This pledge action is available to a linked parent account.' });
  const parsed = z.object({ item: z.enum(IN_KIND_ITEMS), quantity: z.number().positive(), unit: z.string().trim().min(1).max(20), notes: z.string().trim().max(500).optional() }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: 'Choose a supported food/item, quantity, and standard unit.' });
  const unit = parsed.data.unit.toUpperCase();
  if (!ITEM_UNITS[parsed.data.item].includes(unit)) return res.status(400).json({ message: `Use ${ITEM_UNITS[parsed.data.item].join(' or ')} for this item.` });
  try {
    const schoolWhere = await moduleSchoolWhere(req.user, { id: req.params.recordId, module: 'students', deletedAt: null });
    const record = await prisma.moduleRecord.findFirst({ where: schoolWhere });
    if (!record || !await canReadStudent(req, record)) return res.status(404).json({ message: 'Linked student record not found.' });
    const pledge = await prisma.inKindPledge.create({ data: {
      schoolId: record.schoolId, studentRecordId: record.id, createdById: req.user.id,
      admissionNumber: admissionOf(record), className: String(record.data?.Class || '').toUpperCase(),
      item: parsed.data.item, quantity: parsed.data.quantity, unit, notes: parsed.data.notes || 'Parent in-kind pledge'
    } });
    await prisma.auditLog.create({ data: { userId: req.user.id, action: 'PARENT_PLEDGE_IN_KIND', entity: 'InKindPledge', entityId: pledge.id, details: { admissionNumber: pledge.admissionNumber, item: pledge.item, quantity: Number(pledge.quantity), unit } } });
    res.status(201).json({ pledge });
  } catch (error) { res.status(error.status || 500).json({ message: error.message || 'The item pledge could not be saved.' }); }
});

router.get('/:recordId', async (req, res) => {
  try {
    const schoolWhere = await moduleSchoolWhere(req.user, { id: req.params.recordId, module: 'students', deletedAt: null });
    const record = await prisma.moduleRecord.findFirst({ where: schoolWhere });
    if (!record) return res.status(404).json({ message: 'Student record not found.' });
    if (!await canReadStudent(req, record)) return res.status(403).json({ message: 'You can only view a child linked to your account.' });
    const hub = await buildHub(record, record.schoolId, req.user);
    if (req.user.role === 'STUDENT') hub.siblings = [];
    res.json({ hub });
  } catch (error) { res.status(error.status || 500).json({ message: error.message || 'Student hub could not be loaded.' }); }
});

router.get('/:recordId/photo', async (req, res) => {
  try {
    const schoolWhere = await moduleSchoolWhere(req.user, { id: req.params.recordId, module: 'students', deletedAt: null });
    const record = await prisma.moduleRecord.findFirst({ where: schoolWhere, include: { photo: true } });
    if (!record?.photo) return res.status(404).json({ message: 'Student photo not found.' });
    if (!await canReadStudent(req, record)) return res.status(403).json({ message: 'You can only view a child linked to your account.' });
    res.type(record.photo.mimeType).set('Cache-Control', 'private, no-store').send(Buffer.from(record.photo.data));
  } catch (error) { res.status(error.status || 500).json({ message: error.message || 'Student photo could not be loaded.' }); }
});

export default router;
