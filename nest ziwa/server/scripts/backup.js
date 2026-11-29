import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import '../src/loadEnv.js';

const outputDir = process.env.BACKUP_DIR
  ? path.resolve(process.env.BACKUP_DIR)
  : path.resolve(process.cwd(), '.backups');
mkdirSync(outputDir, { recursive: true });

const urlValue = process.env.DATABASE_URL;
if (!urlValue) throw new Error('DATABASE_URL is required.');
const url = new URL(urlValue);
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const output = path.join(outputDir, `nest-ziwa-${stamp}.dump`);
const docker = spawnSync('docker', ['ps', '-q', '-f', 'name=nest-ziwa-postgres'], { encoding: 'utf8' });
let result;
if (docker.status === 0 && docker.stdout.trim()) {
  const database = decodeURIComponent(url.pathname.replace(/^\//, ''));
  const containerPath = `/tmp/nest-ziwa-${stamp}.dump`;
  result = spawnSync('docker', ['exec', 'nest-ziwa-postgres', 'pg_dump', '-U', decodeURIComponent(url.username || 'nestziwa'), '-d', database, '-Fc', '-f', containerPath], { encoding: 'utf8' });
  if (result.status === 0) {
    result = spawnSync('docker', ['cp', `nest-ziwa-postgres:${containerPath}`, output], { encoding: 'utf8' });
  }
} else {
  result = spawnSync('pg_dump', ['-Fc', '-d', urlValue, '-f', output], {
    env: { ...process.env, PGPASSWORD: decodeURIComponent(url.password || '') },
    encoding: 'utf8'
  });
}
if (result.status !== 0) {
  process.stderr.write(`${result.stdout || ''}${result.stderr || ''}`);
  process.exit(result.status || 1);
}
console.log(`Backup created: ${output}`);
