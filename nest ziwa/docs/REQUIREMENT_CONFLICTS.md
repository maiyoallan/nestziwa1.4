# Requirement Conflicts

## RC-001 — Database-wide school isolation

- **Classification:** CRITICAL
- **Requirement 1:** Operate one database with multiple linked schools.
- **Requirement 2:** Existing JSON-backed records and dedicated models do not uniformly carry school ownership.
- **Origin:** Latest user deployment-model choice and master project prompt.
- **Affected:** `ModuleRecord`, `User`, `ImportBatch`, accounting, payments, transport and salary models.
- **Why it matters:** Cross-school guessed IDs could expose or modify unrelated school data.
- **Solutions:**
  1. Add `schoolId` and enforce scope on every route/model.
  2. Deploy separate databases for each school.
- **Advantages/disadvantages:** Shared database reduces infrastructure cost but requires complete scoping. Separate databases increase isolation but duplicate operations and backups.
- **Recommended:** Shared database with complete explicit school scoping.
- **Resolution:** Chosen by the user: one database, multiple linked schools.
- **Remaining action:** Complete route/model scoping and database-backed cross-school tests.

## RC-002 — MFA implementation

- **Classification:** HIGH
- **Requirement 1:** MFA for privileged accounts.
- **Requirement 2:** Existing browser login and no authenticator provisioning UI.
- **Origin:** Master prompt.
- **Affected:** `/api/auth/login`, MFA setup routes and login UI.
- **Solutions:** TOTP API/UI plus recovery codes, or WebAuthn.
- **Recommended:** TOTP plus recovery codes, then optional WebAuthn.
- **Status:** TOTP API and browser setup UI are implemented; production recovery codes and authenticator QR provisioning remain unresolved.

## RC-003 — Offline/local-network operation

- **Classification:** HIGH
- **Requirement 1:** Controlled local-network/offline workflow.
- **Requirement 2:** Current architecture is online API/database only.
- **Origin:** Master prompt.
- **Solutions:** PWA cached shell plus queued mutations/conflict resolution, or LAN-only server with no offline writes.
- **Recommended:** LAN deployment first; PWA offline writes only after conflict and security design.
- **Status:** LAN shell and an IndexedDB mutation queue, PWA service-worker shell and reconnection synchronization hook are implemented. Real internet-disconnection, second-device and conflict-resolution testing remain incomplete.

## RC-004 — Live payment integrations

- **Classification:** CRITICAL
- **Requirement 1:** Real M-Pesa/Airtel reconciliation.
- **Requirement 2:** Credentials, provider approvals and callbacks are unavailable.
- **Origin:** Master prompt and README.
- **Affected:** Gateway adapters and settlement.
- **Recommended:** Keep mock/sandbox disabled in production until provider verification and signed callbacks pass.
- **Status:** Awaiting credentials and provider approval.
