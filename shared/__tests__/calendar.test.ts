import { describe, expect, it } from 'vitest';
import { buildClientState, runAction, type DbState } from '../engine';
import { eventDates, eventsBetween, eventTime, localNow, longDate, noSchoolOn, readCalendarRows, readDate, schoolTime, schoolWeek, timeWords } from '../calendar';
import { schoolDay, teachersWithoutAwards } from '../oversight';
import { familyDay, summaryDayOf, summaryPush, summaryText } from '../summary';
import { awardPush, eventPush, weekPush } from '../wording';
import { ADMIN, BENNETT, LEO, REED, as, makeDb } from './fixture';

const GRADE = 'user-section-grade';
const HEAD = 'user-exec-head';
const run = (db: DbState, user: string, name: Parameters<typeof runAction>[2], args: unknown) => runAction(db, as(db, user), name, args);
const view = (db: DbState, user: string) => buildClientState(db, as(db, user));
const T = '2027-01-13'; // a Wednesday

describe('dates', () => {
  it('reads the ways a school writes a date, day first', () => {
    for (const t of ['2027-01-12', '12/01/2027', '12-1-27', '12 January 2027', '12th Jan 2027', 'Tuesday, 12th January, 2027', 'January 12, 2027', 'Tue 12 Jan', '12/01', '12-Jan-27']) expect(readDate(t, T), t).toBe('2027-01-12');
    expect(readDate('20 December', T)).toBe('2026-12-20');
    for (const t of ['', 'soon', '31/02/2027', '13/13/2027', '2027-02-30']) expect(readDate(t, T), t).toBeUndefined();
  });
  it('uses the Lagos day and clock', () => {
    expect(schoolDay('2027-01-12T23:30:00Z')).toBe('2027-01-13');
    expect(schoolTime(Date.parse('2027-01-12T15:05:00Z'))).toBe('16:05');
  });
  it('shows the week from Monday, and on Sunday the one about to begin', () => {
    expect(schoolWeek(T)).toEqual({ from: '2027-01-11', to: '2027-01-17' });
    expect(schoolWeek('2027-01-11').from).toBe('2027-01-11');
    expect(schoolWeek('2027-01-17').from).toBe('2027-01-18');
  });
});

describe('reading the calendar file', () => {
  it('takes ranges, sections and holidays, and names what it cannot read', () => {
    const { events, problems } = readCalendarRows([
      ['Date', 'End date', 'Activity', 'Section', 'No school', 'Note'],
      ['25/01/2027', '', 'Open Day', '', '', 'Come at 10'],
      ['15 Feb 2027', '19 Feb 2027', 'Mid-term break', 'All', 'Yes', ''],
      ['1 March to 5 March', '', 'Mock exams', 'Secondary', '', ''],
      ['someday', '', 'Mystery', '', '', ''],
      ['26/01/2027', '', 'Club', 'Swimming pool', '', ''],
      ['', '', '', '', '', '']
    ], T);
    expect(events).toEqual([
      expect.objectContaining({ title: 'Open Day', startsOn: '2027-01-25', section: undefined, note: 'Come at 10' }),
      expect.objectContaining({ title: 'Mid-term break', endsOn: '2027-02-19', noSchool: true }),
      expect.objectContaining({ title: 'Mock exams', startsOn: '2027-03-01', endsOn: '2027-03-05', section: 'Secondary School' })
    ]);
    expect(problems).toHaveLength(2);
    expect(readCalendarRows([['Name'], ['x']]).problems[0]).toMatch(/Date and Activity/);
  });
});

