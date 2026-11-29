# Security Audit

**Audit date:** 2026-11-28
**Overall status:** NOT PRODUCTION READY

## Current safeguards

- bcrypt password hashing.
- JWT verification and active-account checks.
- Backend module-role checks.
- Must-change-password state.
- Login rate limiting on `/api/auth/login`.
- Helmet and CORS configuration.
- Zod request validation in routes.
- Central request/error handling.
- Audit log model and login/logout, create/edit/merge/forward events.
- Payment/financial operations use database transactions in critical workflows.
- Signed bank/payment callback-secret checks exist where configured.
- External AI database context is not sent by the reviewed assistant route.
- Docker and server environment secrets are excluded or marked for local configuration.

## Critical/high findings

### High: No refresh-token rotation or privileged MFA
JWT access lasts 8 hours and is not paired with refresh/revocation controls. Private privileged accounts require MFA and short-lived sessions.

### High: No owner elevation boundary
The code recognizes SYSTEM_ADMIN but not the required Owner role. Administrative privilege scope and sensitive approvals need explicit elevation separation.

### High: Generic record deletion and history are incomplete
Important JSON-backed module records do not have system-wide soft-delete, change history, or restoration fields. Financial corrections rely on separate journal reversal patterns, but not every important record has a complete history.

### High: Failed-login lockout/progressive delay is incomplete
Login uses a shared rate limit only. It does not maintain per-account lockout or progressive delay and does not expose failed-login security events.

### Medium: No granular RBAC
Module role arrays permit or deny broad actions. Fine-grained view/create/edit/delete/approve/export/print/restore/manage permissions are not modeled.

### Medium: File and image security review incomplete
Student photos validate type and size. Imported Excel files are restricted by size and parsed in the browser; server upload validation, malware scanning, and private-object-storage policy should be standardized.

### Medium: No system-wide automatic saving/draft protection
Browser work can be lost outside selected newsletter/report-card workflows.

### Medium: Backup and restore evidence absent
Docker Compose is local-only and no application backup verification or restoration test has been run.

## Permission test status

- Unauthorized module access: implemented, but limited integration evidence is available.
- Bursar spreadsheet edit/merge: implemented by API guards.
- Administrator spreadsheet read-only: implemented by API guards.
- Unauthorized spreadsheet access: implemented in route middleware.
- Owner-level access: NOT IMPLEMENTED.

## Immediate Phase 2 priorities

1. Add owner role and granular permissions.
2. Add refresh-token records and revocation.
3. Add MFA for privileged accounts.
4. Add failed-login and account-lockout records.
5. Add soft-delete and record-history structures.
6. Add secure profile-image storage controls.
7. Add audit immutability and export controls.
8. Add health/security dashboard data sources.
