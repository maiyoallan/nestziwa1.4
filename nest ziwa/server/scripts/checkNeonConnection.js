import '../src/loadEnv.js';
import { PrismaClient } from '@prisma/client';

const pooledSchemaProbe = process.env.DATABASE_URL ? new URL(process.env.DATABASE_URL) : null;
pooledSchemaProbe?.searchParams.set('schema', 'public');
const endpoints = [
  ['runtime PrismaClient using DATABASE_URL', null],
  ['pooled application URL', process.env.DATABASE_URL],
  ['pooled application URL with Prisma schema parameter', pooledSchemaProbe?.toString()],
  ['direct migration URL', process.env.DATABASE_URL_UNPOOLED]
];

let failed = false;
for (const [label, url] of endpoints) {
  if (url === undefined) {
    console.error(`${label}: missing environment variable`);
    failed = true;
    continue;
  }

  const effectiveUrl = url || process.env.DATABASE_URL;
  if (!effectiveUrl) {
    console.error(`${label}: missing DATABASE_URL`);
    failed = true;
    continue;
  }
  const prisma = new PrismaClient({
    ...(url ? { datasources: { db: { url } } } : {}),
    ...(process.env.NEON_BRANCH ? { transactionOptions: { maxWait: 10_000, timeout: 30_000 } } : {})
  });
  const started = Date.now();
  const hostname = new URL(effectiveUrl).hostname;
  try {
    await prisma.$queryRaw`SELECT 1`;
    console.log(`${label} (${hostname}): connected (${Date.now() - started} ms)`);
  } catch (error) {
    failed = true;
    console.error(`${label} (${hostname}): failed (${error.code || 'unknown'}): ${error.message}`);
  } finally {
    await prisma.$disconnect().catch(() => {});
  }
}

const { prisma: serverPrisma } = await import('../src/db.js');
const serverStarted = Date.now();
try {
  await serverPrisma.$queryRaw`SELECT 1`;
  console.log(`server db.js Prisma client (${new URL(process.env.DATABASE_URL).hostname}): connected (${Date.now() - serverStarted} ms)`);
} catch (error) {
  failed = true;
  console.error(`server db.js Prisma client: failed (${error.code || 'unknown'}): ${error.message}`);
} finally {
  await serverPrisma.$disconnect().catch(() => {});
}

if (failed) process.exitCode = 1;
