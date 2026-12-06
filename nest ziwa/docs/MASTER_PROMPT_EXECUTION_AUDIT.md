# Master Prompt Execution Audit

**Audit date:** 2026-12-06  
**Branch:** `codex/full-implementation-2026-12-06`  
**Scope:** Source and schema review against the supplied Nest Ziwa v1.4 master development prompt.  
**Production status:** No deployment, production configuration change, or production database operation was performed.

This report records the current source state and distinguishes implemented source workflows from features verified end to end. A page, route, schema model, or green frontend build alone is not evidence that a complete operational workflow exists.

## Existing architecture and working areas

- React 18/Vite frontend, Express API, PostgreSQL/Prisma persistence.
- Authentication uses bcrypt password hashes, access sessions, rotating refresh sessions, account lockout, TOTP MFA, one-time hashed recovery codes, and time-limited account-link/password-reset tokens. Administrators can rate-limited reset another staff member's MFA enrollment, with session revocation and audit logging. Database-backed recovery replay/race tests are still pending.
- Generic `ModuleRecord` supports school-owned registers, record history, archival/restore, drafts, student photos, and Excel import/review/forward workflows.
- Student admission-number suggestions and imports check for collisions within the selected school.
- Student and parent portals, guardian links, payment prompts, fee/payment summaries, in-kind pledges/movements, academic result records, and transport assignments exist in source.
- Accounting has school ledgers, journal posting/reversals, budgets, periods, bank transaction review, and legacy payment staging.
- Salary batches, report-card/newsletter drafting, ID-card generation, file/image exports, PWA offline mutation queue, PWA installation, and service-worker retirement logic exist in source.
- School isolation fixes are committed in `26bfa34` and `52a70c7`; attendance/profile/admissions, stock ledger, and MFA recovery phases are recorded in `8789f11`, `24e2473`, `ce4c2ab`, `29c310a`, `6f805cb`, `6a6299e`, `2abdeb5`, `f020a36`, and `643d788`.

## Requirement-by-requirement findings

