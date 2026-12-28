import { describe, expect, it } from 'vitest';
import { allClassNames, familyTitleFromSurname, fullName, parseSchoolClass } from '../school';
import { runAction } from '../engine';
import { ADMIN, as, makeDb } from './fixture';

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
