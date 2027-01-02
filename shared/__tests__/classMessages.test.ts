import { describe, expect, it } from 'vitest';
import { buildClientState, runAction, type Actor, type DbState } from '../engine';
import type { UserAccount } from '../../src/types/pulse';
import { makeDb } from './fixture';

const user = (id: string, role: UserAccount['role'], linkedEntities: UserAccount['linkedEntities'] = {}, title?: string) =>
  ({ id, name: `Name ${id}`, email: `${id}@x.edu`, role, linkedEntities, ...(title ? { title } : {}) }) as UserAccount;

/** Two families in Year 10 Alpha, one in Grade 3, and everyone who has a part in this. */
const school = () => {
  const db = makeDb();
  db.messages = [];
  const base = db.students[0];
  const fam = db.families[0];
  db.classes = [
    { ...db.classes[0], id: 'c10', name: 'Year 10 Alpha', yearGroup: 'Year 10', section: 'Secondary School', studentIds: ['s1', 's2'], isArchived: false },
    { ...db.classes[0], id: 'c3', name: 'Grade 3', yearGroup: 'Grade 3', section: 'Grade School', studentIds: ['s3'], isArchived: false }
  ] as DbState['classes'];
  db.students = [['s1', 'f1', 'Year 10 Alpha'], ['s2', 'f2', 'Year 10 Alpha'], ['s3', 'f3', 'Grade 3']].map(([id, familyId, className]) => ({ ...base, id, familyId, className, name: `Child ${id}`, isActive: true }));
  db.families = db.students.map((s) => ({ ...fam, id: s.familyId, displayTitle: `Family ${s.familyId}`, children: [{ ...fam.children[0], id: s.id, name: s.name, className: s.className }] }));
  db.parents = [];
  db.users = [
    user('admin', 'admin'), user('hos', 'executive', {}, 'Head of Schools'), user('md', 'executive', {}, 'Managing Director'), user('hr', 'executive', {}, 'HR Manager'),
    user('sec', 'section_admin', { section: 'Secondary School' }), user('grade', 'section_admin', { section: 'Grade School' }),
    user('form', 'teacher', { teacherId: 't1', assignedClasses: ['Year 10 Alpha'], classTeacherOf: ['Year 10 Alpha'], teaching: [] }),
    user('phys', 'teacher', { teacherId: 't2', assignedClasses: ['Year 10 Alpha'], classTeacherOf: [], teaching: [{ className: 'Year 10 Alpha', subject: 'Physics' }] }),
    ...['1', '2', '3'].map((n) => user(`p${n}`, 'parent', { familyId: `f${n}` })),
    user('kid1', 'student', { studentId: 's1', className: 'Year 10 Alpha', classId: 'c10', yearGroup: 'Year 10' })
  ] as DbState['users'];
  const who = (id: string) => ({ ...db.users.find((u) => u.id === id)! }) as unknown as Actor;
  const run = (id: string, action: Parameters<typeof runAction>[2], args: unknown) => runAction(db, who(id), action, args);
  const see = (id: string) => buildClientState(db, who(id));
  const write = (studentId?: string) => {
    const r = run('form', 'writeToParents', { className: 'Year 10 Alpha', studentId, title: 'Art', body: 'Bring cardboard' });
    return { ...r, id: (r.data as { id: string } | undefined)?.id || '' };
  };
  const decide = (id: string, by: string, approve = true, reason?: string) => run(by, 'decideClassMessage', { id, approve, reason });
  return { db, run, see, write, decide };
};
const EVERYONE = ['admin', 'hos', 'md', 'hr', 'sec', 'grade', 'form', 'phys', 'p1', 'p2', 'p3', 'kid1'];

