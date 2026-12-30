import { describe, expect, it } from 'vitest';
import { buildClientState, migrateDb, runAction, type DbState } from '../engine';
import { toCsv, parseCsv } from '../csv';
import { rankFamilies } from '../points';
import { ADEBAYO, ADMIN, BENNETT, CHEN, LEO, OKAFOR, REED, as, makeDb } from './fixture';

const run = (db: DbState, user: string, name: Parameters<typeof runAction>[2], args: unknown) => runAction(db, as(db, user), name, args);
const fam = (db: DbState, id: string) => db.families.find((f) => f.id === id)!;

describe('privacy – private data never reaches the wrong client', () => {
  it('a parent receives only their own family', () => {
    const db = makeDb();
    const s = buildClientState(db, as(db, BENNETT));
    expect(s.families.map((f) => f.id)).toEqual(['fam-bennett']);
    const blob = JSON.stringify(s);
    // other families' children and parents never appear (family titles on the public top list are by design)
    ['Kemi', 'Dapo', 'Lucas', 'Rory', 'Folake', 'Tunde', 'David', 'Mei', 'Siobhan', 'Eamonn'].forEach((n) => expect(blob).not.toContain(n));
  });

  it('public top list is anonymised: no child names, no parent names, only titles and scores', () => {
    const db = makeDb();
    const s = buildClientState(db, as(db, BENNETT));
    const top = s.leaderboards['termly:overall'].topThree;
    expect(top.length).toBeGreaterThan(0);
    top.forEach((t) => {
      expect(t.family.children).toEqual([]);
      expect(t.family.parentNames).toBe('');
      expect(t.family.categoryScores.assignments).toBe(0);
    });
    expect(s.leaderboards['termly:overall'].rankedFamilies).toEqual([]);
  });

  it('other families’ private ranks are not in a parent’s payload', () => {
    const db = makeDb();
    const s = buildClientState(db, as(db, BENNETT));
    expect(Object.keys(s.leaderboards['termly:overall'].rankByFamily)).toEqual(['fam-bennett']);
    expect(JSON.stringify(s)).not.toContain('privateRank":1');
  });

  it('a parent never receives admin-only fields, audit logs, other users or account lists', () => {
    const db = makeDb();
    run(db, REED, 'awardPoints', { familyId: 'fam-bennett', studentId: 'stu-leo', categoryId: 'assignments', title: 'Huge', points: 60 });
    const s = buildClientState(db, as(db, BENNETT));
    expect(s.auditLogs).toEqual([]);
    expect(s.accounts).toBeUndefined();
    const blob = JSON.stringify(s);
    expect(blob).not.toContain('flagReasons');
    expect(blob).not.toContain('passwordHash');
    expect(s.settings.flagThresholdPoints).toBe(0);
  });

  it('a student sees only their own awards and never parent entries', () => {
    const db = makeDb();
    const s = buildClientState(db, as(db, LEO));
    expect(s.activities.every((a) => a.studentId === 'stu-leo')).toBe(true);
    expect(s.families[0].children.map((c) => c.id)).toEqual(['stu-leo']);
    expect(s.parents).toEqual([]);
  });

  it('a teacher gets only families in their classes and no parent contact details', () => {
    const db = makeDb();
    const s = buildClientState(db, as(db, REED));
    expect(s.families.some((f) => f.id === 'fam-gallagher')).toBe(false);
    expect(s.families.some((f) => f.id === 'fam-chen')).toBe(true);
    expect(JSON.stringify(s.parents)).not.toContain('@');
    expect(JSON.stringify(s.activities)).not.toContain('Rory');
  });

  it('an admin gets everything, plus account list without password hashes', () => {
    const db = makeDb();
    db.users[0].passwordHash = 'scrypt:aa:bb';
    const s = buildClientState(db, as(db, ADMIN));
    expect(s.families.length).toBe(db.families.length);
    expect(JSON.stringify(s)).not.toContain('scrypt:');
    expect(s.accounts!.length).toBe(db.users.length);
  });

  it('read receipts and other families’ confirmations are not exposed', () => {
    const db = makeDb();
    run(db, ADMIN, 'sendMessage', { targetAudience: 'all', title: 'Sign', body: 'b', requiresAcknowledgement: true, pointsOnAcknowledge: 3 });
    const id = db.messages[0].id;
    run(db, BENNETT, 'acknowledgeMessage', { messageId: id });
    const s = buildClientState(db, as(db, ADEBAYO));
    const m = s.messages.find((x) => x.id === id)!;
    expect(m.acknowledgements).toEqual([]);
    expect(JSON.stringify(m)).not.toContain('Bennett');
  });
});

