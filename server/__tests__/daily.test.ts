import { beforeEach, describe, expect, it } from 'vitest';
import { ADEBAYO, ADMIN, BENNETT, LEO, OKAFOR, REED, makeDb } from '../../shared/__tests__/fixture';
import { runAction, type Actor } from '../../shared/engine';
import type { DbShape } from '../db';
import { runDaily } from '../lib/daily';
import { queueAlerts } from '../lib/notify';

const GRADE = 'user-section-grade';
const at = (day: string, time: string) => Date.parse(`${day}T${time}:00+01:00`);
const WED = '2027-01-13';
let db: DbShape;
const connect = (...ids: string[]) => { db.devices = ids.map((id) => ({ id: `d-${id}`, userId: id, endpoint: 'x', p256dh: '', auth: '', since: '' })); };
const user = (id: string) => db.users.find((u) => u.id === id)!;
const pushes = (id?: string) => (db.pushQueue || []).filter((p) => !id || p.userId === id);
const clear = () => { db.pushQueue = []; db.outbox = []; };
const act = (who: string, name: Parameters<typeof runAction>[2], args: unknown) => {
  const before = { activities: new Set(db.activities.map((a) => a.id)), messages: new Set(db.messages.map((m) => m.id)) };
  const r = runAction(db, user(who) as unknown as Actor, name, args);
  if (r.ok) queueAlerts(db, before);
  return r;
};
const give = (studentId: string, familyId: string, day: string, time = '10:00', by = 'teach-reed') =>
  db.activities.unshift({ id: `t-${db.activities.length}`, familyId, studentId, title: 'Homework', rawPoints: 5, timestamp: new Date(at(day, time)).toISOString(), status: 'approved', awardedByTeacherId: by } as never);

beforeEach(() => {
  db = { ...makeDb(), sessions: [], daily: { morning: '2027-01-12', teachers: '2027-01-12', dayEnd: '2027-01-12' } } as DbShape;
  db.activities = [];
  connect(BENNETT, ADEBAYO, LEO, REED, OKAFOR, ADMIN, GRADE);
});

describe('the school’s daily round', () => {
  it('each part happens once a day, at its time', () => {
    expect(runDaily(db, at(WED, '06:30'))).toEqual([]);
    expect(runDaily(db, at(WED, '07:00'))).toEqual(['morning']);
    expect(runDaily(db, at(WED, '07:01'))).toEqual([]);
    expect(runDaily(db, at(WED, '13:10'))).toEqual(['teachers']);
    expect(runDaily(db, at(WED, '16:00'))).toEqual([`end of ${WED}`]);
    expect(runDaily(db, at(WED, '23:00'))).toEqual([]);
  });

  it('reminds only the teachers who gave nothing, and not after school', () => {
    give('stu-leo', 'fam-bennett', WED);
    runDaily(db, at(WED, '13:00'));
    expect(pushes().map((p) => p.userId)).toEqual([OKAFOR]);
    clear(); db.daily!.teachers = '2027-01-12';
    runDaily(db, at(WED, '18:00'));
    expect(pushes(OKAFOR)).toEqual([]);
  });

  it('at the end of the day every family has its summary and administrators see the quiet teachers', () => {
    give('stu-leo', 'fam-bennett', WED);
    user(BENNETT).phone = '+2348030000001';
    user(BENNETT).whatsappOptIn = true;
    user(BENNETT).awardAlerts = 'day_end';
    runDaily(db, at(WED, '16:05'));
    expect(pushes(BENNETT)[0].body).toContain('Leo earned 5 points');
    expect(pushes(ADEBAYO)).toHaveLength(1); // no awards, a kind word instead
    expect(db.outbox!.map((o) => [o.kind, o.userId, o.uncapped])).toEqual([['summary', BENNETT, true]]);
    const report = db.messages.filter((m) => m.automatedType === 'quiet_teachers');
    expect(report.map((m) => m.targetFilter)).toEqual(['Grade School']);
    expect(report[0].body).toContain('Okafor');
    expect(report[0].body).not.toContain('Reed');
    expect(pushes(ADMIN)).toHaveLength(1);
    expect(pushes(GRADE)).toHaveLength(1);
    expect(pushes(REED)).toHaveLength(0);
  });

  it('catches up after the server slept, including Friday’s summary on Monday', () => {
    db.daily = { morning: '2027-01-15', teachers: '2027-01-15', dayEnd: '2027-01-14' };
    give('stu-leo', 'fam-bennett', '2027-01-15');
    const did = runDaily(db, at('2027-01-18', '08:00'));
    expect(did).toEqual(['morning', 'end of 2027-01-15', 'end of 2027-01-16', 'end of 2027-01-17']);
    expect(pushes(BENNETT).map((p) => p.title)).toEqual(['Friday’s summary']);
    clear();
    db.daily = { dayEnd: '2026-06-01' }; // a long silence does not end in a flood
    runDaily(db, at(WED, '08:00'));
    expect(pushes(ADEBAYO).length).toBeLessThanOrEqual(4);
  });

  it('starts quietly on the day it is first installed', () => {
    db.daily = undefined;
    runDaily(db, at(WED, '18:00'));
    expect(pushes(BENNETT)).toEqual([]);
    expect(runDaily(db, at('2027-01-14', '16:00'))).toContain('end of 2027-01-14');
  });

  it('is silent on holidays, at weekends and between terms', () => {
    db.calendar = [{ id: 'h', title: 'Holiday', startsOn: WED, noSchool: true, reminded: ['early', 'eve'] }];
    runDaily(db, at(WED, '13:00'));
    runDaily(db, at(WED, '16:00'));
    expect(pushes()).toEqual([]);
    db.calendar = []; db.daily!.teachers = db.daily!.dayEnd = '2027-01-12';
    db.terms.forEach((t) => { t.status = 'archived'; });
    runDaily(db, at(WED, '13:00')); runDaily(db, at(WED, '16:00'));
    expect(pushes()).toEqual([]);
    expect(db.messages.some((m) => m.automatedType === 'quiet_teachers')).toBe(false);
  });
});

