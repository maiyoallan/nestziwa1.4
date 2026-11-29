# API Documentation

All protected APIs require `Authorization: Bearer <access-token>` unless marked public.

## Authentication

- `POST /api/auth/login`
- `POST /api/auth/refresh`
- `POST /api/auth/logout`
- `GET /api/auth/me`
- `POST /api/auth/change-password`
- `POST /api/auth/password-reset/request`
- `POST /api/auth/password-reset/confirm`
- `POST /api/auth/mfa/setup`
- `POST /api/auth/mfa/enable`

Login accepts email, password and optional `mfaCode`. MFA-enabled privileged accounts require a valid six-digit TOTP code.

## Records

- `GET /api/records/:module`
- `POST /api/records/:module`
- `PATCH /api/records/:module/:id`
- `DELETE /api/records/:module/:id` — soft archive
- `POST /api/records/:module/:id/restore`
- `GET /api/records/drafts/:module`
- `PUT /api/records/drafts/:module`

Deletion is implemented as archival and retains the original record, deletion reason and history.

## Excel Imports

- `GET /api/imports`
- `GET /api/imports/students`
- `GET /api/imports/recipients`
- `POST /api/imports`
- `GET /api/imports/:id`
- `GET /api/imports/:id/original`
- `PATCH /api/imports/:id/rows/:rowId`
- `POST /api/imports/:id/rows/:rowId/merge`
- `POST /api/imports/:id/forward`

## Health

- `GET /api/health`

Health reports API/database availability without exposing credentials or records.