describe('anti-gaming and points', () => {
  it('teachers cannot award outside their classes (student or family)', () => {
    const db = makeDb();
    const before = fam(db, 'fam-gallagher').termlyScore;
    const a = run(db, REED, 'awardPoints', { familyId: 'fam-gallagher', studentId: 'stu-rory', categoryId: 'assignments', title: 'x', points: 5 });
    const b = run(db, REED, 'awardPoints', { familyId: 'fam-gallagher', categoryId: 'pta_meetings', title: 'y', points: 5 });
    expect(a.ok).toBe(false);
    expect(b.ok).toBe(false);
    expect(fam(db, 'fam-gallagher').termlyScore).toBe(before);
    expect(db.auditLogs.some((l) => l.action === 'SECURITY_PERMISSION_DENIED')).toBe(true);
  });

  it('records who, which student, category and when', () => {
    const db = makeDb();
    const r = run(db, REED, 'awardPoints', { familyId: 'fam-bennett', studentId: 'stu-leo', categoryId: 'assignments', title: 'Great essay', description: 'Well done', points: 8 });
    expect(r.ok).toBe(true);
    const e = db.activities[0];
    expect([e.awardedByTeacherId, e.studentId, e.categoryId]).toEqual(['teach-reed', 'stu-leo', 'assignments']);
    expect(Date.parse(e.timestamp)).toBeGreaterThan(0);
    expect(e.flagged).toBeUndefined();
  });

  it('flags large awards and rapid repeats for admin review', () => {
    const db = makeDb();
    run(db, REED, 'awardPoints', { familyId: 'fam-bennett', studentId: 'stu-leo', categoryId: 'assignments', title: 'Huge', points: 60 });
    expect(db.activities[0].flagged).toBe(true);
    const db2 = makeDb();
    for (let i = 0; i < 3; i++) run(db2, REED, 'awardPoints', { familyId: 'fam-chen', studentId: 'stu-lucas', categoryId: 'participation', title: `r${i}`, points: 2 });
    expect(db2.activities.filter((a) => a.title.startsWith('r') && a.flagged).length).toBe(1);
  });

  it('parents and students cannot award points', () => {
    const db = makeDb();
    expect(run(db, BENNETT, 'awardPoints', { familyId: 'fam-bennett', categoryId: 'volunteering', title: 'me', points: 10 }).ok).toBe(false);
    expect(run(db, LEO, 'awardPoints', { familyId: 'fam-bennett', studentId: 'stu-leo', categoryId: 'participation', title: 'me', points: 10 }).ok).toBe(false);
  });

  it('batch awards skip students outside the teacher’s classes', () => {
    const db = makeDb();
    const r = run(db, REED, 'batchAwardPoints', { studentIds: ['stu-leo', 'stu-rory'], categoryId: 'participation', title: 'Team', points: 3 });
    expect(r.ok).toBe(true);
    expect(r.data).toEqual({ done: 1, skipped: 1 });
  });

  it('awards are blocked when no term is active', () => {
    const db = makeDb();
    run(db, ADMIN, 'archiveTerm', {});
    expect(run(db, REED, 'awardPoints', { familyId: 'fam-bennett', studentId: 'stu-leo', categoryId: 'participation', title: 't', points: 2 }).ok).toBe(false);
  });
});

