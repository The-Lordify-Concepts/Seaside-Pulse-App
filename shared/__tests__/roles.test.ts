import { describe, expect, it } from 'vitest';
import { buildClientState, migrateDb, runAction, type DbState } from '../engine';
import { sectionOverview, teachersWithoutAwards } from '../oversight';
import { sectionOfClass } from '../school';
import { ADMIN, BENNETT, LEO, REED, as, makeDb } from './fixture';

const GRADE = 'user-section-grade';
const HEAD = 'user-exec-head';
const SECOND_T = 'user-teacher-sec';
const run = (db: DbState, user: string, name: Parameters<typeof runAction>[2], args: unknown) => runAction(db, as(db, user), name, args);
const view = (db: DbState, user: string) => buildClientState(db, as(db, user));

/** The sample school plus a Secondary class, teacher, student and family. */
const twoSections = (): DbState => {
  const db = makeDb();
  const kid = { id: 'stu-zara', name: 'Zara Musa', className: 'Year 8 Gold', yearGroup: 'Year 8', classId: 'class-8' };
  db.classes.push({ id: 'class-8', name: 'Year 8 Gold', yearGroup: 'Year 8', section: 'Secondary School', teacherIds: ['teach-sec'], studentIds: ['stu-zara'] });
  db.students.push({ ...kid, familyId: 'fam-musa', isActive: true });
  db.families.push({ ...db.families[0], id: 'fam-musa', displayTitle: 'The Musa Family', parentNames: 'Hauwa Musa', children: [kid] });
  db.parents.push({ id: 'par-hauwa', name: 'Hauwa Musa', familyId: 'fam-musa' });
  db.teachers.push({ id: 'teach-sec', name: 'Mr. Sani', assignedClasses: ['Year 8 Gold'], email: 'sani@x.edu' });
  db.users.push(
    { id: SECOND_T, name: 'Mr. Sani', email: 'sani@x.edu', role: 'teacher', linkedEntities: { teacherId: 'teach-sec', assignedClasses: ['Year 8 Gold'] } },
    { id: 'user-parent-musa', name: 'Hauwa Musa', email: 'hauwa@x.edu', role: 'parent', linkedEntities: { familyId: 'fam-musa', parentId: 'par-hauwa' } }
  );
  return db;
};
const award = (db: DbState, by: string, studentId: string, familyId: string) =>
  run(db, by, 'awardPoints', { familyId, studentId, categoryId: 'assignments', title: 'Good work', points: 5 });

