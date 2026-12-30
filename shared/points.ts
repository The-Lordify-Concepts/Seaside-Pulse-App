// PULSE – pure scoring helpers (no React, no server) shared by both sides
import type { AppSettings, CategoryRule, Family, LeaderboardCategory, PointEntry, Timeframe } from '../src/types/pulse';

/** Voided awards never count towards a score. */
export const effectivePoints = (a: PointEntry): number => (a.status === 'voided' ? 0 : a.rawPoints);

export const familyScoreFor = (fam: Family, timeframe: Timeframe, category: LeaderboardCategory): number => {
  const recent = timeframe === 'termly' ? undefined : fam.recentCategoryScores?.[timeframe];
  const c = (timeframe === 'termly' ? fam.categoryScores : recent) || ({} as Family['categoryScores']);
  switch (category) {
    case 'overall':
      return timeframe === 'weekly' ? fam.weeklyScore : timeframe === 'monthly' ? fam.monthlyScore : fam.termlyScore;
    case 'punctuality':
      return Math.round(c.attendance_punctuality || 0);
    case 'assignments':
      return Math.round((c.assignments || 0) + (c.projects || 0));
    case 'behaviour':
    case 'character':
      return Math.round((c.behaviour_character || 0) + (c.participation || 0));
    case 'parent_participation':
      return Math.round((c.pta_meetings || 0) + (c.event_attendance || 0) + (c.communication || 0) + (c.volunteering || 0));
    case 'most_improved':
      return Math.max(0, fam.termlyScore - (fam.previousTermScore ?? fam.termlyScore));
    default:
      return fam.termlyScore;
  }
};

export interface RankedFamily {
  family: Family;
  score: number;
  rank: number;
  deltaPoints: number;
}

const byTitle = new Intl.Collator().compare; // the same order as localeCompare, many times faster

/** Standard competition ranking: families on equal scores share a rank (1, 2, 2, 4). */
export const rankFamilies = (families: Family[], timeframe: Timeframe, category: LeaderboardCategory): RankedFamily[] => {
  const sorted = families
    .map((family) => ({ family, score: familyScoreFor(family, timeframe, category) }))
    .sort((a, b) => b.score - a.score || byTitle(a.family.displayTitle, b.family.displayTitle));
  let firstWithScore = 0;
  return sorted.map((item, index) => {
    if (item.score !== sorted[firstWithScore].score) firstWithScore = index;
    const prev = index > 0 ? sorted[index - 1] : null;
    return { family: item.family, score: item.score, rank: firstWithScore + 1, deltaPoints: prev ? Math.max(0, prev.score - item.score) : 0 };
  });
};

// ---------- Anti-gaming ----------
export interface FlagInput {
  points: number;
  rule?: CategoryRule;
  studentId?: string;
  awarderId: string;
  nowMs: number;
  existing: PointEntry[];
  settings: AppSettings;
}

export const evaluateAwardFlags = ({ points, rule, studentId, awarderId, nowMs, existing, settings }: FlagInput): string[] => {
  const reasons: string[] = [];
  if (rule?.maxPointsPerEntry && points > rule.maxPointsPerEntry) {
    reasons.push(`Above the ${rule.maxPointsPerEntry}-point guideline for ${rule.name}`);
  }
  if (points >= settings.flagThresholdPoints) {
    reasons.push(`Large single award (${points} pts; review threshold is ${settings.flagThresholdPoints})`);
  }
  if (studentId) {
    const hourAgo = nowMs - 60 * 60 * 1000;
    const recent = existing.filter(
      (a) => a.studentId === studentId && a.awardedByTeacherId === awarderId && new Date(a.timestamp).getTime() >= hourAgo && a.status !== 'voided'
    ).length;
    if (recent + 1 >= settings.flagRapidAwardCount) {
      reasons.push(`${recent + 1} awards to the same student by the same staff member within an hour`);
    }
  }
  return reasons;
};

export interface StaffActivityStat {
  staffId: string;
  staffName: string;
  awards: number;
  totalPoints: number;
  averagePoints: number;
  flagged: number;
  unusual: boolean;
  note?: string;
}

/**
 * "Unusual activity" view: per staff member over the last N days. A member is highlighted
 * when their average award, or number of awards, is well above the school average.
 */
export const staffActivityStats = (activities: PointEntry[], nowMs: number, days = 14): StaffActivityStat[] => {
  const since = nowMs - days * 24 * 60 * 60 * 1000;
  const recent = activities.filter((a) => a.awardedByRole !== 'automated' && a.status !== 'voided' && new Date(a.timestamp).getTime() >= since);
  const byStaff = new Map<string, StaffActivityStat>();
  recent.forEach((a) => {
    const s =
      byStaff.get(a.awardedByTeacherId) ||
      ({ staffId: a.awardedByTeacherId, staffName: a.recordedByTeacher, awards: 0, totalPoints: 0, averagePoints: 0, flagged: 0, unusual: false } as StaffActivityStat);
    s.awards += 1;
    s.totalPoints += a.rawPoints;
    if (a.flagged && !a.flagReviewedAt) s.flagged += 1;
    byStaff.set(a.awardedByTeacherId, s);
  });
  const stats = [...byStaff.values()].map((s) => ({ ...s, averagePoints: s.awards ? Math.round((s.totalPoints / s.awards) * 10) / 10 : 0 }));
  if (stats.length >= 2) {
    const totalAwards = stats.reduce((n, s) => n + s.awards, 0);
    const totalPts = stats.reduce((n, s) => n + s.totalPoints, 0);
    const avgAward = totalPts / Math.max(1, totalAwards);
    const avgCount = totalAwards / stats.length;
    stats.forEach((s) => {
      if (s.awards >= 3 && s.averagePoints > avgAward * 1.5) {
        s.unusual = true;
        s.note = `Average award (${s.averagePoints}) is well above the school average (${Math.round(avgAward * 10) / 10})`;
      } else if (s.awards >= 5 && s.awards > avgCount * 2) {
        s.unusual = true;
        s.note = `Gave ${s.awards} awards, about double the staff average (${Math.round(avgCount)})`;
      }
    });
  }
  return stats.sort((a, b) => b.totalPoints - a.totalPoints);
};
