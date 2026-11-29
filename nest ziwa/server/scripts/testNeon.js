import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import '../src/loadEnv.js';

const databaseUrl = process.env.DATABASE_URL_UNPOOLED;
if (!databaseUrl) {
  throw new Error('DATABASE_URL_UNPOOLED is required. Run `neon deploy` to pull Neon environment variables first.');
}

const hostname = new URL(databaseUrl).hostname;
if (hostname.includes('-pooler')) {
  throw new Error('The Neon integration suite requires DATABASE_URL_UNPOOLED, not the pooled application URL.');
}

const pooledDatabaseUrl = process.env.DATABASE_URL;
const useDirectAppUrl = process.env.TEST_NEON_DIRECT_APP === '1';
if (!useDirectAppUrl && (!pooledDatabaseUrl || !new URL(pooledDatabaseUrl).hostname.includes('-pooler'))) {
  throw new Error('DATABASE_URL must be Neon’s pooled connection string for app traffic.');
}
const appDatabaseUrl = useDirectAppUrl ? databaseUrl : pooledDatabaseUrl;

const serverDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
process.stdout.write(`Running integration tests against Neon using a disposable schema and the ${useDirectAppUrl ? 'direct' : 'pooled'} app URL.\n`);
const result = spawnSync(process.execPath, ['--test', ...process.argv.slice(2), 'tests/all.test.js'], {
  cwd: serverDir,
  env: {
    ...process.env,
    TEST_DATABASE_URL: databaseUrl,
    TEST_APP_DATABASE_URL: appDatabaseUrl,
    TEST_SUITE_TIMEOUT_MS: '1200000'
  },
  stdio: 'inherit'
});

if (result.error) {
  process.stderr.write(`${result.error.message}\n`);
  process.exitCode = 1;
} else {
  process.exitCode = result.status ?? 1;
}
