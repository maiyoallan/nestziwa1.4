import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../db.js';
import { resolveRequestSchool } from '../utils/schoolScope.js';
import { calculateProcurementReceipt, calculateStockCount, isValidStockQuantity, nextStockBalance, stockMovementError } from '../utils/inventoryLedger.js';

const router = Router();
const READ_ROLES = ['SYSTEM_OWNER', 'SYSTEM_ADMIN', 'HEADTEACHER', 'BURSAR', 'STOREKEEPER', 'DIRECTOR'];
const WRITE_ROLES = ['SYSTEM_OWNER', 'SYSTEM_ADMIN', 'HEADTEACHER', 'STOREKEEPER'];
const COUNT_APPROVER_ROLES = ['SYSTEM_OWNER', 'SYSTEM_ADMIN', 'HEADTEACHER'];
const itemInput = z.object({
  itemCode: z.string().trim().min(1).max(40),
  name: z.string().trim().min(2).max(120),
  category: z.string().trim().min(2).max(80),
  unit: z.string().trim().min(1).max(30).default('pieces'),
  reorderLevel: z.number().finite().min(0).max(999999999.999).default(0),
  openingQuantity: z.number().finite().min(0).max(999999999.999).default(0),
}).refine(data => isValidStockQuantity(data.reorderLevel, { allowZero: true }) && isValidStockQuantity(data.openingQuantity, { allowZero: true }), { message: 'Quantity values can have up to three decimal places.' });
const movementInput = z.object({
  movementType: z.enum(['RECEIPT', 'ISSUE']),
  direction: z.enum(['IN', 'OUT']),
  quantity: z.number().finite().positive().max(999999999.999),
  referenceCode: z.string().trim().min(2).max(80),
  note: z.string().trim().max(500).optional().default(''),
}).refine(data => isValidStockQuantity(data.quantity), { message: 'Quantity must be positive and use at most three decimal places.' });
const procurementReceiptInput = z.object({
  itemId: z.string().min(1).max(100),
  quantity: z.number().finite().positive().max(999999999.999),
  referenceCode: z.string().trim().min(2).max(80),
  note: z.string().trim().max(500).optional().default(''),
}).refine(data => isValidStockQuantity(data.quantity), { message: 'Quantity must be positive and use at most three decimal places.' });
const stockCountInput = z.object({ countedQuantity: z.number().finite().min(0).max(999999999.999), reason: z.string().trim().min(3).max(240) })
  .refine(data => isValidStockQuantity(data.countedQuantity, { allowZero: true }), { message: 'Counted quantity must use at most three decimal places.' });
const jsonItem = item => ({ ...item, reorderLevel: Number(item.reorderLevel), currentQuantity: Number(item.currentQuantity) });
const jsonMovement = movement => ({ ...movement, quantity: Number(movement.quantity) });

function requireRole(req, res, roles) {
  if (roles.includes(req.user?.role)) return true;
  res.status(403).json({ message: 'You do not have permission to access school inventory.' });
  return false;
}

router.get('/', async (req, res) => {
  if (!requireRole(req, res, READ_ROLES)) return;
  const school = await resolveRequestSchool(req);
  const items = await prisma.stockItem.findMany({
    where: { schoolId: school.id, archivedAt: null },
    orderBy: [{ category: 'asc' }, { name: 'asc' }],
    include: { movements: { orderBy: { createdAt: 'desc' }, take: 8, include: { recordedBy: { select: { name: true } } } } },
  });
  res.json({ school: { id: school.id, name: school.name }, items: items.map(item => ({ ...jsonItem(item), movements: item.movements.map(jsonMovement) })) });
});

router.get('/archived', async (req, res) => {
  if (!requireRole(req, res, READ_ROLES)) return;
  const school = await resolveRequestSchool(req);
  const items = await prisma.stockItem.findMany({ where: { schoolId: school.id, archivedAt: { not: null } }, orderBy: { archivedAt: 'desc' } });
  res.json({ items: items.map(jsonItem) });
});

