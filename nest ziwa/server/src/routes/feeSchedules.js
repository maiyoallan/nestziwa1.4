import { Router } from 'express';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../db.js';
import { ensureSchoolAndChart, postBalancedEntry } from './accounting.js';
import { roleCan } from '../config/permissions.js';
import { resolveRequestSchool } from '../utils/schoolScope.js';
import { feeSchedulePreviewToken, feeScheduleStudents, feeScheduleTotal } from '../utils/feeSchedules.js';

const router = Router();
const scheduleInput = z.object({
  name: z.string().trim().min(2).max(120), className: z.string().trim().max(80).default('*'),
  feeType: z.enum(['TUITION', 'TRANSPORT', 'OTHER_FEES']).default('TUITION'),
  term: z.enum(['TERM 1', 'TERM 2', 'TERM 3']), academicYear: z.number().int().min(2000).max(2100),
  amount: z.number().finite().positive().max(9999999999.99), dueAt: z.string().datetime().nullable().optional(),
});
const canConfigure = (req, res) => {
  if (roleCan(req.user?.role, 'finance:edit')) return true;
  res.status(403).json({ message: 'Finance edit permission required.' });
  return false;
};
const jsonSchedule = row => ({ ...row, amount: Number(row.amount), chargeCount: row._count?.charges ?? row.chargeCount });

router.get('/', async (req, res) => {
  if (!roleCan(req.user?.role, 'finance:view')) return res.status(403).json({ message: 'Finance access denied.' });
  const school = await resolveRequestSchool(req);
  const schedules = await prisma.feeSchedule.findMany({ where: { schoolId: school.id }, include: { _count: { select: { charges: true } } }, orderBy: [{ academicYear: 'desc' }, { term: 'desc' }, { createdAt: 'desc' }] });
  res.json({ schedules: schedules.map(jsonSchedule) });
});

router.post('/', async (req, res) => {
  if (!canConfigure(req, res)) return;
  const parsed = scheduleInput.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: 'Enter a name, class (or all classes), fee category, term, year, and positive amount.' });
  const school = await resolveRequestSchool(req);
  const values = parsed.data;
  const className = values.className.trim().toUpperCase() || '*';
  try {
    const schedule = await prisma.$transaction(async tx => {
      const created = await tx.feeSchedule.create({ data: { ...values, className, amount: new Prisma.Decimal(values.amount), dueAt: values.dueAt ? new Date(values.dueAt) : null, schoolId: school.id, createdById: req.user.id } });
      await tx.auditLog.create({ data: { schoolId: school.id, userId: req.user.id, action: 'CREATE_FEE_SCHEDULE', entity: 'FeeSchedule', entityId: created.id, details: { name: created.name, className, feeType: created.feeType, term: created.term, academicYear: created.academicYear, amount: Number(created.amount) } } });
      return created;
    });
    res.status(201).json({ schedule: jsonSchedule(schedule) });
  } catch (error) {
    if (error.code === 'P2002') return res.status(409).json({ message: 'A matching fee schedule already exists.' });
    throw error;
  }
});

router.patch('/:id', async (req, res) => {
  if (!canConfigure(req, res)) return;
  const parsed = scheduleInput.partial().safeParse(req.body);
  if (!parsed.success || !Object.keys(parsed.data || {}).length) return res.status(400).json({ message: 'Provide valid fee schedule changes.' });
  const school = await resolveRequestSchool(req);
  const current = await prisma.feeSchedule.findFirst({ where: { id: req.params.id, schoolId: school.id } });
  if (!current) return res.status(404).json({ message: 'Fee schedule not found.' });
  if (current.status !== 'DRAFT') return res.status(409).json({ message: 'An applied fee schedule is immutable. Create a new schedule for corrections.' });
  const data = { ...parsed.data };
  if (data.amount !== undefined) data.amount = new Prisma.Decimal(data.amount);
  if (data.className !== undefined) data.className = data.className.trim().toUpperCase() || '*';
  if (data.dueAt !== undefined) data.dueAt = data.dueAt ? new Date(data.dueAt) : null;
  const schedule = await prisma.$transaction(async tx => {
    const saved = await tx.feeSchedule.update({ where: { id: current.id }, data });
    await tx.auditLog.create({ data: { schoolId: school.id, userId: req.user.id, action: 'UPDATE_FEE_SCHEDULE', entity: 'FeeSchedule', entityId: saved.id, details: { changedFields: Object.keys(parsed.data) } } });
    return saved;
  });
  res.json({ schedule: jsonSchedule(schedule) });
});

router.get('/:id/preview', async (req, res) => {
  if (!roleCan(req.user?.role, 'finance:view')) return res.status(403).json({ message: 'Finance access denied.' });
  const school = await resolveRequestSchool(req);
  const schedule = await prisma.feeSchedule.findFirst({ where: { id: req.params.id, schoolId: school.id } });
  if (!schedule) return res.status(404).json({ message: 'Fee schedule not found.' });
  if (schedule.status !== 'DRAFT') return res.status(409).json({ message: 'Only a draft fee schedule can be previewed for application.' });
  const roster = await prisma.moduleRecord.findMany({ where: { schoolId: school.id, module: 'students', deletedAt: null }, select: { id: true, data: true } });
  const students = feeScheduleStudents(roster, schedule.className);
  const studentCount = students.length;
  res.json({ scheduleId: schedule.id, className: schedule.className, studentCount, amountPerStudent: Number(schedule.amount), totalAmount: feeScheduleTotal(schedule.amount, studentCount), previewToken: feeSchedulePreviewToken(schedule, students) });
});

