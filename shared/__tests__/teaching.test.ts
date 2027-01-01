import { describe, expect, it } from 'vitest';
import { buildClientState, runAction, type ActionName, type DbState } from '../engine';
import { teachersWithoutAwards } from '../oversight';
import { ADMIN, as, makeDb as sampleDb } from './fixture';
import { homeworkSubjects, jobLines, jobsOf, shortClasses, splitClasses } from '../teaching';

const makeDb = (): DbState => {
  const db = sampleDb();
  const boss = (id: string) => as(db, id);
  runAction(db, boss(ADMIN), 'setupSchoolClasses', {});
  const family = db.families[0].id;
  for (const [name, className] of [['Ada Bright', 'Year 12 Alpha'], ['Bem Clear', 'Year 7 Alpha'], ['Chi Dove', 'Nursery 2'], ['Dan East', 'Year 7 Beta']]) {
    runAction(db, boss(ADMIN), 'addStudent', { name, className, familyId: family });
  }
  return db;
};
const GRADE = 'user-section-grade';
const HEAD = 'user-exec-head';
const run = (db: DbState, id: string, name: ActionName, args: unknown) => runAction(db, as(db, id), name, args);
const kid = (db: DbState, name: string) => db.students.find((s) => s.name === name)!;
const secondary = [7, 8, 9, 10, 11, 12].flatMap((n) => [`Year ${n} Alpha`, `Year ${n} Beta`]);
const teach = (subject: string, classes: string[]) => classes.map((className) => ({ subject, className }));
const award = (db: DbState, by: string, child: string, categoryId: string, extra = {}) => run(db, by, 'awardPoints', { familyId: kid(db, child).familyId, studentId: kid(db, child).id, categoryId, title: 'Good work', description: '', points: 5, ...extra });

const addTeacher = (db: DbState, name: string, jobs: object, by = ADMIN) => {
  const r = run(db, by, 'addTeacher', { name, email: `${name.toLowerCase().replace(/ /g, '.')}@x.edu`, ...jobs });
  return { r, id: db.users.find((u) => u.name === name)?.id || '' };
};

describe('one login with several jobs', () => {
  it('a super admin is also a class teacher and teaches two subjects', () => {
    const db = makeDb();
    const r = run(db, ADMIN, 'setTeaching', { userId: ADMIN, classTeacherOf: ['Year 12 Alpha'], teaching: [...teach('Physics', secondary), ...teach('Mathematics', ['Year 9 Alpha'])] });
    expect(r.ok).toBe(true);
    const me = as(db, ADMIN);
    expect(me.role).toBe('admin');
    expect(jobLines(jobsOf(me))).toEqual(['Class teacher of Year 12 Alpha', 'Physics: Year 7 to 12', 'Mathematics: Year 9 Alpha']);
    expect(db.teachers.filter((t) => t.leaderUserId === ADMIN)).toHaveLength(1);
    // still the super admin
    expect(run(db, ADMIN, 'updateSettings', { patch: { publicTopCount: 4 } }).ok).toBe(true);
    // saving again changes the same record
    run(db, ADMIN, 'setTeaching', { userId: ADMIN, classTeacherOf: [], teaching: teach('Physics', ['Year 7 Alpha']) });
    expect(db.teachers.filter((t) => t.leaderUserId === ADMIN)).toHaveLength(1);
    expect(db.classes.find((c) => c.name === 'Year 12 Alpha')!.teacherIds).toEqual([]);
  });

  it('a section head can teach in another section without running it', () => {
    const db = makeDb();
    run(db, ADMIN, 'setTeaching', { userId: GRADE, classTeacherOf: [], teaching: teach('French', ['Year 7 Alpha']) });
    expect(award(db, GRADE, 'Bem Clear', 'participation').ok).toBe(true);
    expect(award(db, GRADE, 'Bem Clear', 'attendance_punctuality').ok).toBe(false);
    expect(award(db, GRADE, 'Ada Bright', 'participation').ok).toBe(false);
    expect(run(db, GRADE, 'updateStudent', { id: kid(db, 'Bem Clear').id, className: 'Year 8 Alpha' }).ok).toBe(false);
    expect(run(db, GRADE, 'setStudentActive', { id: kid(db, 'Bem Clear').id, active: false }).ok).toBe(false);
    const seen = buildClientState(db, as(db, GRADE)).students.map((s) => s.name);
    expect(seen).toContain('Bem Clear');
    expect(seen).not.toContain('Ada Bright');
  });

  it('a school leader who teaches may award those students and nobody else', () => {
    const db = makeDb();
    expect(award(db, HEAD, 'Bem Clear', 'participation').ok).toBe(false);
    run(db, ADMIN, 'setTeaching', { userId: HEAD, teaching: teach('Biology', ['Year 7 Alpha']) });
    expect(award(db, HEAD, 'Bem Clear', 'participation').ok).toBe(true);
    expect(award(db, HEAD, 'Ada Bright', 'participation').ok).toBe(false);
  });

  it('only the super admin decides what a leader teaches', () => {
    const db = makeDb();
    expect(run(db, GRADE, 'setTeaching', { userId: GRADE, teaching: teach('French', ['Grade 3']) }).ok).toBe(false);
    run(db, ADMIN, 'setTeaching', { userId: ADMIN, teaching: teach('French', ['Grade 3']) });
    const t = db.teachers.find((x) => x.leaderUserId === ADMIN)!;
    expect(run(db, GRADE, 'setTeaching', { teacherId: t.id, teaching: [] }).ok).toBe(false);
    expect(run(db, GRADE, 'assignTeacher', { teacherId: t.id, classNames: [] }).ok).toBe(false);
    expect(run(db, ADMIN, 'setTeaching', { userId: 'user-parent-nobody', teaching: [] }).ok).toBe(false);
  });
});