describe('calendar reminders', () => {
  const calendarMessages = () => db.messages.filter((m) => m.senderId === 'sys-calendar');
  it('the day before, and some days before when it is in another week, each once', () => {
    db.calendar = [{ id: 'e', title: 'Open Day', startsOn: '2027-01-16' }];
    const log: string[] = [];
    for (let d = 13; d <= 17; d++) for (const t of ['07:00', '12:30', '16:00', '19:00']) {
      clear();
      runDaily(db, at(`2027-01-${d}`, t));
      if (pushes(BENNETT).some((p) => p.open === 'calendar')) log.push(`${d} ${t}`);
    }
    expect(log).toEqual(['15 07:00']);
    expect(calendarMessages()).toHaveLength(1);
    expect(calendarMessages()[0].title).toBe('Open Day tomorrow');
    log.length = 0; db.messages = [];
    db.calendar = [{ id: 'n', title: 'Concert', startsOn: '2027-01-18' }];
    db.daily = { morning: '2027-01-14', teachers: '2027-01-14', dayEnd: '2027-01-14' };
    for (let d = 15; d <= 20; d++) for (const t of ['07:00', '16:00']) {
      clear();
      runDaily(db, at(`2027-01-${d}`, t));
      if (pushes(BENNETT).some((p) => p.open === 'calendar')) log.push(`${d} ${t}`);
    }
    expect(log).toEqual(['15 07:00', '17 07:00', '18 07:00']); // the last is Monday's message
    expect(calendarMessages()).toHaveLength(2);
  });
  it('an activity added during the day for tomorrow still gets its reminder', () => {
    runDaily(db, at(WED, '07:00'));
    db.calendar = [{ id: 'e', title: 'Sports Day', startsOn: '2027-01-14' }];
    runDaily(db, at(WED, '16:00'));
    expect(calendarMessages()[0].title).toBe('Sports Day tomorrow');
  });
  it('goes only to the section concerned, with WhatsApp for parents who agreed', () => {
    user(BENNETT).phone = '+2348030000001';
    user(BENNETT).whatsappOptIn = true;
    db.calendar = [{ id: 'e', title: 'Prom', startsOn: '2027-01-14', section: 'Secondary School' }];
    runDaily(db, at(WED, '07:00'));
    expect(pushes().map((p) => p.userId)).toEqual([ADMIN]);
    expect(db.outbox || []).toEqual([]);
    clear();
    db.calendar = [{ id: 'f', title: 'Fair', startsOn: '2027-01-15', section: 'Grade School' }];
    runDaily(db, at('2027-01-14', '07:00'));
    expect(new Set(pushes().map((p) => p.userId)).size).toBe(7);
    expect(db.outbox!.filter((o) => o.kind !== 'summary').map((o) => o.kind)).toEqual(['notice']); // Wednesday's summary is caught up too
  });
  it('Mondays bring the week ahead, without repeating it item by item', () => {
    db.calendar = [{ id: 'e', title: 'Fair', startsOn: '2027-01-18' }, { id: 'f', title: 'Quiz', startsOn: '2027-01-20' }];
    db.daily = { morning: '2027-01-17', teachers: '2027-01-17', dayEnd: '2027-01-17' };
    runDaily(db, at('2027-01-18', '07:00'));
    expect(pushes(BENNETT)).toHaveLength(1);
    expect(pushes(BENNETT)[0].body).toContain('Quiz');
  });
  it('routine activities are only in Monday’s message, unless the school decides otherwise', () => {
    const month = () => { let n = 0; for (let d = 18; d <= 23; d++) { clear(); runDaily(db, at(`2027-01-${d}`, '07:00')); n += pushes(BENNETT).filter((p) => p.open === 'calendar').length; } return n; };
    const start = () => { db.daily = { morning: '2027-01-17', teachers: '2027-01-17', dayEnd: '2027-01-17' }; };
    db.calendar = [{ id: 'e', title: 'Weekly tests (all classes)', startsOn: '2027-01-22' }]; start();
    expect(month()).toBe(1);
    db.calendar = [{ id: 'e', title: 'Weekly tests (all classes)', startsOn: '2027-01-22', quiet: false }]; start();
    expect(month()).toBe(2);
    db.calendar = [{ id: 'e', title: 'Excursion', startsOn: '2027-01-22', quiet: true }]; start();
    expect(month()).toBe(1);
  });
  it('a long holiday is not repeated every Monday', () => {
    db.calendar = [{ id: 'h', title: 'Long holiday', startsOn: '2027-01-16', endsOn: '2027-01-31', noSchool: true, reminded: ['early', 'eve'] }];
    db.daily = { morning: '2027-01-17', teachers: '2027-01-17', dayEnd: '2027-01-17' };
    runDaily(db, at('2027-01-18', '07:00'));
    expect(pushes()).toEqual([]);
  });
});