router.post('/:id/apply', async (req, res) => {
  if (!canConfigure(req, res)) return;
  const requestBody = z.object({ previewToken: z.string().length(64) }).safeParse(req.body);
  if (!requestBody.success) return res.status(400).json({ message: 'Preview the fee schedule again before applying it.' });
  const school = await resolveRequestSchool(req);
  try {
    const result = await prisma.$transaction(async tx => {
      const locked = await tx.$queryRaw`SELECT "id" FROM "FeeSchedule" WHERE "id" = ${req.params.id} AND "schoolId" = ${school.id} FOR UPDATE`;
      if (!locked.length) throw Object.assign(new Error('Fee schedule not found.'), { status: 404 });
      const schedule = await tx.feeSchedule.findFirst({ where: { id: req.params.id, schoolId: school.id } });
      if (schedule.status !== 'DRAFT') throw Object.assign(new Error('This fee schedule has already been applied.'), { status: 409 });
      const roster = await tx.moduleRecord.findMany({ where: { schoolId: school.id, module: 'students', deletedAt: null }, select: { id: true, title: true, data: true }, orderBy: { title: 'asc' } });
      const students = feeScheduleStudents(roster, schedule.className);
      if (!students.length) throw Object.assign(new Error('No active students match this class and school.'), { status: 400 });
      if (feeSchedulePreviewToken(schedule, students) !== requestBody.data.previewToken) throw Object.assign(new Error('The schedule or matching student list changed after preview. Review a fresh preview before applying.'), { status: 409 });
      await ensureSchoolAndChart(tx, school);
      const accounts = await tx.ledgerAccount.findMany({ where: { schoolId: school.id, code: { in: ['1100', '4000'] }, active: true } });
      const byCode = new Map(accounts.map(account => [account.code, account]));
      if (!byCode.has('1100') || !byCode.has('4000')) throw Object.assign(new Error('The fees receivable and fee income accounts are required.'), { status: 400 });
      const charges = [];
      for (const student of students) {
        const admission = String(student.data['Admission number']).trim().toUpperCase();
        const name = String(student.data['Full name'] || student.title || admission).trim();
        const charge = await tx.moduleRecord.create({ data: {
          schoolId: school.id, createdById: req.user.id, module: 'fees', title: `${schedule.name} - ${name}`,
          data: { 'Student admission number': admission, 'Student record ID': student.id, 'Student name': name, Class: String(student.data.Class || ''), Term: schedule.term, 'Academic year': schedule.academicYear, 'Fee type': schedule.feeType, 'Amount (KES)': Number(schedule.amount), 'Due date': schedule.dueAt?.toISOString() || '', Status: 'UNPAID', 'Fee schedule ID': schedule.id, 'Fee schedule name': schedule.name },
        } });
        const entry = await postBalancedEntry(tx, { school, description: `Fee charge: ${charge.title}`, sourceType: 'LEGACY_FEES', sourceId: charge.id, createdById: req.user.id, transactionDate: new Date(), lines: [{ accountId: byCode.get('1100').id, debit: Number(schedule.amount) }, { accountId: byCode.get('4000').id, credit: Number(schedule.amount) }] });
        await tx.feeScheduleCharge.create({ data: { schoolId: school.id, feeScheduleId: schedule.id, studentRecordId: student.id, moduleRecordId: charge.id } });
        await tx.auditLog.create({ data: { schoolId: school.id, userId: req.user.id, action: 'GENERATE_SCHEDULED_FEE', entity: 'ModuleRecord', entityId: charge.id, details: { scheduleId: schedule.id, studentRecordId: student.id, amount: Number(schedule.amount), journalEntryId: entry.id } } });
        charges.push(charge.id);
      }
      const applied = await tx.feeSchedule.update({ where: { id: schedule.id }, data: { status: 'APPLIED', appliedAt: new Date() } });
      const totalAmount = feeScheduleTotal(schedule.amount, charges.length);
      await tx.auditLog.create({ data: { schoolId: school.id, userId: req.user.id, action: 'APPLY_FEE_SCHEDULE', entity: 'FeeSchedule', entityId: schedule.id, details: { studentCount: charges.length, totalAmount } } });
      return { schedule: applied, studentCount: charges.length, totalAmount };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 120000 });
    res.json({ ...result, message: `Created and posted ${result.studentCount} fee charges.` });
  } catch (error) {
    if (error.code === 'P2002') return res.status(409).json({ message: 'This schedule has already generated a charge for a student.' });
    res.status(error.status || (error.code === 'P2034' ? 409 : 500)).json({ message: error.status ? error.message : error.code === 'P2034' ? 'Another billing change happened at the same time. Preview again before retrying.' : 'Fee schedule could not be applied. No charges were saved.' });
  }
});

export default router;
