// The school calendar: which activities concern whom, which days have no school, and reading the
// school's own list of dates. Days are plain YYYY-MM-DD text in Lagos time.
import type { SchoolEvent } from '../src/types/pulse';
import { isWeekend, schoolDay } from './oversight';
import { SECTIONS, sectionFromText, sectionOfClass } from './school';
import { isClassStaff, seesWholeSchool, viewerClassNames, viewerFamilyId, type Viewer } from './privacy';

/** As a school writes them: Mon, Tues, Wednesday, Thur … */
export const WEEKDAY = /\b(mon|tue|tues|wed|weds|thu|thur|thurs|fri|sat|sun|(?:mon|tues|wednes|thurs|fri|satur|sun)day)s?\b\.?/gi;
const DAY_MS = 86400000;
const at = (day: string) => Date.parse(`${day}T12:00:00Z`);

export const isDay = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(at(v)) && new Date(at(v)).toISOString().slice(0, 10) === v;
export const addDays = (day: string, n: number): string => new Date(at(day) + n * DAY_MS).toISOString().slice(0, 10);
export const daysBetween = (from: string, to: string): number => Math.round((at(to) - at(from)) / DAY_MS);
/** 0 = Sunday … 6 = Saturday */
export const weekday = (day: string): number => new Date(at(day)).getUTCDay();

/** Lagos clock time as HH:MM. Nigeria keeps UTC+1 all year. */
export const schoolTime = (now: number | Date = Date.now()): string => new Date(+now + 3600000).toISOString().slice(11, 16);

/** Monday to Sunday of the week that matters now: on a Sunday that is the week about to begin. */
export const schoolWeek = (day: string): { from: string; to: string } => {
  const d = weekday(day);
  const from = addDays(day, d === 0 ? 1 : 1 - d);
  return { from, to: addDays(from, 6) };
};

const lastDay = (e: SchoolEvent) => e.endsOn || e.startsOn;
export const eventsBetween = (events: SchoolEvent[], from: string, to: string): SchoolEvent[] =>
  events.filter((e) => e.startsOn <= to && lastDay(e) >= from).sort((a, b) => a.startsOn.localeCompare(b.startsOn) || a.title.localeCompare(b.title));

const fmt = (day: string, o: Intl.DateTimeFormatOptions) => new Date(at(day)).toLocaleDateString('en-GB', { ...o, timeZone: 'UTC' });
export const weekdayName = (day: string) => fmt(day, { weekday: 'long' });
/** Thursday 31 December 2026 */
export const longDate = (day: string) => `${weekdayName(day)} ${fmt(day, { day: 'numeric', month: 'long', year: 'numeric' })}`;
/** The date and time where the reader is: their device's own time zone, unless one is named. The school's days still follow schoolDay(). */
export const localNow = (now: number | Date = Date.now(), timeZone?: string): { day: string; time: string } => {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone }).formatToParts(now).map((x) => [x.type, x.value]));
  return { day: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
};
/** 17:04 as 5:04 pm */
export const timeWords = (time: string) => { const [h, m] = time.split(':'); return `${+h % 12 || 12}:${m} ${+h < 12 ? 'am' : 'pm'}`; };
export const shortDate = (day: string) => fmt(day, { weekday: 'short', day: 'numeric', month: 'short' });
/** The activity's time as people read it. Clock times say they are Nigerian, for families abroad; words such as "After school" stay as they are. */
export const eventTime = (e: Pick<SchoolEvent, 'time'>): string => {
  const t = (e.time || '').trim();
  const clock = /\d\s*[ap]\.?\s?m\b|\d[:.]\d\d|\bnoon\b|\d\s*o.?clock|^\d{1,2}(\s*(-|–|to)\s*\d{1,2})?$/i.test(t);
  return clock && !/nigeria|\bwat\b|\bgmt\b|\butc\b/i.test(t) ? `${t} Nigerian time` : t;
};
export const eventDates = (e: SchoolEvent) =>
  `${shortDate(e.startsOn)}${e.endsOn && e.endsOn !== e.startsOn ? ` to ${shortDate(e.endsOn)}` : ''}${e.time ? `, ${eventTime(e)}` : ''}`;
