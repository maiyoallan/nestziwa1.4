import { Router } from 'express';
import { createHash } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../db.js';
import { ensureSchoolAndChart, postBalancedEntry } from './accounting.js';
import { createStagedPayment, IN_KIND_ITEMS, ITEM_UNITS, notifyPaymentConcern, PAYMENT_CHANNELS } from '../services/paymentService.js';
import { schoolAssetKey } from '../services/schoolAssets.js';
import { isCurrentAcademicRecord } from '../utils/historicalRecords.js';
import { addFeeLedgerRow, emptyFeeBuckets } from '../utils/feeAllocation.js';
import { canAccessPaymentRoute } from '../utils/contributionAccess.js';
import { roleCan } from '../config/permissions.js';
import { contributionRequirementsOverlap, hasManualContributionExpectation, studentMatchesContributionRequirement } from '../utils/contributionRequirements.js';
import { inKindStockItemCode, isValidStockQuantity, nextStockBalance } from '../utils/inventoryLedger.js';
import { applyPaymentToCharges } from '../utils/paymentApplications.js';
import { normalizeSharedPaymentSplits, sharedPaymentFingerprint } from '../utils/sharedPayments.js';

const router=Router();
const financeRoles=['SYSTEM_ADMIN','HEADTEACHER','BURSAR','DIRECTOR'];
const SHARED_PAYMENT_CHANNELS=['MPESA_PAYBILL','AIRTEL_MONEY','CHEQUE','BANK_TRANSFER','CASH','OTHER'];
const contributionRequirementSchema=z.object({className:z.string().trim().max(80).optional(),item:z.enum(IN_KIND_ITEMS),quantity:z.number().positive(),unit:z.string().trim().min(1).max(20),period:z.string().trim().min(2).max(40),unitValue:z.number().nonnegative().optional().nullable(),dueAt:z.string().datetime().optional().nullable()});
function authorize(req,res,next){if(!financeRoles.includes(req.user.role)&&!canAccessPaymentRoute({role:req.user.role,method:req.method,path:req.path,channel:req.body?.channel}))return res.status(403).json({message:'Finance access denied.'});next();}
router.use(authorize);

async function paymentSchool(req,requested=''){
  if(req.user.role!=='DIRECTOR'){
    if(!req.user.schoolId)throw Object.assign(new Error('Your account is not assigned to a school. Contact the system administrator.'),{status:403});
    const school=await prisma.school.findFirst({where:{id:req.user.schoolId,isActive:true}});
    if(!school)throw Object.assign(new Error('Your assigned school is unavailable or inactive.'),{status:403});
    return school;
  }
  const schoolId=String(requested||req.query.schoolId||req.body.schoolId||'');
  const links=await prisma.schoolLink.findMany({where:{directorId:req.user.id},include:{school:true}});
  if(schoolId){const link=links.find(item=>item.schoolId===schoolId);if(!link)throw Object.assign(new Error('You can only access schools linked to your director account.'),{status:403});return link.school;}
  if(links.length===1)return links[0].school;
  throw Object.assign(new Error('Choose a linked school first.'),{status:400});
}
function handleError(res,error){res.status(error.status||500).json({message:error.message||'The payment request could not be completed.'});}
function itemUnitValid(item,unit){return !item||!unit||ITEM_UNITS[item]?.includes(unit);}

router.get('/class-parent-contacts',async(req,res)=>{
  const className=String(req.query.className||'').trim().toUpperCase();if(!className)return res.status(400).json({message:'Choose a class first.'});
  try{const school=await paymentSchool(req);const students=await prisma.moduleRecord.findMany({where:{module:'students',schoolId:school.id,deletedAt:null},select:{data:true}});const roster=students.filter(row=>String(row.data?.Class||'').trim().toUpperCase()===className).map(row=>({admissionNumber:String(row.data?.['Admission number']||'').trim().toUpperCase(),studentName:row.data?.['Full name']||row.title,className})).filter(row=>row.admissionNumber);const admissions=new Set(roster.map(row=>row.admissionNumber));const guardians=await prisma.moduleRecord.findMany({where:{module:'guardians',schoolId:school.id,deletedAt:null},select:{title:true,data:true}});const contacts=guardians.flatMap(row=>{const data=row.data||{},admission=String(data['Student admission number']||data['Admission number']||'').trim().toUpperCase();if(!admissions.has(admission))return[];let phone=String(data['WhatsApp number']||data.Phone||data['Phone number']||'').replace(/[^0-9]/g,'');if(phone.startsWith('0'))phone=`254${phone.slice(1)}`;else if(phone.length===9&&phone.startsWith('7'))phone=`254${phone}`;return[{studentName:roster.find(student=>student.admissionNumber===admission)?.studentName||'',admissionNumber:admission,className,guardianName:data['Full name']||row.title,phone,email:data.Email||'',whatsappUrl:phone?`https://wa.me/${phone}`:''}];});const settings=await prisma.schoolAsset.findUnique({where:{key:schoolAssetKey(school.id,'whatsapp-settings')}});const whatsApp=settings?JSON.parse(Buffer.from(settings.data).toString('utf8')):{schoolNumber:'',classInviteLinks:{}};res.json({className,contacts,groupInviteLink:whatsApp.classInviteLinks?.[className]||'',schoolNumber:whatsApp.schoolNumber||''});}catch(error){handleError(res,error);}
});

router.get('/',async(req,res)=>{
  try{const school=await paymentSchool(req);const where={schoolId:school.id};if(req.query.status)where.status=String(req.query.status);if(req.query.className)where.className=String(req.query.className).toUpperCase();if(req.query.item)where.item=String(req.query.item).toUpperCase();
    const [payments,concerns]=await Promise.all([prisma.paymentTransaction.findMany({where,include:{studentRecord:{select:{title:true,data:true}},paymentRecord:{select:{id:true,title:true}},sharedSplit:{include:{sharedPayment:{select:{id:true,transactionCode:true,amount:true,status:true}}}},applications:{include:{feeRecord:{select:{id:true,title:true}}},orderBy:{createdAt:'asc'}},concerns:{where:{status:'OPEN'},orderBy:{createdAt:'desc'},take:5}},orderBy:{createdAt:'desc'},take:500}),prisma.paymentConcern.count({where:{schoolId:school.id,status:'OPEN'}})]);
    res.json({school,payments,openConcerns:concerns});
  }catch(error){handleError(res,error);}
});

router.get('/shared',async(req,res)=>{
  try{const school=await paymentSchool(req);const payments=await prisma.sharedPayment.findMany({where:{schoolId:school.id},include:{createdBy:{select:{id:true,name:true}},verifiedBy:{select:{id:true,name:true}},journalEntry:{select:{id:true,entryNumber:true}},splits:{include:{studentRecord:{select:{id:true,title:true,data:true}},paymentTransaction:{include:{applications:{include:{feeRecord:{select:{id:true,title:true}}}}}}},orderBy:{createdAt:'asc'}}},orderBy:{createdAt:'desc'},take:500});res.json({payments:payments.map(row=>({...row,amount:Number(row.amount),statementAmount:row.statementAmount==null?null:Number(row.statementAmount),allocatedAmount:row.splits.reduce((sum,split)=>sum+Number(split.amount),0),unallocatedAmount:Math.max(0,Number(row.amount)-row.splits.reduce((sum,split)=>sum+Number(split.amount),0))}))});}catch(error){handleError(res,error);}
});

