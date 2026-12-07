import { createHash } from 'node:crypto';

const cents = value => Math.round(Number(value) * 100);

export function normalizeSharedPaymentSplits(splits, totalAmount) {
  if (!Array.isArray(splits) || splits.length < 1 || splits.length > 30) return { error: 'Add between one and thirty student/account allocations.' };
  const seen = new Set(), normalized = [];
  for (const split of splits) {
    const studentRecordId = String(split.studentRecordId || '').trim();
    const allocation = String(split.allocation || '').trim().toUpperCase();
    const amount = Number(split.amount);
    if (!studentRecordId || !['TUITION', 'TRANSPORT', 'OTHER_FEES'].includes(allocation) || !Number.isFinite(amount) || amount <= 0) return { error: 'Each allocation requires a student, fee category, and positive amount.' };
    const key = `${studentRecordId}:${allocation}`;
    if (seen.has(key)) return { error: 'A student may appear only once per fee category in a shared receipt.' };
    seen.add(key);
    normalized.push({ studentRecordId, allocation, cents: cents(amount) });
  }
  const amountCents = cents(totalAmount);
  if (!Number.isSafeInteger(amountCents) || amountCents <= 0) return { error: 'Enter a positive total receipt amount.' };
  const allocatedCents = normalized.reduce((sum, row) => sum + row.cents, 0);
  if (allocatedCents > amountCents) return { error: 'The allocations cannot exceed the original receipt amount.' };
  return { splits: normalized.map(row => ({ ...row, amount: row.cents / 100 })), totalAmount: amountCents / 100, allocatedAmount: allocatedCents / 100, unallocatedAmount: (amountCents - allocatedCents) / 100 };
}

export function sharedPaymentFingerprint({ channel, transactionCode, amount, explanation = '', splits }) {
  const data = {
    channel: String(channel).toUpperCase(), transactionCode: String(transactionCode).trim().toUpperCase(),
    amount: cents(amount), explanation: String(explanation).trim(),
    splits: [...splits].map(row => ({ studentRecordId: row.studentRecordId, allocation: row.allocation, amount: cents(row.amount) })).sort((a, b) => `${a.studentRecordId}:${a.allocation}`.localeCompare(`${b.studentRecordId}:${b.allocation}`)),
  };
  return createHash('sha256').update(JSON.stringify(data)).digest('hex');
}
