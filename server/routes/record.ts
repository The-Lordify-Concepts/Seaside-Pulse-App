import { Router } from 'express';
import { designation } from '../../shared/privacy.js';
import { readDb } from '../db.js';
import { requireAuth, type AuthedRequest } from '../middleware/auth.js';

const router = Router();
const PAGE = 100;

/** GET /api/record?kind=actions|signins|alerts&q=name&skip=0  (the Super Admin only) – newest first */
router.get('/', requireAuth, (req: AuthedRequest, res) => {
  if (req.user?.role !== 'admin') { res.status(403).json({ error: 'Only the Super Admin can see this.' }); return; }
  const db = readDb();
  const roles = new Map(db.users.map((u) => [u.id, designation(u as never)]));
  const kind = String(req.query.kind || 'actions');
  const lines = kind === 'signins'
    ? (db.signIns || []).map((s) => ({ id: s.id, at: s.at, name: s.name, role: roles.get(s.userId) || '', title: s.ok ? 'Signed in' : 'Wrong password', text: s.how === 'code' ? 'With a code sent to the phone' : s.how === 'demo' ? 'Demo account' : 'With a password', tone: s.ok ? 'green' : 'rose' }))
    : kind === 'alerts'
      ? (db.pushLog || []).map((a) => ({ id: a.id, at: a.at, name: a.name, role: roles.get(a.userId) || '', title: a.title, text: a.body, status: a.result, tone: a.result === 'sent' ? 'green' : 'rose' }))
      : db.auditLogs.map((l) => ({ id: l.id, at: l.timestamp, name: l.actorName || l.actor || '', role: l.actorRole || '', title: l.action, text: l.details, tone: 'slate' }));
  const q = String(req.query.q || '').trim().toLowerCase().slice(0, 100);
  const found = q ? lines.filter((l) => `${l.name} ${l.role} ${l.title.replace(/_/g, ' ')} ${l.text}`.toLowerCase().includes(q)) : lines;
  const skip = Math.max(0, Math.floor(Number(req.query.skip)) || 0);
  res.json({ total: found.length, items: found.slice(skip, skip + PAGE) });
});

export default router;