describe('class teachers write to parents', () => {
  it('reaches nobody until the section head and then the Head of Schools approve', () => {
    const { db, see, write, decide } = school();
    const { id, ok } = write();
    expect(ok).toBe(true);
    expect(db.messages).toHaveLength(0);
    expect(decide(id, 'hos').ok).toBe(false); // not their turn yet
    expect(decide(id, 'sec').ok).toBe(true);
    expect(db.messages).toHaveLength(0);
    expect(decide(id, 'sec').ok).toBe(false); // cannot give both approvals
    expect(see('p1').classMessages).toEqual([]);
    expect(decide(id, 'hos').ok).toBe(true);
    expect(db.messages).toHaveLength(1);
    expect(decide(id, 'hos').ok).toBe(false); // never sent twice
    expect(db.messages).toHaveLength(1);
    const got = (u: string) => see(u).messages.some((m) => m.title === 'Art');
    expect(EVERYONE.filter(got)).toEqual(['admin', 'hos', 'md', 'hr', 'sec', 'form', 'p1', 'p2']);
  });

  it('can go to one child’s parents only', () => {
    const { see, write, decide } = school();
    const { id } = write('s1');
    decide(id, 'sec'); decide(id, 'hos');
    expect(EVERYONE.filter((u) => see(u).messages.length)).toEqual(['admin', 'hos', 'md', 'hr', 'sec', 'form', 'p1']);
  });

  it('is followed from the start by the leaders of that section and of the school, and nobody else', () => {
    const { see, write } = school();
    write();
    expect(EVERYONE.filter((u) => see(u).classMessages.length)).toEqual(['admin', 'hos', 'md', 'hr', 'sec', 'form']);
  });

  it('is approved only by those two', () => {
    const { write, decide } = school();
    const { id } = write();
    for (const u of EVERYONE.filter((x) => x !== 'sec')) expect(decide(id, u).ok).toBe(false);
    decide(id, 'sec');
    for (const u of EVERYONE.filter((x) => x !== 'hos')) expect(decide(id, u).ok).toBe(false);
  });

  it('only the class teacher may write, only to their own class', () => {
    const { db, run } = school();
    for (const u of EVERYONE.filter((x) => x !== 'form')) expect(run(u, 'writeToParents', { className: 'Year 10 Alpha', title: 'A', body: 'B' }).ok).toBe(false);
    expect(run('form', 'writeToParents', { className: 'Grade 3', title: 'A', body: 'B' }).ok).toBe(false);
    expect(run('form', 'writeToParents', { className: 'Year 10 Alpha', studentId: 's3', title: 'A', body: 'B' }).ok).toBe(false);
    expect(run('form', 'sendMessage', { targetAudience: 'class', targetFilter: 'Year 10 Alpha', title: 'A', body: 'B' }).ok).toBe(false); // no way round
    expect(db.classMessages).toHaveLength(0);
    expect(db.messages).toHaveLength(0);
  });

  it('can be declined at either step, with a reason the teacher sees', () => {
    for (const stage of ['sec', 'hos']) {
      const { db, see, write, decide } = school();
      const { id } = write();
      if (stage === 'hos') decide(id, 'sec');
      expect(decide(id, stage, false).ok).toBe(false); // a reason is needed
      expect(decide(id, stage, false, 'Too short').ok).toBe(true);
      expect(see('form').classMessages[0].declined?.reason).toBe('Too short');
      expect(see('admin').classMessages[0].declined?.by).toBe(`Name ${stage}`);
      expect(decide(id, 'sec').ok).toBe(false);
      expect(decide(id, 'hos').ok).toBe(false);
      expect(db.messages).toHaveLength(0);
    }
  });

  it('can be taken back by its writer while it waits', () => {
    const { db, run, write, decide } = school();
    const { id } = write();
    expect(run('phys', 'withdrawClassMessage', { id }).ok).toBe(false);
    expect(run('form', 'withdrawClassMessage', { id }).ok).toBe(true);
    expect(decide(id, 'sec').ok).toBe(false);
    expect(db.messages).toHaveLength(0);
  });

  it('shows a parent’s answer to the teacher and the same leaders, not to other parents', () => {
    const { db, run, see, write, decide } = school();
    const { id } = write();
    decide(id, 'sec'); decide(id, 'hos');
    expect(run('p1', 'replyToMessage', { messageId: db.messages[0].id, body: 'Thank you' }).ok).toBe(true);
    expect(EVERYONE.filter((u) => see(u).messages.some((m) => m.body === 'Thank you'))).toEqual(['admin', 'hos', 'md', 'hr', 'sec', 'form', 'p1']);
  });

  it('counts in the bell of whoever must approve next', () => {
    const { see, write, decide } = school();
    const bells = () => ['sec', 'hos', 'admin', 'md'].map((u) => see(u).notifications.total);
    const { id } = write();
    expect(bells()).toEqual([1, 0, 0, 0]);
    decide(id, 'sec');
    expect(bells()).toEqual([0, 1, 0, 0]);
    decide(id, 'hos');
    expect(bells()).toEqual([0, 0, 1, 1]); // the message itself, unread
  });

  it('says so when nobody could approve it, and when the child has moved', () => {
    const a = school();
    a.db.users.find((u) => u.id === 'hos')!.isActive = false;
    expect(a.write().message).toMatch(/no Head of Schools/);
    const b = school();
    const { id } = b.write('s1');
    b.decide(id, 'sec');
    b.db.students.find((s) => s.id === 's1')!.className = 'Grade 3';
    expect(b.decide(id, 'hos').ok).toBe(false);
    expect(b.db.messages).toHaveLength(0);
  });
});

describe('the super admin', () => {
  it('sees every step in the audit log, and when people last signed in', () => {
    const { db, see, write, decide } = school();
    const { id } = write();
    decide(id, 'sec'); decide(id, 'hos');
    db.users.find((u) => u.id === 'p1')!.lastLoginAt = '2027-01-01T10:00:00.000Z';
    expect(see('admin').auditLogs.slice(0, 3).map((l) => l.action)).toEqual(['APPROVE_CLASS_MESSAGE', 'APPROVE_CLASS_MESSAGE', 'WRITE_TO_PARENTS']);
    expect(see('admin').accounts?.find((x) => x.id === 'p1')?.lastLoginAt).toBe('2027-01-01T10:00:00.000Z');
    expect(JSON.stringify(see('sec').accounts)).not.toContain('lastLoginAt');
  });
});
