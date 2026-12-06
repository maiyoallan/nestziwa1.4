import React, { useEffect, useState } from 'react';
import { Download, FileSpreadsheet, LayoutDashboard, Users, Wallet, BookOpen, ClipboardCheck, BriefcaseBusiness, Package, Bus, MessageSquare, CalendarDays, FileText, Settings, LogOut, Menu, Search, Plus, RefreshCw, GraduationCap, ShieldCheck, Eye, EyeOff, Pencil, Upload, Mail, X } from 'lucide-react';
import ImageAssetTools from './ImageAssetTools.jsx';
import NewsletterDesigner from './NewsletterDesigner.jsx';
import UserManagement from './UserManagement.jsx';
import ThemeSettings from './ThemeSettings.jsx';
import ReportCardStudio from './ReportCardStudio.jsx';
import FinanceWorkbench from './FinanceWorkbench.jsx';
import AlertCenter from './AlertCenter.jsx';
import AssistantPanel from './AssistantPanel.jsx';
import FloatingAssistant from './FloatingAssistant.jsx';
import DirectorWorkspace from './DirectorWorkspace.jsx';
import StudentIDStudio from './StudentIDStudio.jsx';
import SearchableStudentSelect from './SearchableStudentSelect.jsx';
import WhatsAppSettings from './WhatsAppSettings.jsx';
import PaymentVerificationStudio from './PaymentVerificationStudio.jsx';
import PaymentPromptConsole from './PaymentPromptConsole.jsx';
import ParentPortal from './ParentPortal.jsx';
import SalaryRunStudio from './SalaryRunStudio.jsx';
import TransportWorkbench from './TransportWorkbench.jsx';
import DocumentsWorkbench from './DocumentsWorkbench.jsx';
import ExcelImportWorkbench from './ExcelImportWorkbench.jsx';
import InventoryWorkbench from './InventoryWorkbench.jsx';
import {downloadDocx,downloadHtml,downloadXlsx,printHtml} from './exportUtils.js';
import { enqueueOfflineMutation, pendingOfflineMutations, syncOfflineMutations } from './offlineQueue.js';
import { PwaInstallButton } from './PwaInstall.jsx';