router.post('/shared',async(req,res)=>{
  if(req.user.role==='DIRECTOR'||!roleCan(req.user.role,'finance:edit'))return res.status(403).json({message:'Only the school finance team can record a shared receipt.'});
  const parsed=z.object({schoolId:z.string().optional(),channel:z.enum(SHARED_PAYMENT_CHANNELS),transactionCode:z.string().trim().min(2).max(120),amount:z.number().positive().max(100000000),explanation:z.string().trim().max(1000).optional(),idempotencyKey:z.string().trim().min(8).max(180),allocations:z.array(z.object({studentRecordId:z.string().trim().min(1),allocation:z.enum(['TUITION','TRANSPORT','OTHER_FEES']),amount:z.number().positive().max(100000000)})).min(1).max(30)}).safeParse(req.body);
  if(!parsed.success)return res.status(400).json({message:'Enter a receipt reference, total amount, idempotency key, and one or more student/category allocations.'});
  try{
    const school=await paymentSchool(req,parsed.data.schoolId),transactionCode=parsed.data.transactionCode.toUpperCase(),channel=parsed.data.channel;
    const normalized=normalizeSharedPaymentSplits(parsed.data.allocations,parsed.data.amount);if(normalized.error)return res.status(400).json({message:normalized.error});
    const explanation=String(parsed.data.explanation||'').trim();if(channel==='OTHER'&&!explanation)return res.status(400).json({message:'Explain the shared receipt payment method.'});
    const requestFingerprint=sharedPaymentFingerprint({channel,transactionCode,amount:normalized.totalAmount,explanation,splits:normalized.splits});
    const replay=await prisma.sharedPayment.findUnique({where:{idempotencyKey:parsed.data.idempotencyKey}});
    if(replay){if(replay.schoolId!==school.id)return res.status(409).json({message:'That idempotency key was already used. Submit a new key and check the original school entry.'});if(replay.requestFingerprint===requestFingerprint)return res.json({payment:replay,idempotent:true});return res.status(409).json({message:'This idempotency key was reused with different shared-payment details. Review the original receipt before retrying.'});}
    const [existingPayment,existingShared]=await Promise.all([prisma.paymentTransaction.findFirst({where:{schoolId:school.id,channel,transactionCode}}),prisma.sharedPayment.findFirst({where:{schoolId:school.id,channel,transactionCode}})]);
    if(existingPayment||existingShared){await prisma.$transaction(async tx=>{const concern=await notifyPaymentConcern({db:tx,schoolId:school.id,channel,transactionCode,reason:'This receipt reference is already attached to another payment. The shared receipt remains uncreated until finance reviews the existing entry.',createdById:req.user.id,title:'Shared payment reference collision'});await tx.auditLog.create({data:{schoolId:school.id,userId:req.user.id,action:'FLAG_SHARED_PAYMENT_REFERENCE_COLLISION',entity:'PaymentConcern',entityId:concern.id,details:{channel,transactionCode,existingSharedPaymentId:existingShared?.id||null}}});});return res.status(409).json({message:'That receipt reference is already in use. Review the existing payment before creating a shared allocation.'});}
    const studentIds=[...new Set(normalized.splits.map(split=>split.studentRecordId))],students=await prisma.moduleRecord.findMany({where:{id:{in:studentIds},module:'students',schoolId:school.id,deletedAt:null},select:{id:true,title:true,data:true}}),studentsById=new Map(students.map(student=>[student.id,student]));
    if(students.length!==studentIds.length)return res.status(400).json({message:'Every allocation must reference an active student in the selected school.'});
    const payment=await prisma.$transaction(async tx=>{
      const created=await tx.sharedPayment.create({data:{schoolId:school.id,createdById:req.user.id,channel,transactionCode,idempotencyKey:parsed.data.idempotencyKey,requestFingerprint,amount:new Prisma.Decimal(normalized.totalAmount),cashbook:channel==='CASH'?'MAIN':'BANK',explanation:explanation||null}});
      await tx.sharedPaymentSplit.createMany({data:normalized.splits.map(split=>{const student=studentsById.get(split.studentRecordId),data=student.data||{};return{schoolId:school.id,sharedPaymentId:created.id,studentRecordId:student.id,admissionNumber:String(data['Admission number']||'').trim().toUpperCase(),className:String(data.Class||'').trim().toUpperCase(),allocation:split.allocation,amount:new Prisma.Decimal(split.amount)};})});
      await tx.auditLog.create({data:{schoolId:school.id,userId:req.user.id,action:'RECORD_SHARED_STUDENT_PAYMENT',entity:'SharedPayment',entityId:created.id,details:{channel,transactionCode,totalAmount:normalized.totalAmount,allocatedAmount:normalized.allocatedAmount,unallocatedAmount:normalized.unallocatedAmount,splitCount:normalized.splits.length,splits:normalized.splits}}});
      return tx.sharedPayment.findFirst({where:{id:created.id,schoolId:school.id},include:{splits:{orderBy:{createdAt:'asc'}}}});
    });
    res.status(201).json({payment,allocatedAmount:normalized.allocatedAmount,unallocatedAmount:normalized.unallocatedAmount,message:`Shared receipt staged for verification. KES ${normalized.allocatedAmount.toFixed(2)} is allocated and KES ${normalized.unallocatedAmount.toFixed(2)} remains unallocated.`});
  }catch(error){if(error.code==='P2002')return res.status(409).json({message:'That idempotency key or receipt reference has already been recorded.'});handleError(res,error);}
});

router.post('/',async(req,res)=>{
  const parsed=z.object({
    schoolId:z.string().optional(),studentRecordId:z.string().optional(),admissionNumber:z.string().trim().max(80).optional(),
    channel:z.enum(PAYMENT_CHANNELS),allocation:z.enum(['TUITION','TRANSPORT','OTHER_FEES']).default('TUITION'),transactionCode:z.string().trim().max(120).optional(),idempotencyKey:z.string().trim().min(8).max(160),
    amount:z.number().nonnegative().optional(),cashAmount:z.number().nonnegative().optional(),cashbook:z.enum(['MAIN','PETTY','BANK']).optional(),
    item:z.enum(IN_KIND_ITEMS).optional(),quantity:z.number().positive().optional(),unit:z.string().trim().max(20).optional(),
    unitValue:z.number().nonnegative().optional(),deliveryReference:z.string().trim().max(140).optional(),explanation:z.string().trim().max(1000).optional()
  }).superRefine((value,ctx)=>{
    if(value.channel!=='IN_KIND'&&(value.item||value.quantity!==undefined||value.unit||value.unitValue!==undefined||value.deliveryReference))ctx.addIssue({code:'custom',message:'Contribution item, quantity, value, unit, and delivery-note fields are valid only for IN_KIND receipts.'});
  }).safeParse(req.body);
  if(!parsed.success)return res.status(400).json({message:'Provide a student, payment channel, idempotency key, and valid amounts or item quantities.'});
  try{
    const school=await paymentSchool(req,parsed.data.schoolId);
    let studentRecordId=parsed.data.studentRecordId;
    if(!studentRecordId&&parsed.data.admissionNumber){const rows=await prisma.moduleRecord.findMany({where:{module:'students',schoolId:school.id,deletedAt:null},select:{id:true,data:true}});studentRecordId=rows.find(row=>String(row.data?.['Admission number']||'').trim().toUpperCase()===parsed.data.admissionNumber.toUpperCase())?.id;}
    const result=await createStagedPayment({school,userId:req.user.id,input:{...parsed.data,studentRecordId}});
    if(result.conflict)return res.status(409).json({message:'Payment collision detected. It was not posted; administration follow-up has been opened.',payment:result.payment,concern:result.concern});
    res.status(result.idempotent?200:201).json({payment:result.payment,concern:result.concern||null,idempotent:Boolean(result.idempotent)});
  }catch(error){
    if(error.code==='P2002'){
      try{const school=await paymentSchool(req,parsed.data.schoolId);const result=await createStagedPayment({school,userId:req.user.id,input:parsed.data});if(result.conflict)return res.status(409).json({message:'Payment collision detected. It was not posted; administration follow-up has been opened.',payment:result.payment,concern:result.concern});if(result.idempotent)return res.json({payment:result.payment,idempotent:true});}catch(retryError){return handleError(res,retryError);}
    }
    handleError(res,error);
  }
});

router.get('/concerns',async(req,res)=>{
  try{const school=await paymentSchool(req);const concerns=await prisma.paymentConcern.findMany({where:{schoolId:school.id,...(req.query.status?{status:String(req.query.status)}:{status:'OPEN'})},include:{payment:{select:{id:true,admissionNumber:true,className:true,channel:true,transactionCode:true,status:true,amount:true,cashAmount:true}},createdBy:{select:{name:true,role:true}},resolvedBy:{select:{name:true,role:true}}},orderBy:{createdAt:'desc'},take:500});res.json({concerns});}catch(error){handleError(res,error);}
});

