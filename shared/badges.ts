// PULSE – recognition badges, worked out only from awards that were really recorded.
// Nothing here is stored: a badge appears, grows or goes away as the awards behind it change.
import type { CategoryId, PointEntry } from '../src/types/pulse';

export type BadgeKind =
  | 'punctuality'
  | 'homework'
  | 'project'
  | 'kindness'
  | 'participation'
  | 'streak'
  | 'century'
  | 'champion'
  | 'parent'
  | 'helper';

/** 0 = not earned yet, 1 = bronze, 2 = silver, 3 = gold */
export type BadgeTier = 0 | 1 | 2 | 3;

export interface BadgeState {
  kind: BadgeKind;
  tier: BadgeTier;
  /** How far the person has got (awards, points, weeks or, for "champion", the family's position) */
  value: number;
  /** What the next level needs; undefined at gold */
  next?: number;
  /** When the current level was reached */
  earnedAt?: string;
}

/** What bronze, silver and gold need. Change the numbers here to make badges easier or harder. */
export const BADGE_LEVELS: Record<Exclude<BadgeKind, 'champion'>, [number, number, number]> = {
  punctuality: [1, 5, 10],
  homework: [1, 5, 10],
  project: [1, 3, 6],
  kindness: [1, 5, 10],
  participation: [1, 5, 10],
  parent: [1, 5, 10],
  helper: [1, 3, 6],
  streak: [2, 4, 8], // weeks in a row with at least one award
  century: [100, 250, 500] // points this term
};

const BADGE_CATEGORIES: Partial<Record<BadgeKind, CategoryId[]>> = {
  punctuality: ['attendance_punctuality'],
  homework: ['assignments'],
  project: ['projects'],
  kindness: ['behaviour_character'],
  participation: ['participation'],
  parent: ['pta_meetings', 'event_attendance', 'communication'],
  helper: ['volunteering']
};

export const STUDENT_BADGES: BadgeKind[] = ['punctuality', 'homework', 'project', 'kindness', 'participation', 'streak', 'century', 'champion'];
export const FAMILY_BADGES: BadgeKind[] = ['champion', 'century', 'parent', 'helper', 'punctuality', 'homework', 'kindness', 'streak'];

/** Awards that belong to one term. Without an active term, the term of the newest award is used. */
export const awardsInTerm = (awards: PointEntry[], activeTermId?: string): PointEntry[] => {
  const newest = awards.reduce<PointEntry | undefined>((a, b) => (!a || b.timestamp > a.timestamp ? b : a), undefined);
  const term = activeTermId ?? newest?.termId;
  return awards.filter((a) => (a.termId ?? term) === term);
};

const counts = (a: PointEntry) => a.rawPoints > 0 && (a.status === 'approved' || a.status === 'corrected');

/** A week from the register earns towards On Time Star only when it was on time every day, over three days or more. */
const onTimeWeek = (a: PointEntry) => !a.attendance || (a.attendance.days.length >= 3 && a.attendance.days.every((d) => d.mark === 'present'));

/** Monday-based week number, so Sunday and the Monday after it fall in different weeks. */
const weekOf = (iso: string) => Math.floor((Math.floor(new Date(iso).getTime() / 86_400_000) + 3) / 7);

/** Runs through dated steps and reports the total and when the current level was reached. */
const climb = (kind: Exclude<BadgeKind, 'champion'>, steps: { at: string; total: number }[]): BadgeState => {
  const levels: number[] = BADGE_LEVELS[kind];
  const value = steps.reduce((m, s) => Math.max(m, s.total), 0);
  const tier = levels.filter((l) => value >= l).length as BadgeTier;
  const earnedAt = tier ? steps.find((s) => s.total >= levels[tier - 1])?.at : undefined;
  return { kind, tier, value, next: levels[tier], earnedAt };
};

export const badgesFor = (kinds: BadgeKind[], termAwards: PointEntry[], family?: { rank: number; score: number }): BadgeState[] => {
  const awards = termAwards.filter(counts).sort((a, b) => a.timestamp.localeCompare(b.timestamp));

  return kinds.map((kind) => {
    if (kind === 'champion') {
      const place = family && family.score > 0 ? family.rank : 0;
      const tier = (place >= 1 && place <= 3 ? 4 - place : 0) as BadgeTier;
      return { kind, tier, value: place };
    }
    if (kind === 'century') {
      let total = 0;
      return climb(kind, awards.map((a) => ({ at: a.timestamp, total: (total += a.rawPoints) })));
    }
    if (kind === 'streak') {
      let run = 0;
      let last = NaN;
      return climb(kind, awards.map((a) => {
        const w = weekOf(a.timestamp);
        if (w !== last) run = w === last + 1 ? run + 1 : 1;
        last = w;
        return { at: a.timestamp, total: run };
      }));
    }
    const cats = BADGE_CATEGORIES[kind] || [];
    return climb(kind, awards.filter((a) => cats.includes(a.categoryId) && onTimeWeek(a)).map((a, i) => ({ at: a.timestamp, total: i + 1 })));
  });
};
