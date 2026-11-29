# Roles and module access (initial policy)

| Role | Intended access |
|---|---|
| SYSTEM_ADMIN | All modules, users, settings and audit logs; read-only Excel import review and forwarding |
| HEADTEACHER | School overview, students, academics, attendance, staff, reports, announcements; read-only Excel import review and forwarding |
| BURSAR | Fees, invoices, payments, expenses, finance reports; full Excel import editing, match confirmation, and merge |
| TEACHER | Assigned classes, attendance, assessments, results, announcements |
| ADMISSIONS | Applicants, student registration, guardians and enrolments |
| STOREKEEPER | Inventory, suppliers and purchases |
| TRANSPORT_MANAGER | Vehicles, routes, transport records |
| DRIVER | Assigned vehicle/route information only (dedicated assignment workflow still to be added) |
| PARENT | Own linked learner records, balances, attendance and results (portal linking workflow still to be completed) |
| STUDENT | Own profile, timetable, attendance and results (self-service scoping still to be completed) |

The API currently enforces module-level role permissions. Before production, add row-level scoping so parents, students, teachers and drivers can only access records specifically linked to them. Do not expose the API publicly until this is implemented and tested.

## Financial Excel imports

The Excel Imports & Review module is limited to SYSTEM_ADMIN, HEADTEACHER, and BURSAR accounts. Administrators can inspect the preserved workbook, review match candidates, download the original, and forward a batch; their API access is read-only. Bursars can upload, edit imported cells, confirm ambiguous matches, and merge rows. Imports retain original workbook bytes and sheet layouts. Merged fee and balance rows are stored as year- and term-tagged fee records; student rows from historical years do not overwrite the current student profile. Unmatched rows remain available in the online grid. Every edit, merge, and forward action is audited.
