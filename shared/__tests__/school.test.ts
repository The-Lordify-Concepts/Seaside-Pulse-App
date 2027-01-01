import { describe, expect, it } from 'vitest';
import { allClassNames, familyTitleFromSurname, fullName, parseSchoolClass } from '../school';
import { buildClientState, needsFamilyReview as needsReview, runAction } from '../engine';
import { ADMIN, REED, as, makeDb } from './fixture';

const ok = (x: ReturnType<typeof parseSchoolClass>) => (x && !('error' in x) ? x.name : x);

describe('Seaside classes', () => {
  it('has 4 nursery, 5 grade and 12 secondary classes', () => {
    const all = allClassNames();
    expect(all.filter((c) => c.section === 'Nursery Section').map((c) => c.name)).toEqual(['Preschool', 'Transition', 'Nursery 1', 'Nursery 2']);
    expect(all.filter((c) => c.section === 'Grade School')).toHaveLength(5);
    expect(all.filter((c) => c.section === 'Secondary School').map((c) => c.name)).toEqual(['Year 7 Alpha', 'Year 7 Beta', 'Year 8 Alpha', 'Year 8 Beta', 'Year 9 Alpha', 'Year 9 Beta', 'Year 10 Alpha', 'Year 10 Beta', 'Year 11 Alpha', 'Year 11 Beta', 'Year 12 Alpha', 'Year 12 Beta']);
  });
  it('reads the class and arm columns in the ways people write them', () => {
    expect(ok(parseSchoolClass('Year 7', 'Alpha'))).toBe('Year 7 Alpha');
    expect(ok(parseSchoolClass('year 7', 'beta'))).toBe('Year 7 Beta');
    expect(ok(parseSchoolClass('Year 7Alpha'))).toBe('Year 7 Alpha');
    expect(ok(parseSchoolClass('Yr 10', 'B'))).toBe('Year 10 Beta');
    expect(ok(parseSchoolClass('Year 12 Beta', ''))).toBe('Year 12 Beta');
    expect(ok(parseSchoolClass('Grade 3'))).toBe('Grade 3');
    expect(ok(parseSchoolClass('grade5', '', 'Grade School'))).toBe('Grade 5');
    expect(ok(parseSchoolClass('Nursery 2'))).toBe('Nursery 2');
    expect(ok(parseSchoolClass('pre-school'))).toBe('Preschool');
    expect(ok(parseSchoolClass('Transition'))).toBe('Transition');
    expect(ok(parseSchoolClass('8', 'Alpha', 'Secondary'))).toBe('Year 8 Alpha');
  });
  it('explains what is wrong, and ignores classes that are not Seaside ones', () => {
    expect(parseSchoolClass('Year 9')).toEqual({ error: 'Year 9 needs an arm (Alpha or Beta).' });
    expect(parseSchoolClass('Year 9', 'Gamma')).toMatchObject({ error: expect.stringContaining('Alpha or Beta') });
    expect(parseSchoolClass('Year 7', 'Alpha', 'Grade School')).toMatchObject({ error: expect.stringContaining('Secondary School') });
    expect(parseSchoolClass('Year 13')).toBeNull();
    expect(parseSchoolClass('5A')).toBeNull();
  });
  it('builds names and the family from the surname', () => {
    expect(fullName({ firstName: 'ada', otherNames: 'CHIOMA', surname: 'Okoro' })).toBe('Ada Chioma Okoro');
    expect(fullName({ firstName: 'Tobi', surname: "O'Neil" })).toBe("Tobi O'Neil");
    expect(familyTitleFromSurname('OKORO')).toBe('The Okoro Family');
    expect(familyTitleFromSurname('McDonald')).toBe('The McDonald Family');
    expect(familyTitleFromSurname('')).toBe('');
  });
});

