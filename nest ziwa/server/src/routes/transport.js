import { Router } from 'express';
import { z } from 'zod';
import { Prisma } from '@prisma/client';
import { prisma } from '../db.js';
import { resolveRequestSchool } from '../utils/schoolScope.js';
import { ensureSchoolAndChart, postBalancedEntry } from './accounting.js';
import { duplicateTransportBillingStudents, transportBillingCandidates, transportBillingPreviewToken, transportBillingTotal, validateTransportPeriod } from '../utils/transportBilling.js';

const router = Router();
const readRoles = ['SYSTEM_ADMIN','HEADTEACHER','TRANSPORT_MANAGER','DRIVER','BURSAR','DIRECTOR'];
const writeRoles = ['SYSTEM_ADMIN','HEADTEACHER','TRANSPORT_MANAGER'];
function authorize(req, res, write=false) {
  const allowed = write ? writeRoles : readRoles;
  if (!allowed.includes(req.user.role)) { res.status(403).json({ message: write ? 'Transport assignment editing access denied.' : 'Transport records access denied.' }); return false; }
  return true;
}
async function schoolFor(req) {
  return resolveRequestSchool(req);
}
const routeForSchool = (schoolId, routeId) => ({ id: routeId, isActive: true, OR: [{ schoolId }, { schoolId: null }] });
const assignmentSnapshot = row => ({ vehicleId: row.vehicleId, routeId: row.routeId, feeAmount: Number(row.feeAmount), billingCycle: row.billingCycle, status: row.status, assignedAt: row.assignedAt?.toISOString?.() || null, endedAt: row.endedAt?.toISOString?.() || null });
const routeSnapshot = row => ({ name: row.name, description: row.description, fee: row.fee == null ? null : Number(row.fee), isActive: row.isActive });
const vehicleSnapshot = row => ({ name: row.name, registrationNo: row.registrationNo, make: row.make, vehicleClass: row.vehicleClass, capacity: row.capacity, routeId: row.routeId, status: row.status });
const billingInput = z.object({ schoolId: z.string().optional(), billingCycle: z.enum(['TERM','MONTH','YEAR']), periodKey: z.string().trim().min(4).max(40), periodStart: z.string().datetime(), periodEnd: z.string().datetime(), dueAt: z.string().datetime().nullable().optional() });

async function transportBillingPreview(db, school, values) {
  const start = new Date(values.periodStart), end = new Date(values.periodEnd);
  const assignments = await db.transportAssignment.findMany({
    where: { schoolId: school.id, billingCycle: values.billingCycle, status: { in: ['ACTIVE','ENDED'] }, assignedAt: { lte: start }, OR: [{ endedAt: null }, { endedAt: { gte: end } }], studentRecord: { deletedAt: null } },
    include: { studentRecord: { select: { id: true, title: true, data: true } }, vehicle: { select: { id: true, name: true, registrationNo: true } }, route: { select: { id: true, name: true } } },
  });
  const alreadyBilledRows = await db.transportBilling.findMany({ where: { schoolId: school.id, periodKey: values.periodKey }, select: { assignmentId: true } });
  const alreadyBilled = new Set(alreadyBilledRows.map(row => row.assignmentId));
  const candidates = transportBillingCandidates(assignments, values.billingCycle, start, end, alreadyBilled);
  if (duplicateTransportBillingStudents(candidates).length) throw Object.assign(new Error('More than one transport assignment covers a student for this period. Resolve the duplicate assignment before billing.'), { status: 409 });
  const token = transportBillingPreviewToken({ schoolId: school.id, ...values }, candidates);
  return { candidates, alreadyBilled, previewToken: token, totalAmount: transportBillingTotal(candidates) };
}

router.get('/students', async (req, res) => {
  if (!authorize(req)) return;
  try {
    const school = await schoolFor(req);
    const records = await prisma.moduleRecord.findMany({ where: { module: 'students', schoolId: school.id, deletedAt: null }, select: { id: true, title: true, data: true }, orderBy: { updatedAt: 'asc' }, take: 2000 });
    res.json({ school, students: records });
  } catch (error) { res.status(error.status || 500).json({ message: error.message || 'Students could not be loaded.' }); }
});

