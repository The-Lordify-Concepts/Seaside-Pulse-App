// PULSE - profile photo keys and image checks shared by the API and the browser
export type AvatarKind = 'student' | 'parent' | 'teacher' | 'admin';

export const AVATAR_MAX_BYTES = 200 * 1024;

export const isAvatarKey = (k: string): boolean => /^(student|parent|teacher|admin):[A-Za-z0-9_-]{1,80}$/.test(k);

interface KeyUser {
  id: string;
  role: string;
  linkedEntities?: { studentId?: string; parentId?: string; teacherId?: string };
}

/** The photo slot that belongs to a signed-in person (students use their student record). */
export const avatarKeyForUser = (u: KeyUser | null | undefined): string | null => {
  if (!u) return null;
  const le = u.linkedEntities || {};
  if (u.role === 'student') return le.studentId ? `student:${le.studentId}` : null;
  if (u.role === 'parent') return le.parentId ? `parent:${le.parentId}` : null;
  if (u.role === 'teacher') return le.teacherId ? `teacher:${le.teacherId}` : null;
  if (u.role === 'admin' || u.role === 'section_admin' || u.role === 'executive') return `admin:${u.id}`;
  return null;
};

/** Only real JPEG, PNG or WebP files are accepted (never SVG, which can carry scripts). */
export const sniffImage = (b: Uint8Array): 'image/jpeg' | 'image/png' | 'image/webp' | null => {
  if (b.length > 12 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.length > 12 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'image/png';
  if (b.length > 12 && b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return 'image/webp';
  return null;
};
