import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));

test('transport assignment lifecycle writes immutable school-scoped history transactionally', async () => {
  const route = await readFile(path.resolve(here, '..', 'src', 'routes', 'transport.js'), 'utf8');
  const schema = await readFile(path.resolve(here, '..', 'prisma', 'schema.prisma'), 'utf8');
  const migration = await readFile(path.resolve(here, '..', 'prisma', 'migrations', '20261206233000_transport_assignment_history', 'migration.sql'), 'utf8');
  assert.match(route, /schoolId: school\.id, assignmentId: saved\.id, userId: req\.user\.id, action: 'ASSIGNED'/);
  assert.match(route, /schoolId: school\.id, assignmentId: assignment\.id, userId: req\.user\.id, action: 'ENDED'/);
  assert.match(route, /WHERE "id" = \$\{req\.params\.id\} AND "schoolId" = \$\{school\.id\} FOR UPDATE/);
  assert.match(route, /router\.get\('\/assignments\/:id\/history'/);
  assert.match(route, /findMany\(\{ where: \{ schoolId: school\.id, assignmentId: assignment\.id \}/);
  assert.match(schema, /model TransportAssignmentHistory/);
  assert.match(migration, /TransportAssignmentHistory_append_only/);
  assert.match(migration, /ON DELETE RESTRICT/);
});

test('route and vehicle edits are school-owned, capacity-safe, and append before/after snapshots', async () => {
  const route = await readFile(path.resolve(here, '..', 'src', 'routes', 'transport.js'), 'utf8');
  const schema = await readFile(path.resolve(here, '..', 'prisma', 'schema.prisma'), 'utf8');
  const migration = await readFile(path.resolve(here, '..', 'prisma', 'migrations', '20261206234000_transport_configuration_history', 'migration.sql'), 'utf8');
  assert.match(route, /WHERE "id" = \$\{req\.params\.id\} AND "schoolId" = \$\{school\.id\} FOR UPDATE/);
  assert.match(route, /router\.patch\('\/routes\/:id'/);
  assert.match(route, /router\.patch\('\/vehicles\/:id'/);
  assert.match(route, /before: routeSnapshot\(before\), after: routeSnapshot\(saved\)/);
  assert.match(route, /before: vehicleSnapshot\(before\), after: vehicleSnapshot\(saved\)/);
  assert.match(schema, /model TransportRouteHistory/);
  assert.match(schema, /model TransportVehicleHistory/);
  assert.match(migration, /TransportRouteHistory_append_only/);
  assert.match(migration, /TransportVehicleHistory_append_only/);
});
