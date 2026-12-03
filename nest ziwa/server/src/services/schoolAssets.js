import { prisma } from '../db.js';

export function schoolAssetKey(schoolId, name) {
  return `school:${schoolId}:${name}`;
}

export async function resolveAssetSchoolId(user, requestedSchoolId = '') {
  let schoolId = String(requestedSchoolId || '');

  if (user.role === 'DIRECTOR') {
    const links = await prisma.schoolLink.findMany({
      where: { directorId: user.id },
      select: { schoolId: true }
    });
    if (!schoolId && links.length === 1) schoolId = links[0].schoolId;
    if (!schoolId) throw Object.assign(new Error('Choose a linked school first.'), { status: 400 });
    if (!links.some(link => link.schoolId === schoolId)) {
      throw Object.assign(new Error('You can only access schools linked to your director account.'), { status: 403 });
    }
  } else if (user.role === 'SYSTEM_OWNER' && !user.schoolId) {
    const school = await prisma.school.findFirst({
      where: { isActive: true },
      orderBy: { createdAt: 'asc' },
      select: { id: true }
    });
    schoolId = school?.id || '';
  } else {
    if (schoolId && schoolId !== user.schoolId) {
      throw Object.assign(new Error('You can only access assets for your assigned school.'), { status: 403 });
    }
    schoolId = user.schoolId || '';
  }

  if (!schoolId) throw Object.assign(new Error('Your account is not assigned to an active school.'), { status: 403 });
  const school = await prisma.school.findFirst({
    where: { id: schoolId, isActive: true },
    select: { id: true }
  });
  if (!school) throw Object.assign(new Error('Your assigned school is unavailable or inactive.'), { status: 403 });
  return school.id;
}
