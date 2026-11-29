# Final Project Audit

**Audit date:** 2026-11-28
**Branch:** `audit-phase-20261128`
**Stack:** React 18 / Vite 6, Express 4, PostgreSQL / Prisma 6.19.3

## Architecture

The application uses a React/Vite client and Express API. Flexible records use `ModuleRecord`; admissions, attendance, finance, accounting, payments, transport and salary operations use a mix of dedicated and JSON-backed models. PostgreSQL is the system of record.

## Working areas verified

- Frontend production build.
- Prisma schema validation and client generation.
- JWT authentication, refresh sessions, logout revocation and MFA routes.
- Account lockout, login attempt and password reset foundations.
- Owner and missing role enum values.
- Central permission definitions.
- Record archival, restore and history.
- Excel import, preview, matching, merging and forwarding.
- Accounting, payment, transport and reporting source code.

## Known gaps

- Database-backed integration suite passes with local PostgreSQL and isolated schemas.
- Complete school isolation is not implemented for every dedicated model.
- Offline synchronization is implemented as a mutation queue with reconnection sync, but real disconnected-device testing is not complete.
- Live payment, SMS and WhatsApp providers are stubs or require credentials.
- MFA enrollment UI and recovery codes are incomplete.
- Automated off-host backup scheduling and retention are not configured; manual Docker/host backup and restoration passed.
- Live malware scanning infrastructure is not connected.
- Complete browser/E2E workflow automation is not implemented.
- No browser/E2E run has been completed in this environment.