router.get('/', async (req, res) => {
  if (!authorize(req)) return;
  try {
    const school = await schoolFor(req);
    const [routes, vehicles, assignments] = await Promise.all([
      prisma.transportRoute.findMany({ where: { OR: [{ schoolId: school.id }, { schoolId: null }] }, orderBy: [{ schoolId: 'desc' }, { name: 'asc' }] }),
      prisma.vehicle.findMany({ where: { OR: [{ schoolId: school.id }, { schoolId: null }] }, include: { route: true }, orderBy: [{ name: 'asc' }, { registrationNo: 'asc' }] }),
      prisma.transportAssignment.findMany({ where: { schoolId: school.id }, include: { studentRecord: { select: { id: true, title: true, data: true } }, vehicle: { include: { route: true } }, route: true }, orderBy: { assignedAt: 'desc' }, take: 1000 })
    ]);
    res.json({ school, routes, vehicles, assignments });
  } catch (error) { res.status(error.status || 500).json({ message: error.message || 'Transport records could not be loaded.' }); }
});

router.get('/assignments/:id/history', async (req, res) => {
  if (!authorize(req)) return;
  try {
    const school = await schoolFor(req);
    const assignment = await prisma.transportAssignment.findFirst({ where: { id: req.params.id, schoolId: school.id }, select: { id: true } });
    if (!assignment) return res.status(404).json({ message: 'Transport assignment not found.' });
    const history = await prisma.transportAssignmentHistory.findMany({ where: { schoolId: school.id, assignmentId: assignment.id }, include: { user: { select: { id: true, name: true, role: true } } }, orderBy: { createdAt: 'asc' } });
    res.json({ history });
  } catch (error) { res.status(error.status || 500).json({ message: error.message || 'Transport history could not be loaded.' }); }
});

router.get('/billing', async (req, res) => {
  if (!authorize(req)) return;
  try {
    const school = await schoolFor(req);
    const bills = await prisma.transportBilling.findMany({ where: { schoolId: school.id }, include: { assignment: { include: { vehicle: true, route: true } }, student: { select: { id: true, title: true, data: true } }, feeRecord: { select: { id: true, title: true, data: true } }, createdBy: { select: { id: true, name: true } } }, orderBy: { createdAt: 'desc' }, take: 1000 });
    res.json({ bills: bills.map(row => ({ ...row, amount: Number(row.amount) })) });
  } catch (error) { res.status(error.status || 500).json({ message: error.message || 'Transport billing history could not be loaded.' }); }
});

router.post('/billing/preview', async (req, res) => {
  if (!authorize(req, res, true)) return;
  const parsed = billingInput.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: 'Enter a cycle, period key, start date, end date, and optional due date.' });
  const values = { ...parsed.data, dueAt: parsed.data.dueAt || null };
  const periodError = validateTransportPeriod(values);
  if (periodError) return res.status(400).json({ message: periodError });
  try {
    const school = await schoolFor(req), result = await transportBillingPreview(prisma, school, values);
    res.json({ billingCycle: values.billingCycle, periodKey: values.periodKey, periodStart: values.periodStart, periodEnd: values.periodEnd, dueAt: values.dueAt, eligibleCount: result.candidates.length, alreadyBilledCount: result.alreadyBilled.size, totalAmount: result.totalAmount, previewToken: result.previewToken, assignments: result.candidates.map(row => ({ id: row.id, studentRecordId: row.studentRecordId, studentName: row.studentRecord.data?.['Full name'] || row.studentRecord.title, admissionNumber: row.studentRecord.data?.['Admission number'] || '', className: row.studentRecord.data?.Class || '', vehicle: row.vehicle.name || row.vehicle.registrationNo, route: row.route?.name || '', amount: Number(row.feeAmount) })) });
  } catch (error) { res.status(error.status || 500).json({ message: error.message || 'Transport billing preview failed.' }); }
});

