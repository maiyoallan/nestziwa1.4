# Integration Audit

**Audit date:** 2026-11-28

## Verified integrations

| Integration | Status | Findings |
|---|---|---|
| PostgreSQL/Prisma | Implemented; database unavailable during audit | Schema and migration structure verified; live connection not tested. |
| Neon configuration | Implemented; external status unknown | Pool/direct URL scripts and environment loading exist. |
| SMTP/Nodemailer | Implemented; not configured | Newsletter/report-card routes check `SMTP_URL` and `MAIL_FROM`. |
| Groq/OpenAI-compatible assistant | Requires configuration | Server-side credentials are used; database rows are not sent externally. |
| Ollama assistant | Requires configuration | Local fallback route is optional. |
| Built-in assistant fallback | Implemented | Offline guidance and database-role-scoped behavior exist. |
| Bank webhook | Implemented; requires secret | Signed-secret mode is present; callback verification/testing requires external bank provider. |
| Excel/CSV import | Implemented; database integration pending | SheetJS client parsing and server archive/grid workflow exist. |

## Stubbed or simulated integrations

| Integration | Status | Findings |
|---|---|---|
| M-Pesa | STUB/SANDBOX | Environment variables are placeholders; no approved live adapter evidence. |
| Airtel Money | STUB/SANDBOX | Environment variables are placeholders; no approved live adapter evidence. |
| Payment gateway | MOCK SANDBOX | Mock prompt and confirmation do not move money. |
| Salary provider | MOCK SANDBOX | Sandbox confirmation is disabled in production; no live payout adapter. |
| WhatsApp | PARTIAL | Number and links exist; automated sending is not implemented. |
| SMS | NOT IMPLEMENTED | No provider adapter or templates were found. |

## Zeraki benchmark gap analysis

The repository can be assessed against published public product capabilities, but no private Zeraki access was used.

Implemented or partly implemented:
- Examination entry and report-card output.
- Attendance.
- Parent balance/child information.
- Finance receipting, in-kind, expenses and reports.
- Student and staff records.
- Transport and communications foundations.

Missing or incomplete:
- Assignments, learning materials, quizzes and learning progress.
- A complete communication/SMS gateway.
- A complete transcript/academic credential workflow.
- Live receipting provider integrations.
- Dedicated learning and analytics dashboards.

## External blockers

- Valid production/Neon or school PostgreSQL credentials.
- Approved provider credentials and callback verification.
- SMTP or WhatsApp/SMS provider credentials.
- School privacy, retention, consent and parental-notice approval.
- Backup and restore infrastructure.
