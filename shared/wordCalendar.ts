// Turns a school's term calendar, as typed in Word, into calendar activities. It reads two ways of
// writing one: a table with a Date and an Activity column (one line for each, or a whole week in one
// row with several dates and activities under each other), and plain lines such as
// "Open Day: 25 January 2027". What is not clear is never guessed silently: it is marked or listed.
import { WEEKDAY, columnsOf, daysBetween, isDay, readDate, weekday, weekdayName, type CalendarRow } from './calendar';
import { schoolDay } from './oversight';
import { SECTIONS, sectionFromText } from './school';
import type { WordText } from './word';

const MONTH = '(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\.?';
const YEAR = '(?:[ ,]*((?:19|20)\\d{2}))?';
const DATE = new RegExp(`(\\d{1,2})(?:st|nd|rd|th)?(?:[ -]*(?:of )?(${MONTH})(?![a-z])${YEAR})?`, 'i');
const JOIN = '\\s*(-|–|—|to|&|and|until)\\s*';
/** "13 September", "15-18 September 2026", "7 & 8 December", "30 Nov. - 4 December" */
const SPAN = new RegExp(`(?<![\\d/.-])${DATE.source}(?:${JOIN}(?:the )?(\\d{1,2})(?:st|nd|rd|th)?[ -]*(?:of )?(${MONTH})(?![a-z])${YEAR})?(?!\\d)`, 'gi');
const NUMBERS = /(?<!\d)(\d{4}-\d{1,2}-\d{1,2}|\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4})(?:\s*(?:-|–|—|to)\s*(\d{4}-\d{1,2}-\d{1,2}|\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}))?(?!\d)/g;

interface Span { from: string; to?: string; text: string; at: number; year?: number }

/** "2026/2027 SESSION" says which year each month belongs to. */
const sessionOf = (lines: string[]): number | undefined => {
  for (const l of lines) {
    const m = l.match(/\b(20\d{2})\s*[/–-]\s*(20\d{2}|\d{2})\b/);
    if (m && Number(m[2]) % 100 === (Number(m[1]) + 1) % 100) return Number(m[1]);
  }
  return undefined;
};

/** Every date in a line, in order. */
function spansIn(raw: string, today: string, session?: number): Span[] {
  const text = raw.replace(WEEKDAY, (w) => ' '.repeat(w.length)); // same length, so positions still fit
  const day = (d: string, month: string, year?: string, near?: string): string | undefined => {
    const first = readDate(`${d} ${month.replace('.', '')}${year ? ` ${year}` : ''}`, near || today);
    if (!first || year || session === undefined) return first;
    const m = Number(first.slice(5, 7));
    const fixed = `${m >= 8 ? session : session + 1}${first.slice(4)}`;
    return isDay(fixed) ? fixed : undefined;
  };
  const out: Span[] = [];
  for (const m of text.matchAll(NUMBERS)) {
    const from = readDate(m[1], today);
    const to = m[2] ? readDate(m[2], today) : undefined;
    if (from && (!m[2] || to)) out.push({ from, to, text: raw.slice(m.index, m.index + m[0].length), at: m.index, year: Number(from.slice(0, 4)) });
  }
  if (out.length) return out;
  for (const m of text.matchAll(SPAN)) {
    const [all, d1, m1, y1, join, d2, m2, y2] = m;
    if (!m1 && !m2) continue; // only a number
    const at = m.index;
    const from = day(d1, m1 || m2, y1 || (d2 ? y2 : undefined));
    if (!from) continue;
    const year = Number(y1 || y2) || undefined;
    if (!d2) { out.push({ from, text: raw.slice(at, at + all.length), at, year }); continue; }
    const to = day(d2, m2, y2 || y1, from);
    if (!to || to < from) continue;
    if (/^(&|and)$/i.test(join) && daysBetween(from, to) > 1) out.push({ from, text: d1, at, year }, { from: to, text: raw.slice(at, at + all.length), at, year });
    else out.push({ from, to, text: raw.slice(at, at + all.length), at, year });
  }
  return out;
}