router.post('/concerns/:id/resolve',async(req,res)=>{
  const parsed=z.object({action:z.enum(['RESOLVE','CANCEL_PAYMENT']).default('RESOLVE'),note:z.string().trim().min(3).max(1000),transactionCode:z.string().trim().max(120).optional()}).safeParse(req.body);
  if(!parsed.success)return res.status(400).json({message:'Add a resolution note and choose whether to resolve the concern or cancel its unverified payment.'});
  try{const school=await paymentSchool(req);const concern=await prisma.paymentConcern.findFirst({where:{id:req.params.id,schoolId:school.id},include:{payment:true}});if(!concern)return res.status(404).json({message:'Payment concern not found.'});if(concern.status==='RESOLVED')return res.status(409).json({message:'This concern has already been resolved.'});
    if(concern.payment?.status==='VERIFIED_BALANCED'&&parsed.data.action==='CANCEL_PAYMENT')return res.status(409).json({message:'A verified payment cannot be cancelled here. Post a reversal in Accounting.'});
    if(concern.payment&&parsed.data.transactionCode){const code=parsed.data.transactionCode.toUpperCase();const duplicate=await prisma.paymentTransaction.findFirst({where:{schoolId:school.id,channel:concern.payment.channel,transactionCode:code,id:{not:concern.payment.id}}});if(duplicate){await prisma.$transaction(async tx=>{const followUp=await notifyPaymentConcern({db:tx,schoolId:school.id,paymentId:duplicate.id,channel:concern.payment.channel,transactionCode:code,reason:`Resolution attempt reused transaction code ${code}, which is already attached to another payment.`,createdById:req.user.id,title:'Payment reference collision during follow-up'});await tx.auditLog.create({data:{userId:req.user.id,action:'FLAG_PAYMENT_REFERENCE_COLLISION_DURING_FOLLOWUP',entity:'PaymentConcern',entityId:followUp.id,details:{paymentId:duplicate.id,concernId:concern.id,transactionCode:code}}});});return res.status(409).json({message:'That transaction code is already in use. The payment remains unverified.'});}}
    const action=parsed.data.action;
    const updated=await prisma.$transaction(async tx=>{
      if(concern.payment){
        const paymentData={...(concern.payment.paymentRecordId?(await tx.moduleRecord.findUnique({where:{id:concern.payment.paymentRecordId}}))?.data||{}:{})};
        const cancelled=action==='CANCEL_PAYMENT';
        const nextStatus=cancelled?'CANCELLED':concern.payment.status==='CONCERN'?'PENDING_VERIFICATION':concern.payment.status;
        if(parsed.data.transactionCode)paymentData['Transaction code']=parsed.data.transactionCode.toUpperCase();
        paymentData['Verification status']=nextStatus;paymentData.Status=cancelled?'CANCELLED':'PENDING VERIFICATION';
        if(concern.payment.paymentRecordId)await tx.moduleRecord.update({where:{id:concern.payment.paymentRecordId},data:{data:paymentData}});
        await tx.paymentTransaction.update({where:{id:concern.payment.id},data:{status:nextStatus,concern:cancelled?'Payment cancelled during administration follow-up.':'Concern resolved; payment remains pending verification.',...(parsed.data.transactionCode?{transactionCode:parsed.data.transactionCode.toUpperCase()}:{}),...(cancelled?{statementReference:null,statementAmount:null,verifiedQuantity:null}:{})}});
      }
      const resolved=await tx.paymentConcern.update({where:{id:concern.id},data:{status:'RESOLVED',resolvedById:req.user.id,resolutionNote:parsed.data.note,resolvedAt:new Date()}});
      await tx.auditLog.create({data:{userId:req.user.id,action:action==='CANCEL_PAYMENT'?'CANCEL_STAGED_PAYMENT':'RESOLVE_PAYMENT_CONCERN',entity:'PaymentConcern',entityId:concern.id,details:{paymentId:concern.paymentId,note:parsed.data.note}}});
      return resolved;
    });res.json({concern:updated});
  }catch(error){handleError(res,error);}
});

