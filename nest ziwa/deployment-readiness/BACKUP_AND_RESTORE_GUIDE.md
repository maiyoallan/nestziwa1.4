# Backup and Restore Guide

- Keep encrypted backups outside the application host and outside the primary database account.
- Define retention periods and access controls before production.
- Record backup timestamps, schema version and application release identifier.
- Restore into a disposable database on a schedule and verify row counts, key relationships and application connectivity.
- Never test restoration by overwriting the live database.
- Alert on missed backups and failed restore verification.

Automated off-site scheduling, retention and restore alerts have not been verified in this work copy.
