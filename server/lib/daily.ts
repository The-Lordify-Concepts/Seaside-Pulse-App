/**
 * What the school's day brings by itself:
 *   morning          on Mondays the week ahead; on other days what comes next
 *                    (routine activities are in Monday's message only)
 *   early afternoon  a nudge to teachers who have not awarded points yet
 *   end of the day   each family's summary, and the list of such teachers for their administrators
 *
 * Every part leaves a mark when it is done, saved together with what it queued, so nothing goes out
 * twice, also when two servers overlap during an update. A server that was asleep at the time catches
 * up when it wakes, as far as that still makes sense.
 */
import type { Message, SchoolEvent } from '../../src/types/pulse.js';
import { addDays, daysBetween, eventDates, eventsBetween, eventsForSections, isQuiet, noSchoolOn, schoolTime, schoolWeek, viewerSections, weekday, weekdayName } from '../../shared/calendar.js';
import { dailyClasses, schoolDay, teachersWithoutAwards } from '../../shared/oversight.js';
import { withSectionClasses } from '../../shared/privacy.js';
import { SECTIONS, sectionOfClass } from '../../shared/school.js';
import { familyDay, onDay, summaryPush, summaryText, type FamilyDay } from '../../shared/summary.js';
import { eventPush, eventsTitle, quietTeachersPush, teacherReminder, weekPush } from '../../shared/wording.js';
import { commitDb, readDb, type DbShape } from '../db.js';
import { queueMessages, queueSummary } from './notify.js';
import { connected, queuePush } from './push.js';

export interface DailyMarks { morning?: string; teachers?: string; dayEnd?: string }

const CATCH_UP_DAYS = 4; // Friday's summary still goes out on Monday
const KEEP_REPORTS_DAYS = 30;

/** Which parts are waiting to be done now. */
export function dailyDue(db: Pick<DbShape, 'daily' | 'settings'>, now: number): { morning: boolean; teachers: boolean; dayEnd: string[] } {
  const today = schoolDay(now);
  const time = schoolTime(now);
  const s = db.settings;
  const done = db.daily || {};
  const lastEnded = time >= s.dayEndTime ? today : addDays(today, -1);
  const dayEnd: string[] = [];
  for (let d = lastEnded; dayEnd.length < CATCH_UP_DAYS && done.dayEnd && d > done.dayEnd; d = addDays(d, -1)) dayEnd.unshift(d);
  return { morning: time >= s.morningTime && (done.morning || '') < today, teachers: time >= s.teacherReminderTime && (done.teachers || '') < today, dayEnd };
}

const sectionsFor = (db: DbShape, u: DbShape['users'][number]) => viewerSections(withSectionClasses(db.classes, u as never), db);

/** Tells everyone with a connected phone about the activities that concern them, in words that suit them. */
function tell(db: DbShape, events: SchoolEvent[], words: typeof eventPush, now: number, today: string, hours: number) {
  if (!events.length) return;
  queuePush(db, connected(db).flatMap((u) => {
    const mine = eventsForSections(events, sectionsFor(db, u));
    return mine.length ? [{ userId: u.id, open: 'calendar', hours, ...words(u.role, mine, today) }] : [];
  }), now);
}

/** The day before an activity: a message in the app, on the phone and by WhatsApp. One for which
 *  Monday's message would come too late is also announced some days before. An activity
 *  that was added too late for the day before is announced on the morning itself. */
