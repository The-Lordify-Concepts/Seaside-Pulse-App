import { describe, expect, it } from 'vitest';
import { maskPhone, normalizePhone, waNumber } from '../phone';
import { buildClientState, runAction } from '../engine';
import { sniffImage, avatarKeyForUser, isAvatarKey } from '../avatars';
import { ADMIN, BENNETT, CHEN, REED, as, makeDb } from './fixture';

describe('phone numbers', () => {
  it('turns the usual Nigerian ways of writing a number into one format', () => {
    for (const v of ['0803 123 4567', '803 123 4567', '2348031234567', '+234 803 123 4567', '0803-123-4567', '(0803) 1234567', '00234 803 123 4567']) {
      expect(normalizePhone(v)).toBe('+2348031234567');
    }
  });
  it('accepts other countries only with a plus sign', () => {
    expect(normalizePhone('+44 7700 900123')).toBe('+447700900123');
  });
  it('rejects things that cannot be phone numbers', () => {
    for (const v of ['', 'abc', '12345', '0803 123 456', '08031234567890123', null, undefined]) expect(normalizePhone(v)).toBeNull();
  });
  it('masks numbers for lists and strips the plus for WhatsApp', () => {
    expect(maskPhone('+2348031234567')).toBe('+234 803 *** 4567');
    expect(waNumber('+2348031234567')).toBe('2348031234567');
  });
});

describe('profile photo keys and files', () => {
  it('maps each kind of person to their own photo slot', () => {
    expect(avatarKeyForUser({ id: 'u1', role: 'student', linkedEntities: { studentId: 'stu-leo' } })).toBe('student:stu-leo');
    expect(avatarKeyForUser({ id: 'u2', role: 'parent', linkedEntities: { parentId: 'par-1' } })).toBe('parent:par-1');
    expect(avatarKeyForUser({ id: 'u3', role: 'teacher', linkedEntities: { teacherId: 'tea-1' } })).toBe('teacher:tea-1');
    expect(avatarKeyForUser({ id: 'u4', role: 'admin' })).toBe('admin:u4');
  });
  it('rejects unsafe keys', () => {
    for (const k of ['student:../x', 'student:', 'other:1', 'student:a/b', 'student:' + 'x'.repeat(100)]) expect(isAvatarKey(k)).toBe(false);
    expect(isAvatarKey('student:stu-leo')).toBe(true);
  });
  it('accepts only real JPEG, PNG and WebP bytes (never SVG or HTML)', () => {
    const pad = new Array(20).fill(0);
    expect(sniffImage(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, ...pad]))).toBe('image/jpeg');
    expect(sniffImage(new Uint8Array([0x89, 0x50, 0x4e, 0x47, ...pad]))).toBe('image/png');
    expect(sniffImage(new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, ...pad]))).toBe('image/webp');
    expect(sniffImage(new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"><script>1</script></svg>'))).toBeNull();
    expect(sniffImage(new TextEncoder().encode('<html>hello there</html>'))).toBeNull();
  });
});

