// PULSE – the fair formula. Family scores are always worked out from the recorded awards:
//
//   Impact Score = 80% x (the children's points / number of children) + 20% x the parents' points
//
// The 80/20 split and the pull of each category follow the weights set by the school, so changing
// a weight changes the scores. Nothing is added up along the way, so scores cannot drift.
import type { AcademicTerm, CategoryId, CategoryRule, Family, PointEntry, Student } from '../src/types/pulse';
import { effectivePoints } from './points';

export interface ScoringData {
  families: Family[];
  students: Student[];
  activities: PointEntry[];
  categoryRules: CategoryRule[];
  terms: AcademicTerm[];
}

export const DAY_MS = 86_400_000;
/** "This week" is the last 7 days and "this month" the last 30, everywhere in the app. */
export const WINDOW_DAYS = { weekly: 7, monthly: 30 } as const;

type Scores = Record<CategoryId, number>;
const blank = (rules: CategoryRule[]): Scores => Object.fromEntries(rules.map((r) => [r.id, 0])) as Scores;
export const oneDecimal = (n: number) => Math.round(n * 10) / 10 || 0;
const tidy = (s: Scores): Scores => Object.fromEntries(Object.entries(s).map(([k, v]) => [k, oneDecimal(v)])) as Scores;
const total = (s: Partial<Scores>) => Object.values(s).reduce((n, v) => n + (v || 0), 0);

/** What one point in a category adds to the Impact Score, before sharing between children.
 *  With the standard weights this is 0.8 for every student category and 0.2 for every parent one. */
export const categoryFactors = (rules: CategoryRule[]): Scores => {
  const groupShare = (type: CategoryRule['type']) => rules.filter((r) => r.type === type).reduce((n, r) => n + r.defaultWeight, 0) / 100;
  const share = { student: groupShare('student'), parent: groupShare('parent') };
  return Object.fromEntries(rules.map((r) => [r.id, r.defaultWeight > 0 ? (r.currentWeight / r.defaultWeight) * share[r.type] : r.currentWeight / 100])) as Scores;
};

/** The running term, or the last one while the school is between terms. */
export const scoringTermId = (terms: AcademicTerm[]) => (terms.find((t) => t.status === 'active') || terms[terms.length - 1])?.id;

/** Awards without a term come from before terms existed, or from a pause between two terms. */
const inTerm = (a: PointEntry, termId: string | undefined, terms: AcademicTerm[]) =>
  a.termId ? a.termId === termId : terms.length <= 1 || a.timestamp >= terms[terms.length - 1].startedAt;

const awardsByFamily = (db: ScoringData) => {
  const termId = scoringTermId(db.terms);
  const map = new Map<string, PointEntry[]>();
  for (const a of db.activities) {
    if (!inTerm(a, termId, db.terms)) continue;
    const list = map.get(a.familyId);
    if (list) list.push(a);
    else map.set(a.familyId, [a]);
  }
  return map;
};

/** Older data stored running totals. Whatever its awards do not explain is kept as an opening balance.
 *  Returns true when a family was converted. */
export const addOpeningBalances = (db: ScoringData): boolean => {
  if (db.families.every((f) => f.carried)) return false;
  const awards = awardsByFamily(db);
  for (const f of db.families) {
    if (f.carried) continue;
    const mine = awards.get(f.id) || [];
    const categories: Partial<Scores> = {};
    for (const id of Object.keys(f.categoryScores || {}) as CategoryId[]) {
      const left = (f.categoryScores[id] || 0) - mine.filter((a) => a.categoryId === id).reduce((n, a) => n + effectivePoints(a), 0);
      if (left > 0) categories[id] = left;
    }
    f.carried = { total: Math.max(0, (f.termlyScore || 0) - mine.reduce((n, a) => n + effectivePoints(a), 0)), categories };
  }
  return true;
};

type FamilyScores = Pick<Family, 'weeklyScore' | 'monthlyScore' | 'termlyScore' | 'categoryScores' | 'recentCategoryScores'> & { byChild: Map<string, number> };

