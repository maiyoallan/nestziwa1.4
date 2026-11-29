# School Isolation Report

## Changes in this batch
The shared school-scope helper now rejects unassigned ordinary users, checks that assigned schools are active, and limits director record queries to `SchoolLink` school IDs. Payment gateway, manual payment and bank webhook lookups were scoped to the relevant school where reviewed. Staged payments now require a student record from the same school and attach the same school ID to the created payment record.

## Outstanding findings
Static source inspection still shows unscoped reads/writes in `offlineAssistant.js`, `payments.js`, `transport.js`, `salaryRuns.js`, `records.js`, `accounting.js`, `newsletters.js`, and `reportCards.js`. These must be reviewed endpoint by endpoint; blindly adding `schoolId` to all queries would be unsafe because some flows are director workflows or historical imports.

The schema permits `ModuleRecord.schoolId` to be null. Existing legacy rows must be safely classified and assigned before enforcing non-null ownership. No automatic data migration was run because a real database snapshot and data mapping are required.

## Required next tests
- Create two disposable schools and records with colliding admission numbers.
- Test every role against both schools using API requests.
- Verify GET, POST, PATCH, DELETE, restore, import, export, payment, webhook, reports, transport and payroll paths.
- Test director access with zero, one and multiple SchoolLink relationships.
- Verify legacy null-school records cannot be exposed to either tenant.
