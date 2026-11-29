import { prisma } from '../db.js';

/**
 * Resolve the authenticated user's assigned school. Ordinary accounts must be
 * explicitly assigned; silently falling back to a default school can expose
 * another school's data.
 */
export async function resolveUserSchoolId(user) {
  if (user?.role === 'DIRECTOR') {
    throw Object.assign(new Error('A director must select one of their linked schools before creating school records.'), { status: 400 });
  }
  if (!user?.schoolId) {
    throw Object.assign(new Error('Your account is not assigned to a school. Contact the system administrator.'), { status: 403 });
  }
  const school = await prisma.school.findFirst({ where: { id: user.schoolId, isActive: true }, select: { id: true } });
  if (!school) {
    throw Object.assign(new Error('Your assigned school is unavailable or inactive.'), { status: 403 });
  }
  return school.id;
}

/**
 * Scope ModuleRecord reads and writes to the user's school. Directors are
 * constrained to their explicit SchoolLink relationships; this helper does
 * not grant global director access.
 */
export async function moduleSchoolWhere(user, extra = {}) {
  if (user?.role === 'DIRECTOR') {
    const links = await prisma.schoolLink.findMany({ where: { directorId: user.id }, select: { schoolId: true } });
    const schoolIds = links.map(link => link.schoolId);
    return { AND: [extra, { schoolId: { in: schoolIds } }] };
  }
  const schoolId = await resolveUserSchoolId(user);
  return { ...extra, schoolId };
}
