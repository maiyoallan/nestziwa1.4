import './loadEnv.js';
import { PrismaClient } from '@prisma/client';

// Neon adds network round trips to multi-step writes; allow those transactions
// more time while retaining Prisma's existing defaults on local databases.
const neonTransactionOptions = process.env.NEON_BRANCH
  ? { transactionOptions: { maxWait: 10_000, timeout: 30_000 } }
  : {};

export const prisma = new PrismaClient(neonTransactionOptions);
