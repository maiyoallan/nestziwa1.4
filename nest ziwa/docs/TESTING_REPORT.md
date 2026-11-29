# Testing Report

**Report date:** 2026-11-28

## Passed

| Check | Result | Evidence |
|---|---|---|
| Backend JavaScript syntax | PASS | `npm --prefix server run check` |
| Prisma schema validation | PASS | Prisma validates before generation |
| Prisma client generation | PASS | Generated Prisma 6.19.3 client |
| Frontend production build | PASS | Vite build completed |
| Name matching unit tests | PASS | 5 focused name/admission matching tests |
| Diff whitespace check | PASS | `git diff --check` |

## Blocked

| Check | Result | Blocker |
|---|---|---|
| Full isolated API/database suite | BLOCKED | Docker/PostgreSQL at 127.0.0.1:5433 unavailable |
| Live migration execution | BLOCKED | No reachable PostgreSQL |
| Login/session integration tests | NOT TESTED | Requires migrated isolated database |
| MFA login test | NOT TESTED | Requires isolated database and authenticator fixture |
| Soft-delete/restore test | NOT TESTED | Requires isolated database |
| Draft save/restore test | NOT TESTED | Requires isolated database |

Run after PostgreSQL is available:

```powershell
cd nest-ziwa-school-management
npm run test:all
npm run build:check
```
