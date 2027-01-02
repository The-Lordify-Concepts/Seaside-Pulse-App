import type { Request, Response, NextFunction } from 'express';
import crypto from 'crypto';
import { readDb, updateDb } from '../db.js';
import { noteSignIn, type SignIn } from '../lib/record.js';

const SECRET = process.env.PULSE_SESSION_SECRET || 'seaside-pulse-dev-secret-change-me';
const SESSION_HOURS = 72;

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  role: string;
  linkedEntities: Record<string, unknown>;
  avatarInitials?: string;
}

export interface AuthedRequest extends Request {
  user?: AuthUser;
  token?: string;
}

export function createSessionToken(userId: string): string {
  const payload = `${userId}.${Date.now()}.${crypto.randomBytes(8).toString('hex')}`;
  const sig = crypto.createHmac('sha256', SECRET).update(payload).digest('hex').slice(0, 24);
  return Buffer.from(`${payload}.${sig}`).toString('base64url');
}

/** Signs a person in: a new session and the time of this sign-in, saved together. */
export function issueSession(userId: string, how: SignIn['how']): string {
  const token = createSessionToken(userId);
  const now = Date.now();
  const expiresAt = new Date(now + SESSION_HOURS * 3600 * 1000).toISOString();
  const lastLoginAt = new Date(now).toISOString();
  updateDb((db) => ({
    ...db,
    users: db.users.map((u) => (u.id === userId ? { ...u, lastLoginAt } : u)),
    signIns: noteSignIn(db, db.users.find((u) => u.id === userId)!, how),
    sessions: [...db.sessions.filter((s) => new Date(s.expiresAt).getTime() > now), { token, userId, expiresAt }]
  }));
  return token;
}

export function revokeSession(token: string): void {
  updateDb((db) => ({ ...db, sessions: db.sessions.filter((s) => s.token !== token) }));
}

export function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';
  if (!token) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }

  const db = readDb();
  const session = db.sessions.find((s) => s.token === token);
  if (!session || new Date(session.expiresAt) <= new Date()) {
    res.status(401).json({ error: 'Session expired or invalid' });
    return;
  }

  const user = db.users.find((u) => u.id === session.userId);
  if (!user) {
    res.status(401).json({ error: 'User not found' });
    return;
  }
  if (user.isActive === false) {
    res.status(401).json({ error: 'This account has been deactivated. Please contact the school office.' });
    return;
  }

  const { passwordHash: _ph, ...safeUser } = user;
  req.user = safeUser as unknown as AuthUser;
  req.token = token;
  next();
}

export function optionalAuth(req: AuthedRequest, _res: Response, next: NextFunction): void {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';
  if (token) {
    const db = readDb();
    const session = db.sessions.find((s) => s.token === token && new Date(s.expiresAt) > new Date());
    if (session) {
      const user = db.users.find((u) => u.id === session.userId);
      if (user && user.isActive !== false) {
        const { passwordHash: _ph, ...safeUser } = user;
        req.user = safeUser as unknown as AuthUser;
        req.token = token;
      }
    }
  }
  next();
}
