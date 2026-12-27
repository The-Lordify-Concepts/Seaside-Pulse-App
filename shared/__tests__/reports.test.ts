import { describe, expect, it } from 'vitest';
import { runAction } from '../engine';
import { buildTermSummary, activityRows, classRows, termSummaryRows, safeFileName } from '../reports';
import { toCsv } from '../csv';
import { ADMIN, REED, as, makeDb } from './fixture';

describe('reports', () => {
  it('term summary ranks families and totals only live points', () => {
    const db = makeDb();
    const s = buildTermSummary(db.families, db.activities, db.categoryRules, 'Term 1');
    expect(s.topFamilies[0].rank).toBe(1);
    expect(s.topFamilies.map((f) => f.score)).toEqual([...s.topFamilies.map((f) => f.score)].sort((a, b) => b - a));
    const live = db.activities.filter((a) => a.status !== 'voided' && a.status !== 'under_review');
    expect(s.awardCount).toBe(live.length);
  });

  it('a removed (voided) entry stops counting in the summary and shows as 0 in the export', () => {
    const db = makeDb();
    const first = db.activities[0];
    const before = buildTermSummary(db.families, db.activities, db.categoryRules, 'T').totalPoints;
    runAction(db, as(db, ADMIN), 'overridePoints', { activityId: first.id, action: 'void', reason: 'Entered twice by mistake' });
    const after = buildTermSummary(db.families, db.activities, db.categoryRules, 'T').totalPoints;
    expect(after).toBe(before - first.rawPoints);
    const rows = activityRows(db.activities, db.families, true);
    const row = rows.find((r) => r[5] === first.title && r[7] === 'voided');
    expect(row?.[6]).toBe(0);
  });

  it('exports neutralise spreadsheet formulas typed into titles', () => {
    const db = makeDb();
    runAction(db, as(db, ADMIN), 'awardPoints', { familyId: 'fam-bennett', studentId: 'stu-leo', categoryId: 'assignments', title: '=HYPERLINK("http://evil.example","x")', points: 3 });
    const csv = toCsv(activityRows(db.activities, db.families));
    expect(csv).toContain("'=HYPERLINK");
    expect(csv).not.toMatch(/(^|,)=HYPERLINK/m);
  });

  it('a teacher report built from teacher-scoped data contains no other class', () => {
    const db = makeDb();
    const s = (scopedFor(db));
    const rows = classRows('5A', s.students, s.families, s.activities);
    expect(rows.length).toBeGreaterThan(1);
    rows.slice(1).forEach((r) => expect(r[2]).toBe('5A'));
  });

  it('summary rows and file names are safe to write', () => {
    const db = makeDb();
    const rows = termSummaryRows(buildTermSummary(db.families, db.activities, db.categoryRules, 'Term 1'));
    expect(toCsv(rows)).toContain('Top families');
    expect(safeFileName('Term 1 / 2027: "final"')).toBe('Term-1-2027-final.csv');
  });
});

import { buildClientState } from '../engine';
function scopedFor(db: ReturnType<typeof makeDb>) {
  return buildClientState(db, as(db, REED));
}