describe('section admin', () => {
  it('sees only their section', () => {
    const db = twoSections();
    const s = view(db, GRADE);
    expect(s.classes.some((c) => c.name === '5A')).toBe(true);
    expect(s.classes.some((c) => c.name === 'Year 8 Gold')).toBe(false);
    expect(s.teachers.map((t) => t.id)).toContain('teach-reed');
    const blob = JSON.stringify(s);
    ['Zara', 'Hauwa', 'Sani', 'passwordHash'].forEach((x) => expect(blob).not.toContain(x));
    expect(s.accounts!.every((a) => ['teacher', 'parent', 'student'].includes(a.role))).toBe(true);
  });

  it('can award, change and reject awards in the section, not outside it', () => {
    const db = twoSections();
    expect(award(db, GRADE, 'stu-leo', 'fam-bennett').ok).toBe(true);
    const mine = db.activities[0].id;
    expect(run(db, GRADE, 'overridePoints', { activityId: mine, action: 'adjust', newPoints: 3, reason: 'Corrected total' }).ok).toBe(true);
    expect(run(db, GRADE, 'overridePoints', { activityId: mine, action: 'void', reason: 'Given twice' }).ok).toBe(true);
    expect(run(db, GRADE, 'overridePoints', { activityId: mine, action: 'restore', reason: 'Checked again' }).ok).toBe(true);
    expect(award(db, GRADE, 'stu-zara', 'fam-musa').ok).toBe(false);
    expect(award(db, SECOND_T, 'stu-zara', 'fam-musa').ok).toBe(true);
    expect(run(db, GRADE, 'overridePoints', { activityId: db.activities[0].id, action: 'void', reason: 'Not mine to reject' }).ok).toBe(false);
  });

  it('messages every teacher, class and family of the section, and nobody else', () => {
    const db = twoSections();
    const send = (args: object) => run(db, GRADE, 'sendMessage', { title: 'T', body: 'b', ...args }).ok;
    expect(send({ targetAudience: 'section', targetFilter: 'Grade School' })).toBe(true);
    expect(view(db, BENNETT).messages[0].targetAudience).toBe('section');
    expect(view(db, LEO).messages[0].targetAudience).toBe('section');
    expect(view(db, 'user-parent-musa').messages.some((m) => m.targetAudience === 'section')).toBe(false);
    expect(send({ targetAudience: 'class', targetFilter: '5A' })).toBe(true);
    expect(send({ targetAudience: 'family', recipientFamilyId: 'fam-bennett' })).toBe(true);
    expect(send({ targetAudience: 'staff', recipientStaffId: 'teach-reed' })).toBe(true);
    expect(send({ targetAudience: 'staff', targetFilter: 'Grade School' })).toBe(true);
    expect(view(db, REED).messages[0].targetAudience).toBe('staff');
    expect(view(db, SECOND_T).messages.some((m) => m.targetAudience === 'staff')).toBe(false);
    expect(view(db, BENNETT).messages.some((m) => m.targetAudience === 'staff')).toBe(false);
    for (const no of [
      { targetAudience: 'all' }, { targetAudience: 'section', targetFilter: 'Secondary School' }, { targetAudience: 'class', targetFilter: 'Year 8 Gold' },
      { targetAudience: 'year', targetFilter: 'Year 8' }, { targetAudience: 'family', recipientFamilyId: 'fam-musa' }, { targetAudience: 'student', recipientStudentId: 'stu-zara' },
      { targetAudience: 'individual', recipientParentId: 'par-hauwa' }, { targetAudience: 'staff' }, { targetAudience: 'staff', targetFilter: 'Secondary School' }, { targetAudience: 'staff', recipientStaffId: SECOND_T }
    ]) expect(send(no), JSON.stringify(no)).toBe(false);
  });

  it('looks after the people of the section only, and cannot make itself more powerful', () => {
    const db = twoSections();
    expect(run(db, GRADE, 'resetPassword', { userId: REED }).ok).toBe(true);
    for (const id of [ADMIN, HEAD, GRADE, SECOND_T, 'user-parent-musa']) expect(run(db, GRADE, 'resetPassword', { userId: id }).ok, id).toBe(false);
    expect(run(db, GRADE, 'updateStudent', { id: 'stu-leo', className: '5B' }).ok).toBe(true);
    expect(run(db, GRADE, 'updateStudent', { id: 'stu-leo', className: 'Year 8 Gold' }).ok).toBe(false);
    expect(run(db, GRADE, 'updateStudent', { id: 'stu-zara', name: 'X' }).ok).toBe(false);
    expect(run(db, GRADE, 'assignTeacher', { teacherId: 'teach-reed', classNames: ['5A', 'Year 8 Gold'] }).ok).toBe(false);
    expect(run(db, GRADE, 'addTeacher', { name: 'New', email: 'new@x.edu', assignedClasses: ['Year 8 Gold'] }).ok).toBe(false);
    expect(run(db, GRADE, 'addTeacher', { name: 'New', email: 'new@x.edu', assignedClasses: [] }).ok).toBe(false);
    expect(run(db, GRADE, 'addTeacher', { name: 'New', email: 'new@x.edu', assignedClasses: ['5B'] }).ok).toBe(true);
    expect(run(db, GRADE, 'addLeader', { name: 'Y', email: 'y@x.edu', role: 'admin' }).ok).toBe(false);
  });

  it('leaves a shared teacher’s classes in the other section alone', () => {
    const db = twoSections();
    run(db, ADMIN, 'assignTeacher', { teacherId: 'teach-reed', classNames: ['5A', 'Year 8 Gold'] });
    expect(run(db, GRADE, 'assignTeacher', { teacherId: 'teach-reed', classNames: ['5B'] }).ok).toBe(true);
    expect([...db.teachers.find((t) => t.id === 'teach-reed')!.assignedClasses].sort()).toEqual(['5B', 'Year 8 Gold']);
  });
});

