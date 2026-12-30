import { describe, it, expect } from 'vitest';
import { awardsInTerm, badgesFor, FAMILY_BADGES, STUDENT_BADGES } from '../badges';
import type { PointEntry } from '../../src/types/pulse';

let n = 0;
const award = (over: Partial<PointEntry> = {}): PointEntry => ({
  id: `a${n++}`, familyId: 'f', studentId: 's', awardedByTeacherId: 't', recordedByTeacher: 'T', awardedByRole: 'teacher',
  categoryId: 'attendance_punctuality', categoryName: 'Punctuality', categoryType: 'student', title: 'On time', description: '',
  rawPoints: 5, timestamp: '2027-01-11T08:00:00.000Z', status: 'approved', termId: 'now', ...over
});
const one = (kind: (typeof STUDENT_BADGES)[number], awards: PointEntry[], family?: { rank: number; score: number }) => badgesFor([kind], awards, family)[0];

describe('recognition badges', () => {
  it('gives a new student or family no badges at all', () => {
    for (const b of [...badgesFor(STUDENT_BADGES, []), ...badgesFor(FAMILY_BADGES, [], { rank: 1, score: 0 })]) expect(b.tier).toBe(0);
  });
  it('moves from bronze to silver to gold and says what comes next', () => {
    const many = (count: number) => Array.from({ length: count }, () => award());
    expect(one('punctuality', many(1))).toMatchObject({ tier: 1, value: 1, next: 5 });
    expect(one('punctuality', many(4)).tier).toBe(1);
    expect(one('punctuality', many(5))).toMatchObject({ tier: 2, next: 10 });
    expect(one('punctuality', many(10))).toMatchObject({ tier: 3, next: undefined });
  });
  it('ignores voided, declined and disputed awards, and points taken away', () => {
    const awards = [award({ status: 'voided' }), award({ status: 'declined' }), award({ status: 'under_review' }), award({ rawPoints: -5 })];
    expect(one('punctuality', awards).tier).toBe(0);
  });
  it('dates a badge by the award that earned it, whatever order awards arrive in', () => {
    const awards = [award({ timestamp: '2027-02-01T08:00:00.000Z', rawPoints: 60 }), award({ timestamp: '2027-01-12T08:00:00.000Z', rawPoints: 60 })];
    expect(one('century', awards)).toMatchObject({ tier: 1, value: 120, earnedAt: '2027-02-01T08:00:00.000Z' });
  });
  it('counts weeks in a row, and a missed week breaks the run', () => {
    const on = (...days: string[]) => days.map((d) => award({ timestamp: `${d}T08:00:00.000Z` }));
    expect(one('streak', on('2027-01-17', '2027-01-18')).value).toBe(2); // Sunday, then Monday
    expect(one('streak', on('2027-01-11', '2027-01-15')).value).toBe(1); // same week
    expect(one('streak', on('2027-01-11', '2027-01-18', '2027-02-01')).value).toBe(2);
  });
  it('gives gold, silver and bronze to the top three families only', () => {
    expect([1, 2, 3, 4].map((rank) => one('champion', [], { rank, score: 10 }).tier)).toEqual([3, 2, 1, 0]);
  });
  it('starts afresh each term', () => {
    const awards = [award({ termId: 'old', timestamp: '2026-10-01T08:00:00.000Z' }), award({ id: 'x' })];
    expect(awardsInTerm(awards, 'now').map((a) => a.id)).toEqual(['x']);
    expect(awardsInTerm(awards).map((a) => a.id)).toEqual(['x']);
    expect(awardsInTerm([], undefined)).toEqual([]);
  });
});
