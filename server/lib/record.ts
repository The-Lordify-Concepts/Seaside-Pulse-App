/** What the Super Admin can look back on besides the audit log: every sign-in and every phone alert. */
import crypto from 'crypto';
import type { DbShape } from '../db.js';
import type { PushItem } from './push.js';

export interface SignIn { id: string; userId: string; name: string; at: string; how: 'password' | 'code' | 'demo'; ok: boolean }
export type AlertResult = 'sent' | 'failed' | 'expired' | 'off';
export interface SentAlert { id: string; userId: string; name: string; at: string; title: string; body: string; result: AlertResult }

// The school's data is kept small: the oldest lines make room for new ones
export const MAX_SIGN_INS = 5000;
export const MAX_ALERTS = 3000;

const uid = (p: string) => `${p}-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;

/** Wrong passwords for one account are noted once a minute at most, so nobody can fill the list with them. */
export function noteSignIn(db: DbShape, user: { id: string; name: string }, how: SignIn['how'], ok = true, now = Date.now()): SignIn[] {
  const all = db.signIns || [];
  if (!ok && all.some((s) => s.userId === user.id && !s.ok && now - Date.parse(s.at) < 60_000)) return all;
  return [{ id: uid('sign'), userId: user.id, name: user.name, at: new Date(now).toISOString(), how, ok }, ...all].slice(0, MAX_SIGN_INS);
}

export function noteAlerts(db: DbShape, done: { item: PushItem; result: AlertResult }[], now = Date.now()): SentAlert[] {
  const names = new Map(db.users.map((u) => [u.id, u.name]));
  const lines = done.map(({ item, result }) => ({ id: item.id, userId: item.userId, name: names.get(item.userId) || 'Removed account', at: new Date(now).toISOString(), title: item.title, body: item.body, result }));
  return [...lines.reverse(), ...(db.pushLog || [])].slice(0, MAX_ALERTS);
}