describe('phone notifications as things happen', () => {
  const award = () => act(REED, 'awardPoints', { familyId: 'fam-bennett', studentId: 'stu-leo', categoryId: 'assignments', title: 'Good work', points: 5 });
  it('an award reaches the child and the parent, unless the parent waits for the evening', () => {
    award();
    expect(pushes().map((p) => p.userId).sort()).toEqual([BENNETT, LEO].sort());
    clear();
    act(BENNETT, 'setNotificationPrefs', { awardAlerts: 'day_end' });
    award();
    expect(pushes().map((p) => p.userId)).toEqual([LEO]);
  });
  it('a message reaches those it is for, never its sender, and leaders only what is written to them', () => {
    act(GRADE, 'sendMessage', { title: 'Notice', body: 'b', targetAudience: 'section', targetFilter: 'Grade School' });
    const got = pushes().map((p) => p.userId);
    expect(got).toEqual(expect.arrayContaining([BENNETT, LEO]));
    [GRADE, ADMIN].forEach((x) => expect(got).not.toContain(x));
    clear();
    act(REED, 'sendAssignment', { className: '5A', subject: 'Maths', title: 'Page 12' });
    expect(pushes(LEO)[0].title).toBe('New Maths work');
    expect(pushes(BENNETT)[0].title).toContain('Assignment for 5A');
    expect([...pushes(ADMIN), ...pushes(REED), ...pushes(OKAFOR)]).toEqual([]);
  });
  it('someone switched off by the school receives nothing', () => {
    user(BENNETT).isActive = false;
    award();
    expect(pushes(BENNETT)).toEqual([]);
  });
});
