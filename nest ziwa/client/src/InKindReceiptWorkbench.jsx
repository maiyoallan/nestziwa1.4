import React, { useEffect, useRef, useState } from 'react';
import { PackageCheck } from 'lucide-react';

const ITEMS = { MAIZE: ['KG', 'SACK'], BEANS: ['KG', 'SACK'], MILLET: ['KG', 'SACK'], REAM_PAPER: ['REAM', 'BOX'] };
const makeKey = () => globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`;
const blankReceipt = () => ({ studentRecordId: '', item: '', quantity: '', unit: '', deliveryReference: '', explanation: '' });

export default function InKindReceiptWorkbench({ request }) {
  const [students, setStudents] = useState([]);
  const [requirements, setRequirements] = useState([]);
  const [receipt, setReceipt] = useState(blankReceipt);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const requestRef = useRef(request);
  requestRef.current = request;

  useEffect(() => {
    let active = true;
    Promise.all([requestRef.current('/payments/in-kind/roster'), requestRef.current('/payments/in-kind/requirements')]).then(([roster, configured]) => {
      if (active) { setStudents(roster.records || []); setRequirements(configured.requirements || []); }
    }).catch(err => { if (active) setError(err.message || 'Student roster could not be loaded.'); });
    return () => { active = false; };
  }, []);

  async function submit(event) {
    event.preventDefault();
    setBusy(true); setError(''); setMessage('');
    try {
      await requestRef.current('/payments', { method: 'POST', disableOfflineQueue: true, body: JSON.stringify({
        ...receipt, channel: 'IN_KIND', allocation: 'OTHER_FEES', quantity: Number(receipt.quantity), ...(defaultUnitValue == null ? {} : { unitValue: defaultUnitValue }), idempotencyKey: makeKey()
      }) });
      setReceipt(blankReceipt());
      setMessage('Receipt recorded and sent for finance verification. Stock is updated only after approval.');
    } catch (err) { setError(err.message || 'The contribution receipt could not be recorded.'); }
    finally { setBusy(false); }
  }

  const selectedStudent = students.find(student => student.id === receipt.studentRecordId);
  const matchingRequirements = requirements.filter(row => row.status === 'APPLIED' && row.item === receipt.item && row.unit === receipt.unit && (row.className === '*' || row.className === selectedStudent?.className));
  const specificRequirement = matchingRequirements.find(row => row.className === selectedStudent?.className);
  const applicableRequirement = specificRequirement || matchingRequirements.find(row => row.className === '*');
  const defaultUnitValue = applicableRequirement?.unitValue == null ? null : Number(applicableRequirement.unitValue);

  return <section className="student-related-panel" aria-labelledby="in-kind-receipt-title">
    <h3 id="in-kind-receipt-title"><PackageCheck size={17}/> Record student contribution receipt</h3>
    <p>Each delivery is recorded separately. Finance must verify the delivery note before the receipt enters school stock.</p>
    <form className="inventory-form" onSubmit={submit}>
      <div className="inventory-fields">
        <label>Student<select required value={receipt.studentRecordId} onChange={event => setReceipt(current => ({ ...current, studentRecordId: event.target.value }))}><option value="">Choose a student</option>{students.map(student => <option key={student.id} value={student.id}>{student.title} · {student.admissionNumber}{student.className ? ` · ${student.className}` : ''}</option>)}</select></label>
        <label>Item<select required value={receipt.item} onChange={event => setReceipt(current => ({ ...current, item: event.target.value, unit: '' }))}><option value="">Choose an item</option>{Object.keys(ITEMS).map(item => <option key={item} value={item}>{item.replaceAll('_', ' ')}</option>)}</select></label>
        <label>Quantity received<input required type="number" min="0.001" step="0.001" value={receipt.quantity} onChange={event => setReceipt(current => ({ ...current, quantity: event.target.value }))}/></label>
        <label>Unit<select required disabled={!receipt.item} value={receipt.unit} onChange={event => setReceipt(current => ({ ...current, unit: event.target.value }))}><option value="">Choose a unit</option>{(ITEMS[receipt.item] || []).map(unit => <option key={unit} value={unit}>{unit}</option>)}</select></label>
        <label>Delivery note reference<input required maxLength={140} value={receipt.deliveryReference} onChange={event => setReceipt(current => ({ ...current, deliveryReference: event.target.value }))}/></label>
        <label>Remarks<input maxLength={1000} value={receipt.explanation} onChange={event => setReceipt(current => ({ ...current, explanation: event.target.value }))}/></label>
      </div>
      <p className="field-help">{defaultUnitValue == null ? 'No item value is configured for this class, item, and unit; receipt will be tracked by quantity only.' : `Configured equivalent: KES ${defaultUnitValue.toFixed(2)} per ${receipt.unit}.`}</p>
      <button className="primary-btn" disabled={busy || !students.length}>{busy ? 'Recording…' : 'Record for verification'}</button>
    </form>
    {error && <div className="alert" role="alert">{error}</div>}
    {message && <p className="success-message" role="status">{message}</p>}
  </section>;
}