const API = (import.meta.env.VITE_API_URL || 'https://nestziwa1-4.onrender.com/api').replace(/\/+$/, '');
const NAV = [
 ['dashboard','Overview',LayoutDashboard],
 ['mychildren','My children & payments',Users],['payroll','Salary disbursements',Wallet],
 ['admissions','Admissions',ClipboardCheck],['students','Students',Users],['guardians','Parents & Guardians',Users],
 ['classes','Classes & Streams',BookOpen],['academics','Academics & Subjects',GraduationCap],['attendance','Attendance',CalendarDays],['discipline','Discipline & Welfare',ShieldCheck],
 ['fees','Fees & Invoices',Wallet],['payments','Payments & Receipts',Wallet],['expenses','Expenses & Cashbook',Wallet],['imports','Excel Imports & Review',FileSpreadsheet],
 ['hr','Staff & HR',BriefcaseBusiness],['examinations','Examinations & Results',BookOpen],
 ['inventory','Inventory & Stores',Package],['procurement','Suppliers & Procurement',Package],
 ['transport','Transport & Buses',Bus],['timetable','Timetable & Calendar',CalendarDays],
 ['communications','Announcements',MessageSquare],['newsletter','Newsletter Studio',Mail],['reportcards','Report Card Studio',FileText],['idcards','Student ID Cards',FileText],['accounting','Accounting & Cashbooks',Wallet],['notifications','Alerts & Conflicts',MessageSquare],['assistant','AI Staff Assistant',GraduationCap],['schools','Linked Schools',BriefcaseBusiness],['audit','Administration Audit Log',ShieldCheck],['reports','Reports & Analytics',FileText],['documents','Documents & Certificates',FileText],['settings','System Settings',Settings]
];
const SCREEN_ROLES = {
 dashboard: ['SYSTEM_ADMIN','HEADTEACHER','EXAM_OFFICER','DIRECTOR','BURSAR','TEACHER','ADMISSIONS','STOREKEEPER','TRANSPORT_MANAGER','DRIVER','PARENT','STUDENT'],
 mychildren: ['PARENT'], payroll: ['DIRECTOR'],
 admissions: ['SYSTEM_ADMIN','HEADTEACHER','ADMISSIONS'],
 students: ['SYSTEM_ADMIN','HEADTEACHER','ADMISSIONS','TEACHER','EXAM_OFFICER','BURSAR','STUDENT'],
 guardians: ['SYSTEM_ADMIN','HEADTEACHER','ADMISSIONS'],
 classes: ['SYSTEM_ADMIN','HEADTEACHER','TEACHER','ADMISSIONS'],
 academics: ['SYSTEM_ADMIN','HEADTEACHER','TEACHER'], attendance: ['SYSTEM_ADMIN','HEADTEACHER','TEACHER'], discipline: ['SYSTEM_ADMIN','HEADTEACHER'],
 fees: ['SYSTEM_ADMIN','HEADTEACHER','BURSAR'], payments: ['SYSTEM_ADMIN','HEADTEACHER','BURSAR','DIRECTOR'], imports: ['SYSTEM_ADMIN','HEADTEACHER','BURSAR'],
 expenses: ['SYSTEM_ADMIN','HEADTEACHER','BURSAR'], hr: ['SYSTEM_ADMIN','HEADTEACHER'],
 examinations: ['SYSTEM_ADMIN','HEADTEACHER','EXAM_OFFICER','TEACHER','STUDENT'],
 inventory: ['SYSTEM_ADMIN','HEADTEACHER','BURSAR','STOREKEEPER'], procurement: ['SYSTEM_ADMIN','HEADTEACHER','STOREKEEPER','BURSAR'],
 transport: ['SYSTEM_ADMIN','HEADTEACHER','TRANSPORT_MANAGER','DRIVER','BURSAR','DIRECTOR'],
 timetable: ['SYSTEM_ADMIN','HEADTEACHER','TEACHER'], communications: ['SYSTEM_ADMIN','HEADTEACHER','TEACHER','EXAM_OFFICER'],
 newsletter: ['SYSTEM_ADMIN','HEADTEACHER','TEACHER','EXAM_OFFICER'],
 reportcards: ['SYSTEM_ADMIN','HEADTEACHER','EXAM_OFFICER','TEACHER'],
 idcards: ['SYSTEM_ADMIN','HEADTEACHER','ADMISSIONS','TEACHER'],
 accounting: ['SYSTEM_ADMIN','HEADTEACHER','BURSAR','DIRECTOR'],
 notifications: ['SYSTEM_ADMIN','HEADTEACHER','BURSAR','EXAM_OFFICER','TEACHER','ADMISSIONS','STOREKEEPER','TRANSPORT_MANAGER','DIRECTOR'],
 assistant: ['SYSTEM_ADMIN','HEADTEACHER','BURSAR','TEACHER','EXAM_OFFICER','ADMISSIONS','DIRECTOR','STOREKEEPER','TRANSPORT_MANAGER','DRIVER'],
 schools: ['DIRECTOR'], audit: ['SYSTEM_ADMIN','HEADTEACHER','DIRECTOR'],
 reports: ['SYSTEM_ADMIN','HEADTEACHER','EXAM_OFFICER','BURSAR'],
 documents: ['SYSTEM_ADMIN','HEADTEACHER','ADMISSIONS'], settings: ['SYSTEM_ADMIN','HEADTEACHER']
};
const ROLE_LABEL = { SYSTEM_OWNER:'System Owner', SYSTEM_ADMIN:'System Administrator', HEADTEACHER:'Headteacher', DEPUTY_HEADTEACHER:'Deputy Headteacher', EXAM_OFFICER:'Chief Examinations Officer', DIRECTOR:'Director', BURSAR:'Bursar / Accountant', TEACHER:'Teacher', ADMISSIONS:'Admissions Officer', HR_OFFICER:'Human Resources Officer', STOREKEEPER:'Storekeeper', TRANSPORT_MANAGER:'Transport Manager', DRIVER:'Driver', PARENT:'Parent / Guardian', STUDENT:'Student' };
for (const roleList of Object.values(SCREEN_ROLES)) if (!roleList.includes('SYSTEM_OWNER')) roleList.push('SYSTEM_OWNER');
const CUSTOM_SCREENS=['newsletter','reportcards','accounting','payments','payroll','mychildren','notifications','assistant','schools','audit','idcards','imports','documents'];
function escapeHtml(value){return String(value??'').replace(/[&<>"']/g,character=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[character]));}
function normalizeSchoolTheme(theme={}){const legacy={'#16804a':'#15803D','#36a9dc':'#0284C7'};const green=String(theme.green||'').toLowerCase(),sky=String(theme.sky||'').toLowerCase();return{...theme,...(green?{green:legacy[green]||theme.green}:{}),...(sky?{sky:legacy[sky]||theme.sky}:{})};}
function readStoredToken(){return '';}
function readStoredUser(){try{const value=JSON.parse(localStorage.getItem('nz_user')||'null');return value&&typeof value==='object'&&!Array.isArray(value)?value:null;}catch{return null;}}
function App(){
 const [token,setToken]=useState(readStoredToken);
 const [user,setUser]=useState(readStoredUser);
  const [logoSrc,setLogoSrc]=useState('/nest-ziwa-crest.png');
  const [logoVersion,setLogoVersion]=useState(0);
  const [profilePictureUrl,setProfilePictureUrl]=useState('');
 const [active,setActive]=useState('dashboard');
 const [records,setRecords]=useState([]);
 const [moduleInfo,setModuleInfo]=useState(null);
 const [loading,setLoading]=useState(false);
 const [error,setError]=useState('');
 const [query,setQuery]=useState('');
 const [showForm,setShowForm]=useState(false);
 const [formTitle,setFormTitle]=useState('');
 const [formData,setFormData]=useState({});
  const [editingRecordId,setEditingRecordId]=useState('');
  const [formReason,setFormReason]=useState('');
  const [admissionSuggestion,setAdmissionSuggestion]=useState('');
  const [importing,setImporting]=useState(false);
  const [importMessage,setImportMessage]=useState('');
  const [accountingNotice,setAccountingNotice]=useState('');
  const [studentProfile,setStudentProfile]=useState(null);
  const [reportCardStudentId,setReportCardStudentId]=useState('');
  const [idCardStudentId,setIdCardStudentId]=useState('');
  const [studentClassFilter,setStudentClassFilter]=useState('');
  const [studentStatusFilter,setStudentStatusFilter]=useState('');
  const [balanceMin,setBalanceMin]=useState('');
  const [balanceMax,setBalanceMax]=useState('');
  const [balanceStatusFilter,setBalanceStatusFilter]=useState('');
  const [studentBalances,setStudentBalances]=useState({});
  const [studentChoices,setStudentChoices]=useState([]);
  const [marklistClass,setMarklistClass]=useState('');
  const fileInputRef=React.useRef(null);
  const photoInputRef=React.useRef(null);
  const [photoImporting,setPhotoImporting]=useState(false);
  const [photoImportMessage,setPhotoImportMessage]=useState('');
 const [mobileOpen,setMobileOpen]=useState(false);
 const [offlinePending,setOfflinePending]=useState(0),[offlineStatus,setOfflineStatus]=useState('');
 useEffect(()=>{
  if(token||!readStoredUser()||localStorage.getItem('nz_session_present')!=='1')return;
  fetch(`${API}/auth/refresh`,{method:'POST',credentials:'include',headers:{'Content-Type':'application/json'},body:'{}'})
   .then(response=>response.ok?response.json():null)
   .then(data=>{if(data?.token){setToken(data.token);setUser(data.user||readStoredUser());localStorage.setItem('nz_user',JSON.stringify(data.user||readStoredUser()));}})
   .catch(()=>{});
 },[]);
 useEffect(()=>{
  async function refreshPending(){
   try{const queued=await pendingOfflineMutations();setOfflinePending(queued.length);}catch{}
  }
  refreshPending();
  async function handleOnline(){
   if(!navigator.onLine)return;
   const results=await syncOfflineMutations(API,token);
   const queued=await pendingOfflineMutations();
   setOfflinePending(queued.length);
   const conflicts=results.filter(result=>result.status==='CONFLICT').length;
   const failures=results.filter(result=>result.status==='FAILED').length;
   if(results.length)setOfflineStatus(conflicts?`${conflicts} change${conflicts===1?'':'s'} require conflict review.`:failures?`${failures} change${failures===1?'':'s'} could not synchronize.`:`Offline changes synchronized successfully.`);
  }
  window.addEventListener('online',handleOnline);
  if(navigator.onLine&&token)handleOnline();
  return()=>window.removeEventListener('online',handleOnline);
 },[token]);
 async function request(path,opts={}){
  const {responseType,disableOfflineQueue,...fetchOptions}=opts;
  async function send(currentToken){
    return fetch(`${API}${path}`,{...fetchOptions,credentials:'include',headers:{'Content-Type':'application/json',...(currentToken?{Authorization:`Bearer ${currentToken}`}:{}) ,...(opts.headers||{})}});
  }
  let res;
  try {
   res=await send(token);
  } catch (networkError) {
   if(!disableOfflineQueue&&['POST','PATCH','PUT','DELETE'].includes(String(fetchOptions.method||opts.method||'GET').toUpperCase())){
    await enqueueOfflineMutation(path,{method:String(fetchOptions.method||opts.method||'POST').toUpperCase(),body:fetchOptions.body||opts.body||null,headers:opts.headers||{}});
    const queued=await pendingOfflineMutations();
    setOfflinePending(queued.length);
    setOfflineStatus(`${queued.length} change${queued.length===1?'':'s'} queued safely for synchronization.`);
    throw Object.assign(new Error('Connection unavailable. The change was saved locally and will not be silently lost.'),{offlineQueued:true});
   }
   throw networkError;
  }
  if(res.status===401&&!['/auth/login','/auth/refresh','/auth/logout'].includes(path)){
   if(localStorage.getItem('nz_session_present')==='1'){
    const refresh=await fetch(`${API}/auth/refresh`,{method:'POST',credentials:'include',headers:{'Content-Type':'application/json'},body:'{}'});
    if(refresh.ok){
     const renewed=await refresh.json();
     setToken(renewed.token);
     res=await send(renewed.token);
    }
   }
  }
  if(responseType==='blob'){
   if(!res.ok){const data=await res.json().catch(()=>({}));throw Object.assign(new Error(data.message||'Request failed'),{nextAdmissionNumber:data.nextAdmissionNumber});}
   return res.blob();
  }
  const data=await res.json().catch(()=>({}));
   if(!res.ok) throw Object.assign(new Error(data.message||'Request failed'),{nextAdmissionNumber:data.nextAdmissionNumber,mfaRequired:data.mfaRequired});
  return data;
 }
 async function login(email,password,factor){
  const data=await request('/auth/login',{method:'POST',body:JSON.stringify({email,password,...(factor||{})})});
   localStorage.setItem('nz_user',JSON.stringify(data.user));localStorage.setItem('nz_session_present','1');setToken(data.token);setUser(data.user);
 }
 function logout(){request('/auth/logout',{method:'POST'}).catch(()=>{});localStorage.removeItem('nz_user');localStorage.removeItem('nz_session_present');setToken('');setUser(null);setActive('dashboard');}
  useEffect(()=>{
   let objectUrl='',active=true;
   async function loadLogo(){
    let response;
    if(token&&user?.role!=='DIRECTOR'){
     response=await fetch(`${API}/assets/logo?v=${logoVersion}`,{cache:'no-store',headers:{Authorization:`Bearer ${token}`}});
    }
    if(!response||response.status===204||!response.ok)response=await fetch(`${API}/public/logo`,{cache:'no-store'});
    if(!response.ok)return;
    const blob=await response.blob();
    if(active){objectUrl=URL.createObjectURL(blob);setLogoSrc(objectUrl);}
   }
   loadLogo().catch(()=>{});
   return()=>{active=false;if(objectUrl)URL.revokeObjectURL(objectUrl);};
  },[token,user?.role,logoVersion]);
  useEffect(()=>{
   if(!token)return;
   let objectUrl='';
   fetch(`${API}/assets/profile-picture`,{credentials:'include',headers:token?{Authorization:`Bearer ${token}`}:{}})
    .then(response=>response.ok?response.blob():null)
    .then(blob=>{if(blob){objectUrl=URL.createObjectURL(blob);setProfilePictureUrl(objectUrl);}else setProfilePictureUrl('');})
    .catch(()=>setProfilePictureUrl(''));
   return()=>{if(objectUrl)URL.revokeObjectURL(objectUrl);};
  },[token]);
  useEffect(()=>{let alive=true;const apply=value=>{const theme=normalizeSchoolTheme(value);if(theme?.green)document.documentElement.style.setProperty('--theme-green',theme.green);if(theme?.sky)document.documentElement.style.setProperty('--theme-sky',theme.sky);return theme;};try{const local=JSON.parse(localStorage.getItem('nz_theme')||'{}');const normalized=apply(local);localStorage.setItem('nz_theme',JSON.stringify(normalized));}catch{}const url=token&&user?.role!=='DIRECTOR'?`${API}/assets/theme`:`${API}/public/theme`;fetch(url,{headers:token&&user?.role!=='DIRECTOR'?{Authorization:`Bearer ${token}`}:{}}).then(response=>response.ok?response.json():null).then(async theme=>{let value=theme;if(!value&&token){const response=await fetch(`${API}/public/theme`);value=response.ok?await response.json():null;}if(alive&&value){const normalized=apply(value);localStorage.setItem('nz_theme',JSON.stringify(normalized));}}).catch(()=>{});return()=>{alive=false;};},[token,user?.role]);
 useEffect(()=>{if(token&&!user){request('/auth/me').then(d=>setUser(d.user)).catch(logout)}},[token]);
  useEffect(()=>{if(active==='students'&&['SYSTEM_ADMIN','HEADTEACHER','BURSAR','DIRECTOR'].includes(user?.role))request('/accounting/student-balances').then(d=>setStudentBalances(Object.fromEntries((d.balances||[]).map(row=>[row.admissionNumber,row])))).catch(()=>setStudentBalances({}));},[active,user?.role]);
  useEffect(()=>{if(!token||!showForm||active==='students'||!(moduleInfo?.fields||[]).some(field=>/student|admission number/i.test(field))){setStudentChoices([]);return;}let alive=true;request('/records/students').then(data=>{if(alive)setStudentChoices(data.records||[]);}).catch(()=>{if(alive)setStudentChoices([]);});if(['SYSTEM_ADMIN','HEADTEACHER','BURSAR','DIRECTOR'].includes(user?.role))request('/accounting/student-balances').then(data=>{if(alive)setStudentBalances(Object.fromEntries((data.balances||[]).map(row=>[row.admissionNumber,row])));}).catch(()=>{});return()=>{alive=false;};},[token,showForm,active,moduleInfo?.fields?.join(','),user?.role]);
  useEffect(()=>{if(token&&active!=='dashboard'&&!CUSTOM_SCREENS.includes(active))loadRecords(active);},[token,active]);
  useEffect(()=>{if(active==='examinations'&&moduleInfo?.options?.Class?.length)setMarklistClass(current=>current||moduleInfo.options.Class[0]);},[active,moduleInfo]);
  useEffect(()=>{
   if(!token||active!=='students'||!showForm){setAdmissionSuggestion('');return;}
   let cancelled=false;
   request('/records/admission-number/suggest').then(({nextAdmissionNumber})=>{
    if(cancelled)return;
    setAdmissionSuggestion(nextAdmissionNumber);
    setFormData(current=>current['Admission number']?current:{...current,'Admission number':nextAdmissionNumber});
   }).catch(e=>{if(!cancelled)setError(e.message)});
   return ()=>{cancelled=true;};
  },[showForm,active,token]);
  async function loadRecords(module){setLoading(true);setError('');try{const d=await request(`/records/${module}`);setRecords(d.records||[]);setModuleInfo(d.module);}catch(e){setError(e.message);setRecords([])}finally{setLoading(false)}}
  function updateField(field,value){setFormData(current=>({...current,[field]:/name/i.test(field)?String(value).toUpperCase():value}));}
  function editRecord(record){setEditingRecordId(record.id);setFormReason('');setFormTitle(record.title||'');setFormData(record.data||{});setImportMessage('');setError('');setShowForm(true);}
  function openStudentProfile(record){setStudentProfile(record);}
  async function downloadStudentTemplate(){
   const XLSX=await import('xlsx');
   const columns=['Admission number','Full name','Section','Class','Date of birth','Status','Record title'];
   const studentsSheet=XLSX.utils.aoa_to_sheet([columns]);
   studentsSheet['!cols']=[{wch:22},{wch:30},{wch:20},{wch:16},{wch:18},{wch:22},{wch:26}];
   const exampleSheet=XLSX.utils.aoa_to_sheet([columns,['','MARY WANJIKU NJOROGE','PRIMARY','GRADE 1','2019-05-14','ACTIVE','NEW STUDENT']]);
   exampleSheet['!cols']=studentsSheet['!cols'];
   const instructionSheet=XLSX.utils.aoa_to_sheet([
    ['NEST ZIWA STUDENT UPLOAD - HOW TO FILL THIS WORKBOOK'],
    ['1. Enter one student per row on the Students sheet. Keep the header row unchanged.'],
    ['2. The Example sheet shows the required format. Do not upload or copy the example row.'],
    ['3. Leave Admission number blank to assign the next available number automatically.'],
    ['4. Enter every name in CAPITAL LETTERS. The system will also convert names to capitals.'],
    ['5. Choose Section from: '+(moduleInfo?.options?.Section||[]).join(', ')],
    ['6. Choose Class from: '+(moduleInfo?.options?.Class||[]).join(', ')],
    ['7. Choose Status from: '+(moduleInfo?.options?.Status||[]).join(', ')],
    ['8. Enter Date of birth as YYYY-MM-DD (for example, 2019-05-14). It may be left blank.'],
    ['9. Record title choices: '+(moduleInfo?.titleOptions||[]).join(', ')],
    ['10. Remove all example or blank rows before upload. Maximum 500 students per file.']
   ]);
   instructionSheet['!cols']=[{wch:120}];
   const workbook=XLSX.utils.book_new();
   XLSX.utils.book_append_sheet(workbook,studentsSheet,'Students');
   XLSX.utils.book_append_sheet(workbook,exampleSheet,'Example');
   XLSX.utils.book_append_sheet(workbook,instructionSheet,'Instructions');
   XLSX.writeFile(workbook,'Nest-Ziwa-Student-Upload-Template.xlsx');
  }
  function excelDate(value,XLSX){
   if(value instanceof Date&&!Number.isNaN(value.getTime()))return value.toISOString().slice(0,10);
   if(typeof value==='number'){
    const parsed=XLSX.SSF.parse_date_code(value);
    if(parsed)return `${parsed.y}-${String(parsed.m).padStart(2,'0')}-${String(parsed.d).padStart(2,'0')}`;
   }
   return String(value??'').trim();
  }
  async function importStudents(event){
   const file=event.target.files?.[0];
   if(!file)return;
   setImporting(true);setError('');setImportMessage('');
   try{
    const XLSX=await import('xlsx');
    const workbook=XLSX.read(await file.arrayBuffer(),{type:'array',cellDates:true});
    const sheet=workbook.Sheets.Students||workbook.Sheets[workbook.SheetNames[0]];
    if(!sheet)throw new Error('The workbook does not contain a Students sheet. Download the template and fill that sheet.');
    const rows=XLSX.utils.sheet_to_json(sheet,{defval:'',raw:true});
    const keyFor=value=>String(value).trim().toLowerCase().replace(/\s+/g,' ');
    const read=(row,label)=>{
     const target=keyFor(label);
     const key=Object.keys(row).find(column=>keyFor(column)===target);
     return key?row[key]:'';
    };
    const populated=rows.filter(row=>Object.values(row).some(value=>String(value??'').trim()!==''));
    if(!populated.length)throw new Error('No student rows found. Fill the Students sheet and try again.');
    if(populated.length>500)throw new Error('Upload up to 500 students at a time.');
    const recordsToImport=populated.map(row=>({
     title:String(read(row,'Record title')||'NEW STUDENT').trim().toUpperCase(),
     data:{
      'Admission number':String(read(row,'Admission number')||'').trim().toUpperCase(),
      'Full name':String(read(row,'Full name')||'').trim().toUpperCase(),
      Section:String(read(row,'Section')||'').trim().toUpperCase(),
      Class:String(read(row,'Class')||'').trim().toUpperCase(),
      'Date of birth':excelDate(read(row,'Date of birth'),XLSX),
      Status:String(read(row,'Status')||'').trim().toUpperCase()
     }
    }));
    const result=await request('/records/students/import',{method:'POST',body:JSON.stringify({records:recordsToImport})});
    setImportMessage(`Imported ${result.imported} students. Admission numbers were checked and any blank numbers were assigned automatically.`);
    loadRecords('students');
   }catch(e){setError(e.message)}finally{setImporting(false);event.target.value='';}
  }
  function compressPhoto(file){return new Promise((resolve,reject)=>{const image=new Image();const source=URL.createObjectURL(file);image.onload=()=>{const scale=Math.min(1,1000/Math.max(image.naturalWidth,image.naturalHeight));const canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(image.naturalWidth*scale));canvas.height=Math.max(1,Math.round(image.naturalHeight*scale));canvas.getContext('2d').drawImage(image,0,0,canvas.width,canvas.height);URL.revokeObjectURL(source);resolve(canvas.toDataURL('image/jpeg',.82));};image.onerror=()=>{URL.revokeObjectURL(source);reject(new Error(`Could not read ${file.name}.`));};image.src=source;});}
  async function importStudentPhotos(event){
   const files=[...(event.target.files||[])];if(!files.length)return;setPhotoImporting(true);setPhotoImportMessage('');setError('');let uploaded=0;const unmatched=[];const normalize=value=>String(value||'').toUpperCase().replace(/[^A-Z0-9]/g,'');
   try{for(const file of files){const stem=file.name.replace(/\.[^.]+$/,'');const key=normalize(stem);const student=records.find(row=>normalize(row.data?.['Admission number'])===key)||records.find(row=>normalize(row.data?.['Full name'])===key);if(!student){unmatched.push(file.name);continue;}const dataUrl=await compressPhoto(file);await request(`/records/students/${student.id}/photo`,{method:'POST',body:JSON.stringify({fileName:file.name,mimeType:'image/jpeg',dataBase64:dataUrl.split(',')[1]})});uploaded++;}
    setPhotoImportMessage(`Added photos to ${uploaded} student record${uploaded===1?'':'s'}.${unmatched.length?` Could not match: ${unmatched.join(', ')}. Name each image with the student's admission number to match it automatically.`:''}`);
   }catch(e){setError(`Photo upload stopped after ${uploaded} photo${uploaded===1?'':'s'}: ${e.message}`);}finally{setPhotoImporting(false);event.target.value='';}
  }
  async function downloadMarkList(){
   const XLSX=await import('xlsx');
   const studentData=await request('/records/students');
   const classStudents=(studentData.records||[]).filter(student=>student.data?.Class===marklistClass).sort((a,b)=>String(a.data?.['Full name']||'').localeCompare(String(b.data?.['Full name']||'')));
   const classResults=records.filter(record=>record.data?.Class===marklistClass);
   const columns=['No.','Admission number','Full name','Section','Class','Assessment','Term','Subject','Score','Maximum score','Grade','Teacher remarks'];
   const rows=classStudents.flatMap((student,index)=>{
    const admission=String(student.data?.['Admission number']||'').toUpperCase();
    const matches=classResults.filter(result=>String(result.data?.['Student admission number']||'').trim().toUpperCase()===admission);
    return (matches.length?matches:[null]).map(result=>[index+1,admission,student.data?.['Full name']||'',student.data?.Section||'',student.data?.Class||'',result?.data?.Assessment||'',result?.data?.Term||'',result?.data?.Subject||'',result?.data?.Score??'',result?.data?.['Maximum score']??'',result?.data?.Grade||'',result?.data?.Remarks||'']);
   });
   const sheet=XLSX.utils.aoa_to_sheet([[`NEST ZIWA SCHOOLS - ${marklistClass} CLASS MARK LIST`],columns,...rows]);
   sheet['!cols']=columns.map((column,index)=>({wch:index<5?22:18}));
   const workbook=XLSX.utils.book_new();
   XLSX.utils.book_append_sheet(workbook,sheet,'Class Mark List');
   XLSX.utils.book_append_sheet(workbook,XLSX.utils.aoa_to_sheet([['Instructions'],['Fill score, maximum score, grade, and teacher remarks after assessment.'],['Student and class details are copied from the school student register.'],['If marks exist in the Examinations module, they are included as of the download date.']]),'Instructions');
   XLSX.writeFile(workbook,`Nest-Ziwa-${marklistClass.replace(/\s+/g,'-')}-Mark-List.xlsx`);
  }
  async function saveRecord(e){
   e.preventDefault();
   const editing=Boolean(editingRecordId);
   const path=editing?`/records/${active}/${editingRecordId}`:`/records/${active}`;
   try{
    const saved=await request(path,{method:editing?'PATCH':'POST',body:JSON.stringify({title:formTitle,data:formData,...(active==='examinations'&&editing?{reason:formReason}: {})})});
    if(['fees','payments','expenses'].includes(active)&&saved.accounting)setAccountingNotice(saved.accounting.posted?`Posted to double-entry ledger as ${saved.accounting.entryNumber}.`:saved.accounting.message||'Financial record saved for review.');
    setShowForm(false);setEditingRecordId('');setFormReason('');setFormTitle('');setFormData({});loadRecords(active);
   }catch(e){setError(e.message);if(e.nextAdmissionNumber){setAdmissionSuggestion(e.nextAdmissionNumber);setFormData(current=>({...current,'Admission number':e.nextAdmissionNumber}));}}
  }
 async function deleteRecord(id){if(!confirm('Delete this record?'))return;try{await request(`/records/${active}/${id}`,{method:'DELETE'});loadRecords(active)}catch(e){setError(e.message)}}
 const visible=records.filter(r=>{const data=r.data||{};if(!(r.title+' '+JSON.stringify(data)).toLowerCase().includes(query.toLowerCase()))return false;if(active==='students'){const balance=studentBalances[String(data['Admission number']||'').toUpperCase()];if(studentClassFilter&&data.Class!==studentClassFilter)return false;if(studentStatusFilter&&data.Status!==studentStatusFilter)return false;if(balanceMin!==''&&Number(balance?.balance||0)<Number(balanceMin))return false;if(balanceMax!==''&&Number(balance?.balance||0)>Number(balanceMax))return false;if(balanceStatusFilter&&balance?.status!==balanceStatusFilter)return false;}if(active==='fees'){const amount=Number(data['Amount (KES)']??data.Amount??data.Balance??data['Fee balance']??0);if(balanceMin!==''&&amount<Number(balanceMin))return false;if(balanceMax!==''&&amount>Number(balanceMax))return false;if(studentStatusFilter&&String(data.Status||'').toUpperCase()!==studentStatusFilter)return false;}return true;});
 async function exportStudents(format){const columns=['Admission number','Full name','Section','Class','Date of birth','Status','Fee total','Paid','Balance'];const rows=visible.map(row=>{const d=row.data||{},b=studentBalances[String(d['Admission number']||'').toUpperCase()]||{};return[d['Admission number'],d['Full name'],d.Section,d.Class,d['Date of birth'],d.Status,b.fees??'',b.paid??'',b.balance??''];});if(format==='xlsx')await downloadXlsx('Students',columns,rows,'Nest-Ziwa-Filtered-Students.xlsx');if(format==='docx')downloadDocx('Filtered Student Register',columns,rows,'Nest-Ziwa-Student-Register.docx',logoSrc);if(format==='html')downloadHtml('Filtered Student Register',columns,rows,'Nest-Ziwa-Student-Register.html',logoSrc);if(format==='print')printHtml('Filtered Student Register',columns,rows,logoSrc);}
 async function exportCurrentRecords(format){const columns=moduleInfo?.fields?.length?moduleInfo.fields:Object.keys(visible[0]?.data||{});const rows=visible.map(record=>columns.map(column=>record.data?.[column]??''));const title=moduleInfo?.label||current?.[1]||'School report';const base=title.toLowerCase().replace(/[^a-z0-9]+/g,'-');if(format==='xlsx')await downloadXlsx(title,columns,rows,`Nest-Ziwa-${base}.xlsx`);if(format==='docx')downloadDocx(title,columns,rows,`Nest-Ziwa-${base}.docx`,logoSrc);if(format==='html')downloadHtml(title,columns,rows,`Nest-Ziwa-${base}.html`,logoSrc);if(format==='print')printHtml(title,columns,rows,logoSrc);}
  const accountLinkParams=new URLSearchParams(window.location.search);
  const activationToken=accountLinkParams.get('activate'),resetToken=accountLinkParams.get('reset');
  if(activationToken||resetToken)return <AccountLinkForm token={activationToken||resetToken} kind={activationToken?'activation':'reset'} request={request} logoSrc={logoSrc}/>;
  if(!token||!user)return <Login onLogin={login} logoSrc={logoSrc}/>;
  if(user.mustChangePassword)return <ChangePassword user={user} onComplete={async(currentPassword,newPassword)=>{const data=await request('/auth/change-password',{method:'POST',body:JSON.stringify({currentPassword,newPassword})});localStorage.setItem('nz_user',JSON.stringify(data.user));setUser(data.user);}}/>;
 const current=NAV.find(x=>x[0]===active);
  const customScreen=active==='inventory'?<InventoryWorkbench request={request} user={user}/>:active==='documents'?<DocumentsWorkbench request={request} user={user}/>:active==='newsletter'?<NewsletterDesigner request={request} logoSrc={logoSrc}/>:active==='reportcards'?<ReportCardStudio request={request} records={records} logoSrc={logoSrc} initialStudentId={reportCardStudentId}/>:active==='accounting'?<FinanceWorkbench request={request} user={user} logoSrc={logoSrc} onOpenPayments={()=>setActive('payments')}/>:active==='imports'?<ExcelImportWorkbench request={request} user={user}/>:active==='payments'?<><PaymentVerificationStudio request={request} user={user} logoSrc={logoSrc}/><PaymentPromptConsole request={request} user={user}/></>:active==='payroll'?<SalaryRunStudio request={request} user={user}/>:active==='mychildren'?<ParentPortal request={request} user={user} token={token} logoSrc={logoSrc}/>:active==='notifications'?<AlertCenter request={request} user={user}/>:active==='assistant'?<AssistantPanel request={request}/>:active==='schools'||active==='audit'?<DirectorWorkspace request={request} mode={active}/>:active==='idcards'?<StudentIDStudio request={request} token={token} logoSrc={logoSrc} initialStudentId={idCardStudentId}/>:null;
 return <div className="shell theme-school">
  <aside className={`sidebar ${mobileOpen?'open':''}`}>
    <div className="brand"><img className="brand-mark-image" src={logoSrc} alt="Nest Ziwa Schools crest"/><div><b>NEST ZIWA</b><small>SCHOOL MANAGEMENT</small></div><button className="mobile-close" onClick={()=>setMobileOpen(false)}><X/></button></div>
    <div className="school-label">VIRTUES ARE SUCCESS.</div>
    <PwaInstallButton className="nav-item pwa-sidebar-entry"/>
    <nav>{NAV.filter(([key])=>SCREEN_ROLES[key]?.includes(user.role)).map(([key,label,Icon])=><button key={key} className={`nav-item ${active===key?'selected':''}`} onClick={()=>{setActive(key);setMobileOpen(false)}}><Icon size={18}/><span>{label}</span></button>)}</nav>
   <div className="sidebar-bottom"><ShieldCheck size={16}/><span>Secure school workspace</span></div>
  </aside>
  <main className="main">
   <header className="topbar"><button className="menu-btn" onClick={()=>setMobileOpen(true)}><Menu/></button><div className="crumb">Nest Ziwa <span>/</span> {current?.[1]||'Overview'}</div><div className="user-area"><div className="avatar">{profilePictureUrl?<img src={profilePictureUrl} alt="" />:(user.name?.[0]||'N')}</div><div className="user-meta"><b>{user.name}</b><small>{ROLE_LABEL[user.role]||user.role}</small></div><button className="icon-btn" title="Sign out" onClick={logout}><LogOut size={18}/></button></div></header>
   {(offlinePending>0||offlineStatus)&&<div className="offline-sync-banner" role="status">{offlinePending>0?`${offlinePending} offline change${offlinePending===1?'':'s'} pending · `:''}{offlineStatus}</div>}
   <section className="content">
      {active==='dashboard'?(user.role==='STUDENT'?<StudentDashboard request={request} user={user} token={token} logoSrc={logoSrc}/>:user.role==='PARENT'?<ParentPortal request={request} user={user} token={token} logoSrc={logoSrc}/>:<Dashboard user={user} onNavigate={setActive} logoSrc={logoSrc}/>):customScreen||<div className="page-head"><div><div className="eyebrow">SCHOOL OPERATIONS</div><h1>{moduleInfo?.label||current?.[1]}</h1><p>Manage {current?.[1]?.toLowerCase()} records for Nest Ziwa Schools.</p></div><div className="page-actions">{active==='students'&&<><button className="secondary-btn" onClick={downloadStudentTemplate}><Download size={16}/> Excel template</button><button className="secondary-btn" onClick={()=>fileInputRef.current?.click()} disabled={importing}><Upload size={16}/>{importing?'Uploading...':'Upload students'}</button><input ref={fileInputRef} className="visually-hidden" type="file" accept=".xlsx,.xls,.csv" onChange={importStudents}/><button className="secondary-btn" onClick={()=>photoInputRef.current?.click()} disabled={photoImporting}><Upload size={16}/>{photoImporting?'Uploading photos...':'Bulk student photos'}</button><input ref={photoInputRef} className="visually-hidden" type="file" accept="image/png,image/jpeg,image/webp" multiple onChange={importStudentPhotos}/></>}{active==='students'&&<button className="secondary-btn" onClick={()=>setActive('idcards')}><FileText size={16}/> Print ID cards</button>}{active==='examinations'&&<div className="exam-marklist-controls"><select aria-label="Mark list class" value={marklistClass} onChange={e=>setMarklistClass(e.target.value)}>{(moduleInfo?.options?.Class||[]).map(option=><option key={option} value={option}>{option}</option>)}</select><button className="secondary-btn" onClick={downloadMarkList}><Download size={16}/> Class mark list</button></div>}{user.role!=='BURSAR'&&!(active==='classes'&&user.role==='TEACHER')&&<button className="primary-btn" onClick={()=>{setEditingRecordId('');setFormTitle(moduleInfo?.titleOptions?.[0]||'');setFormData({});setImportMessage('');setError('');setShowForm(true)}}><Plus size={17}/> Add record</button>}</div></div>}
     {active==='transport'&&<TransportWorkbench request={request} user={user} onOpenStudent={openStudentProfile}/>}
     {active!=='dashboard'&&!CUSTOM_SCREENS.includes(active)&&<><div className="toolbar"><div className="searchbox"><Search size={17}/><input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Search records..."/></div><button className="secondary-btn" onClick={()=>loadRecords(active)}><RefreshCw size={16}/> Refresh</button></div>
    {active==='students'&&<><div className="student-filter-row"><label>Class<select value={studentClassFilter} onChange={e=>setStudentClassFilter(e.target.value)}><option value="">All classes</option>{(moduleInfo?.options?.Class||[]).map(value=><option key={value}>{value}</option>)}</select></label><label>Student status<select value={studentStatusFilter} onChange={e=>setStudentStatusFilter(e.target.value)}><option value="">All statuses</option>{(moduleInfo?.options?.Status||[]).map(value=><option key={value}>{value}</option>)}</select></label>{['SYSTEM_ADMIN','HEADTEACHER','BURSAR','DIRECTOR'].includes(user.role)&&<><label>Balance status<select value={balanceStatusFilter} onChange={e=>setBalanceStatusFilter(e.target.value)}><option value="">Any balance</option><option>OWING</option><option>CLEAR</option><option>CREDIT</option></select></label><label>Minimum balance<input type="number" value={balanceMin} onChange={e=>setBalanceMin(e.target.value)}/></label><label>Maximum balance<input type="number" value={balanceMax} onChange={e=>setBalanceMax(e.target.value)}/></label></>}<button className="secondary-btn" onClick={()=>{setStudentClassFilter('');setStudentStatusFilter('');setBalanceStatusFilter('');setBalanceMin('');setBalanceMax('');setQuery('');}}>Clear filters</button></div><div className="export-actions"><button className="secondary-btn" onClick={()=>exportStudents('xlsx')}>Excel</button><button className="secondary-btn" onClick={()=>exportStudents('docx')}>Word</button><button className="secondary-btn" onClick={()=>exportStudents('html')}>Download report</button><button className="secondary-btn" onClick={()=>exportStudents('print')}><Download size={14}/> Print / PDF</button></div></>}
      {active==='fees'&&<><div className="student-filter-row"><label>Minimum amount<input type="number" min="0" value={balanceMin} onChange={e=>setBalanceMin(e.target.value)}/></label><label>Maximum amount<input type="number" min="0" value={balanceMax} onChange={e=>setBalanceMax(e.target.value)}/></label><label>Payment status<select value={studentStatusFilter} onChange={e=>setStudentStatusFilter(e.target.value)}><option value="">All statuses</option>{(moduleInfo?.options?.Status||[]).map(value=><option key={value}>{value}</option>)}</select></label></div><div className="export-actions"><button className="secondary-btn" onClick={()=>exportCurrentRecords('xlsx')}>Excel</button><button className="secondary-btn" onClick={()=>exportCurrentRecords('docx')}>Word</button><button className="secondary-btn" onClick={()=>exportCurrentRecords('html')}>Download report</button><button className="secondary-btn" onClick={()=>exportCurrentRecords('print')}>Print / PDF</button></div></>}
      {active==='settings'&&<><ProfileSettings request={request} token={token} user={user} onPictureChange={setProfilePictureUrl}/><ThemeSettings request={request}/><ImageAssetTools request={request} token={token} logoSrc={logoSrc} onLogoChange={setLogoSrc}/><WhatsAppSettings request={request}/><MfaSettings request={request} user={user}/>{(user.role==='SYSTEM_OWNER'||user.role==='SYSTEM_ADMIN')&&<UserManagement request={request} currentUser={user}/>}</>}
      {active==='students'&&importMessage&&<div className="success-banner"><FileSpreadsheet size={17}/>{importMessage}</div>}
      {active==='students'&&photoImportMessage&&<div className="success-banner"><Upload size={17}/>{photoImportMessage}</div>}
      {accountingNotice&&['fees','payments','expenses','accounting'].includes(active)&&<div className="success-banner"><FileSpreadsheet size={17}/>{accountingNotice}</div>}
      {error&&<div className="alert">{error}</div>}
      {showForm&&<form className="record-form" onSubmit={saveRecord}>
       <div className="form-head"><b>{editingRecordId?'Update':'New'} {moduleInfo?.label||'record'}</b><button type="button" className="icon-btn" onClick={()=>{setShowForm(false);setEditingRecordId('')}}><X size={18}/></button></div>
       <label>{active==='students'?'Record title / student type':'Record title'}<input required list={moduleInfo?.titleOptions?.length?'record-title-options':undefined} value={formTitle} onChange={e=>setFormTitle(e.target.value.toUpperCase())} placeholder="Choose or enter a title"/>{moduleInfo?.titleOptions?.length>0&&<datalist id="record-title-options">{moduleInfo.titleOptions.map(option=><option key={option} value={option}/>)}</datalist>}</label>
       <div className="field-grid">{(moduleInfo?.fields||[]).map(field=>{
        const options=moduleInfo?.options?.[field]||[];
        const required=active==='students'&&['Full name','Class','Section','Status'].includes(field);
        const value=formData[field]??'';
        const studentValueKey=field==='Student'?(active==='attendance'?'id':'fullName'):/admission number/i.test(field)?'admissionNumber':'';
        const useStudentSelector=Boolean(studentValueKey&&studentChoices.length);
        return <div className="record-field" key={field}>{useStudentSelector?<SearchableStudentSelect students={studentChoices} value={String(value)} valueKey={studentValueKey} balances={['SYSTEM_ADMIN','HEADTEACHER','BURSAR','DIRECTOR'].includes(user.role)?studentBalances:{}} label={field} onChange={selected=>updateField(field,selected)}/>:<label>{field}{(options.length>0||moduleInfo?.selectFields?.includes(field))?<select required={required} multiple={moduleInfo?.multiSelectFields?.includes(field)} value={moduleInfo?.multiSelectFields?.includes(field)?(Array.isArray(value)?value:[]):value} onChange={e=>updateField(field,moduleInfo?.multiSelectFields?.includes(field)?Array.from(e.target.selectedOptions,option=>option.value):e.target.value)}>{!moduleInfo?.multiSelectFields?.includes(field)&&<option value="">Select {field.toLowerCase()}</option>}{value&&!Array.isArray(value)&&!options.includes(value)&&<option value={value}>{value}</option>}{options.map(option=><option key={option} value={option}>{option}</option>)}</select>:<input required={required} type={field==='Date of birth'?'date':'text'} list={active==='students'&&field==='Admission number'?'admission-number-options':undefined} autoComplete={field==='Admission number'?'off':undefined} value={value} onChange={e=>updateField(field,e.target.value)} placeholder={field}/>}</label>}
         {active==='students'&&field==='Admission number'&&<><datalist id="admission-number-options">{admissionSuggestion&&<option value={admissionSuggestion}/>}</datalist><small className="admission-number-hint">Next available: <b>{admissionSuggestion||'Checking...'}</b></small></>}
         {moduleInfo?.fieldHelp?.[field]&&<small className="field-help">{moduleInfo.fieldHelp[field]}</small>}
        </div>;
       })}</div>
       {active==='examinations'&&editingRecordId&&<label>Correction reason<textarea required minLength={5} maxLength={500} rows={3} value={formReason} onChange={event=>setFormReason(event.target.value)} placeholder="Explain why this result is being corrected"/></label>}
       <div className="form-actions"><button type="button" className="secondary-btn" onClick={()=>{setShowForm(false);setEditingRecordId('')}}>Cancel</button><button className="primary-btn">{editingRecordId?'Update record':'Save record'}</button></div>
      </form>}
      <div className="records-card">{loading?<div className="empty"><RefreshCw className="spin"/> Loading records...</div>:visible.length===0?<div className="empty"><FileText size={30}/><b>No records found</b><span>Create your first record using Add record.</span></div>:<div className="record-list">{visible.map(r=>{const admission=String(r.data?.['Admission number']||'').toUpperCase();const balance=studentBalances[admission];return <div className="record-row" key={r.id}><div className="record-icon"><FileText size={18}/></div><div className="record-copy"><b>{active==='students'?<button className="student-name" onClick={()=>openStudentProfile(r)}>{r.data?.['Full name']||r.title}</button>:r.title}</b><small>{active==='students'&&r.data?.['Admission number']?r.data['Admission number']+' · ':''}{Object.entries(r.data||{}).filter(([,v])=>v).slice(0,3).map(([k,v])=>k+': '+v).join(' · ')||'No additional details'}</small>{active==='students'&&balance&&['SYSTEM_ADMIN','HEADTEACHER','BURSAR','DIRECTOR'].includes(user.role)&&<small>Fee balance: {balance.balance.toFixed(2)} · {balance.status}</small>}{active==='students'&&balance&&Object.keys(balance.itemBalances||{}).length>0&&<small>In-kind balances: {Object.entries(balance.itemBalances).flatMap(([item,units])=>Object.entries(units).map(([unit,value])=>`${item.replace('_',' ')} ${value.balance} ${unit}`)).join(' · ')}</small>}<small>Updated {new Date(r.updatedAt).toLocaleString()}</small></div>{user.role!=='BURSAR'&&!(active==='classes'&&user.role==='TEACHER')&&<button className="icon-btn edit-btn" aria-label={'Edit '+r.title} title="Edit record" onClick={()=>editRecord(r)}><Pencil size={16}/></button>}{['SYSTEM_ADMIN','HEADTEACHER'].includes(user.role)&&<button className="delete-btn" onClick={()=>deleteRecord(r.id)}>Delete</button>}</div>;})}</div>}</div>
    </>}
   {studentProfile&&<StudentProfilePanel record={studentProfile} token={token} user={user} request={request} onClose={()=>setStudentProfile(null)} onEdit={!['BURSAR','STUDENT'].includes(user.role)?()=>{editRecord(studentProfile);setStudentProfile(null);}:undefined} onReportCard={['SYSTEM_ADMIN','HEADTEACHER','EXAM_OFFICER','TEACHER'].includes(user.role)?()=>{setReportCardStudentId(studentProfile.id);setStudentProfile(null);setActive('reportcards');}:undefined} onIdCard={['SYSTEM_ADMIN','HEADTEACHER','ADMISSIONS','TEACHER'].includes(user.role)?()=>{setIdCardStudentId(studentProfile.id);setStudentProfile(null);setActive('idcards');}:undefined} onOpenFinance={['SYSTEM_ADMIN','HEADTEACHER','BURSAR'].includes(user.role)?()=>{setStudentProfile(null);setActive('payments');}:undefined} onOpenSibling={sibling=>setStudentProfile(sibling)} logoSrc={logoSrc}/>}
    </section>
  </main>
  <FloatingAssistant request={request} user={user} module={active}/>
 </div>;
}
function ProfileSettings({request,token,user,onPictureChange}){
 const [profile,setProfile]=useState(null),[preview,setPreview]=useState(''),[busy,setBusy]=useState(false),[message,setMessage]=useState(''),[error,setError]=useState('');
 useEffect(()=>{
  request('/assets/profile').then(data=>setProfile(data.user)).catch(error=>setError(error.message));
  let objectUrl='';
  fetch(`${API}/assets/profile-picture`,{credentials:'include',headers:token?{Authorization:`Bearer ${token}`}:{}}).then(response=>response.ok?response.blob():null).then(blob=>{if(blob){objectUrl=URL.createObjectURL(blob);setPreview(objectUrl);}}).catch(()=>{});
  return()=>{if(objectUrl)URL.revokeObjectURL(objectUrl);};
 },[token]);
 async function upload(event){
  const file=event.target.files?.[0];if(!file)return;
  setError('');setMessage('');
  if(!['image/png','image/jpeg','image/webp'].includes(file.type)){setError('Choose a PNG, JPG, or WebP image.');return;}
  if(file.size>3*1024*1024){setError('The profile picture must be smaller than 3 MB.');return;}
  const reader=new FileReader();reader.onload=async()=>{const dataUrl=String(reader.result);setPreview(dataUrl);setBusy(true);try{await request('/assets/profile-picture',{method:'PUT',body:JSON.stringify({fileName:file.name,mimeType:file.type,dataBase64:dataUrl.split(',')[1]})});const blob=await fetch(`${API}/assets/profile-picture`,{credentials:'include',headers:token?{Authorization:`Bearer ${token}`}:{}}).then(r=>r.ok?r.blob():null);if(blob){onPictureChange(URL.createObjectURL(blob));}setMessage('Profile picture saved.');}catch(uploadError){setError(uploadError.message);}finally{setBusy(false);}};reader.readAsDataURL(file);
 }
 async function remove(){
  setBusy(true);setError('');setMessage('');
  try{await request('/assets/profile-picture',{method:'DELETE'});setPreview('');onPictureChange('');setMessage('Profile picture removed.');}catch(removeError){setError(removeError.message);}finally{setBusy(false);}
 }
 return <section className="theme-settings-card"><div><div className="eyebrow">YOUR PROFILE</div><h2>{profile?.name||user.name}</h2><p>{profile?.email||user.email}</p><small>{ROLE_LABEL[profile?.role||user.role]} · Account {profile?.isActive===false?'Suspended':'Active'}</small></div><div className="profile-picture-controls"><div className="avatar profile-avatar">{preview?<img src={preview} alt="Profile preview"/>:<span>{(profile?.name||user.name)?.[0]||'U'}</span>}</div><label className="secondary-btn"><Upload size={15}/> {busy?'Saving...':'Upload picture'}<input className="visually-hidden" type="file" accept="image/png,image/jpeg,image/webp" onChange={upload}/></label>{preview&&<button type="button" className="secondary-btn" disabled={busy} onClick={remove}>Remove picture</button>}<small>PNG, JPG or WebP; maximum 3 MB.</small></div>{error&&<div className="alert">{error}</div>}{message&&<div className="success-banner">{message}</div>}</section>;
}
function MfaSettings({request,user}){
 const [secret,setSecret]=useState(''),[code,setCode]=useState(''),[message,setMessage]=useState(''),[error,setError]=useState(''),[enabled,setEnabled]=useState(Boolean(user.mfaEnabled)),[recoveryCodes,setRecoveryCodes]=useState([]),[busy,setBusy]=useState(false);
 async function setup(){setError('');setMessage('');setBusy(true);try{const data=await request('/auth/mfa/setup',{method:'POST',body:'{}'});setSecret(data.secret);setMessage('Add this secret to your authenticator app, then enter a six-digit code to enable MFA.');}catch(e){setError(e.message);}finally{setBusy(false);}}
 async function enable(e){e.preventDefault();setError('');setMessage('');setBusy(true);try{const result=await request('/auth/mfa/enable',{method:'POST',body:JSON.stringify({code})});setSecret('');setCode('');setEnabled(true);setRecoveryCodes(result.recoveryCodes||[]);setMessage('MFA is enabled. Save each recovery code now; they are shown only once.');}catch(e){setError(e.message);}finally{setBusy(false);}}
 async function regenerate(e){e.preventDefault();setError('');setMessage('');setBusy(true);try{const result=await request('/auth/mfa/recovery-codes',{method:'POST',body:JSON.stringify({code})});setCode('');setRecoveryCodes(result.recoveryCodes||[]);setMessage('New recovery codes created. Previous codes are no longer valid. Save these now.');}catch(e){setError(e.message);}finally{setBusy(false);}}
 return <section className="mfa-settings"><h2>Authenticator MFA</h2><p>Privileged account protection using a compatible TOTP authenticator.</p>{enabled?<div className="success-banner">MFA is enabled for this account.</div>:secret&&<label>Setup secret<input readOnly value={secret}/></label>}<div className="mfa-actions">{!enabled&&!secret&&<button className="secondary-btn" type="button" disabled={busy} onClick={setup}>Start MFA setup</button>}{secret&&!enabled&&<form onSubmit={enable}><label>Six-digit code<input inputMode="numeric" pattern="[0-9]{6}" maxLength="6" required value={code} onChange={e=>setCode(e.target.value.replace(/[^0-9]/g,''))}/></label><button className="primary-btn" disabled={busy}>{busy?'Enabling...':'Enable MFA'}</button></form>}{enabled&&<form onSubmit={regenerate}><label>Current authenticator code<input inputMode="numeric" pattern="[0-9]{6}" maxLength="6" required value={code} onChange={e=>setCode(e.target.value.replace(/[^0-9]/g,''))}/></label><button className="secondary-btn" disabled={busy}>{busy?'Regenerating...':'Regenerate recovery codes'}</button></form>}</div>{recoveryCodes.length>0&&<div className="mfa-recovery-codes" role="status"><b>Save these one-time recovery codes</b><p>Each code works once. Store them somewhere private; they will not be displayed again.</p><div>{recoveryCodes.map(item=><code key={item}>{item}</code>)}</div></div>}{message&&<div className="success-banner">{message}</div>}{error&&<div className="alert" role="alert">{error}</div>}</section>;
}
function Login({onLogin,logoSrc}){
 const [email,setEmail]=useState(''),[password,setPassword]=useState(''),[mfaCode,setMfaCode]=useState(''),[recoveryCode,setRecoveryCode]=useState(''),[useRecovery,setUseRecovery]=useState(false),[showPassword,setShowPassword]=useState(false),[error,setError]=useState(''),[mfaRequired,setMfaRequired]=useState(false),[busy,setBusy]=useState(false);
 async function submit(e){e.preventDefault();setBusy(true);setError('');try{await onLogin(email,password,mfaRequired?(useRecovery?{recoveryCode}:{mfaCode}):undefined)}catch(e){setError(e.message);setMfaRequired(Boolean(e.mfaRequired)||mfaRequired)}finally{setBusy(false)}}
 return <div className="login-page"><div className="login-art"><img className="login-logo-image" src="/nest-ziwa-crest.png" alt="Nest Ziwa Schools crest"/><div className="login-brand">NEST ZIWA <span>SCHOOLS</span></div><h1>Virtues are<br/><em>Success.</em></h1><p>One connected platform for school administration, learning and growth.</p><div className="art-footer">PRIMARY & SECONDARY EDUCATION</div></div><div className="login-panel"><div className="login-install-entry"><PwaInstallButton/></div><form onSubmit={submit} className="login-form"><div className="eyebrow">WELCOME BACK</div><h2>Sign in to your workspace</h2><p>Use your authorized school account to continue.</p><label>Email address<input type="email" autoComplete="username" required value={email} onChange={e=>setEmail(e.target.value)}/></label><label>Password<div className="password-input-wrap"><input id="login-password" type={showPassword?'text':'password'} autoComplete="current-password" required value={password} onChange={e=>setPassword(e.target.value)}/><button className="password-visibility" type="button" aria-label={showPassword?'Hide password':'Show password'} aria-pressed={showPassword} aria-controls="login-password" onClick={()=>setShowPassword(value=>!value)}>{showPassword?<EyeOff size={17}/>:<Eye size={17}/>}</button></div></label>{mfaRequired&&(useRecovery?<label>One-time recovery code<input autoComplete="one-time-code" required value={recoveryCode} onChange={e=>setRecoveryCode(e.target.value.toUpperCase().replace(/[^A-F0-9]/g,'').slice(0,32))} placeholder="ABCD-EF12-3456-7890-ABCD-EF12-3456-7890"/></label>:<label>Authenticator code<input inputMode="numeric" pattern="[0-9]{6}" maxLength="6" required value={mfaCode} onChange={e=>setMfaCode(e.target.value.replace(/[^0-9]/g,''))} placeholder="000000"/></label>)}{mfaRequired&&<button className="secondary-btn" type="button" onClick={()=>setUseRecovery(value=>!value)}>{useRecovery?'Use authenticator code':'Use a recovery code'}</button>}{error&&<div className="alert">{error}</div>}<button className="primary-btn full" disabled={busy}>{busy?'Signing in...':'Sign in securely'}</button></form></div></div>
}
function AccountLinkForm({token,kind,request,logoSrc}){
 const [password,setPassword]=useState(''),[confirm,setConfirm]=useState(''),[showPassword,setShowPassword]=useState(false),[showConfirm,setShowConfirm]=useState(false),[error,setError]=useState(''),[message,setMessage]=useState(''),[busy,setBusy]=useState(false);
 const strong=password.length>=12&&/[A-Z]/.test(password)&&/[a-z]/.test(password)&&/\d/.test(password)&&/[^A-Za-z0-9]/.test(password);
 async function submit(event){
  event.preventDefault();setError('');setMessage('');
  if(!strong){setError('Use at least 12 characters with uppercase, lowercase, a number, and a special character.');return;}
  if(password!==confirm){setError('The passwords do not match.');return;}
  setBusy(true);
  try{
   const result=await request(kind==='activation'?'/auth/activation/confirm':'/auth/password-reset/confirm',{method:'POST',body:JSON.stringify({token,newPassword:password})});
   window.history.replaceState({},'',window.location.pathname);
   setMessage(result.message||'Your password has been saved. Sign in to continue.');
   setPassword('');setConfirm('');
  }catch(requestError){setError(requestError.message);}finally{setBusy(false);}
 }
 return <div className="login-page"><div className="login-art"><img className="login-logo-image" src={logoSrc} alt="Nest Ziwa Schools crest"/><div className="login-brand">NEST ZIWA <span>SCHOOLS</span></div><h1>{kind==='activation'?'Activate your':'Reset your'}<br/><em>account.</em></h1><p>Choose a strong password to secure your account.</p></div><div className="login-panel"><form className="login-form" onSubmit={submit}><div className="eyebrow">{kind==='activation'?'ACCOUNT ACTIVATION':'PASSWORD RESET'}</div><h2>{kind==='activation'?'Set your password':'Choose a new password'}</h2><label>New password<div className="password-input-wrap"><input id="account-link-password" type={showPassword?'text':'password'} autoComplete="new-password" minLength="12" required value={password} onChange={event=>setPassword(event.target.value)}/><button className="password-visibility" type="button" aria-label={showPassword?'Hide new password':'Show new password'} onClick={()=>setShowPassword(value=>!value)}>{showPassword?<EyeOff size={17}/>:<Eye size={17}/>}</button></div></label><label>Confirm password<div className="password-input-wrap"><input id="account-link-confirm" type={showConfirm?'text':'password'} autoComplete="new-password" minLength="12" required value={confirm} onChange={event=>setConfirm(event.target.value)}/><button className="password-visibility" type="button" aria-label={showConfirm?'Hide confirm password':'Show confirm password'} onClick={()=>setShowConfirm(value=>!value)}>{showConfirm?<EyeOff size={17}/>:<Eye size={17}/>}</button></div></label><div className="password-requirements"><b>Password requirements</b><span className={password.length>=12?'met':''}>At least 12 characters</span><span className={/[A-Z]/.test(password)?'met':''}>One uppercase letter</span><span className={/[a-z]/.test(password)?'met':''}>One lowercase letter</span><span className={/\d/.test(password)?'met':''}>One number</span><span className={/[^A-Za-z0-9]/.test(password)?'met':''}>One special character</span></div>{error&&<div className="alert">{error}</div>}{message&&<div className="success-banner">{message} <a href={window.location.pathname}>Go to sign in</a></div>}<button className="primary-btn full" disabled={busy||Boolean(message)}>{busy?'Saving...':'Save password'}</button></form></div></div>;
}
function Dashboard({user,onNavigate,logoSrc}){
 const tiles=[['students','Student records','Admissions and learner profiles',Users],['fees','Fees & finance','Billing, collections and balances',Wallet],['attendance','Attendance','Daily learner attendance',ClipboardCheck],['examinations','Academic results','Assessments and performance',BookOpen],['hr','Staff & HR','Staff records and operations',BriefcaseBusiness],['inventory','Stores & inventory','Stock and procurement',Package],['transport','Transport','Buses and route records',Bus],['communications','Communication','Notices and announcements',MessageSquare],['newsletter','Newsletter Studio','Design school updates',Mail]];
 return <><div className="welcome"><div><div className="eyebrow">SCHOOL ADMINISTRATION</div><h1>Good day, {user.name.split(' ')[0]}.</h1><p>Welcome to the Nest Ziwa Schools management workspace.</p></div><div className="welcome-seal"><img src="/nest-ziwa-crest.png" alt="Nest Ziwa Schools crest"/></div></div><div className="stat-grid"><div className="stat-card"><span>School sections</span><b>02</b><small>Primary & Secondary</small></div><div className="stat-card"><span>Platform status</span><b className="status-ok">Ready</b><small>Development environment</small></div><div className="stat-card"><span>Your access</span><b className="stat-role">{ROLE_LABEL[user.role]||user.role}</b><small>Role-based workspace</small></div></div><div className="section-title"><div><h2>School modules</h2><p>Choose a module to manage its records.</p></div></div><div className="module-grid">{tiles.map(([key,title,desc,Icon])=><button className="module-card" key={key} onClick={()=>onNavigate(key)}><div className="module-icon"><Icon size={21}/></div><b>{title}</b><span>{desc}</span><div className="module-arrow">Open module →</div></button>)}</div><div className="dashboard-note"><ShieldCheck size={18}/><span>Protect pupil information. Use only authorized accounts and never share login credentials.</span></div></>
}
export default App;

function ChangePassword({user,onComplete}){
 const [current,setCurrent]=useState(''),[next,setNext]=useState(''),[confirm,setConfirm]=useState('');
 const [showCurrent,setShowCurrent]=useState(false),[showNext,setShowNext]=useState(false),[showConfirm,setShowConfirm]=useState(false);
 const [error,setError]=useState(''),[busy,setBusy]=useState(false);
 const requirements={length:next.length>=12,upper:/[A-Z]/.test(next),lower:/[a-z]/.test(next),number:/\d/.test(next),special:/[^A-Za-z0-9]/.test(next)};
 const strong=Object.values(requirements).every(Boolean);
 async function submit(event){event.preventDefault();setError('');if(next!==confirm){setError('The new passwords do not match.');return;}if(!strong){setError('Your new password does not meet all password requirements.');return;}setBusy(true);try{await onComplete(current,next);}catch(e){setError(e.message);}finally{setBusy(false);}}
 return <div className="login-page"><div className="login-art"><div className="login-brand">NEST ZIWA <span>SCHOOLS</span></div><h1>Secure your<br/><em>account.</em></h1><p>This account must have its temporary password changed before protected modules can be opened.</p></div><div className="login-panel"><form className="login-form" onSubmit={submit}><div className="eyebrow">FIRST SIGN IN</div><h2>Change temporary password</h2><p>{user.email}</p>
 <label>Temporary password<div className="password-input-wrap"><input id="temp-password" required type={showCurrent?'text':'password'} autoComplete="current-password" value={current} onChange={event=>setCurrent(event.target.value)} /><button className="password-visibility" type="button" aria-label={showCurrent?'Hide temporary password':'Show temporary password'} aria-pressed={showCurrent} onClick={()=>setShowCurrent(value=>!value)}>{showCurrent?<EyeOff size={17}/>:<Eye size={17}/>}</button></div></label>
 <label>New password<div className="password-input-wrap"><input id="new-password" required minLength="12" type={showNext?'text':'password'} autoComplete="new-password" value={next} onChange={event=>setNext(event.target.value)} /><button className="password-visibility" type="button" aria-label={showNext?'Hide new password':'Show new password'} aria-pressed={showNext} onClick={()=>setShowNext(value=>!value)}>{showNext?<EyeOff size={17}/>:<Eye size={17}/>}</button></div></label>
 <label>Confirm new password<div className="password-input-wrap"><input id="confirm-password" required minLength="12" type={showConfirm?'text':'password'} autoComplete="new-password" value={confirm} onChange={event=>setConfirm(event.target.value)} /><button className="password-visibility" type="button" aria-label={showConfirm?'Hide confirm new password':'Show confirm new password'} aria-pressed={showConfirm} onClick={()=>setShowConfirm(value=>!value)}>{showConfirm?<EyeOff size={17}/>:<Eye size={17}/>}</button></div></label>
 <div className="password-requirements"><b>Password requirements</b>{[['length','At least 12 characters'],['upper','One uppercase letter'],['lower','One lowercase letter'],['number','One number'],['special','One special character']].map(([key,label])=><span className={requirements[key]?'met':''} key={key}>{requirements[key]?'✓':'○'} {label}</span>)}</div>
 {error&&<div className="alert">{error}</div>}<button className="primary-btn full" disabled={busy||!strong}>{busy?'Updating...':'Update password'}</button></form></div></div>;
}

function StudentDashboard({request,user,token,logoSrc}){
 const [record,setRecord]=useState(null),[error,setError]=useState(''),[loading,setLoading]=useState(true);
 useEffect(()=>{request('/records/students').then(data=>setRecord(data.records?.[0]||null)).catch(e=>setError(e.message)).finally(()=>setLoading(false));},[user.id]);
 return <div className="student-dashboard">{loading?<div className="empty">Loading your school record...</div>:error?<div className="alert">{error}</div>:record?<StudentProfilePanel record={record} request={request} token={token} user={user} logoSrc={logoSrc} fullPage/>:<div className="empty">Your student record is not available.</div>}</div>;
}

 function StudentProfilePanel({record,request,token,user,onClose,onEdit,onReportCard,onIdCard,onOpenFinance,onOpenSibling,logoSrc,fullPage=false}){
 const data=record.data||{};
 const admission=String(data['Admission number']||'').trim().toUpperCase();
  const [results,setResults]=useState([]),[hub,setHub]=useState(null),[loading,setLoading]=useState(true),[photo,setPhoto]=useState(''),[selectedTerm,setSelectedTerm]=useState('ALL TERMS'),[activeProfileTab,setActiveProfileTab]=useState('Overview');
 const [photoBusy,setPhotoBusy]=useState(false),[accountEmail,setAccountEmail]=useState(''),[accountMessage,setAccountMessage]=useState(''),[accountError,setAccountError]=useState(''),[linkBusy,setLinkBusy]=useState(false);
 useEffect(()=>{
  let photoUrl='';let cancelled=false;
   request(`/student-hub/${record.id}`).then(result=>{if(!cancelled){setHub(result.hub);setResults(result.hub?.results||[]);}}).catch(()=>{}).finally(()=>{if(!cancelled)setLoading(false);});
   fetch(`${API}/student-hub/${record.id}/photo`,{headers:{Authorization:`Bearer ${token}`}}).then(response=>response.ok?response.blob():null).then(blob=>{if(blob&&!cancelled){photoUrl=URL.createObjectURL(blob);setPhoto(photoUrl);}}).catch(()=>{});
  return ()=>{cancelled=true;if(photoUrl)URL.revokeObjectURL(photoUrl);};
 },[record.id,token]);
 const terms=[...new Set(results.map(item=>item.data?.Term).filter(Boolean))];
 const visibleResults=selectedTerm==='ALL TERMS'?results:results.filter(item=>item.data?.Term===selectedTerm);
 const chartValues=visibleResults.filter(item=>item.data?.Score!==undefined&&item.data?.Score!==''&&Number.isFinite(Number(item.data.Score))).map(item=>({record:item,score:Number(item.data?.Score)||0,max:Number(item.data?.['Maximum score'])||100}));
 const chartWidth=Math.max(560,chartValues.length*82),chartHeight=250,plotHeight=160;
 const chart=chartValues.length?`<svg viewBox="0 0 ${chartWidth} ${chartHeight}" role="img" aria-label="Student results chart"><line x1="40" y1="190" x2="${chartWidth-20}" y2="190" stroke="#b8b0c2"/>${chartValues.map((entry,index)=>{const percent=Math.max(0,Math.min(100,entry.score/entry.max*100));const height=percent/100*plotHeight;const x=55+index*82;const subject=String(entry.record.data?.Subject||entry.record.data?.Assessment||'Result').slice(0,12);return `<rect x="${x}" y="${190-height}" width="42" height="${height}" rx="5" fill="#3567b8"/><text x="${x+21}" y="${184-height}" text-anchor="middle" font-size="11" fill="#251b31">${Math.round(percent)}%</text><text x="${x+21}" y="210" text-anchor="middle" font-size="10" fill="#62586e">${escapeHtml(subject)}</text>`;}).join('')}</svg>`:'';
 const rankData=(()=>{
  const current=visibleResults[0];if(!current||user.role==='STUDENT'||current.data?.Score===undefined)return null;
  const group=results.filter(item=>item.data?.Assessment===current.data?.Assessment&&item.data?.Class===current.data?.Class&&item.data?.Term===current.data?.Term&&item.data?.Score!==undefined&&Number.isFinite(Number(item.data.Score)));
  const totals=new Map();
  for(const item of group){const number=String(item.data?.['Student admission number']||'').toUpperCase();const score=Number(item.data?.Score)||0;const max=Number(item.data?.['Maximum score'])||100;const currentTotal=totals.get(number)||{score:0,max:0};currentTotal.score+=score;currentTotal.max+=max;totals.set(number,currentTotal);}
  const method=current.data?.['Rank by']||'PERCENTAGE';
  const sorted=[...totals.entries()].sort((a,b)=>method==='RAW SCORE'?b[1].score-a[1].score:(b[1].score/b[1].max)-(a[1].score/a[1].max));
  const rank=sorted.findIndex(([number])=>number===admission);
  return rank>=0?{rank:rank+1,total:sorted.length,method}:null;
 })();
 function reportHtml(){
  const rows=visibleResults.map(item=>`<tr><td>${escapeHtml(item.data?.Term||'')}</td><td>${escapeHtml(item.data?.Assessment||'')}</td><td>${escapeHtml(item.data?.Subject||'')}</td><td>${escapeHtml(item.data?.Score??'')}</td><td>${escapeHtml(item.data?.['Maximum score']??'')}</td><td>${escapeHtml(item.data?.['Achievement level']||item.data?.Grade||'')}</td><td>${escapeHtml(item.data?.['Competency evidence']||'')}</td></tr>`).join('');
  return `<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(data['Full name']||record.title)} - Results</title><style>body{font-family:Arial,sans-serif;color:#211b2c;margin:36px}h1{color:#163b91}table{width:100%;border-collapse:collapse}td,th{padding:9px;border:1px solid #ddd;text-align:left}svg{width:100%;max-height:330px}.school{color:#62586e}</style></head><body><h1>Nest Ziwa Schools</h1><p class="school">STUDENT RESULTS REPORT</p><h2>${escapeHtml(data['Full name']||record.title)}</h2><p>Admission number: ${escapeHtml(admission)} | Class: ${escapeHtml(data.Class||'')} | Section: ${escapeHtml(data.Section||'')}</p>${chart||'<p>No numeric marks to chart. CBC achievement levels and evidence appear in the results table.</p>'}<table><thead><tr><th>Term</th><th>Assessment</th><th>Subject</th><th>Score</th><th>Maximum</th><th>CBC achievement / grade</th><th>Evidence</th></tr></thead><tbody>${rows}</tbody></table></body></html>`;
 }
 function downloadResults(){const url=URL.createObjectURL(new Blob([reportHtml()],{type:'text/html'}));const link=document.createElement('a');link.href=url;link.download=`${(data['Full name']||'Student').replace(/\s+/g,'-')}-Results.html`;link.click();URL.revokeObjectURL(url);}
 function printResults(){const win=window.open('','_blank','width=900,height=900');if(!win)return;win.document.write(reportHtml());win.document.close();win.focus();setTimeout(()=>win.print(),250);}
  function printFinancialStatement(){if(!hub)return;const win=window.open('','_blank','width=900,height=900');if(!win)return;const allocations=hub.allocationBalances||{};const tuitionBalance=Number(allocations.TUITION?.balance??Math.max(0,Number(hub.balance||0)-Number(hub.transportBalance||0)));const otherFeesBalance=Number(allocations.OTHER_FEES?.balance||0);const items=(hub.itemBalances||[]).flatMap(row=>row.units.map(unit=>`<tr><td>${escapeHtml(row.item.replaceAll('_',' '))}</td><td>${escapeHtml(unit.unit)}</td><td>${Number(unit.pledged).toFixed(3)}</td><td>${Number(unit.received).toFixed(3)}</td><td>${Number(unit.balance).toFixed(3)}</td></tr>`)).join('');const rides=(hub.transportAssignments||[]).map(row=>`<tr><td>${escapeHtml(row.vehicle?.name||row.vehicle?.registrationNo||'')}</td><td>${escapeHtml(row.route?.name||row.vehicle?.route?.name||'')}</td><td>${Number(row.feeAmount).toFixed(2)}</td><td>${escapeHtml(row.billingCycle)}</td></tr>`).join('');const html=`<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(data['Full name']||record.title)} Financial Statement</title><style>body{font:13px Arial;color:#173847;max-width:850px;margin:28px auto}header{display:flex;align-items:center;gap:16px;border-bottom:4px solid #15803d;padding-bottom:12px}header img{width:80px;height:80px;object-fit:contain}h1,h2{color:#166534}table{width:100%;border-collapse:collapse;margin:12px 0}td,th{border:1px solid #d7e8dc;padding:7px;text-align:left}th{background:#f0fdf4}.summary{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}.summary div{border:1px solid #d7e8dc;padding:12px}</style></head><body><header><img src="${escapeHtml(logoSrc)}"><div><h1>NEST ZIWA SCHOOLS</h1><p>STUDENT ACCOUNT STATEMENT</p></div></header><h2>${escapeHtml(data['Full name']||record.title)}</h2><p>${escapeHtml(admission)} · ${escapeHtml(data.Class||'')}</p><div class="summary"><div>Tuition balance<br><b>KES ${tuitionBalance.toFixed(2)}</b></div><div>Other fees balance<br><b>KES ${otherFeesBalance.toFixed(2)}</b></div><div>Transport balance<br><b>KES ${Number(hub.transportBalance||0).toFixed(2)}</b></div><div>Total fee balance<br><b>KES ${Number(hub.balance||0).toFixed(2)}</b></div></div><h2>Assigned transport</h2><table><thead><tr><th>Vehicle</th><th>Route</th><th>Fare</th><th>Cycle</th></tr></thead><tbody>${rides||'<tr><td colspan="4">No vehicle assignment.</td></tr>'}</tbody></table><h2>Foodstuffs and school items</h2><table><thead><tr><th>Item</th><th>Unit</th><th>Pledged</th><th>Received</th><th>Balance</th></tr></thead><tbody>${items||'<tr><td colspan="5">No item pledges recorded.</td></tr>'}</tbody></table><script>window.onload=()=>setTimeout(()=>window.print(),200)</script></body></html>`;win.document.write(html);win.document.close();win.focus();}
 async function uploadPhoto(event){const file=event.target.files?.[0];if(!file)return;if(file.size>3*1024*1024){setAccountError('Choose a photo smaller than 3 MB.');return;}setPhotoBusy(true);setAccountError('');try{const dataUrl=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result));reader.onerror=()=>reject(new Error('Could not read that photo.'));reader.readAsDataURL(file);});await request(`/records/students/${record.id}/photo`,{method:'POST',body:JSON.stringify({fileName:file.name,mimeType:file.type,dataBase64:dataUrl.split(',')[1]})});const response=await fetch(`${API}/records/students/${record.id}/photo`,{headers:{Authorization:`Bearer ${token}`}});if(response.ok){const nextUrl=URL.createObjectURL(await response.blob());setPhoto(current=>{if(current.startsWith('blob:'))URL.revokeObjectURL(current);return nextUrl;});}}catch(e){setAccountError(e.message);}finally{setPhotoBusy(false);event.target.value='';}}
 async function downloadStudentDocument(row){try{const blob=await request(`/documents/${row.id}/download`,{responseType:'blob'});const url=URL.createObjectURL(blob);const link=document.createElement('a');link.href=url;link.download=row.fileName;link.click();setTimeout(()=>URL.revokeObjectURL(url),30000);}catch(e){setAccountError(e.message);}}
 async function linkAccount(event){event.preventDefault();setLinkBusy(true);setAccountError('');setAccountMessage('');try{const result=await request(`/records/students/${record.id}/student-account`,{method:'POST',body:JSON.stringify({email:accountEmail})});setAccountMessage(result.activationEmail==='accepted'?`Student account created. The activation link was accepted by the email service for ${result.email}. The student must set a password before signing in.`:`This student account is linked to ${result.email}.`);}catch(e){setAccountError(e.message);}finally{setLinkBusy(false);}}
 const canLink=['SYSTEM_ADMIN','HEADTEACHER'].includes(user.role);
 const profileTabs=user.role==='TEACHER'?['Overview','Personal','Academics','Attendance','History']:user.role==='TRANSPORT_MANAGER'?['Overview','Personal','Transport','History']:['Overview','Personal','Parents','Academics','Attendance','Fees','Transport','Contributions','Documents','Discipline & welfare','History'];
 const content=<div className="student-profile-content"><div className="student-profile-heading"><div className="student-photo-frame">{photo?<img src={photo} alt={`${data['Full name']||'Student'} identity`}/>:<Users size={34}/>}</div><div><div className="eyebrow">STUDENT PROFILE</div><h2>{data['Full name']||record.title}</h2><p>{admission} · {data.Class||''} · {data.Section||''}</p><span className="status-pill">{data.Status||'ACTIVE'}</span></div><div className="student-profile-actions">{onReportCard&&<button className="secondary-btn" onClick={onReportCard}><FileText size={15}/> Design report card</button>}{onIdCard&&<button className="secondary-btn" onClick={onIdCard}><FileText size={15}/> Print ID card</button>}{!['BURSAR','TEACHER'].includes(user.role)&&<label className="secondary-btn"><Upload size={15}/>{photoBusy?'Uploading...':'Add photo'}<input className="visually-hidden" type="file" accept="image/png,image/jpeg,image/webp" onChange={uploadPhoto}/></label>}{onEdit&&<button className="secondary-btn" onClick={onEdit}><Pencil size={15}/> Edit student</button>}</div></div>
   {accountError&&<div className="alert">{accountError}</div>}{accountMessage&&<div className="success-banner">{accountMessage}</div>}
   <div className="student-profile-tabs" role="tablist" aria-label="Student profile sections">{profileTabs.map(tab=><button key={tab} type="button" role="tab" aria-selected={activeProfileTab===tab} className={activeProfileTab===tab?'selected':''} onClick={()=>setActiveProfileTab(tab)}>{tab}</button>)}</div>
   {hub?.financialAccess&&activeProfileTab==='Overview'&&<section className="hub-finance-summary"><div className="hub-balance-grid"><article><small>School fees balance</small><b>KES {Math.max(0,Number(hub.balance||0)-Number(hub.transportBalance||0)).toFixed(2)}</b><span>Paid KES {Math.max(0,Number(hub.paid||0)-Number(hub.transportPaid||0)).toFixed(2)}</span></article><article><small>Transport balance</small><b>KES {Number(hub.transportBalance||0).toFixed(2)}</b><span>{hub.transportAssignments?.map(row=>row.vehicle?.name||row.vehicle?.registrationNo).join(', ')||'No vehicle assigned'}</span></article><article><small>Total balance</small><b>KES {Number(hub.balance||0).toFixed(2)}</b><span>Current recorded fees</span></article></div><div className="hub-item-balance-row">{(hub.itemBalances||[]).map(item=><article key={item.item}><b>{item.item.replaceAll('_',' ')}</b>{item.units.map(unit=><small key={unit.unit}>{Number(unit.balance).toFixed(3)} {unit.unit} balance</small>)}{!item.units.length&&<small>No quantity recorded</small>}</article>)}</div><div className="hub-siblings"><b>Siblings linked by shared guardian contact</b>{hub.siblings?.length?hub.siblings.map(sibling=><button key={sibling.id} className="secondary-btn" onClick={()=>onOpenSibling?.(sibling)}>{sibling.data?.['Full name']||sibling.title} · {sibling.data?.['Admission number']}</button>):<small>No linked siblings found.</small>}</div><div className="hub-quick-actions"><button className="secondary-btn" onClick={printFinancialStatement}><Printer size={15}/> Print account statement</button>{onOpenFinance&&<button className="primary-btn" onClick={onOpenFinance}><Wallet size={15}/> Open payment records</button>}</div></section>}
  {canLink&&<form className="link-student-login" onSubmit={linkAccount}><label>Student portal email<input type="email" required value={accountEmail} onChange={event=>setAccountEmail(event.target.value)} placeholder="student@example.com"/></label><button className="secondary-btn" disabled={linkBusy}>{linkBusy?'Linking...':'Create private student login'}</button></form>}
   {activeProfileTab==='Academics'&&<><div className="student-results-heading"><div><h3>Results and progress</h3><p>Only results linked to this admission number are shown.</p></div><div className="student-results-actions"><select aria-label="Filter results by term" value={selectedTerm} onChange={event=>setSelectedTerm(event.target.value)}><option>ALL TERMS</option>{terms.map(term=><option key={term}>{term}</option>)}</select><button className="secondary-btn" onClick={downloadResults}><Download size={15}/> Download results</button><button className="secondary-btn" onClick={printResults}><Printer size={15}/> Print / Save PDF</button></div></div>
  {loading?<div className="empty">Loading results...</div>:chartValues.length?<div className="student-chart" dangerouslySetInnerHTML={{__html:chart}}/>:<div className="empty compact-empty">No results have been recorded for this student yet.</div>}
  {rankData&&<div className="rank-summary">Class position: <b>{rankData.rank} of {rankData.total}</b> <span>(ranked by {rankData.method.toLowerCase()})</span></div>}
   {visibleResults.length>0&&<div className="student-results-table"><div className="student-result-row header"><span>Term</span><span>Assessment</span><span>Subject</span><span>Score / achievement</span><span>Grade</span></div>{visibleResults.map(result=><div className="student-result-row" key={result.id}><span>{result.data?.Term||'—'}</span><span>{result.data?.Assessment||result.title}</span><span>{result.data?.Subject||'—'}</span><span>{result.data?.Score??'—'} / {result.data?.['Maximum score']??'—'}</span><span>{result.data?.['Achievement level']?`${result.data['Achievement level']} - ${({EE:'Exceeding Expectations',ME:'Meeting Expectations',AE:'Approaching Expectations',BE:'Below Expectations'})[result.data['Achievement level']]||''}`:result.data?.Grade||''}</span></div>)}</div>}</>}
   {activeProfileTab==='Attendance'&&<section className="student-related-panel"><h3>Attendance history</h3>{hub?.attendance?.length?<div className="student-related-list">{hub.attendance.map(row=><article key={row.id}><b>{row.status}</b><span>{new Date(row.date).toLocaleDateString()} · {row.className}{row.section?` · ${row.section}`:''}</span><small>{row.remarks||'No remarks'} · Recorded by {row.recordedBy?.name||'school staff'}</small></article>)}</div>:<div className="empty">No attendance entries are linked to this student yet.</div>}</section>}
   {activeProfileTab==='Personal'&&<section className="student-related-panel"><h3>Personal information</h3><dl className="student-personal-fields">{Object.entries(data).filter(([key])=>!['Full name','Admission number'].includes(key)).map(([key,value])=><div key={key}><dt>{key}</dt><dd>{String(value??'')||'—'}</dd></div>)}</dl></section>}
   {activeProfileTab==='Parents'&&<section className="student-related-panel"><h3>Parents and guardians</h3>{hub?.guardians?.length?<div className="student-related-list">{hub.guardians.map((guardian,index)=><article key={`${guardian.name}-${index}`}><b>{guardian.name}</b><span>{guardian.phone||'No phone recorded'}</span><small>{guardian.email||'No email recorded'}</small></article>)}</div>:<div className="empty">No guardian records are linked.</div>}</section>}
   {activeProfileTab==='Fees'&&hub?.financialAccess&&<section className="student-related-panel"><h3>Fees and payments</h3><div className="student-related-summary"><article><small>Fees charged</small><b>KES {Number(hub.fees||0).toFixed(2)}</b></article><article><small>Paid</small><b>KES {Number(hub.paid||0).toFixed(2)}</b></article><article><small>Outstanding</small><b>KES {Number(hub.balance||0).toFixed(2)}</b></article></div><button className="secondary-btn" onClick={printFinancialStatement}><Printer size={15}/> Print statement</button></section>}
   {activeProfileTab==='Transport'&&<section className="student-related-panel"><h3>Transport</h3>{hub?.transportAssignments?.length?<div className="student-related-list">{hub.transportAssignments.map(row=><article key={row.id}><b>{row.vehicle?.name||row.vehicle?.registrationNo||'Assigned vehicle'}</b><span>{row.route?.name||row.vehicle?.route?.name||'No route recorded'}</span><small>{hub?.financialAccess && <>KES {Number(row.feeAmount).toFixed(2)} per {row.billingCycle?.toLowerCase()} � </>}{row.status}</small></article>)}</div>:<div className="empty">No school transport is assigned.</div>}</section>}
   {activeProfileTab==='Contributions'&&<section className="student-related-panel"><h3>Stores and contributions</h3>{hub?.itemBalances?.some(item=>item.units.length)?<div className="student-related-list">{hub.itemBalances.flatMap(item=>item.units.map(unit=><article key={`${item.item}-${unit.unit}`}><b>{item.item.replaceAll('_',' ')}</b><span>Expected {Number(unit.pledged).toFixed(3)} {unit.unit} · Received {Number(unit.received).toFixed(3)} {unit.unit}</span><small>{Number(unit.balance)>0?`${Number(unit.balance).toFixed(3)} ${unit.unit} outstanding`:Number(unit.balance)<0?`${Math.abs(Number(unit.balance)).toFixed(3)} ${unit.unit} surplus`:'Settled'}{unit.expectedValue==null?' · value not configured':` · expected KES ${Number(unit.expectedValue).toFixed(2)}`}{unit.receivedValue==null?'':` · received KES ${Number(unit.receivedValue).toFixed(2)}`}</small></article>))}</div>:<div className="empty">No contribution expectations or receipts are linked.</div>}</section>}
   {activeProfileTab==='Documents'&&<section className="student-related-panel"><h3>Student documents</h3>{hub?.documents?.length?<div className="student-related-list">{hub.documents.map(row=><article key={row.id}><b>{row.data?.['Document type']||row.title}</b><span>{row.data?.['Issue date']||'Date not recorded'}</span><small>{row.data?.Notes||'Document record'}</small></article>)}</div>:<div className="empty">No document records are linked to this student.</div>}</section>}
   {activeProfileTab==='Documents'&&hub?.documentFiles?.length>0&&<section className="student-related-panel"><h3>Uploaded documents</h3><div className="student-related-list">{hub.documentFiles.map(row=><article key={row.id}><b>{row.fileName} - version {row.version}</b><span>{row.category} - {new Date(row.createdAt).toLocaleDateString()} - {row.status.replaceAll('_',' ')}</span>{row.reviewNote&&<small>Review: {row.reviewNote}</small>}{row.status==='APPROVED'&&<button type="button" className="secondary-btn" onClick={()=>downloadStudentDocument(row)}><Download size={14}/> Download document</button>}</article>)}</div></section>}
   {activeProfileTab==='Discipline & welfare'&&<section className="student-related-panel"><h3>Discipline and welfare</h3>{hub?.discipline?.length?<div className="student-related-list">{hub.discipline.map(row=><article key={row.id}><b>{row.data?.Incident||row.title}</b><span>{row.data?.Date||'Date not recorded'} · {row.data?.['Action taken']||'No action recorded'}</span><small>{row.data?.Remarks||''}</small></article>)}</div>:<div className="empty">No discipline or welfare records are linked.</div>}</section>}
   {activeProfileTab==='History'&&<section className="student-related-panel"><h3>Class and record history</h3>{hub?.classHistory?.length?<div className="student-related-list">{hub.classHistory.map(row=><article key={row.id}><b>{row.from||'New enrolment'} → {row.to||'Class removed'}</b><span>{new Date(row.date).toLocaleString()} · {row.changedBy}</span><small>{row.reason||'No change reason recorded'}</small></article>)}</div>:<div className="empty">No class changes are recorded.</div>}{hub?.history?.length>0&&<details><summary>Record change history ({hub.history.length})</summary><div className="student-related-list">{hub.history.map(row=><article key={row.id}><b>{row.action}</b><span>{new Date(row.createdAt).toLocaleString()} · {row.user?.name||'School staff'}</span><small>{row.reason||'No reason recorded'}</small></article>)}</div></details>}</section>}
 </div>;
 return fullPage?<section className="student-profile-page">{content}</section>:<div className="student-profile-overlay"><div className="student-profile-modal"><button className="icon-btn modal-close" onClick={onClose} aria-label="Close student profile"><X/></button>{content}</div></div>;
}
