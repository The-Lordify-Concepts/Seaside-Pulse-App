import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildClientState, runAction, type ActionName, type Actor, type DbState } from '../engine';
import { attendanceTotal, attendanceWords, registerDays } from '../register';
import { badgesFor } from '../badges';
import { classBook } from '../classbook';
import { teachersWithoutAwards } from '../oversight';
import { familyDay } from '../summary';
import { ADMIN, as, makeDb as sampleDb } from './fixture';

const run = (db: DbState, id: string, name: ActionName, args: unknown) => runAction(db, as(db, id), name, args);
const kid = (db: DbState, name: string) => db.students.find((s) => s.name === name)!;
const entry = (db: DbState, name: string) => db.activities.find((a) => a.attendance && a.studentId === kid(db, name).id);
const Y12 = 'Year 12 Alpha';
const [MON, TUE, WED] = ['2027-01-18', '2027-01-19', '2027-01-20'];

const setup = () => {
  const db = sampleDb();
  run(db, ADMIN, 'setupSchoolClasses', {});
  db.activities = [];
  db.calendar = [];
  db.terms.find((t) => t.status === 'active')!.startedAt = '2027-01-11T07:00:00.000Z';
  const family = (title: string) => (run(db, ADMIN, 'addFamily', { displayTitle: title }).data as { familyId: string }).familyId;
  const [one, two] = [family('The Bright Family'), family('The Dove Family')];
  for (const [name, className, familyId] of [['Ada Bright', Y12, one], ['Bem Clear', Y12, two], ['Chi Dove', 'Nursery 2', two]]) run(db, ADMIN, 'addStudent', { name, className, familyId });
  const teacher = (name: string, jobs: object) => {
    run(db, ADMIN, 'addTeacher', { name, email: `${name.replace(/ /g, '.')}@x.edu`, ...jobs });
    return db.users.find((u) => u.name === name)!.id;
  };
  const phys = teacher('Phil Fizz', { teaching: [{ subject: 'Physics', className: Y12 }] });
  const form = teacher('Cora Class', { classTeacherOf: [Y12] });
  return { db, phys, form, one, ada: kid(db, 'Ada Bright').id, bem: kid(db, 'Bem Clear').id };
};

beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date(`${WED}T08:00:00Z`)); });
afterEach(() => vi.useRealTimers());

