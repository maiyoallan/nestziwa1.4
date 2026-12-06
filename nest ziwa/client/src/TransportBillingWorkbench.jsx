import React, { useCallback, useEffect, useState } from 'react';
import { Bus, Calculator, RefreshCw } from 'lucide-react';

const today = new Date();
const pad = value => String(value).padStart(2, '0');
const monthStart = `${today.getFullYear()}-${pad(today.getMonth() + 1)}-01`;
const monthEnd = `${today.getFullYear()}-${pad(today.getMonth() + 1)}-${pad(new Date(today.getFullYear(), today.getMonth() + 1, 0).getDate())}`;

export default function TransportBillingWorkbench({ request, canWrite }) {
  const [cycle, setCycle] = useState('TERM'), [periodKey, setPeriodKey] = useState(`TERM 1 ${today.getFullYear()}`);
  const [start, setStart] = useState(`${today.getFullYear()}-01-01`), [end, setEnd] = useState(`${today.getFullYear()}-04-30`), [dueAt, setDueAt] = useState('');
  const [preview, setPreview] = useState(null), [bills, setBills] = useState([]), [loading, setLoading] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState(''), [message, setMessage] = useState('');
  const loadBills = useCallback(async () => {
    setLoading(true);
    try { const result = await request('/transport/billing'); setBills(result.bills || []); }
    catch (failure) { setError(failure.message); }
    finally { setLoading(false); }
  }, [request]);
  useEffect(() => { loadBills(); }, [loadBills]);
  function updateCycle(value) {
    setCycle(value); setPreview(null);
    if (value === 'MONTH') { const month = `${today.getFullYear()}-${pad(today.getMonth() + 1)}`; setPeriodKey(month); setStart(monthStart); setEnd(monthEnd); }
    else if (value === 'YEAR') { setPeriodKey(String(today.getFullYear())); setStart(`${today.getFullYear()}-01-01`); setEnd(`${today.getFullYear()}-12-31`); }
    else { setPeriodKey(`TERM 1 ${today.getFullYear()}`); setStart(`${today.getFullYear()}-01-01`); setEnd(`${today.getFullYear()}-04-30`); }
  }
  const requestBody = () => ({ billingCycle: cycle, periodKey: periodKey.trim().toUpperCase(), periodStart: new Date(`${start}T00:00:00.000Z`).toISOString(), periodEnd: new Date(`${end}T23:59:59.000Z`).toISOString(), dueAt: dueAt ? new Date(`${dueAt}T23:59:59.000Z`).toISOString() : null });
  async function getPreview(event) {
    event.preventDefault(); setError(''); setMessage(''); setPreview(null); setBusy(true);
    try { setPreview(await request('/transport/billing/preview', { method: 'POST', body: JSON.stringify(requestBody()) })); }
    catch (failure) { setError(failure.message); }
    finally { setBusy(false); }
  }
  async function apply() {
    if (!preview?.previewToken || !window.confirm(`Post ${preview.eligibleCount} transport charges for ${preview.periodKey}, total KES ${Number(preview.totalAmount).toFixed(2)}? Each charge will appear in the student transport balance and accounting ledger.`)) return;
    setError(''); setMessage(''); setBusy(true);
    try {
      const result = await request('/transport/billing/apply', { method: 'POST', body: JSON.stringify({ ...requestBody(), previewToken: preview.previewToken }) });
      setMessage(`${result.message} Total: KES ${Number(result.totalAmount).toFixed(2)}.`); setPreview(null); await loadBills();
    } catch (failure) { setError(failure.message); setPreview(null); }
    finally { setBusy(false); }
  }
  return <section className="finance-table-wrap transport-billing-workbench">
    <div className="page-head"><div><div className="eyebrow">TRANSPORT FEE BILLING</div><h3><Bus size={19}/> Bill assigned transport</h3><p>Post the fare saved on each assignment for a complete billing period. No partial-period proration is applied; assignments must cover the full period.</p></div><button className="secondary-btn" onClick={loadBills}><RefreshCw size={14}/> Refresh billing</button></div>
    {error && <div className="alert">{error}</div>}{message && <div className="success-banner">{message}</div>}
    {canWrite && <form className="finance-form" onSubmit={getPreview}>
      <label>Billing cycle<select value={cycle} onChange={event => updateCycle(event.target.value)}><option value="TERM">Term</option><option value="MONTH">Month</option><option value="YEAR">Year</option></select></label>
      <label>Period key<input required maxLength="40" value={periodKey} onChange={event => { setPeriodKey(event.target.value); setPreview(null); }} placeholder={cycle === 'MONTH' ? '2027-01' : cycle === 'YEAR' ? '2027' : 'TERM 1 2027'}/></label>
      <label>Period starts<input required type="date" value={start} onChange={event => { setStart(event.target.value); setPreview(null); }}/></label>
      <label>Period ends<input required type="date" value={end} onChange={event => { setEnd(event.target.value); setPreview(null); }}/></label>
      <label>Payment due date<input type="date" value={dueAt} onChange={event => { setDueAt(event.target.value); setPreview(null); }}/></label>
      <button className="secondary-btn" disabled={busy}><Calculator size={14}/> Preview assignments</button>
    </form>}
    {preview && <div className="transport-billing-preview"><div><b>{preview.eligibleCount} eligible assignments</b><span>{preview.alreadyBilledCount} already billed in this period · Total KES {Number(preview.totalAmount).toFixed(2)}</span></div><button className="primary-btn" disabled={busy || !preview.eligibleCount} onClick={apply}>Post transport charges</button><div className="finance-table-scroll"><table className="finance-table"><thead><tr><th>Student</th><th>Admission</th><th>Class</th><th>Vehicle</th><th>Route</th><th>Fare</th></tr></thead><tbody>{preview.assignments.map(row => <tr key={row.id}><td>{row.studentName}</td><td>{row.admissionNumber}</td><td>{row.className}</td><td>{row.vehicle}</td><td>{row.route || '—'}</td><td>KES {Number(row.amount).toFixed(2)}</td></tr>)}{!preview.assignments.length && <tr><td colSpan="6">No unbilled assignments cover the full period.</td></tr>}</tbody></table></div></div>}
    <div className="finance-table-wrap"><h4>Transport billing history</h4>{loading ? <div className="empty">Loading transport bills…</div> : <div className="finance-table-scroll"><table className="finance-table"><thead><tr><th>Period</th><th>Student</th><th>Admission</th><th>Vehicle</th><th>Fare</th><th>Invoice</th><th>Due</th><th>Posted</th><th>Created by</th></tr></thead><tbody>{bills.map(row => <tr key={row.id}><td>{row.periodKey} · {row.billingCycle}</td><td>{row.student?.data?.['Full name'] || row.student?.title}</td><td>{row.student?.data?.['Admission number']}</td><td>{row.assignment?.vehicle?.name || row.assignment?.vehicle?.registrationNo}</td><td>KES {Number(row.amount).toFixed(2)}</td><td>{row.feeRecord?.title}</td><td>{row.dueAt ? new Date(row.dueAt).toLocaleDateString() : '—'}</td><td>{new Date(row.createdAt).toLocaleDateString()}</td><td>{row.createdBy?.name || '—'}</td></tr>)}{!bills.length && <tr><td colSpan="9">No transport charges have been posted.</td></tr>}</tbody></table></div>}</div>
  </section>;
}
