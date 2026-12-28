import { Router } from 'express';
import crypto from 'crypto';
import { readDb, writeDb } from '../db.js';
import { issueSession, requireAuth, revokeSession, type AuthedRequest } from '../middleware/auth.js';
import { verifyPassword, isPasswordRequired } from '../lib/password.js';
import { ipAllowed, phoneLoginAvailable, requestCode, verifyCode } from '../lib/otp.js';

const router = Router();

const DEMO_USER_IDS = [
  'user-parent-bennett',
  'user-student-leo',
  'user-teacher-reed',
  'user-admin-shaw'
];

function publicUser(user: Record<string, unknown>) {
  const { passwordHash: _ph, ...safe } = user;
  return safe;
}

/** POST /api/auth/login  { identifier (username or email; "email" still accepted), password } */
router.post('/login', (req, res) => {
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
    if (!verifyPassword(password, user.passwordHash)) {
      res.status(401).json({
        error: 'Invalid username, email or password. Please try again or contact the school office.'
      });
      return;
    }
  }

  const updated = { ...user, lastLoginAt: new Date().toISOString() };
  db.users = db.users.map((u) => (u.id === user.id ? updated : u));
  writeDb(db);
  const token = issueSession(user.id);

  res.json({ token, user: publicUser(updated) });
});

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
  const token = issueSession(user.id);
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
  const updated = { ...user, lastLoginAt: new Date().toISOString() };
  db.users = db.users.map((u) => (u.id === user.id ? updated : u));
  writeDb(db);
  const token = issueSession(user.id);
  res.json({ token, user: publicUser(updated) });
});

/** GET /api/auth/me */
router.get('/me', requireAuth, (req: AuthedRequest, res) => {
  res.json({ user: publicUser(req.user as unknown as Record<string, unknown>) });
});

/** POST /api/auth/logout */
router.post('/logout', requireAuth, (req: AuthedRequest, res) => {
  if (req.token) revokeSession(req.token);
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
router.post('/change-password', requireAuth, (req: AuthedRequest, res) => {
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

  if (user.passwordHash && !verifyPassword(currentPassword, user.passwordHash)) {
    res.status(401).json({ error: 'Current password is incorrect' });
    return;
  }

  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(newPassword, salt, 64).toString('hex');
  user.passwordHash = `scrypt:${salt}:${hash}`;
  user.mustChangePassword = false;
  db.users = db.users.map((u) => (u.id === user.id ? user : u));
  writeDb(db);

  res.json({ success: true });
});

export default router;
