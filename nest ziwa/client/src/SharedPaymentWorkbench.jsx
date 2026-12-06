import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { CheckCircle2, Plus, RefreshCw, Trash2, Users } from 'lucide-react';
import SearchableStudentSelect from './SearchableStudentSelect.jsx';

const freshKey = () => globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`;
const categories = [['TUITION','Tuition / school fees'],['TRANSPORT','Transport'],['OTHER_FEES','Other fees']];

export default function SharedPaymentWorkbench({ request, user, students = [], schoolId = '' }) {
  const [payments, setPayments] = useState([]), [loading, setLoading] = useState(false), [busy, setBusy] = useState(false);
  const [error, setError] = useState(''), [message, setMessage] = useState(''), [selected, setSelected] = useState('');
  const [verification, setVerification] = useState({ statementReference: '', statementAmount: '', verificationNote: '' });
  const [form, setForm] = useState({ channel: 'MPESA_PAYBILL', transactionCode: '', amount: '', explanation: '', idempotencyKey: freshKey() });
  const [splits, setSplits] = useState([{ studentRecordId: '', allocation: 'TUITION', amount: '' }]);
  const canCreate = ['SYSTEM_ADMIN','HEADTEACHER','BURSAR'].includes(user.role);
  const allocated = useMemo(() => splits.reduce((sum, row) => sum + (Number(row.amount) || 0), 0), [splits]);

  const load = useCallback(async () => {
    setLoading(true);
    try { const result = await request(`/payments/shared${schoolId ? `?schoolId=${encodeURIComponent(schoolId)}` : ''}`); setPayments(result.payments || []); }
    catch (failure) { setError(failure.message); }
    finally { setLoading(false); }
  }, [request, schoolId]);
  useEffect(() => { load(); }, [load]);

  function updateSplit(index, field, value) { setSplits(current => current.map((row, rowIndex) => rowIndex === index ? { ...row, [field]: value } : row)); }
  function beginVerification(row) { setSelected(row.id); setVerification({ statementReference: row.statementReference || '', statementAmount: String(Number(row.amount) || ''), verificationNote: '' }); }
  async function stage(event) {
    event.preventDefault(); setError(''); setMessage('');
    const total = Number(form.amount), splitTotal = Math.round(allocated * 100) / 100;
    if (!Number.isFinite(total) || total <= 0 || !splits.length || splits.some(row => !row.studentRecordId || !row.amount || Number(row.amount) <= 0)) { setError('Enter a total receipt and complete every student/category allocation.'); return; }
    if (splitTotal > total + 0.001) { setError('The student allocations cannot exceed the original receipt amount.'); return; }
    setBusy(true);
    try {
      const result = await request('/payments/shared', { method: 'POST', body: JSON.stringify({ ...form, schoolId: schoolId || undefined, amount: total, allocations: splits.map(row => ({ ...row, amount: Number(row.amount) })) }) });
      setMessage(result.message || 'Shared receipt staged for verification.');
      setForm(current => ({ ...current, transactionCode: '', amount: '', explanation: '', idempotencyKey: freshKey() }));
      setSplits([{ studentRecordId: '', allocation: 'TUITION', amount: '' }]);
      await load();
    } catch (failure) { setError(failure.message); }
    finally { setBusy(false); }
  }
  async function verify(event) {
    event.preventDefault();
    const row = payments.find(item => item.id === selected);
    if (!row || !window.confirm(`Verify receipt ${row.transactionCode} for KES ${Number(row.amount).toFixed(2)}? This posts one accounting entry and locks the student allocations.`)) return;
    setError(''); setMessage(''); setBusy(true);
    try {
      const result = await request(`/payments/shared/${selected}/verify`, { method: 'POST', body: JSON.stringify({ ...verification, schoolId: schoolId || undefined, statementAmount: verification.statementAmount === '' ? undefined : Number(verification.statementAmount) }) });
      setMessage(result.message); setSelected(''); await load();
    } catch (failure) { setError(failure.message); await load(); }
    finally { setBusy(false); }
  }

  return <section className="finance-table-wrap shared-payment-workbench">
    <div className="page-head"><div><div className="eyebrow">SHARED RECEIPT ALLOCATION</div><h2><Users size={19}/> Split one receipt across students</h2><p>One bank or cash receipt can cover multiple students and fee categories. Any remaining amount posts to Fee Suspense for later allocation.</p></div><button type="button" className="secondary-btn" onClick={load}><RefreshCw size={14}/> Refresh shared receipts</button></div>
    {error && <div className="alert" role="alert">{error}</div>}{message && <div className="success-banner" role="status">{message}</div>}
    {canCreate && <form className="finance-form shared-payment-form" onSubmit={stage}>
      <h3>Record one original receipt</h3>
      <label>Payment channel<select value={form.channel} onChange={event => setForm(current => ({ ...current, channel: event.target.value }))}><option value="MPESA_PAYBILL">M-Pesa Paybill</option><option value="AIRTEL_MONEY">Airtel Money</option><option value="CHEQUE">Cheque</option><option value="BANK_TRANSFER">Bank transfer</option><option value="CASH">Cash</option><option value="OTHER">Other / explain</option></select></label>
      <label>Original receipt reference<input required minLength="2" maxLength="120" value={form.transactionCode} onChange={event => setForm(current => ({ ...current, transactionCode: event.target.value.toUpperCase() }))}/></label>
      <label>Total receipt amount (KES)<input required type="number" min="0.01" step="0.01" value={form.amount} onChange={event => setForm(current => ({ ...current, amount: event.target.value }))}/></label>
      {form.channel === 'OTHER' && <label>Payment method explanation<input required value={form.explanation} onChange={event => setForm(current => ({ ...current, explanation: event.target.value }))}/></label>}
      <div className="shared-payment-splits"><h4>Student and account allocations</h4>{splits.map((row, index) => <div className="shared-payment-split" key={index}>
        <div className="payment-field-wide"><SearchableStudentSelect students={students} value={row.studentRecordId} onChange={value => updateSplit(index, 'studentRecordId', value)} label={`Student ${index + 1}`}/></div>
        <label>Fee category<select value={row.allocation} onChange={event => updateSplit(index, 'allocation', event.target.value)}>{categories.map(([value,label]) => <option key={value} value={value}>{label}</option>)}</select></label>
        <label>Allocated amount (KES)<input type="number" min="0.01" step="0.01" value={row.amount} onChange={event => updateSplit(index, 'amount', event.target.value)}/></label>
        <button type="button" className="icon-btn" aria-label={`Remove student allocation ${index + 1}`} disabled={splits.length === 1} onClick={() => setSplits(current => current.filter((_, rowIndex) => rowIndex !== index))}><Trash2 size={15}/></button>
      </div>)}<button type="button" className="secondary-btn" onClick={() => setSplits(current => [...current, { studentRecordId: '', allocation: 'TUITION', amount: '' }])}><Plus size={14}/> Add student/category line</button>
      <p className="finance-safety-note">Allocated so far: KES {allocated.toFixed(2)}. Unallocated: KES {Math.max(0, Number(form.amount || 0) - allocated).toFixed(2)}. Allocations above the receipt total are rejected.</p></div>
      <button className="primary-btn" disabled={busy}><Users size={15}/> Save shared receipt for verification</button>
    </form>}
    {!canCreate && user.role === 'DIRECTOR' && <p className="finance-safety-note">Directors can review and verify linked-school receipts; school finance staff record the original receipt and split lines.</p>}
    <div className="finance-table-scroll"><table className="finance-table"><thead><tr><th>Created</th><th>Original reference</th><th>Channel</th><th>Receipt total</th><th>Allocated</th><th>Unallocated</th><th>Status</th><th>Student/category lines</th><th>Action</th></tr></thead><tbody>
      {payments.map(row => <tr key={row.id}><td>{new Date(row.createdAt).toLocaleString()}</td><td>{row.transactionCode}</td><td>{row.channel.replaceAll('_',' ')}</td><td>KES {Number(row.amount).toFixed(2)}</td><td>KES {Number(row.allocatedAmount).toFixed(2)}</td><td>KES {Number(row.unallocatedAmount).toFixed(2)}</td><td>{row.status.replaceAll('_',' ')}</td><td><ul>{row.splits.map(split => { const applied=(split.paymentTransaction?.applications||[]).reduce((sum,item)=>sum+Number(item.amount),0);return <li key={split.id}>{split.studentRecord?.data?.['Full name']||split.studentRecord?.title||split.admissionNumber} · {split.allocation.replaceAll('_',' ')} · KES {Number(split.amount).toFixed(2)}{split.paymentTransaction?` · ${split.paymentTransaction.applications?.length||0} invoice(s), KES ${applied.toFixed(2)} matched`:''}</li>; })}</ul></td><td>{!['VERIFIED_BALANCED','CANCELLED','REVERSED'].includes(row.status) && <button type="button" className="secondary-btn" onClick={() => beginVerification(row)}>Review / verify</button>}{row.journalEntry?.entryNumber && <small>Journal {row.journalEntry.entryNumber}</small>}</td></tr>)}
      {!payments.length && <tr><td colSpan="9">{loading ? 'Loading shared receipts…' : 'No shared receipts have been recorded.'}</td></tr>}
    </tbody></table></div>
    {selected && <form className="finance-form verify-payment-form" onSubmit={verify}><h3>Verify shared receipt {payments.find(row => row.id === selected)?.transactionCode}</h3><label>Statement / bank reference<input value={verification.statementReference} onChange={event => setVerification(current => ({ ...current, statementReference: event.target.value.toUpperCase() }))}/></label><label>Full amount confirmed (KES)<input required type="number" min="0" step="0.01" value={verification.statementAmount} onChange={event => setVerification(current => ({ ...current, statementAmount: event.target.value }))}/></label><label>Verification note<textarea value={verification.verificationNote} onChange={event => setVerification(current => ({ ...current, verificationNote: event.target.value }))} placeholder="Statement page, cash count, or bank match…"/></label><div className="form-actions"><button type="button" className="secondary-btn" onClick={() => setSelected('')}>Cancel</button><button className="primary-btn" disabled={busy}><CheckCircle2 size={15}/> Verify and post once</button></div></form>}
  </section>;
}