const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
/** The weekday written next to a date, when it is not the right one. */
const wrongDay = (written: string | undefined, date: string): string | undefined => {
  const name = written?.match(WEEKDAY)?.[0];
  return name && DAYS.indexOf(name.slice(0, 3).toLowerCase()) !== weekday(date) ? `${weekdayName(date)}` : undefined;
};

const cleanTitle = (t: string) => t.replace(/^[\s•·▪*:;,.|–—-]+|[\s:;,.|–—-]+$/g, '').replace(/\s+/g, ' ').slice(0, 100);
const closed = (t: string) =>
  /\b(public holiday|national holiday|mid-? ?term break|half-? ?term|holidays?|no school|school closed|break)\b/i.test(t) && !/\bresum|\bconcert|\bparty|\bbreak(?:ing)? (?:up|fast)\b|\b(?:begins?|starts?|ends?)$/i.test(t);

/** "Mid-Term Break Begins" and "Mid-Term Break Ends" are one activity. */
function joinHalves(events: CalendarRow[]): CalendarRow[] {
  const out: CalendarRow[] = [];
  for (const e of events) {
    const name = e.title.match(/^(.*\S)\s+(?:ends?|closes)$/i)?.[1];
    const start = name && out.find((o) => o.title.toLowerCase().replace(/\s+(begins?|starts?|commences?)$/, '') === name.toLowerCase() && o.title.toLowerCase() !== name.toLowerCase() && o.startsOn < e.startsOn && daysBetween(o.startsOn, e.startsOn) < 60 && !o.endsOn);
    if (!start) { out.push({ ...e }); continue; }
    Object.assign(start, { title: name, endsOn: e.startsOn, noSchool: closed(name) || undefined });
  }
  return out;
}

function readTable(rows: string[][][], today: string, session: number | undefined, events: CalendarRow[], problems: string[]): boolean {
  const at = rows.findIndex((r) => { const c = columnsOf(r.map((x) => x.join(' '))); return c.date >= 0 && c.title >= 0; });
  if (at < 0) return false;
  const head = rows[at].map((x) => x.join(' '));
  const col = columnsOf(head);
  const daysAt = head.findIndex((h, i) => i !== col.date && /^days?$/i.test(h.trim()));
  for (const row of rows.slice(at + 1)) {
    if (row.length < 2) { // a heading across the table
      row.flat().filter((l) => spansIn(l, today, session).length).forEach((l) => problems.push(`“${l}”: please add this one yourself.`));
      continue;
    }
    const get = (k: string) => (col[k] >= 0 ? row[col[k]] || [] : []);
    const dates = get('date');
    const names = get('title').map(cleanTitle).filter(Boolean);
    if (!dates.length && !names.length) continue;
    const spans = dates.flatMap((d) => spansIn(d, today, session).map((s) => ({ ...s, line: d })));
    const unread = dates.filter((d) => /\d/.test(d) && !spansIn(d, today, session).length);
    unread.forEach((d) => problems.push(`The date “${d}” could not be read (${names[0] || 'no activity'}).`));
    if (!names.length) { if (spans.length) problems.push(`${spans.map((s) => s.text).join(', ')}: no activity is written there.`); continue; }
    if (!spans.length) { if (!unread.length) problems.push(`“${names.join('”, “')}”: no date is written there.`); continue; }
    if (unread.length) { problems.push(`Because of that, these were left out: ${names.join('; ')}.`); continue; } // the lines no longer match
    const end = get('end').length === 1 && spans.length === 1 ? spansIn(get('end')[0], today, session)[0]?.from : undefined;
    const sectionText = get('section').join(' ');
    const section = SECTIONS.find((s) => s.toLowerCase() === sectionText.toLowerCase()) || sectionFromText(sectionText);
    const written = daysAt >= 0 ? (row[daysAt] || []) : [];
    const one = names.length === 1;
    names.forEach((title, i) => {
      const s = spans[Math.min(i, spans.length - 1)];
      const check: string[] = [];
      if (names.length > spans.length && i >= spans.length - 1 && spans.length > 1) check.push('There are more activities than dates in this week. Is this the right day?');
      const off = wrongDay(s.line, s.from) || (written.length === dates.length ? wrongDay(written[dates.indexOf(s.line)], s.from) : undefined);
      if (off) check.push(`The document names another weekday, but this date is a ${off}.`);
      const last = one && end && end >= s.from ? end : s.to;
      events.push({
        title, startsOn: s.from, endsOn: last && last !== s.from ? last : undefined, section,
        time: one ? get('time').join(' ') || undefined : undefined, note: one ? get('note').join(' ') || undefined : undefined,
        noSchool: closed(title) || (one && /^(y|yes|true|x|closed|holiday)$/i.test(get('noSchool').join(' '))) || undefined,
        check: check.join(' ') || undefined
      });
    });
    if (one) spans.slice(1).forEach((s) => events.push({ ...events[events.length - 1], startsOn: s.from, endsOn: s.to }));
    else spans.slice(names.length).forEach((s) => problems.push(`${s.text}: no activity is written for this date.`));
  }
  return true;
}