describe('importing students by name parts', () => {
  it('creates missing classes, keeps brothers and sisters in one family, and reports problems', () => {
    const db = makeDb();
    const r = runAction(db, as(db, ADMIN), 'importStudents', { rows: [
      { firstName: 'Ada', otherNames: 'Chioma', surname: 'Okoro', section: 'Secondary School', className: 'Year 7', arm: 'Alpha' },
      { firstName: 'Tobi', surname: 'Okoro', className: 'Grade 3' },
      { firstName: 'Zainab', surname: 'Bello', section: 'Nursery Section', className: 'Nursery 2' },
      { firstName: 'Kemi', surname: 'Bello', className: 'Year 9' },
      { firstName: 'Ada', otherNames: 'Chioma', surname: 'Okoro', className: 'Year 7 Alpha' }
    ] });
    const d = r.data as { added: number; errors: string[] };
    expect(d.added).toBe(3);
    expect(d.errors).toHaveLength(2);
    expect(d.errors.join(' ')).toMatch(/needs an arm/);
    expect(d.errors.join(' ')).toMatch(/already in Year 7 Alpha/);
    expect(db.classes.find((c) => c.name === 'Year 7 Alpha')).toMatchObject({ section: 'Secondary School', arm: 'Alpha', yearGroup: 'Year 7' });
    expect(db.families.filter((f) => f.displayTitle === 'The Okoro Family')).toHaveLength(1);
    expect(db.families.find((f) => f.displayTitle === 'The Okoro Family')!.children.map((c) => c.name).sort()).toEqual(['Ada Chioma Okoro', 'Tobi Okoro']);
  });
  it('sets up every standard class once', () => {
    const db = makeDb();
    const first = runAction(db, as(db, ADMIN), 'setupSchoolClasses', {});
    expect((first.data as { created: number }).created).toBe(21);
    expect((runAction(db, as(db, ADMIN), 'setupSchoolClasses', {}).data as { created: number }).created).toBe(0);
  });
});

