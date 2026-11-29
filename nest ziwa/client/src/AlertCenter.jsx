import React,{useCallback,useEffect,useState} from 'react';
import {Bell,CheckCircle,RefreshCw,AlertTriangle,Send} from 'lucide-react';

const CAN_CREATE_ALERTS=['SYSTEM_ADMIN','HEADTEACHER','BURSAR','DIRECTOR'];

export default function AlertCenter({request,user}){
 const[items,setItems]=useState([]),[error,setError]=useState(''),[notice,setNotice]=useState(''),[loading,setLoading]=useState(true),[saving,setSaving]=useState(false);
 const[title,setTitle]=useState(''),[message,setMessage]=useState(''),[severity,setSeverity]=useState('WARNING'),[targetRole,setTargetRole]=useState('BURSAR');
 const load=useCallback(()=>{setLoading(true);request('/notifications').then(data=>setItems(data.notifications||[])).catch(e=>setError(e.message)).finally(()=>setLoading(false));},[]);
 useEffect(()=>{load();},[load]);
 async function createAlert(event){
  event.preventDefault();setSaving(true);setError('');setNotice('');
  try{
   await request('/notifications',{method:'POST',body:JSON.stringify({title,message,severity,targetRole})});
   setTitle('');setMessage('');setSeverity('WARNING');setTargetRole('BURSAR');setNotice('Administration alert created and recorded in the audit log.');
   await load();
  }catch(e){setError(e.message);}finally{setSaving(false);}
 }
 async function resolve(id){try{setError('');await request(`/notifications/${id}/resolve`,{method:'PATCH',body:'{}'});load();}catch(e){setError(e.message);}}
 const canCreate=CAN_CREATE_ALERTS.includes(user?.role);
 return <section className="alert-center">
  <div className="page-head"><div><div className="eyebrow">SCHOOL NOTIFICATIONS</div><h1>Alerts & conflicts</h1><p>Payment mismatches and action items assigned to your role.</p></div><button className="secondary-btn" onClick={load}><RefreshCw size={15}/> Refresh</button></div>
  {error&&<div className="alert" role="alert">{error}</div>}{notice&&<div className="success-banner" role="status"><CheckCircle size={16}/>{notice}</div>}
  {canCreate&&<form className="record-form" style={{display:'grid',gap:12,margin:'14px 0 20px'}} onSubmit={createAlert}>
   <div><h2 style={{display:'flex',alignItems:'center',gap:8,margin:0,color:'var(--theme-green)',fontSize:15}}><Bell size={18}/> Create administration alert</h2><p>Assign a follow-up to the appropriate school role. The creator and alert details are added to the audit log.</p></div>
   <label>Alert title<input required minLength={3} maxLength={150} value={title} onChange={event=>setTitle(event.target.value)} placeholder="For example: Verify fee statement mismatch"/></label>
   <label>Details<textarea required minLength={3} maxLength={1000} rows={3} value={message} onChange={event=>setMessage(event.target.value)} placeholder="Describe what needs checking and any relevant reference." style={{resize:'vertical',minHeight:75,border:'1px solid #e7e1ec',borderRadius:8,padding:'10px 11px',font:'inherit',fontSize:12,color:'#30263a'}}/></label>
   <div className="record-form-row" style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(220px,1fr))',gap:12}}>
    <label>Priority<select value={severity} onChange={event=>setSeverity(event.target.value)}><option value="INFO">Information</option><option value="WARNING">Follow-up</option><option value="HIGH">Urgent</option></select></label>
    <label>Assign to<select value={targetRole} onChange={event=>setTargetRole(event.target.value)}><option value="ALL">All administration roles</option><option value="SYSTEM_ADMIN">System Administrator</option><option value="HEADTEACHER">Headteacher</option><option value="BURSAR">Bursar / Accountant</option><option value="DIRECTOR">Director</option><option value="EXAM_OFFICER">Examinations Officer</option></select></label>
   </div>
   <button className="primary-btn" type="submit" disabled={saving}><Send size={15}/>{saving?'Creating...':'Create alert'}</button>
  </form>}
  {loading?<div className="empty">Loading alerts…</div>:items.length===0?<div className="empty"><CheckCircle size={28}/><b>No open alerts</b><span>New conflicts and assigned notices appear here.</span></div>:items.map(item=><article className={`alert-row severity-${item.severity.toLowerCase()}`} key={item.id}><div className="alert-icon"><AlertTriangle size={18}/></div><div><b>{item.title}</b><p>{item.message}</p><small>{new Date(item.createdAt).toLocaleString()} · {item.severity}</small></div><button className="secondary-btn" onClick={()=>resolve(item.id)}><CheckCircle size={15}/> Mark resolved</button></article>)}
 </section>;
}