/** "today", "tomorrow", "on Fri 9 Jan", or "until Sun 10 Jan" once it has begun */
export const eventWhen = (e: SchoolEvent, today: string) => {
  const n = daysBetween(today, e.startsOn);
  if (n < 0) return `until ${shortDate(lastDay(e))}`;
  return n === 0 ? 'today' : n === 1 ? 'tomorrow' : `on ${shortDate(e.startsOn)}`;
};

/** Things that come round all the time. They are in Monday's message and get no reminder of their own. */
export const isRoutine = (title: string): boolean => /\bweekly\b|\bco-? ?curricular\b|\brevision\b|\brehears|^\s*(world|international) (?!.*competition).*\bday\b/i.test(title);
export const isQuiet = (e: Pick<SchoolEvent, 'title' | 'quiet'>): boolean => e.quiet ?? isRoutine(e.title);

/** Weekends, and days the calendar marks as having no school (for the whole school or this section). */
export const noSchoolOn = (events: SchoolEvent[], day: string, section?: string): boolean =>
  isWeekend(day) || events.some((e) => e.noSchool && e.startsOn <= day && lastDay(e) >= day && (!e.section || e.section === section));

/** The sections a person belongs to, or null for people who follow the whole school. */
export const viewerSections = (user: Viewer, data: { classes: { name: string; section?: string; yearGroup?: string }[]; families: { id: string; children: { className: string }[] }[] }): string[] | null => {
  if (seesWholeSchool(user)) return null;
  if (user.role === 'section_admin') return [user.linkedEntities?.section || ''];
  const names = isClassStaff(user) ? viewerClassNames(user)
    : user.role === 'student' ? [user.linkedEntities?.className || '']
    : (data.families.find((f) => f.id === viewerFamilyId(user))?.children || []).map((c) => c.className);
  return [...new Set(names.filter(Boolean).map((name) => sectionOfClass(data.classes.find((c) => c.name === name) || { name }) || '').filter(Boolean))];
};
export const eventsForSections = (events: SchoolEvent[], sections: string[] | null): SchoolEvent[] =>
  sections === null ? events : events.filter((e) => !e.section || sections.includes(e.section));

// ---------- reading the school's list ----------
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const pad = (n: number) => String(n).padStart(2, '0');

/** Reads 2027-01-12, 12/01/2027 (day first), 12 January 2027, Tue 12th Jan or January 12, 2027.
 *  Without a year, the date nearest to today is meant. */
export const readDate = (raw: unknown, today = schoolDay()): string | undefined => {
  const t = String(raw ?? '').trim().toLowerCase().replace(/(\d)(st|nd|rd|th)\b/g, '$1').replace(/\b(mon|tue|wed|thu|fri|sat|sun)[a-z]*\b\.?,?/g, '').replace(/,/g, ' ').replace(/\s+/g, ' ').trim();
  if (!t) return undefined;
  const make = (y: number | undefined, m: number, d: number): string | undefined => {
    if (y !== undefined) { const day = `${y < 100 ? 2000 + y : y}-${pad(m)}-${pad(d)}`; return isDay(day) ? day : undefined; }
    const year = Number(today.slice(0, 4));
    return [year - 1, year, year + 1].map((n) => `${n}-${pad(m)}-${pad(d)}`).filter(isDay).sort((a, b) => Math.abs(daysBetween(today, a)) - Math.abs(daysBetween(today, b)))[0];
  };
  let m = t.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
  if (m) return make(+m[1], +m[2], +m[3]);
  m = t.match(/^(\d{1,2})[-/.](\d{1,2})(?:[-/.](\d{2}|\d{4}))?$/);
  if (m) return make(m[3] ? +m[3] : undefined, +m[2], +m[1]);
  const month = (w: string) => MONTHS.indexOf(w.slice(0, 3)) + 1;
  m = t.match(/^(\d{1,2})[ -]?(?:of )?([a-z]{3,9})\.?(?:[ -](\d{2}|\d{4}))?$/);
  if (m && month(m[2])) return make(m[3] ? +m[3] : undefined, month(m[2]), +m[1]);
  m = t.match(/^([a-z]{3,9})\.? (\d{1,2})(?: (\d{4}))?$/);
  if (m && month(m[1])) return make(m[3] ? +m[3] : undefined, month(m[1]), +m[2]);
  return undefined;
};