export function readWordCalendar(word: WordText, today = schoolDay()): { events: CalendarRow[]; problems: string[] } {
  const events: CalendarRow[] = [];
  const problems: string[] = [];
  const session = sessionOf([...word.lines, ...word.tables.flat(3)]);
  const read = word.tables.map((t) => readTable(t, today, session, events, problems));
  // Tables without named columns are read line by line, like the text around them
  const lines = [...word.lines, ...word.tables.flatMap((t, i) => (read[i] ? [] : t.map((r) => r.map((c) => c.join(' ')).join(' ').trim())))];
  for (const line of lines) {
    if (/\b20\d{2}\s*[/–-]\s*(20)?\d{2}\b/.test(line)) continue; // the title of the document
    const spans = spansIn(line, today, session);
    if (!spans.length) continue;
    const s = spans[0];
    const start = line.indexOf(s.text, s.at);
    const title = cleanTitle(`${line.slice(0, start)} ${line.slice(start + s.text.length)}`.replace(WEEKDAY, ' ').replace(/\(\s*\)/g, ' '));
    const off = wrongDay(line, s.from);
    const otherYear = session !== undefined && s.year !== undefined && s.year !== (Number(s.from.slice(5, 7)) >= 8 ? session : session + 1);
    if (spans.length > 1 || title.replace(/[^a-z]/gi, '').length < 3) problems.push(`“${line}”: please add this one yourself.`);
    else if (otherYear) problems.push(`“${line}”: the year does not fit the ${session}/${session! + 1} session. Please add this one yourself.`);
    else if (/\d/.test(line.slice(start + s.text.length).match(/^\s*\d+/)?.[0] || '')) problems.push(`“${line}”: the year is not complete. Please add this one yourself.`);
    else events.push({ title, startsOn: s.from, endsOn: s.to !== s.from ? s.to : undefined, noSchool: closed(title) || undefined, check: off ? `The document names another weekday, but this date is a ${off}.` : undefined });
  }
  const joined = joinHalves(events);
  // Dates far apart from all others are usually a slip in the year
  const days = joined.map((e) => e.startsOn).sort();
  const middle = days[days.length >> 1];
  joined.forEach((e) => { if (Math.abs(daysBetween(middle, e.startsOn)) > 300) e.check = [e.check, 'This date is far from the others. Is the year right?'].filter(Boolean).join(' '); });
  joined.sort((a, b) => a.startsOn.localeCompare(b.startsOn));
  if (!joined.length && !problems.length) problems.push('No dates were found in this document. It needs a table with the columns Date and Activity, or lines such as “Open Day: 25 January 2027”.');
  return { events: joined, problems };
}
