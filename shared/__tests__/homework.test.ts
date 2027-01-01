import { describe, expect, it } from 'vitest';
import { buildClientState, runAction, type ActionName, type DbState } from '../engine';
import { teachersWithoutAwards, schoolDay } from '../oversight';
import { familyDay, summaryDayOf } from '../summary';
import { scoreFamilies } from '../scoring';
import { HOMEWORK_WEEK_POINTS, homeworkClass, isMyStudent, weekOf } from '../homework';
import { ADMIN, as, makeDb as sampleDb } from './fixture';

const run = (db: DbState, id: string, name: ActionName, args: unknown) => runAction(db, as(db, id), name, args);
const kid = (db: DbState, name: string) => db.students.find((s) => s.name === name)!;
const entry = (db: DbState, name: string) => db.activities.find((a) => a.homework && a.studentId === kid(db, name).id);
const SUBJECTS = ['Physics', 'Chemistry', 'Biology', 'Mathematics', 'English Language', 'French', 'Geography', 'Economics', 'Government', 'Civic Education'];

const setup = () => {
  const db = sampleDb();
  run(db, ADMIN, 'setupSchoolClasses', {});
  db.activities = [];
  db.families.forEach((f) => { f.carried = { total: 0, categories: {} }; });
  const family = (title: string) => (run(db, ADMIN, 'addFamily', { displayTitle: title }).data as { familyId: string }).familyId;
  const [one, two] = [family('The Bright Family'), family('The Dove Family')];
  for (const [name, className, familyId] of [['Ada Bright', 'Year 12 Alpha', one], ['Bem Clear', 'Year 12 Alpha', two], ['Chi Dove', 'Nursery 2', two]]) run(db, ADMIN, 'addStudent', { name, className, familyId });
  const teacher = (name: string, jobs: object) => {
    run(db, ADMIN, 'addTeacher', { name, email: `${name.replace(/ /g, '.')}@x.edu`, ...jobs });
    return db.users.find((u) => u.name === name)!.id;
  };
  const phys = teacher('Phil Fizz', { teaching: [{ subject: 'Physics', className: 'Year 12 Alpha' }] });
  const nurse = teacher('Nora Nest', { classTeacherOf: ['Nursery 2'] });
  const form = teacher('Cora Class', { classTeacherOf: ['Year 12 Alpha'] });
  return { db, phys, nurse, form, one, two };
};

