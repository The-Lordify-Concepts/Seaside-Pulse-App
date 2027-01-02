import { Router, type NextFunction, type Request, type Response } from 'express';
import { readDb, updateDb } from '../db.js';
import { issueSession, requireAuth, revokeSession, type AuthedRequest } from '../middleware/auth.js';
import { removeDevice } from '../lib/push.js';
import { noteSignIn } from '../lib/record.js';
import { hashPasswordAsync, passwordMatches, isPasswordRequired } from '../lib/password.js';
import { auditEntry, type Actor } from '../../shared/engine.js';
import { offFor } from '../../shared/access.js';
import { withSectionClasses, type Viewer } from '../../shared/privacy.js';
import { ipAllowed, phoneLoginAvailable, requestCode, verifyCode } from '../lib/otp.js';

const router = Router();

const DEMO_USER_IDS = [
  'user-parent-bennett',
  'user-student-leo',
  'user-teacher-reed',
  'user-admin-shaw'
];

/** Passes a failure in an async route on to the error handler. */
const guarded = (route: (req: Request, res: Response) => Promise<void>) => (req: Request, res: Response, next: NextFunction) => { route(req, res).catch(next); };

const userNow = (id: string) => readDb().users.find((u) => u.id === id);

function publicUser(user: Record<string, unknown>) {
  const { passwordHash: _ph, switchedOff: _s, ...safe } = user;
  const db = readDb();
  return withSectionClasses(db.classes, { ...safe, off: offFor(db.access, user as never) } as unknown as Viewer);
}

/** POST /api/auth/login  { identifier (username or email; "email" still accepted), password } */
router.post('/login', guarded(async (req, res) => {
  const who = String(req.body?.identifier ?? req.body?.email ?? '').trim().toLowerCase();
  const password = String(req.body?.password || '');

  if (!who) {
    res.status(400).json({ error: 'Username or email is required' });
    return;
  }

  const db = readDb();
  const user = db.users.find((u) => String(u.email).toLowerCase() === who || String(u.username || '').toLowerCase() === who);
  if (!user || user.isActive === false) {
    res.status(401).json({
      error:
        'No active school account found with this username or email. Please check spelling or contact the school office.'
    });
    return;
  }

  const mustCheckPassword = isPasswordRequired() || Boolean(user.passwordHash);

  if (mustCheckPassword) {
    if (!password) {
      res.status(401).json({ error: 'Password is required' });
      return;
    }
    const good = await passwordMatches(password, user.passwordHash);
    // the account may have been changed by someone else during the check
    const now = userNow(user.id);
    if (!good || !now || now.isActive === false || now.passwordHash !== user.passwordHash) {
      updateDb((d) => { const signIns = noteSignIn(d, user, 'password', false); return signIns === d.signIns ? d : { ...d, signIns }; });
      res.status(401).json({
        error: 'Invalid username, email or password. Please try again or contact the school office.'
      });
      return;
    }
  }

  const token = issueSession(user.id, 'password');
  res.json({ token, user: publicUser(userNow(user.id) as unknown as Record<string, unknown>) });
}));

/** GET /api/auth/methods – which sign-in options the login screen should offer */
router.get('/methods', (_req, res) => {
  res.json({ phone: phoneLoginAvailable(), messaging: phoneLoginAvailable() });
});

const clientIp = (req: { ip?: string }) => req.ip || 'unknown';

/** POST /api/auth/phone/request  { phone }  – always answers ok, whether or not the number is registered */
router.post('/phone/request', async (req, res) => {
  if (!phoneLoginAvailable()) { res.status(503).json({ error: 'Phone sign-in is not switched on yet.' }); return; }
  if (!ipAllowed(clientIp(req))) { res.status(429).json({ error: 'Too many attempts. Please wait a while and try again.' }); return; }
  const out = await requestCode(String(req.body?.phone || ''));
  res.json({ ok: true, ...out });
});