describe('family safety', () => {
  const importOkoros = (db: ReturnType<typeof makeDb>) =>
    runAction(db, as(db, ADMIN), 'importStudents', { rows: [
      { firstName: 'Ada', surname: 'Okoro', className: 'Year 7', arm: 'Alpha' },
      { firstName: 'Bayo', surname: 'Okoro', className: 'Grade 3' }
    ] });

  it('will not link parents to a surname family until the office confirms it', () => {
    const db = makeDb();
    importOkoros(db);
    const fam = db.families.find((f) => f.displayTitle === 'The Okoro Family')!;
    expect(fam).toMatchObject({ autoFromSurname: true, reviewed: false });
    const blocked = runAction(db, as(db, ADMIN), 'importParents', { rows: [{ name: 'Ngozi Okoro', surname: 'Okoro' }] });
    expect((blocked.data as { added: number; errors: string[] }).added).toBe(0);
    expect((blocked.data as { errors: string[] }).errors[0]).toMatch(/not been checked/);
    expect(runAction(db, as(db, ADMIN), 'confirmFamily', { familyId: fam.id }).ok).toBe(true);
    expect((runAction(db, as(db, ADMIN), 'importParents', { rows: [{ name: 'Ngozi Okoro', surname: 'Okoro' }] }).data as { added: number }).added).toBe(1);
  });

  it('can split two unrelated families that share a surname, and the parent then sees only their own child', () => {
    const db = makeDb();
    importOkoros(db);
    const bayo = db.students.find((s) => s.name === 'Bayo Okoro')!;
    expect(runAction(db, as(db, ADMIN), 'moveStudent', { studentId: bayo.id, newFamilyTitle: 'The Okoro Family (Bayo)' }).ok).toBe(true);
    expect(db.families.filter((f) => /Okoro/.test(f.displayTitle))).toHaveLength(2);
    expect(db.families.some(needsReview)).toBe(false); // each now has one child
    runAction(db, as(db, ADMIN), 'importParents', { rows: [{ name: 'Ngozi Okoro', child: 'Ada Okoro', className: 'Year 7 Alpha' }] });
    const parent = db.users.find((u) => u.name === 'Ngozi Okoro')!;
    const state = buildClientState(db, as(db, parent.id));
    expect(state.students.map((s) => s.name)).toEqual(['Ada Okoro']);
    expect(state.families.flatMap((f) => f.children.map((c) => c.name))).not.toContain('Bayo Okoro');
  });

  it('asks again when a later file brings another child with the surname of a family already checked', () => {
    const db = makeDb();
    const load = (firstName: string, className: string, family?: string) => runAction(db, as(db, ADMIN), 'importStudents', { rows: [{ firstName, surname: 'Okoro', className, arm: /Year/.test(className) ? 'Alpha' : '', family }] });
    load('Ada', 'Nursery 1', 'The Okoro Family');
    load('Bayo', 'Nursery 2', 'The Okoro Family');
    load('Chike', 'Year 9');
    const fam = () => db.families.find((f) => f.displayTitle === 'The Okoro Family')!;
    expect(fam().children).toHaveLength(3);
    expect(needsReview(fam())).toBe(true);
    const parent = () => (runAction(db, as(db, ADMIN), 'importParents', { rows: [{ name: 'Ngozi Okoro', child: 'Ada Okoro', className: 'Nursery 1' }] }).data as { added: number }).added;
    expect(parent()).toBe(0);
    runAction(db, as(db, ADMIN), 'confirmFamily', { familyId: fam().id });
    expect(parent()).toBe(1);
    // the office says so itself: no need to ask, even with the parent signed in
    load('Dayo', 'Grade 2', 'The Okoro Family');
    expect(fam().children).toHaveLength(4);
    expect(needsReview(fam())).toBe(false);
  });

  it('never adds a child to a family that already has parents signed in, from a surname alone', () => {
    const db = makeDb();
    runAction(db, as(db, ADMIN), 'importStudents', { rows: [{ firstName: 'Ada', surname: 'Okafor', className: 'Year 7', arm: 'Alpha' }] });
    runAction(db, as(db, ADMIN), 'importParents', { rows: [{ name: 'Ngozi Okafor', surname: 'Okafor' }] });
    const r = runAction(db, as(db, ADMIN), 'importStudents', { rows: [{ firstName: 'Chike', surname: 'Okafor', className: 'Year 9', arm: 'Beta' }] });
    expect((r.data as { added: number; errors: string[] }).added).toBe(0);
    expect((r.data as { errors: string[] }).errors[0]).toMatch(/already has parents signed in/);
    const explicit = runAction(db, as(db, ADMIN), 'importStudents', { rows: [{ firstName: 'Chike', surname: 'Okafor', className: 'Year 9', arm: 'Beta', family: 'The Okafor Family' }] });
    expect((explicit.data as { added: number }).added).toBe(1);
  });

  it('will not move a child who already has points', () => {
    const db = makeDb();
    const r = runAction(db, as(db, ADMIN), 'moveStudent', { studentId: 'stu-leo', newFamilyTitle: 'Somewhere Else' });
    expect(r.ok).toBe(false);
  });

  it('only an administrator can confirm or move', () => {
    const db = makeDb();
    importOkoros(db);
    const fam = db.families.find((f) => f.displayTitle === 'The Okoro Family')!;
    expect(runAction(db, as(db, REED), 'confirmFamily', { familyId: fam.id }).ok).toBe(false);
    expect(runAction(db, as(db, REED), 'moveStudent', { studentId: fam.children[0].id, newFamilyTitle: 'X' }).ok).toBe(false);
  });
});