describe('admin overrides', () => {
  it('require a reason, move the family score and keep history', () => {
    const db = makeDb();
    const start = fam(db, 'fam-bennett').termlyScore;
    const pts = db.activities.find((a) => a.id === 'act-001')!.rawPoints;
    expect(run(db, ADMIN, 'overridePoints', { activityId: 'act-001', action: 'adjust', newPoints: pts + 10, reason: '' }).ok).toBe(false);
    expect(run(db, ADMIN, 'overridePoints', { activityId: 'act-001', action: 'adjust', newPoints: pts + 10, reason: 'Confirmed extra work' }).ok).toBe(true);
    expect(fam(db, 'fam-bennett').termlyScore).toBe(start + 4); // 10 points / 2 children x 80%
    expect(db.activities.find((a) => a.id === 'act-001')!.overrideHistory![0].reason).toBe('Confirmed extra work');
  });

  it('void removes points and restore brings them back', () => {
    const db = makeDb();
    const start = fam(db, 'fam-bennett').termlyScore;
    const pts = db.activities.find((a) => a.id === 'act-001')!.rawPoints;
    run(db, ADMIN, 'overridePoints', { activityId: 'act-001', action: 'void', reason: 'Duplicate entry' });
    expect(fam(db, 'fam-bennett').termlyScore).toBeLessThan(start);
    run(db, ADMIN, 'overridePoints', { activityId: 'act-001', action: 'restore', reason: 'Voided by mistake' });
    expect(fam(db, 'fam-bennett').termlyScore).toBe(start);
  });

  it('only admins can override', () => {
    const db = makeDb();
    expect(run(db, REED, 'overridePoints', { activityId: 'act-001', action: 'void', reason: 'trying it on' }).ok).toBe(false);
    expect(run(db, BENNETT, 'overridePoints', { activityId: 'act-001', action: 'void', reason: 'trying it on' }).ok).toBe(false);
  });
});

describe('corrections', () => {
  it('parent requests once; teacher who awarded it resolves; family score updates', () => {
    const db = makeDb();
    db.corrections = [];
    db.activities.find((a) => a.id === 'act-001')!.status = 'approved';
    expect(run(db, BENNETT, 'submitCorrection', { activityId: 'act-001', reason: 'Was on time' }).ok).toBe(true);
    expect(run(db, BENNETT, 'submitCorrection', { activityId: 'act-001', reason: 'again' }).message).toMatch(/already/);
    expect(db.corrections.length).toBe(1);
    const start = fam(db, 'fam-bennett').termlyScore;
    // a teacher who did not award it cannot resolve
    expect(run(db, OKAFOR, 'resolveCorrection', { correctionId: db.corrections[0].id, decision: 'resolved', note: 'n', pointsDelta: 2 }).ok).toBe(false);
    expect(run(db, REED, 'resolveCorrection', { correctionId: db.corrections[0].id, decision: 'resolved', note: 'Checked', pointsDelta: 3 }).ok).toBe(true);
    expect(fam(db, 'fam-bennett').termlyScore).toBe(start + 1); // 3 points / 2 children x 80%
  });

  it('another family cannot submit a correction for a record that is not theirs', () => {
    const db = makeDb();
    expect(run(db, ADEBAYO, 'submitCorrection', { activityId: 'act-001', reason: 'not mine' }).ok).toBe(false);
  });
});