router.post('/billing/apply', async (req, res) => {
  if (!authorize(req, res, true)) return;
  const parsed = billingInput.extend({ previewToken: z.string().length(64) }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: 'Preview the transport billing period before posting it.' });
  const { previewToken, ...values } = parsed.data;
  values.dueAt ||= null;
  const periodError = validateTransportPeriod(values);
  if (periodError) return res.status(400).json({ message: periodError });
  try {
    const school = await schoolFor(req);
    const result = await prisma.$transaction(async tx => {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${school.id}), hashtext(${`transport-billing:${values.periodKey}`}))`;
      const preview = await transportBillingPreview(tx, school, values);
      if (!preview.candidates.length) throw Object.assign(new Error('No unbilled student assignments cover the full billing period.'), { status: 409 });
      if (preview.previewToken !== previewToken) throw Object.assign(new Error('Assignments or fares changed after preview. Review a fresh transport billing preview.'), { status: 409 });
      await ensureSchoolAndChart(tx, school);
      const accounts = await tx.ledgerAccount.findMany({ where: { schoolId: school.id, code: { in: ['1100','4000'] }, active: true } });
      const byCode = new Map(accounts.map(row => [row.code, row]));
      if (!byCode.has('1100') || !byCode.has('4000')) throw Object.assign(new Error('Fees receivable and fee income accounts are required.'), { status: 400 });
      const bills = [];
      for (const assignment of preview.candidates) {
        const studentData = assignment.studentRecord.data || {};
        const admissionNumber = String(studentData['Admission number'] || '').trim().toUpperCase();
        const studentName = String(studentData['Full name'] || assignment.studentRecord.title || admissionNumber).trim();
        const amount = Number(assignment.feeAmount);
        const title = `TRANSPORT ${values.periodKey} - ${studentName}`;
        const feeRecord = await tx.moduleRecord.create({ data: { schoolId: school.id, createdById: req.user.id, module: 'fees', title, data: {
          'Student admission number': admissionNumber, 'Student record ID': assignment.studentRecordId, 'Student name': studentName,
          Class: String(studentData.Class || ''), Term: values.billingCycle === 'TERM' ? values.periodKey : '', 'Academic year': Number(values.periodKey.match(/\d{4}/)?.[0] || values.periodStart.slice(0,4)),
          'Fee type': 'TRANSPORT', 'Amount (KES)': amount, 'Due date': values.dueAt || '', Status: 'UNPAID', Category: 'TRANSPORT',
          'Billing cycle': values.billingCycle, 'Billing period': values.periodKey, 'Transport assignment ID': assignment.id, Vehicle: assignment.vehicle.name || assignment.vehicle.registrationNo, Route: assignment.route?.name || '',
        } } });
        const journalEntry = await postBalancedEntry(tx, { school, description: `Transport fee: ${title}`, sourceType: 'LEGACY_FEES', sourceId: feeRecord.id, createdById: req.user.id, transactionDate: new Date(), lines: [{ accountId: byCode.get('1100').id, debit: amount }, { accountId: byCode.get('4000').id, credit: amount }] });
        const bill = await tx.transportBilling.create({ data: { schoolId: school.id, assignmentId: assignment.id, studentRecordId: assignment.studentRecordId, periodKey: values.periodKey, billingCycle: values.billingCycle, periodStart: new Date(values.periodStart), periodEnd: new Date(values.periodEnd), amount: new Prisma.Decimal(amount), dueAt: values.dueAt ? new Date(values.dueAt) : null, feeRecordId: feeRecord.id, journalEntryId: journalEntry.id, createdById: req.user.id } });
        await tx.auditLog.create({ data: { schoolId: school.id, userId: req.user.id, action: 'BILL_TRANSPORT_ASSIGNMENT', entity: 'TransportBilling', entityId: bill.id, details: { assignmentId: assignment.id, studentRecordId: assignment.studentRecordId, feeRecordId: feeRecord.id, journalEntryId: journalEntry.id, periodKey: values.periodKey, amount } } });
        bills.push(bill.id);
      }
      const totalAmount = transportBillingTotal(preview.candidates);
      await tx.auditLog.create({ data: { schoolId: school.id, userId: req.user.id, action: 'APPLY_TRANSPORT_BILLING_PERIOD', entity: 'TransportBilling', details: { periodKey: values.periodKey, billingCycle: values.billingCycle, billCount: bills.length, totalAmount } } });
      return { billCount: bills.length, totalAmount };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 120000 });
    res.json({ ...result, message: `Posted ${result.billCount} transport charges for ${values.periodKey}.` });
  } catch (error) {
    if (error.code === 'P2002') return res.status(409).json({ message: 'A transport charge already exists for an assignment in this period.' });
    res.status(error.status || (error.code === 'P2034' ? 409 : 500)).json({ message: error.status ? error.message : error.code === 'P2034' ? 'Another billing run changed these assignments. Preview again.' : 'Transport billing failed. No charges were saved.' });
  }
});

router.post('/routes', async (req, res) => {
  if (!authorize(req, res, true)) return;
  const parsed = z.object({ name: z.string().trim().min(2).max(100), description: z.string().trim().max(250).optional(), fee: z.number().nonnegative().optional() }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: 'Enter a route name and optional fee.' });
  try {
    const school = await schoolFor(req);
    const route = await prisma.$transaction(async (tx) => {
      const saved = await tx.transportRoute.create({ data: { schoolId: school.id, name: parsed.data.name.toUpperCase(), description: parsed.data.description || null, fee: parsed.data.fee === undefined ? null : new Prisma.Decimal(parsed.data.fee) } });
      await tx.transportRouteHistory.create({ data: { schoolId: school.id, routeId: saved.id, userId: req.user.id, action: 'CREATED', after: routeSnapshot(saved) } });
      await tx.auditLog.create({ data: { schoolId: school.id, userId: req.user.id, action: 'CREATE_TRANSPORT_ROUTE', entity: 'TransportRoute', entityId: saved.id } });
      return saved;
    });
    res.status(201).json({ route });
  } catch { res.status(409).json({ message: 'That route could not be created.' }); }
});

router.patch('/routes/:id', async (req, res) => {
  if (!authorize(req, res, true)) return;
  const parsed = z.object({ name: z.string().trim().min(2).max(100).optional(), description: z.string().trim().max(250).nullable().optional(), fee: z.number().nonnegative().nullable().optional(), isActive: z.boolean().optional(), reason: z.string().trim().min(3).max(250).optional() }).safeParse(req.body);
  if (!parsed.success || !Object.keys(parsed.data || {}).some(key => key !== 'reason')) return res.status(400).json({ message: 'Provide valid route changes and an optional reason.' });
  try {
    const school = await schoolFor(req);
    const route = await prisma.$transaction(async tx => {
      const locked = await tx.$queryRaw`SELECT "id" FROM "TransportRoute" WHERE "id" = ${req.params.id} AND "schoolId" = ${school.id} FOR UPDATE`;
      if (!locked.length) throw Object.assign(new Error('School-owned transport route not found.'), { status: 404 });
      const before = await tx.transportRoute.findFirst({ where: { id: req.params.id, schoolId: school.id } });
      const { reason, ...changes } = parsed.data;
      const data = { ...changes, ...(changes.name !== undefined ? { name: changes.name.toUpperCase() } : {}), ...(changes.fee !== undefined ? { fee: changes.fee === null ? null : new Prisma.Decimal(changes.fee) } : {}) };
      const saved = await tx.transportRoute.update({ where: { id: before.id }, data });
      await tx.transportRouteHistory.create({ data: { schoolId: school.id, routeId: saved.id, userId: req.user.id, action: 'UPDATED', before: routeSnapshot(before), after: routeSnapshot(saved), reason: reason || null } });
      await tx.auditLog.create({ data: { schoolId: school.id, userId: req.user.id, action: 'UPDATE_TRANSPORT_ROUTE', entity: 'TransportRoute', entityId: saved.id, details: { reason: reason || null } } });
      return saved;
    });
    res.json({ route });
  } catch (error) { res.status(error.status || 500).json({ message: error.message || 'Route could not be updated.' }); }
});

router.get('/routes/:id/history', async (req, res) => {
  if (!authorize(req)) return;
  const school = await schoolFor(req);
  const route = await prisma.transportRoute.findFirst({ where: { id: req.params.id, schoolId: school.id }, select: { id: true } });
  if (!route) return res.status(404).json({ message: 'School-owned route not found.' });
  const history = await prisma.transportRouteHistory.findMany({ where: { schoolId: school.id, routeId: route.id }, include: { user: { select: { id: true, name: true, role: true } } }, orderBy: { createdAt: 'asc' } });
  res.json({ history });
});

router.post('/vehicles', async (req, res) => {
  if (!authorize(req, res, true)) return;
  const parsed = z.object({ schoolId: z.string().optional(), name: z.string().trim().min(2).max(80), registrationNo: z.string().trim().min(2).max(30), make: z.string().trim().max(80).optional(), vehicleClass: z.enum(['BUS','MINIBUS','VAN','SHUTTLE_CAR','CAR']), capacity: z.number().int().positive().max(100).optional(), routeId: z.string().optional() }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: 'Enter vehicle name, registration, class, and optional capacity/route.' });
  try {
    const school = await schoolFor(req);
    if (parsed.data.routeId && !await prisma.transportRoute.findFirst({ where: routeForSchool(school.id, parsed.data.routeId) })) return res.status(400).json({ message: 'Choose a valid transport route for this school.' });
    const vehicle = await prisma.$transaction(async (tx) => {
      const saved = await tx.vehicle.create({ data: { schoolId: school.id, name: parsed.data.name.toUpperCase(), registrationNo: parsed.data.registrationNo.toUpperCase(), make: parsed.data.make || null, vehicleClass: parsed.data.vehicleClass, capacity: parsed.data.capacity || null, routeId: parsed.data.routeId || null } });
      await tx.transportVehicleHistory.create({ data: { schoolId: school.id, vehicleId: saved.id, userId: req.user.id, action: 'CREATED', after: vehicleSnapshot(saved) } });
      await tx.auditLog.create({ data: { schoolId: school.id, userId: req.user.id, action: 'CREATE_TRANSPORT_VEHICLE', entity: 'Vehicle', entityId: saved.id, details: { name: saved.name, vehicleClass: saved.vehicleClass } } });
      return saved;
    });
    res.status(201).json({ vehicle });
  } catch (error) { res.status(error.code === 'P2002' ? 409 : error.status || 500).json({ message: error.code === 'P2002' ? 'That vehicle registration is already in use.' : error.message || 'Vehicle could not be created.' }); }
});

router.patch('/vehicles/:id', async (req, res) => {
  if (!authorize(req, res, true)) return;
  const parsed = z.object({ name: z.string().trim().min(2).max(80).optional(), registrationNo: z.string().trim().min(2).max(30).optional(), make: z.string().trim().max(80).nullable().optional(), vehicleClass: z.enum(['BUS','MINIBUS','VAN','SHUTTLE_CAR','CAR']).optional(), capacity: z.number().int().positive().max(100).nullable().optional(), routeId: z.string().nullable().optional(), status: z.enum(['ACTIVE','INACTIVE','MAINTENANCE']).optional(), reason: z.string().trim().min(3).max(250).optional() }).safeParse(req.body);
  if (!parsed.success || !Object.keys(parsed.data || {}).some(key => key !== 'reason')) return res.status(400).json({ message: 'Provide valid vehicle changes and an optional reason.' });
  try {
    const school = await schoolFor(req);
    const vehicle = await prisma.$transaction(async tx => {
      const locked = await tx.$queryRaw`SELECT "id" FROM "Vehicle" WHERE "id" = ${req.params.id} AND "schoolId" = ${school.id} FOR UPDATE`;
      if (!locked.length) throw Object.assign(new Error('School-owned vehicle not found.'), { status: 404 });
      const before = await tx.vehicle.findFirst({ where: { id: req.params.id, schoolId: school.id } });
      const { reason, ...changes } = parsed.data;
      if (changes.routeId) {
        const route = await tx.transportRoute.findFirst({ where: routeForSchool(school.id, changes.routeId) });
        if (!route) throw Object.assign(new Error('Choose an active route for this school.'), { status: 400 });
      }
      const activeAssignments = await tx.transportAssignment.count({ where: { schoolId: school.id, vehicleId: before.id, status: 'ACTIVE' } });
      if (changes.capacity != null && changes.capacity < activeAssignments) throw Object.assign(new Error(`Capacity cannot be set below the ${activeAssignments} active student assignments.`), { status: 409 });
      if (changes.status && changes.status !== 'ACTIVE' && activeAssignments) throw Object.assign(new Error('End or move active student assignments before taking this vehicle out of service.'), { status: 409 });
      const data = { ...changes, ...(changes.name !== undefined ? { name: changes.name.toUpperCase() } : {}), ...(changes.registrationNo !== undefined ? { registrationNo: changes.registrationNo.toUpperCase() } : {}), ...(changes.make !== undefined ? { make: changes.make || null } : {}) };
      const saved = await tx.vehicle.update({ where: { id: before.id }, data });
      await tx.transportVehicleHistory.create({ data: { schoolId: school.id, vehicleId: saved.id, userId: req.user.id, action: 'UPDATED', before: vehicleSnapshot(before), after: vehicleSnapshot(saved), reason: reason || null } });
      await tx.auditLog.create({ data: { schoolId: school.id, userId: req.user.id, action: 'UPDATE_TRANSPORT_VEHICLE', entity: 'Vehicle', entityId: saved.id, details: { reason: reason || null } } });
      return saved;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    res.json({ vehicle });
  } catch (error) { res.status(error.code === 'P2002' ? 409 : error.status || 500).json({ message: error.code === 'P2002' ? 'That vehicle registration is already in use.' : error.message || 'Vehicle could not be updated.' }); }
});

router.get('/vehicles/:id/history', async (req, res) => {
  if (!authorize(req)) return;
  const school = await schoolFor(req);
  const vehicle = await prisma.vehicle.findFirst({ where: { id: req.params.id, schoolId: school.id }, select: { id: true } });
  if (!vehicle) return res.status(404).json({ message: 'School-owned vehicle not found.' });
  const history = await prisma.transportVehicleHistory.findMany({ where: { schoolId: school.id, vehicleId: vehicle.id }, include: { user: { select: { id: true, name: true, role: true } } }, orderBy: { createdAt: 'asc' } });
  res.json({ history });
});

router.post('/assignments', async (req, res) => {
  if (!authorize(req, res, true)) return;
  const parsed = z.object({ schoolId: z.string().optional(), studentRecordId: z.string().min(1), vehicleId: z.string().min(1), routeId: z.string().optional(), feeAmount: z.number().nonnegative().optional(), billingCycle: z.enum(['TERM','MONTH','YEAR']).default('TERM') }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: 'Choose a student and named vehicle and enter an optional fare.' });
  try {
    const school = await schoolFor(req);
    const [student, vehicle] = await Promise.all([
      prisma.moduleRecord.findFirst({ where: { id: parsed.data.studentRecordId, module: 'students', schoolId: school.id, deletedAt: null } }),
      prisma.vehicle.findFirst({ where: { id: parsed.data.vehicleId, OR: [{ schoolId: school.id }, { schoolId: null }] } })
    ]);
    if (!student) return res.status(404).json({ message: 'Student not found.' });
    if (!vehicle) return res.status(404).json({ message: 'Vehicle not found for this school.' });
    if (parsed.data.routeId && !await prisma.transportRoute.findFirst({ where: routeForSchool(school.id, parsed.data.routeId) })) return res.status(400).json({ message: 'Choose a valid route for this school.' });
    const admissionNumber = String(student.data?.['Admission number'] || '').trim().toUpperCase();
    if (!admissionNumber) return res.status(400).json({ message: 'Student is missing an admission number.' });
    const assignment = await prisma.$transaction(async tx => {
      const current = await tx.transportAssignment.findFirst({ where: { schoolId: school.id, studentRecordId: student.id, status: 'ACTIVE' } });
      if (current) throw Object.assign(new Error('This student already has an active vehicle assignment. End it before assigning another vehicle.'), { status: 409 });
      if (vehicle.capacity) {
        const occupants = await tx.transportAssignment.count({ where: { schoolId: school.id, vehicleId: vehicle.id, status: 'ACTIVE' } });
        if (occupants >= vehicle.capacity) throw Object.assign(new Error(`${vehicle.name || vehicle.registrationNo} has reached its ${vehicle.capacity}-student capacity.`), { status: 409 });
      }
      const effectiveRouteId = parsed.data.routeId || vehicle.routeId;
      const route = effectiveRouteId ? await tx.transportRoute.findFirst({ where: routeForSchool(school.id, effectiveRouteId) }) : null;
      if (effectiveRouteId && !route) throw Object.assign(new Error('The vehicle route is not available to this school.'), { status: 409 });
      const fare = parsed.data.feeAmount ?? Number(route?.fee || 0);
      const saved = await tx.transportAssignment.create({ data: {
        schoolId: school.id, studentRecordId: student.id, vehicleId: vehicle.id, routeId: effectiveRouteId || null,
        assignedById: req.user.id, feeAmount: new Prisma.Decimal(fare), billingCycle: parsed.data.billingCycle,
        activeKey: `student:${student.id}`
      }, include: { studentRecord: { select: { id: true, title: true, data: true } }, vehicle: true, route: true } });
      await tx.transportAssignmentHistory.create({ data: { schoolId: school.id, assignmentId: saved.id, userId: req.user.id, action: 'ASSIGNED', after: { ...assignmentSnapshot(saved), admissionNumber, studentRecordId: student.id } } });
      await tx.auditLog.create({ data: { schoolId: school.id, userId: req.user.id, action: 'ASSIGN_STUDENT_TRANSPORT', entity: 'TransportAssignment', entityId: saved.id, details: { admissionNumber, vehicleId: vehicle.id, feeAmount: Number(saved.feeAmount) } } });
      return saved;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    res.status(201).json({ assignment });
  } catch (error) { res.status(error.code === 'P2002' ? 409 : error.status || 500).json({ message: error.code === 'P2002' ? 'The student already has an active transport assignment.' : error.message || 'Transport assignment could not be saved.' }); }
});

router.post('/assignments/:id/end', async (req, res) => {
  if (!authorize(req, res, true)) return;
  try {
    const school = await schoolFor(req);
    const parsed = z.object({ reason: z.string().trim().min(3).max(250).optional() }).safeParse(req.body || {});
    if (!parsed.success) return res.status(400).json({ message: 'Enter a short reason for ending this assignment.' });
    const updated = await prisma.$transaction(async (tx) => {
      const locked = await tx.$queryRaw`SELECT "id" FROM "TransportAssignment" WHERE "id" = ${req.params.id} AND "schoolId" = ${school.id} FOR UPDATE`;
      if (!locked.length) throw Object.assign(new Error('Transport assignment not found.'), { status: 404 });
      const assignment = await tx.transportAssignment.findFirst({ where: { id: req.params.id, schoolId: school.id } });
      if (assignment.status !== 'ACTIVE') throw Object.assign(new Error('This transport assignment has already ended.'), { status: 409 });
      const saved = await tx.transportAssignment.update({ where: { id: assignment.id }, data: { status: 'ENDED', endedAt: new Date(), activeKey: null } });
      await tx.transportAssignmentHistory.create({ data: { schoolId: school.id, assignmentId: assignment.id, userId: req.user.id, action: 'ENDED', before: assignmentSnapshot(assignment), after: assignmentSnapshot(saved), reason: parsed.data.reason || null } });
      await tx.auditLog.create({ data: { schoolId: school.id, userId: req.user.id, action: 'END_STUDENT_TRANSPORT', entity: 'TransportAssignment', entityId: assignment.id, details: { reason: parsed.data.reason || null } } });
      return saved;
    });
    res.json({ assignment: updated });
  } catch (error) { res.status(error.status || 500).json({ message: error.message || 'Assignment could not be ended.' }); }
});

export default router;
