import { Router } from 'express';
import { z } from 'zod';
import { Prisma } from '@prisma/client';
import { prisma } from '../db.js';
import { resolveRequestSchool } from '../utils/schoolScope.js';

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
      prisma.transportRoute.findMany({ where: { OR: [{ schoolId: school.id }, { schoolId: null }], isActive: true }, orderBy: { name: 'asc' } }),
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

router.post('/routes', async (req, res) => {
  if (!authorize(req, res, true)) return;
  const parsed = z.object({ name: z.string().trim().min(2).max(100), description: z.string().trim().max(250).optional(), fee: z.number().nonnegative().optional() }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: 'Enter a route name and optional fee.' });
  try {
    const school = await schoolFor(req);
    const route = await prisma.$transaction(async (tx) => {
      const saved = await tx.transportRoute.create({ data: { schoolId: school.id, name: parsed.data.name.toUpperCase(), description: parsed.data.description || null, fee: parsed.data.fee === undefined ? null : new Prisma.Decimal(parsed.data.fee) } });
      await tx.auditLog.create({ data: { schoolId: school.id, userId: req.user.id, action: 'CREATE_TRANSPORT_ROUTE', entity: 'TransportRoute', entityId: saved.id } });
      return saved;
    });
    res.status(201).json({ route });
  } catch { res.status(409).json({ message: 'That route could not be created.' }); }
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
      await tx.auditLog.create({ data: { schoolId: school.id, userId: req.user.id, action: 'CREATE_TRANSPORT_VEHICLE', entity: 'Vehicle', entityId: saved.id, details: { name: saved.name, vehicleClass: saved.vehicleClass } } });
      return saved;
    });
    res.status(201).json({ vehicle });
  } catch (error) { res.status(error.code === 'P2002' ? 409 : error.status || 500).json({ message: error.code === 'P2002' ? 'That vehicle registration is already in use.' : error.message || 'Vehicle could not be created.' }); }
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
      await tx.auditLog.create({ data: { userId: req.user.id, action: 'END_STUDENT_TRANSPORT', entity: 'TransportAssignment', entityId: assignment.id, details: { reason: parsed.data.reason || null } } });
      return saved;
    });
    res.json({ assignment: updated });
  } catch (error) { res.status(error.status || 500).json({ message: error.message || 'Assignment could not be ended.' }); }
});

export default router;