describe('class teachers and subject teachers', () => {
  it('a subject teacher awards homework in the subject, but not the register', () => {
    const db = makeDb();
    const { id } = addTeacher(db, 'Phil Fizz', { teaching: teach('Physics', ['Year 7 Alpha', 'Year 12 Alpha']) });
    expect(award(db, id, 'Bem Clear', 'assignments').ok).toBe(true);
    expect(db.activities[0].subject).toBe('Physics');
    expect(award(db, id, 'Bem Clear', 'behaviour_character').ok).toBe(true);
    expect(award(db, id, 'Bem Clear', 'attendance_punctuality').message).toMatch(/class teacher/);
    expect(award(db, id, 'Dan East', 'assignments').ok).toBe(false); // 7 Beta is not taught
  });

  it('a class teacher keeps the register, and names a subject only when they choose one', () => {
    const db = makeDb();
    const { id } = addTeacher(db, 'Cora Class', { classTeacherOf: ['Year 7 Alpha'], teaching: teach('Chemistry', ['Year 7 Alpha']) });
    expect(award(db, id, 'Bem Clear', 'attendance_punctuality').ok).toBe(true);
    award(db, id, 'Bem Clear', 'participation');
    expect(db.activities[0].subject).toBeUndefined();
    award(db, id, 'Bem Clear', 'participation', { subject: 'Chemistry' });
    expect(db.activities[0].subject).toBe('Chemistry');
    award(db, id, 'Bem Clear', 'participation', { subject: 'Physics' }); // not theirs
    expect(db.activities[0].subject).toBeUndefined();
  });

  it('homework comes from the subject teacher or the class teacher, and the subject teacher ticks it', () => {
    const db = makeDb();
    const phys = addTeacher(db, 'Phil Fizz', { teaching: teach('Physics', ['Year 7 Alpha']) }).id;
    const form = addTeacher(db, 'Cora Class', { classTeacherOf: ['Year 7 Alpha'] }).id;
    const nurse = addTeacher(db, 'Nora Nest', { classTeacherOf: ['Nursery 2'] }).id;
    const send = (by: string, className: string, subject: string) => run(db, by, 'sendAssignment', { className, subject, title: 'Page 4', details: '' });
    expect(send(phys, 'Year 7 Alpha', 'Physics').ok).toBe(true);
    expect(send(phys, 'Year 7 Alpha', '').ok).toBe(true);
    expect(db.messages[0].assignment?.subject).toBe('Physics');
    expect(send(phys, 'Year 7 Alpha', 'Chemistry').ok).toBe(false);
    expect(send(form, 'Year 7 Alpha', 'Physics').ok).toBe(true);
    expect(send(form, 'Year 7 Beta', 'Physics').ok).toBe(false);
    const assignmentId = db.messages[0].id;
    expect(buildClientState(db, as(db, phys)).messages.some((m) => m.id === assignmentId)).toBe(true);
    expect(run(db, form, 'checkHomework', { assignmentId, missed: [] }).ok).toBe(false);
    expect(run(db, phys, 'checkHomework', { assignmentId, missed: [] }).ok).toBe(true);
    expect(send(nurse, 'Nursery 2', 'Phonics').ok).toBe(true);
  });

  it('teachers from before this keep everything they could do', () => {
    const db = makeDb();
    const { id } = addTeacher(db, 'Old Hand', { assignedClasses: ['Year 7 Alpha', 'Nursery 2'] });
    expect(jobLines(jobsOf(as(db, id)))).toEqual(['Class teacher of Nursery 2', 'Year 7 Alpha']);
    expect(award(db, id, 'Bem Clear', 'attendance_punctuality').ok).toBe(true);
    expect(homeworkSubjects(jobsOf(as(db, id)), 'Year 7 Alpha')).toBe('any');
    expect(run(db, id, 'sendAssignment', { className: 'Year 7 Alpha', subject: 'Drama', title: 'Learn lines' }).ok).toBe(true);
  });

  it('a head of section changes only their own classes', () => {
    const db = makeDb();
    const { id } = addTeacher(db, 'Fay French', { classTeacherOf: ['Year 7 Alpha'], teaching: teach('French', ['Year 7 Alpha', 'Grade 3']) });
    const teacherId = as(db, id).linkedEntities.teacherId;
    expect(run(db, GRADE, 'setTeaching', { teacherId, teaching: teach('French', ['Grade 4']) }).ok).toBe(true);
    expect(jobLines(jobsOf(as(db, id)))).toEqual(['Class teacher of Year 7 Alpha', 'French: Grade 4, Year 7 Alpha']);
    expect(run(db, GRADE, 'setTeaching', { teacherId, teaching: teach('French', ['Grade 4', 'Year 9 Alpha']) }).ok).toBe(false);
    expect(run(db, GRADE, 'setTeaching', { teacherId, classTeacherOf: ['Year 7 Beta'], teaching: teach('French', ['Grade 4']) }).ok).toBe(false);
    expect(addTeacher(db, 'New One', { teaching: teach('Music', ['Year 7 Alpha']) }, GRADE).r.ok).toBe(false);
    expect(addTeacher(db, 'New Two', { teaching: teach('Music', ['Grade 4']) }, GRADE).r.ok).toBe(true);
  });

  it('reminds class teachers every day, but not people who only teach a subject', () => {
    const db = makeDb();
    addTeacher(db, 'Phil Fizz', { teaching: teach('Physics', secondary) });
    addTeacher(db, 'Cora Class', { classTeacherOf: ['Year 7 Alpha'] });
    const names = teachersWithoutAwards(db.teachers, [], '2026-09-16', [], db.classes).map((t) => t.name);
    expect(names).toContain('Cora Class');
    expect(names).not.toContain('Phil Fizz');
  });

  it('teachers and parents cannot change who teaches what', () => {
    const db = makeDb();
    const { id } = addTeacher(db, 'Phil Fizz', { teaching: teach('Physics', ['Year 7 Alpha']) });
    const teacherId = as(db, id).linkedEntities.teacherId;
    expect(run(db, id, 'setTeaching', { teacherId, teaching: teach('Physics', secondary) }).ok).toBe(false);
    expect(run(db, id, 'editSubjects', { add: 'Magic' }).ok).toBe(false);
  });
});

