# Changelog

## Initial deployment-readiness remediation batch
- Created a separate work copy; original ZIP preserved.
- Excluded local environment secrets from the work copy.
- Removed default-school fallback from shared school-scope helper.
- Restricted director ModuleRecord helper queries to linked schools.
- Scoped payment gateway school, parent, student and balance access.
- Scoped staged payment student selection and payment record creation.
- Scoped bank webhook student and fee/payment matching.
- Added static regression tests for the changed protections.
- Added deployment-readiness audit documentation.