router.post('/items', async (req, res) => {
  if (!requireRole(req, res, WRITE_ROLES)) return;
  const parsed = itemInput.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: 'Enter a valid item code, name, category, unit, and non-negative stock thresholds.' });
  const school = await resolveRequestSchool(req);
  const values = parsed.data;
  try {
    const item = await prisma.$transaction(async tx => {
      const created = await tx.stockItem.create({ data: {
        schoolId: school.id, itemCode: values.itemCode.toUpperCase(), name: values.name,
        category: values.category.toUpperCase(), unit: values.unit, reorderLevel: values.reorderLevel,
        currentQuantity: values.openingQuantity, createdById: req.user.id,
      } });
      if (values.openingQuantity > 0) {
        await tx.stockMovement.create({ data: {
          schoolId: school.id, itemId: created.id, movementType: 'OPENING', direction: 'IN',
          quantity: values.openingQuantity, referenceCode: `OPEN-${created.id}`, note: 'Opening balance', recordedById: req.user.id,
        } });
      }
      await tx.auditLog.create({ data: { schoolId: school.id, userId: req.user.id, action: 'CREATE_STOCK_ITEM', entity: 'StockItem', entityId: created.id, details: { itemCode: created.itemCode } } });
      return created;
    });
    res.status(201).json({ item: jsonItem(item) });
  } catch (error) {
    if (error.code === 'P2002') return res.status(409).json({ message: 'That item code already exists in this school.' });
    throw error;
  }
});

router.post('/items/:itemId/movements', async (req, res) => {
  if (!requireRole(req, res, WRITE_ROLES)) return;
  const parsed = movementInput.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: 'Enter a receipt or issue, positive quantity, and unique reference. Physical count adjustments require independent approval.' });
  const { movementType, direction, quantity, referenceCode, note } = parsed.data;
  const typeError = stockMovementError(movementType, direction);
  if (typeError) return res.status(400).json({ message: typeError });
  const school = await resolveRequestSchool(req);
  try {
    const movement = await prisma.$transaction(async tx => {
      const locked = await tx.$queryRaw`SELECT "id" FROM "StockItem" WHERE "id" = ${req.params.itemId} AND "schoolId" = ${school.id} AND "archivedAt" IS NULL FOR UPDATE`;
      if (!locked.length) throw Object.assign(new Error('Active inventory item not found in this school.'), { status: 404 });
      const item = await tx.stockItem.findUnique({ where: { id: req.params.itemId } });
      const current = Number(item.currentQuantity);
      const next = nextStockBalance(current, quantity, direction);
      const saved = await tx.stockMovement.create({ data: {
        schoolId: school.id, itemId: item.id, movementType, direction, quantity,
        referenceCode: referenceCode.toUpperCase(), note: note || null, recordedById: req.user.id,
      } });
      await tx.stockItem.update({ where: { id: item.id }, data: { currentQuantity: next } });
      await tx.auditLog.create({ data: { schoolId: school.id, userId: req.user.id, action: `STOCK_${movementType}`, entity: 'StockItem', entityId: item.id, details: { referenceCode: saved.referenceCode, direction, quantity } } });
      return saved;
    }, { isolationLevel: 'Serializable' });
    res.status(201).json({ movement: jsonMovement(movement) });
  } catch (error) {
    if (error.code === 'P2002') return res.status(409).json({ message: 'That stock reference has already been recorded in this school.' });
    if (error.code === 'P2034') return res.status(409).json({ message: 'Another stock update was recorded at the same time. Reload the balance and retry with the same reference.' });
    if (error.status) return res.status(error.status).json({ message: error.message });
    throw error;
  }
});

router.get('/counts', async (req, res) => {
  if (!requireRole(req, res, READ_ROLES)) return;
  const school = await resolveRequestSchool(req);
  const status = ['PENDING', 'APPROVED', 'REJECTED', 'NO_VARIANCE', 'STALE'].includes(String(req.query.status || '').toUpperCase())
    ? String(req.query.status).toUpperCase() : undefined;
  const counts = await prisma.stockCount.findMany({
    where: { schoolId: school.id, ...(status ? { status } : {}) },
    include: { item: { select: { id: true, itemCode: true, name: true, unit: true } }, recordedBy: { select: { id: true, name: true } }, approvedBy: { select: { id: true, name: true } } },
    orderBy: { createdAt: 'desc' }, take: 500,
  });
  res.json({ counts: counts.map(row => ({ ...row, expectedQuantity: Number(row.expectedQuantity), countedQuantity: Number(row.countedQuantity), variance: Number(row.variance) })) });
});