| Master prompt area | Current finding | Status |
|---|---|---|
| Central student profile | `ModuleRecord` is the operational student identity. The profile joins guardians, results, finance, transport, and contribution data by admission number or student record ID. Attendance, linked document/discipline views, and class/record history are being added. The older normalized `Student`, `Guardian`, `Invoice`, and `ExamResult` models are separate and are not the source used by current routes. | PARTIAL |
| Student picture security | Photos are stored in `StudentPhoto`, validated/processed, and served through authenticated student-scoped routes. Teacher image access is now assignment-scoped; teacher upload is denied. | IMPLEMENTED IN SOURCE; DB integration not run |
| Student type and admission classifications | Admission numbers can be generated and checked for duplicates. Student admissions now accept validated residence type, transport status, and combinable funding categories. Existing rows remain valid with these optional fields absent. Fee rules are deliberately not inferred from these classifications and remain a separate incomplete workflow. | PARTIAL; classifications implemented |
| School section/class/stream | Static defaults include Senior School Grades 10–12. When a school maintains its classes register, active class/section/stream entries now populate student admission controls; inactive entries stop being offered. Class writes validate section/grade rules and serialize duplicate checks per school. Existing unchanged legacy assignments remain editable. The register is still JSON-backed (so direct database writes bypass the application uniqueness guard), and promotion history remains generic record history. | PARTIAL |
| Multi-school administration | `School`, `SchoolLink`, `schoolId` filters, and Director workspaces exist. Recent route work scopes accounting, student hub, imports, salary, notifications, audit, and transport. New transport routes now belong to a school; pre-existing unowned routes remain available as legacy shared routes because their ownership cannot be safely inferred from vehicles that may span schools. Dedicated legacy `Student`, `Staff`, `ClassRoom`, `Subject`, `Attendance`, `InventoryItem`, `Supplier`, `Purchase`, and `Announcement` models are not uniformly school-owned or used by current workflows. Database-wide isolation is not yet proven. | PARTIAL / HIGH RISK UNTIL DB TEST |
| Student financial and transport integration | Payment verification, accounting journals, student balance summaries, in-kind movements, and school-scoped transport assignments exist. Fee structures, invoice allocations/shared payment splitting, complete transport payment history, and transport change history are not fully modeled as one linked ledger. | PARTIAL |
| Stores and contributions | In-kind pledges and receipts remain linked to student records. A new school-scoped stock catalog and append-only receipt/issue/adjustment ledger enforce unique school item codes/references, row-locked stock updates, non-negative balances, and audit events. Approved procurement can be received in partial deliveries, matched to a stock item, and reconciled against ordered quantity; each receipt updates the stock ledger, procurement status, record history, and audit log atomically. Verified in-kind payments also create linked stock receipts and update stock within the verification transaction. Archived items can be restored after ledger-balance reconciliation. Physical count variances are recorded and require a different authorized administrator/headteacher to approve; stale counts cannot be applied and the resulting adjustment is linked to its count. Contribution expectations/prices remain incomplete. | PARTIAL; stock/procurement/contribution/count source implemented, migrations pending |
| Form reset and duplicate submissions | Several workflows reset after a successful response and staged financial workflows use idempotency. There is no verified system-wide audit of every form. Generic JSON attendance previously had no database uniqueness rule; the new normalized attendance ledger adds one for new entries. Other generic module entries can still duplicate without module-specific constraints. | PARTIAL |
| Academic/CBC | Assessment records now support numeric or CBC framework fields, learning area/strand/sub-strand, competency evidence, and the KICD descriptor codes EE/ME/AE/BE. CBC results require a descriptor, learning area/subject, and evidence; numeric scores are range-checked. New results must identify a real student in the selected class and duplicate result keys are serialized per school. Result edits require a correction reason recorded in history. Student result views and generated report cards show CBC levels/evidence. Teacher result access remains assignment-scoped. School-specific grading/ranking policies, current subject catalog validation, bulk mark-list CBC support, and database-backed assessment tests remain incomplete. KICD's published curriculum designs use the four descriptor labels ([example](https://kicd.ac.ke/wp-content/uploads/2024/06/CRE-Grade-9-Design-Formatted-April-2024.pdf)). | PARTIAL; assessment source implemented |
| Attendance | Generic register existed without durable student foreign keys or robust duplicate prevention. A new `SchoolAttendance` model/API path binds attendance to student record and school, enforces one row per student/day, and supports edit/archive/restore. Existing generic attendance records are retained and remain readable. | IMPLEMENTED IN SOURCE; migration/DB integration pending |
| Staff and teacher records | HR is a generic register and payroll batches reference generic HR records. The normalized `Staff` model is disconnected; staff identifiers, assignments, qualifications, employment workflows, and consistent cross-module references are incomplete. | PARTIAL |
| Password reset | Hashed, expiring, single-use account tokens, generic request responses, rate limits, session revocation, and explicit mail configuration failure handling exist. A prior report records an unresolved integration-test replay 404/400 mismatch that still needs a database-backed reproduction. | SOURCE IMPLEMENTED; INTEGRATION UNVERIFIED |
| Privileged MFA recovery | MFA enrollment now issues ten random recovery codes whose SHA-256 hashes are stored; login consumes each code once under a database row lock. Users can regenerate codes with their current TOTP, and administrators can reset another user's MFA with scoped authorization, rate limits, session revocation, and audit logging. | SOURCE IMPLEMENTED; DB INTEGRATION UNVERIFIED |
| Documents/imports/exports | Excel upload preview/matching/merge/forwarding and several PDF/Word/Excel/HTML exports exist. `documents` is currently a metadata register; secure per-student file storage, versioning, previews, OCR review, antivirus quarantine, and several requested reports are missing. | PARTIAL |
| Financial accountability | Managed payment verification, journal posting/reversal, unique idempotency keys, bank review, and school-level ledgers exist. Some legacy financial ModuleRecords remain alongside dedicated payment/journal models; reconciliation and allocation edge cases need DB integration tests. | PARTIAL |
| Roles and permissions | Role/module rules and route checks exist. Teachers are now limited to assigned class/subject data for student/profile, attendance, and results. The API does not yet use one complete centralized, granular permission engine across all dedicated models. | PARTIAL |
| Notifications | Notifications now carry school ownership for new producers and are filtered by school/role. Old notifications with no determinable school remain stored but are not shown in tenant feeds. Email/SMS/WhatsApp delivery is partial or stubbed. | PARTIAL |
| Dashboards | Role dashboards and summary views exist. Coverage of every requested actual-data metric and all-school consolidated comparisons is incomplete. | PARTIAL |
| UI/usability | Responsive React UI, searchable student selector, notices, loading/error states, and PWA install experience exist. Some class options are static; pagination/sorting and accessibility need a broader audit. | PARTIAL |
| Database integrity/migrations | Additive school-ownership and attendance migrations are present; schema validation and client generation pass. Attendance migration has not been applied to a development/test database. Several older normalized models remain unused and unscoped. | PARTIAL / MIGRATION UNVERIFIED |
| Security/privacy/backups | Hashing, sessions, input validation, rate limits, private photo responses, and audit records exist. Non-privileged student views now redact health/contact fields. Audit immutability, CSRF/cookie review, malware scanning, off-host backup scheduling, and restore drills are not verified in the current environment. | PARTIAL |
| QA | Focused unit/static tests and production client build pass. Full isolated API/database integration and browser E2E workflows were not run because no disposable database is configured and Docker access is unavailable. | PARTIAL / BLOCKED ON LOCAL DB |
| External providers | Mock payment/salary workflows are not real money movement. M-Pesa/Airtel, SMS, WhatsApp sending, and live provider callbacks need provider-specific adapters, approved credentials, and sandbox testing. | NOT LIVE |

## Work completed in the current implementation pass

