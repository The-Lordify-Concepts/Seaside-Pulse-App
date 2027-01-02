import { describe, expect, it } from 'vitest';
import { MAX_ALERTS, MAX_SIGN_INS, noteAlerts, noteSignIn } from '../../server/lib/record';

const db = (x: object = {}) => ({ users: [{ id: 'a', name: 'Ada' }], ...x }) as never;
const ada = { id: 'a', name: 'Ada' };

describe('the record for the super admin', () => {
  it('keeps every sign-in, newest first, up to a limit', () => {
    let signIns = noteSignIn(db(), ada, 'password', true, 1000);
    signIns = noteSignIn(db({ signIns }), ada, 'code', true, 2000);
    expect(signIns.map((s) => s.how)).toEqual(['code', 'password']);
    expect(noteSignIn(db({ signIns: Array(MAX_SIGN_INS).fill(signIns[0]) }), ada, 'code')).toHaveLength(MAX_SIGN_INS);
  });
  it('notes wrong passwords once a minute at most', () => {
    const one = noteSignIn(db(), ada, 'password', false, 1000);
    expect(noteSignIn(db({ signIns: one }), ada, 'password', false, 30_000)).toBe(one);
    expect(noteSignIn(db({ signIns: one }), ada, 'password', false, 62_000)).toHaveLength(2);
    expect(noteSignIn(db({ signIns: one }), ada, 'password', true, 30_000)).toHaveLength(2);
  });
  it('keeps what an alert said and whether it arrived', () => {
    const item = { id: 'p1', userId: 'a', title: 'T', body: 'B', createdAt: '', expiresAt: '' };
    expect(noteAlerts(db(), [{ item, result: 'failed' }])[0]).toMatchObject({ name: 'Ada', title: 'T', body: 'B', result: 'failed' });
    expect(noteAlerts(db({ pushLog: Array(MAX_ALERTS).fill({}) }), [{ item, result: 'sent' }])).toHaveLength(MAX_ALERTS);
  });
});
