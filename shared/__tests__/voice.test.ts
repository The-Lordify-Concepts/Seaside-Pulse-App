import { beforeEach, describe, expect, it } from 'vitest';
import { buildClientState, runAction, type ActionName, type DbState } from '../engine';
import { strongestArea } from '../certificates';
import { addDays } from '../calendar';
import { schoolDay } from '../oversight';
import { QUOTES, quoteOfDay } from '../quotes';
import { pollResults, pollRows } from '../voice';
import { ADEBAYO, ADMIN, BENNETT, CHEN, LEO, OKAFOR, REED, as, makeDb } from './fixture';

const GRADE = 'user-section-grade';
const HEAD = 'user-exec-head';
let db: DbState;
const act = (who: string, name: ActionName, args?: unknown) => runAction(db, as(db, who), name, args);
const view = (who: string) => buildClientState(db, as(db, who));
const QUESTIONS = [{ kind: 'rating', text: 'Rate us' }, { kind: 'choice', text: 'Best day?', options: ['Monday', 'Friday'] }, { kind: 'many', text: 'Clubs?', options: ['Music', 'Art', 'Chess'], optional: true }, { kind: 'text', text: 'Ideas?', optional: true }];
const prepare = (more = {}, who = ADMIN) => (act(who, 'savePoll', { title: 'Open Day', questions: QUESTIONS, points: 7, ...more }).data as { id: string }).id;
const good = { q1: 4, q2: 1, q3: [2, 0], q4: ' More books ' };
const earned = (fam: string) => db.activities.filter((a) => a.familyId === fam && a.awardedByTeacherId === 'sys-voice').reduce((n, a) => n + a.rawPoints, 0);

beforeEach(() => { db = makeDb(); act(ADMIN, 'updateSettings', { patch: { pollsOpen: true } }); });