describe('the list of subjects', () => {
  it('is added to, renamed everywhere, and protected while taught', () => {
    const db = makeDb();
    const { id } = addTeacher(db, 'Phil Fizz', { teaching: teach('Physics', ['Year 7 Alpha']) });
    expect(run(db, ADMIN, 'editSubjects', { add: ' Phonics ' }).ok).toBe(true);
    expect(run(db, ADMIN, 'editSubjects', { add: 'phonics' }).ok).toBe(false);
    expect(run(db, ADMIN, 'editSubjects', { remove: 'Physics' }).ok).toBe(false);
    expect(run(db, ADMIN, 'editSubjects', { rename: { from: 'Physics', to: 'Applied Physics' } }).ok).toBe(true);
    expect(jobLines(jobsOf(as(db, id)))).toEqual(['Applied Physics: Year 7 Alpha']);
    expect(run(db, ADMIN, 'editSubjects', { remove: 'Phonics' }).ok).toBe(true);
    // other settings cannot overwrite the list
    run(db, ADMIN, 'updateSettings', { patch: { subjects: [] } });
    expect(db.settings.subjects).toContain('Applied Physics');
    expect(addTeacher(db, 'Mia Magic', { teaching: teach('Magic', ['Year 7 Alpha']) }).r.ok).toBe(false);
  });
});