/** `check` is only for the person who looks over a list before it is added. */
export interface CalendarRow { check?: string;  title: string; startsOn: string; endsOn?: string; time?: string; section?: string; noSchool?: boolean; quiet?: boolean; note?: string }
const HEADERS: Record<string, string[]> = {
  date: ['date', 'dates', 'days and dates', 'date and day', 'day and date', 'start', 'start date', 'starts', 'from', 'day'],
  end: ['end', 'end date', 'ends', 'to', 'until'],
  title: ['activity', 'event', 'title', 'name', 'activities', 'events', 'programme', 'program', 'programmes', 'particulars'],
  time: ['time', 'start time'],
  section: ['section', 'school section', 'for', 'who'],
  noSchool: ['no school', 'holiday', 'school closed', 'closed'],
  note: ['note', 'notes', 'details', 'description', 'remark', 'remarks']
};
/** Which column holds what, by the names in the first row. */
export const columnsOf = (row: string[]): Record<string, number> => {
  const head = row.map((h) => h.toLowerCase().replace(/&/g, ' and ').replace(/[^a-z ]/g, ' ').replace(/\s+/g, ' ').trim());
  // 'day' alone names the dates only when no other column does
  return Object.fromEntries(Object.entries(HEADERS).map(([k, names]) => [k, head.findIndex((h) => names.includes(h) && !(k === 'date' && h === 'day' && head.some((x) => x !== 'day' && names.includes(x))))]));
};
const whole = (t: string) => !t || /^(all|every|whole|general|both|school)/i.test(t);

/** Turns the rows of a spreadsheet into calendar activities, and says what could not be read. */
export const readCalendarRows = (rows: string[][], today = schoolDay()): { events: CalendarRow[]; problems: string[] } => {
  const clean = rows.map((r) => r.map((c) => c.trim())).filter((r) => r.some(Boolean));
  if (!clean.length) return { events: [], problems: ['There is nothing in this file.'] };
  const col = columnsOf(clean[0]);
  if (col.date < 0 || col.title < 0) return { events: [], problems: ['The first row must name the columns, with at least Date and Activity.'] };
  const events: CalendarRow[] = [];
  const problems: string[] = [];
  clean.slice(1).forEach((r, i) => {
    const get = (k: string) => (col[k] >= 0 ? r[col[k]] || '' : '');
    const line = `Row ${i + 2}`;
    const title = get('title');
    if (!title) { problems.push(`${line}: the activity has no name.`); return; }
    // "12/01/2027 - 16/01/2027" or "12 January to 16 January" in one cell
    const span = get('end') ? [get('date'), get('end')] : get('date').split(/\s+(?:to|-|–|—)\s+|\s*[–—]\s*/i);
    const startsOn = readDate(span[0], today);
    if (!startsOn) { problems.push(`${line} (${title}): the date “${get('date')}” could not be read.`); return; }
    const endsOn = span[1] ? readDate(span[1], startsOn) : undefined;
    if (span[1] && !endsOn) { problems.push(`${line} (${title}): the end date “${span[1]}” could not be read.`); return; }
    if (endsOn && endsOn < startsOn) { problems.push(`${line} (${title}): it ends before it starts.`); return; }
    const raw = get('section');
    const section = whole(raw) ? undefined : SECTIONS.find((s) => s.toLowerCase() === raw.toLowerCase()) || sectionFromText(raw);
    if (!whole(raw) && !section) { problems.push(`${line} (${title}): “${raw}” is not a section of the school.`); return; }
    events.push({ title, startsOn, endsOn: endsOn === startsOn ? undefined : endsOn, time: get('time') || undefined, section, noSchool: /^(y|yes|true|1|x|closed|holiday|no school)$/i.test(get('noSchool')) || undefined, note: get('note') || undefined });
  });
  return { events, problems };
};
