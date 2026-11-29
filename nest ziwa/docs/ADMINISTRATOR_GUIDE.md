# Administrator Guide

## Initial setup

Set an explicit production database, CORS origin and JWT secret. Do not use the development seed administrator password in production. Create accounts through the user management interface or approved seed workflow.

## Critical operations

- Archive instead of deleting important records.
- Reverse posted financial journals; do not alter posted history.
- Review ambiguous student matches before merging imports.
- Restrict owner and MFA administration to approved personnel.
- Rotate refresh credentials and passwords after suspected account compromise.

## Health and recovery

Monitor `/api/health`, provider statuses, failed login records, database availability and migration state. Configure provider credentials and backups externally. Test database restoration before production use.
