import { registerDays } from '../../shared/register';
import { describe, expect, it } from 'vitest';
import { applyChange, changeBetween, changeSql, copy, keep } from '../snapshot';
import { buildClientState, isEverydayAction, migrateDb, runAction, type ActionName, type Actor, type DbState } from '../../shared/engine';
import { scoreFamilies } from '../../shared/scoring';
import { everydayCopy, type DbShape } from '../db';
import { makeDb } from '../../shared/__tests__/fixture';

type Rec = { id: string; n: number; tags?: string[] };
const list = (n: number): Rec[] => Array.from({ length: n }, (_, i) => ({ id: `r${i}`, n: i }));

describe('shared copy', () => {
  it('is locked at every level and equals its plain JSON', () => {
    const src = { a: [{ id: 'x', gone: undefined, deep: { n: NaN } }], when: new Date(0) };
    const snap = keep(undefined, src);
    expect(snap).toEqual(JSON.parse(JSON.stringify(src)));
    expect(() => { (snap.a[0].deep as { n: number }).n = 1; }).toThrow();
    expect(() => { snap.a.push(snap.a[0]); }).toThrow();
  });

  it('returns the same copy when nothing changed, and keeps unchanged records when something did', () => {
    const one = keep(undefined, { rows: list(30), other: { a: 1 } });
    expect(keep(one, copy(one))).toBe(one);
    const draft = copy(one);
    draft.rows.unshift({ id: 'new', n: 0 });
    draft.rows[5].n = 99;
    const two = keep(one, draft);
    expect(two.other).toBe(one.other);
    expect(two.rows[1]).toBe(one.rows[0]);
    expect(two.rows[5]).not.toBe(one.rows[4]);
    expect(one.rows[4].n).toBe(4); // people still reading the old copy are not affected
  });

  it('notices a removed field', () => {
    const one = keep(undefined, { rows: [{ id: 'a', n: 1, tags: ['t'] }] as Rec[] });
    const draft = copy(one);
    delete draft.rows[0].tags;
    expect(keep(one, draft).rows[0]).toEqual({ id: 'a', n: 1 });
  });
});

describe('sending only what changed', () => {
  const check = (change: (rows: Rec[]) => Rec[] | void) => {
    const one = keep(undefined, { rows: list(40), small: 1 } as Record<string, unknown>);
    const draft = copy(one);
    draft.rows = change(draft.rows as Rec[]) || draft.rows;
    const two = keep(one, draft);
    const c = changeBetween(one, two);
    expect(applyChange(one, JSON.parse(JSON.stringify(c)))).toEqual(two);
    return c;
  };
  it('describes additions, edits and trimming briefly', () => {
    const c = check((r) => { r.unshift({ id: 'n1', n: 1 }); r[3].n = -1; r.length = 39; });
    expect(c.lists.rows).toMatchObject({ stay: 38, length: 39 });
    expect(Object.keys(c.lists.rows.edits)).toEqual(['2']);
    check((r) => { r.push({ id: 'z', n: 1 }); });
  });
  it('sends the whole list when entries were removed or mostly edited', () => {
    expect(check((r) => r.filter((x) => x.n !== 7)).set.rows).toBeDefined();
    check((r) => r.reverse());
    expect(check((r) => { r.forEach((x) => { x.n++; }); }).set.rows).toBeDefined();
    check(() => []);
  });
  it('never puts data into the SQL text itself', () => {
    const c = check((r) => { r.unshift({ id: "x'); DROP TABLE pulse_state; --", n: 1 }); });
    expect(changeSql(c).expression).not.toContain('DROP');
  });
});

