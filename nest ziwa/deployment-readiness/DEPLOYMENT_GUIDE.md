# Deployment Guide — Draft (Not Approved for Production)

1. Use a separate staging PostgreSQL database; never point test runs at school production data.
2. Install dependencies using the committed lockfiles and supported Node version.
3. Configure secrets through the hosting provider's secret manager, not committed files.
4. Configure distinct frontend origin(s), backend URL, PostgreSQL URLs, strong JWT/session secrets, payment callback secrets, mail/SMS credentials and file storage.
5. Validate Prisma schema and run reviewed migrations against a disposable database restored from a sanitized backup.
6. Run the full backend, frontend, database, security and browser test suites.
7. Verify health checks, login, permissions, two-school isolation, payment sandbox, backups and restore.
8. Only then deploy to staging. Production deployment requires a separate explicit approval and a reviewed rollback plan.

This project is not currently approved for staging or production deployment.