describe('school leaders', () => {
  it('see every section but no sign-in accounts', () => {
    const s = view(twoSections(), HEAD);
    expect(s.students.some((x) => x.id === 'stu-zara') && s.students.some((x) => x.id === 'stu-leo')).toBe(true);
    expect(s.accounts).toBeUndefined();
  });

  it('may message anyone and reject an award with a reason; the teacher is told privately', () => {
    const db = twoSections();
    expect(run(db, HEAD, 'sendMessage', { targetAudience: 'section', targetFilter: 'Secondary School', title: 'T', body: 'b' }).ok).toBe(true);
    expect(db.messages[0].sender).toBe('Dr. Chinedu Eze (Head of Schools)');
    award(db, REED, 'stu-leo', 'fam-bennett');
    const id = db.activities[0].id;
    expect(run(db, HEAD, 'overridePoints', { activityId: id, action: 'void', reason: 'no' }).ok).toBe(false);
    expect(run(db, HEAD, 'overridePoints', { activityId: id, action: 'void', reason: 'Not worthy of an award' }).ok).toBe(true);
    expect(db.activities[0].status).toBe('voided');
    expect(view(db, REED).messages[0].body).toContain('Not worthy of an award');
    expect(view(db, SECOND_T).messages.some((m) => m.title.startsWith('Award not accepted'))).toBe(false);
    expect(view(db, BENNETT).messages.some((m) => m.title.startsWith('Award not accepted'))).toBe(false);
    expect(run(db, HEAD, 'overridePoints', { activityId: id, action: 'restore', reason: 'Changed my mind' }).ok).toBe(false);
  });

  it('cannot award points or change anything else', () => {
    const db = twoSections();
    award(db, REED, 'stu-leo', 'fam-bennett');
    const before = JSON.stringify({ ...db, auditLogs: [] });
    const tries: [Parameters<typeof runAction>[2], object][] = [
      ['awardPoints', { familyId: 'fam-bennett', studentId: 'stu-leo', categoryId: 'assignments', title: 'x', points: 5 }],
      ['overridePoints', { activityId: db.activities[0].id, action: 'adjust', newPoints: 50, reason: 'More points' }],
      ['reviewFlag', { activityId: db.activities[0].id }], ['resolveCorrection', { correctionId: db.corrections[0]?.id, decision: 'resolved', note: 'fine', pointsDelta: 5 }],
      ['addTeacher', { name: 'N', email: 'n@x.edu', assignedClasses: [] }], ['assignTeacher', { teacherId: 'teach-reed', classNames: [] }],
      ['updateStudent', { id: 'stu-leo', name: 'X' }], ['setStudentActive', { id: 'stu-leo', active: false }], ['resetPassword', { userId: REED }],
      ['setAccountActive', { userId: REED, active: false }], ['updateWeights', { reset: true }], ['addLeader', { name: 'Y', email: 'y@x.edu', role: 'admin' }],
      ['sendAssignment', { className: '5A', title: 'x' }], ['clearSampleData', {}], ['createClass', { name: 'Z' }], ['setContact', { userId: REED, phone: '08031234567' }]
    ];
    for (const [name, args] of tries) expect(run(db, HEAD, name, args).ok, name).toBe(false);
    expect(JSON.stringify({ ...db, auditLogs: [] })).toBe(before);
  });
});

describe('creating leaders, Open Day and the overview', () => {
  it('only the super admin creates them, with a valid section or position', () => {
    const db = makeDb();
    const add = (a: object, by = ADMIN) => run(db, by, 'addLeader', { name: 'Ada', email: 'ada@x.edu', ...a }).ok;
    expect(add({ role: 'section_admin' })).toBe(false);
    expect(add({ role: 'executive', title: 'King' })).toBe(false);
    expect(add({ role: 'parent' })).toBe(false);
    expect(add({ role: 'executive', title: 'Managing Director' }, HEAD)).toBe(false);
    expect(add({ role: 'section_admin', section: 'Nursery Section' })).toBe(true);
    expect(db.users.find((u) => u.email === 'ada@x.edu')).toMatchObject({ role: 'section_admin', linkedEntities: { section: 'Nursery Section' } });
  });

  it('renames PTA attendance to Open Day in an existing database, keeping weight and past points', () => {
    const db = makeDb();
    const rule = db.categoryRules.find((r) => r.id === 'pta_meetings')!;
    Object.assign(rule, { name: 'PTA / Consultation Attendance', currentWeight: 9 });
    const points = db.activities.map((a) => a.rawPoints);
    const after = migrateDb(db as never);
    expect(after.categoryRules.find((r) => r.id === 'pta_meetings')).toMatchObject({ name: 'Open Day Attendance', currentWeight: 9 });
    expect(after.activities.map((a) => a.rawPoints)).toEqual(points);
  });

  it('clearing the sample school keeps real leaders and removes the sample ones', () => {
    const db = makeDb();
    run(db, ADMIN, 'addLeader', { name: 'Ada', email: 'ada@x.edu', role: 'executive', title: 'Managing Director' });
    expect(run(db, ADMIN, 'clearSampleData', { confirm: 'CLEAR' }).ok).toBe(true);
    expect(db.users.some((u) => u.email === 'ada@x.edu')).toBe(true);
    expect(db.users.some((u) => [GRADE, HEAD].includes(u.id))).toBe(false);
  });

  it('works out sections and who gave nothing today', () => {
    expect(sectionOfClass({ name: '5A', yearGroup: 'Year 5' })).toBe('Grade School');
    expect(sectionOfClass({ name: 'x', yearGroup: 'Year 9' })).toBe('Secondary School');
    const db = twoSections();
    db.activities = [];
    award(db, REED, 'stu-leo', 'fam-bennett');
    const day = '2026-12-30'; // a Wednesday
    db.activities[0].timestamp = `${day}T10:00:00.000Z`;
    expect(teachersWithoutAwards(db.teachers, db.activities, day).map((t) => t.id).sort()).toEqual(['teach-okafor', 'teach-patel', 'teach-sec']);
    expect(teachersWithoutAwards(db.teachers, db.activities, '2027-01-02')).toEqual([]); // Saturday
    const grade = sectionOverview(db, Date.parse(`${day}T15:00:00Z`)).find((s) => s.section === 'Grade School')!;
    expect(grade).toMatchObject({ awardsThisWeek: 1, pointsThisWeek: 5 });
    expect(grade.quietToday.map((t) => t.id).sort()).toEqual(['teach-okafor', 'teach-patel']);
  });
});
