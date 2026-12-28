/**
 * Administrator recovery. If the admin password is lost, set ADMIN_RESET_PASSWORD (12+ characters)
 * in the host environment and restart. The password is applied once, the admin must choose a new
 * one at sign-in, and every existing session for that account is signed out.
 *
 * It is one-shot: a salted fingerprint of the value that was applied is kept in the database, so a
 * restart with the same variable still set does NOT undo the password the admin chose afterwards.
 * Setting a different value later triggers another reset. Remove the variable once you are in.
 * Optional: ADMIN_RESET_EMAIL picks which admin when the school has more than one.
 */
import { withDb, type DbShape } from '../db.js';
import { hashPassword, verifyPassword } from './password.js';

export type RecoveryResult =
  | { status: 'off' }
  | { status: 'too-short' }
  | { status: 'no-admin' }
  | { status: 'already-applied' }
  | { status: 'applied'; email: string };

export function applyAdminRecovery(
  mutate: <T>(fn: (db: DbShape) => T) => T = withDb,
  env: NodeJS.ProcessEnv = process.env
): RecoveryResult {
  const wanted = env.ADMIN_RESET_PASSWORD || '';
  if (!wanted) return { status: 'off' };
  if (wanted.length < 12) return { status: 'too-short' };
  const email = (env.ADMIN_RESET_EMAIL || '').trim().toLowerCase();

  return mutate((db) => {
    const admins = db.users.filter((u) => u.role === 'admin' && u.isActive !== false);
    const target = email
      ? admins.find((u) => u.email.toLowerCase() === email)
      : admins.find((u) => u.id === 'user-admin-ifeanyi') || admins[0];
    if (!target) return { status: 'no-admin' } as const;

    const marks = ((db as DbShape & { adminResets?: Record<string, string> }).adminResets ||= {});
    if (marks[target.id] && verifyPassword(wanted, marks[target.id])) return { status: 'already-applied' } as const;

    (target as { passwordHash?: string }).passwordHash = hashPassword(wanted);
    target.mustChangePassword = true;
    marks[target.id] = hashPassword(wanted);
    db.sessions = db.sessions.filter((s) => s.userId !== target.id);
    db.auditLogs.unshift({
      id: `aud-${Date.now()}-recover`,
      timestamp: new Date().toISOString(),
      actorName: 'Server recovery',
      actor: 'Server recovery',
      actorId: 'system',
      actorRole: 'System',
      action: 'ADMIN_PASSWORD_RECOVERY',
      details: `Administrator password reset for ${target.name} using the server recovery setting.`
    } as never);
    return { status: 'applied', email: target.email } as const;
  });
}