describe('polls for parents', () => {
  it('are seen by parents only, once opened, and only while the section is on', () => {
    const id = prepare();
    expect(view(BENNETT).polls).toEqual([]);
    expect(act(ADMIN, 'setPollStatus', { id, open: true }).ok).toBe(true);
    expect(view(BENNETT).polls.map((p) => [p.id, p.answered])).toEqual([[id, false]]);
    for (const other of [REED, OKAFOR, LEO]) {
      const s = view(other);
      expect([s.polls, s.pollAnswers, s.voices]).toEqual([[], [], []]);
      expect(s.messages.some((m) => m.automatedType === 'poll')).toBe(false);
    }
    expect(view(BENNETT).messages.some((m) => m.automatedType === 'poll')).toBe(true);
    act(ADMIN, 'updateSettings', { patch: { pollsOpen: false } });
    expect(view(BENNETT).polls).toEqual([]);
    expect(act(BENNETT, 'answerPoll', { pollId: id, answers: good }).ok).toBe(false);
    act(ADMIN, 'updateSettings', { patch: { pollsOpen: true } });
    expect(view(BENNETT).polls).toHaveLength(1);
  });

  it('give each family its points once, though both parents may answer', () => {
    db.users.push({ ...as(db, BENNETT), id: 'user-parent-two', name: 'Marcus Bennett', email: 'm@x.edu' } as never);
    const id = prepare(); act(ADMIN, 'setPollStatus', { id, open: true });
    expect(act(BENNETT, 'answerPoll', { pollId: id, answers: good }).data).toEqual({ points: 7 });
    expect(act(BENNETT, 'answerPoll', { pollId: id, answers: good }).data).toEqual({ points: 0 });
    expect(act('user-parent-two', 'answerPoll', { pollId: id, answers: good }).data).toEqual({ points: 0 });
    expect(db.pollAnswers).toHaveLength(2);
    expect(earned('fam-bennett')).toBe(7);
    expect(view(BENNETT).polls[0].answered).toBe(true);
    expect(view(ADEBAYO).polls[0].answered).toBe(false);
    expect(JSON.stringify(view(ADEBAYO))).not.toContain('More books');
  });

  it('check the answers', () => {
    const id = prepare(); act(ADMIN, 'setPollStatus', { id, open: true });
    for (const bad of [{}, null, 'x', { q1: 6, q2: 0 }, { q1: 3, q2: 2 }, { q1: 3 }, { q1: 3.5, q2: 0 }, { q1: '3', q2: 0 }]) expect(act(BENNETT, 'answerPoll', { pollId: id, answers: bad }).ok).toBe(false);
    expect(db.pollAnswers).toEqual([]);
    expect(act(BENNETT, 'answerPoll', { pollId: id, answers: { q1: 5, q2: 0, q3: [7], other: 'x' } }).ok).toBe(true);
    expect(db.pollAnswers[0].answers).toEqual({ q1: 5, q2: 0 });
    for (const who of [REED, LEO, ADMIN]) expect(act(who, 'answerPoll', { pollId: id, answers: good }).ok).toBe(false);
  });

  it('close on their last day and can be opened again', () => {
    const today = schoolDay();
    expect(act(ADMIN, 'savePoll', { title: 'x', questions: QUESTIONS, closesOn: addDays(today, -1) }).ok).toBe(false);
    const id = prepare({ closesOn: today }); act(ADMIN, 'setPollStatus', { id, open: true });
    expect(view(BENNETT).polls).toHaveLength(1);
    db.polls = db.polls.map((p) => ({ ...p, closesOn: addDays(today, -1) }));
    expect(view(BENNETT).polls).toEqual([]);
    expect(act(BENNETT, 'answerPoll', { pollId: id, answers: good }).ok).toBe(false);
    act(ADMIN, 'setPollStatus', { id, open: true });
    expect(view(BENNETT).polls).toHaveLength(1);
    expect(db.messages.filter((m) => m.automatedType === 'poll')).toHaveLength(1); // parents are told once
  });

  it('keep their questions once somebody has answered', () => {
    const id = prepare(); act(ADMIN, 'setPollStatus', { id, open: true });
    act(BENNETT, 'answerPoll', { pollId: id, answers: good });
    act(ADMIN, 'savePoll', { id, title: 'New title', questions: [{ kind: 'text', text: 'Other' }], points: 20 });
    expect([db.polls[0].title, db.polls[0].questions.length, db.polls[0].points, db.polls[0].status]).toEqual(['New title', 4, 7, 'open']);
    act(ADMIN, 'deletePoll', { id });
    expect([db.polls, db.pollAnswers]).toEqual([[], []]);
    expect(earned('fam-bennett')).toBe(7);
  });

  it('section admins run polls for their own section; leaders look on; others may not', () => {
    expect(act(GRADE, 'savePoll', { title: 'All', questions: QUESTIONS }).ok).toBe(false);
    expect(act(GRADE, 'savePoll', { title: 'N', section: 'Nursery Section', questions: QUESTIONS }).ok).toBe(false);
    const whole = prepare();
    expect(act(GRADE, 'setPollStatus', { id: whole, open: true }).ok).toBe(false);
    const id = prepare({ section: 'Grade School' }, GRADE);
    expect(act(GRADE, 'setPollStatus', { id, open: true }).ok).toBe(true);
    expect(view(GRADE).polls.map((p) => p.id)).toEqual([id]);
    expect(view(HEAD).polls).toHaveLength(2);
    for (const who of [HEAD, REED, BENNETT, LEO]) {
      expect(act(who, 'savePoll', { title: 'x', questions: QUESTIONS }).ok).toBe(false);
      expect(act(who, 'deletePoll', { id }).ok).toBe(false);
      expect(act(who, 'updateSettings', { patch: { pollsOpen: false } }).ok).toBe(false);
    }
    db.families.find((f) => f.id === 'fam-chen')!.children = [{ id: 'k', name: 'K', yearGroup: 'Year 8', className: 'Year 8 Alpha' }];
    expect(view(CHEN).polls).toEqual([]);
    expect(act(CHEN, 'answerPoll', { pollId: id, answers: good }).ok).toBe(false);
  });

  it('add up the answers', () => {
    const id = prepare(); act(ADMIN, 'setPollStatus', { id, open: true });
    act(BENNETT, 'answerPoll', { pollId: id, answers: good });
    act(ADEBAYO, 'answerPoll', { pollId: id, answers: { q1: 5, q2: 1 } });
    const [rate, day, clubs, ideas] = pollResults(db.polls[0], view(ADMIN).pollAnswers);
    expect(rate.average).toBe(4.5);
    expect(day.counts).toEqual([{ label: 'Monday', count: 0 }, { label: 'Friday', count: 2 }]);
    expect([clubs.answered, clubs.counts.map((c) => c.count)]).toEqual([1, [1, 0, 1]]);
    expect(ideas.texts.map((t) => t.text)).toEqual(['More books']);
    expect(pollRows(db.polls[0], db.pollAnswers)[2].slice(3)).toEqual(['4', 'Friday', 'Music; Chess', 'More books']);
  });

  it('refuses polls that parents could not answer', () => {
    for (const questions of [[], [{ kind: 'text', text: '' }], [{ kind: 'choice', text: 'a', options: ['one', ' '] }], [{ kind: 'choice', text: 'a', options: ['Yes', 'yes'] }], [{ kind: 'maths', text: 'a' }], 'x']) expect(act(ADMIN, 'savePoll', { title: 'x', questions }).ok).toBe(false);
  });
});

