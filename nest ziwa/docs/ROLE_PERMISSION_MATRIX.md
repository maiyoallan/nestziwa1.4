# Role and Permission Matrix

Owner and role scopes are also represented centrally in `server/src/config/permissions.js`.

| Role | School access | Key permissions |
|---|---|---|
| SYSTEM_OWNER | All modules and configuration | All actions, including owner-only administration |
| SYSTEM_ADMIN | Assigned school/system | User, settings, audit, records, finance and imports |
| HEADTEACHER | School operations | Create/edit/approve records; finance approval; audit view |
| DEPUTY_HEADTEACHER | School operations | Records and import review; finance approval |
| BURSAR | Finance | Full finance and import edit/merge; record edit/view |
| ADMISSIONS | Admissions | Student, guardian and document records |
| TEACHER | Assigned classes | Attendance, examinations, timetable |
| EXAM_OFFICER | Examinations | Assessments, marks, report cards |
| HR_OFFICER | Human resources | Staff and attendance records; payroll |
| STOREKEEPER | Stores/procurement | Inventory and purchasing |
| TRANSPORT_MANAGER | Transport | Vehicles, routes and assignments |
| DRIVER | Assigned transport only | View-assigned transport information |
| PARENT | Linked children only | Own parent portal and child information |
| STUDENT | Own linked record only | Own profile, results, attendance and notices |
| DIRECTOR | Linked schools | School reports, linked ledgers, audit and import view |

Backend routes must also enforce data scope. Frontend navigation is not authorization.