router.post('/items/:itemId/counts', async (req, res) => {
  if (!requireRole(req, res, WRITE_ROLES)) return;
  const parsed = stockCountInput.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: 'Enter the physical quantity and a reason for the stock count.' });
  const school = await resolveRequestSchool(req);
  try {
    const count = await prisma.$transaction(async tx => {
      const locked = await tx.$queryRaw`SELECT "id" FROM "StockItem" WHERE "id" = ${req.params.itemId} AND "schoolId" = ${school.id} AND "archivedAt" IS NULL FOR UPDATE`;
      if (!locked.length) throw Object.assign(new Error('Active inventory item not found in this school.'), { status: 404 });
      const item = await tx.stockItem.findUnique({ where: { id: req.params.itemId } });
      const physical = calculateStockCount(Number(item.currentQuantity), parsed.data.countedQuantity);
      const saved = await tx.stockCount.create({ data: {
        schoolId: school.id, itemId: item.id, expectedQuantity: physical.expected,
        countedQuantity: physical.counted, variance: physical.variance, reason: parsed.data.reason,
        status: physical.variance === 0 ? 'NO_VARIANCE' : 'PENDING', recordedById: req.user.id,
      }, include: { item: { select: { id: true, itemCode: true, name: true, unit: true } }, recordedBy: { select: { id: true, name: true } } } });
      await tx.auditLog.create({ data: { schoolId: school.id, userId: req.user.id, action: 'RECORD_STOCK_COUNT', entity: 'StockCount', entityId: saved.id, details: { itemId: item.id, expectedQuantity: physical.expected, countedQuantity: physical.counted, variance: physical.variance, status: saved.status, reason: parsed.data.reason } } });
      return saved;
    }, { isolationLevel: 'Serializable' });
    res.status(201).json({ count: { ...count, expectedQuantity: Number(count.expectedQuantity), countedQuantity: Number(count.countedQuantity), variance: Number(count.variance) } });
  } catch (error) {
    if (error.code === 'P2034') return res.status(409).json({ message: 'The stock balance changed during the count. Reload it and record the physical count again.' });
    if (error.status) return res.status(error.status).json({ message: error.message });
    throw error;
  }
});

