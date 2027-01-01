// The daily summary each family receives. The screen, the phone notification and WhatsApp all use
// this, so they always say the same thing. Nothing is stored: it is worked out from the awards.
import type { Family, PointEntry, SchoolClass, SchoolEvent } from '../src/types/pulse';
import { addDays, noSchoolOn, schoolTime, weekdayName } from './calendar';
import { schoolDay } from './oversight';
import { effectivePoints } from './points';
import { homeworkBase } from './homework';
import { DAY_POINTS } from './register';
import { sectionOfClass } from './school';

/** The summary an award belongs to: that day's, or the next day's when it came after the summary went out. */
export const summaryDayOf = (timestamp: string, endTime: string): string => {
  const t = Date.parse(timestamp);
  const day = schoolDay(t);
  return schoolTime(t) < endTime ? day : addDays(day, 1);
};

/** The awards one day's summary is about. A week's homework belongs to every day it was ticked on. */
export const onDay = (a: PointEntry, day: string, endTime: string): boolean =>
  a.homework ? a.homework.items.some((i) => summaryDayOf(i.at, endTime) === day)
    : a.attendance ? a.attendance.days.some((d) => summaryDayOf(d.at, endTime) === day) : summaryDayOf(a.timestamp, endTime) === day;

/** What the homework ticked on this day added to the week. */
const homeworkDay = (a: PointEntry, day: string, endTime: string) => {
  const items = a.homework!.items;
  const upTo = (last: boolean) => homeworkBase(items.filter((i) => { const d = summaryDayOf(i.at, endTime); return d < day || (last && d === day); }));
  const today = items.filter((i) => i.result !== 'excused' && summaryDayOf(i.at, endTime) === day);
  return { points: Math.max(0, upTo(true) - upTo(false)), set: today.length, done: today.filter((i) => i.result === 'done').length };
};

/** What the register said on this day. */
const registerDay = (a: PointEntry, day: string, endTime: string) => {
  const marked = a.attendance!.days.filter((d) => summaryDayOf(d.at, endTime) === day);
  const on = marked.find((d) => d.date === day)?.mark;
  return {
    points: marked.reduce((n, d) => n + DAY_POINTS[d.mark], 0),
    reasons: on === 'present' ? ['in school on time'] : on === 'late' ? ['in school, but late'] : marked.some((d) => d.date !== day && d.mark !== 'absent') ? ['attendance on earlier days'] : [],
    absent: on === 'absent'
  };
};

export interface ChildDay { id: string; name: string; firstName: string; points: number; reasons: string[]; didWell: boolean; words: string }
export interface FamilyDay { day: string; children: ChildDay[]; parentPoints: number; total: number }

const first = (n: string) => (n || 'Your child').split(/\s+/)[0];
const PRAISE = [
  (n: string) => `Congratulations, ${n}! That is effort worth celebrating.`,
  (n: string) => `Well done, ${n}! Keep up the good work.`,
  (n: string) => `${n} did very well. Please say a big “well done” at home.`,
  (n: string) => `Bravo, ${n}! Your good habits are showing.`,
  (n: string) => `A day to be proud of, ${n}. Aim just as high next time.`
];
const ENCOURAGE = [
  (n: string) => `Every day is a new chance, ${n}. One good habit is a great start.`,
  (n: string) => `${n} can do it! Finishing homework on time is a good way to begin.`,
  (n: string) => `Do not worry, ${n}. Being on time and taking part will make a difference.`,
  (n: string) => `Great things take practice, ${n}. A little more effort next time will show.`,
  (n: string) => `We believe in you, ${n}. Ask your teacher what you can work on next.`
];
/** The same child gets the same words all day, and different ones the next. */
const pick = <T,>(list: T[], seed: string): T => list[[...seed].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 7) % list.length];

/** One family's day, or null when there is nothing to report (no school and no awards). */
export const familyDay = (
  family: Pick<Family, 'id' | 'children'>,
  awards: PointEntry[],
  day: string,
  endTime: string,
  school: { calendar: SchoolEvent[]; classes: Pick<SchoolClass, 'name' | 'section' | 'yearGroup'>[] }
): FamilyDay | null => {
  const mine = awards.filter((a) => a.familyId === family.id && a.status !== 'voided' && onDay(a, day, endTime));
  const children = family.children.flatMap((c): ChildDay[] => {
    const own = mine.filter((a) => a.studentId === c.id);
    const section = sectionOfClass(school.classes.find((k) => k.name === c.className) || { name: c.className });
    if (!own.length && noSchoolOn(school.calendar, day, section)) return [];
    const homework = own.filter((a) => a.homework).map((a) => homeworkDay(a, day, endTime)).find((h) => h.set > 0);
    const registers = own.filter((a) => a.attendance).map((a) => registerDay(a, day, endTime));
    const away = registers.some((r) => r.absent);
    const others = own.filter((a) => !a.homework && !a.attendance);
    const points = others.reduce((n, a) => n + effectivePoints(a), 0) + (homework?.points || 0) + registers.reduce((n, r) => n + r.points, 0);
    const didWell = points > 0 || (!!homework && homework.done === homework.set);
    return [{ id: c.id, name: c.name, firstName: first(c.name), points, reasons: [...new Set([...(homework?.done ? [`homework, ${homework.done} of ${homework.set} done`] : []), ...registers.flatMap((r) => r.reasons), ...others.map((a) => a.title)])], didWell, words: away && !didWell ? `${first(c.name)} was marked absent from school.` : pick(didWell ? PRAISE : ENCOURAGE, c.id + day)(first(c.name)) }];
  });
  const parentPoints = mine.filter((a) => !a.studentId).reduce((n, a) => n + effectivePoints(a), 0);
  if (!children.length && !parentPoints) return null;
  return { day, children, parentPoints, total: parentPoints + children.reduce((n, c) => n + c.points, 0) };
};

const pts = (n: number) => `${n} ${Math.abs(n) === 1 ? 'point' : 'points'}`;
/** The whole summary in one paragraph, for WhatsApp. */
export const summaryText = (s: FamilyDay): string =>
  [
    ...s.children.map((c) => `${c.firstName} ${c.points > 0 ? `earned ${pts(c.points)}${c.reasons.length ? ` (${c.reasons.slice(0, 3).join(', ')}${c.reasons.length > 3 ? ' and more' : ''})` : ''}` : c.didWell ? 'did all the homework' : 'had no points to add'}. ${c.words}`),
    ...(s.parentPoints > 0 ? [`You earned ${pts(s.parentPoints)} for taking part. Thank you.`] : [])
  ].join(' ');

/** The short form for a phone notification. */
export const summaryPush = (s: FamilyDay): { title: string; body: string } => {
  const well = s.children.filter((c) => c.didWell);
  const title = `${weekdayName(s.day)}’s summary${s.children.length === 1 ? ` for ${s.children[0].firstName}` : ''}`;
  if (well.length) return { title, body: `${well.map((c) => (c.points > 0 ? `${c.firstName} earned ${pts(c.points)}` : `${c.firstName} did all the homework`)).join(', ')}. Congratulations! Tap to see the day.` };
  if (s.children.length) return { title, body: `${s.children.length === 1 ? s.children[0].words : 'Every day is a new chance.'} Tap to see the day.` };
  return { title, body: `You earned ${pts(s.parentPoints)} for taking part. Thank you.` };
};
