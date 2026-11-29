
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const serverDir = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..'
);

const envFile = path.join(serverDir, '.env');

if (existsSync(envFile)) {
  dotenv.config({ path: envFile, override: false });
}
