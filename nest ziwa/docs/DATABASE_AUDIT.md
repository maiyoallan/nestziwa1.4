# Database Audit

**Audit date:** 2026-11-28
**Provider:** PostgreSQL through Prisma
**Schema:** 45 models, 3 enums

## Persistence model

The application uses a mix of dedicated relational models and JSON-backed `ModuleRecord` rows:

- Dedicated: users, students legacy model, guardians, staff, classes, attendance, fee structures, assessments/results, accounting, payments, bank reconciliation, transport, salaries, assets, audit logs, and Excel imports.
- JSON-backed: flexible generic operational modules in `ModuleRecord`.

## Migration state

Eight migration directories are present, from initial schema through accounting, salary, and Excel import additions. The new Excel migration creates `ImportBatch`, `ImportRow`, and `ImportForward` with relational audit-friendly references.

## Safeguards

- Prisma client is generated.
- Prisma schema validation passes.
- Migrations are committed.
- Financial journal entries use transactions and reversal patterns.
- Import batch and row creation use transactions.
- Important journal, payment, and import relationships use Restrict/SetNull/Cascade appropriately.

## Gaps

- No owner role or permission tables.
- No refresh-session/revocation tables.
- No MFA secret/recovery-table model.
- No system-wide form draft model.
- No system-wide soft-delete fields or restore history.
- No dedicated record-change-version model for generic `ModuleRecord`.
- No backup metadata or restoration-test model.
- No system-health snapshot model.
- No database migration status dashboard.
- Local database on Docker port 5433 could not be reached during the audit.
- Persistence after application restart is NOT TESTED.

## Required database work

1. Add owner role and role/permission/granular assignment models.
2. Add refresh sessions, MFA methods, recovery codes, login attempts, and account locks.
3. Add generic record history and soft-delete/restoration fields.
4. Add draft/sync/conflict models.
5. Add backup and health status records.
6. Create migrations before changes.
7. Back up the live database and verify restore before any production migration.
