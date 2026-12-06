import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ClipboardList, Package, Plus, RefreshCw, TrendingDown, TrendingUp } from 'lucide-react';
import InKindReceiptWorkbench from './InKindReceiptWorkbench.jsx';
import ContributionRequirementsWorkbench from './ContributionRequirementsWorkbench.jsx';

const blankItem = { itemCode: '', name: '', category: '', unit: 'pieces', reorderLevel: '', openingQuantity: '0' };
const blankMovement = { movementType: 'RECEIPT', direction: 'IN', quantity: '', referenceCode: '', note: '' };
const blankPurchaseReceipt = { procurementRecordId: '', itemId: '', quantity: '', referenceCode: '', note: '' };

export default function InventoryWorkbench({ request, user }) {
  const [items, setItems] = useState([]);
  const [archivedItems, setArchivedItems] = useState([]);
  const [restoreReasons, setRestoreReasons] = useState({});
  const [stockCounts, setStockCounts] = useState([]);
  const [countForm, setCountForm] = useState({ countedQuantity: '', reason: '' });
  const [countReviewNotes, setCountReviewNotes] = useState({});
  const [legacyRecords, setLegacyRecords] = useState([]);
  const [purchaseOrders, setPurchaseOrders] = useState([]);
  const [school, setSchool] = useState(null);
  const [selected, setSelected] = useState('');
  const [itemForm, setItemForm] = useState(blankItem);
  const [movementForm, setMovementForm] = useState(blankMovement);
  const [purchaseReceipt, setPurchaseReceipt] = useState(blankPurchaseReceipt);
  const [showItemForm, setShowItemForm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const requestRef = useRef(request);
  requestRef.current = request;
  const userRef = useRef(user);
  userRef.current = user;
  const canWrite = ['SYSTEM_OWNER', 'SYSTEM_ADMIN', 'HEADTEACHER', 'STOREKEEPER'].includes(user?.role);
  const load = useCallback(async () => {
    setError('');
    try {
      const result = await requestRef.current('/inventory');
      const [legacy, procurement, archived, counts] = await Promise.all([
        ['SYSTEM_OWNER', 'SYSTEM_ADMIN', 'HEADTEACHER', 'STOREKEEPER'].includes(userRef.current?.role) ? requestRef.current('/records/inventory') : Promise.resolve({ records: [] }),
        requestRef.current('/records/procurement'),
        requestRef.current('/inventory/archived'),
        requestRef.current('/inventory/counts?status=PENDING'),
      ]);
      setItems(result.items || []);
      setArchivedItems(archived.items || []);
      setStockCounts(counts.counts || []);
      setLegacyRecords(legacy.records || []);
      setPurchaseOrders(procurement.records || []);
      setSchool(result.school || null);
      setSelected(current => result.items?.some(item => item.id === current) ? current : result.items?.[0]?.id || '');
    } catch (err) { setError(err.message || 'Inventory could not be loaded.'); }
  }, []);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { setCountForm({ countedQuantity: '', reason: '' }); }, [selected]);
  const currentItem = items.find(item => item.id === selected);
  const receivableOrders = purchaseOrders.filter(record => ['APPROVED', 'ORDERED', 'PARTIALLY RECEIVED'].includes(String(record.data?.Status || '').toUpperCase()) && Number(record.data?.Quantity) > Number(record.data?.['Received quantity'] || 0));
  const selectedOrder = receivableOrders.find(record => record.id === purchaseReceipt.procurementRecordId);
  async function saveItem(event) {
    event.preventDefault(); setBusy(true); setError(''); setMessage('');
    try {
      const result = await request('/inventory/items', { method: 'POST', body: JSON.stringify({ ...itemForm, reorderLevel: Number(itemForm.reorderLevel || 0), openingQuantity: Number(itemForm.openingQuantity || 0) }) });
      setItemForm(blankItem); setShowItemForm(false); setSelected(result.item?.id || ''); setMessage('Inventory item created.'); await load();
    } catch (err) { setError(err.message || 'The inventory item could not be saved.'); }
    finally { setBusy(false); }
  }
  async function saveMovement(event) {
    event.preventDefault(); if (!currentItem) return;
    setBusy(true); setError(''); setMessage('');
    try {
      await request(`/inventory/items/${encodeURIComponent(currentItem.id)}/movements`, { method: 'POST', body: JSON.stringify({ ...movementForm, quantity: Number(movementForm.quantity) }) });
      setMovementForm(blankMovement); setMessage('Stock movement recorded.'); await load();
    } catch (err) { setError(err.message || 'The stock movement could not be recorded.'); }
    finally { setBusy(false); }
  }
  async function receivePurchase(event) {
    event.preventDefault(); if (!selectedOrder) return;
    setBusy(true); setError(''); setMessage('');
    try {
      await request(`/inventory/procurement/${encodeURIComponent(selectedOrder.id)}/receive`, { method: 'POST', body: JSON.stringify({ ...purchaseReceipt, quantity: Number(purchaseReceipt.quantity) }) });
      setPurchaseReceipt(blankPurchaseReceipt); setMessage('Procurement receipt posted to the stock ledger.'); await load();
    } catch (err) { setError(err.message || 'The procurement receipt could not be recorded.'); }
    finally { setBusy(false); }
  }
  async function restoreItem(itemId) {
    const reason = String(restoreReasons[itemId] || '').trim();
    if (reason.length < 3) { setError('Enter a restore reason with at least three characters.'); return; }
    setBusy(true); setError(''); setMessage('');
    try {
      await request(`/inventory/items/${encodeURIComponent(itemId)}/restore`, { method: 'POST', body: JSON.stringify({ reason }) });
      setRestoreReasons(current => ({ ...current, [itemId]: '' }));
      setMessage('Inventory item restored. Its balance was reconciled from the movement ledger.');
      await load();
    } catch (err) { setError(err.message || 'The inventory item could not be restored.'); }
    finally { setBusy(false); }
  }
  async function recordPhysicalCount(event) {
    event.preventDefault(); if (!currentItem) return;
    setBusy(true); setError(''); setMessage('');
    try {
      const result = await request(`/inventory/items/${encodeURIComponent(currentItem.id)}/counts`, { method: 'POST', body: JSON.stringify({ countedQuantity: Number(countForm.countedQuantity), reason: countForm.reason }) });
      setCountForm({ countedQuantity: '', reason: '' });
      setMessage(result.count?.status === 'NO_VARIANCE' ? 'Physical count matches the stock ledger.' : 'Physical count recorded and queued for independent approval.');
      await load();
    } catch (err) { setError(err.message || 'The physical count could not be recorded.'); }
    finally { setBusy(false); }
  }
  async function reviewPhysicalCount(count, action) {
    const reason = String(countReviewNotes[count.id] || '').trim();
    if (action === 'reject' && reason.length < 3) { setError('Enter a reason before rejecting this physical count.'); return; }
    setBusy(true); setError(''); setMessage('');
    try {
      await request(`/inventory/counts/${encodeURIComponent(count.id)}/${action}`, { method: 'POST', body: JSON.stringify(action === 'reject' ? { reason } : {}) });
      setCountReviewNotes(current => ({ ...current, [count.id]: '' }));
      setMessage(action === 'approve' ? 'Count approved and adjustment posted to the stock ledger.' : 'Count rejected with an audit note.');
      await load();
    } catch (err) { setError(err.message || 'The physical count review could not be completed.'); }
    finally { setBusy(false); }
  }
  function selectPurchaseOrder(recordId) {
    const order = receivableOrders.find(record => record.id === recordId);
    const itemName = String(order?.data?.Item || '').trim().toUpperCase();
    const item = items.find(row => row.name.toUpperCase() === itemName || row.itemCode.toUpperCase() === itemName);
    const remaining = order ? Math.max(0, Number(order.data?.Quantity || 0) - Number(order.data?.['Received quantity'] || 0)) : '';
    setPurchaseReceipt(current => ({ ...current, procurementRecordId: recordId, itemId: item?.id || '', quantity: remaining ? String(remaining) : '' }));
  }
  function updateMovementType(type) { setMovementForm(current => ({ ...current, movementType: type, direction: type === 'ISSUE' ? 'OUT' : 'IN' })); }
  return <section className="inventory-studio">
    <div className="page-head inventory-heading"><div><div className="eyebrow">SCHOOL OPERATIONS Â· {school?.name || 'SCHOOL INVENTORY'}</div><h1>Stores & Inventory</h1><p>Record receipts, issues and adjustments with a permanent movement history.</p></div><div className="page-actions"><button className="secondary-btn" onClick={load} disabled={busy}><RefreshCw size={16}/> Refresh</button>{canWrite&&<button className="primary-btn" onClick={()=>setShowItemForm(value=>!value)}><Plus size={16}/> New item</button>}</div></div>
    {error&&<div className="alert" role="alert">{error}</div>}{message&&<div className="inventory-success" role="status">{message}</div>}
    <ContributionRequirementsWorkbench request={request} canConfigure={['SYSTEM_OWNER','SYSTEM_ADMIN','HEADTEACHER','BURSAR','DIRECTOR'].includes(user?.role)}/>
    {['SYSTEM_OWNER','SYSTEM_ADMIN','HEADTEACHER','BURSAR','STOREKEEPER'].includes(user?.role)&&<InKindReceiptWorkbench request={request}/>}
    {canWrite&&currentItem&&<form className="inventory-movement-form" onSubmit={recordPhysicalCount}><h3>Physical count Â· {currentItem.name}</h3><p>Book balance: <b>{currentItem.currentQuantity} {currentItem.unit}</b>. Any variance requires independent approval.</p><div className="inventory-movement-fields"><label>Counted quantity<input required type="number" min="0" step="0.001" value={countForm.countedQuantity} onChange={event=>setCountForm(current=>({...current,countedQuantity:event.target.value}))}/></label><label className="inventory-note">Count reason<input required minLength={3} maxLength={240} value={countForm.reason} onChange={event=>setCountForm(current=>({...current,reason:event.target.value}))} placeholder="Explain the count or variance"/></label></div><button className="secondary-btn" disabled={busy}>{busy?'Saving...':'Record physical count'}</button></form>}
    {stockCounts.length>0&&<details className="inventory-legacy" open><summary>Physical counts awaiting approval ({stockCounts.length})</summary><p>Only a different system administrator or headteacher can approve or reject a variance.</p><div className="inventory-legacy-table">{stockCounts.map(count=><div className="inventory-count-row" key={count.id}><b>{count.item?.name}<small>{count.item?.itemCode} Â· recorded by {count.recordedBy?.name}</small></b><span>Book {count.expectedQuantity} â†’ count {count.countedQuantity} {count.item?.unit}<small>Variance {count.variance} Â· {new Date(count.createdAt).toLocaleString()}</small></span>{['SYSTEM_OWNER','SYSTEM_ADMIN','HEADTEACHER'].includes(user?.role)&&count.recordedBy?.id!==user?.id?<span><label className="inventory-restore-reason">Review note<input aria-label={`Review note for ${count.item?.name}`} maxLength={240} value={countReviewNotes[count.id]||''} onChange={event=>setCountReviewNotes(current=>({...current,[count.id]:event.target.value}))}/></label><div className="inventory-review-actions"><button type="button" className="primary-btn" disabled={busy} onClick={()=>reviewPhysicalCount(count,'approve')}>Approve & adjust</button><button type="button" className="secondary-btn" disabled={busy||String(countReviewNotes[count.id]||'').trim().length<3} onClick={()=>reviewPhysicalCount(count,'reject')}>Reject</button></div></span>:<span>Awaiting independent review</span>}</div>)}</div></details>}
    {showItemForm&&canWrite&&<form className="inventory-form" onSubmit={saveItem}><div className="inventory-form-title"><b><Package size={17}/> Add inventory item</b><small>The opening quantity is recorded as an immutable opening movement.</small></div><div className="inventory-fields">{[['itemCode','Item code'],['name','Item name'],['category','Category'],['unit','Unit'],['reorderLevel','Reorder level'],['openingQuantity','Opening quantity']].map(([key,label])=><label key={key}>{label}<input required={!['reorderLevel','openingQuantity'].includes(key)} min={['reorderLevel','openingQuantity'].includes(key)?'0':undefined} step={['reorderLevel','openingQuantity'].includes(key)?'0.001':undefined} type={['reorderLevel','openingQuantity'].includes(key)?'number':'text'} value={itemForm[key]} onChange={event=>setItemForm(current=>({...current,[key]:event.target.value}))}/></label>)}</div><div className="form-actions"><button type="button" className="secondary-btn" onClick={()=>setShowItemForm(false)}>Cancel</button><button className="primary-btn" disabled={busy}>{busy?'Saving...':'Create item'}</button></div></form>}
    <div className="inventory-grid"><section className="inventory-card"><header><div><h2>Stock items</h2><small>{items.length} active item{items.length===1?'':'s'}</small></div></header>{items.length===0?<div className="empty"><Package size={30}/><b>No inventory items yet</b><span>Create an item to start recording stock movements.</span></div>:<div className="inventory-item-list">{items.map(item=><button type="button" className={`inventory-item ${selected===item.id?'selected':''}`} key={item.id} onClick={()=>setSelected(item.id)}><span className="inventory-item-icon"><Package size={18}/></span><span className="inventory-item-info"><b>{item.name}</b><small>{item.itemCode} Â· {item.category}</small></span><span className={`inventory-quantity ${item.currentQuantity<=item.reorderLevel?'low':''}`}><b>{item.currentQuantity}</b><small>{item.unit}</small></span></button>)}</div>}</section>
    <section className="inventory-card inventory-detail">{currentItem?<><header><div><h2>{currentItem.name}</h2><small>{currentItem.itemCode} Â· {currentItem.category} Â· reorder at {currentItem.reorderLevel} {currentItem.unit}</small></div><span className="inventory-balance">{currentItem.currentQuantity} <small>{currentItem.unit}</small></span></header>{canWrite&&<form className="inventory-movement-form" onSubmit={saveMovement}><h3><ClipboardList size={16}/> Record stock movement</h3><div className="inventory-movement-fields"><label>Movement<select value={movementForm.movementType} onChange={event=>updateMovementType(event.target.value)}><option value="RECEIPT">Receipt</option><option value="ISSUE">Issue</option></select></label><label>Direction<select disabled={movementForm.movementType!=='ADJUSTMENT'} value={movementForm.direction} onChange={event=>setMovementForm(current=>({...current,direction:event.target.value}))}><option value="IN">Increase stock</option><option value="OUT">Decrease stock</option></select></label><label>Quantity<input required type="number" min="0.001" step="0.001" value={movementForm.quantity} onChange={event=>setMovementForm(current=>({...current,quantity:event.target.value}))}/></label><label>Reference<input required maxLength="80" value={movementForm.referenceCode} onChange={event=>setMovementForm(current=>({...current,referenceCode:event.target.value}))} placeholder="Delivery note / issue ref"/></label><label className="inventory-note">Note<input maxLength="500" value={movementForm.note} onChange={event=>setMovementForm(current=>({...current,note:event.target.value}))} placeholder="Optional explanation"/></label></div><button className="primary-btn" disabled={busy}>{busy?'Saving...':'Record movement'}</button></form>}<div className="inventory-history"><h3>Recent movement history</h3>{currentItem.movements?.length?<div className="inventory-history-list">{currentItem.movements.map(row=><article key={row.id}><span className={`movement-icon ${row.direction==='IN'?'in':'out'}`}>{row.direction==='IN'?<TrendingUp size={15}/>:<TrendingDown size={15}/>}</span><span className="movement-copy"><b>{row.movementType} Â· {row.referenceCode}</b><small>{new Date(row.createdAt).toLocaleString()} Â· {row.recordedBy?.name||'School staff'}</small>{row.note&&<small>{row.note}</small>}</span><strong className={row.direction==='IN'?'positive':'negative'}>{row.direction==='IN'?'+':'âˆ’'}{row.quantity} {currentItem.unit}</strong></article>)}</div>:<div className="empty">No stock movements have been recorded.</div>}</div></>:<div className="empty"><ClipboardList size={30}/><b>Select a stock item</b><span>Its current balance and movement ledger will appear here.</span></div>}</section></div>
    {canWrite&&receivableOrders.length>0&&<details className="inventory-receive"><summary>Receive approved procurement ({receivableOrders.length} open)</summary><p>Receipts update the procurement total and stock balance in one transaction. Quantity cannot exceed the approved order.</p><form onSubmit={receivePurchase}><div className="inventory-movement-fields"><label>Purchase order<select required value={purchaseReceipt.procurementRecordId} onChange={event=>selectPurchaseOrder(event.target.value)}><option value="">Select an approved or ordered purchase</option>{receivableOrders.map(row=><option key={row.id} value={row.id}>{row.data?.Supplier||'Supplier'} Â· {row.data?.Item||row.title} Â· remaining {Math.max(0,Number(row.data?.Quantity||0)-Number(row.data?.['Received quantity']||0))}</option>)}</select></label><label>Matching stock item<select required value={purchaseReceipt.itemId} onChange={event=>setPurchaseReceipt(current=>({...current,itemId:event.target.value}))}><option value="">Select matching inventory item</option>{items.map(item=><option key={item.id} value={item.id}>{item.itemCode} Â· {item.name}</option>)}</select></label><label>Received quantity<input required type="number" min="0.001" max={selectedOrder?Math.max(0,Number(selectedOrder.data?.Quantity||0)-Number(selectedOrder.data?.['Received quantity']||0)):undefined} step="0.001" value={purchaseReceipt.quantity} onChange={event=>setPurchaseReceipt(current=>({...current,quantity:event.target.value}))}/></label><label>Delivery reference<input required maxLength="80" value={purchaseReceipt.referenceCode} onChange={event=>setPurchaseReceipt(current=>({...current,referenceCode:event.target.value}))} placeholder="Delivery note / receipt ref"/></label><label className="inventory-note">Note<input maxLength="500" value={purchaseReceipt.note} onChange={event=>setPurchaseReceipt(current=>({...current,note:event.target.value}))} placeholder="Optional receiving note"/></label></div><button className="primary-btn" disabled={busy||!selectedOrder}>{busy?'Posting receipt...':'Post procurement receipt'}</button></form></details>}
    {legacyRecords.length>0&&<details className="inventory-legacy"><summary>Legacy inventory register ({legacyRecords.length})</summary><p>Earlier generic records remain unchanged. New stock activity is tracked in the permanent movement ledger above.</p><div className="inventory-legacy-table"><div className="inventory-legacy-row inventory-legacy-head"><b>Record</b><b>Code / category</b><b>Recorded quantity</b></div>{legacyRecords.map(row=><div className="inventory-legacy-row" key={row.id}><b>{row.data?.['Item name']||row.title}</b><span>{row.data?.['Item code']||'â€”'} Â· {row.data?.Category||'Uncategorised'}</span><span>{row.data?.Quantity||'â€”'} {row.data?.Unit||''}</span></div>)}</div></details>}
    {archivedItems.length>0&&<details className="inventory-legacy"><summary>Archived stock items ({archivedItems.length})</summary><p>Restore recalculates each on-hand balance from its recorded movements and writes an audit event.</p><div className="inventory-legacy-table"><div className="inventory-legacy-row inventory-legacy-head"><b>Item</b><b>Archived</b><b>Balance / restore</b></div>{archivedItems.map(item=><div className="inventory-legacy-row" key={item.id}><b>{item.name}<small>{item.itemCode} Â· {item.category}</small></b><span>{item.archivedAt?new Date(item.archivedAt).toLocaleDateString():'â€”'}</span><span>{item.currentQuantity} {item.unit}{canWrite&&<><label className="inventory-restore-reason">Restore reason<input aria-label={`Restore reason for ${item.name}`} maxLength={240} value={restoreReasons[item.id]||''} onChange={event=>setRestoreReasons(current=>({...current,[item.id]:event.target.value}))}/></label><button type="button" className="secondary-btn" disabled={busy||String(restoreReasons[item.id]||'').trim().length<3} onClick={()=>restoreItem(item.id)}>Restore & reconcile</button></>}</span></div>)}</div></details>}
  </section>;
}
