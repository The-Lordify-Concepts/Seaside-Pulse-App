import { describe, expect, it } from 'vitest';
import { buildClientState, migrateDb, runAction, type DbState } from '../engine';
import { rankFamilies } from '../points';
import { DAY_MS, scoreFamilies } from '../scoring';
import { sortYearGroups } from '../school';
import { ADMIN, BENNETT, as, makeDb } from './fixture';

const run = (db: DbState, name: Parameters<typeof runAction>[2], args: unknown) => runAction(db, as(db, ADMIN), name, args);

/** Two families with nothing earned yet: Bennett (2 children) and Chen (1 child). */
const fresh = () => {
  const db = makeDb();
  db.activities = [];
  db.families.forEach((f) => { f.carried = { total: 0, categories: {} }; });
  db.families = scoreFamilies(db);
  return db;
};
const fam = (db: DbState, id: string) => db.families.find((f) => f.id === id)!;
const give = (db: DbState, familyId: string, studentId: string | undefined, categoryId: string, points: number) => {
  const r = run(db, 'awardPoints', { familyId, studentId, categoryId, title: 'Test award', points });
  expect(r.ok, r.message).toBe(true);
};
const kids = (db: DbState, id: string) => fam(db, id).children.map((c) => c.id);

describe('the fair formula', () => {
  it('more children give no advantage: 100 each scores the same as 100 for an only child', () => {
    const db = fresh();
    const single = db.families.find((f) => f.children.length === 1)!.id;
    kids(db, 'fam-bennett').forEach((k) => { for (let i = 0; i < 5; i++) give(db, 'fam-bennett', k, 'attendance_punctuality', 20); });
    for (let i = 0; i < 5; i++) give(db, single, kids(db, single)[0], 'attendance_punctuality', 20);
    expect(fam(db, 'fam-bennett').termlyScore).toBe(80); // (100 + 100) / 2 x 0.8
    expect(fam(db, single).termlyScore).toBe(80);
  });

  it('parents count for 20% and are not divided by the number of children', () => {
    const db = fresh();
    for (let i = 0; i < 5; i++) give(db, 'fam-bennett', undefined, 'pta_meetings', 10);
    expect(fam(db, 'fam-bennett').termlyScore).toBe(10); // 50 x 0.2
  });

  it('changing the weights changes the scores at once', () => {
    const db = fresh();
    const [a] = kids(db, 'fam-bennett');
    for (let i = 0; i < 5; i++) give(db, 'fam-bennett', a, 'attendance_punctuality', 20);
    expect(fam(db, 'fam-bennett').termlyScore).toBe(40); // 100 / 2 x 0.8
    run(db, 'updateWeights', { weights: { attendance_punctuality: 10, volunteering: 13 } });
    expect(fam(db, 'fam-bennett').termlyScore).toBe(20); // half the weight, half the score
    run(db, 'updateWeights', { reset: true });
    expect(fam(db, 'fam-bennett').termlyScore).toBe(40);
  });

  it('a child who left without points no longer divides the score; one with points still does', () => {
    const db = fresh();
    const [a, b] = kids(db, 'fam-bennett');
    for (let i = 0; i < 5; i++) give(db, 'fam-bennett', a, 'attendance_punctuality', 20);
    run(db, 'setStudentActive', { id: b, active: false });
    expect(fam(db, 'fam-bennett').termlyScore).toBe(80);
    run(db, 'setStudentActive', { id: b, active: true });
    run(db, 'setStudentActive', { id: a, active: false });
    expect(fam(db, 'fam-bennett').termlyScore).toBe(40);
  });

  it('each child’s part and the parents’ part add up to the family score', () => {
    const db = fresh();
    const [a, b] = kids(db, 'fam-bennett');
    give(db, 'fam-bennett', a, 'projects', 25);
    give(db, 'fam-bennett', b, 'attendance_punctuality', 20);
    give(db, 'fam-bennett', undefined, 'pta_meetings', 10);
    const f = fam(db, 'fam-bennett');
    expect(f.children.map((c) => c.impact)).toEqual([10, 8]);
    expect(f.termlyScore).toBe(20);
  });
});