describe('contacts and alert preferences', () => {
  const run = (db: ReturnType<typeof makeDb>, user: string, name: Parameters<typeof runAction>[2], args: unknown) => runAction(db, as(db, user), name, args);

  it('only the school office can set a phone number, and it must be unique', () => {
    const db = makeDb();
    expect(run(db, REED, 'setContact', { userId: BENNETT, phone: '08031234567' }).ok).toBe(false);
    expect(run(db, BENNETT, 'setContact', { userId: BENNETT, phone: '08031234567' }).ok).toBe(false);
    expect(run(db, ADMIN, 'setContact', { userId: BENNETT, phone: '08031234567', whatsappConsent: true }).ok).toBe(true);
    expect(run(db, ADMIN, 'setContact', { userId: CHEN, phone: '+234 803 123 4567' }).ok).toBe(false);
    expect(run(db, ADMIN, 'setContact', { userId: CHEN, phone: 'nonsense' }).ok).toBe(false);
    const u = db.users.find((x) => x.id === BENNETT)!;
    expect(u.phone).toBe('+2348031234567');
    expect(u.whatsappOptIn).toBe(true);
    expect(u.whatsappOptInSource).toBe('office');
  });

  it('removing a number also turns alerts off and clears the parent record', () => {
    const db = makeDb();
    run(db, ADMIN, 'setContact', { userId: BENNETT, phone: '08031234567', whatsappConsent: true });
    run(db, ADMIN, 'setContact', { userId: BENNETT, phone: '' });
    const u = db.users.find((x) => x.id === BENNETT)!;
    expect(u.phone).toBeUndefined();
    expect(u.whatsappOptIn).toBe(false);
  });

  it('a person can switch their own alerts off and on, but only with a number on file', () => {
    const db = makeDb();
    expect(run(db, BENNETT, 'setNotificationPrefs', { whatsapp: true }).ok).toBe(false);
    run(db, ADMIN, 'setContact', { userId: BENNETT, phone: '08031234567', whatsappConsent: true });
    expect(run(db, BENNETT, 'setNotificationPrefs', { whatsapp: false }).ok).toBe(true);
    expect(db.users.find((x) => x.id === BENNETT)!.whatsappOptIn).toBe(false);
    expect(run(db, BENNETT, 'setNotificationPrefs', { whatsapp: true }).ok).toBe(true);
    expect(db.users.find((x) => x.id === BENNETT)!.whatsappOptInSource).toBe('self');
  });

  it("a phone-only parent can be created, and other families never see their number", () => {
    const db = makeDb();
    const r = run(db, ADMIN, 'addParent', { name: 'Ngozi Bennett', familyId: 'fam-bennett', phone: '0803 123 4567', whatsappConsent: true, createAccount: true });
    expect(r.ok).toBe(true);
    const added = db.users.find((u) => u.name === 'Ngozi Bennett')!;
    expect(added.email.endsWith('@phone.pulse.invalid')).toBe(true);
    expect(added.phone).toBe('+2348031234567');
    const chenView = JSON.stringify(buildClientState(db, as(db, CHEN)));
    expect(chenView).not.toContain('2348031234567');
    const reedView = JSON.stringify(buildClientState(db, as(db, REED)));
    expect(reedView).not.toContain('2348031234567');
  });
});

describe('office password reset', () => {
  it('only an administrator can reset, never their own, and the old password is cleared', () => {
    const db = makeDb();
    const u = db.users.find((x) => x.id === BENNETT)! as { passwordHash?: string; mustChangePassword?: boolean };
    u.passwordHash = 'scrypt:aa:bb';
    expect(runAction(db, as(db, REED), 'resetPassword', { userId: BENNETT }).ok).toBe(false);
    expect(runAction(db, as(db, BENNETT), 'resetPassword', { userId: BENNETT }).ok).toBe(false);
    expect(runAction(db, as(db, ADMIN), 'resetPassword', { userId: ADMIN }).ok).toBe(false);
    expect(u.passwordHash).toBe('scrypt:aa:bb');
    expect(runAction(db, as(db, ADMIN), 'resetPassword', { userId: BENNETT }).ok).toBe(true);
    expect(u.passwordHash).toBeUndefined();
    expect(u.mustChangePassword).toBe(true);
    expect(db.auditLogs.some((l) => /Reset the password for/.test(JSON.stringify(l)))).toBe(true);
  });
});

describe('automatic usernames', () => {
  it('makes first.last, handles accents and one-word names, and avoids clashes', async () => {
    const { makeUsername, USERNAME_RE } = await import('../engine');
    const users = [{ id: 'u1', username: 'ada.okoro' }] as never;
    expect(makeUsername({ users: [] }, 'Ada Okoro')).toBe('ada.okoro');
    expect(makeUsername({ users }, 'Ada Okoro')).toBe('ada.okoro2');
    expect(makeUsername({ users: [] }, 'Chidí  Nwosu-Eze Jr')).toBe('chidi.jr');
    expect(makeUsername({ users: [] }, 'Bo')).toMatch(USERNAME_RE);
    expect(makeUsername({ users: [] }, '')).toMatch(USERNAME_RE);
    expect(USERNAME_RE.test('ada okoro')).toBe(false);
    expect(USERNAME_RE.test('a@b.com')).toBe(false);
  });
});