describe('locked data and the engine', () => {
  it('shows every viewer exactly what unlocked data shows', () => {
    const plain = migrateDb(makeDb() as never);
    const locked = keep(undefined, plain);
    for (const u of plain.users) {
      const seen = (db: typeof plain) => JSON.parse(JSON.stringify(buildClientState(db, u as unknown as Actor)));
      expect(seen(locked)).toEqual(seen(plain));
      expect(seen(locked)).toEqual(seen(plain)); // and again, from what is remembered
    }
  });
  it('shows a new award straight away', () => {
    const one = keep(undefined, migrateDb(makeDb() as never));
    const admin = one.users.find((u) => u.role === 'admin') as unknown as Actor;
    const total = (db: typeof one) => buildClientState(db, admin).families.reduce((n, f) => n + f.termlyScore, 0);
    const before = total(one);
    const draft = copy(one);
    const s = draft.students[0];
    const r = runAction(draft, admin, 'awardPoints', { familyId: s.familyId, studentId: s.id, categoryId: 'projects', title: 'Model', points: 40 });
    expect(r.ok).toBe(true);
    expect(total(keep(one, draft))).toBeGreaterThan(before);
    expect(total(one)).toBe(before);
  });
});

describe('everyday actions on the light copy', () => {
  const ARGS: Record<string, (db: DbState) => Record<string, unknown>> = {
    awardPoints: (db) => ({ familyId: db.students[0].familyId, studentId: db.students[0].id, categoryId: 'projects', title: 'Model', points: 30 }),
    batchAwardPoints: (db) => ({ studentIds: db.students.slice(0, 4).map((s) => s.id), categoryId: 'projects', title: 'Fair', points: 5 }),
    checkHomework: (db) => ({ className: db.students[0].className, subject: 'Mathematics', title: `Page ${db.homework.length}`, missed: [db.students[0].id] }),
    removeHomework: (db) => ({ id: db.homework[1]?.id }),
    takeRegister: (db) => ({ className: db.students[0].className, date: registerDays(db.calendar, undefined, db.terms.find((t) => t.status === 'active')!.startedAt)[0], late: [db.students[0].id] }),
    removeRegister: (db) => ({ id: db.registers[0]?.id }),
    sendMessage: () => ({ targetAudience: 'all', title: 'Sports day', body: 'Please confirm', requiresAcknowledgement: true }),
    replyToMessage: (db) => ({ messageId: db.messages.find((m) => m.title === 'Sports day')?.id, body: 'Thank you' }),
    markRead: () => ({}),
    acknowledgeMessage: (db) => ({ messageId: db.messages.find((m) => m.title === 'Sports day')?.id }),
    logView: (db) => ({ kind: 'family', id: db.families[0].id })
  };
  const steady = (o: unknown) => JSON.parse(JSON.stringify(o).replace(/"(id|messageId|replyToId)":"[^"]*"/g, '"$1":"-"').replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, 'T'));

  it('gives the same result as on a full copy, for staff, parents and students', () => {
    let db = keep(undefined, migrateDb(makeDb() as never)) as DbShape;
    const admin = db.users.find((u) => u.role === 'admin') as unknown as Actor;
    const first = copy(db);
    runAction(first, admin, 'sendMessage', ARGS.sendMessage(db));
    db = keep(db, first);
    let succeeded = 0;
    for (const u of db.users) {
      for (const [name, args] of Object.entries(ARGS)) {
        const action = name as ActionName;
        expect(isEverydayAction(action)).toBe(true);
        const a = args(db);
        const full = copy(db);
        const light = everydayCopy(action === 'markRead' ? undefined : a.messageId || '')(db);
        const before = JSON.stringify(db);
        const r1 = runAction(full, u as unknown as Actor, action, a);
        const r2 = runAction(light, u as unknown as Actor, action, a);
        expect(r2.message).toBe(r1.message);
        expect(r2.message).not.toMatch(/went wrong/);
        expect(steady(light)).toEqual(steady(full));
        expect(JSON.stringify(db)).toBe(before);
        if (r2.ok) succeeded++;
        db = keep(db, light);
        // remembered scores equal scores worked out from nothing
        const fresh = copy(db);
        expect(scoreFamilies(db)).toEqual(scoreFamilies(fresh));
      }
    }
    expect(succeeded).toBeGreaterThan(15);
  });
});
