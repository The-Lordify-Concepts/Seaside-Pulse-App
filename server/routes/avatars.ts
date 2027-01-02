import express, { Router } from 'express';
import { AVATAR_MAX_BYTES, isAvatarKey, sniffImage } from '../../shared/avatars.js';
import { readDb, withDb, type DbShape } from '../db.js';
import { withSectionClasses, type Viewer as SharedViewer } from '../../shared/privacy.js';
import { offFor } from '../../shared/access.js';
import { auditEntry, type Actor } from '../../shared/engine.js';
import { deleteAvatar, getAvatar, putAvatar } from '../avatarStore.js';
import { requireAuth, type AuthedRequest } from '../middleware/auth.js';

const router = Router();

type Viewer = { id: string; role: string; linkedEntities?: Record<string, unknown> };

const classesOf = (db: DbShape, v: Viewer): string[] => {
  if (v.role === 'section_admin') return withSectionClasses(db.classes, v as unknown as SharedViewer).linkedEntities.assignedClasses || [];
  const tid = v.linkedEntities?.teacherId as string | undefined;
  const t = tid ? db.teachers.find((x) => x.id === tid) : undefined;
  return t?.assignedClasses || (v.linkedEntities?.assignedClasses as string[] | undefined) || [];
};

const familyOf = (v: Viewer) => v.linkedEntities?.familyId as string | undefined;

/** Which family and class a photo slot belongs to (null = no such person). */
function describe(db: DbShape, key: string): { kind: string; id: string; familyId?: string; className?: string } | null {
  const [kind, id] = key.split(':');
  if (kind === 'student') {
    const s = db.students.find((x) => x.id === id);
    return s ? { kind, id, familyId: s.familyId, className: s.className } : null;
  }
  if (kind === 'parent') {
    const p = db.parents.find((x) => x.id === id);
    return p ? { kind, id, familyId: p.familyId } : null;
  }
  if (kind === 'teacher') return db.teachers.some((x) => x.id === id) ? { kind, id } : null;
  if (kind === 'admin') return db.users.some((x) => x.id === id && ['admin', 'section_admin', 'executive'].includes(x.role)) ? { kind, id } : null;
  return null;
}

/** For the audit log: whose photo was changed, and by whom. */
const photoEntry = (db: DbShape, req: AuthedRequest, key: string, action: 'CHANGE_PHOTO' | 'REMOVE_PHOTO') => {
  const d = describe(db, key);
  const list: { id: string; name: string }[] = d?.kind === 'student' ? db.students : d?.kind === 'parent' ? db.parents : d?.kind === 'teacher' ? db.teachers : db.users;
  const name = list.find((x) => x.id === d?.id)?.name || 'someone';
  return auditEntry(req.user as unknown as Actor, action, `${action === 'CHANGE_PHOTO' ? 'Changed' : 'Removed'} the photo of ${name}.`, { familyId: d?.familyId, studentId: d?.kind === 'student' ? d.id : undefined });
};

/**
 * Staff photos are visible to everyone signed in. Children's and parents' photos are visible only
 * to the family itself, the teachers of the child's class, and administrators.
 */
export function canViewAvatar(db: DbShape, v: Viewer, key: string): boolean {
  const d = describe(db, key);
  if (!d) return false;
  if (v.role === 'admin' || v.role === 'executive') return true;
  if (d.kind === 'teacher' || d.kind === 'admin') return true;
  if (d.familyId && familyOf(v) === d.familyId) return true;
  if (v.role === 'teacher' || v.role === 'section_admin') {
    const mine = classesOf(db, v);
    if (d.kind === 'student') return !!d.className && mine.includes(d.className);
    if (d.kind === 'parent') return db.students.some((s) => s.familyId === d.familyId && mine.includes(s.className));
  }
  return false;
}

export function canEditAvatar(db: DbShape, v: Viewer, key: string): boolean {
  const d = describe(db, key);
  if (!d) return false;
  if (v.role === 'admin') return true;
  if (offFor(db.access, v as never).includes('changePhotos')) return false;
  if (d.kind === 'admin') return v.id === d.id;
  if (d.kind === 'teacher') return v.role === 'teacher' && v.linkedEntities?.teacherId === d.id;
  if (d.kind === 'parent') return v.role === 'parent' && v.linkedEntities?.parentId === d.id;
  if (d.kind === 'student') {
    if ((v.role === 'parent' || v.role === 'student') && familyOf(v) === d.familyId) {
      return v.role === 'parent' || v.linkedEntities?.studentId === d.id;
    }
    return (v.role === 'teacher' || v.role === 'section_admin') && !!d.className && classesOf(db, v).includes(d.className);
  }
  return false;
}

/** GET /api/avatars/index  ->  { versions: { key: version } } for photos THIS user may see */
router.get('/index', requireAuth, (req: AuthedRequest, res) => {
  const db = readDb();
  const v = req.user as unknown as Viewer;
  const versions: Record<string, number> = {};
  for (const [key, ver] of Object.entries(db.avatars || {})) {
    if (canViewAvatar(db, v, key)) versions[key] = ver;
  }
  res.setHeader('Cache-Control', 'no-store');
  res.json({ versions });
});

router.get('/:key', requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const key = String(req.params.key);
    const db = readDb();
    // Unknown, forbidden and missing photos all look the same: 404
    if (!isAvatarKey(key) || !canViewAvatar(db, req.user as unknown as Viewer, key)) { res.status(404).end(); return; }
    const a = await getAvatar(key);
    if (!a) { res.status(404).end(); return; }
    res.setHeader('Content-Type', a.mime);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, max-age=86400, immutable'); // the URL carries ?v=version
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    res.end(a.data);
  } catch (e) { next(e); }
});

router.put('/:key', requireAuth, express.raw({ type: ['image/jpeg', 'image/png', 'image/webp'], limit: AVATAR_MAX_BYTES }), async (req: AuthedRequest, res, next) => {
  try {
    const key = String(req.params.key);
    const db = readDb();
    if (!isAvatarKey(key) || !canEditAvatar(db, req.user as unknown as Viewer, key)) {
      res.status(403).json({ error: 'You cannot change this photo.' });
      return;
    }
    const body = req.body as Buffer;
    if (!Buffer.isBuffer(body) || body.length === 0) { res.status(400).json({ error: 'Send a JPEG, PNG or WebP image.' }); return; }
    const mime = sniffImage(body);
    if (!mime) { res.status(400).json({ error: 'That file is not a JPEG, PNG or WebP image.' }); return; }
    await putAvatar(key, mime, body);
    const version = Date.now();
    withDb((d) => { d.avatars = { ...(d.avatars || {}), [key]: version }; d.auditLogs.unshift(photoEntry(d, req, key, 'CHANGE_PHOTO')); });
    res.json({ ok: true, version });
  } catch (e) { next(e); }
});

router.delete('/:key', requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const key = String(req.params.key);
    const db = readDb();
    if (!isAvatarKey(key) || !canEditAvatar(db, req.user as unknown as Viewer, key)) {
      res.status(403).json({ error: 'You cannot change this photo.' });
      return;
    }
    await deleteAvatar(key);
    withDb((d) => { const next = { ...(d.avatars || {}) }; delete next[key]; d.avatars = next; d.auditLogs.unshift(photoEntry(d, req, key, 'REMOVE_PHOTO')); });
    res.json({ ok: true });
  } catch (e) { next(e); }
});

export default router;
