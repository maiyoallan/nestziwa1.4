export const FEE_ALLOCATIONS = Object.freeze(['TUITION', 'TRANSPORT', 'OTHER_FEES']);

export function normalizeFeeAllocation(value) {
  const text = String(value ?? '').trim().toUpperCase().replace(/[ -]+/g, '_');
  if (['TRANSPORT', 'BUS', 'TRANSPORT_FEES'].includes(text)) return 'TRANSPORT';
  if (['OTHER', 'OTHER_FEE', 'OTHER_FEES', 'MISC', 'MISCELLANEOUS'].includes(text)) return 'OTHER_FEES';
  if (['TUITION', 'SCHOOL_FEES', 'SCHOOL_FEE', 'FEES'].includes(text)) return 'TUITION';
  return null;
}

// Explicit fee type wins. Text heuristics classify legacy fee rows; unknown rows
// remain tuition for backwards compatibility with historical school ledgers.
export function feeAllocationForRecord(row) {
  const data = row?.data || {};
  const explicit = normalizeFeeAllocation(data['Fee type'] ?? data.allocation ?? data.Allocation);
  if (explicit) return explicit;
  const legacyLabel = `${row?.title || ''} ${data.Category || ''}`.toUpperCase();
  if (legacyLabel.includes('TRANSPORT')) return 'TRANSPORT';
  if (legacyLabel.includes('OTHER FEE') || legacyLabel.includes('MISCELLANEOUS')) return 'OTHER_FEES';
  return 'TUITION';
}

export function emptyFeeBuckets() {
  return Object.fromEntries(FEE_ALLOCATIONS.map(allocation => [allocation, { fees: 0, paid: 0 }]));
}

export function addFeeLedgerRow(buckets, row) {
  const data = row?.data || {};
  if (row?.module === 'payments' && (data['In-kind item'] || String(data.Method || '').trim().toUpperCase() === 'IN-KIND')) return;
  const bucket = buckets[feeAllocationForRecord(row)];
  const amount = Number(data['Amount (KES)'] ?? data.Amount ?? 0);
  if (!Number.isFinite(amount) || amount < 0) return;
  const status = String(data.Status || '').toUpperCase();
  if (row.module === 'fees' && !['CANCELLED', 'WAIVED', 'REJECTED'].includes(status)) bucket.fees += amount;
  if (row.module === 'payments') {
    const verification = String(data['Verification status'] || '').toUpperCase();
    if ((!verification || verification === 'VERIFIED_BALANCED') && !['CANCELLED', 'VOID', 'REVERSED', 'REJECTED'].includes(status)) bucket.paid += amount;
  }
}

export function feeAllocationBalance(buckets, allocation) {
  const bucket = buckets[normalizeFeeAllocation(allocation) || 'TUITION'];
  return Math.max(0, bucket.fees - bucket.paid);
}