/** Results for families whose awards are locked (the server's shared data) and therefore cannot have
 *  changed unnoticed. Kept for one minute, because "the last 7 days" moves on. */
let remembered: { context: string; families: Map<string, { awards: PointEntry[]; children: number; carried: string; scores: FamilyScores }> } = { context: '', families: new Map() };
const sameAwards = (a: PointEntry[], b: PointEntry[]) => a.length === b.length && a.every((x, i) => x === b[i]);

/** Every family with its scores worked out from its awards. Does not change the families passed in. */
export const scoreFamilies = (db: ScoringData, at?: number): Family[] => {
  const nowMs = at ?? Date.now();
  if (at === undefined) {
    const context = `${Math.floor(nowMs / 60_000)} ${JSON.stringify(db.categoryRules)}`;
    if (context !== remembered.context) remembered = { context, families: new Map() };
  }
  const factors = categoryFactors(db.categoryRules);
  const typeOf = new Map(db.categoryRules.map((r) => [r.id, r.type]));
  const inactive = new Set(db.students.filter((s) => s.isActive === false).map((s) => s.id));
  const awards = awardsByFamily(db);

  return db.families.map((f) => {
    const mine = awards.get(f.id) || [];
    // Every current child counts, and so does one who left but earned points this term
    const earners = new Set(mine.map((a) => a.studentId).filter(Boolean));
    const children = Math.max(1, f.children.filter((c) => !inactive.has(c.id) || earners.has(c.id)).length);

    const carried = f.carried || { total: 0, categories: {} };
    const known = at === undefined ? remembered.families.get(f.id) : undefined;
    const carriedKey = JSON.stringify(carried);
    const withScores = ({ byChild, ...scores }: FamilyScores): Family => ({
      ...f,
      carried,
      children: f.children.map((c) => ({ ...c, impact: oneDecimal(byChild.get(c.id) || 0) })),
      ...scores
    });
    if (known && known.children === children && known.carried === carriedKey && sameAwards(known.awards, mine)) return withScores(known.scores);

    const term = blank(db.categoryRules);
    const week = blank(db.categoryRules);
    const month = blank(db.categoryRules);
    const byChild = new Map<string, number>();
    for (const a of mine) {
      const share = typeOf.get(a.categoryId) === 'student' ? children : 1;
      const value = (effectivePoints(a) * (factors[a.categoryId] ?? 0)) / share;
      const age = nowMs - new Date(a.timestamp).getTime();
      term[a.categoryId] = (term[a.categoryId] || 0) + value;
      if (age <= WINDOW_DAYS.weekly * DAY_MS) week[a.categoryId] = (week[a.categoryId] || 0) + value;
      if (age <= WINDOW_DAYS.monthly * DAY_MS) month[a.categoryId] = (month[a.categoryId] || 0) + value;
      if (a.studentId) byChild.set(a.studentId, (byChild.get(a.studentId) || 0) + value);
    }

    const termTotal = total(term) + carried.total;
    for (const [id, v] of Object.entries(carried.categories) as [CategoryId, number][]) term[id] = (term[id] || 0) + v;
    const scores: FamilyScores = {
      byChild,
      weeklyScore: Math.round(total(week)) || 0,
      monthlyScore: Math.round(total(month)) || 0,
      termlyScore: Math.round(termTotal) || 0,
      categoryScores: tidy(term),
      recentCategoryScores: { weekly: tidy(week), monthly: tidy(month) }
    };
    if (at === undefined && mine.every((a) => Object.isFrozen(a))) remembered.families.set(f.id, { awards: mine, children, carried: carriedKey, scores });
    return withScores(scores);
  });
};

/** The student / parent split in whole percent, from the school's current weights. */
export const designedMix = (rules: CategoryRule[]) => {
  const sum = (type: CategoryRule['type']) => rules.filter((r) => r.type === type).reduce((n, r) => n + r.currentWeight, 0);
  return { student: Math.round(sum('student')), parent: Math.round(sum('parent')) };
};
