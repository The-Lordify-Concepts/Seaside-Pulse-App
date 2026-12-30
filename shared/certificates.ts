// End-of-term certificates. The area is the one with the most points in the term's own records,
// so a certificate can always be explained and is the same whoever asks for it.
import type { AcademicTerm, AppSettings, Certificate, CategoryId, PointEntry } from '../src/types/pulse';
import { effectivePoints } from './points';

/** Points in the best area that make it a certificate of Excellence or of Achievement. */
export const CERTIFICATE_LEVELS = { excellence: 50, achievement: 15 } as const;

export const LEVEL_TITLE: Record<Certificate['level'], string> = {
  excellence: 'Certificate of Excellence',
  achievement: 'Certificate of Achievement',
  participation: 'Certificate of Participation'
};

const AREAS: Record<CategoryId, { name: string; child: string; family: string }> = {
  attendance_punctuality: { name: 'Punctuality and Attendance', child: 'for being present, on time and ready to learn', family: 'for children who are present, on time and ready to learn' },
  assignments: { name: 'Assignments and Homework', child: 'for careful, complete work handed in on time', family: 'for children whose work is careful, complete and on time' },
  projects: { name: 'Projects and Creativity', child: 'for original ideas and well-finished projects', family: 'for children with original ideas and well-finished projects' },
  behaviour_character: { name: 'Character and Behaviour', child: 'for kindness, respect and good conduct', family: 'for raising children of kindness, respect and good conduct' },
  participation: { name: 'Class Participation', child: 'for taking an active part in lessons and school life', family: 'for children who take an active part in school life' },
  pta_meetings: { name: 'Open Day Attendance', child: 'for taking part in Open Day', family: 'for being there on Open Day and sharing in their children’s learning' },
  event_attendance: { name: 'School Events', child: 'for taking part in school events', family: 'for faithful support of school events' },
  communication: { name: 'Partnership with the School', child: 'for good communication with the school', family: 'for staying in touch and answering the school promptly' },
  volunteering: { name: 'Service to the School', child: 'for willing service to the school', family: 'for giving their time and skills to the school' }
};

export const certificateWords = (c: Pick<Certificate, 'areaId' | 'for'>): { area: string; reason: string } => {
  const a = c.areaId && AREAS[c.areaId];
  if (!a) return { area: 'School Life', reason: c.for === 'family' ? 'for being part of our school family this term' : 'for taking part and making the effort this term' };
  return { area: a.name, reason: c.for === 'family' ? a.family : a.child };
};

/** Which term certificates are given for now: the running one once the school has opened it, otherwise the one that ended last. */
export const certificateTerm = (terms: AcademicTerm[], settings: Pick<AppSettings, 'certificatesOpen'>): AcademicTerm | undefined => {
  const active = terms.find((t) => t.status === 'active');
  if (active && settings.certificatesOpen) return active;
  return terms.filter((t) => t.status === 'archived').sort((a, b) => (a.endedAt || a.startedAt).localeCompare(b.endedAt || b.startedAt)).pop();
};

/** The strongest area of a set of awards, with its points. Nothing when no area has points. */
export const strongestArea = (awards: PointEntry[]): { areaId: CategoryId; points: number; awards: number } | undefined => {
  const sums = new Map<CategoryId, { points: number; awards: number }>();
  for (const a of awards) {
    const p = effectivePoints(a);
    if (!p) continue;
    const s = sums.get(a.categoryId) || { points: 0, awards: 0 };
    sums.set(a.categoryId, { points: s.points + p, awards: s.awards + (p > 0 ? 1 : 0) });
  }
  const [best] = [...sums].filter(([id, s]) => s.points > 0 && AREAS[id]).sort((a, b) => b[1].points - a[1].points || b[1].awards - a[1].awards || a[0].localeCompare(b[0]));
  return best && { areaId: best[0], ...best[1] };
};

/** The term's awards. Older awards carry no term: they belong to the first one. */
export const termAwards = (activities: PointEntry[], term: AcademicTerm, terms: AcademicTerm[]): PointEntry[] =>
  activities.filter((a) => (a.termId ? a.termId === term.id : terms.length <= 1 || (a.timestamp >= term.startedAt && (!term.endedAt || a.timestamp <= term.endedAt))));

export const certificateLevel = (points: number): Certificate['level'] =>
  points >= CERTIFICATE_LEVELS.excellence ? 'excellence' : points >= CERTIFICATE_LEVELS.achievement ? 'achievement' : 'participation';