describe('ticking homework', () => {
  it('10 subjects are worth no more than one, and 9 of 10 gives nine tenths', () => {
    const { db, nurse } = setup();
    run(db, ADMIN, 'updateSettings', {});
    db.settings.subjects = [...new Set([...db.settings.subjects, ...SUBJECTS])];
    SUBJECTS.forEach((subject, i) => {
      const r = run(db, ADMIN, 'checkHomework', { className: 'Year 12 Alpha', subject, missed: i ? [] : [kid(db, 'Bem Clear').id] });
      expect(r.ok, r.message).toBe(true);
    });
    expect(run(db, nurse, 'checkHomework', { className: 'Nursery 2', subject: 'Phonics' }).ok).toBe(true);
    expect(entry(db, 'Ada Bright')!.rawPoints).toBe(HOMEWORK_WEEK_POINTS);
    expect(entry(db, 'Chi Dove')!.rawPoints).toBe(HOMEWORK_WEEK_POINTS);
    expect(entry(db, 'Bem Clear')!.rawPoints).toBe(18);
    expect(db.activities.filter((a) => a.homework)).toHaveLength(3); // one line each, not ten
    expect(db.activities.some((a) => a.flagged)).toBe(false);
    expect(db.messages.some((m) => m.automatedType === 'points_awarded' && m.recipientStudentId === kid(db, 'Ada Bright').id)).toBe(false);
  });

  it('the family score follows, and changing or removing a check never counts twice', () => {
    const { db, phys, one } = setup();
    const ada = kid(db, 'Ada Bright').id;
    const score = () => db.families.find((f) => f.id === one)!.termlyScore;
    const { id } = run(db, phys, 'checkHomework', { className: 'Year 12 Alpha', subject: 'Physics', title: 'Page 4' }).data as { id: string };
    expect(score()).toBe(16); // 20 x 0.8
    expect(run(db, phys, 'checkHomework', { className: 'Year 12 Alpha', subject: 'Physics', title: 'Page 4' }).ok).toBe(false); // same again
    run(db, phys, 'checkHomework', { id, missed: [ada] });
    expect(score()).toBe(0);
    run(db, phys, 'checkHomework', { id });
    expect(score()).toBe(16);
    run(db, phys, 'removeHomework', { id });
    expect(score()).toBe(0);
    expect(entry(db, 'Ada Bright')).toBeUndefined();
  });

  it('being absent does not count for or against', () => {
    const { db, phys } = setup();
    const ada = kid(db, 'Ada Bright').id;
    run(db, phys, 'checkHomework', { className: 'Year 12 Alpha', subject: 'Physics', title: 'B', excused: [ada] });
    expect(entry(db, 'Ada Bright')).toBeUndefined(); // nothing to say yet
    run(db, phys, 'checkHomework', { className: 'Year 12 Alpha', subject: 'Physics', title: 'A' });
    expect(entry(db, 'Ada Bright')!.homework).toMatchObject({ set: 1, done: 1, base: 20 });
  });

  it('only the teacher of that subject and class may tick, or whoever runs the section', () => {
    const { db, phys, nurse, form } = setup();
    const tick = (by: string, className: string, subject: string) => run(db, by, 'checkHomework', { className, subject, title: `${by}${subject}` }).ok;
    expect(tick(phys, 'Year 12 Alpha', 'Chemistry')).toBe(false);
    expect(tick(phys, 'Nursery 2', 'Physics')).toBe(false);
    expect(tick(form, 'Year 12 Alpha', 'Physics')).toBe(false);
    expect(tick(nurse, 'Year 12 Alpha', 'Physics')).toBe(false);
    expect(tick('user-parent-bennett', 'Year 12 Alpha', 'Physics')).toBe(false);
    expect(tick('user-section-grade', 'Year 12 Alpha', 'Physics')).toBe(false);
    expect(tick(phys, 'Year 12 Alpha', 'Physics')).toBe(true);
    expect(run(db, nurse, 'checkHomework', { id: db.homework[0].id }).ok).toBe(false);
    expect(run(db, nurse, 'removeHomework', { id: db.homework[0].id }).ok).toBe(false);
  });

  it('sent homework is ticked once, and ticking it again changes the same one', () => {
    const { db, phys } = setup();
    run(db, phys, 'sendAssignment', { className: 'Year 12 Alpha', subject: 'Physics', title: 'Page 4' });
    const assignmentId = db.messages.find((m) => m.assignment)!.id;
    run(db, phys, 'checkHomework', { assignmentId });
    run(db, phys, 'checkHomework', { assignmentId, missed: [kid(db, 'Ada Bright').id] });
    expect(db.homework).toHaveLength(1);
    expect(db.homework[0]).toMatchObject({ title: 'Page 4', missed: [kid(db, 'Ada Bright').id] });
  });

  it('an administrator’s correction stays when more homework is ticked', () => {
    const { db, phys } = setup();
    const ada = kid(db, 'Ada Bright').id;
    run(db, phys, 'checkHomework', { className: 'Year 12 Alpha', subject: 'Physics', title: 'A', missed: [ada] });
    run(db, ADMIN, 'overridePoints', { activityId: entry(db, 'Ada Bright')!.id, action: 'adjust', newPoints: 5, reason: 'Handed in at the office' });
    run(db, phys, 'checkHomework', { className: 'Year 12 Alpha', subject: 'Physics', title: 'B' });
    expect(entry(db, 'Ada Bright')!.rawPoints).toBe(15); // 10 for one of two, and the 5
  });

  it('extra praise is limited to 10 a week from all teachers together', () => {
    const { db, phys, form } = setup();
    const s = kid(db, 'Ada Bright');
    const praise = (by: string, points: number) => run(db, by, 'awardPoints', { familyId: s.familyId, studentId: s.id, categoryId: 'assignments', title: 'Excellent', points });
    expect(praise(phys, 6).ok).toBe(true);
    expect(praise(form, 5).message).toMatch(/only 4 more/);
    expect(praise(form, 4).ok).toBe(true);
    expect(praise(ADMIN, 1).ok).toBe(false);
    run(db, phys, 'checkHomework', { className: 'Year 12 Alpha', subject: 'Physics' });
    expect(entry(db, 'Ada Bright')!.rawPoints).toBe(20); // ticking is not held back by praise
  });
});

