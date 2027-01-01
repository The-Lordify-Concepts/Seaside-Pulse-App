import { describe, expect, it } from 'vitest';
import { runAction, type ActionName, type DbState, type SetupCheck } from '../engine';
import { toCsv, parseCsv } from '../csv';
import { SETUP_FILES, SETUP_ORDER, blankFile, readSetup, recognise, sharedSurnames, withFamilies, type SetupKind, type SetupRow } from '../setup';
import { jobLines, jobsOf } from '../teaching';
import { parseSchoolClass } from '../school';
import { ADMIN, as, makeDb } from './fixture';

const run = (db: DbState, name: ActionName, args: unknown, by = ADMIN) => runAction(db, as(db, by), name, args);
const errorsOf = (r: { data?: unknown }) => (r.data as { errors: string[] }).errors;
const now = (db: DbState) => ({ subjects: db.settings.subjects, rules: db.settings.subjectRules, students: db.students });
const SCHOOL: Record<SetupKind, string> = {
  subjects: 'Subject,Taken by\nHome Economics,Everyone\nRobotics,Science; Arts\nFrench,Chosen students\nMaths,\nDrama,Wizards',
  leaders: 'Name,Email,Position\nHope Lead,hope@x.edu,Head of Schools\nNina Nurse,nina@x.edu,Head of Nursery\nSly Boss,sly@x.edu,Super Admin',
  students: 'First name,Surname,Class,Arm,Department\nAmaka,Zed,Year 10,Alpha,science\nBisi,Zed,Grade 2,,\nCy,Quill,JSS 1,Beta,Arts',
  parents: 'Name,Child,Class,Arm,Phone\nMrs Zed,Amaka Zed,Year 10,Alpha,8031234567\nMr Lost,No Child,Grade 1,,',
  teachers: 'Name,Email,Class teacher of,Subject,Classes\nGrace Home,grace@x.edu,,Home Economics,Grade School; Junior Secondary School\nHope Lead,,,Robotics,SS 1 to 3\nWide Claim,wide@x.edu,Grade School,,',
  departments: 'Name,Class,Department\nAmaka Zed,Year 10,Commercial\nCy Quill,Year 7 Beta,Arts',
  calendar: 'Date,Activity,Section\n25/01/2027,Open Day,\n01/02/2027,Mock exams,Secondary School\nsomeday,Lost day,'
};
const files = (kinds: readonly SetupKind[] = SETUP_ORDER) => kinds.map((kind) => {
  const { rows } = readSetup(kind, parseCsv(SCHOOL[kind]));
  return { kind, rows: kind === 'students' ? withFamilies(rows as SetupRow[], new Set(['The Zed Family'])) : rows };
});

