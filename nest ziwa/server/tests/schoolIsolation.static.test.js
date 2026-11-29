import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const source = async relative => readFile(path.resolve(here, '..', 'src', relative), 'utf8');

test('school scope helper fails closed for unassigned users and does not use a default school', async () => {
  const code = await source('utils/schoolScope.js');
  assert.match(code, /if \(!user\?\.schoolId\)/);
  assert.match(code, /schoolLink\.findMany/);
  assert.doesNotMatch(code, /code:\s*['"]NEST-ZIWA['"]/);
});

test('payment gateway fee and payment balance reads are school-scoped', async () => {
  const code = await source('routes/paymentGateway.js');
  assert.match(code, /schoolId, module: \{ in: \['fees','payments'\] \}/);
  assert.match(code, /id: parsed\.data\.studentRecordId, module: 'students', schoolId: school\.id/);
  assert.match(code, /prompt\.schoolId !== req\.user\.schoolId/);
});

test('staged payments verify student school and create a school-owned payment record', async () => {
  const code = await source('services/paymentService.js');
  assert.match(code, /id:studentRecordId,module:'students',schoolId:school\.id,deletedAt:null/);
  assert.match(code, /module:'payments'.*schoolId:school\.id/s);
});

test('bank webhook matches only students and balances belonging to the webhook school', async () => {
  const code = await source('routes/bankWebhook.js');
  assert.match(code, /module: 'students', schoolId: school\.id/);
  assert.match(code, /module: \{ in: \['fees', 'payments'\] \}, schoolId: school\.id/);
});

test('settled gateway payments retain the prompt school on their payment record', async () => {
  const code = await source('services/paymentSettlementService.js');
  assert.match(code, /module: 'payments'.*schoolId: prompt\.schoolId/s);
});

test('manual payment endpoints resolve an assigned school instead of the default school', async () => {
  const code = await source('routes/payments.js');
  assert.match(code, /if\(!req\.user\.schoolId\)/);
  assert.doesNotMatch(code, /return ensureSchoolAndChart\(\)/);
  assert.match(code, /module:'students',schoolId:school\.id/);
});