describe('clearing the sample data', () => {
  it('needs the word CLEAR and an administrator', () => {
    const db = makeDb();
    expect(runAction(db, as(db, ADMIN), 'clearSampleData', {}).ok).toBe(false);
    expect(runAction(db, as(db, REED), 'clearSampleData', { confirm: 'CLEAR' }).ok).toBe(false);
    expect(db.students.length).toBeGreaterThan(0);
  });
  it('removes everyone except administrators and keeps the real classes', () => {
    const db = makeDb();
    runAction(db, as(db, ADMIN), 'setupSchoolClasses', {});
    db.users.push({ id: 'user-admin-real', name: 'Real Admin', email: 'real@x.org', role: 'admin', linkedEntities: {}, isActive: true } as never);
    const r = runAction(db, as(db, 'user-admin-real'), 'clearSampleData', { confirm: 'clear' });
    expect(r.ok).toBe(true);
    expect(db.users.every((u) => u.role === 'admin')).toBe(true);
    expect(db.users.map((u) => u.id).sort()).toEqual(['user-admin-ifeanyi', 'user-admin-real']);
    expect([db.families, db.students, db.parents, db.teachers, db.activities, db.messages, db.corrections].every((x) => x.length === 0)).toBe(true);
    expect(db.classes).toHaveLength(21);
    expect(db.classes.every((c) => c.studentIds.length === 0 && c.section)).toBe(true);
    expect(db.auditLogs[0].action).toBe('CLEAR_SCHOOL_DATA');
  });
  it('an administrator can still clear when the sample admin is the one signed in', () => {
    const db = makeDb();
    expect(runAction(db, as(db, ADMIN), 'clearSampleData', { confirm: 'CLEAR' }).ok).toBe(true);
    expect(db.users.every((u) => u.role === 'admin')).toBe(true);
    expect(db.users.some((u) => u.id === ADMIN)).toBe(true);
  });
});

describe('importing teachers with their classes', () => {
  it('understands Seaside class names, both arms, and creates missing classes', () => {
    const db = makeDb();
    const r = runAction(db, as(db, ADMIN), 'importTeachers', { rows: [
      { name: 'Funke Adeyemi', classes: 'Year 7 Alpha; Yr 8 B; Grade 3' },
      { name: 'Bayo Lawal', email: 'bayo@example.com', classes: 'Year 9' },
      { name: 'Ife Bello', classes: 'Year 10 Alpha / Beta' },
      { name: 'Kemi Ade', classes: 'Year 13; 5A; Nursery 1 and Nursery 2' }
    ] });
    expect((r.data as { added: number }).added).toBe(4);
    const classesOf = (n: string) => db.users.find((u) => u.name === n)!.linkedEntities.assignedClasses;
    expect(classesOf('Funke Adeyemi')).toEqual(['Year 7 Alpha', 'Year 8 Beta', 'Grade 3']);
    expect(classesOf('Bayo Lawal')).toEqual(['Year 9 Alpha', 'Year 9 Beta']);
    expect(classesOf('Ife Bello')).toEqual(['Year 10 Alpha', 'Year 10 Beta']);
    expect(classesOf('Kemi Ade')).toEqual(['5A', 'Nursery 1', 'Nursery 2'].filter((c) => c !== '5A' || db.classes.some((k) => k.name === '5A')));
    expect((r.data as { errors: string[] }).errors.join(' ')).toMatch(/Year 13/);
    expect(db.classes.find((c) => c.name === 'Year 9 Beta')!.teacherIds.length).toBe(1);
  });
});

describe('arms only exist in the secondary school', () => {
  it('refuses an arm on a nursery or grade class', () => {
    expect(parseSchoolClass('Grade 3', 'Red')).toEqual({ error: expect.stringContaining('no arms') });
    expect(parseSchoolClass('Nursery 2', 'Alpha')).toEqual({ error: expect.stringContaining('no arms') });
  });
  it('still reads the secondary arm and plain grade classes', () => {
    expect(parseSchoolClass('Year 8', 'Beta')).toMatchObject({ name: 'Year 8 Beta' });
    expect(parseSchoolClass('Grade 3')).toMatchObject({ name: 'Grade 3' });
  });
});