router.post('/shared/:id/verify',async(req,res)=>{
  const parsed=z.object({schoolId:z.string().optional(),statementReference:z.string().trim().max(140).optional(),statementAmount:z.number().nonnegative().optional(),verificationNote:z.string().trim().max(1000).optional()}).safeParse(req.body);
  if(!parsed.success)return res.status(400).json({message:'Enter the confirmed total, statement reference, and optional verification note.'});
  try{
    const school=await paymentSchool(req,parsed.data.schoolId),shared=await prisma.sharedPayment.findFirst({where:{id:req.params.id,schoolId:school.id},include:{splits:{include:{studentRecord:{select:{id:true,title:true,data:true}}},orderBy:{createdAt:'asc'}}}});
    if(!shared)return res.status(404).json({message:'Shared payment not found.'});
    if(shared.status==='VERIFIED_BALANCED')return res.status(409).json({message:'This shared receipt is already verified and posted.'});
    if(['CANCELLED','REVERSED'].includes(shared.status))return res.status(409).json({message:'Cancelled or reversed shared receipts cannot be verified.'});
    const statementReference=String(parsed.data.statementReference||'').trim().toUpperCase()||null,amount=Number(shared.amount),issues=[];
    if(['MPESA_PAYBILL','AIRTEL_MONEY','CHEQUE','BANK_TRANSFER'].includes(shared.channel)&&!statementReference)issues.push('Enter the bank, mobile money, or cheque statement reference.');
    if(parsed.data.statementAmount===undefined)issues.push('Enter the full amount confirmed from the receipt or bank statement.');
    else if(Math.abs(parsed.data.statementAmount-amount)>0.01)issues.push(`Confirmed receipt amount ${parsed.data.statementAmount.toFixed(2)} does not match the original shared receipt total ${amount.toFixed(2)}.`);
    if(shared.channel==='OTHER'&&!shared.explanation)issues.push('Explain the shared receipt payment method.');
    const refs=[...new Set([statementReference,shared.transactionCode].filter(Boolean))];let matchedBankTransaction=null;
    if(refs.length){matchedBankTransaction=await prisma.bankTransaction.findFirst({where:{schoolId:school.id,OR:refs.flatMap(reference=>[{reference},{externalId:reference}])}});if(matchedBankTransaction){if(Math.abs(Number(matchedBankTransaction.amount)-amount)>0.01)issues.push(`Imported bank amount ${Number(matchedBankTransaction.amount).toFixed(2)} does not match the shared receipt total ${amount.toFixed(2)}.`);if(matchedBankTransaction.admissionNumber&&!shared.splits.some(split=>split.admissionNumber===String(matchedBankTransaction.admissionNumber).trim().toUpperCase()))issues.push('Imported bank admission number is not included in this shared receipt.');if(matchedBankTransaction.journalEntryId)issues.push('This bank statement row is already posted; review it in Bank reconciliation.');}}
    if(issues.length){await prisma.$transaction(async tx=>{await tx.sharedPayment.update({where:{id:shared.id},data:{status:'CONCERN',statementReference,statementAmount:parsed.data.statementAmount!==undefined?new Prisma.Decimal(parsed.data.statementAmount):null,verificationNote:issues.join(' ')}});await tx.auditLog.create({data:{schoolId:school.id,userId:req.user.id,action:'FLAG_SHARED_PAYMENT_MISMATCH',entity:'SharedPayment',entityId:shared.id,details:{issues,transactionCode:shared.transactionCode,statementAmount:parsed.data.statementAmount??null}}});await tx.notification.createMany({data:['BURSAR','HEADTEACHER','SYSTEM_ADMIN','DIRECTOR'].map(targetRole=>({schoolId:school.id,targetRole,severity:'HIGH',title:'Shared payment needs follow-up',message:issues.join(' '),entity:'SharedPayment',entityId:shared.id}))});});return res.status(409).json({message:issues.join(' ')});}
    const result=await prisma.$transaction(async tx=>{
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${school.id}), hashtext(${`shared-payment:${shared.id}`}))`;
      await tx.$queryRaw`SELECT "id" FROM "SharedPayment" WHERE "id" = ${shared.id} AND "schoolId" = ${school.id} FOR UPDATE`;
      const current=await tx.sharedPayment.findFirst({where:{id:shared.id,schoolId:school.id},select:{status:true}});
      if(current?.status==='VERIFIED_BALANCED')throw Object.assign(new Error('This shared receipt was verified by another request and cannot be posted again.'),{status:409});
      await ensureSchoolAndChart(tx,school);
      const splitTotal=shared.splits.reduce((sum,split)=>sum+Math.round(Number(split.amount)*100),0)/100,unallocatedAmount=Math.max(0,Math.round((amount-splitTotal)*100)/100);
      const cashCode=shared.channel==='CASH'?'1000':'1020',accountCodes=unallocatedAmount>0?[cashCode,'1100','2000']:[cashCode,'1100'];
      const accounts=await tx.ledgerAccount.findMany({where:{schoolId:school.id,code:{in:accountCodes},active:true}}),byCode=new Map(accounts.map(account=>[account.code,account]));
      if(accountCodes.some(code=>!byCode.has(code)))throw Object.assign(new Error('The required cash, fees receivable, or Fee Suspense account is missing.'),{status:400});
      const lines=[{accountId:byCode.get(cashCode).id,debit:amount,cashbook:shared.cashbook,memo:`Shared receipt ${shared.transactionCode}`},{accountId:byCode.get('1100').id,credit:splitTotal,memo:`Student allocations for ${shared.transactionCode}`}];
      if(unallocatedAmount>0)lines.push({accountId:byCode.get('2000').id,credit:unallocatedAmount,memo:`Unallocated portion of ${shared.transactionCode}`});
      const journal=await postBalancedEntry(tx,{school,description:`Shared student fee receipt ${shared.transactionCode}`,sourceType:'SHARED_STUDENT_PAYMENT',sourceId:shared.id,createdById:req.user.id,transactionDate:new Date(),lines});
      if(matchedBankTransaction){await tx.bankTransaction.update({where:{id:matchedBankTransaction.id},data:{status:'POSTED',conflictReason:null,resolvedAt:new Date(),journalEntryId:journal.id}});await tx.auditLog.create({data:{schoolId:school.id,userId:req.user.id,action:'MATCH_SHARED_PAYMENT_TO_BANK_ROW',entity:'BankTransaction',entityId:matchedBankTransaction.id,details:{sharedPaymentId:shared.id,journalEntryId:journal.id}}});}
      const allocations=[];
      for(let index=0;index<shared.splits.length;index++){
        const split=shared.splits[index],studentData=split.studentRecord.data||{},splitAmount=Number(split.amount),childKey=`shared:${shared.id}:split:${split.id}`;
        const child=await tx.paymentTransaction.create({data:{schoolId:school.id,studentRecordId:split.studentRecordId,createdById:shared.createdById,verifiedById:req.user.id,channel:shared.channel,transactionCode:null,idempotencyKey:childKey,requestFingerprint:createHash('sha256').update(`${shared.requestFingerprint}:${split.id}`).digest('hex'),admissionNumber:split.admissionNumber,className:split.className,allocation:split.allocation,amount:new Prisma.Decimal(splitAmount),cashAmount:new Prisma.Decimal(splitAmount),cashbook:shared.cashbook,explanation:shared.explanation,status:'VERIFIED_BALANCED',concern:null,statementReference:statementReference||shared.transactionCode,statementAmount:new Prisma.Decimal(splitAmount),verificationNote:parsed.data.verificationNote||null,verifiedAt:new Date()}});
        const [charges,priorPayments]=await Promise.all([
          tx.moduleRecord.findMany({where:{schoolId:school.id,module:'fees',deletedAt:null,OR:[{data:{path:['Student admission number'],equals:split.admissionNumber}},{data:{path:['Admission number'],equals:split.admissionNumber}}]},select:{id:true,module:true,title:true,data:true,createdAt:true}}),
          tx.moduleRecord.findMany({where:{schoolId:school.id,module:'payments',deletedAt:null,OR:[{data:{path:['Student admission number'],equals:split.admissionNumber}},{data:{path:['Admission number'],equals:split.admissionNumber}}]},select:{id:true,module:true,title:true,data:true,createdAt:true}}),
        ]);
        const applied=applyPaymentToCharges({charges,priorPayments,paymentAmount:splitAmount,allocation:split.allocation});
        if(applied.applications.length)await tx.paymentApplication.createMany({data:applied.applications.map(item=>({schoolId:school.id,paymentId:child.id,feeRecordId:item.feeRecordId,amount:new Prisma.Decimal(item.amount)}))});
        const allocationReference=`${shared.transactionCode}-${String(index+1).padStart(2,'0')}`,methodLabels={MPESA_PAYBILL:'M-PESA PAYBILL',AIRTEL_MONEY:'AIRTEL MONEY',CHEQUE:'CHEQUE',BANK_TRANSFER:'BANK TRANSFER',CASH:'CASH',OTHER:'OTHER'};
        const paymentRecord=await tx.moduleRecord.create({data:{module:'payments',title:`SHARED PAYMENT ${allocationReference}`,schoolId:school.id,createdById:req.user.id,data:{'Receipt number':shared.transactionCode,'Allocation reference':allocationReference,'Original transaction reference':shared.transactionCode,'Original receipt amount (KES)':amount,'Student admission number':split.admissionNumber,'Class':split.className,'Fee type':split.allocation,'Amount (KES)':splitAmount,'Cash amount':splitAmount,'Method':methodLabels[shared.channel],'Reference':shared.transactionCode,'Transaction code':shared.transactionCode,'Verification status':'VERIFIED_BALANCED','Status':'PAID','Payment transaction id':child.id,'Shared payment id':shared.id,'Unapplied allocation credit (KES)':applied.unappliedAmount,'Student name':studentData['Full name']||split.studentRecord.title}}});
        await tx.paymentTransaction.update({where:{id:child.id},data:{paymentRecordId:paymentRecord.id}});
        await tx.sharedPaymentSplit.update({where:{id:split.id},data:{paymentTransactionId:child.id}});
        allocations.push({splitId:split.id,paymentId:child.id,paymentRecordId:paymentRecord.id,studentRecordId:split.studentRecordId,admissionNumber:split.admissionNumber,allocation:split.allocation,amount:splitAmount,feeApplications:applied.applications,unappliedCredit:applied.unappliedAmount});
      }
      const saved=await tx.sharedPayment.update({where:{id:shared.id},data:{status:'VERIFIED_BALANCED',verifiedById:req.user.id,verifiedAt:new Date(),statementReference:statementReference||shared.transactionCode,statementAmount:new Prisma.Decimal(parsed.data.statementAmount),verificationNote:parsed.data.verificationNote||null,journalEntryId:journal.id}});
      await tx.paymentConcern.updateMany({where:{schoolId:school.id,channel:shared.channel,transactionCode:shared.transactionCode,status:'OPEN'},data:{status:'RESOLVED',resolvedById:req.user.id,resolutionNote:parsed.data.verificationNote||'Shared payment receipt verified.',resolvedAt:new Date()}});
      await tx.auditLog.create({data:{schoolId:school.id,userId:req.user.id,action:'VERIFY_SHARED_STUDENT_PAYMENT',entity:'SharedPayment',entityId:shared.id,details:{transactionCode:shared.transactionCode,totalAmount:amount,allocatedAmount:splitTotal,unallocatedAmount, journalEntryId:journal.id,allocations}}});
      return{payment:saved,journal,allocations,allocatedAmount:splitTotal,unallocatedAmount};
    },{isolationLevel:Prisma.TransactionIsolationLevel.Serializable,timeout:120000});
    res.json({...result,message:`Shared receipt verified and posted. KES ${result.allocatedAmount.toFixed(2)} was allocated across ${result.allocations.length} student/account line(s); KES ${result.unallocatedAmount.toFixed(2)} remains in Fee Suspense.`});
  }catch(error){if(error.code==='P2002')return res.status(409).json({message:'This shared receipt or one of its student allocation lines has already been posted.'});handleError(res,error);}
});

router.post('/:id/verify',async(req,res)=>{
  const parsed=z.object({schoolId:z.string().optional(),transactionCode:z.string().trim().max(120).optional(),statementReference:z.string().trim().max(140).optional(),statementAmount:z.number().nonnegative().optional(),verifiedQuantity:z.number().positive().optional(),verificationNote:z.string().trim().max(1000).optional(),explanation:z.string().trim().max(1000).optional()}).safeParse(req.body);
  if(!parsed.success)return res.status(400).json({message:'Enter valid statement amounts, received quantities, references, or verification notes.'});
  try{
    const school=await paymentSchool(req,parsed.data.schoolId);const payment=await prisma.paymentTransaction.findFirst({where:{id:req.params.id,schoolId:school.id},include:{studentRecord:true,paymentRecord:true}});if(!payment)return res.status(404).json({message:'Payment not found.'});if(payment.status==='VERIFIED_BALANCED')return res.status(409).json({message:'This payment is already verified and protected from duplicate posting.'});if(['CANCELLED','REVERSED'].includes(payment.status))return res.status(409).json({message:'Cancelled or reversed payments cannot be verified.'});
    const transactionCode=String(parsed.data.transactionCode||payment.transactionCode||'').trim().toUpperCase()||null;const statementReference=String(parsed.data.statementReference||'').trim().toUpperCase()||null;
    const explanation=String(parsed.data.explanation||payment.explanation||'').trim();
    const issues=[];
    if(['MPESA_PAYBILL','AIRTEL_MONEY','CHEQUE','BANK_TRANSFER'].includes(payment.channel)&&!transactionCode)issues.push('Enter the transaction code/reference before verification.');if(['MPESA_PAYBILL','AIRTEL_MONEY','CHEQUE','BANK_TRANSFER'].includes(payment.channel)&&!statementReference)issues.push('Enter the matching bank, mobile money, or cheque statement reference.');
    if(payment.channel==='OTHER'&&!explanation)issues.push('Other payment explanation is still required.');
    if(payment.channel==='IN_KIND'&&!payment.item)issues.push('Select the in-kind item before verification.');
    if(payment.channel!=='IN_KIND'&&payment.item)issues.push('Only IN_KIND payments can create student contribution receipts. Cancel this record and submit it through the in-kind workflow.');
    const expectsStatement=payment.item?Number(payment.cashAmount)>0:Number(payment.amount)>0;
    if(expectsStatement&&parsed.data.statementAmount===undefined)issues.push('Enter the amount confirmed from the receipt or bank statement.');
    const expectedStatement=payment.item?Number(payment.cashAmount):Number(payment.amount);
    if(parsed.data.statementAmount!==undefined&&Math.abs(parsed.data.statementAmount-expectedStatement)>0.01)issues.push(`Statement amount ${parsed.data.statementAmount.toFixed(2)} does not match the expected cash/bank amount ${expectedStatement.toFixed(2)}.`);
    if(payment.item){
      if(!payment.deliveryReference)issues.push('Enter the delivery note reference before verifying the item.');
      if(parsed.data.verifiedQuantity===undefined)issues.push('Enter the quantity physically received.');
      else if(!isValidStockQuantity(parsed.data.verifiedQuantity))issues.push('Received quantity must be positive and use at most three decimal places.');
      else if(Math.abs(parsed.data.verifiedQuantity-Number(payment.quantity||0))>0.001)issues.push(`Received quantity ${parsed.data.verifiedQuantity} ${payment.unit} does not match the pledged payment quantity ${Number(payment.quantity||0)} ${payment.unit}.`);
    }
    if(payment.channel==='CASH'&&!parsed.data.verificationNote&&!payment.transactionCode)issues.push('Add the cash receipt or counting note.');
    if(transactionCode){const duplicate=await prisma.paymentTransaction.findFirst({where:{schoolId:school.id,channel:payment.channel,transactionCode,id:{not:payment.id}}});if(duplicate)issues.push(`Transaction code ${transactionCode} is already used by another ${payment.channel} payment.`);}let matchedBankTransaction=null;if(statementReference||transactionCode){const refs=[...new Set([statementReference,transactionCode].filter(Boolean))];matchedBankTransaction=await prisma.bankTransaction.findFirst({where:{schoolId:school.id,OR:refs.flatMap(reference=>[{reference},{externalId:reference}])}});if(matchedBankTransaction){const bankAmount=payment.item?Number(payment.cashAmount):Number(payment.amount);if(Math.abs(Number(matchedBankTransaction.amount)-bankAmount)>0.01)issues.push(`Imported bank amount ${Number(matchedBankTransaction.amount).toFixed(2)} does not match the payment cash/bank amount ${bankAmount.toFixed(2)}.`);if(matchedBankTransaction.admissionNumber&&String(matchedBankTransaction.admissionNumber).trim().toUpperCase()!==payment.admissionNumber)issues.push('Imported bank statement admission number does not match the selected student.');if(matchedBankTransaction.journalEntryId)issues.push('This bank statement row has already been posted; review it in Bank reconciliation before verifying again.');}}
    if (issues.length) {
      const reason = issues.join(' ');
      const status = issues.some((issue) => issue.includes('does not match') || issue.includes('already used')) ? 'UNBALANCED' : 'CONCERN';
      const saved = await prisma.$transaction(async (tx) => {
        const updatedPayment = await tx.paymentTransaction.update({ where: { id: payment.id }, data: {
          status, concern: reason, transactionCode,
          ...(statementReference ? { statementReference } : {}),
          ...(parsed.data.statementAmount !== undefined ? { statementAmount: new Prisma.Decimal(parsed.data.statementAmount) } : {}),
          ...(parsed.data.verifiedQuantity !== undefined ? { verifiedQuantity: new Prisma.Decimal(parsed.data.verifiedQuantity) } : {}),
          ...(explanation ? { explanation } : {}),
          ...(parsed.data.verificationNote ? { verificationNote: parsed.data.verificationNote } : {})
        } });
        if (payment.paymentRecordId) await tx.moduleRecord.update({ where: { id: payment.paymentRecordId }, data: { data: { ...(payment.paymentRecord?.data || {}), 'Transaction code': transactionCode || '', 'Verification status': updatedPayment.status, Status: 'FOLLOW-UP REQUIRED' } } });
        await notifyPaymentConcern({ db: tx, schoolId: school.id, paymentId: payment.id, channel: payment.channel, transactionCode, reason, createdById: req.user.id, title: 'Payment mismatch needs follow-up' });
        await tx.auditLog.create({ data: { userId: req.user.id, action: 'FLAG_PAYMENT_MISMATCH', entity: 'PaymentTransaction', entityId: payment.id, details: { status: updatedPayment.status, issues } } });
        return updatedPayment;
      });
      return res.status(409).json({ message: reason, payment: saved });
    }

    const result=await prisma.$transaction(async tx=>{
      const admission=String(payment.admissionNumber||'').trim().toUpperCase();
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${school.id}), hashtext(${`fee-application:${admission}:${payment.allocation}`}))`;
      await tx.$queryRaw`SELECT "id" FROM "PaymentTransaction" WHERE "id" = ${payment.id} AND "schoolId" = ${school.id} FOR UPDATE`;
      const currentPayment=await tx.paymentTransaction.findFirst({where:{id:payment.id,schoolId:school.id},select:{status:true}});
      if(currentPayment?.status==='VERIFIED_BALANCED')throw Object.assign(new Error('This payment was verified by another request and cannot be posted again.'),{status:409});
      await ensureSchoolAndChart(tx,school);
      let journal=null;const amount=Number(payment.amount),cashAmount=payment.item?Number(payment.cashAmount):amount;
      if(amount>0){
        const codes=payment.item?['1000','1020','1100','1200','4200']:['1000','1020','1100'];
        const accounts=await tx.ledgerAccount.findMany({where:{schoolId:school.id,code:{in:codes},active:true}});const byCode=new Map(accounts.map(account=>[account.code,account]));const receivable=byCode.get('1100');if(!receivable)throw Object.assign(new Error('Fees Receivable account is missing from the school chart.'),{status:400});
        const lines=[];
        if(payment.item&&Number(payment.inKindValue)>0){const inventory=byCode.get('1200'),contributionIncome=byCode.get('4200');if(!inventory||!contributionIncome)throw Object.assign(new Error('In-kind inventory or contribution income account is missing from the school chart.'),{status:400});lines.push({accountId:inventory.id,debit:Number(payment.inKindValue),memo:`${payment.item} contribution received`});lines.push({accountId:contributionIncome.id,credit:Number(payment.inKindValue),memo:`${payment.item} contribution income`});}
        if(cashAmount>0){const cashCode=payment.channel==='CASH'?'1000':'1020',cash=byCode.get(cashCode);if(!cash)throw Object.assign(new Error('Cash/bank account is missing from the school chart.'),{status:400});lines.push({accountId:cash.id,debit:cashAmount,cashbook:payment.channel==='CASH'?'MAIN':'BANK'});lines.push({accountId:receivable.id,credit:cashAmount,memo:`Admission ${payment.admissionNumber}`});}
        journal=await postBalancedEntry(tx,{school,description:payment.item?`Verified ${payment.item} contribution ${transactionCode||payment.id}`:`Verified ${payment.channel} fee payment ${transactionCode||payment.id}`,sourceType:'STUDENT_PAYMENT',sourceId:payment.id,createdById:req.user.id,transactionDate:payment.createdAt,lines});if(matchedBankTransaction){await tx.bankTransaction.update({where:{id:matchedBankTransaction.id},data:{status:'POSTED',conflictReason:null,resolvedAt:new Date(),journalEntryId:journal.id}});await tx.auditLog.create({data:{userId:req.user.id,action:'MATCH_BANK_STATEMENT_TO_PAYMENT',entity:'BankTransaction',entityId:matchedBankTransaction.id,details:{paymentId:payment.id,journalEntryId:journal.id}}});}
      }
      const paymentData={...(payment.paymentRecord?.data||{}),'Transaction code':transactionCode||'','Reference':statementReference||transactionCode||payment.deliveryReference||'','Verification status':'VERIFIED_BALANCED',Status:'PAID','Verification note':parsed.data.verificationNote||'','Fee type':payment.allocation};
      if(payment.paymentRecordId)await tx.moduleRecord.update({where:{id:payment.paymentRecordId},data:{data:paymentData}});
      else throw Object.assign(new Error('Linked payment record is missing.'),{status:409});
      let applications=[];
      if(!payment.item&&amount>0){
        const [charges,priorPayments]=await Promise.all([
          tx.moduleRecord.findMany({where:{schoolId:school.id,module:'fees',deletedAt:null,OR:[{data:{path:['Student admission number'],equals:admission}},{data:{path:['Admission number'],equals:admission}}]},select:{id:true,module:true,title:true,data:true,createdAt:true}}),
          tx.moduleRecord.findMany({where:{schoolId:school.id,module:'payments',deletedAt:null,...(payment.paymentRecordId?{id:{not:payment.paymentRecordId}}:{}),OR:[{data:{path:['Student admission number'],equals:admission}},{data:{path:['Admission number'],equals:admission}}]},select:{id:true,module:true,title:true,data:true,createdAt:true}}),
        ]);
        const applied=applyPaymentToCharges({charges,priorPayments,paymentAmount:amount,allocation:payment.allocation});
        applications=applied.applications;
        if(applications.length)await tx.paymentApplication.createMany({data:applications.map(item=>({schoolId:school.id,paymentId:payment.id,feeRecordId:item.feeRecordId,amount:new Prisma.Decimal(item.amount)}))});
      }
      if(payment.item){
        const quantity=parsed.data.verifiedQuantity,unit=String(payment.unit||'KG').trim().toUpperCase(),itemName=String(payment.item).replaceAll('_',' ').toUpperCase(),itemCode=inKindStockItemCode(payment.item,unit);
        let stockItem=await tx.stockItem.findFirst({where:{schoolId:school.id,archivedAt:null,unit:{equals:unit,mode:'insensitive'},OR:[{name:{equals:itemName,mode:'insensitive'}},{itemCode:{equals:itemCode,mode:'insensitive'}}]}});
        if(!stockItem){
          const archivedCode=await tx.stockItem.findFirst({where:{schoolId:school.id,itemCode:{equals:itemCode,mode:'insensitive'}}});
          const safeCode=archivedCode?`${itemCode.slice(0,31)}-${payment.id.slice(-8).toUpperCase()}`:itemCode;
          stockItem=await tx.stockItem.create({data:{schoolId:school.id,itemCode:safeCode,name:itemName,category:'IN-KIND CONTRIBUTION',unit,reorderLevel:0,currentQuantity:0,createdById:req.user.id}});
        }
        const inKindMovement=await tx.inKindMovement.create({data:{schoolId:school.id,paymentId:payment.id,studentRecordId:payment.studentRecordId,recordedById:req.user.id,admissionNumber:payment.admissionNumber,className:payment.className,item:payment.item,quantity:new Prisma.Decimal(quantity),unit,unitValue:payment.unitValue,totalValue:new Prisma.Decimal(payment.inKindValue),receivedAt:new Date()}});
        const lockedStock=await tx.$queryRaw`SELECT "id" FROM "StockItem" WHERE "id" = ${stockItem.id} AND "schoolId" = ${school.id} AND "archivedAt" IS NULL FOR UPDATE`;
        if(!lockedStock.length)throw Object.assign(new Error('The in-kind stock item is no longer active.'),{status:409});
        const next=nextStockBalance(Number(stockItem.currentQuantity),quantity,'IN');
        await tx.stockMovement.create({data:{schoolId:school.id,itemId:stockItem.id,sourceInKindMovementId:inKindMovement.id,movementType:'IN_KIND_RECEIPT',direction:'IN',quantity:new Prisma.Decimal(quantity),referenceCode:`INKIND-${payment.id}`,note:payment.deliveryReference||null,recordedById:req.user.id}});
        await tx.stockItem.update({where:{id:stockItem.id},data:{currentQuantity:next}});
      }
      const saved=await tx.paymentTransaction.update({where:{id:payment.id},data:{status:'VERIFIED_BALANCED',concern:null,transactionCode,verifiedById:req.user.id,verifiedAt:new Date(),statementReference:statementReference||transactionCode,statementAmount:parsed.data.statementAmount!==undefined?new Prisma.Decimal(parsed.data.statementAmount):null,verifiedQuantity:parsed.data.verifiedQuantity!==undefined?new Prisma.Decimal(parsed.data.verifiedQuantity):null,verificationNote:parsed.data.verificationNote||null,explanation:explanation||null,journalEntryId:journal?.id||null}});
      await tx.paymentConcern.updateMany({where:{paymentId:payment.id,status:'OPEN'},data:{status:'RESOLVED',resolvedById:req.user.id,resolutionNote:parsed.data.verificationNote||'Payment verified and balanced.',resolvedAt:new Date()}});
      await tx.auditLog.create({data:{userId:req.user.id,action:'VERIFY_STUDENT_PAYMENT',entity:'PaymentTransaction',entityId:payment.id,details:{channel:payment.channel,transactionCode,amount,paymentJournalId:journal?.id||null,item:payment.item,quantity:parsed.data.verifiedQuantity,feeApplications:applications,unappliedAmount:Math.max(0,amount-applications.reduce((sum,item)=>sum+item.amount,0))}}});
      return {payment:saved,journal,applications,unappliedAmount:Math.max(0,amount-applications.reduce((sum,item)=>sum+item.amount,0))};
    });
    res.json(result);
  }catch(error){if(error.code==='P2002')return res.status(409).json({message:'That payment reference has already been recorded. The existing payment remains unchanged.'});handleError(res,error);}
});