describe('messages and confirmations', () => {
  const send = (db: DbState) => run(db, ADMIN, 'sendMessage', { targetAudience: 'family', recipientFamilyId: 'fam-bennett', title: 'Confirm trip', body: 'b', priority: 'important', requiresAcknowledgement: true, pointsOnAcknowledge: 5 });

  it('delivers only to the right family and shows a bell count', () => {
    const db = makeDb();
    send(db);
    expect(buildClientState(db, as(db, BENNETT)).notifications.confirmations).toBeGreaterThanOrEqual(1);
    expect(buildClientState(db, as(db, ADEBAYO)).messages.some((m) => m.title === 'Confirm trip')).toBe(false);
  });

  it('confirming credits the family once, records it and writes an activity entry', () => {
    const db = makeDb();
    send(db);
    const id = db.messages[0].id;
    const start = fam(db, 'fam-bennett');
    const [t0, c0] = [start.termlyScore, start.categoryScores.communication];
    run(db, BENNETT, 'acknowledgeMessage', { messageId: id });
    run(db, BENNETT, 'acknowledgeMessage', { messageId: id });
    expect(fam(db, 'fam-bennett').termlyScore - t0).toBe(1); // 5 points x 20%
    expect(fam(db, 'fam-bennett').categoryScores.communication - c0).toBeCloseTo(1);
    expect(db.messages[0].acknowledgements!.length).toBe(1);
    expect(db.activities.filter((a) => a.description.includes('Confirm trip')).length).toBe(1);
  });

  it('a school-wide confirmation counts per family', () => {
    const db = makeDb();
    run(db, ADMIN, 'sendMessage', { targetAudience: 'all', title: 'Sign policy', body: 'b', requiresAcknowledgement: true, pointsOnAcknowledge: 3 });
    const id = db.messages[0].id;
    run(db, BENNETT, 'acknowledgeMessage', { messageId: id });
    expect(buildClientState(db, as(db, ADEBAYO)).notifications.confirmations).toBeGreaterThanOrEqual(1);
    run(db, ADEBAYO, 'acknowledgeMessage', { messageId: id });
    expect(db.messages[0].acknowledgements!.map((a) => a.familyId).sort()).toEqual(['fam-adebayo', 'fam-bennett']);
  });

  it('a family cannot confirm a message sent to another family', () => {
    const db = makeDb();
    send(db);
    expect(run(db, ADEBAYO, 'acknowledgeMessage', { messageId: db.messages[0].id }).ok).toBe(false);
  });

  it('teachers send assignments to their own classes and nothing else', () => {
    const db = makeDb();
    expect(run(db, REED, 'sendAssignment', { className: '4C', subject: 'Maths', title: 'No' }).ok).toBe(false);
    expect(run(db, REED, 'sendAssignment', { className: '5A', subject: 'Maths', title: 'Page 4', dueOn: '2027-01-15' }).ok).toBe(true);
    expect(db.messages[0]).toMatchObject({ title: 'Maths: Page 4', targetFilter: '5A', channels: ['app', 'whatsapp'] });
    expect(buildClientState(db, as(db, BENNETT)).messages[0].title).toBe('Maths: Page 4');
    expect(run(db, REED, 'sendAssignment', { className: '5A', title: 'x', dueOn: 'soon' }).ok).toBe(false);
    expect(run(db, REED, 'sendMessage', { targetAudience: 'class', targetFilter: '5A', title: 'No', body: 'b' }).ok).toBe(false);
    expect(run(db, REED, 'sendMessage', { targetAudience: 'all', title: 'All', body: 'b' }).ok).toBe(false);
    expect(run(db, REED, 'sendMessage', { targetAudience: 'family', recipientFamilyId: 'fam-bennett', title: 'No', body: 'b' }).ok).toBe(false);
  });

  it('role inboxes: parent reply reaches the sending teacher only', () => {
    const db = makeDb();
    run(db, REED, 'sendAssignment', { className: '5A', subject: 'Science', title: 'Leaves' });
    const id = db.messages[0].id;
    expect(run(db, BENNETT, 'replyToMessage', { messageId: id, body: 'Thanks' }).ok).toBe(true);
    expect(buildClientState(db, as(db, REED)).messages.some((m) => m.title === 'Re: Science: Leaves')).toBe(true);
    expect(buildClientState(db, as(db, OKAFOR)).messages.some((m) => m.title === 'Re: Science: Leaves')).toBe(false);
    expect(buildClientState(db, as(db, LEO)).messages.some((m) => m.title === 'Science: Leaves')).toBe(true);
  });

  it('read state is per user', () => {
    const db = makeDb();
    send(db);
    const before = buildClientState(db, as(db, BENNETT)).notifications.unread;
    run(db, BENNETT, 'markRead', { messageId: db.messages[0].id });
    expect(buildClientState(db, as(db, BENNETT)).notifications.unread).toBe(before - 1);
    expect(buildClientState(db, as(db, ADMIN)).messages.find((m) => m.id === db.messages[0].id)!.readBy![ADMIN]).toBeDefined();
  });
});

