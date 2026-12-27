// ============================================================
// PULSE – report builders (pure functions, used by the Reports page and tests)
// They only ever work on data the signed-in person already received,
// so a teacher's report can never include another teacher's families.
// ============================================================
import type { CategoryRule, Family, PointEntry, Student } from '../src/types/pulse';
import type { CsvCell } from './csv';
import { effectivePoints, rankFamilies } from './points';

export interface TermSummary {
  termName: string;
  generatedAt: string;
  familyCount: number;
  awardCount: number;
  totalPoints: number;
  topFamilies: { rank: number; familyId: string; name: string; score: number }[];
  mostImproved: { familyId: string; name: string; previous: number; current: number; gain: number }[];
  byCategory: { category: string; total: number }[];
}

export const buildTermSummary = (families: Family[], activities: PointEntry[], rules: CategoryRule[], termName: string, topN = 10, now = new Date()): TermSummary => {
  const ranked = rankFamilies(families, 'termly', 'overall');
  const live = activities.filter((a) => a.status !== 'voided' && a.status !== 'under_review');

  const improved = families
    .map((f) => {
      const previous = f.previousTermScore ?? 0;
      return { familyId: f.id, name: f.displayTitle, previous, current: f.termlyScore, gain: f.termlyScore - previous };
    })
    .filter((x) => x.previous > 0 && x.gain > 0)
    .sort((a, b) => b.gain - a.gain || b.current - a.current)
    .slice(0, 5);

  const byCat = new Map<string, number>();
  live.forEach((a) => byCat.set(a.categoryName, (byCat.get(a.categoryName) || 0) + effectivePoints(a)));
  rules.forEach((r) => {
    if (!byCat.has(r.name)) byCat.set(r.name, 0);
  });

  return {
    termName,
    generatedAt: now.toISOString(),
    familyCount: families.length,
    awardCount: live.length,
    totalPoints: live.reduce((n, a) => n + effectivePoints(a), 0),
    topFamilies: ranked.filter((r) => r.score > 0).slice(0, topN).map((r) => ({ rank: r.rank, familyId: r.family.id, name: r.family.displayTitle, score: r.score })),
    mostImproved: improved,
    byCategory: [...byCat.entries()].map(([category, total]) => ({ category, total })).sort((a, b) => b.total - a.total)
  };
};

export const termSummaryRows = (s: TermSummary): CsvCell[][] => [
  ['PULSE term summary', s.termName],
  ['Generated', s.generatedAt],
  ['Families', s.familyCount],
  ['Point entries', s.awardCount],
  ['Total points', s.totalPoints],
  [],
  ['Top families'],
  ['Rank', 'Family', 'Term score'],
  ...s.topFamilies.map((f) => [f.rank, f.name, f.score]),
  [],
  ['Most improved families'],
  ['Family', 'Previous term', 'This term', 'Gain'],
  ...s.mostImproved.map((f) => [f.name, f.previous, f.current, f.gain]),
  [],
  ['Points by category'],
  ['Category', 'Points'],
  ...s.byCategory.map((c) => [c.category, c.total])
];

export const ACTIVITY_HEADER: CsvCell[] = ['Date and time', 'Family', 'Student', 'Category', 'Type', 'Title', 'Points', 'Status', 'Awarded by', 'Role', 'Notes'];

export const activityRows = (activities: PointEntry[], families: Family[], includeFlags = false): CsvCell[][] => {
  const name = new Map(families.map((f) => [f.id, f.displayTitle]));
  const header = includeFlags ? [...ACTIVITY_HEADER, 'Flagged', 'Flag reasons', 'Overrides'] : ACTIVITY_HEADER;
  const rows = [...activities]
    .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime())
    .map((a): CsvCell[] => {
      const base: CsvCell[] = [
        a.timestamp,
        name.get(a.familyId) || a.familyId,
        a.studentName || '',
        a.categoryName,
        a.categoryType,
        a.title,
        effectivePoints(a),
        a.status,
        a.recordedByTeacher,
        a.awardedByRole,
        a.description || ''
      ];
      return includeFlags ? [...base, a.flagged ? 'yes' : '', (a.flagReasons || []).join('; '), (a.overrideHistory || []).map((o) => `${o.action} ${o.fromPoints}->${o.toPoints}: ${o.reason}`).join(' | ')] : base;
    });
  return [header, ...rows];
};

export const classRows = (className: string, students: Student[], families: Family[], activities: PointEntry[]): CsvCell[][] => {
  const fam = new Map(families.map((f) => [f.id, f.displayTitle]));
  const mine = students.filter((s) => s.className === className && s.isActive !== false);
  const rows = mine
    .map((s): CsvCell[] => {
      const own = activities.filter((a) => a.studentId === s.id && a.status !== 'voided' && a.status !== 'under_review');
      return [s.name, s.yearGroup, s.className, fam.get(s.familyId) || '', own.length, own.reduce((n, a) => n + effectivePoints(a), 0)];
    })
    .sort((a, b) => Number(b[5]) - Number(a[5]));
  return [['Student', 'Year', 'Class', 'Family', 'Awards', 'Points'], ...rows];
};

export const safeFileName = (base: string, ext = 'csv') =>
  `${base.replace(/[^\p{L}\p{N} ._-]/gu, '').trim().replace(/\s+/g, '-') || 'pulse-report'}.${ext}`;
