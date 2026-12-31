import { describe, expect, it } from 'vitest';
import { buildClientState, runAction, type ActionName, type DbState } from '../engine';
import { classBook, needsAWord, subjectRecords, type Period } from '../classbook';
import { weekOf } from '../homework';
import { ADMIN, as, makeDb } from './fixture';

const run = (db: DbState, id: string, name: ActionName, args: unknown) => { const r = runAction(db, as(db, id), name, args); expect(r.ok, r.message).toBe(true); return r; };
const kid = (db: DbState, name: string) => db.students.find((s) => s.name === name)!;
const Y12 = 'Year 12 Alpha';

const setup = () => {
  const db = makeDb();
  run(db, ADMIN, 'setupSchoolClasses', {});
  db.activities = [];
  const family = (title: string) => (run(db, ADMIN, 'addFamily', { displayTitle: title }).data as { familyId: string }).familyId;
  const [one, two] = [family('The Bright Family'), family('The Clear Family')];
  for (const [name, className, familyId] of [['Ada Bright', Y12, one], ['Bem Clear', Y12, two], ['Chi Clear', 'Nursery 2', two]]) run(db, ADMIN, 'addStudent', { name, className, familyId });
  const teacher = (name: string, jobs: object) => { run(db, ADMIN, 'addTeacher', { name, email: `${name.replace(/ /g, '.')}@x.edu`, ...jobs }); return db.users.find((u) => u.name === name)!.id; };
  const phys = teacher('Phil Fizz', { teaching: [{ subject: 'Physics', className: Y12 }] });
  const math = teacher('Mary Sums', { teaching: [{ subject: 'Mathematics', className: Y12 }] });
  const nurse = teacher('Nora Nest', { classTeacherOf: ['Nursery 2'] });
  const form = teacher('Cora Class', { classTeacherOf: [Y12] });
  run(db, ADMIN, 'addParent', { name: 'Pa Bright', email: 'pa@x.edu', familyId: one, createAccount: true });
  const parent = db.users.find((u) => u.name === 'Pa Bright')!.id;
  const book = (who: string, period: Period = 'term', cls = Y12) => { const s = buildClientState(db, as(db, who)); return classBook(cls, s.students, s.activities, s.classTeam, s.settings.subjectRules, period); };
  return { db, phys, math, nurse, form, parent, book };
};

describe('the class record', () => {
  it('the class teacher sees every subject, whoever teaches it', () => {
    const { db, phys, math, form, book } = setup();
    const bem = kid(db, 'Bem Clear').id;
    run(db, phys, 'checkHomework', { className: Y12, subject: 'Physics', title: 'A', missed: [bem] });
    run(db, phys, 'checkHomework', { className: Y12, subject: 'Physics', title: 'B', excused: [bem] });
    run(db, math, 'checkHomework', { className: Y12, subject: 'Mathematics', title: 'C', missed: [bem] });
    const b = book(form);
    expect(b.subjects).toEqual([{ subject: 'Mathematics', teachers: ['Mary Sums'], set: 2, done: 1 }, { subject: 'Physics', teachers: ['Phil Fizz'], set: 3, done: 2 }]);
    const [ada, bemRow] = b.rows;
    expect([ada.done, ada.set, needsAWord(ada)]).toEqual([3, 3, false]);
    expect([bemRow.done, bemRow.set, needsAWord(bemRow)]).toEqual([0, 2, true]);
    expect(bemRow.records.find((r) => r.subject === 'Physics')).toMatchObject({ set: 1, done: 0, absent: 1 });
    expect(b.quiet).toEqual([]);
  });

  it('names the subjects with nothing ticked, and leaves out students who do not take one', () => {
    const { db, phys, form, book } = setup();
    expect(book(form).quiet.map((q) => q.subject)).toEqual(['Mathematics', 'Physics']);
    run(db, ADMIN, 'setSubjectRule', { subject: 'Physics', rule: ['Science'] });
    run(db, ADMIN, 'setDepartments', { className: Y12, departments: { [kid(db, 'Ada Bright').id]: 'Science', [kid(db, 'Bem Clear').id]: 'Arts' } });
    run(db, phys, 'checkHomework', { className: Y12, subject: 'Physics' });
    const b = book(form);
    expect(b.quiet.map((q) => q.subject)).toEqual(['Mathematics']);
    expect(b.rows.map((r) => r.records.some((x) => x.subject === 'Physics'))).toEqual([true, false]);
  });

  it('this week leaves out earlier weeks', () => {
    const { db, phys, form, book } = setup();
    run(db, phys, 'checkHomework', { className: Y12, subject: 'Physics' });
    const last = '2020-01-06';
    expect(book(form, { week: weekOf() }).rows[0].set).toBe(1);
    expect(book(form, { week: last }).rows[0]).toMatchObject({ set: 0, points: 0 });
  });

  it('a parent sees their own child only, with praise next to the subject, and names but no contacts', () => {
    const { db, phys, nurse, parent } = setup();
    const ada = kid(db, 'Ada Bright');
    run(db, phys, 'checkHomework', { className: Y12, subject: 'Physics', title: 'Waves' });
    run(db, phys, 'awardPoints', { familyId: ada.familyId, studentId: ada.id, categoryId: 'projects', title: 'Great model', points: 10 });
    run(db, nurse, 'checkHomework', { className: 'Nursery 2', subject: 'Phonics' });
    const s = buildClientState(db, as(db, parent));
    const r = subjectRecords(s.students[0], s.activities.filter((a) => a.studentId === ada.id), s.classTeam, s.settings.subjectRules);
    expect(r.map((x) => x.subject)).toEqual(['Mathematics', 'Physics']);
    expect(r[1]).toMatchObject({ teachers: ['Phil Fizz'], set: 1, done: 1, points: 10 });
    expect(s.classTeam.map((m) => m.className)).toEqual([Y12, Y12, Y12]);
    expect(Object.keys(Object.assign({}, ...s.classTeam)).sort()).toEqual(['className', 'name', 'subject']);
    expect(s.homework).toEqual([]); // never the whole class's results
    expect(JSON.stringify(s)).not.toContain('Bem Clear');
  });

  it('in Nursery the class teacher is shown for every subject', () => {
    const { db, nurse, book } = setup();
    run(db, nurse, 'checkHomework', { className: 'Nursery 2', subject: 'Phonics' });
    expect(book(nurse, 'term', 'Nursery 2').rows[0].records).toMatchObject([{ subject: 'Phonics', teachers: ['Nora Nest'], set: 1, done: 1 }]);
  });
});