router.post('/counts/:countId/approve', async (req, res) => {
  if (!requireRole(req, res, COUNT_APPROVER_ROLES)) return;
  const school = await resolveRequestSchool(req);
  try {
    const result = await prisma.$transaction(async tx => {
      const lockedCount = await tx.$queryRaw`SELECT "id" FROM "StockCount" WHERE "id" = ${req.params.countId} AND "schoolId" = ${school.id} AND "status" = 'PENDING' FOR UPDATE`;
      if (!lockedCount.length) return { missing: true };
      const count = await tx.stockCount.findUnique({ where: { id: req.params.countId } });
      if (count.recordedById === req.user.id) throw Object.assign(new Error('A different authorized person must approve this physical count.'), { status: 403 });
      const lockedItem = await tx.$queryRaw`SELECT "id" FROM "StockItem" WHERE "id" = ${count.itemId} AND "schoolId" = ${school.id} AND "archivedAt" IS NULL FOR UPDATE`;
      if (!lockedItem.length) throw Object.assign(new Error('The counted inventory item is unavailable or archived.'), { status: 409 });
      const item = await tx.stockItem.findUnique({ where: { id: count.itemId } });
      const currentMilli = Math.round(Number(item.currentQuantity) * 1000);
      const expectedMilli = Math.round(Number(count.expectedQuantity) * 1000);
      if (currentMilli !== expectedMilli) {
        const stale = await tx.stockCount.update({ where: { id: count.id }, data: { status: 'STALE' } });
        await tx.auditLog.create({ data: { schoolId: school.id, userId: req.user.id, action: 'STALE_STOCK_COUNT', entity: 'StockCount', entityId: count.id, details: { expectedQuantity: expectedMilli / 1000, actualQuantity: currentMilli / 1000 } } });
        return { stale };
      }
      const physical = calculateStockCount(currentMilli / 1000, Number(count.countedQuantity));
      if (!physical.variance) throw Object.assign(new Error('This count has no variance to approve.'), { status: 409 });
      const next = nextStockBalance(currentMilli / 1000, physical.quantity, physical.direction);
      const movement = await tx.stockMovement.create({ data: {
        schoolId: school.id, itemId: item.id, sourceStockCountId: count.id,
        movementType: 'ADJUSTMENT', direction: physical.direction, quantity: physical.quantity, referenceCode: `COUNT-${count.id}`,
        note: `Approved physical count: ${count.reason}`, recordedById: req.user.id,
      } });
      await tx.stockItem.update({ where: { id: item.id }, data: { currentQuantity: next } });
      const approved = await tx.stockCount.update({ where: { id: count.id }, data: { status: 'APPROVED', approvedById: req.user.id, approvedAt: new Date() } });
      await tx.auditLog.create({ data: { schoolId: school.id, userId: req.user.id, action: 'APPROVE_STOCK_COUNT', entity: 'StockCount', entityId: count.id, details: { itemId: item.id, movementId: movement.id, expectedQuantity: currentMilli / 1000, countedQuantity: physical.counted, variance: physical.variance, recorderId: count.recordedById } } });
      return { approved, movement };
    }, { isolationLevel: 'Serializable' });
    if (result.missing) return res.status(404).json({ message: 'Pending physical count not found in this school.' });
    if (result.stale) return res.status(409).json({ message: 'The recorded balance changed after this count. A new physical count is required.', count: result.stale });
    res.json({ count: result.approved, movement: jsonMovement(result.movement) });
  } catch (error) {
    if (error.code === 'P2002') return res.status(409).json({ message: 'This count already has a stock movement.' });
    if (error.code === 'P2034') return res.status(409).json({ message: 'This count or stock balance changed concurrently. Reload and retry.' });
    if (error.status) return res.status(error.status).json({ message: error.message });
    throw error;
  }
});

router.post('/counts/:countId/reject', async (req, res) => {
  if (!requireRole(req, res, COUNT_APPROVER_ROLES)) return;
  const reason = z.string().trim().min(3).max(240).safeParse(req.body?.reason);
  if (!reason.success) return res.status(400).json({ message: 'Provide a reason for rejecting this stock count.' });
  const school = await resolveRequestSchool(req);
  const result = await prisma.$transaction(async tx => {
    const locked = await tx.$queryRaw`SELECT "id" FROM "StockCount" WHERE "id" = ${req.params.countId} AND "schoolId" = ${school.id} AND "status" = 'PENDING' FOR UPDATE`;
    if (!locked.length) return null;
    const count = await tx.stockCount.findUnique({ where: { id: req.params.countId } });
    if (count.recordedById === req.user.id) throw Object.assign(new Error('A different authorized person must review this physical count.'), { status: 403 });
    const updated = await tx.stockCount.update({ where: { id: count.id }, data: { status: 'REJECTED', approvedById: req.user.id, approvedAt: new Date(), reviewNote: reason.data } });
    await tx.auditLog.create({ data: { schoolId: school.id, userId: req.user.id, action: 'REJECT_STOCK_COUNT', entity: 'StockCount', entityId: count.id, details: { itemId: count.itemId, reviewReason: reason.data } } });
    return updated;
  });
  if (!result) return res.status(404).json({ message: 'Pending physical count not found in this school.' });
  res.json({ count: result });
});