function announce(db: DbShape, now: number, today: string, said = new Set<string>()) {
  const early = schoolTime(now) < '12:00';
  const monday = addDays(today, (8 - weekday(today)) % 7 || 7); // the next one after today
  const coming = db.calendar.filter((e) => {
    if (isQuiet(e)) return false;
    const left = daysBetween(today, e.startsOn);
    const had = e.reminded || [];
    if (left === 0) return early && !had.includes('eve');
    return left === 1 ? !had.includes('eve') : !(e.startsOn < monday || (e.startsOn > monday && left <= 3)) && left > 1 && left <= db.settings.eventNoticeDays && !had.includes('early');
  }).sort((a, b) => a.startsOn.localeCompare(b.startsOn));
  if (!coming.length) return;
  const messages: Message[] = [];
  for (const section of [undefined, ...SECTIONS]) {
    const events = coming.filter((e) => (e.section || undefined) === section);
    if (!events.length) continue;
    messages.push({
      id: `msg-cal-${now}-${section ? section.split(' ')[0].toLowerCase() : 'all'}`, sender: 'School calendar', senderId: 'sys-calendar', senderRole: 'system',
      targetAudience: section ? 'section' : 'all', targetFilter: section, title: eventsTitle(events, today),
      body: events.map((e) => `${e.title}: ${eventDates(e)}.${e.noSchool ? ' There is no school.' : ''}${e.note ? ` ${e.note}` : ''}`).join('\n'),
      priority: 'important', channels: ['app', 'whatsapp'], sentAt: new Date(now).toISOString(), isAutomated: true, automatedType: 'event_reminder'
    });
  }
  db.messages.unshift(...messages);
  queueMessages(db, messages, { phone: false });
  tell(db, coming.filter((e) => !said.has(e.id)), eventPush, now, today, 24);
  const ids = new Set(coming.map((e) => e.id));
  db.calendar = db.calendar.map((e) => (ids.has(e.id) ? { ...e, reminded: [...new Set([...(e.reminded || []), 'early', ...(daysBetween(today, e.startsOn) <= 1 ? ['eve'] : [])])] } : e));
}

function morning(db: DbShape, now: number, today: string) {
  let said = new Set<string>();
  if (schoolTime(now) < '12:00') {
    // Mondays: the week ahead, which then also stands for the single reminders of that morning
    if (weekday(today) === 1) {
      const week = schoolWeek(today);
      const events = eventsBetween(db.calendar, week.from, week.to).filter((e) => e.startsOn >= week.from); // not again what began earlier
      tell(db, events, weekPush, now, today, 10);
      said = new Set(events.map((e) => e.id));
    }
  }
  announce(db, now, today, said);
  const old = Date.parse(`${today}T00:00:00Z`) - KEEP_REPORTS_DAYS * 86400000;
  if (db.messages.some((m) => m.automatedType === 'quiet_teachers' && Date.parse(m.sentAt) < old)) db.messages = db.messages.filter((m) => m.automatedType !== 'quiet_teachers' || Date.parse(m.sentAt) >= old);
}

const inTerm = (db: DbShape) => db.terms.some((t) => t.status === 'active');

function remindTeachers(db: DbShape, now: number, today: string) {
  if (!db.settings.teacherReminders || !inTerm(db) || schoolTime(now) >= db.settings.dayEndTime) return;
  const quiet = new Map(teachersWithoutAwards(db.teachers, db.activities, today, db.calendar, db.classes, [...db.homework, ...db.registers]).map((t) => [t.id, t]));
  queuePush(db, connected(db).flatMap((u) => {
    const t = quiet.get(u.linkedEntities?.teacherId || '');
    return t ? [{ userId: u.id, open: 'my-classes', hours: 3, ...teacherReminder(dailyClasses(t)) }] : [];
  }), now);
}

