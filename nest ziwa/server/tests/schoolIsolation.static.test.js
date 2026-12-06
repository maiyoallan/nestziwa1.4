import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const source = async relative => readFile(path.resolve(here, '..', 'src', relative), 'utf8');

test('school scope helper fails closed for unassigned users and does not use a default school', async () => {
  const code = await source('utils/schoolScope.js');
  assert.match(code, /if \(!user\?\.schoolId\)/);
  assert.match(code, /schoolLink\.findMany/);
  assert.doesNotMatch(code, /code:\s*['"]NEST-ZIWA['"]/);
});

test('payment gateway fee and payment balance reads are school-scoped', async () => {
  const code = await source('routes/paymentGateway.js');
  assert.match(code, /schoolId, module: \{ in: \['fees','payments'\] \}/);
  assert.match(code, /id: parsed\.data\.studentRecordId, module: 'students', schoolId: school\.id/);
  assert.match(code, /prompt\.schoolId !== req\.user\.schoolId/);
});

test('staged payments verify student school and create a school-owned payment record', async () => {
  const code = await source('services/paymentService.js');
  assert.match(code, /id:studentRecordId,module:'students',schoolId:school\.id,deletedAt:null/);
  assert.match(code, /module:'payments'.*schoolId:school\.id/s);
});

test('bank webhook matches only students and balances belonging to the webhook school', async () => {
  const code = await source('routes/bankWebhook.js');
  assert.match(code, /module: 'students', schoolId: school\.id/);
  assert.match(code, /module: \{ in: \['fees', 'payments'\] \}, schoolId: school\.id/);
});

test('settled gateway payments retain the prompt school on their payment record', async () => {
  const code = await source('services/paymentSettlementService.js');
  assert.match(code, /module: 'payments'.*schoolId: prompt\.schoolId/s);
});

test('manual payment endpoints resolve an assigned school instead of the default school', async () => {
  const code = await source('routes/payments.js');
  assert.match(code, /if\(!req\.user\.schoolId\)/);
  assert.doesNotMatch(code, /return ensureSchoolAndChart\(\)/);
  assert.match(code, /module:'students',schoolId:school\.id/);
});

test('contribution requirements, generated expectations, and student roster stay school-scoped', async () => {
  const routes = await source('routes/payments.js');
  const service = await source('services/contributionRequirements.js');
  const records = await source('routes/records.js');
  const imports = await source('routes/imports.js');
  assert.match(routes, /inKindRequirement\.findMany\(\{where:\{schoolId:school\.id\}/);
  assert.match(routes, /inKindRequirement\.create\(\{data:\{schoolId:school\.id/);
  assert.match(routes, /where:\{id:current\.id,schoolId:school\.id,status:'DRAFT'\}/);
  assert.match(routes, /where:\{id:req\.params\.id,schoolId:school\.id,status:'DRAFT'\}/);
  assert.match(routes, /module:'students',schoolId:school\.id,deletedAt:null/);
  assert.match(service, /where: \{ schoolId, status: 'APPLIED' \}/);
  assert.match(service, /where: \{ schoolId, studentRecordId: student\.id/);
  assert.match(records, /materializeRequirementsForStudent\(tx, \{ schoolId, student:/);
  assert.match(imports, /materializeRequirementsForStudent\(tx, \{ schoolId: row\.batch\.schoolId/);
});

test('in-kind valuation is kept out of monetary student fee balances', async () => {
  const ledger = await source('utils/feeAllocation.js');
  const accounting = await source('routes/accounting.js');
  const payments = await source('routes/payments.js');
  assert.match(ledger, /data\['In-kind item'\].*Method.*IN-KIND/);
  assert.match(accounting, /data\['In-kind item'\].*Method.*IN-KIND/);
  assert.match(accounting, /\['4200','In-kind Contribution Income','REVENUE'\]/);
  assert.match(payments, /contributionIncome\.id,credit:Number\(payment\.inKindValue\)/);
});

test('accounting student balances and bank matching are restricted to the active school', async () => {
  const code = await source('routes/accounting.js');
  assert.match(code, /router\.get\('\/student-balances',async\(req,res\)=>\{\s*const school=await currentSchool\(req\),schoolId=school\.id/);
  assert.match(code, /where:\{schoolId,module:\{in:\['fees','payments'\]\},deletedAt:null\}/);
  assert.match(code, /inKindPledge\.findMany\(\{where:\{schoolId,/);
  assert.match(code, /transportAssignment\.findMany\(\{where:\{schoolId,status:'ACTIVE'/);
  assert.match(code, /module:'students',schoolId:school\.id,deletedAt:null/);
});

test('parent and student hubs scope guardians, results, fees, and photos to the linked school', async () => {
  const code = await source('routes/studentHub.js');
  assert.match(code, /parentAdmissions\(user, schoolId\)/);
  assert.match(code, /schoolId, module: 'guardians', deletedAt: null/);
  assert.match(code, /schoolId, module: 'examinations', deletedAt: null/);
  assert.match(code, /moduleSchoolWhere\(req\.user, \{ id: req\.params\.recordId, module: 'students', deletedAt: null \}\)/);
});

test('admission suggestions and exam teacher lists stay inside the caller school', async () => {
  const code = await source('routes/records.js');
  assert.match(code, /getStudentAdmissionNumbers\(db = prisma, schoolId, excludeId\)/);
  assert.match(code, /schoolId, deletedAt: null/);
  assert.match(code, /schoolId: \{ in: teacherSchoolIds \}/);
  assert.match(code, /schoolId: link\.record\.schoolId, deletedAt: null/);
});

test('director scopes stay flat and are retained by import batch and recipient filters', async () => {
  const scope = await source('utils/schoolScope.js');
  const imports = await source('routes/imports.js');
  assert.match(scope, /return \{ \.\.\.extra, schoolId: \{ in: schoolIds \} \}/);
  assert.match(imports, /schoolWhere\.schoolId \? \{ schoolId: schoolWhere\.schoolId \}/);
  assert.match(imports, /schoolWhere\.schoolId \? \{ schoolId: schoolWhere\.schoolId \} : \{\}/);
});

test('finance, salary, and transport mutations bind records to the selected school', async () => {
  const accounting = await source('routes/accounting.js');
  const salary = await source('routes/salaryRuns.js');
  const transport = await source('routes/transport.js');
  assert.match(accounting, /id:p\.data\.recordId,module:p\.data\.module,schoolId:school\.id,deletedAt:null/);
  assert.match(salary, /module: 'hr', schoolId: school\.id, deletedAt: null/);
  assert.match(salary, /id: \{ in: \[\.\.\.seen\] \}, module: 'hr', schoolId: school\.id/);
  assert.match(salary, /resolveRequestSchool\(reqSchool\)/);
  assert.match(salary, /ensureSchoolAndChart\(prisma, selected\)/);
  assert.doesNotMatch(salary, /ensureSchoolAndChart\(\)/);
  assert.match(transport, /module: 'students', schoolId: school\.id, deletedAt: null/);
  assert.match(transport, /records:transport:view/);
  assert.match(transport, /transportAssignment\.findFirst\(\{ where: \{ id: req\.params\.id, schoolId: school\.id \} \}\)/);
  assert.doesNotMatch(transport, /where: \{ module: 'students' \}/);
});

test('audit and notification data carry school ownership and are filtered on reads', async () => {
  const schema = await readFile(path.resolve(here, '..', 'prisma', 'schema.prisma'), 'utf8');
  const migration = await readFile(path.resolve(here, '..', 'prisma', 'migrations', '20261206090000_school_scoped_audit_notifications', 'migration.sql'), 'utf8');
  const notifications = await source('routes/notifications.js');
  const director = await source('routes/director.js');
  assert.match(schema, /model AuditLog \{[\s\S]*?schoolId\s+String\?/);
  assert.match(schema, /model Notification \{[\s\S]*?schoolId String\?/);
  assert.match(migration, /UPDATE "AuditLog"[\s\S]*?app_user\."schoolId"/);
  assert.match(migration, /ON DELETE SET NULL/);
  assert.match(notifications, /schoolId: school\.id/);
  assert.match(notifications, /schoolId: school\.id \} \}\)/);
  assert.match(director, /auditLog\.findMany\(\{where,include/);
  assert.match(director, /auditLog\.count\(\{where\}\)/);
});

test('teacher student, photo, attendance, and result access is tied to assigned classes', async () => {
  const records = await source('routes/records.js');
  const hub = await source('routes/studentHub.js');
  const academic = await source('utils/academicScope.js');
  assert.match(records, /assignments\.some\(assignment => assignmentMatchesStudent\(assignment, student\.data\)\)/);
  assert.match(records, /teacherCanReadStudent\(req\.user, record\)/);
  assert.match(records, /Teachers cannot change student profile photos/);
  assert.match(records, /teacherCanWriteRecord\(req\.user, req\.params\.module/);
  assert.match(hub, /req\.user\.role === 'TEACHER'\) return teacherCanReadStudent/);
  assert.match(academic, /module: 'academics', deletedAt: null/);
  assert.match(academic, /assignedSubject === recordSubject/);
});

test('attendance writes use a school-owned student ledger with duplicate and archive controls', async () => {
  const schema = await readFile(path.resolve(here, '..', 'prisma', 'schema.prisma'), 'utf8');
  const migration = await readFile(path.resolve(here, '..', 'prisma', 'migrations', '20261206110000_school_attendance_ledger', 'migration.sql'), 'utf8');
  const records = await source('routes/records.js');
  const hub = await source('routes/studentHub.js');
  assert.match(schema, /model SchoolAttendance \{[\s\S]*?@@unique\(\[studentRecordId, date\]\)/);
  assert.match(migration, /CREATE UNIQUE INDEX "SchoolAttendance_studentRecordId_date_key"/);
  assert.match(records, /schoolAttendance\.create\(/);
  assert.match(records, /Attendance has already been recorded for this student on that date/);
  assert.match(records, /ARCHIVE_ATTENDANCE/);
  assert.match(records, /RESTORE_ATTENDANCE/);
  assert.match(hub, /schoolAttendance\.findMany\(\{ where: \{ schoolId, studentRecordId: record\.id/);
});

test('inventory ledger has school-owned unique item/reference keys and locked stock writes', async () => {
  const schema = await readFile(path.resolve(here, '..', 'prisma', 'schema.prisma'), 'utf8');
  const migration = await readFile(path.resolve(here, '..', 'prisma', 'migrations', '20261206140000_school_stock_ledger', 'migration.sql'), 'utf8');
  const inventory = await source('routes/inventory.js');
  const procurementMigration = await readFile(path.resolve(here, '..', 'prisma', 'migrations', '20261206150000_procurement_stock_receipts', 'migration.sql'), 'utf8');
  assert.match(schema, /model StockItem \{[\s\S]*?@@unique\(\[schoolId, itemCode\]\)/);
  assert.match(schema, /model StockMovement \{[\s\S]*?@@unique\(\[schoolId, referenceCode\]\)/);
  assert.match(migration, /StockMovement_schoolId_referenceCode_key/);
  assert.match(inventory, /resolveRequestSchool\(req\)/);
  assert.match(inventory, /"schoolId" = \$\{school\.id\} AND "archivedAt" IS NULL FOR UPDATE/);
  assert.match(inventory, /nextStockBalance\(current, quantity, direction\)/);
  assert.match(inventory, /schoolId: school\.id, userId: req\.user\.id, action: `STOCK_/);
  assert.match(schema, /model StockMovement \{[\s\S]*?sourceRecordId String\?/);
  assert.match(procurementMigration, /StockMovement_sourceRecordId_fkey/);
  assert.match(inventory, /"module" = 'procurement'.*FOR UPDATE/);
  assert.match(inventory, /calculateProcurementReceipt\(planned, receivedMilli \/ 1000, input\.quantity\)/);
  assert.match(inventory, /PROCUREMENT_RECEIPT/);
});

test('verified in-kind contributions create a linked school stock receipt', async () => {
  const schema = await readFile(path.resolve(here, '..', 'prisma', 'schema.prisma'), 'utf8');
  const migration = await readFile(path.resolve(here, '..', 'prisma', 'migrations', '20261206160000_inkind_stock_receipts', 'migration.sql'), 'utf8');
  const payments = await source('routes/payments.js');
  assert.match(schema, /sourceInKindMovementId String\? @unique/);
  assert.match(migration, /StockMovement_sourceInKindMovementId_fkey/);
  assert.match(payments, /sourceInKindMovementId:inKindMovement\.id/);
  assert.match(payments, /nextStockBalance\(Number\(stockItem\.currentQuantity\),quantity,'IN'\)/);
  assert.match(payments, /action:'VERIFY_STUDENT_PAYMENT'/);
});

test('inventory restore is school-scoped and reconciles balance from the immutable movement ledger', async () => {
  const inventory = await source('routes/inventory.js');
  const client = await readFile(path.resolve(here, '..', '..', 'client', 'src', 'InventoryWorkbench.jsx'), 'utf8');
  assert.match(inventory, /router\.get\('\/archived'/);
  assert.match(inventory, /WHERE "id" = \$\{req\.params\.itemId\} AND "schoolId" = \$\{school\.id\} AND "archivedAt" IS NOT NULL FOR UPDATE/);
  assert.match(inventory, /tx\.stockMovement\.findMany\(\{ where: \{ schoolId: school\.id, itemId: item\.id \}/);
  assert.match(inventory, /action: 'RESTORE_STOCK_ITEM'/);
  assert.match(client, /Restore & reconcile/);
});

test('physical stock variances require independent approval and create one linked ledger adjustment', async () => {
  const schema = await readFile(path.resolve(here, '..', 'prisma', 'schema.prisma'), 'utf8');
  const migration = await readFile(path.resolve(here, '..', 'prisma', 'migrations', '20261206170000_stock_count_approval', 'migration.sql'), 'utf8');
  const inventory = await source('routes/inventory.js');
  const client = await readFile(path.resolve(here, '..', '..', 'client', 'src', 'InventoryWorkbench.jsx'), 'utf8');
  assert.match(schema, /model StockCount/);
  assert.match(schema, /sourceStockCountId String\? @unique/);
  assert.match(migration, /StockMovement_sourceStockCountId_fkey/);
  assert.match(inventory, /router\.post\('\/items\/:itemId\/counts'/);
  assert.match(inventory, /requirePermission\(req, res, 'inventory-count:approve'\)/);
  assert.match(inventory, /A different authorized person must approve this physical count/);
  assert.match(inventory, /sourceStockCountId: count\.id/);
  assert.match(inventory, /status: 'STALE'/);
  assert.match(inventory, /action: 'APPROVE_STOCK_COUNT'/);
  assert.match(inventory, /movementType: z\.enum\(\['RECEIPT', 'ISSUE'\]\)/);
  assert.match(client, /Approve & adjust/);
  assert.match(client, /Record physical count/);
});

test('assessment results validate numeric ranges and CBC descriptors and require correction history reasons', async () => {
  const records = await source('routes/records.js');
  const modules = await source('config/modules.js');
  const assessments = await source('utils/academicAssessments.js');
  const app = await readFile(path.resolve(here, '..', '..', 'client', 'src', 'App.jsx'), 'latin1');
  const reportCard = await readFile(path.resolve(here, '..', '..', 'client', 'src', 'ReportCardStudio.jsx'), 'utf8');
  assert.match(modules, /'Assessment framework','Learning area','Strand','Sub-strand'/);
  assert.match(records, /validateAssessmentData\(parsed\.data\.data, \{ requireIdentity: true \}\)/);
  assert.match(records, /reason: z\.string\(\)\.trim\(\)\.min\(5\)\.max\(500\)\.optional\(\)/);
  assert.match(records, /Provide a correction reason of at least five characters/);
  assert.match(records, /assessment-results/);
  assert.match(records, /resolveAttendanceStudent\(school\.id, parsed\.data\.data\)/);
  assert.match(records, /duplicateAssessment: true/);
  assert.match(assessments, /EE: 'Exceeding Expectations'/);
  assert.match(assessments, /ME: 'Meeting Expectations'/);
  assert.match(assessments, /AE: 'Approaching Expectations'/);
  assert.match(assessments, /BE: 'Below Expectations'/);
  assert.match(app, /Correction reason<textarea required minLength=\{5\}/);
  assert.match(reportCard, /CBC achievement/);
  assert.match(reportCard, /Competency evidence/);
  assert.ok(reportCard.indexOf('const green=') < reportCard.indexOf('const bars='), 'report colors are initialized before numeric charts render');
});

test('MFA recovery routes consume hashed codes once and admin reset revokes sessions', async () => {
  const auth = await source('routes/auth.js');
  const users = await source('routes/users.js');
  const limits = await source('middleware/accountRateLimits.js');
  assert.match(auth, /SELECT "mfaRecoveryCodes" FROM "User" WHERE "id" = \$\{user\.id\} FOR UPDATE/);
  assert.match(auth, /action: 'MFA_RECOVERY_CODE_USED'/);
  assert.match(auth, /mfaRecoveryCodes: recovery\.hashes/);
  assert.match(users, /router\.post\('\/:id\/mfa-reset'/);
  assert.match(users, /authSession\.updateMany\(\{ where: \{ userId: target\.id, revokedAt: null \}/);
  assert.match(users, /action: 'ADMIN_MFA_RESET'/);
  assert.match(limits, /mfaResetTargetLimit = rateLimit/);
});

test('student admission options are sourced from the active school class register', async () => {
  const records = await source('routes/records.js');
  const modules = await source('config/modules.js');
  assert.match(records, /schoolClassCatalog\(schoolId\)/);
  assert.match(records, /module: 'classes', deletedAt: null/);
  assert.match(records, /Class: catalog\.classes, Section: catalog\.sections, Stream: catalog\.streams/);
  assert.match(records, /pg_advisory_xact_lock\(hashtext\(\$\{schoolId\}\), hashtext\('classes-register'\)\)/);
  assert.match(records, /sameClassRegisterKey/);
  assert.match(modules, /classes: \{[^\n]*fields: \['Class name','Section','Stream','Academic year','Status'\]/);
});

test('new transport routes are school-owned and route references are checked against the selected school', async () => {
  const schema = await readFile(path.resolve(here, '..', 'prisma', 'schema.prisma'), 'utf8');
  const migration = await readFile(path.resolve(here, '..', 'prisma', 'migrations', '20261206180000_school_scoped_transport_routes', 'migration.sql'), 'utf8');
  const transport = await source('routes/transport.js');
  assert.match(schema, /model TransportRoute \{[\s\S]*?schoolId\s+String\?[\s\S]*?school\s+School\?/);
  assert.match(schema, /transportRoutes TransportRoute\[\]/);
  assert.match(migration, /ADD COLUMN "schoolId" TEXT/);
  assert.match(transport, /where: \{ OR: \[\{ schoolId: school\.id \}, \{ schoolId: null \}\] \}/);
  assert.match(transport, /router\.patch\('\/routes\/:id'/);
  assert.match(transport, /router\.patch\('\/vehicles\/:id'/);
  assert.match(transport, /transportRouteHistory\.create/);
  assert.match(transport, /transportVehicleHistory\.create/);
  assert.match(transport, /End or move active student assignments before taking this vehicle out of service/);
  assert.match(transport, /schoolId: school\.id, name: parsed\.data\.name\.toUpperCase\(\)/);
  assert.match(transport, /routeForSchool\(school\.id, parsed\.data\.routeId\)/);
  assert.match(transport, /The vehicle route is not available to this school/);
});

test('staff numbers are generated uniquely per school and retained across archived history', async () => {
  const records = await source('routes/records.js');
  const staffNumbers = await source('utils/staffNumbers.js');
  assert.match(records, /hashtext\('staff-number-sequence'\)/);
  assert.match(records, /where: \{ schoolId, module: 'hr' \}, select: \{ data: true \}/);
  assert.match(records, /duplicateStaffNumber/);
  assert.match(records, /normalizeStaffNumber\(value\)/);
  assert.match(staffNumbers, /NZS-STAFF-\$\{year\}/);
  assert.match(staffNumbers, /padStart\(4, '0'\)/);
});

test('student admission number checks retain archived identifiers across create, import, and edits', async () => {
  const records = await source('routes/records.js');
  assert.match(records, /where: \{ module: 'students', schoolId, \.\.\.\(excludeId \?/);
  assert.match(records, /lockAdmissionNumberSequence\(tx, schoolId\)/);
  assert.match(records, /getStudentAdmissionNumbers\(tx, schoolId\)/);
});

test('audit and record history are append-only and cannot be removed through parent deletion', async () => {
  const schema = await readFile(path.resolve(here, '..', 'prisma', 'schema.prisma'), 'utf8');
  const migration = await readFile(path.resolve(here, '..', 'prisma', 'migrations', '20261206190000_immutable_audit_history', 'migration.sql'), 'utf8');
  assert.match(schema, /record\s+ModuleRecord @relation\("ModuleRecordHistory", fields: \[recordId\], references: \[id\], onDelete: Restrict\)/);
  assert.match(schema, /school\s+School\?\s+@relation\("AuditSchool", fields: \[schoolId\], references: \[id\], onDelete: Restrict\)/);
  assert.match(migration, /CREATE TRIGGER "AuditLog_append_only"\s+BEFORE UPDATE OR DELETE ON "AuditLog"/);
  assert.match(migration, /CREATE TRIGGER "RecordHistory_append_only"\s+BEFORE UPDATE OR DELETE ON "RecordHistory"/);
  assert.equal((migration.match(/ON DELETE RESTRICT/g) || []).length, 4);
});

test('student documents are versioned per school, quarantined, and protected by scoped review/download routes', async () => {
  const schema = await readFile(path.resolve(here, '..', 'prisma', 'schema.prisma'), 'utf8');
  const migration = await readFile(path.resolve(here, '..', 'prisma', 'migrations', '20261206200000_student_document_versions', 'migration.sql'), 'utf8');
  const documents = await source('routes/documents.js');
  const studentHub = await source('routes/studentHub.js');
  const app = await readFile(path.resolve(here, '..', '..', 'client', 'src', 'App.jsx'), 'latin1');
  const workbench = await readFile(path.resolve(here, '..', '..', 'client', 'src', 'DocumentsWorkbench.jsx'), 'utf8');
  const parentPortal = await readFile(path.resolve(here, '..', '..', 'client', 'src', 'ParentPortal.jsx'), 'utf8');
  assert.match(schema, /model StudentDocumentFile/);
  assert.match(schema, /relatedRecord ModuleRecord @relation\("StudentDocumentRecord"/);
  assert.match(schema, /fields: \[schoolId, relatedRecordId\], references: \[schoolId, id\]/);
  assert.match(schema, /@@unique\(\[schoolId, documentGroupId, version\]\)/);
  assert.match(migration, /"data" BYTEA NOT NULL/);
  assert.match(migration, /"relatedRecordId" TEXT NOT NULL/);
  assert.match(migration, /FOREIGN KEY \("schoolId", "relatedRecordId"\) REFERENCES "ModuleRecord"\("schoolId", "id"\)/);
  assert.match(migration, /"status" TEXT NOT NULL DEFAULT 'PENDING_REVIEW'/);
  assert.match(documents, /module: \{ in: \['students','hr'\] \}, schoolId: school\.id, deletedAt: null/);
  assert.match(documents, /where: \{ id, schoolId \}/);
  assert.match(documents, /A different authorized staff member must review this upload/);
  assert.match(documents, /Only school administrators may attach documents to staff records/);
  assert.match(documents, /relatedRecord: \{ module: 'students' \}/);
  assert.match(documents, /file\.relatedRecord, school\.id/);
  assert.match(documents, /file\.status !== 'APPROVED'/);
  assert.match(documents, /REVIEW_DOWNLOAD_STUDENT_DOCUMENT/);
  assert.match(documents, /if \(req\.user\.role === 'STUDENT'\)/);
  assert.match(documents, /req\.user\.role !== 'PARENT' \|\| req\.user\.schoolId !== schoolId/);
  assert.match(documents, /roleCan\(req\.user\.role, 'documents:people'\).*roster access/);
  assert.match(studentHub, /isPortalViewer \? \{ status: 'APPROVED' \} : \{\}/);
  assert.match(studentHub, /documentFiles, discipline/);
  assert.match(app, /disableOfflineQueue&&\['POST','PATCH','PUT','DELETE'\]/);
  assert.match(app, /active==='documents'\?<DocumentsWorkbench/);
  assert.match(app, /'imports','documents'/);
  assert.match(workbench, /Upload to review queue/);
  assert.match(workbench, /student or staff document/);
  assert.match(workbench, /Approve/);
  assert.match(workbench, /Preview/);
  assert.match(parentPortal, /Approved documents linked to/);
  assert.match(parentPortal, /studentDocuments\.length/);
});
