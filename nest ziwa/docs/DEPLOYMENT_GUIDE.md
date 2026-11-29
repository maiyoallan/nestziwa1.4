# Deployment Guide

Production deployment is not approved. Use this guide only after final readiness gates pass.

## 1. Prepare infrastructure

Provision HTTPS hosting and managed PostgreSQL. Keep database access restricted to the backend.

## 2. Configure environment

Use `PRODUCTION_ENVIRONMENT_TEMPLATE.md` as the variable list. Never commit secrets.

## 3. Back up

Create and verify an encrypted backup of the existing database.
For the existing Docker development database:

```powershell
cd nest-ziwa-school-management
npm run backup
npm run restore:test -- "<backup.dump>"
```

## 4. Apply migrations

Test on a disposable database clone first:

```powershell
cd nest-ziwa-school-management/server
npm run prisma:generate
npm run migrate:deploy
npm run check
```

## 5. Start backend

```powershell
cd nest-ziwa-school-management/server
npm run start
```

## 6. Build frontend

```powershell
cd nest-ziwa-school-management
npm run build
```

Deploy the `client/dist` output to approved static hosting.

## 7. Verify

- `/api/health`
- login and refresh
- logout revocation
- role/privacy tests
- cross-school tests
- finance totals
- backup restoration
- migration status

Do not seed development credentials in production.