describe('what parents write', () => {
  const write = (who: string, more = {}) => act(who, 'sendVoice', { kind: 'complaint', text: 'The gate is closed too early.', ...more });
  it('reaches the leaders only, and the section’s admin when it is about a child there', () => {
    write(BENNETT); write(BENNETT, { studentId: 'stu-leo', kind: 'report' });
    expect(view(ADMIN).voices).toHaveLength(2);
    expect(view(HEAD).voices).toHaveLength(2);
    expect(view(GRADE).voices.map((v) => [v.kind, v.studentName])).toEqual([['report', 'Leo Bennett']]);
    for (const who of [REED, OKAFOR, LEO, ADEBAYO]) expect(JSON.stringify(view(who))).not.toContain('gate is closed');
    // not even the points show teachers or section admins that this family wrote
    for (const who of [REED, OKAFOR, GRADE]) expect(view(who).activities.some((a) => a.awardedByTeacherId === 'sys-voice')).toBe(false);
    expect(view(BENNETT).activities.some((a) => a.awardedByTeacherId === 'sys-voice')).toBe(true);
    expect(view(BENNETT).voices).toHaveLength(2);
    expect(db.auditLogs.some((l) => l.details.includes('gate'))).toBe(false);
  });
  it('earns points once a week and stops at five a day', () => {
    expect((write(BENNETT).data as { points: number }).points).toBe(5);
    expect((write(BENNETT).data as { points: number }).points).toBe(0);
    for (let i = 0; i < 3; i++) expect(write(BENNETT).ok).toBe(true);
    expect(write(BENNETT).ok).toBe(false);
    expect(earned('fam-bennett')).toBe(5);
    db.voices.forEach((v) => { v.at = new Date(Date.now() - 8 * 86400000).toISOString(); });
    expect((write(BENNETT).data as { points: number }).points).toBe(5);
  });
  it('refuses other people’s children, other roles and empty messages', () => {
    expect(write(BENNETT, { studentId: db.students.find((s) => s.familyId !== 'fam-bennett')!.id }).ok).toBe(false);
    expect(write(BENNETT, { text: 'hi' }).ok).toBe(false);
    expect(write(BENNETT, { kind: 'gossip' }).ok).toBe(false);
    for (const who of [REED, LEO, ADMIN]) expect(write(who).ok).toBe(false);
  });
  it('is answered privately to the parent who wrote', () => {
    db.users.push({ ...as(db, BENNETT), id: 'user-parent-two', name: 'Marcus Bennett', email: 'm@x.edu', linkedEntities: { familyId: 'fam-bennett', parentId: 'par-two' } } as never);
    write(BENNETT);
    const { id } = db.voices[0];
    for (const who of [GRADE, REED, ADEBAYO, HEAD]) expect(act(who, 'answerVoice', { id, reply: 'no' }).ok).toBe(false);
    expect(act(ADMIN, 'answerVoice', { id, reply: 'We will open it longer.' }).ok).toBe(true);
    expect(view(BENNETT).messages.some((m) => m.body === 'We will open it longer.')).toBe(true);
    expect(view(BENNETT).voices[0].reply).toBe('We will open it longer.');
    for (const who of ['user-parent-two', LEO, REED, GRADE]) expect(JSON.stringify(view(who))).not.toContain('open it longer');
  });
});

