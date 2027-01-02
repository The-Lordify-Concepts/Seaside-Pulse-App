import crypto from 'crypto';
import { Router } from 'express';
import { jobLines, jobsOf } from '../../shared/teaching.js';
import { buildClientState, isActionName, isEverydayAction, runAction, type Actor } from '../../shared/engine.js';
import { everydayCopy, readDb, withDb } from '../db.js';
import { hashPassword } from '../lib/password.js';
import { requireAuth, type AuthedRequest } from '../middleware/auth.js';
import { queueAlerts, queueClassMessage, queueVoice } from '../lib/notify.js';
import { deleteAvatar } from '../avatarStore.js';

const router = Router();

/** A readable one-time password for accounts created by an administrator. */
function tempPassword(): string {
  const alphabet = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.randomBytes(14);
  return Array.from(bytes, (b) => alphabet[b % alphabet.length]).join('');
}

/** GET /api/pulse/bootstrap – everything THIS user is allowed to see, and nothing else. */
router.get('/bootstrap', requireAuth, (req: AuthedRequest, res) => {
  const db = readDb();
  const user = db.users.find((u) => u.id === req.user!.id);
  if (!user) {
    res.status(401).json({ error: 'User not found' });
    return;
  }
  res.json(buildClientState(db, user as unknown as Actor));
});

/**
 * POST /api/pulse/action  { action, args }
 * The single write path. Every rule (who may award points, confirmations, overrides,
 * terms, admin tools…) lives in shared/engine.ts and is enforced here on the server.
 */
router.post('/action', requireAuth, (req: AuthedRequest, res) => {
  const action = req.body?.action;
  if (!isActionName(action)) {
    res.status(400).json({ ok: false, message: 'Unknown action.' });
    return;
  }

  const out = withDb((db) => {
    const actor = db.users.find((u) => u.id === req.user!.id) as unknown as Actor | undefined;
    if (!actor) return { status: 401 as const, body: { ok: false, message: 'User not found' } };

    const knownUsers = new Set(db.users.map((u) => u.id));
    const hadPassword = new Set(db.users.filter((u) => !!u.passwordHash).map((u) => u.id));
    const avatarKeysBefore = Object.keys((db as { avatars?: Record<string, number> }).avatars || {});
    const before = { activities: new Set(db.activities.map((a) => a.id)), messages: new Set(db.messages.map((m) => m.id)) };
    const result = runAction(db, actor, action, req.body?.args);
    if (result.ok) queueAlerts(db, before);
    if (result.ok && action === 'sendVoice') queueVoice(db, (result.data as { id?: string } | undefined)?.id);
    if (result.ok && (action === 'writeToParents' || action === 'decideClassMessage')) queueClassMessage(db, (result.data as { id?: string } | undefined)?.id);
    if (result.ok && action === 'clearSampleData') {
      const kept = new Set(Object.keys((db as { avatars?: Record<string, number> }).avatars || {}));
      void Promise.all(avatarKeysBefore.filter((k) => !kept.has(k)).map((k) => deleteAvatar(k).catch(() => undefined)));
    }

    // Accounts created by an admin get a one-time password that is shown to the admin once.
    const credentials: { name: string; role: string; username: string; email: string; detail: string; tempPassword: string }[] = [];
    db.users.forEach((u) => {
      const isNew = !knownUsers.has(u.id);
      const wasReset = !isNew && hadPassword.has(u.id) && !u.passwordHash;
      if ((isNew || wasReset) && !u.passwordHash) {
        const pw = tempPassword();
        u.passwordHash = hashPassword(pw);
        u.mustChangePassword = true;
        const detail = u.role === 'student' ? `${u.linkedEntities?.className || ''}` : u.role === 'teacher' ? jobLines(jobsOf(u)).join('; ') : u.role === 'parent' ? (db.families.find((f) => f.id === u.linkedEntities?.familyId)?.displayTitle || '') : u.role === 'section_admin' ? u.linkedEntities?.section || '' : u.title || '';
        credentials.push({ name: u.name, role: u.role, username: u.username || '', email: u.email.endsWith('@pulse.invalid') ? '' : u.email, detail, tempPassword: pw });
        if (wasReset) { // sign them out everywhere
          db.sessions = db.sessions.filter((x) => x.userId !== u.id);
          db.devices = db.devices?.filter((x) => x.userId !== u.id);
        }
      }
    });

    // Deactivated accounts lose their sessions immediately
    const inactive = new Set(db.users.filter((u) => u.isActive === false).map((u) => u.id));
    if (inactive.size) {
      db.sessions = db.sessions.filter((s) => !inactive.has(s.userId));
      db.devices = db.devices?.filter((x) => !inactive.has(x.userId));
    }

    return { status: 200 as const, body: { ...result, credentials: credentials.length ? credentials : undefined } };
  }, isEverydayAction(action) ? everydayCopy(action === 'markRead' ? req.body?.args?.messageId || undefined : req.body?.args?.messageId || '') : undefined);

  if (out.status !== 200) { res.status(out.status).json(out.body); return; }
  const db = readDb();
  const fresh = db.users.find((u) => u.id === req.user!.id) as unknown as Actor;
  res.json({ ...out.body, state: buildClientState(db, fresh) });
});

export default router;
