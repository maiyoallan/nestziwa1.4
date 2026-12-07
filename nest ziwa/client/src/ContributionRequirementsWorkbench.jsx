import React, { useEffect, useRef, useState } from 'react';
import { ClipboardList, Pencil, Plus, Users } from 'lucide-react';

const ITEMS = { MAIZE: ['KG', 'SACK'], BEANS: ['KG', 'SACK'], MILLET: ['KG', 'SACK'], REAM_PAPER: ['REAM', 'BOX'] };
const blankForm = () => ({ className: '*', item: '', quantity: '', unit: '', period: '', unitValue: '', dueAt: '' });

export default function ContributionRequirementsWorkbench({ request, canConfigure = false }) {
  const [requirements, setRequirements] = useState([]);
  const [classes, setClasses] = useState([]);
  const [form, setForm] = useState(blankForm);
  const [editingId, setEditingId] = useState('');
  const [confirmApplyId, setConfirmApplyId] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const requestRef = useRef(request);
  requestRef.current = request;

  async function load() {
    setError('');
    try {
      const [data, roster] = await Promise.all([requestRef.current('/payments/in-kind/requirements'), requestRef.current('/payments/in-kind/roster')]);
      setRequirements(data.requirements || []);
      setClasses([...new Set((roster.records || []).map(row => row.className).filter(Boolean))].sort());
    } catch (err) { setError(err.message || 'Contribution requirements could not be loaded.'); }
  }
  useEffect(() => { load(); }, []);

  function startEdit(row) {
    if (row.status !== 'DRAFT') return;
    setEditingId(row.id);
    setForm({ className: row.className || '*', item: row.item, quantity: String(row.quantity), unit: row.unit, period: row.period, unitValue: row.unitValue == null ? '' : String(row.unitValue), dueAt: row.dueAt ? new Date(row.dueAt).toISOString().slice(0, 10) : '' });
    setMessage(''); setError('');
  }
  function clearForm() { setEditingId(''); setForm(blankForm()); }

  async function submit(event) {
    event.preventDefault(); setBusy(true); setError(''); setMessage('');
    try {
      const body = { ...form, quantity: Number(form.quantity), unitValue: form.unitValue === '' ? null : Number(form.unitValue), dueAt: form.dueAt ? new Date(`${form.dueAt}T00:00:00.000Z`).toISOString() : null };
      await requestRef.current(`/payments/in-kind/requirements${editingId ? `/${encodeURIComponent(editingId)}` : ''}`, { method: editingId ? 'PATCH' : 'POST', body: JSON.stringify(body), disableOfflineQueue: true });
      clearForm(); setMessage(editingId ? 'Draft requirement updated.' : 'Draft contribution requirement created.'); await load();
    } catch (err) { setError(err.message || 'Contribution requirement could not be saved.'); }
    finally { setBusy(false); }
  }

  async function applyRequirement(row) {
    setBusy(true); setError(''); setMessage('');
    try {
      const result = await requestRef.current(`/payments/in-kind/requirements/${encodeURIComponent(row.id)}/apply`, { method: 'POST', body: '{}', disableOfflineQueue: true });
      setConfirmApplyId(''); setMessage(`Applied to ${result.eligibleStudents} active students: ${result.pledgesCreated} expectations created${result.manualPledgesPreserved ? `; ${result.manualPledgesPreserved} existing manual expectations preserved` : ''}.`); await load();
    } catch (err) { setError(err.message || 'Requirement could not be applied.'); }
    finally { setBusy(false); }
  }

  return <section className="student-related-panel contribution-requirements" aria-labelledby="contribution-requirements-title">
    <h3 id="contribution-requirements-title"><ClipboardList size={17}/> Contribution requirements</h3>
    <p>Configure expected quantities and optional item values. Applying a draft snapshots it into individual student expectations for that period.</p>
    {canConfigure && <form className="inventory-form" onSubmit={submit}>
      <div className="inventory-fields">
        <label>Applies to class<select value={form.className} onChange={event => setForm(current => ({ ...current, className: event.target.value }))}><option value="*">All active students</option>{classes.map(name => <option key={name} value={name}>{name}</option>)}</select></label>
        <label>Item<select required value={form.item} onChange={event => setForm(current => ({ ...current, item: event.target.value, unit: '' }))}><option value="">Choose an item</option>{Object.keys(ITEMS).map(item => <option key={item} value={item}>{item.replaceAll('_', ' ')}</option>)}</select></label>
        <label>Expected quantity<input required type="number" min="0.001" step="0.001" value={form.quantity} onChange={event => setForm(current => ({ ...current, quantity: event.target.value }))}/></label>
        <label>Unit<select required disabled={!form.item} value={form.unit} onChange={event => setForm(current => ({ ...current, unit: event.target.value }))}><option value="">Choose a unit</option>{(ITEMS[form.item] || []).map(unit => <option key={unit} value={unit}>{unit}</option>)}</select></label>
        <label>Contribution period<input required maxLength={40} value={form.period} onChange={event => setForm(current => ({ ...current, period: event.target.value }))} placeholder="2026 TERM 1"/></label>
        <label>Due date<input type="date" value={form.dueAt} onChange={event => setForm(current => ({ ...current, dueAt: event.target.value }))}/></label>
        <label>Default value per unit (KES), optional<input type="number" min="0" step="0.01" value={form.unitValue} onChange={event => setForm(current => ({ ...current, unitValue: event.target.value }))}/></label>
      </div>
      <div className="form-actions"><button className="primary-btn" disabled={busy}><Plus size={15}/>{busy ? 'Saving…' : editingId ? 'Update draft' : 'Create draft'}</button>{editingId && <button type="button" className="secondary-btn" onClick={clearForm}>Cancel edit</button>}</div>
    </form>}
    {requirements.length ? <div className="inventory-legacy-table">{requirements.map(row => <article className="inventory-count-row" key={row.id}>
      <b>{row.item.replaceAll('_', ' ')}<small>{row.className === '*' ? 'All classes' : row.className} · {row.period}</small></b>
      <span>{Number(row.quantity).toFixed(3)} {row.unit}{row.unitValue == null ? ' · value not configured' : ` · KES ${Number(row.unitValue).toFixed(2)} / ${row.unit}`}{row.dueAt && <small>Due {new Date(row.dueAt).toLocaleDateString()}</small>}</span>
      <span><span className="status-pill">{row.status}</span>{canConfigure && row.status === 'DRAFT' && <div className="inventory-review-actions">{confirmApplyId === row.id ? <><button type="button" className="primary-btn" disabled={busy} onClick={() => applyRequirement(row)}><Users size={14}/> Apply to active students</button><button type="button" className="secondary-btn" onClick={() => setConfirmApplyId('')}>Cancel</button></> : <><button type="button" className="secondary-btn" onClick={() => startEdit(row)}><Pencil size={14}/> Edit draft</button><button type="button" className="primary-btn" onClick={() => setConfirmApplyId(row.id)}>Review and apply</button></>}</div>}</span>
    </article>)}</div> : <div className="empty">No contribution requirements configured.</div>}
    {error && <div className="alert" role="alert">{error}</div>}{message && <p className="success-message" role="status">{message}</p>}
  </section>;
}