router.post('/in-kind/pledges', async (req, res) => {
  const parsed = z.object({ schoolId: z.string().optional(), studentRecordId: z.string().min(1), item: z.enum(IN_KIND_ITEMS), quantity: z.number().positive(), unit: z.string().trim().min(1).max(20), unitValue: z.number().nonnegative().optional(), expectedAt: z.string().datetime().optional(), notes: z.string().trim().max(1000).optional() }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: 'Select a student, item, valid expected quantity, and standard unit.' });
  if (!itemUnitValid(parsed.data.item, parsed.data.unit.toUpperCase())) return res.status(400).json({ message: parsed.data.item.replace('_',' ') + ' unit must be ' + ITEM_UNITS[parsed.data.item].join(' or ') + '.' });
  try {
    const school = await paymentSchool(req, parsed.data.schoolId);
    const student = await prisma.moduleRecord.findFirst({ where: { id: parsed.data.studentRecordId, module: 'students', schoolId: school.id, deletedAt: null } });
    if (!student) return res.status(404).json({ message: 'Student not found.' });
    const pledge = await prisma.$transaction(async (tx) => {
      const saved = await tx.inKindPledge.create({ data: { schoolId: school.id, studentRecordId: student.id, createdById: req.user.id, admissionNumber: String(student.data?.['Admission number'] || '').toUpperCase(), className: String(student.data?.Class || '').toUpperCase(), item: parsed.data.item, quantity: new Prisma.Decimal(parsed.data.quantity), unit: parsed.data.unit.toUpperCase(), unitValue: parsed.data.unitValue !== undefined ? new Prisma.Decimal(parsed.data.unitValue) : null, expectedAt: parsed.data.expectedAt ? new Date(parsed.data.expectedAt) : null, notes: parsed.data.notes || null } });
      await tx.auditLog.create({ data: { userId: req.user.id, action: 'CREATE_IN_KIND_PLEDGE', entity: 'InKindPledge', entityId: saved.id, details: { item: saved.item, quantity: Number(saved.quantity), unit: saved.unit, admissionNumber: saved.admissionNumber } } });
      return saved;
    });
    res.status(201).json({ pledge });
  } catch (error) { handleError(res, error); }
});

