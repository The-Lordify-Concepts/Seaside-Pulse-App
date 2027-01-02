import { describe, expect, it } from 'vitest';
import { FEATURES, GROUPS, can, featuresFor, groupOf, offFor, switchedOff, wantsAlert } from '../access';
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

const PERSON = { head_of_schools: 'hos', managing_director: 'md', hr_manager: 'hr', section_head: 'sec', teacher: 'form', parent: 'p1', student: 'kid1' } as const;
const OFF = 'The school has switched this off';

describe('who can see and do what', () => {
  it('only the Super Admin changes it, and never for a Super Admin', () => {
    const { run, db } = school();
    for (const id of ['hos', 'md', 'hr', 'sec', 'form', 'p1', 'kid1']) expect(run(id, 'setAccess', { group: 'parent', feature: 'calendar', allowed: false }).ok).toBe(false);
    expect(db.access).toEqual({});
    expect(run('admin', 'setAccess', { userId: 'admin', viewOnly: true }).ok).toBe(false);
    expect(run('admin', 'setAccess', { group: 'parent', feature: 'award', allowed: true }).ok).toBe(false);
    expect(run('admin', 'setAccess', { group: 'nobody', feature: 'award', allowed: false }).ok).toBe(false);
  });

  it('the switches, and everybody’s limits, are shown to the Super Admin only', () => {
    const { run, see } = school();
    run('admin', 'setAccess', { userId: 'md', feature: 'calendar', allowed: false });
    for (const id of ['hos', 'md', 'hr', 'sec', 'form', 'p1', 'kid1']) {
      expect(see(id).access).toBeUndefined();
      expect(JSON.stringify(see(id))).not.toContain('switchedOff');
    }
    expect(see('admin').accounts!.find((a) => a.id === 'md')!.switchedOff).toEqual(['calendar']);
  });

  it('every switch of every group can be turned off and on again', () => {
    const { run, see } = school();
    for (const g of GROUPS) for (const f of featuresFor(g.id)) {
      expect(run('admin', 'setAccess', { group: g.id, feature: f.id, allowed: false }).ok).toBe(true);
      expect(can(see(PERSON[g.id]).user as never, f.id)).toBe(false);
      expect(run('admin', 'setAccess', { group: g.id, feature: f.id, allowed: true }).ok).toBe(true);
      expect((see(PERSON[g.id]).user as { off: string[] }).off).toEqual([]);
    }
  });

  it('the page with the record of everything is not a switch, so nobody can be given it', () => {
    expect(FEATURES.some((f) => /record|audit|sign-in/i.test(f.label) || ['audit', 'record', 'access'].includes(f.id))).toBe(false);
  });

  it('what is switched off is not sent to the phone at all', () => {
    const { run, see } = school();
    const off = (group: string, feature: string) => expect(run('admin', 'setAccess', { group, feature, allowed: false }).ok).toBe(true);
    for (const f of ['points', 'messages', 'calendar', 'leaderboard']) off('parent', f);
    for (const f of ['points', 'families', 'corrections']) off('managing_director', f);
    const p = see('p1');
    expect([p.activities.length, p.messages.length, p.calendar.length, p.families[0].termlyScore]).toEqual([0, 0, 0, 0]);
    expect(Object.values(p.leaderboards).every((l) => !l.rankedFamilies.length)).toBe(true);
    const md = see('md');
    expect([md.activities.length, md.parents.length, md.corrections.length]).toEqual([0, 0, 0]);
    expect(md.families.every((f) => !f.parentNames && !f.termlyScore)).toBe(true);
    // the others keep everything
    expect(see('hos').families.some((f) => f.parentNames)).toBe(true);
    expect((see('hos').user as { off: string[] }).off).toEqual([]);
  });

  it('what is switched off is refused, also when asked for directly', () => {
    const { run, write } = school();
    run('admin', 'setAccess', { group: 'teacher', feature: 'writeParents', allowed: false });
    expect(write().message).toContain(OFF);
    run('admin', 'setAccess', { group: 'teacher', feature: 'writeParents', allowed: true });
    expect(write().ok).toBe(true);
    run('admin', 'setAccess', { group: 'teacher', feature: 'messages', allowed: false });
    expect(write().message).toContain(OFF); // it needs Messages
  });

  it('one person can be limited while the others are not', () => {
    const { run, db } = school();
    run('admin', 'setAccess', { userId: 'form', feature: 'award', allowed: false });
    expect(switchedOff(db.access, db.users.find((u) => u.id === 'form')!, 'awardPoints')).toContain(OFF);
    expect(switchedOff(db.access, db.users.find((u) => u.id === 'phys')!, 'awardPoints')).toBeUndefined();
  });

  it('someone who can only look can read, and change or send nothing', () => {
    const { run, see, write, db } = school();
    expect(run('admin', 'setAccess', { userId: 'form', viewOnly: true }).ok).toBe(true);
    expect(write().message).toContain('can only look');
    expect(see('form').students.length).toBe(2);
    expect(switchedOff(db.access, db.users.find((u) => u.id === 'form')!, 'markRead')).toBeUndefined();
    run('admin', 'setAccess', { userId: 'form', viewOnly: false });
    expect(write().ok).toBe(true);
  });

  it('an approver who can only look cannot approve, and a new message is not left waiting for them', () => {
    const { run, write, decide } = school();
    const first = write();
    run('admin', 'setAccess', { userId: 'sec', viewOnly: true });
    expect(decide(first.id, 'sec').message).toContain('can only look');
    expect(write().message).toContain('to approve it');
  });

  it('the heads who approve cannot lose Messages', () => {
    const { run } = school();
    for (const group of ['head_of_schools', 'section_head']) expect(run('admin', 'setAccess', { group, feature: 'messages', allowed: false }).ok).toBe(false);
  });

  it('no alert about something switched off', () => {
    const { run, db } = school();
    const p = db.users.find((u) => u.id === 'p1')!;
    expect(wantsAlert(db.access, p, 'calendar')).toBe(true);
    run('admin', 'setAccess', { group: 'parent', feature: 'calendar', allowed: false });
    expect(wantsAlert(db.access, p, 'calendar')).toBe(false);
    expect(wantsAlert(db.access, p, 'communications')).toBe(true);
  });

  it('a Super Admin is never limited, whatever is stored', () => {
    expect(groupOf({ role: 'admin' })).toBeUndefined();
    expect(offFor({ parent: ['calendar'] }, { role: 'admin', viewOnly: true, switchedOff: ['calendar'] })).toEqual([]);
  });

  it('every change is kept in the record', () => {
    const { run, db } = school();
    run('admin', 'setAccess', { group: 'parent', feature: 'calendar', allowed: false });
    run('admin', 'setAccess', { userId: 'md', viewOnly: true });
    expect(db.auditLogs.slice(0, 2).map((l) => l.action)).toEqual(['RESTRICT_ACCOUNT', 'CHANGE_ACCESS']);
  });
});