describe('audit of sensitive views', () => {
  it('logs staff views once per 10 minutes; ignores parents; refuses out-of-scope records', () => {
    const db = makeDb();
    run(db, REED, 'logView', { kind: 'family', id: 'fam-bennett', label: 'The Bennett Family' });
    run(db, REED, 'logView', { kind: 'family', id: 'fam-bennett', label: 'The Bennett Family' });
    expect(db.auditLogs.filter((l) => l.action === 'VIEW_FAMILY_RECORD').length).toBe(1);
    run(db, BENNETT, 'logView', { kind: 'family', id: 'fam-bennett' });
    expect(db.auditLogs.filter((l) => l.action === 'VIEW_FAMILY_RECORD').length).toBe(1);
    expect(run(db, REED, 'logView', { kind: 'family', id: 'fam-gallagher' }).ok).toBe(false);
  });
});

describe('terms and admin tools', () => {
  it('a new term archives standings and carries scores forward', () => {
    const db = makeDb();
    const before = fam(db, 'fam-bennett').termlyScore;
    expect(run(db, ADMIN, 'startTerm', { name: 'Term 2', carryForwardPercent: 50 }).ok).toBe(true);
    expect(fam(db, 'fam-bennett').termlyScore).toBe(Math.round(before / 2));
    expect(fam(db, 'fam-bennett').previousTermScore).toBe(before);
    expect(db.terms.filter((t) => t.status === 'active').length).toBe(1);
    expect(db.terms.find((t) => t.status === 'archived')!.standings!.length).toBe(db.families.length);
  });

  it('only admins manage people', () => {
    const db = makeDb();
    expect(run(db, REED, 'addStudent', { name: 'Nope', className: '5A', familyId: 'fam-bennett' }).ok).toBe(false);
    expect(run(db, REED, 'assignTeacher', { teacherId: 'teach-reed', classNames: ['5A', '4C'] }).ok).toBe(false);
  });

  it('add student links family + class and updates parent accounts; teacher assignment grants access', () => {
    const db = makeDb();
    expect(run(db, ADMIN, 'addStudent', { name: 'Tola Bennett', className: '5B', familyId: 'fam-bennett' }).ok).toBe(true);
    expect(fam(db, 'fam-bennett').children.some((c) => c.name === 'Tola Bennett')).toBe(true);
    expect(db.users.find((u) => u.id === BENNETT)!.linkedEntities.children!.some((c) => c.name === 'Tola Bennett')).toBe(true);
    run(db, ADMIN, 'assignTeacher', { teacherId: 'teach-okafor', classNames: ['2B', '2P', '4C'] });
    expect(buildClientState(db, as(db, OKAFOR)).students.some((s) => s.className === '4C')).toBe(true);
  });

  it('new accounts need a password set by the server; deactivated accounts are flagged inactive', () => {
    const db = makeDb();
    const r = run(db, ADMIN, 'addTeacher', { name: 'New Teacher', email: 'new@x.edu', assignedClasses: ['4C'] });
    expect(r.ok).toBe(true);
    const u = db.users.find((x) => x.email === 'new@x.edu')!;
    expect(u.mustChangePassword).toBe(true);
    expect(run(db, ADMIN, 'addTeacher', { name: 'Dup', email: 'NEW@x.edu' }).ok).toBe(false);
    expect(run(db, ADMIN, 'setAccountActive', { userId: u.id, active: false }).ok).toBe(true);
    expect(db.users.find((x) => x.id === u.id)!.isActive).toBe(false);
  });

  it('the last active admin cannot be deactivated and admins cannot deactivate themselves', () => {
    const db = makeDb();
    const admins = db.users.filter((u) => u.role === 'admin');
    expect(run(db, ADMIN, 'setAccountActive', { userId: ADMIN, active: false }).ok).toBe(false);
    admins.slice(1).forEach((a) => (a.isActive = false));
    expect(run(db, 'user-admin-shaw', 'setAccountActive', { userId: admins[0].id, active: false }).ok).toBe(false);
  });

  it('CSV import validates rows', () => {
    const db = makeDb();
    const r = run(db, ADMIN, 'importStudents', { rows: [{ name: 'Ada Eze', className: '5A', family: 'The Eze Family' }, { name: 'Bad', className: 'ZZ', family: 'X' }, { name: '', className: '5A', family: 'X' }] });
    expect(r.data).toMatchObject({ added: 1 });
    expect((r.data as { errors: string[] }).errors.length).toBe(2);
  });

  it('settings: only admin; values are clamped', () => {
    const db = makeDb();
    expect(run(db, REED, 'updateSettings', { patch: { publicTopCount: 5 } }).ok).toBe(false);
    run(db, ADMIN, 'updateSettings', { patch: { publicTopCount: 99, flagThresholdPoints: 1 } });
    expect(db.settings.publicTopCount).toBe(10);
    expect(db.settings.flagThresholdPoints).toBe(5);
  });

  it('public leaderboard settings are respected (hidden, top-N)', () => {
    const db = makeDb();
    run(db, ADMIN, 'updateSettings', { patch: { publicTopCount: 1, showScoresOnPublicLeaderboard: false } });
    const lb = buildClientState(db, as(db, CHEN)).leaderboards['termly:overall'];
    expect(lb.topThree.length).toBe(1);
    expect(lb.topThree[0].score).toBe(0);
    expect(lb.scoresHidden).toBe(true);
    run(db, ADMIN, 'updateSettings', { patch: { showPublicLeaderboard: false } });
    expect(buildClientState(db, as(db, CHEN)).leaderboards['termly:overall'].topThree).toEqual([]);
  });

  it('migration gives an old database a term and settings', () => {
    const db = makeDb();
    // @ts-expect-error simulate old data
    delete db.terms; delete db.settings;
    const m = migrateDb(db as never);
    expect(m.terms.some((t) => t.status === 'active')).toBe(true);
    expect(m.settings.publicTopCount).toBe(3);
  });
});

describe('utilities', () => {
  it('CSV export neutralises formulas and quotes commas', () => {
    const csv = toCsv([['n', 'x'], ['=HYPERLINK("a")', 'a, b'], ['-5', -5]]);
    expect(csv).toContain(`'=HYPERLINK`);
    expect(csv).toContain('"a, b"');
    expect(csv.endsWith(',-5')).toBe(true);
  });
  it('CSV parser round-trips quotes', () => {
    expect(parseCsv('a,b\n"x, y",z\n')).toEqual([['a', 'b'], ['x, y', 'z']]);
  });
  it('ties share a rank', () => {
    const db = makeDb();
    db.families.forEach((f, i) => (f.termlyScore = i === 0 ? 200 : 100));
    expect(rankFamilies(db.families, 'termly', 'overall').map((r) => r.rank).slice(0, 3)).toEqual([1, 2, 2]);
  });
});