describe('who may change the calendar', () => {
  const ev = { title: 'Open Day', startsOn: '2027-01-25' };
  it('super admin everything, section admin only the own section, others nothing', () => {
    const db = makeDb();
    expect(run(db, ADMIN, 'saveEvent', ev).ok).toBe(true);
    const all = db.calendar[0].id;
    expect(run(db, GRADE, 'saveEvent', ev).ok).toBe(false);
    expect(run(db, GRADE, 'saveEvent', { ...ev, section: 'Secondary School' }).ok).toBe(false);
    expect(run(db, GRADE, 'saveEvent', { ...ev, title: 'Spelling Bee', section: 'Grade School' }).ok).toBe(true);
    expect(run(db, GRADE, 'saveEvent', { ...ev, id: all, section: 'Grade School' }).ok).toBe(false); // cannot take over a whole-school entry
    expect(run(db, GRADE, 'deleteEvent', { id: all }).ok).toBe(false);
    expect(run(db, GRADE, 'importEvents', { events: [{ ...ev, title: 'A', section: 'Grade School' }, { ...ev, title: 'B' }] }).ok).toBe(false);
    for (const who of [REED, BENNETT, LEO, HEAD]) {
      expect(run(db, who, 'saveEvent', { ...ev, title: 'X' }).ok, who).toBe(false);
      expect(run(db, who, 'deleteEvent', { id: all }).ok, who).toBe(false);
    }
    expect(db.calendar.map((e) => e.title)).toEqual(['Open Day', 'Spelling Bee']);
  });
  it('checks what is entered and skips doubles on a second import', () => {
    const db = makeDb();
    expect(run(db, ADMIN, 'saveEvent', { title: '', startsOn: T }).ok).toBe(false);
    expect(run(db, ADMIN, 'saveEvent', { title: 'x', startsOn: '2027-02-30' }).ok).toBe(false);
    expect(run(db, ADMIN, 'saveEvent', { title: 'x', startsOn: T, endsOn: '2027-01-01' }).ok).toBe(false);
    const events = [ev, { title: 'Break', startsOn: '2027-02-15', endsOn: '2027-02-19', noSchool: true }];
    expect(run(db, ADMIN, 'importEvents', { events }).ok).toBe(true);
    run(db, ADMIN, 'importEvents', { events });
    expect(db.calendar).toHaveLength(2);
  });
  it('everyone sees the whole-school entries and those of their own section', () => {
    const db = makeDb();
    run(db, ADMIN, 'importEvents', { events: [ev, { ...ev, title: 'Grade fair', section: 'Grade School' }, { ...ev, title: 'Year 12 prom', section: 'Secondary School' }] });
    db.calendar[0].reminded = ['early'];
    for (const who of [REED, BENNETT, LEO, GRADE]) expect(view(db, who).calendar.map((e) => e.title), who).toEqual(['Open Day', 'Grade fair']);
    for (const who of [ADMIN, HEAD]) expect(view(db, who).calendar).toHaveLength(3);
    expect(JSON.stringify(view(db, BENNETT).calendar)).not.toContain('reminded');
  });
  it('a new date is announced again', () => {
    const db = makeDb();
    run(db, ADMIN, 'saveEvent', ev);
    db.calendar[0].reminded = ['early'];
    run(db, ADMIN, 'saveEvent', { ...ev, id: db.calendar[0].id, note: 'Bring a friend' });
    expect(db.calendar[0].reminded).toEqual(['early']);
    run(db, ADMIN, 'saveEvent', { ...ev, id: db.calendar[0].id, startsOn: '2027-01-26' });
    expect(db.calendar[0].reminded).toBeUndefined();
  });
});

describe('days without school', () => {
  const calendar = [{ id: 'a', title: 'Break', startsOn: '2027-01-13', endsOn: '2027-01-14', noSchool: true, section: 'Grade School' }, { id: 'b', title: 'Holiday', startsOn: '2027-01-18', noSchool: true }];
  it('covers weekends, whole-school holidays and section breaks', () => {
    expect(noSchoolOn(calendar, '2027-01-14', 'Grade School')).toBe(true);
    expect(noSchoolOn(calendar, '2027-01-14', 'Secondary School')).toBe(false);
    expect(noSchoolOn(calendar, '2027-01-18', 'Secondary School')).toBe(true);
    expect(noSchoolOn([], '2027-01-16')).toBe(true);
    expect(eventsBetween(calendar, '2027-01-14', '2027-01-14').map((e) => e.id)).toEqual(['a']);
  });
  it('no teacher is reported for a holiday', () => {
    const db = makeDb();
    expect(teachersWithoutAwards(db.teachers, [], T, [], db.classes).length).toBeGreaterThan(0);
    expect(teachersWithoutAwards(db.teachers, [], '2027-01-18', calendar, db.classes)).toEqual([]);
    expect(teachersWithoutAwards(db.teachers, [], T, calendar, db.classes).map((t) => t.id)).not.toContain('teach-reed');
  });
});

describe('the daily summary', () => {
  const at = (time: string, day = T) => new Date(`${day}T${time}:00+01:00`).toISOString();
  const setup = () => {
    const db = makeDb();
    db.activities = [];
    const fam = db.families.find((f) => f.id === 'fam-bennett')!;
    const give = (studentId: string | undefined, points: number, when: string, title = 'Homework') =>
      db.activities.push({ id: `a${db.activities.length}`, familyId: fam.id, studentId, title, rawPoints: points, timestamp: when, status: 'approved' } as never);
    return { db, fam, give, day: (d: string) => familyDay(fam, db.activities, d, '16:00', db) };
  };
  it('congratulates the child who earned and encourages the one who did not', () => {
    const { fam, give, day } = setup();
    expect(fam.children.length).toBeGreaterThan(1);
    give(fam.children[0].id, 5, at('09:00'));
    give(fam.children[0].id, 3, at('10:00'), 'Helping');
    const s = day(T)!;
    expect(s.children).toHaveLength(fam.children.length);
    expect(s.children[0]).toMatchObject({ points: 8, didWell: true, reasons: ['Homework', 'Helping'] });
    expect(s.children[1]).toMatchObject({ points: 0, didWell: false });
    expect(summaryText(s)).toContain('earned 8 points (Homework, Helping)');
    expect(summaryText(s)).toContain(s.children[1].words);
    expect(summaryPush(s).body).toContain('Congratulations');
    expect(summaryPush(day('2027-01-14')!).body).not.toMatch(/no points|0 points/i); // gentle on the lock screen
  });
  it('an award after the summary went out is in the next one, never lost or doubled', () => {
    expect(summaryDayOf(at('15:59'), '16:00')).toBe(T);
    expect(summaryDayOf(at('16:00'), '16:00')).toBe('2027-01-14');
    const { fam, give, day } = setup();
    give(fam.children[0].id, 5, at('17:30'));
    expect(day(T)!.total).toBe(0);
    expect(day('2027-01-14')!.total).toBe(5);
  });
  it('is silent at weekends unless something was awarded, and leaves out cancelled awards', () => {
    const { db, fam, give, day } = setup();
    expect(day('2027-01-16')).toBeNull();
    give(fam.children[0].id, 5, at('09:00', '2027-01-16'));
    expect(day('2027-01-16')!.children).toHaveLength(1);
    db.activities[0].status = 'voided';
    expect(day('2027-01-16')).toBeNull();
  });
  it('the parents’ choice of moment is theirs alone', () => {
    const db = makeDb();
    expect(run(db, BENNETT, 'setNotificationPrefs', { awardAlerts: 'day_end' }).ok).toBe(true);
    expect(db.users.find((u) => u.id === BENNETT)!.awardAlerts).toBe('day_end');
    expect(run(db, REED, 'setNotificationPrefs', { awardAlerts: 'day_end' }).ok).toBe(false);
  });
  it('the times in Settings must make sense', () => {
    const db = makeDb();
    const set = (patch: object) => run(db, ADMIN, 'updateSettings', { patch }).ok;
    expect(set({ dayEndTime: '15:30' })).toBe(true);
    for (const patch of [{ dayEndTime: '12:00' }, { dayEndTime: '22:00' }, { morningTime: '04:00' }, { morningTime: 'x' }]) expect(set(patch), JSON.stringify(patch)).toBe(false);
    expect(db.settings.dayEndTime).toBe('15:30');
  });
});

