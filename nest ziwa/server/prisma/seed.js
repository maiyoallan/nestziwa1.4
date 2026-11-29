import '../src/loadEnv.js';
import 'dotenv/config';
import bcrypt from 'bcryptjs';
import { PrismaClient } from '@prisma/client';
const prisma = new PrismaClient();
try {
  const defaultSchool = await prisma.school.upsert({
    where: { code: 'NEST-ZIWA' },
    create: { code: 'NEST-ZIWA', name: 'Nest Ziwa Schools' },
    update: {}
  });
  const email = 'admin@nestziwa.ac.ke';
  const existing = await prisma.user.findUnique({ where: { email } });
  if (!existing) {
    const passwordHash = await bcrypt.hash('ChangeMe123!', 12);
    await prisma.user.create({
      data: { name: 'Nest Ziwa System Administrator', email, passwordHash, role: 'SYSTEM_ADMIN', schoolId: defaultSchool.id }
    });
    console.log(`Seed administrator created: ${email}`);
  } else {
    await prisma.user.update({ where: { id: existing.id }, data: { schoolId: existing.schoolId || defaultSchool.id } });
    console.log('Seed administrator already exists; school linkage verified.');
  }
  const ownerEmail = process.env.SEED_OWNER_EMAIL?.trim().toLowerCase();
  const ownerPassword = process.env.SEED_OWNER_PASSWORD;
  if (ownerEmail) {
    if (process.env.NODE_ENV === 'production') throw new Error('Owner seed accounts are not permitted in production. Create the owner through an approved administrator workflow.');
    if (!ownerPassword || ownerPassword.length < 12) throw new Error('SEED_OWNER_PASSWORD must contain at least 12 characters.');
    const existingOwner = await prisma.user.findUnique({ where: { email: ownerEmail } });
    if (!existingOwner) {
      await prisma.user.create({
        data: {
          name: 'Nest Ziwa System Owner',
          email: ownerEmail,
          passwordHash: await bcrypt.hash(ownerPassword, 12),
          role: 'SYSTEM_OWNER',
          schoolId: defaultSchool.id,
          mustChangePassword: true
        }
      });
      console.log(`Seed owner created: ${ownerEmail}`);
    } else if (existingOwner.role !== 'SYSTEM_OWNER') {
      await prisma.user.update({ where: { id: existingOwner.id }, data: { role: 'SYSTEM_OWNER', mustChangePassword: true } });
      console.log(`Existing account elevated to SYSTEM_OWNER: ${ownerEmail}`);
    }
  }
} finally {
  await prisma.$disconnect();
}