describe('the daily register', () => {
  it('gives 4 for on time, 2 for late and nothing for absent, in one entry a week', () => {
    const { db, form, ada, bem } = setup();
    for (const [date, late, absent] of [[MON, [], []], [TUE, [ada], [bem]], [WED, [], []]] as const) expect(run(db, form, 'takeRegister', { className: Y12, date, late, absent }).ok).toBe(true);
    expect(entry(db, 'Ada Bright')!.rawPoints).toBe(10);
    expect(entry(db, 'Bem Clear')!.rawPoints).toBe(8);
    expect(db.activities.filter((a) => a.attendance)).toHaveLength(2);
    expect(entry(db, 'Bem Clear')!.title).toMatch(/2 days on time, 1 day absent$/);
    expect(attendanceWords(attendanceTotal([entry(db, 'Ada Bright')!]))).toBe('In school 3 of 3 days, late on 1');
  });

  it('saving the same day again changes it, and removing it takes the points back', () => {
    const { db, form, ada, one } = setup();
    const score = () => db.families.find((f) => f.id === one)!.termlyScore;
    const { id } = run(db, form, 'takeRegister', { className: Y12 }).data as { id: string };
    const full = score();
    expect(full).toBeGreaterThan(0);
    run(db, form, 'takeRegister', { className: Y12, absent: [ada] });
    expect(db.registers).toHaveLength(1);
    expect(score()).toBe(0);
    run(db, form, 'takeRegister', { className: Y12 });
    expect(score()).toBe(full);
    expect(run(db, form, 'removeRegister', { id }).ok).toBe(true);
    expect(score()).toBe(0);
    expect(db.activities).toHaveLength(0);
  });

  it('keeps a correction made to the week when another day is marked', () => {
    const { db, form } = setup();
    run(db, form, 'takeRegister', { className: Y12, date: MON });
    entry(db, 'Ada Bright')!.rawPoints = 3; // the office took one off
    run(db, form, 'takeRegister', { className: Y12, date: TUE });
    expect(entry(db, 'Ada Bright')!.rawPoints).toBe(7);
  });

  it('is for the class teacher, not for subject teachers, parents or another class', () => {
    const { db, phys, form } = setup();
    expect(run(db, phys, 'takeRegister', { className: Y12 }).ok).toBe(false);
    expect(run(db, form, 'takeRegister', { className: 'Nursery 2' }).ok).toBe(false);
    for (const u of db.users.filter((x) => x.role === 'parent' || x.role === 'student')) expect(run(db, u.id, 'takeRegister', { className: Y12 }).ok).toBe(false);
    const { id } = run(db, ADMIN, 'takeRegister', { className: Y12 }).data as { id: string };
    expect(run(db, phys, 'removeRegister', { id }).ok).toBe(false);
    expect(db.registers).toHaveLength(1);
  });

  it('takes only real school days in this term, up to today', () => {
    const { db, form } = setup();
    db.calendar = [{ id: 'h', title: 'Holiday', startsOn: TUE, noSchool: true } as never];
    for (const date of [TUE, '2027-01-17', '2027-01-21', '2027-01-08', 'yesterday', '', null]) expect(run(db, form, 'takeRegister', { className: Y12, date }).ok, String(date)).toBe(false);
    expect(registerDays(db.calendar, 'Secondary School', '2027-01-11T07:00:00Z', WED)).toEqual([WED, MON, '2027-01-15', '2027-01-14', '2027-01-13', '2027-01-12', '2027-01-11']);
  });

  it('attendance cannot be given by hand as well on a day that is marked', () => {
    const { db, form, ada, bem } = setup();
    const give = () => run(db, form, 'batchAwardPoints', { studentIds: [ada, bem], categoryId: 'attendance_punctuality', title: 'Early', points: 10 });
    run(db, form, 'takeRegister', { className: Y12, absent: [bem] });
    expect(give().ok).toBe(false);
    expect(db.activities.reduce((n, a) => n + a.rawPoints, 0)).toBe(4);
  });

  it('a child who changes class is marked once a day and keeps earlier marks', () => {
    const { db, form, ada } = setup();
    run(db, form, 'takeRegister', { className: Y12 });
    db.students.find((s) => s.id === ada)!.className = 'Year 12 Beta';
    expect(run(db, ADMIN, 'takeRegister', { className: 'Year 12 Beta' }).ok).toBe(false); // already marked today
    run(db, form, 'takeRegister', { className: Y12, late: [ada] });
    expect(entry(db, 'Ada Bright')!.rawPoints).toBe(2);
  });

  it('only a week on time every day counts towards On Time Star', () => {
    const { db, form, ada, bem } = setup();
    const star = (id: string) => badgesFor(['punctuality'], db.activities.filter((a) => a.studentId === id))[0].value;
    run(db, form, 'takeRegister', { className: Y12, date: MON });
    expect(star(ada)).toBe(0);
    run(db, form, 'takeRegister', { className: Y12, date: TUE, late: [bem] });
    run(db, form, 'takeRegister', { className: Y12, date: WED });
    expect([star(ada), star(bem)]).toEqual([1, 0]);
  });

  it('staff of the class see the register, a family sees only its own child', () => {
    const { db, form, phys } = setup();
    run(db, form, 'takeRegister', { className: Y12 });
    const see = (id: string) => buildClientState(db, as(db, id));
    expect(see(form).registers).toHaveLength(1);
    expect(see(phys).registers).toHaveLength(1);
    const other = { ...as(db, form), id: 'p', role: 'parent', linkedEntities: { familyId: kid(db, 'Ada Bright').familyId } } as unknown as Actor;
    const parent = buildClientState(db, other);
    expect(parent.registers).toEqual([]);
    expect(parent.activities.map((a) => a.studentName)).toEqual(['Ada Bright']);
  });

  it('shows in the class record, the daily summary and the award reminder', () => {
    const { db, form, ada, bem, one } = setup();
    run(db, form, 'takeRegister', { className: Y12, absent: [ada] });
    const rows = classBook(Y12, db.students, db.activities, [], {}, { week: MON }).rows;
    expect(rows.find((r) => r.student.id === ada)!.attendance).toEqual({ days: 1, onTime: 0, late: 0, absent: 1 });
    expect(rows.find((r) => r.student.id === bem)!.points).toBe(4);
    const day = (id: string) => familyDay(db.families.find((f) => f.id === id)!, db.activities, WED, '16:00', db)!;
    expect(day(one).children[0]).toMatchObject({ points: 0, didWell: false, words: 'Ada was marked absent from school.' });
    expect(day(kid(db, 'Bem Clear').familyId).children.find((c) => c.id === bem)).toMatchObject({ points: 4, reasons: ['in school on time'] });
    expect(teachersWithoutAwards(db.teachers, [], WED, [], db.classes, db.registers).map((t) => t.name)).not.toContain('Cora Class');
  });
});