function endOfDay(db: DbShape, now: number, day: string) {
  const end = db.settings.dayEndTime;
  const awards = db.activities.filter((a) => onDay(a, day, end));
  const byFamily = new Map<string, typeof awards>();
  awards.forEach((a) => byFamily.set(a.familyId, [...(byFamily.get(a.familyId) || []), a]));
  const inactive = new Set(db.students.filter((s) => s.isActive === false).map((s) => s.id));
  // between terms only families with news hear from the school
  const summaries = new Map<string, FamilyDay>();
  for (const f of db.families) {
    if (!inTerm(db) && !byFamily.has(f.id)) continue;
    const s = familyDay({ id: f.id, children: f.children.filter((c) => !inactive.has(c.id)) }, byFamily.get(f.id) || [], day, end, db);
    if (s) summaries.set(f.id, s);
  }
  const parentOf = (u: DbShape['users'][number]) => (u.role === 'parent' ? summaries.get(u.linkedEntities?.familyId || '') : undefined);
  queuePush(db, connected(db).flatMap((u) => { const s = parentOf(u); return s ? [{ userId: u.id, open: 'home', hours: 20, ...summaryPush(s) }] : []; }), now);
  if (db.settings.whatsappSummary) queueSummary(db, (u) => { const s = parentOf(u); return s && { day: weekdayName(day), text: summaryText(s) }; });

  if (!db.settings.quietTeacherAlerts || !inTerm(db)) return;
  const quiet = teachersWithoutAwards(db.teachers, db.activities, day, db.calendar, db.classes, [...db.homework, ...db.registers]);
  if (!quiet.length) return;
  const sectionOf = (name: string) => sectionOfClass(db.classes.find((c) => c.name === name) || { name });
  for (const section of SECTIONS) {
    const open = !noSchoolOn(db.calendar, day, section);
    const names = quiet.filter((t) => open && dailyClasses(t).some((c) => sectionOf(c) === section));
    if (!names.length) continue;
    db.messages.unshift({
      id: `msg-quiet-${day}-${section.split(' ')[0].toLowerCase()}`, sender: 'PULSE', senderId: 'sys-quiet', senderRole: 'system', targetAudience: 'staff', targetFilter: section,
      title: `${section}: ${names.length} ${names.length === 1 ? 'teacher' : 'teachers'} gave no points on ${weekdayName(day)}`,
      body: names.map((t) => `${t.name} (${dailyClasses(t).join(', ')})`).join('\n'),
      priority: 'general', channels: ['app'], sentAt: new Date(now).toISOString(), isAutomated: true, automatedType: 'quiet_teachers'
    });
    queuePush(db, connected(db).filter((u) => u.role === 'section_admin' && u.linkedEntities?.section === section).map((u) => ({ userId: u.id, open: 'communications', hours: 15, ...quietTeachersPush(names.length, section) })), now);
  }
  const count = quiet.length;
  queuePush(db, connected(db).filter((u) => u.role === 'admin').map((u) => ({ userId: u.id, open: 'communications', hours: 15, ...quietTeachersPush(count, 'the school') })), now);
}

/** Does everything that is due. Returns what was done. */
export function runDaily(db: DbShape, now = Date.now()): string[] {
  const today = schoolDay(now);
  const marks: DailyMarks = { ...(db.daily || {}) };
  // The very first time, start with the day that has not ended yet
  if (!marks.dayEnd) marks.dayEnd = schoolTime(now) >= db.settings.dayEndTime ? today : addDays(today, -1);
  const due = dailyDue({ settings: db.settings, daily: marks }, now);
  const did: string[] = [];
  if (due.morning) { morning(db, now, today); marks.morning = today; did.push('morning'); }
  if (due.teachers) { remindTeachers(db, now, today); marks.teachers = today; did.push('teachers'); }
  for (const day of due.dayEnd) {
    endOfDay(db, now, day);
    if (day === today) announce(db, now, today); // activities for tomorrow that were added during the day
    marks.dayEnd = day;
    did.push(`end of ${day}`);
  }
  db.daily = marks;
  return did;
}

let running = false;
/** Called every few seconds; costs nothing until something is due. */
export async function dailyTick(now = Date.now()): Promise<void> {
  if (running) return;
  running = true;
  try {
    const db = readDb();
    const due = dailyDue(db, now);
    if (db.daily?.dayEnd && !due.morning && !due.teachers && !due.dayEnd.length) return;
    const did = await commitDb((d) => runDaily(d, now));
    if (did.length) console.log(`Daily round done: ${did.join(', ')}.`);
  } catch (e) {
    console.error('The daily round stopped early:', (e as Error).message);
  } finally {
    running = false;
  }
}
