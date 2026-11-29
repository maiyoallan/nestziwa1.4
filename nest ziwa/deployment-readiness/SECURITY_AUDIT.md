# Security Audit — Current Work Copy

## Remediated in this batch
- Removed default-school fallback from the shared ModuleRecord scope helper.
- Added director SchoolLink restrictions to helper-generated ModuleRecord queries.
- Scoped payment gateway parent, student and balance reads to the authenticated school.
- Scoped staged payment student lookup and payment ModuleRecord creation.
- Scoped bank webhook student and fee/payment matching to the webhook's active school.

## Still open — deployment blockers
- Unscoped ModuleRecord access in accounting, payment, transport, salary, offline assistant, records, newsletters and report-card routes.
- Models without consistent school ownership and cross-school relational constraints.
- School-scoped notification and audit-log design.
- Bank webhook provider-native signature, replay and idempotency verification.
- Complete review of public endpoints and callback contracts.
- MFA recovery codes and full recovery tests.
- Production cookie/CSRF design and browser token storage review.
- Upload malware scanning or an approved quarantine process.
- Secret rotation and production environment review.
- Off-site encrypted backup schedule and tested retention/restore procedure.

Do not deploy to production until every critical/high item is closed and independently tested.