describe('optional subjects', () => {
  it('who does not take it is not ticked and does not get the homework', () => {
    const { db, phys, two } = setup();
    const bem = kid(db, 'Bem Clear');
    run(db, ADMIN, 'addParent', { name: 'Mama Clear', familyId: two });
    expect(run(db, phys, 'setSubjectStudents', { className: 'Year 12 Alpha', subject: 'Chemistry', notTaking: [bem.id] }).ok).toBe(false);
    expect(run(db, phys, 'setSubjectStudents', { className: 'Year 12 Alpha', subject: 'Physics', notTaking: [bem.id] }).ok).toBe(true);
    run(db, phys, 'sendAssignment', { className: 'Year 12 Alpha', subject: 'Physics', title: 'Page 4' });
    const sees = (user: object) => buildClientState(db, user as never).messages.find((m) => m.assignment);
    const parent = (familyId: string) => ({ id: 'p', name: 'P', role: 'parent', linkedEntities: { familyId } });
    const student = (n: string) => ({ id: 's', name: n, role: 'student', linkedEntities: { studentId: kid(db, n).id, familyId: kid(db, n).familyId, className: kid(db, n).className } });
    expect(sees(student('Bem Clear'))).toBeUndefined();
    expect(sees(parent(two))).toBeUndefined();
    expect(sees(student('Ada Bright'))).toBeDefined();
    const mum = sees(parent(kid(db, 'Ada Bright').familyId))!;
    expect(mum).toBeDefined();
    expect(JSON.stringify(mum)).not.toContain(bem.id); // nothing about other children
    run(db, phys, 'checkHomework', { assignmentId: mum.id });
    expect(entry(db, 'Bem Clear')).toBeUndefined();
    expect(db.homework[0].done).toEqual([kid(db, 'Ada Bright').id]);
  });
});

describe('departments', () => {
  const list = (db: DbState, subject: string, className = 'Year 12 Alpha') => homeworkClass(db.students, className, subject, db.settings.subjectRules).map((s) => s.name);
  const put = (db: DbState, by: string, name: string, d: string) => run(db, by, 'setDepartments', { className: kid(db, name).className, departments: { [kid(db, name).id]: d } });

  it('students appear under a subject by their department, and move when it changes', () => {
    const { db, form, phys } = setup();
    expect(run(db, phys, 'setSubjectRule', { subject: 'Physics', rule: ['Science'] }).ok).toBe(false); // the office decides
    run(db, ADMIN, 'setSubjectRule', { subject: 'Physics', rule: ['Science'] });
    expect(list(db, 'Physics')).toEqual(['Ada Bright', 'Bem Clear']); // no department yet: not lost
    expect(put(db, form, 'Ada Bright', 'Science').ok).toBe(true); // their class teacher
    expect(put(db, phys, 'Bem Clear', 'Arts').ok).toBe(false);
    put(db, ADMIN, 'Bem Clear', 'Arts');
    expect(list(db, 'Physics')).toEqual(['Ada Bright']);
    expect(list(db, 'Economics')).toEqual(['Ada Bright', 'Bem Clear']); // everyone
    expect(isMyStudent(as(db, phys), kid(db, 'Bem Clear'), db.settings.subjectRules)).toBe(false);
    expect(isMyStudent(as(db, form), kid(db, 'Bem Clear'), db.settings.subjectRules)).toBe(true);
    put(db, ADMIN, 'Bem Clear', 'Science');
    expect(list(db, 'Physics')).toEqual(['Ada Bright', 'Bem Clear']);
  });

  it('one student can be an exception, and junior classes take everything', () => {
    const { db, phys, two } = setup();
    run(db, ADMIN, 'addStudent', { name: 'Jun Junior', className: 'Year 7 Alpha', familyId: two });
    run(db, ADMIN, 'setSubjectRule', { subject: 'Physics', rule: ['Science'] });
    put(db, ADMIN, 'Ada Bright', 'Science');
    put(db, ADMIN, 'Bem Clear', 'Arts');
    expect(list(db, 'Physics', 'Year 7 Alpha')).toEqual(['Jun Junior']);
    expect(put(db, ADMIN, 'Jun Junior', 'Arts').ok).toBe(false);
    run(db, phys, 'setSubjectStudents', { className: 'Year 12 Alpha', subject: 'Physics', notTaking: [] });
    expect(list(db, 'Physics')).toEqual(['Ada Bright', 'Bem Clear']);
    expect(kid(db, 'Bem Clear').alsoTaking).toEqual(['Physics']);
  });

  it('a language is taken only by the students chosen for it, and keeps them when renamed', () => {
    const { db } = setup();
    run(db, ADMIN, 'editSubjects', { add: 'Igbo' });
    run(db, ADMIN, 'setSubjectRule', { subject: 'Igbo', rule: 'chosen' });
    expect(list(db, 'Igbo')).toEqual([]);
    run(db, ADMIN, 'setSubjectStudents', { className: 'Year 12 Alpha', subject: 'Igbo', notTaking: [kid(db, 'Bem Clear').id] });
    expect(list(db, 'Igbo')).toEqual(['Ada Bright']);
    run(db, ADMIN, 'editSubjects', { rename: { from: 'Igbo', to: 'Igbo Language' } });
    expect(list(db, 'Igbo Language')).toEqual(['Ada Bright']);
  });
});

