# Test Results

**Last checked:** 2026-12-03
**Overall status:** NOT READY — the database-backed integration suite and the reported password-reset replay failure remain unresolved.

## Verified in this workspace

| Check | Result | Details |
|---|---|---|
| Frontend production build | PASS | `npm run build:check` completed the Vite production build. |
| Backend syntax | PASS | The backend check passed for 45 JavaScript files. |
| Prisma schema validation | PASS | The schema loaded and validated successfully. |
| Focused account-provisioning integration test | BLOCKED | Selecting the top-level integration test reached setup, which stopped because `TEST_DATABASE_URL` and `server/.env` are unavailable here. |
| Full automated suite | BLOCKED | `npm run test:all`: 17 tests passed; the integration test failed in its setup hook because no test database URL is configured. The account-provisioning body did not run. |
| `git diff --check` | PASS | No whitespace errors; Git emitted only line-ending conversion warnings. |

## Reported but not reproduced

The user reports a full integration run with 27 passes and 2 failures, including a replayed password-reset token returning HTTP 404 instead of 400. The exact response body and runtime handler have not been captured in this workspace.

Static inspection found that:

- The test helper builds the `/api/auth/password-reset/confirm` URL and preserves the HTTP status, but discards a non-JSON response body.
- `/api/auth` is mounted in the API server.
- `completeAccountToken()` returns HTTP 400 when the token is used, expired, malformed, missing, or invalid.

These facts do not establish which runtime handler produced the reported 404. Do not treat the replay issue as fixed until it is reproduced and the response body/request path are inspected.

## Not run

- Database-backed integration tests against the isolated `nestziwa_test` database.
- Browser end-to-end workflows.
- Live email, payment-provider, SMS, or AI provider tests.
- Staging or production deployment verification.

No database was connected, no migration was applied, and no deployment was performed during this check.
