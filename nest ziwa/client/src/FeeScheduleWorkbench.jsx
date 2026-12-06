import React, { useCallback, useEffect, useState } from 'react';
import { CalendarClock, CircleDollarSign, Plus, RefreshCw } from 'lucide-react';

const TERMS = ['TERM 1', 'TERM 2', 'TERM 3'];
const CAN_EDIT = ['SYSTEM_OWNER', 'SYSTEM_ADMIN', 'HEADTEACHER', 'BURSAR', 'DIRECTOR'];
export default function FeeScheduleWorkbench({ request, user, schoolId }) {
  const [rows, setRows] = useState([]), [name, setName] = useState(''), [className, setClassName] = useState('*');
  const [feeType, setFeeType] = useState('TUITION'), [term, setTerm] = useState(TERMS[0]);
  const [year, setYear] = useState(String(new Date().getFullYear())), [amount, setAmount] = useState(''), [dueAt, setDueAt] = useState('');
  const [error, setError] = useState(''), [message, setMessage] = useState(''), [busy, setBusy] = useState(false);
  const query = schoolId ? `?schoolId=${encodeURIComponent(schoolId)}` : '';
  const load = useCallback(async () => {
    setError('');
    try { const result = await request(`/fee-schedules${query}`); setRows(result.schedules || []); }
    catch (failure) { setError(failure.message); }
  }, [request, query]);
  useEffect(() => { load(); }, [load]);
  async function create(event) {
    event.preventDefault(); setBusy(true); setError(''); setMessage('');
    try {
      const result = await request('/fee-schedules', { method: 'POST', body: JSON.stringify({ schoolId: schoolId || undefined, name, className, feeType, term, academicYear: Number(year), amount: Number(amount), dueAt: dueAt ? new Date(`${dueAt}T23:59:59`).toISOString() : null }) });
      setMessage('Draft fee schedule saved. Review the target class and amount before applying it.');
      setName(''); setAmount(''); setDueAt(''); await load();
    } catch (failure) { setError(failure.message); }
    finally { setBusy(false); }
  }
  async function apply(schedule) {
    setBusy(true); setError(''); setMessage('');
    try {
      const preview = await request(`/fee-schedules/${schedule.id}/preview${query}`);
      if (!preview.studentCount) throw new Error('No active students currently match this school and class.');
      if (!window.confirm(`Apply “${schedule.name}” to ${preview.studentCount} active students in ${schedule.className === '*' ? 'all classes' : schedule.className}? This posts a total of KES ${Number(preview.totalAmount).toFixed(2)} and creates immutable fee charges.`)) return;
      const result = await request(`/fee-schedules/${schedule.id}/apply`, { method: 'POST', body: JSON.stringify({ schoolId: schoolId || undefined, previewToken: preview.previewToken }) });
      setMessage(`${result.message} Total billed: KES ${Number(result.totalAmount).toFixed(2)}.`); await load();
    } catch (failure) { setError(failure.message); }
    finally { setBusy(false); }
  }
  return <section className="fee-schedule-workbench">
    <div className="page-head"><div><div className="eyebrow">SCHOOL FEE BILLING</div><h2><CalendarClock size={20}/> Fee schedules</h2><p>Prepare a term fee once, review the target class, then create an itemized invoice for each active student. Applied charges post to the school ledger.</p></div><button className="secondary-btn" onClick={load}><RefreshCw size={14}/> Refresh</button></div>
    {error && <div className="alert">{error}</div>}{message && <div className="success-banner">{message}</div>}
    {CAN_EDIT.includes(user.role) && <form className="finance-form" onSubmit={create}>
      <h3><Plus size={16}/> New fee schedule</h3>
      <label>Schedule name<input required maxLength={120} value={name} onChange={event => setName(event.target.value)} placeholder="Term 1 tuition"/></label>
      <label>Class<input required maxLength={80} value={className} onChange={event => setClassName(event.target.value)} placeholder="* for all active classes"/><small>Use * to target every class.</small></label>
      <label>Fee category<select value={feeType} onChange={event => setFeeType(event.target.value)}><option value="TUITION">Tuition</option><option value="TRANSPORT">Transport</option><option value="OTHER_FEES">Other fees</option></select></label>
      <label>Term<select value={term} onChange={event => setTerm(event.target.value)}>{TERMS.map(value => <option key={value}>{value}</option>)}</select></label>
      <label>Academic year<input required type="number" min="2000" max="2100" value={year} onChange={event => setYear(event.target.value)}/></label>
      <label>Amount per student (KES)<input required type="number" min="0.01" step="0.01" value={amount} onChange={event => setAmount(event.target.value)}/></label>
      <label>Due date<input type="date" value={dueAt} onChange={event => setDueAt(event.target.value)}/></label>
      <button className="primary-btn" disabled={busy}><CircleDollarSign size={15}/> Save draft</button>
    </form>}
    <div className="finance-table-wrap"><h3>Fee schedules</h3><div className="finance-table-scroll"><table className="finance-table"><thead><tr><th>Name</th><th>Target</th><th>Term / year</th><th>Category</th><th>Amount</th><th>Due date</th><th>Status</th><th>Charges</th><th>Action</th></tr></thead><tbody>{rows.map(row => <tr key={row.id}><td>{row.name}</td><td>{row.className === '*' ? 'All active classes' : row.className}</td><td>{row.term} {row.academicYear}</td><td>{row.feeType.replace('_', ' ')}</td><td>KES {Number(row.amount).toFixed(2)}</td><td>{row.dueAt ? new Date(row.dueAt).toLocaleDateString() : '—'}</td><td>{row.status}</td><td>{row.chargeCount}</td><td>{row.status === 'DRAFT' && CAN_EDIT.includes(user.role) ? <button className="secondary-btn" disabled={busy} onClick={() => apply(row)}>Review & apply</button> : '—'}</td></tr>)}{!rows.length && <tr><td colSpan="9">No fee schedules yet.</td></tr>}</tbody></table></div></div>
    <p className="finance-safety-note">Applying a schedule creates immutable, school-linked fee records and ledger entries for active students in the target class. Corrections require the existing fee cancellation/reversal workflow; this tool does not rewrite existing balances.</p>
  </section>;
}
