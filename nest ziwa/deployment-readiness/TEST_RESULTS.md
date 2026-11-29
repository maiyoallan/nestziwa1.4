# Test Results

| Test | Result | Notes |
|---|---|---|
| Backend JavaScript syntax | PASS | 32 source files checked with `node --check` |
| Import name matching | PASS | 5 tests |
| Permission unit tests | PASS | 4 tests |
| New school isolation static tests | PASS | 6 tests |
| Combined selected test run | PASS | 15 passed, 0 failed |
| Full backend suite | BLOCKED | `dotenv` dependency missing; npm install timed out |
| Frontend production build | NOT RUN | Frontend dependencies unavailable |
| Prisma validate/generate | NOT RUN | Prisma CLI/client unavailable |
| Database integration | NOT RUN | No disposable PostgreSQL test database |
| Browser end-to-end | NOT RUN | Playwright suite not executed |
| Live payment provider tests | NOT RUN | Provider sandbox credentials/environment unavailable |

A static source test is not a substitute for database-backed cross-tenant tests.
