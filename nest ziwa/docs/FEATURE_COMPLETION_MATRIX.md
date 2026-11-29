# Feature Completion Matrix

Status values follow the master instruction.

| Feature | Status | Evidence / remaining work |
|---|---|---|
| React/Vite application shell | Complete and tested | Frontend production build passes. |
| Express API and health endpoint | Complete and tested | Health route exists; live database health requires running PostgreSQL. |
| JWT authentication | Implemented but not fully tested | Login/me/logout/change-password exist. Refresh rotation and MFA missing. |
| Module role permissions | Implemented but not fully tested | Backend role checks exist but granular permissions and owner role are missing. |
| User management | Implemented but not fully tested | System administrator can create staff accounts; profiles and permissions remain incomplete. |
| Student register | Implemented but not fully tested | JSON-backed module records, photos, bulk Excel, login linking and balances exist. |
| Parents/guardians | Implemented but not fully tested | Guardian records and parent child hub exist; dedicated profile/auth verification incomplete. |
| Academics/examinations | Implemented but not fully tested | Assessments/results, mark lists and report cards exist. |
| Attendance | Implemented but not fully tested | Generic attendance records exist; bulk correction/audit workflow incomplete. |
| Fees and balances | Implemented but not fully tested | Fee records, accounting and balance calculations exist. |
| Payments | Implemented but not fully tested | Staging, verification, reversals and in-kind are present; live provider adapters are not. |
| Accounting | Implemented but not fully tested | Journals, periods, reversals, reports and cashbooks exist. |
| Transport | Implemented but not fully tested | Routes, vehicles and assignments exist. |
| Salary runs | Implemented but not fully tested | Sandbox only; live providers missing. |
| HR and staff | Implemented but not fully tested | Generic staff records and login accounts exist; payroll/HR approval workflows are incomplete. |
| Inventory/procurement | Implemented but not fully tested | Generic module records exist; dedicated stock movements/audit remain incomplete. |
| Newsletters/report cards | Implemented but not fully tested | Editing, persistence and export/email hooks exist; SMTP external configuration is required. |
| Excel import workflow | Implemented but not fully tested | Original preview, all-sheet parsing, matching, archive, grid, forwarding and RBAC exist. Database integration suite pending. |
| Historical year storage | Implemented but not fully tested | Import batches are year/term tagged and merged rows are archived. |
| Audit trail | Partially implemented | AuditLog exists; important generic record diffs and immutable audit controls remain incomplete. |
| Soft delete/restore | Missing | No system-wide deletedAt/restoration workflow. |
| Autosave/drafts | Missing | Newsletter/report-card drafts exist only in selected workflows, not system-wide. |
| Offline synchronization | Missing | Assistant offline fallback exists; record synchronization and conflict resolution do not. |
| Backup dashboard | Missing | Docker/Neon backup capability is external, with no application health view. |
| System owner role | Missing | SYSTEM_ADMIN is not owner/elevation-separated. |
| MFA | Missing | No TOTP/WebAuthn implementation. |
| Data protection dashboard | Missing | No database, backups, failed login, autosave, or storage monitoring view. |
| Live payment integrations | Requires external configuration | Mock sandbox only. |
| Live SMS/WhatsApp | Requires external configuration | WhatsApp links/settings exist; no gateway sending. |
| SMTP | Requires external configuration | Server checks environment variables before sending. |
| Production deployment | Blocked | Database/testing, secrets, HTTPS, backups and legal/operational review remain. |
