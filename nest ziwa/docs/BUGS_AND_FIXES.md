# Bugs and Fixes

| Date | Severity | Finding | Fix / status |
|---|---|---|---|
| 2026-11-28 | HIGH | JWTs had no server-side revocation or refresh session | Added refresh-session records, 8-hour access JWTs, 30-day rotating refresh sessions, and logout revocation. |
| 2026-11-28 | HIGH | No owner role or missing new roles | Added SYSTEM_OWNER, DEPUTY_HEADTEACHER and HR_OFFICER enum values. |
| 2026-11-28 | HIGH | No account lockout | Added failed attempt counts, temporary lock state, login attempt records and a 10-attempt lockout. |
| 2026-11-28 | MEDIUM | Passwords only required 8 characters | Added 12-character uppercase/lowercase/number/symbol policy and password-reset confirmation. |
| 2026-11-28 | HIGH | Generic record deletion destroyed history | Changed delete behavior to archive records, retain deletion reason and add restore workflow. |
| 2026-11-28 | HIGH | Generic record updates lacked change history | Added RecordHistory creation for update, archive and restore operations. |
| 2026-11-28 | MEDIUM | No server-side draft persistence | Added record draft endpoints for owner-scoped save/resume. |
| 2026-11-28 | MEDIUM | No privileged MFA support | Added TOTP setup/enable routes and MFA-enforced privileged login. |
| 2026-11-28 | HIGH | Production startup allowed unsafe secrets | Added production startup refusal for weak JWT secrets, missing database URLs and mock payment mode. |
| 2026-11-28 | HIGH | PostgreSQL test service unavailable | NOT FIXED: Docker Desktop/database port 5433 remains unavailable in the current environment. |
| 2026-11-28 | MEDIUM | Live payment integrations were only stubs | NOT FIXED: explicitly remains sandbox/mock or awaiting provider credentials. |