router.post('/procurement/:recordId/receive', async (req, res) => {
  if (!requireRole(req, res, WRITE_ROLES)) return;
  const parsed = procurementReceiptInput.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: 'Choose a stock item and enter a valid received quantity and unique delivery reference.' });
  const school = await resolveRequestSchool(req);
  const input = parsed.data;
  try {
    const receipt = await prisma.$transaction(async tx => {
      const lockedOrder = await tx.$queryRaw`SELECT "id" FROM "ModuleRecord" WHERE "id" = ${req.params.recordId} AND "schoolId" = ${school.id} AND "module" = 'procurement' AND "deletedAt" IS NULL FOR UPDATE`;
      if (!lockedOrder.length) throw Object.assign(new Error('Procurement record not found in this school.'), { status: 404 });
      const order = await tx.moduleRecord.findUnique({ where: { id: req.params.recordId } });
      const data = order.data || {};
      const status = String(data.Status || '').trim().toUpperCase();
      if (!['APPROVED', 'ORDERED', 'PARTIALLY RECEIVED'].includes(status)) throw Object.assign(new Error('Only approved or ordered procurement can be received.'), { status: 409 });
      const planned = Number(data.Quantity);
      if (!isValidStockQuantity(planned)) throw Object.assign(new Error('Procurement quantity is missing or invalid. Correct the purchase record before receiving goods.'), { status: 400 });
      const previous = await tx.stockMovement.findMany({ where: { schoolId: school.id, sourceRecordId: order.id, movementType: 'PROCUREMENT_RECEIPT' }, select: { quantity: true } });
      const receivedMilli = previous.reduce((sum, row) => sum + Math.round(Number(row.quantity) * 1000), 0);
      const progress = calculateProcurementReceipt(planned, receivedMilli / 1000, input.quantity);
      const lockedItem = await tx.$queryRaw`SELECT "id" FROM "StockItem" WHERE "id" = ${input.itemId} AND "schoolId" = ${school.id} AND "archivedAt" IS NULL FOR UPDATE`;
      if (!lockedItem.length) throw Object.assign(new Error('Active stock item not found in this school.'), { status: 404 });
      const item = await tx.stockItem.findUnique({ where: { id: input.itemId } });
      const procurementName = String(data.Item || '').trim().toUpperCase();
      if (!procurementName || ![item.name, item.itemCode].some(value => String(value).trim().toUpperCase() === procurementName)) {
        throw Object.assign(new Error('The selected stock item must match the item named on the procurement record.'), { status: 400 });
      }
      const current = Number(item.currentQuantity);
      const next = nextStockBalance(current, input.quantity, 'IN');
      const saved = await tx.stockMovement.create({ data: {
        schoolId: school.id, itemId: item.id, sourceRecordId: order.id,
        movementType: 'PROCUREMENT_RECEIPT', direction: 'IN', quantity: input.quantity,
        referenceCode: input.referenceCode.toUpperCase(), note: input.note || null, recordedById: req.user.id,
      } });
      const updatedItem = await tx.stockItem.update({ where: { id: item.id }, data: { currentQuantity: next } });
      const nextStatus = progress.complete ? 'RECEIVED' : 'PARTIALLY RECEIVED';
      const updatedOrder = await tx.moduleRecord.update({ where: { id: order.id }, data: { data: { ...data, 'Received quantity': progress.received, Status: nextStatus } } });
      await tx.recordHistory.create({ data: { recordId: order.id, userId: req.user.id, action: 'PROCUREMENT_RECEIPT', before: { title: order.title, data }, after: { title: updatedOrder.title, data: updatedOrder.data }, reason: input.note || null } });
      await tx.auditLog.create({ data: { schoolId: school.id, userId: req.user.id, action: 'PROCUREMENT_STOCK_RECEIPT', entity: 'StockMovement', entityId: saved.id, details: { procurementRecordId: order.id, itemId: item.id, referenceCode: saved.referenceCode, quantity: input.quantity } } });
      return { movement: saved, item: updatedItem, procurement: updatedOrder };
    }, { isolationLevel: 'Serializable' });
    res.status(201).json({ movement: jsonMovement(receipt.movement), item: jsonItem(receipt.item), procurement: receipt.procurement });
  } catch (error) {
    if (error.code === 'P2002') return res.status(409).json({ message: 'That receipt reference has already been recorded in this school.' });
    if (error.code === 'P2034') return res.status(409).json({ message: 'This order or stock balance changed concurrently. Reload the balance and retry with a new receipt reference.' });
    if (error.status) return res.status(error.status).json({ message: error.message });
    throw error;
  }
});

