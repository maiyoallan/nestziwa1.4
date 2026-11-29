import { existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import '../src/loadEnv.js';

const backup = process.argv[2];
if (!backup) throw new Error('Usage: node scripts/restoreTest.js <backup.dump>');
const backupPath = path.resolve(backup);
if (!existsSync(backupPath)) throw new Error('Backup file not found.');

const sourceUrlValue = process.env.DATABASE_URL;
if (!sourceUrlValue) throw new Error('DATABASE_URL is required.');
const sourceUrl = new URL(sourceUrlValue);
const sourceDb = decodeURIComponent(sourceUrl.pathname.replace(/^\//, ''));
const testDb = `${sourceDb}_restore_test`;
if (testDb === sourceDb) throw new Error('Restore test database must differ from the source database.');

const adminUrl = new URL(sourceUrlValue);
adminUrl.pathname = '/postgres';
const testUrl = new URL(sourceUrlValue);
testUrl.pathname = `/${testDb}`;
const password = decodeURIComponent(sourceUrl.password || '');
const env = { ...process.env, PGPASSWORD: password };

const docker = spawnSync('docker', ['ps', '-q', '-f', 'name=nest-ziwa-postgres'], { env, encoding: 'utf8' });
if (docker.status === 0 && docker.stdout.trim()) {
  const exists = spawnSync('docker', ['exec', 'nest-ziwa-postgres', 'psql', '-U', decodeURIComponent(sourceUrl.username || 'nestziwa'), '-d', 'postgres', '-tAc', `SELECT 1 FROM pg_database WHERE datname='${testDb}'`], { env, encoding: 'utf8' });
  if (exists.status !== 0) throw new Error(exists.stderr || 'Could not inspect restore-test database.');
  if (!exists.stdout.includes('1')) {
    const create = spawnSync('docker', ['exec', 'nest-ziwa-postgres', 'createdb', '-U', decodeURIComponent(sourceUrl.username || 'nestziwa'), testDb], { env, encoding: 'utf8' });
    if (create.status !== 0) throw new Error(create.stderr || 'Could not create restore-test database.');
  }
  const containerDump = '/tmp/nest-ziwa-restore-test.dump';
  const copy = spawnSync('docker', ['cp', backupPath, `nest-ziwa-postgres:${containerDump}`], { env, encoding: 'utf8' });
  if (copy.status !== 0) throw new Error(copy.stderr || 'Could not copy backup into the database container.');
  const restore = spawnSync('docker', ['exec', 'nest-ziwa-postgres', 'pg_restore', '-U', decodeURIComponent(sourceUrl.username || 'nestziwa'), '--clean', '--if-exists', '--no-owner', '-d', testDb, containerDump], { env, encoding: 'utf8' });
  if (restore.status !== 0) {
    process.stderr.write(`${restore.stdout || ''}${restore.stderr || ''}`);
    process.exit(restore.status || 1);
  }
  console.log(`Backup restored into separate database: ${testDb}`);
  process.exit(0);
}

const databaseExists = spawnSync('psql', ['-d', adminUrl.toString(), '-tAc', `SELECT 1 FROM pg_database WHERE datname='${testDb}'`], { env, encoding: 'utf8' });
if (databaseExists.status !== 0) throw new Error(databaseExists.stderr || 'Could not inspect test databases.');
if (!databaseExists.stdout.includes('1')) {
  const create = spawnSync('createdb', ['-d', adminUrl.toString(), testDb], { env, encoding: 'utf8' });
  if (create.status !== 0) throw new Error(create.stderr || 'Could not create restore-test database.');
}

const restore = spawnSync('pg_restore', ['--clean', '--if-exists', '--no-owner', '-d', testUrl.toString(), backupPath], { env, encoding: 'utf8' });
if (restore.status !== 0) {
  process.stderr.write(`${restore.stdout || ''}${restore.stderr || ''}`);
  process.exit(restore.status || 1);
}
console.log(`Backup restored into separate database: ${testDb}`);
