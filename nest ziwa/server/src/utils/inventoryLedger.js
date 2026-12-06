export function isValidStockQuantity(value, { allowZero = false } = {}) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 999999999.999) return false;
  if (!allowZero && value <= 0) return false;
  const scaled = value * 1000;
  return Number.isSafeInteger(Math.round(scaled)) && Math.abs(scaled - Math.round(scaled)) < 0.000001;
}

export function stockMovementError(type, direction) {
  if (!['RECEIPT', 'ISSUE', 'ADJUSTMENT'].includes(type)) return 'Unknown stock movement type.';
  if (!['IN', 'OUT'].includes(direction)) return 'Choose whether stock is increasing or decreasing.';
  if (type === 'RECEIPT' && direction !== 'IN') return 'Receipts increase stock.';
  if (type === 'ISSUE' && direction !== 'OUT') return 'Issues decrease stock.';
  return '';
}

export function inKindStockItemCode(item, unit) {
  const itemPart = String(item || '').toUpperCase().replace(/[^A-Z0-9]+/g, '-').replace(/^-|-$/g, '');
  const unitPart = String(unit || '').toUpperCase().replace(/[^A-Z0-9]+/g, '-').replace(/^-|-$/g, '');
  return `INKIND-${itemPart}-${unitPart}`.slice(0, 40);
}

export function nextStockBalance(current, quantity, direction) {
  if (!Number.isFinite(current) || !isValidStockQuantity(quantity)) throw new Error('Stock quantities must be positive values with at most three decimal places.');
  const currentMilli = Math.round(current * 1000);
  const quantityMilli = Math.round(quantity * 1000);
  const nextMilli = currentMilli + (direction === 'IN' ? quantityMilli : -quantityMilli);
  if (nextMilli < 0) throw Object.assign(new Error('This issue would make the stock balance negative.'), { status: 409 });
  return nextMilli / 1000;
}

export function calculateProcurementReceipt(planned, alreadyReceived, quantity) {
  if (!isValidStockQuantity(planned) || !isValidStockQuantity(quantity)) throw new Error('Ordered and received quantities must be positive values with at most three decimal places.');
  if (!isValidStockQuantity(alreadyReceived, { allowZero: true })) throw new Error('Previously received quantity is invalid.');
  const plannedMilli = Math.round(planned * 1000);
  const totalMilli = Math.round(alreadyReceived * 1000) + Math.round(quantity * 1000);
  if (totalMilli > plannedMilli) throw Object.assign(new Error(`This receipt exceeds the remaining quantity of ${(plannedMilli - Math.round(alreadyReceived * 1000)) / 1000}.`), { status: 409 });
  return { received: totalMilli / 1000, remaining: (plannedMilli - totalMilli) / 1000, complete: totalMilli === plannedMilli };
}