describe('files that set up the school', () => {
  it('a teacher can take one subject across two sections', () => {
    const db = makeDb();
    const r = run(db, 'importTeachers', files(['teachers'])[0]);
    const grace = db.users.find((u) => u.name === 'Grace Home');
    expect(jobLines(jobsOf(grace))).toEqual(['Home Economics: Grade 1 to 5, Year 7 to 9']);
    expect(errorsOf(r).join(' ')).toMatch(/“Grade School” is many classes/);
    expect(db.users.find((u) => u.name === 'Wide Claim')!.linkedEntities.classTeacherOf || []).toEqual([]);
  });

  it('knows each file by its columns, and its own blank file by heart', () => {
    const db = makeDb();
    for (const k of SETUP_ORDER) {
      expect(recognise(parseCsv(SCHOOL[k]), 'Book1.csv'), k).toBe(k);
      expect(recognise(parseCsv(toCsv(blankFile(k, now(db)))), 'Book1.csv'), `blank ${k}`).toBe(k);
    }
    expect(recognise([['Colour', 'Size']])).toBeUndefined();
  });

  it('never saves the example rows, and keeps the row numbers of the file', () => {
    for (const k of SETUP_ORDER.filter((x) => SETUP_FILES[x].blank.length > 1)) {
      const r = readSetup(k, SETUP_FILES[k].blank);
      expect([r.rows.length, r.examples, r.problems.length], k).toEqual([0, SETUP_FILES[k].blank.length - 1, 0]);
    }
    const cal = readSetup('calendar', [...SETUP_FILES.calendar.blank, ['never', '', 'Party', '', '', '', '']]);
    expect(cal.problems[0]).toMatch(/^Row 4/);
    const db = makeDb();
    const t = readSetup('leaders', [...SETUP_FILES.leaders.blank, ['No Job', 'no@x.edu', 'Cook']]);
    expect(errorsOf(run(db, 'importLeaders', { rows: t.rows }))[0]).toMatch(/^Row 4/);
  });

  it('checks every file together and saves nothing', () => {
    const db = makeDb();
    const before = JSON.stringify({ ...db, families: undefined });
    const r = run(db, 'checkSetup', { files: files().reverse() });
    expect(r.ok).toBe(true);
    expect(JSON.stringify({ ...db, families: undefined })).toBe(before);
    const got = Object.fromEntries((r.data as { files: SetupCheck[] }).files.map((f) => [f.kind, f]));
    expect(Object.keys(got)).toEqual([...SETUP_ORDER]);
    expect([got.subjects.added, got.leaders.added, got.students.added, got.parents.added, got.calendar.added]).toEqual([2, 2, 3, 1, 2]);
    expect(got.parents.errors).toHaveLength(1); // the other parent's child is only in the students file
    expect(got.leaders.errors.join()).toMatch(/Super Admin.*by hand/);
    expect(got.teachers.updated).toBe(1);
    expect(got.departments.errors.join()).toMatch(/Departments start in Year 10/);
  });

  it('what the check says is what happens', () => {
    const db = makeDb();
    const said = (run(db, 'checkSetup', { files: files() }).data as { files: SetupCheck[] }).files;
    const did = files().map(({ kind, rows }) => {
      if (kind === 'calendar') { const n = db.calendar.length; run(db, 'importEvents', { events: rows }); return { kind, added: db.calendar.length - n, updated: 0, errors: [] }; }
      const d = run(db, `import${kind[0].toUpperCase()}${kind.slice(1)}` as ActionName, { rows }).data as SetupCheck;
      return { kind, added: d.added, updated: d.updated || 0, errors: d.errors };
    });
    expect(did).toEqual(said);
    const amaka = db.students.find((s) => s.name === 'Amaka Zed')!;
    expect([amaka.className, amaka.department]).toEqual(['Year 10 Alpha', 'Commercial']);
    expect(db.settings.subjectRules).toMatchObject({ Robotics: ['Science', 'Arts'], French: 'chosen' });
    expect(db.settings.subjects.filter((s) => /^math/i.test(s))).toEqual(['Mathematics']);
    expect(db.users.find((u) => u.name === 'Hope Lead')!.role).toBe('executive');
    expect(jobLines(jobsOf(db.users.find((u) => u.name === 'Hope Lead')))).toEqual(['Robotics: Year 10 to 12']);
    expect(db.users.some((u) => u.name === 'Sly Boss')).toBe(false);
  });

  it('brothers and sisters are confirmed by a person before a parent is linked', () => {
    const db = makeDb();
    const rows = readSetup('students', parseCsv(SCHOOL.students)).rows as SetupRow[];
    expect(sharedSurnames(rows, [])).toEqual([{ title: 'The Zed Family', children: ['Amaka Zed (Year 10 Alpha)', 'Bisi Zed (Grade 2)'] }]);
    // a child loaded earlier, from another section's file, is asked about too
    const zed = (name: string, className: string) => [{ displayTitle: 'the zed family', children: [{ name, className }] }];
    expect(sharedSurnames(rows.slice(0, 1), zed('Dan Zed', 'Nursery 1'))).toEqual([{ title: 'The Zed Family', children: ['Dan Zed (Nursery 1, already in PULSE)', 'Amaka Zed (Year 10 Alpha)'] }]);
    expect(sharedSurnames(rows.slice(0, 1), zed('Amaka Zed', 'Year 10 Alpha'))).toEqual([]); // the same file again
    const parents = files(['parents'])[0];
    const unsure = run(db, 'checkSetup', { files: [{ kind: 'students', rows }, parents] }).data as { files: SetupCheck[] };
    expect(unsure.files[1].added).toBe(0);
    expect(unsure.files[1].errors[0]).toMatch(/has not been checked yet/);
  });

  it('is for the super admin only', () => {
    const db = makeDb();
    const other = db.users.find((u) => u.role === 'teacher')!.id;
    for (const name of ['checkSetup', 'importSubjects', 'importLeaders', 'importDepartments'] as ActionName[]) {
      for (const by of [other, 'user-section-grade', 'user-exec-head']) expect(run(db, name, { files: files(), rows: [] }, by).ok, `${name} ${by}`).toBe(false);
    }
  });

  it('the filled blank files of subjects and departments change nothing by themselves', () => {
    const db = makeDb();
    run(db, 'importStudents', files(['students'])[0]);
    const s = readSetup('subjects', parseCsv(toCsv(blankFile('subjects', now(db)))));
    expect(run(db, 'importSubjects', { rows: s.rows }).data).toMatchObject({ added: 0, updated: 0, errors: [] });
    const d = readSetup('departments', parseCsv(toCsv(blankFile('departments', now(db)))));
    expect(run(db, 'importDepartments', { rows: d.rows }).data).toMatchObject({ updated: 0, errors: [] });
  });

  it('reads files saved with semicolons, and JSS and SS classes', () => {
    expect(parseCsv('Name;Classes\nA;"Year 7; Year 8"')).toEqual([['Name', 'Classes'], ['A', 'Year 7; Year 8']]);
    expect(parseCsv('Name\tClass\nA, B\tGrade 1')).toEqual([['Name', 'Class'], ['A, B', 'Grade 1']]);
    expect(parseSchoolClass('JSS 3 Alpha')).toMatchObject({ name: 'Year 9 Alpha' });
    expect(parseSchoolClass('SS2', 'B')).toMatchObject({ name: 'Year 11 Beta' });
  });
});