describe('this week and this month', () => {
  it('points leave the week after 7 days and the month after 30, with nothing saved in between', () => {
    const db = fresh();
    const [a] = kids(db, 'fam-bennett');
    give(db, 'fam-bennett', a, 'attendance_punctuality', 20);
    const at = (days: number) => scoreFamilies(db, Date.now() + days * DAY_MS).find((f) => f.id === 'fam-bennett')!;
    expect([at(0).weeklyScore, at(0).monthlyScore, at(0).termlyScore]).toEqual([8, 8, 8]);
    expect([at(8).weeklyScore, at(8).monthlyScore, at(8).termlyScore]).toEqual([0, 8, 8]);
    expect([at(31).weeklyScore, at(31).monthlyScore, at(31).termlyScore]).toEqual([0, 0, 8]);
  });

  it('a category board follows the chosen timeframe', () => {
    const db = fresh();
    const [a] = kids(db, 'fam-bennett');
    give(db, 'fam-bennett', a, 'attendance_punctuality', 10);
    const later = scoreFamilies(db, Date.now() + 8 * DAY_MS);
    const score = (tf: 'weekly' | 'monthly' | 'termly') => rankFamilies(later, tf, 'punctuality').find((r) => r.family.id === 'fam-bennett')!.score;
    expect([score('weekly'), score('monthly'), score('termly')]).toEqual([0, 4, 4]);
  });
});

describe('terms and older data', () => {
  it('a new term starts from the carried share, and last term’s awards stop counting', () => {
    const db = fresh();
    const [a] = kids(db, 'fam-bennett');
    for (let i = 0; i < 5; i++) give(db, 'fam-bennett', a, 'attendance_punctuality', 20);
    run(db, 'startTerm', { name: 'Next Term', carryForwardPercent: 50 });
    expect(fam(db, 'fam-bennett')).toMatchObject({ termlyScore: 20, weeklyScore: 0, previousTermScore: 40 });
    give(db, 'fam-bennett', a, 'attendance_punctuality', 20);
    expect(fam(db, 'fam-bennett').termlyScore).toBe(28);
  });

  it('older data keeps the score its awards do not explain, and is converted only once', () => {
    const db = makeDb();
    const score = fam(db, 'fam-bennett').termlyScore;
    expect(score).toBeGreaterThan(300);
    const again = migrateDb(JSON.parse(JSON.stringify(db)));
    expect(fam(again, 'fam-bennett').termlyScore).toBe(score);
  });
});

describe('families and year groups', () => {
  it('parents’ names come from the linked parents unless the office typed others', () => {
    const db = fresh();
    const { familyId } = run(db, 'addFamily', { displayTitle: 'The Okoro Family' }).data as { familyId: string };
    const shown = () => buildClientState(db, as(db, ADMIN)).families.find((f) => f.id === familyId)!.parentNames;
    expect(shown()).toBe('');
    run(db, 'addParent', { name: 'Ngozi Okoro', familyId });
    expect(shown()).toBe('Ngozi Okoro');
    run(db, 'addParent', { name: 'Emeka Okoro', familyId });
    expect(shown()).toBe('Ngozi & Emeka Okoro');
    run(db, 'updateFamily', { id: familyId, parentNames: shown() }); // saved unchanged: keeps following
    run(db, 'addParent', { name: 'Ada Bello', familyId });
    expect(shown()).toBe('Ngozi Okoro & Emeka Okoro & Ada Bello');
    run(db, 'updateFamily', { id: familyId, parentNames: 'Chief and Mrs Okoro' });
    expect(shown()).toBe('Chief and Mrs Okoro');
  });

  it('year groups are listed in teaching order', () => {
    expect(sortYearGroups(['Year 10', 'Grade 2', 'Year 7', 'Nursery 1', 'Grade 2', ''])).toEqual(['Nursery 1', 'Grade 2', 'Year 7', 'Year 10']);
  });

  it('a message to a year reaches it, and one to a year with nobody in it is refused', () => {
    const db = fresh();
    const msg = { targetAudience: 'year', title: 'Trip', body: 'Friday' };
    expect(run(db, 'sendMessage', { ...msg, targetFilter: '5A' }).ok).toBe(false);
    expect(run(db, 'sendMessage', { ...msg, targetFilter: 'Year 5' }).ok).toBe(true);
    expect(buildClientState(db, as(db, BENNETT)).messages.some((m) => m.title === 'Trip')).toBe(true);
  });
});
