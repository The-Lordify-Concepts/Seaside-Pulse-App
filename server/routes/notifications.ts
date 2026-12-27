import { Router } from 'express';
import { maskPhone } from '../../shared/phone.js';
import { readDb } from '../db.js';
import { requireAuth, type AuthedRequest } from '../middleware/auth.js';
import { providerMode, TEMPLATE_NAMES } from '../lib/whatsapp.js';
import { inQuietHours } from '../lib/notify.js';

const router = Router();

/** GET /api/notifications/outbox  (administrators only) – what was sent, what failed, and why */
router.get('/outbox', requireAuth, (req: AuthedRequest, res) => {
  if (req.user?.role !== 'admin') { res.status(403).json({ error: 'Only School Administrators can see this.' }); return; }
  const db = readDb();
  const names = new Map(db.users.map((u) => [u.id, u.name]));
  const items = [...(db.outbox || [])].reverse().slice(0, 100).map((i) => ({
    id: i.id, kind: i.kind, to: maskPhone(i.to), person: names.get(i.userId) || 'Unknown',
    status: i.status, attempts: i.attempts, createdAt: i.createdAt, sentAt: i.sentAt, error: i.error, test: i.test
  }));
  const counts = { queued: 0, sent: 0, failed: 0, skipped: 0 } as Record<string, number>;
  (db.outbox || []).forEach((i) => { counts[i.status] = (counts[i.status] || 0) + 1; });
  const reachable = db.users.filter((u) => u.role === 'parent' && u.isActive !== false && u.phone && u.whatsappOptIn).length;
  res.json({
    provider: providerMode(), quietNow: inQuietHours(), templates: TEMPLATE_NAMES, counts, reachableParents: reachable,
    parentsWithPhone: db.users.filter((u) => u.role === 'parent' && u.isActive !== false && u.phone).length, items
  });
});

export default router;