router.get('/in-kind/balances',async(req,res)=>{
  try{
    const school=await paymentSchool(req);
    const [pledges,movements]=await Promise.all([
      prisma.inKindPledge.findMany({where:{schoolId:school.id,status:{not:'CANCELLED'}}}),
      prisma.inKindMovement.findMany({where:{schoolId:school.id}})
    ]);
    const groups=new Map();
    const add=(row,type)=>{
      const key=[row.item,row.className,row.admissionNumber,row.unit].join('|');
      const value=groups.get(key)||{item:row.item,className:row.className,admissionNumber:row.admissionNumber,unit:row.unit,expected:0,received:0,expectedValue:0,receivedValue:0,expectedValueConfigured:true,receivedValueConfigured:true};
      const quantity=Number(row.quantity)||0;
      if(type==='expected'){
        value.expected+=quantity;
        if(row.unitValue==null)value.expectedValueConfigured=false;
        else value.expectedValue+=quantity*Number(row.unitValue);
      }else{
        value.received+=quantity;
        if(row.unitValue==null)value.receivedValueConfigured=false;
        else value.receivedValue+=Number(row.totalValue??quantity*Number(row.unitValue));
      }
      groups.set(key,value);
    };
    pledges.forEach(row=>add(row,'expected'));movements.forEach(row=>add(row,'received'));
    const balances=[...groups.values()].map(row=>{
      const expectedValue=row.expectedValueConfigured?row.expectedValue:null;
      const receivedValue=row.receivedValueConfigured?row.receivedValue:null;
      return {...row,expectedValue,receivedValue,balance:row.expected-row.received,valueBalance:expectedValue==null||receivedValue==null?null:expectedValue-receivedValue};
    });
    const stock=IN_KIND_ITEMS.map(item=>{
      const rows=movements.filter(row=>row.item===item);
      return{item,byUnit:[...new Set(rows.map(row=>row.unit))].map(unit=>({unit,received:rows.filter(row=>row.unit===unit).reduce((sum,row)=>sum+Number(row.quantity),0),value:rows.filter(row=>row.unit===unit&&row.unitValue!=null).reduce((sum,row)=>sum+Number(row.totalValue),0),valueConfigured:rows.filter(row=>row.unit===unit).every(row=>row.unitValue!=null)}))};
    });
    res.json({school,items:IN_KIND_ITEMS,balances,stock});
  }catch(error){handleError(res,error);}
});
router.get('/in-kind/roster',async(req,res)=>{
  try{const school=await paymentSchool(req);const students=await prisma.moduleRecord.findMany({where:{schoolId:school.id,module:'students',deletedAt:null},select:{id:true,title:true,data:true},orderBy:{title:'asc'}});const records=students.map(row=>({id:row.id,title:String(row.data?.['Full name']||row.title||''),admissionNumber:String(row.data?.['Admission number']||'').trim().toUpperCase(),className:String(row.data?.Class||'').trim().toUpperCase()})).filter(row=>row.admissionNumber);res.json({school:{id:school.id,name:school.name},records});}catch(error){handleError(res,error);}
});