1. Removed cross-school reads/writes found in accounting student balances and legacy posting, student/parent hub, transport, salary staff selection, admission suggestions, teacher selection, imports, audit, and notifications.
2. Added school ownership to audit and notification records with additive migration/backfill for audit rows that can be attributed to a user's school.
3. Added class/subject-scoped teacher visibility and write checks for assigned attendance and assessments, with health/contact field redaction.
4. Added a normalized attendance ledger keyed to the existing student `ModuleRecord`, with per-student/day uniqueness, school ownership, audit entries, and archive/restore support.
5. Expanded student profile API/UI to include real linked attendance, academic, financial, transport, contribution, document, discipline, and record-history sections where source data is safely attributable.
6. Added admission form selectors and server validation for optional residence, transport, and combinable funding classifications; no existing admissions or billing amounts were rewritten.
7. Extended the supported class/section catalogue through Senior School and validated that Grades 10–12 use the Senior School section. The approved subject catalogue remains configurable by school.
8. Added single-use privileged MFA recovery codes, a recovery-code sign-in path, recovery-code regeneration, and an administrator MFA reset flow that revokes the affected user's sessions and records an audit event.
9. Connected the active school class register to student admission, added class/section/stream-aware validation, serialized duplicate class writes, and included stream in teacher assignment visibility and student class history.
10. Connected approved procurement receipt and partial receipt operations to stock movements, order status, record history, and audit events with transaction-level quantity checks.
11. Connected verified in-kind contributions to a school stock item and append-only stock receipt, linked each receipt to its in-kind movement, and updated on-hand quantity inside payment verification. Archived code collisions receive a deterministic alternate code.
12. Added school-scoped inventory archive listing and restore. Restoration locks the item, recalculates quantity from immutable movements, prevents an active same-name/unit collision, and records a reason and reconciliation figures in the audit log.
13. Added school-scoped physical counts with independent approval/rejection, stale-count detection, reviewer audit records, and one linked adjustment movement per approved variance.
14. Extended the existing school assessment register with CBC framework and evidence fields, validated EE/ME/AE/BE levels and numeric score ranges, linked new result rows to a real student/class, serialized duplicate result keys per school, and required a correction reason for assessment edits so changes are preserved in record history.
15. Updated student results and generated report cards to display CBC achievement descriptors, learning areas, strands/sub-strands, and evidence; corrected report chart initialization so reports with numeric results build successfully.
16. Added school ownership to new transport routes and restricts route lists, vehicle route selection, and student assignment route references to the active school plus legacy unowned routes. Existing routes are not reassigned because that could change ownership assumptions across schools.

## Migration requirements

- `20261206090000_school_scoped_audit_notifications`: additive nullable school fields, attribution backfill, indexes, and foreign keys. No notification rows are deleted; unassigned historic alerts remain unassigned.
- `20261206110000_school_attendance_ledger`: additive `SchoolAttendance` table, school/student/user foreign keys, archive fields, indexes, and a unique student/date constraint. Existing generic attendance rows are not deleted or rewritten.
- `20261206140000_school_stock_ledger`: additive school-owned stock item and movement tables, unique item/reference keys per school, and restrictive foreign keys. Existing generic inventory and procurement records remain intact and are not migrated or deleted.
- `20261206150000_procurement_stock_receipts`: adds an optional source procurement record link to stock movements with an index and restrictive foreign key. Existing movements and purchase records remain intact.
- `20261206160000_inkind_stock_receipts`: adds an optional unique source in-kind movement link to stock movements with a restrictive foreign key. Existing in-kind movements and stock rows remain intact.
- `20261206170000_stock_count_approval`: adds the school-owned count/review table and an optional unique source stock-count link on movements; existing stock and movement rows remain intact.
- `20261206180000_school_scoped_transport_routes`: adds nullable school ownership and an index to transport routes. Existing routes remain unowned to preserve legacy cross-school vehicle references; new routes are school-owned.
- These migrations require execution on an isolated development/test PostgreSQL database and review of generated SQL before any production deployment. No database has been modified in this work session.

## Next implementation order

1. Finish the current teacher-scope and student-profile/attendance pass; test API behavior with the isolated integration suite, including cross-school IDs, double submissions, archive/restore, and privacy redaction.
2. Improve assessment/CBC configuration and result correction/import workflows based on school-approved curriculum data.
3. Unify file/document records and staff/student identities incrementally; preserve existing JSON records and legacy data.
4. Complete permissions, upload quarantine, backup/restore evidence, and provider-specific integrations only with the required isolated infrastructure and approved credentials.
5. Run database-backed cross-school/security tests, browser workflows, and the final deployment-readiness audit. Production remains out of scope until separately approved.

## Current verification limits

- Source tests cover permission logic, school-scope regressions, inventory ledger arithmetic and scope invariants, one-time MFA recovery-code handling, dynamic class/stream validation, admission name matching, and security helpers.
- Prisma schema validation/client generation and frontend production build are available locally.
- Full database integration, migration execution, multi-device offline conflict tests, browser E2E, and live providers remain unverified.
- This audit does not certify operational readiness; it is the working completion matrix for the authorized implementation roadmap.