describe('who sees it, and what follows from it', () => {
  it('parents get their own child’s result only', () => {
    const { db, phys, one } = setup();
    run(db, phys, 'checkHomework', { className: 'Year 12 Alpha', subject: 'Physics' });
    const mine = buildClientState(db, { id: 'p', name: 'P', role: 'parent', linkedEntities: { familyId: one } } as never);
    expect(mine.homework).toEqual([]);
    expect(mine.activities.filter((a) => a.homework).map((a) => a.studentName)).toEqual(['Ada Bright']);
    expect(mine.activities[0].description).toContain('Done: Physics');
    expect(buildClientState(db, as(db, phys)).homework).toHaveLength(1);
  });

  it('the daily summary tells only what was added that day', () => {
    const { db, one } = setup();
    const ada = kid(db, 'Ada Bright').id;
    const f = db.families.find((x) => x.id === one)!;
    for (const [subject, missed] of [['Physics', []], ['Chemistry', []], ['Biology', [ada]]] as const) run(db, ADMIN, 'checkHomework', { className: 'Year 12 Alpha', subject, missed });
    const e = entry(db, 'Ada Bright')!;
    const days = ['2027-01-11', '2027-01-12', '2027-01-13'];
    ['Physics', 'Chemistry', 'Biology'].forEach((s, i) => { e.homework!.items.find((x) => x.subject === s)!.at = `${days[i]}T09:00:00.000Z`; });
    const on = (d: string) => familyDay(f, db.activities, d, '16:00', { calendar: [], classes: db.classes })!.children[0];
    expect([on(days[0]).points, on(days[0]).didWell]).toEqual([20, true]);
    expect([on(days[1]).points, on(days[1]).didWell]).toEqual([0, true]); // still full marks
    expect([on(days[2]).points, on(days[2]).didWell]).toEqual([0, false]);
    expect(on(days[0]).reasons).toEqual(['homework, 1 of 1 done']);
    expect(summaryDayOf(e.homework!.items.find((x) => x.subject === 'Physics')!.at, '16:00')).toBe(days[0]);
  });

  it('ticking counts as recognition for the teacher’s reminder', () => {
    const { db, nurse } = setup();
    const day = '2026-09-16';
    const quiet = () => teachersWithoutAwards(db.teachers, [], day, [], db.classes, db.homework).map((t) => t.name);
    expect(quiet()).toContain('Nora Nest');
    run(db, nurse, 'checkHomework', { className: 'Nursery 2', subject: 'Phonics' });
    db.homework[0].at = `${day}T09:00:00.000Z`;
    expect(quiet()).not.toContain('Nora Nest');
  });

  it('a new week starts a new entry, and a new term closes the old homework', () => {
    const { db, phys } = setup();
    expect(weekOf('2027-01-17T12:00:00Z')).toBe('2027-01-11'); // Sunday belongs to the Monday before
    expect(weekOf('2027-01-18T12:00:00Z')).toBe('2027-01-18');
    run(db, phys, 'checkHomework', { className: 'Year 12 Alpha', subject: 'Physics' });
    const { id } = db.homework[0];
    run(db, ADMIN, 'startTerm', { name: 'Next Term', carryForwardPercent: 0 });
    expect(run(db, phys, 'checkHomework', { id }).message).toMatch(/earlier term/);
    run(db, phys, 'checkHomework', { className: 'Year 12 Alpha', subject: 'Physics', title: 'New' });
    expect(db.activities.filter((a) => a.homework && a.studentId === kid(db, 'Ada Bright').id)).toHaveLength(2);
    expect(scoreFamilies(db).find((f) => f.id === kid(db, 'Ada Bright').familyId)!.termlyScore).toBe(16);
    expect(schoolDay(db.homework[0].at)).toBe(schoolDay());
  });
});