router.get('/in-kind/requirements',async(req,res)=>{
  try{const school=await paymentSchool(req);const requirements=await prisma.inKindRequirement.findMany({where:{schoolId:school.id},orderBy:[{period:'desc'},{className:'asc'},{item:'asc'}]});res.json({requirements});}catch(error){handleError(res,error);}
});

router.post('/in-kind/requirements',async(req,res)=>{
  if(!roleCan(req.user.role,'contributions:configure'))return res.status(403).json({message:'Contribution configuration permission required.'});
  const parsed=contributionRequirementSchema.safeParse(req.body);
  if(!parsed.success)return res.status(400).json({message:'Provide a valid class (or all school), item, positive expected quantity, valid unit and contribution period.'});
  const unit=parsed.data.unit.toUpperCase();
  if(!itemUnitValid(parsed.data.item,unit))return res.status(400).json({message:`${parsed.data.item.replace('_',' ')} unit must be ${ITEM_UNITS[parsed.data.item].join(' or ')}.`});
  try{
    const school=await paymentSchool(req),className=String(parsed.data.className||'*').trim().toUpperCase()||'*',period=parsed.data.period.trim().toUpperCase();
    const requirement=await prisma.$transaction(async tx=>{
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${school.id}), hashtext(${`in-kind-requirement:${parsed.data.item}:${unit}:${period}`}))`;
      const siblings=await tx.inKindRequirement.findMany({where:{schoolId:school.id,item:parsed.data.item,unit,period},select:{className:true}});
      if(siblings.some(row=>contributionRequirementsOverlap(row,{className,item:parsed.data.item,unit,period})))throw Object.assign(new Error('An overlapping contribution requirement already exists for this class or all-school period.'),{status:409});
      const saved=await tx.inKindRequirement.create({data:{schoolId:school.id,createdById:req.user.id,className,item:parsed.data.item,quantity:new Prisma.Decimal(parsed.data.quantity),unit,period,unitValue:parsed.data.unitValue==null?null:new Prisma.Decimal(parsed.data.unitValue),dueAt:parsed.data.dueAt?new Date(parsed.data.dueAt):null}});
      await tx.auditLog.create({data:{schoolId:school.id,userId:req.user.id,action:'CREATE_IN_KIND_REQUIREMENT',entity:'InKindRequirement',entityId:saved.id,details:{className,item:saved.item,quantity:Number(saved.quantity),unit,period:saved.period}}});
      return saved;
    },{isolationLevel:Prisma.TransactionIsolationLevel.Serializable});
    res.status(201).json({requirement});
  }catch(error){if(error.code==='P2002')return res.status(409).json({message:'A contribution requirement for this school, class, item, unit and period already exists.'});handleError(res,error);}
});
router.patch('/in-kind/requirements/:id',async(req,res)=>{
  if(!roleCan(req.user.role,'contributions:configure'))return res.status(403).json({message:'Contribution configuration permission required.'});
  const parsed=contributionRequirementSchema.partial().safeParse(req.body);
  if(!parsed.success||!Object.keys(parsed.data||{}).length)return res.status(400).json({message:'Provide valid contribution requirement changes.'});
  try{
    const school=await paymentSchool(req);
    const current=await prisma.inKindRequirement.findFirst({where:{id:req.params.id,schoolId:school.id}});
    if(!current)return res.status(404).json({message:'Contribution requirement not found.'});
    if(current.status!=='DRAFT')return res.status(409).json({message:'Applied requirements are historical snapshots and cannot be edited.'});
    const unit=String(parsed.data.unit||current.unit).toUpperCase(),item=parsed.data.item||current.item;
    if(!itemUnitValid(item,unit))return res.status(400).json({message:`${item.replace('_',' ')} unit must be ${ITEM_UNITS[item].join(' or ')}.`});
    const update={
      ...(parsed.data.className!==undefined?{className:String(parsed.data.className||'*').trim().toUpperCase()||'*'}:{}),
      ...(parsed.data.item?{item}:{}),...(parsed.data.quantity!==undefined?{quantity:new Prisma.Decimal(parsed.data.quantity)}:{}),
      ...(parsed.data.unit?{unit}:{}),...(parsed.data.period!==undefined?{period:parsed.data.period.trim().toUpperCase()}:{})
    };
    if(parsed.data.unitValue!==undefined)update.unitValue=parsed.data.unitValue==null?null:new Prisma.Decimal(parsed.data.unitValue);
    if(parsed.data.dueAt!==undefined)update.dueAt=parsed.data.dueAt?new Date(parsed.data.dueAt):null;
    const requirement=await prisma.$transaction(async tx=>{
      const proposed={className:update.className??current.className,item,unit,period:update.period??current.period};
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${school.id}), hashtext(${`in-kind-requirement:${proposed.item}:${proposed.unit}:${proposed.period}`}))`;
      const siblings=await tx.inKindRequirement.findMany({where:{schoolId:school.id,item:proposed.item,unit:proposed.unit,period:proposed.period,id:{not:current.id}},select:{className:true}});
      if(siblings.some(row=>contributionRequirementsOverlap(row,proposed)))throw Object.assign(new Error('An overlapping contribution requirement already exists for this class or all-school period.'),{status:409});
      const claimed=await tx.inKindRequirement.updateMany({where:{id:current.id,schoolId:school.id,status:'DRAFT'},data:update});
      if(claimed.count!==1)throw Object.assign(new Error('Applied requirements are historical snapshots and cannot be edited.'),{status:409});
      const saved=await tx.inKindRequirement.findFirst({where:{id:current.id,schoolId:school.id}});
      await tx.auditLog.create({data:{schoolId:school.id,userId:req.user.id,action:'UPDATE_IN_KIND_REQUIREMENT',entity:'InKindRequirement',entityId:saved.id,details:{fields:Object.keys(update)}}});
      return saved;
    });
    res.json({requirement});
  }catch(error){if(error.code==='P2002')return res.status(409).json({message:'A requirement with these class, item, unit and period details already exists.'});handleError(res,error);}
});
router.post('/in-kind/requirements/:id/apply',async(req,res)=>{
  if(!roleCan(req.user.role,'contributions:configure'))return res.status(403).json({message:'Contribution configuration permission required.'});
  try{const school=await paymentSchool(req);const result=await prisma.$transaction(async tx=>{const claimed=await tx.inKindRequirement.updateMany({where:{id:req.params.id,schoolId:school.id,status:'DRAFT'},data:{status:'APPLIED',appliedAt:new Date()}});if(claimed.count!==1){const current=await tx.inKindRequirement.findFirst({where:{id:req.params.id,schoolId:school.id}});if(!current)throw Object.assign(new Error('Contribution requirement not found.'),{status:404});throw Object.assign(new Error('Only a draft contribution requirement can be applied.'),{status:409});}const requirement=await tx.inKindRequirement.findFirst({where:{id:req.params.id,schoolId:school.id}});const allStudents=await tx.moduleRecord.findMany({where:{schoolId:school.id,module:'students',deletedAt:null},select:{id:true,title:true,data:true}});const students=allStudents.filter(student=>studentMatchesContributionRequirement(student,requirement));if(!students.length)throw Object.assign(new Error('No active students match this contribution requirement.'),{status:409});const ids=students.map(student=>student.id);const manual=await tx.inKindPledge.findMany({where:{schoolId:school.id,studentRecordId:{in:ids},item:requirement.item,unit:requirement.unit,requirementId:null,status:{not:'CANCELLED'}},select:{studentRecordId:true,requirementId:true,item:true,unit:true,status:true}});const manualIds=new Set(students.filter(student=>hasManualContributionExpectation(manual,student.id,requirement)).map(student=>student.id));const pledges=students.filter(student=>!manualIds.has(student.id)).map(student=>({schoolId:school.id,studentRecordId:student.id,createdById:req.user.id,requirementId:requirement.id,admissionNumber:String(student.data['Admission number']).trim().toUpperCase(),className:String(student.data.Class||'').trim().toUpperCase(),item:requirement.item,quantity:requirement.quantity,unit:requirement.unit,unitValue:requirement.unitValue,expectedAt:requirement.dueAt,notes:`${requirement.period} contribution requirement`}));const created=pledges.length?await tx.inKindPledge.createMany({data:pledges,skipDuplicates:true}):{count:0};await tx.auditLog.create({data:{schoolId:school.id,userId:req.user.id,action:'APPLY_IN_KIND_REQUIREMENT',entity:'InKindRequirement',entityId:requirement.id,details:{period:requirement.period,eligibleStudents:students.length,pledgesCreated:created.count,manualPledgesPreserved:manualIds.size}}});return{requirement,eligibleStudents:students.length,pledgesCreated:created.count,manualPledgesPreserved:manualIds.size};},{isolationLevel:Prisma.TransactionIsolationLevel.Serializable});res.json(result);}catch(error){handleError(res,error);}
});

