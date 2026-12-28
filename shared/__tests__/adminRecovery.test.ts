import { describe, it, expect } from 'vitest';
import { applyAdminRecovery } from '../../server/lib/adminRecovery';
import { hashPassword, verifyPassword } from '../../server/lib/password';

const make = () => ({
  users: [
    { id: 'user-admin-ifeanyi', role: 'admin', name: 'Admin', email: 'a@x.org', isActive: true, passwordHash: hashPassword('old-password-123') },
    { id: 't1', role: 'teacher', name: 'T', email: 't@x.org', isActive: true, passwordHash: hashPassword('teacher-pass-123') }
  ],
  sessions: [{ token: 's1', userId: 'user-admin-ifeanyi', expiresAt: 'x' }, { token: 's2', userId: 't1', expiresAt: 'x' }],
  auditLogs: [] as unknown[]
});
const run = (db: ReturnType<typeof make>, env: Record<string, string>) =>
  applyAdminRecovery(((fn: (d: never) => unknown) => fn(db as never)) as never, env as never);

describe('admin recovery', () => {
  it('does nothing unless the variable is set, and refuses short values', () => {
    const db = make();
    expect(run(db, {}).status).toBe('off');
    expect(run(db, { ADMIN_RESET_PASSWORD: 'short' }).status).toBe('too-short');
    expect(verifyPassword('old-password-123', db.users[0].passwordHash)).toBe(true);
  });
  it('resets once, forces a change, signs the admin out, leaves others alone', () => {
    const db = make();
    expect(run(db, { ADMIN_RESET_PASSWORD: 'recovery-pass-1234' }).status).toBe('applied');
    expect(verifyPassword('recovery-pass-1234', db.users[0].passwordHash)).toBe(true);
    expect(verifyPassword('old-password-123', db.users[0].passwordHash)).toBe(false);
    expect((db.users[0] as { mustChangePassword?: boolean }).mustChangePassword).toBe(true);
    expect(db.sessions.map((s) => s.token)).toEqual(['s2']);
    expect(verifyPassword('teacher-pass-123', db.users[1].passwordHash)).toBe(true);
    expect(db.auditLogs.length).toBe(1);
    expect(JSON.stringify(db)).not.toContain('recovery-pass-1234');
  });
  it('does not undo the new password on the next restart, but a new value resets again', () => {
    const db = make();
    run(db, { ADMIN_RESET_PASSWORD: 'recovery-pass-1234' });
    db.users[0].passwordHash = hashPassword('my-own-new-password');
    expect(run(db, { ADMIN_RESET_PASSWORD: 'recovery-pass-1234' }).status).toBe('already-applied');
    expect(verifyPassword('my-own-new-password', db.users[0].passwordHash)).toBe(true);
    expect(run(db, { ADMIN_RESET_PASSWORD: 'another-recovery-99' }).status).toBe('applied');
  });
  it('can target one admin by email and reports a miss', () => {
    const db = make();
    expect(run(db, { ADMIN_RESET_PASSWORD: 'recovery-pass-1234', ADMIN_RESET_EMAIL: 'nobody@x.org' }).status).toBe('no-admin');
    expect(run(db, { ADMIN_RESET_PASSWORD: 'recovery-pass-1234', ADMIN_RESET_EMAIL: 'A@X.org' }).status).toBe('applied');
  });
});
