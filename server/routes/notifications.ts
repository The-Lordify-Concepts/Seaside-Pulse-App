import { Router } from 'express';
import { maskPhone } from '../../shared/phone.js';
import { readDb } from '../db.js';
import { requireAuth, type AuthedRequest } from '../middleware/auth.js';
import { providerMode, TEMPLATE_NAMES } from '../lib/whatsapp.js';
import { inQuietHours } from '../lib/notify.js';
import { addDevice, publicPushKey, queuePush, removeDevice } from '../lib/push.js';
import { updateDb, type DbShape } from '../db.js';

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

/** GET /api/notifications/push – what a phone needs to connect */
router.get('/push', requireAuth, (_req, res) => { res.json({ publicKey: publicPushKey() || null }); });

/** POST /api/notifications/push { subscription } – this phone now receives this person's notifications */
router.post('/push', requireAuth, (req: AuthedRequest, res) => {
  if (!addDevice(req.user!.id, req.body?.subscription || {})) { res.status(400).json({ error: 'This phone or browser could not be connected.' }); return; }
  res.json({ ok: true });
});

/** POST /api/notifications/push/off { endpoint } */
router.post('/push/off', requireAuth, (req: AuthedRequest, res) => {
  removeDevice(req.user!.id, req.body?.endpoint);
  res.json({ ok: true });
});

/** POST /api/notifications/push/test – one sample to the person's own devices */
router.post('/push/test', requireAuth, (req: AuthedRequest, res) => {
  const me = req.user!.id;
  if (!readDb().pushQueue?.some((p) => p.userId === me && p.title === TEST_TITLE)) {
    updateDb((db) => {
      const next: DbShape = { ...db };
      queuePush(next, [{ userId: me, title: TEST_TITLE, body: 'You will hear from The Seaside Schools here.', urgent: true, hours: 1 }]);
      return next;
    });
  }
  res.json({ ok: true });
});
const TEST_TITLE = 'Notifications are on';

export default router;
