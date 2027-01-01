// The daily register. The class teacher marks each child once a day, and PULSE works out the points:
// one attendance entry for each child each week, which grows day by day. Nobody loses points.
import { addDays, noSchoolOn } from './calendar';
import { schoolDay } from './oversight';
import type { AttendanceDay, AttendanceMark, AttendanceWeek, PointEntry, RegisterDay, SchoolEvent } from '../src/types/pulse';

/** A full week on time is worth as much as a full week of homework. */
export const DAY_POINTS: Record<AttendanceMark, number> = { present: 4, late: 2, absent: 0 };
/** How far back a missed day can still be filled in or changed. */
export const REGISTER_DAYS_BACK = 14;

/** School days that can be marked now, newest first. */
export const registerDays = (calendar: SchoolEvent[], section: string | undefined, termStartedAt: string, today = schoolDay()): string[] => {
  const start = schoolDay(termStartedAt);
  return Array.from({ length: REGISTER_DAYS_BACK + 1 }, (_, i) => addDays(today, -i)).filter((d) => d >= start && !noSchoolOn(calendar, d, section));
};

export const markOf = (r: RegisterDay, studentId: string): AttendanceMark | undefined =>
  r.present.includes(studentId) ? 'present' : r.late.includes(studentId) ? 'late' : r.absent.includes(studentId) ? 'absent' : undefined;

/** One child's week. A child who changed class is still counted once a day. */
export const attendanceWeek = (registers: RegisterDay[], studentId: string, week: string): AttendanceWeek => {
  const days = new Map<string, AttendanceDay>();
  for (const r of registers) {
    const mark = markOf(r, studentId);
    if (mark && !days.has(r.date)) days.set(r.date, { date: r.date, mark, at: r.at });
  }
  const list = [...days.values()].sort((a, b) => a.date.localeCompare(b.date));
  return { week, base: list.reduce((n, d) => n + DAY_POINTS[d.mark], 0), days: list };
};

export interface AttendanceTotal { days: number; onTime: number; late: number; absent: number }
/** Days marked, from a child's own entries. */
export const attendanceTotal = (awards: PointEntry[]): AttendanceTotal => {
  const marks = awards.flatMap((a) => a.attendance?.days || []).map((d) => d.mark);
  const count = (m: AttendanceMark) => marks.filter((x) => x === m).length;
  return { days: marks.length, onTime: count('present'), late: count('late'), absent: count('absent') };
};

const days = (n: number) => `${n} ${n === 1 ? 'day' : 'days'}`;
/** "In school 4 of 5 days, late on 1 day" */
export const attendanceWords = (t: AttendanceTotal): string =>
  `In school ${t.days - t.absent} of ${days(t.days)}${t.late ? `, late on ${t.late}` : ''}`;
export const weekWords = (t: AttendanceTotal): string =>
  [t.onTime && `${days(t.onTime)} on time`, t.late && `${days(t.late)} late`, t.absent && `${days(t.absent)} absent`].filter(Boolean).join(', ');