/** POST /api/auth/phone/verify  { phone, code } */
router.post('/phone/verify', (req, res) => {
  if (!ipAllowed(`v:${clientIp(req)}`, 30)) { res.status(429).json({ error: 'Too many attempts. Please wait a while and try again.' }); return; }
  const r = verifyCode(String(req.body?.phone || ''), String(req.body?.code || ''));
  if (!r.ok) { res.status(401).json({ error: 'That code is not right or has expired. Please request a new one.' }); return; }
  const db = readDb();
  const user = db.users.find((u) => u.id === r.userId)!;
  const token = issueSession(user.id, 'code');
  res.json({ token, user: publicUser(readDb().users.find((u) => u.id === user.id) as unknown as Record<string, unknown>) });
});

/** POST /api/auth/demo  { userId } — disabled in production unless ALLOW_DEMO_LOGIN=true */
router.post('/demo', (req, res) => {
  if (process.env.NODE_ENV === 'production' && process.env.ALLOW_DEMO_LOGIN !== 'true') {
    res.status(403).json({ error: 'Demo login is disabled in production' });
    return;
  }

  const userId = String(req.body?.userId || '');
  const db = readDb();
  const user = db.users.find((u) => u.id === userId);
  if (!user || user.isActive === false) {
    res.status(404).json({ error: 'Demo user not found' });
    return;
  }
  const token = issueSession(user.id, 'demo');
  res.json({ token, user: publicUser(userNow(user.id) as unknown as Record<string, unknown>) });
});

/** GET /api/auth/me */
router.get('/me', requireAuth, (req: AuthedRequest, res) => {
  res.json({ user: publicUser(req.user as unknown as Record<string, unknown>) });
});

/** POST /api/auth/logout */
router.post('/logout', requireAuth, (req: AuthedRequest, res) => {
  if (req.token) revokeSession(req.token);
  if (req.body?.endpoint && req.user) removeDevice(req.user.id, req.body.endpoint); // this phone stops receiving their notifications
  res.json({ success: true });
});

/** GET /api/auth/demo-accounts – empty in production */
router.get('/demo-accounts', (_req, res) => {
  if (process.env.NODE_ENV === 'production' && process.env.ALLOW_DEMO_LOGIN !== 'true') {
    res.json({ accounts: [] });
    return;
  }
  const db = readDb();
  const demos = db.users
    .filter((u) => DEMO_USER_IDS.includes(u.id))
    .map((u) => ({
      id: u.id,
      name: u.name,
      email: u.email,
      role: u.role,
      linkedEntities: u.linkedEntities
    }));
  res.json({ accounts: demos });
});

/** POST /api/auth/change-password  { currentPassword, newPassword } */
router.post('/change-password', requireAuth, guarded(async (req: AuthedRequest, res) => {
  const currentPassword = String(req.body?.currentPassword || '');
  const newPassword = String(req.body?.newPassword || '');

  if (newPassword.length < 10) {
    res.status(400).json({ error: 'New password must be at least 10 characters' });
    return;
  }

  const db = readDb();
  const user = db.users.find((u) => u.id === req.user?.id);
  if (!user) {
    res.status(401).json({ error: 'User not found' });
    return;
  }

  if (user.passwordHash && !(await passwordMatches(currentPassword, user.passwordHash))) {
    res.status(401).json({ error: 'Current password is incorrect' });
    return;
  }

  const passwordHash = await hashPasswordAsync(newPassword);
  if (userNow(user.id)?.passwordHash !== user.passwordHash) { // reset or changed elsewhere meanwhile
    res.status(401).json({ error: 'Current password is incorrect' });
    return;
  }
  updateDb((d) => ({ ...d, users: d.users.map((u) => (u.id === user.id ? { ...u, passwordHash, mustChangePassword: false } : u)), auditLogs: [auditEntry(user as unknown as Actor, 'CHANGE_PASSWORD', `${user.name} changed their password.`), ...d.auditLogs] }));

  res.json({ success: true });
}));

export default router;