describe('wording', () => {
  it('differs for a parent, a pupil, a teacher and a leader', () => {
    const e = [{ id: 'a', title: 'Open Day', startsOn: '2027-01-14' }];
    for (const say of [eventPush, weekPush]) {
      const said = (['parent', 'student', 'teacher', 'admin'] as const).map((r) => say(r, e, T));
      expect(new Set(said.map((x) => x.title + x.body)).size).toBe(4);
      said.forEach((x) => expect(x.body).toContain('Open Day'));
    }
    const parent = (title: string, more: object = {}, today = T) => eventPush('parent', [{ id: 'a', title, startsOn: '2027-01-14', ...more }], today).body;
    expect(parent('Mid-term tests')).toMatch(/prepare and rest/);
    expect(parent('Christmas Concert')).toMatch(/look forward/);
    expect(parent('World AIDS Day')).not.toMatch(/look forward/);
    expect(parent('Break', { endsOn: '2027-01-20', noSchool: true })).toContain('tomorrow until Wed');
    expect(parent('Break', { endsOn: '2027-01-20', noSchool: true }, '2027-01-18')).toContain('Break until Wed');
    expect(awardPush('student', '', 1, 'Neat work').title).toContain('1 point');
    expect(awardPush('parent', 'Leo', 5, 'Neat work').body).toBe('Leo earned 5 points: Neat work.');
  });
});

describe('the date and clock at the top of the page', () => {
  it('writes the date and the time in words, also around midnight and noon', () => {
    expect(longDate('2026-12-31')).toBe('Thursday 31 December 2026');
    expect(['00:05', '09:30', '12:00', '17:04'].map(timeWords)).toEqual(['12:05 am', '9:30 am', '12:00 pm', '5:04 pm']);
  });
  it('says that the clock time of an activity is Nigerian', () => {
    expect(['10 am', '9:30am - 12 noon', '2 p.m.', '14:00', '9-11'].map((time) => eventTime({ time }))).toEqual(['10 am Nigerian time', '9:30am - 12 noon Nigerian time', '2 p.m. Nigerian time', '14:00 Nigerian time', '9-11 Nigerian time']);
    expect(['After school', 'Period 3', '10 am WAT', '10 am Nigerian time', undefined].map((time) => eventTime({ time }))).toEqual(['After school', 'Period 3', '10 am WAT', '10 am Nigerian time', '']);
    const openDay = { id: 'e', title: 'Open Day', startsOn: '2027-01-25', time: '10 am' } as Parameters<typeof eventDates>[0];
    expect(eventDates(openDay)).toMatch(/, 10 am Nigerian time$/);
    expect(eventPush('parent', [openDay], '2027-01-24').body).toContain('Open Day tomorrow at 10 am Nigerian time');
  });
  it('follows the place the reader is in, with its own date and summer time', () => {
    const at = Date.parse('2026-12-31T23:30:00Z');
    expect(localNow(at, 'Africa/Lagos')).toEqual({ day: '2027-01-01', time: '00:30' });
    expect(localNow(at, 'Europe/London')).toEqual({ day: '2026-12-31', time: '23:30' });
    expect(localNow(at, 'America/New_York')).toEqual({ day: '2026-12-31', time: '18:30' });
    expect(localNow(at, 'Asia/Kolkata')).toEqual({ day: '2027-01-01', time: '05:00' });
    expect(localNow(Date.parse('2027-07-01T12:00:00Z'), 'Europe/London').time).toBe('13:00');
  });
});