router.get('/student-ledger/:admissionNumber',async(req,res)=>{
  try{const school=await paymentSchool(req);const admission=String(req.params.admissionNumber).trim().toUpperCase();const students=await prisma.moduleRecord.findMany({where:{module:'students',schoolId:school.id,deletedAt:null},select:{id:true,title:true,data:true}});const student=students.find(row=>String(row.data?.['Admission number']||'').trim().toUpperCase()===admission);if(!student)return res.status(404).json({message:'Student not found.'});const [rows,payments,pledges,movements,guardians,assignments]=await Promise.all([prisma.moduleRecord.findMany({where:{module:{in:['fees','payments']},schoolId:school.id,deletedAt:null}}),prisma.paymentTransaction.findMany({where:{schoolId:school.id,admissionNumber:admission},orderBy:{createdAt:'desc'}}),prisma.inKindPledge.findMany({where:{schoolId:school.id,admissionNumber:admission,status:{not:'CANCELLED'}}}),prisma.inKindMovement.findMany({where:{schoolId:school.id,admissionNumber:admission}}),prisma.moduleRecord.findMany({where:{module:'guardians',schoolId:school.id,deletedAt:null}}),prisma.transportAssignment.findMany({where:{schoolId:school.id,studentRecordId:student.id,status:'ACTIVE'},select:{feeAmount:true}})]);const studentRows=rows.filter(row=>String(row.data?.['Student admission number']||row.data?.['Admission number']||'').trim().toUpperCase()===admission);const allocationBalances=emptyFeeBuckets();for(const row of studentRows){if(!isCurrentAcademicRecord(row.data||{}))continue;addFeeLedgerRow(allocationBalances,row);}if(allocationBalances.TRANSPORT.fees===0)allocationBalances.TRANSPORT.fees=assignments.reduce((sum,row)=>sum+Number(row.feeAmount),0);const fees=Object.values(allocationBalances).reduce((sum,bucket)=>sum+bucket.fees,0),paid=Object.values(allocationBalances).reduce((sum,bucket)=>sum+bucket.paid,0),transportFees=allocationBalances.TRANSPORT.fees,transportPaid=allocationBalances.TRANSPORT.paid;const itemBalances=IN_KIND_ITEMS.map(item=>{const expected=pledges.filter(row=>row.item===item),received=movements.filter(row=>row.item===item);const units=[...new Set([...expected.map(row=>row.unit),...received.map(row=>row.unit)])];return{item,units:units.map(unit=>({unit,pledged:expected.filter(row=>row.unit===unit).reduce((s,row)=>s+Number(row.quantity),0),received:received.filter(row=>row.unit===unit).reduce((s,row)=>s+Number(row.quantity),0),value:received.filter(row=>row.unit===unit).reduce((s,row)=>s+Number(row.totalValue),0)}))};});const parentRecords=guardians.filter(row=>String(row.data?.['Student admission number']||'').trim().toUpperCase()===admission).map(row=>({name:row.data?.['Full name']||row.title,phone:row.data?.Phone||row.data?.['Phone number']||'',email:row.data?.Email||''}));res.json({school,student,fees,paid,balance:fees-paid,transportFees,transportPaid,transportBalance:transportFees-transportPaid,allocationBalances:Object.fromEntries(Object.entries(allocationBalances).map(([allocation,values])=>[allocation,{...values,balance:values.fees-values.paid}])),itemBalances,payments,verifiedHistory:studentRows.filter(row=>row.module==='payments'&&!row.data?.['In-kind item']&&String(row.data?.Method||'').toUpperCase()!=='IN-KIND'),parents:parentRecords});
  }catch(error){handleError(res,error);}
});

export default router;
