import React, { useState } from 'react';
import { History, Save } from 'lucide-react';

export default function TransportConfigurationEditor({ request, routes, vehicles, canWrite, onSaved }) {
  const [routeId, setRouteId] = useState(''), [vehicleId, setVehicleId] = useState('');
  const [route, setRoute] = useState(null), [vehicle, setVehicle] = useState(null);
  const [history, setHistory] = useState(null), [reason, setReason] = useState('');
  const [error, setError] = useState(''), [message, setMessage] = useState(''), [busy, setBusy] = useState(false);
  const ownedRoutes = routes.filter(row => row.schoolId), ownedVehicles = vehicles.filter(row => row.schoolId);
  function chooseRoute(id) { setRouteId(id); setHistory(null); const row = ownedRoutes.find(item => item.id === id); setRoute(row ? { name: row.name, description: row.description || '', fee: row.fee == null ? '' : String(row.fee), isActive: row.isActive } : null); }
  function chooseVehicle(id) { setVehicleId(id); setHistory(null); const row = ownedVehicles.find(item => item.id === id); setVehicle(row ? { name: row.name || '', registrationNo: row.registrationNo, make: row.make || '', vehicleClass: row.vehicleClass, capacity: row.capacity == null ? '' : String(row.capacity), routeId: row.routeId || '', status: row.status } : null); }
  async function save(kind, event) {
    event.preventDefault(); setBusy(true); setError(''); setMessage('');
    try {
      const values = kind === 'routes' ? route : vehicle;
      const payload = { ...values, reason, ...(kind === 'routes' ? { fee: values.fee === '' ? null : Number(values.fee) } : { capacity: values.capacity === '' ? null : Number(values.capacity), routeId: values.routeId || null }) };
      await request(`/transport/${kind}/${kind === 'routes' ? routeId : vehicleId}`, { method: 'PATCH', body: JSON.stringify(payload) });
      setMessage(`${kind === 'routes' ? 'Route' : 'Vehicle'} updated. The change was added to its history.`); setReason(''); await onSaved?.();
    } catch (failure) { setError(failure.message); }
    finally { setBusy(false); }
  }
  async function showHistory(kind) {
    const id = kind === 'routes' ? routeId : vehicleId;
    if (!id) return;
    setError('');
    try { const result = await request(`/transport/${kind}/${id}/history`); setHistory({ kind, rows: result.history || [] }); }
    catch (failure) { setError(failure.message); }
  }
  return <section className="transport-config-editor"><div className="page-head"><div><h3>Route and vehicle changes</h3><p>Edit school-owned transport setup. Each save records the prior and new values with the editor.</p></div></div>
    {error && <div className="alert">{error}</div>}{message && <div className="success-banner">{message}</div>}
    <div className="transport-config-grid">
      <div className="transport-config-card"><label>School route<select value={routeId} onChange={event => chooseRoute(event.target.value)}><option value="">Select route</option>{ownedRoutes.map(row => <option key={row.id} value={row.id}>{row.name} · {row.isActive ? 'Active' : 'Inactive'}</option>)}</select></label>
        {route && canWrite && <form className="finance-form" onSubmit={event => save('routes', event)}><label>Name<input required value={route.name} onChange={event => setRoute(current => ({ ...current, name: event.target.value }))}/></label><label>Description<input value={route.description} onChange={event => setRoute(current => ({ ...current, description: event.target.value }))}/></label><label>Default fare (KES)<input type="number" min="0" step="0.01" value={route.fee} onChange={event => setRoute(current => ({ ...current, fee: event.target.value }))}/></label><label>Status<select value={String(route.isActive)} onChange={event => setRoute(current => ({ ...current, isActive: event.target.value === 'true' }))}><option value="true">Active for new assignments</option><option value="false">Inactive for new assignments</option></select></label><label>Change reason<input minLength="3" maxLength="250" value={reason} onChange={event => setReason(event.target.value)} placeholder="Optional"/></label><button className="primary-btn" disabled={busy}><Save size={14}/> Save route</button></form>}
        {routeId && <button className="secondary-btn" onClick={() => showHistory('routes')}><History size={14}/> View route history</button>}
      </div>
      <div className="transport-config-card"><label>School vehicle<select value={vehicleId} onChange={event => chooseVehicle(event.target.value)}><option value="">Select vehicle</option>{ownedVehicles.map(row => <option key={row.id} value={row.id}>{row.name || row.registrationNo} · {row.status}</option>)}</select></label>
        {vehicle && canWrite && <form className="finance-form" onSubmit={event => save('vehicles', event)}><label>Name<input required value={vehicle.name} onChange={event => setVehicle(current => ({ ...current, name: event.target.value }))}/></label><label>Registration<input required value={vehicle.registrationNo} onChange={event => setVehicle(current => ({ ...current, registrationNo: event.target.value }))}/></label><label>Make<input value={vehicle.make} onChange={event => setVehicle(current => ({ ...current, make: event.target.value }))}/></label><label>Vehicle class<select value={vehicle.vehicleClass} onChange={event => setVehicle(current => ({ ...current, vehicleClass: event.target.value }))}>{['BUS','MINIBUS','VAN','SHUTTLE_CAR','CAR'].map(value => <option key={value} value={value}>{value.replaceAll('_',' ')}</option>)}</select></label><label>Capacity<input type="number" min="1" max="100" value={vehicle.capacity} onChange={event => setVehicle(current => ({ ...current, capacity: event.target.value }))}/></label><label>Route<select value={vehicle.routeId} onChange={event => setVehicle(current => ({ ...current, routeId: event.target.value }))}><option value="">No default route</option>{routes.filter(row => row.isActive).map(row => <option key={row.id} value={row.id}>{row.name}</option>)}</select></label><label>Status<select value={vehicle.status} onChange={event => setVehicle(current => ({ ...current, status: event.target.value }))}>{['ACTIVE','INACTIVE','MAINTENANCE'].map(value => <option key={value}>{value}</option>)}</select></label><label>Change reason<input minLength="3" maxLength="250" value={reason} onChange={event => setReason(event.target.value)} placeholder="Optional"/></label><button className="primary-btn" disabled={busy}><Save size={14}/> Save vehicle</button></form>}
        {vehicleId && <button className="secondary-btn" onClick={() => showHistory('vehicles')}><History size={14}/> View vehicle history</button>}
      </div>
    </div>
    {history && <div className="finance-table-wrap"><h4>{history.kind === 'routes' ? 'Route' : 'Vehicle'} change history</h4><div className="finance-table-scroll"><table className="finance-table"><thead><tr><th>Date</th><th>Action</th><th>Changed by</th><th>Reason</th><th>Before</th><th>After</th></tr></thead><tbody>{history.rows.map(row => <tr key={row.id}><td>{new Date(row.createdAt).toLocaleString()}</td><td>{row.action}</td><td>{row.user?.name || '—'}</td><td>{row.reason || '—'}</td><td><code>{row.before ? JSON.stringify(row.before) : '—'}</code></td><td><code>{row.after ? JSON.stringify(row.after) : '—'}</code></td></tr>)}{!history.rows.length && <tr><td colSpan="6">No history available.</td></tr>}</tbody></table></div></div>}
  </section>;
}
