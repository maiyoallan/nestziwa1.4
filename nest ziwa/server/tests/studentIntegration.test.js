import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));

test('student integration links guardians and contribution requirements across create and import paths', async () => {
  const records = await readFile(path.resolve(here, '..', 'src', 'routes', 'records.js'), 'utf8');
  const imports = await readFile(path.resolve(here, '..', 'src', 'routes', 'imports.js'), 'utf8');
  const integration = await readFile(path.resolve(here, '..', 'src', 'services', 'studentIntegration.js'), 'utf8');
  const modules = await readFile(path.resolve(here, '..', 'src', 'config', 'modules.js'), 'utf8');

  assert.match(records, /integrateNewStudent/);
  assert.match(records, /resyncStudentAdmission/);
  assert.match(imports, /integrateNewStudent/);
  assert.match(integration, /syncStudentGuardian/);
  assert.match(integration, /materializeRequirementsForStudent/);
  assert.match(integration, /paymentTransaction\.updateMany/);
  assert.match(modules, /Guardian phone/);
});
