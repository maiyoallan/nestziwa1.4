# Backup and Recovery

## Current status

Manual script-backed backups are implemented for Docker and host PostgreSQL. Restoration into a separate test database is implemented. A fresh backup and restore test passed. Automated scheduling, secure external storage, retention and off-host deletion protection still require production infrastructure.

## Required recovery procedure

1. Stop new application writes or enable maintenance mode.
2. Record the migration revision and application commit.
3. Restore PostgreSQL from an encrypted provider backup or a verified `pg_dump`.
4. Apply forward migrations only after comparing migration state.
5. Start the API and verify `/api/health`.
6. Verify a small set of non-sensitive student, fee, journal and audit records.
7. Log restoration evidence and notify the owner.
8. Do not restore test data over production data.

## Required test

Create an isolated disposable database, back it up, add a test record, restore from the backup, and verify the record and migration state. The test is not complete until restoration is repeated and documented.