describe('a blank file for each section', () => {
  it('reads every section blank as examples only, and each one is recognised', async () => {
    const { SECTION_FILES, SECTION_KEYS, readSetup, recognise } = await import('../setup');
    for (const kind of ['students', 'teachers'] as const) {
      for (const sk of SECTION_KEYS) {
        const blank = SECTION_FILES[kind]![sk].blank;
        expect(recognise(blank)).toBe(kind);
        const r = readSetup(kind, blank);
        expect(r.missing).toEqual([]);
        expect(r.rows).toEqual([]);
        expect(r.examples).toBe(blank.length - 1);
      }
    }
  });

  it('teacher blanks all carry a Subject column', async () => {
    const { SECTION_FILES, SECTION_KEYS } = await import('../setup');
    for (const sk of SECTION_KEYS) expect(SECTION_FILES.teachers![sk].blank[0]).toContain('Subject');
  });

  it('nursery and grade students have no arm or department column; secondary has both', async () => {
    const { SECTION_FILES } = await import('../setup');
    expect(SECTION_FILES.students!.nursery.blank[0]).toEqual(['First name', 'Other names', 'Surname', 'Class']);
    expect(SECTION_FILES.students!.grade.blank[0]).toEqual(['First name', 'Other names', 'Surname', 'Class']);
    expect(SECTION_FILES.students!.secondary.blank[0]).toEqual(expect.arrayContaining(['Arm', 'Department']));
  });
});