router.post('/items/:itemId/archive', async (req, res) => {
  if (!requireRole(req, res, WRITE_ROLES)) return;
  const reason = z.string().trim().min(3).max(240).safeParse(req.body?.reason);
  if (!reason.success) return res.status(400).json({ message: 'Provide a short reason for archiving this inventory item.' });
  const school = await resolveRequestSchool(req);
  const result = await prisma.$transaction(async tx => {
    const item = await tx.stockItem.findFirst({ where: { id: req.params.itemId, schoolId: school.id, archivedAt: null } });
    if (!item) return null;
    const updated = await tx.stockItem.update({ where: { id: item.id }, data: { archivedAt: new Date() } });
    await tx.auditLog.create({ data: { schoolId: school.id, userId: req.user.id, action: 'ARCHIVE_STOCK_ITEM', entity: 'StockItem', entityId: item.id, details: { reason: reason.data } } });
    return updated;
  });
  if (!result) return res.status(404).json({ message: 'Active inventory item not found in this school.' });
  res.json({ item: jsonItem(result) });
});

router.post('/items/:itemId/restore', async (req, res) => {
  if (!requireRole(req, res, WRITE_ROLES)) return;
  const reason = z.string().trim().min(3).max(240).safeParse(req.body?.reason);
  if (!reason.success) return res.status(400).json({ message: 'Provide a short reason for restoring this inventory item.' });
  const school = await resolveRequestSchool(req);
  try {
    const result = await prisma.$transaction(async tx => {
      const locked = await tx.$queryRaw`SELECT "id" FROM "StockItem" WHERE "id" = ${req.params.itemId} AND "schoolId" = ${school.id} AND "archivedAt" IS NOT NULL FOR UPDATE`;
      if (!locked.length) return null;
      const item = await tx.stockItem.findUnique({ where: { id: req.params.itemId } });
      const collision = await tx.stockItem.findFirst({ where: { schoolId: school.id, archivedAt: null, id: { not: item.id }, name: { equals: item.name, mode: 'insensitive' }, unit: { equals: item.unit, mode: 'insensitive' } } });
      if (collision) throw Object.assign(new Error(`An active ${collision.name} item already exists with unit ${collision.unit}.`), { status: 409 });
      const movements = await tx.stockMovement.findMany({ where: { schoolId: school.id, itemId: item.id }, select: { direction: true, quantity: true } });
      const balanceMilli = movements.reduce((total, movement) => total + (movement.direction === 'IN' ? 1 : -1) * Math.round(Number(movement.quantity) * 1000), 0);
      if (balanceMilli < 0 || balanceMilli > 999999999999) throw Object.assign(new Error('The movement ledger does not produce a valid non-negative balance. Item remains archived for review.'), { status: 409 });
      const updated = await tx.stockItem.update({ where: { id: item.id }, data: { archivedAt: null, currentQuantity: balanceMilli / 1000 } });
      await tx.auditLog.create({ data: { schoolId: school.id, userId: req.user.id, action: 'RESTORE_STOCK_ITEM', entity: 'StockItem', entityId: item.id, details: { reason: reason.data, previousQuantity: Number(item.currentQuantity), ledgerQuantity: balanceMilli / 1000, movementCount: movements.length } } });
      return updated;
    }, { isolationLevel: 'Serializable' });
    if (!result) return res.status(404).json({ message: 'Archived inventory item not found in this school.' });
    res.json({ item: jsonItem(result) });
  } catch (error) {
    if (error.code === 'P2034') return res.status(409).json({ message: 'This inventory item changed concurrently. Reload and try again.' });
    if (error.status) return res.status(error.status).json({ message: error.message });
    throw error;
  }
});

export default router;
