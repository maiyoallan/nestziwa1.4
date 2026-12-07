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

export async function resolveRequestSchool(req) {
  if (req.user?.role === 'DIRECTOR') {
    const requested = String(req.query?.schoolId || req.body?.schoolId || '');
    const links = await prisma.schoolLink.findMany({
      where: { directorId: req.user.id },
      include: { school: true }
    });
    const selected = requested
      ? links.find(link => link.schoolId === requested)?.school
      : links.length === 1 ? links[0].school : null;
    if (!selected) {
      throw Object.assign(new Error(requested
        ? 'You can only access schools linked to your director account.'
        : 'Choose one of your linked schools before accessing school data.'), { status: requested ? 403 : 400 });
    }
    if (!selected.isActive) throw Object.assign(new Error('The selected school is inactive.'), { status: 403 });
    return selected;
  }

  const requested = req.user?.role === 'SYSTEM_OWNER'
    ? String(req.query?.schoolId || req.body?.schoolId || req.user.schoolId || '')
    : '';
  const schoolId = requested || await resolveUserSchoolId(req.user);
  const school = await prisma.school.findFirst({ where: { id: schoolId, isActive: true } });
  if (!school) throw Object.assign(new Error('Your selected school is unavailable or inactive.'), { status: 403 });
  return school;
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
    return { ...extra, schoolId: { in: schoolIds } };
  }
  const schoolId = await resolveUserSchoolId(user);
  return { ...extra, schoolId };
}

export async function auditSchoolWhere(user) {
  if (user?.role === 'SYSTEM_OWNER') return {};
  if (user?.role === 'DIRECTOR') {
    const links = await prisma.schoolLink.findMany({ where: { directorId: user.id }, select: { schoolId: true } });
    return {
      OR: [
        { schoolId: { in: links.map(link => link.schoolId) } },
        { schoolId: null, userId: user.id }
      ]
    };
  }
  const schoolId = await resolveUserSchoolId(user);
  return { OR: [{ schoolId }, { schoolId: null, user: { schoolId } }] };
}
