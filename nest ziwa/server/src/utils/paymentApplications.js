import { feeAllocationForRecord } from './feeAllocation.js';

const cents = value => Math.max(0, Math.round(Number(value || 0) * 100));

// Applies a verified receipt to oldest matching school charges. Any overpayment
// remains unapplied credit, while a receipt can be split across several bills.
export function applyPaymentToCharges({ charges, priorPayments, paymentAmount, allocation }) {
  const ordered = (charges || [])
    .filter(row => row.module === 'fees' && feeAllocationForRecord(row) === allocation && !['CANCELLED', 'WAIVED', 'REJECTED'].includes(String(row.data?.Status || '').toUpperCase()))
    .map(row => ({ row, remaining: cents(row.data?.['Amount (KES)'] ?? row.data?.Amount) }))
    .filter(item => item.remaining > 0)
    .sort((a, b) => new Date(a.row.createdAt || 0) - new Date(b.row.createdAt || 0) || a.row.id.localeCompare(b.row.id));

  let prior = (priorPayments || []).filter(row => row.module === 'payments' && feeAllocationForRecord(row) === allocation && !row.data?.['In-kind item'] && String(row.data?.Method || '').toUpperCase() !== 'IN-KIND' && (!row.data?.['Verification status'] || row.data['Verification status'] === 'VERIFIED_BALANCED') && !['CANCELLED', 'VOID', 'REVERSED', 'REJECTED'].includes(String(row.data?.Status || '').toUpperCase())).reduce((sum, row) => sum + cents(row.data?.['Amount (KES)'] ?? row.data?.Amount), 0);

  for (const item of ordered) {
    const applied = Math.min(prior, item.remaining);
    item.remaining -= applied;
    prior -= applied;
  }

  let current = cents(paymentAmount);
  const applications = [];
  for (const item of ordered) {
    if (!current) break;
    const applied = Math.min(current, item.remaining);
    if (applied) applications.push({ feeRecordId: item.row.id, amount: applied / 100 });
    current -= applied;
  }
  return { applications, unappliedAmount: current / 100 };
}