describe('a file of who teaches what', () => {
  it('joins the rows of one teacher, understands short names, and reaches a leader’s own login', () => {
    const db = makeDb();
    const boss = as(db, ADMIN);
    const users = db.users.length;
    const r = run(db, ADMIN, 'importTeachers', { rows: [
      { name: 'Phil Fizz', email: 'phil@x.edu', classTeacher: 'Year 11 Beta', subject: 'Physics', classes: 'Year 7 to 12' },
      { name: 'Phil Fizz', subject: 'maths', classes: 'Year 9 Alpha, 10' },
      { name: boss.name, subject: 'Chemistry', classes: 'Yr 12' },
      { name: 'Nora Nest', classTeacher: 'Nursery 2' },
      { name: 'Ola Odd', subject: 'Robotics', classes: 'Grade 1-3' },
      { name: 'Lost Row', subject: 'French' },
      { name: 'Phil Fizz', email: 'other@x.edu', subject: 'Music', classes: 'Grade 1' }
    ] });
    const d = r.data as { added: number; updated: number; errors: string[] };
    expect([d.added, d.updated]).toEqual([4, 2]);
    expect(db.users.length).toBe(users + 4);
    const lines = (name: string) => jobLines(jobsOf(db.users.find((u) => u.name === name)));
    expect(lines('Phil Fizz')).toEqual(['Class teacher of Year 11 Beta', 'Physics: Year 7 to 12', 'Mathematics: Year 9 Alpha, Year 10']);
    expect(lines(boss.name)).toEqual(['Chemistry: Year 12']);
    expect(lines('Nora Nest')).toEqual(['Class teacher of Nursery 2']);
    expect(lines('Ola Odd')).toEqual(['Robotics: Grade 1 to 3']);
    expect(d.errors).toHaveLength(3);
    expect(d.errors.join(' ')).toMatch(/Robotics.*added/);
  });

  it('reads classes the way people write them', () => {
    expect(splitClasses('Year 7-9; Grade 1 to 2')).toEqual(['Year 7', 'Year 8', 'Year 9', 'Grade 1', 'Grade 2']);
    expect(splitClasses('Year 7 Alpha / Beta and Nursery 1')).toEqual(['Year 7 Alpha', 'Year 7 Beta', 'Nursery 1']);
    expect(splitClasses('Year 7, 8, 9 Alpha')).toEqual(['Year 7', 'Year 8', 'Year 9 Alpha']);
    expect(shortClasses([...secondary, 'Nursery 1', 'Grade 3'])).toBe('Nursery 1, Grade 3, Year 7 to 12');
    expect(shortClasses(['Year 7 Alpha', 'Year 9 Alpha', 'Year 9 Beta'])).toBe('Year 7 Alpha, Year 9');
  });
});

describe('clearing the sample school', () => {
  it('also clears what the administrators taught', () => {
    const db = makeDb();
    run(db, ADMIN, 'setTeaching', { userId: ADMIN, teaching: teach('Physics', ['Year 7 Alpha']) });
    run(db, ADMIN, 'clearSampleData', { confirm: 'CLEAR' });
    expect(jobLines(jobsOf(as(db, ADMIN)))).toEqual([]);
    expect(as(db, ADMIN).linkedEntities.teacherId).toBeUndefined();
  });
});
