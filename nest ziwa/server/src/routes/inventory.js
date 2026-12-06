import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../db.js';
import { resolveRequestSchool } from '../utils/schoolScope.js';
import { isValidStockQuantity, nextStockBalance, stockMovementError } from '../utils/inventoryLedger.js';

const router = Router();
const READ_ROLES = ['SYSTEM_OWNER', 'SYSTEM_ADMIN', 'HEADTEACHER', 'BURSAR', 'STOREKEEPER', 'DIRECTOR'];
const WRITE_ROLES = ['SYSTEM_OWNER', 'SYSTEM_ADMIN', 'HEADTEACHER', 'STOREKEEPER'];
const itemInput = z.object({
  itemCode: z.string().trim().min(1).max(40),
  name: z.string().trim().min(2).max(120),
  category: z.string().trim().min(2).max(80),
  unit: z.string().trim().min(1).max(30).default('pieces'),
  reorderLevel: z.number().finite().min(0).max(999999999.999).default(0),
  openingQuantity: z.number().finite().min(0).max(999999999.999).default(0),
}).refine(data => isValidStockQuantity(data.reorderLevel, { allowZero: true }) && isValidStockQuantity(data.openingQuantity, { allowZero: true }), { message: 'Quantity values can have up to three decimal places.' });
const movementInput = z.object({
  movementType: z.enum(['RECEIPT', 'ISSUE', 'ADJUSTMENT']),
  direction: z.enum(['IN', 'OUT']),
  quantity: z.number().finite().positive().max(999999999.999),
  referenceCode: z.string().trim().min(2).max(80),
  note: z.string().trim().max(500).optional().default(''),
}).refine(data => isValidStockQuantity(data.quantity), { message: 'Quantity must be positive and use at most three decimal places.' });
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
  if (!parsed.success) return res.status(400).json({ message: 'Enter a valid movement type, direction, positive quantity, and unique reference.' });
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

export default router;