describe('certificates', () => {
  const give = (studentId: string, familyId: string, categoryId: string, rawPoints: number, status = 'approved') => db.activities.unshift({ id: `c${db.activities.length}`, studentId, familyId, categoryId, rawPoints, status, title: 't', timestamp: new Date().toISOString(), termId: db.terms.at(-1)!.id } as never);
  const ask = (who: string, id = 'stu-leo', kind = 'student') => act(who, 'requestCertificate', { for: kind, id });
  beforeEach(() => { db.activities = []; });
  it('open at the end of the term', () => {
    expect(ask(BENNETT).ok).toBe(false);
    expect(view(BENNETT).certificateTerm).toBeUndefined();
    act(ADMIN, 'updateSettings', { patch: { certificatesOpen: true } });
    expect(view(BENNETT).certificateTerm?.running).toBe(true);
    expect(view(LEO).messages.some((m) => m.automatedType === 'certificates')).toBe(true);
    expect(view(REED).messages.some((m) => m.automatedType === 'certificates')).toBe(false);
    expect(ask(BENNETT).ok).toBe(true);
  });
  it('name the area with the most points and stay the same certificate when asked again', () => {
    act(ADMIN, 'updateSettings', { patch: { certificatesOpen: true } });
    give('stu-leo', 'fam-bennett', 'assignments', 30); give('stu-leo', 'fam-bennett', 'projects', 40, 'voided'); give('stu-sophie', 'fam-bennett', 'participation', 45);
    ask(BENNETT); ask(BENNETT, 'fam-bennett', 'family');
    const [family, leo] = db.certificates;
    expect([leo.areaId, leo.level, leo.points, leo.className]).toEqual(['assignments', 'achievement', 30, '5A']);
    expect([family.areaId, family.name]).toEqual(['participation', 'The Bennett Family']);
    give('stu-leo', 'fam-bennett', 'behaviour_character', 60);
    ask(LEO);
    expect(db.certificates).toHaveLength(2);
    expect([db.certificates[1].code, db.certificates[1].areaId, db.certificates[1].level]).toEqual([leo.code, 'behaviour_character', 'excellence']);
  });
  it('every child who asks gets one, also without points', () => {
    act(ADMIN, 'updateSettings', { patch: { certificatesOpen: true } });
    ask(BENNETT);
    expect([db.certificates[0].level, db.certificates[0].areaId]).toEqual(['participation', undefined]);
    expect(strongestArea([])).toBeUndefined();
  });
  it('use the finished term once a new one has started', () => {
    act(ADMIN, 'updateSettings', { patch: { certificatesOpen: true } });
    give('stu-leo', 'fam-bennett', 'projects', 20);
    const old = db.terms[0].name;
    act(ADMIN, 'startTerm', { name: 'Second Term', carryForwardPercent: 0 });
    expect(db.settings.certificatesOpen).toBe(false);
    give('stu-leo', 'fam-bennett', 'assignments', 90);
    ask(BENNETT);
    expect([db.certificates[0].termName, db.certificates[0].areaId]).toEqual([old, 'projects']);
    expect(view(BENNETT).certificateTerm).toMatchObject({ name: old, running: false });
  });
  it('stay within the family, the section and the school', () => {
    act(ADMIN, 'updateSettings', { patch: { certificatesOpen: true } });
    for (const who of [ADEBAYO, REED, HEAD]) expect(ask(who).ok).toBe(false);
    expect(ask(LEO, 'stu-sophie').ok).toBe(false);
    expect(ask(LEO, 'fam-bennett', 'family').ok).toBe(false);
    expect(act(BENNETT, 'requestCertificate', { for: 'pet', id: 'stu-leo' }).ok).toBe(false);
    expect(ask(GRADE).ok).toBe(true); expect(ask(BENNETT, 'stu-sophie').ok).toBe(true);
    expect(view(LEO).certificates.map((c) => c.studentId)).toEqual(['stu-leo']);
    expect(view(ADEBAYO).certificates).toEqual([]);
    expect(view(REED).certificates).toEqual([]);
    expect(view(HEAD).certificates).toHaveLength(2);
  });
});

describe('the thought for the day', () => {
  it('changes daily, takes the subjects in turn and repeats only after 120 days', () => {
    const lines = Array.from({ length: 120 }, (_, i) => quoteOfDay(addDays('2027-01-04', i)).text);
    expect(new Set(lines).size).toBe(120);
    expect(Object.values(QUOTES).map((l) => l.length)).toEqual([40, 40, 40]);
    expect(new Set([0, 1, 2].map((i) => quoteOfDay(addDays('2027-01-04', i)).theme)).size).toBe(3);
  });
});
