import { deflateRawSync } from 'zlib';
import { describe, expect, it } from 'vitest';
import { cannotRead, readWordFile, readWordXml, wordRows } from '../word';
import { readWordCalendar } from '../wordCalendar';
import { runAction, type DbState } from '../engine';
import { designation } from '../privacy';
import { ADMIN, as, makeDb } from './fixture';

const esc = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;');
const p = (t: string) => `<w:p w:rsidR="1"><w:pPr><w:b/></w:pPr>${t.split('|').map((x) => `<w:r><w:t xml:space="preserve">${esc(x)}</w:t></w:r>`).join('<w:r><w:br/></w:r>')}</w:p>`;
const table = (rows: string[][]) => `<w:tbl><w:tblPr/>${rows.map((r) => `<w:tr w:h="1"><w:trPr/>${r.map((c) => `<w:tc><w:tcPr/>${c.split('\n').map(p).join('')}</w:tc>`).join('')}</w:tr>`).join('')}</w:tbl>`;
const doc = (...parts: string[]) => `<?xml version="1.0"?><w:document><w:body>${parts.join('')}</w:body></w:document>`;

/** A minimal .docx, as Word would save it. */
const zip = (name: string, text: string, packed = true) => {
  const raw = Buffer.from(text);
  const data = packed ? deflateRawSync(raw) : raw;
  const n = Buffer.from(name);
  const local = Buffer.alloc(30); local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(n.length, 26);
  const dir = Buffer.alloc(46); dir.writeUInt32LE(0x02014b50, 0); dir.writeUInt16LE(packed ? 8 : 0, 10); dir.writeUInt32LE(data.length, 20); dir.writeUInt32LE(raw.length, 24); dir.writeUInt16LE(n.length, 28);
  const end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(1, 10); end.writeUInt32LE(30 + n.length + data.length, 16);
  return new Blob([Buffer.concat([local, n, data, dir, n, end])]);
};
const T = '2026-12-30';
const read = (...parts: string[]) => readWordCalendar(readWordXml(doc(...parts)), T);
const short = (r: ReturnType<typeof read>) => r.events.map((e) => [e.startsOn, e.endsOn, e.title]);

describe('opening a Word document', () => {
  it('reads packed and unpacked files, and refuses everything else in plain words', async () => {
    const xml = doc(p('Hello & welcome'), table([['Name', 'Class'], ['Ada, B.', 'Year 7']]));
    for (const packed of [true, false]) {
      const w = await readWordFile(zip('word/document.xml', xml, packed));
      expect(w.lines).toEqual(['Hello & welcome']);
      expect(wordRows(w)).toEqual([['Name', 'Class'], ['Ada, B.', 'Year 7']]);
    }
    await expect(readWordFile(new Blob(['just text']))).rejects.toThrow(/Word Document/);
    await expect(readWordFile(zip('xl/workbook.xml', '<x/>'))).rejects.toThrow(/Word Document/);
    await expect(readWordFile(zip('word/document.xml', doc()))).rejects.toThrow(/No text/);
    for (const name of ['a.doc', 'a.pdf', 'a.xlsx', 'a.JPG']) expect(cannotRead({ name }), name).toBeTruthy();
    for (const name of ['a.docx', 'a.csv']) expect(cannotRead({ name }), name).toBeUndefined();
  });
  it('leaves out the old copy of a drawing, and keeps an inner table inside its cell', () => {
    const w = readWordXml(doc(`<w:p><w:r><mc:AlternateContent><mc:Choice><w:txbxContent>${p('Box')}</w:txbxContent></mc:Choice><mc:Fallback>${p('Box')}</mc:Fallback></mc:AlternateContent><w:t>After</w:t></w:r></w:p>`, `<w:tbl><w:tr><w:tc>${p('a')}${table([['b', 'c']])}</w:tc><w:tc>${p('d')}</w:tc></w:tr></w:tbl>`));
    expect(w.lines).toEqual(['Box', 'After']);
    expect(w.tables).toEqual([[[['a', 'b', 'c'], ['d']]]]);
  });
});

describe('reading a term calendar from Word', () => {
  it('a simple table, with sections and holidays', () => {
    const r = read(table([
      ['Date', 'Activity', 'Section', 'Time'],
      ['25th January, 2027', 'Open Day', '', '10 am'],
      ['15 – 19 February 2027', 'Mid-term break', '', ''],
      ['01/03/2027 - 05/03/2027', 'Mock exams', 'Secondary', '']
    ]));
    expect(short(r)).toEqual([['2027-01-25', undefined, 'Open Day'], ['2027-02-15', '2027-02-19', 'Mid-term break'], ['2027-03-01', '2027-03-05', 'Mock exams']]);
    expect(r.events[0].time).toBe('10 am');
    expect(r.events[1].noSchool).toBe(true);
    expect(r.events[2].section).toBe('Secondary School');
    expect(r.problems).toEqual([]);
  });
  it('a whole week in one row, with the year taken from the session', () => {
    const r = read(p('SECOND TERM CALENDAR 2026/2027 SESSION'), table([
      ['WEEKS', 'DAYS', 'DATES', 'ACTIVITIES'],
      ['WEEK 1  PILLAR: KINDNESS'],
      ['ARRIVAL WEEK', 'SUN\nMON\nTUES-FRI', '10 January\n\n11 January /\n12-15 January', 'Boarders arrive\nWelcome party\nRevision'],
      ['', 'MON\nFRI', '25 January\n29 January', 'Mid-Term Break Begins\nMid-Term Break Ends'],
      ['', 'MON-FRI\nTUE', '29 Mar. - 2 April\n8 & 9 April', 'Examinations\nVisit'],
      ['', 'WED', '1st September', 'Staff return']
    ]));
    expect(short(r)).toEqual([
      ['2026-09-01', undefined, 'Staff return'],
      ['2027-01-10', undefined, 'Boarders arrive'], ['2027-01-11', undefined, 'Welcome party'], ['2027-01-12', '2027-01-15', 'Revision'],
      ['2027-01-25', '2027-01-29', 'Mid-Term Break'],
      ['2027-03-29', '2027-04-02', 'Examinations'], ['2027-04-08', '2027-04-09', 'Visit']
    ]);
    expect(r.events.find((e) => e.title === 'Mid-Term Break')?.noSchool).toBe(true);
    expect(r.events.find((e) => e.title === 'Staff return')?.check).toMatch(/Tuesday/);
    expect(r.events.find((e) => e.title === 'Visit')?.check).toMatch(/Thursday/);
    expect(r.events.filter((e) => e.check)).toHaveLength(2);
  });
  it('marks what is unclear and never drops anything silently', () => {
    const r = read(table([
      ['Date', 'Activity'],
      ['1 October 2026\n2 October 2026', 'Holiday\nCultural day\nTests'],
      ['3 October 2026', ''],
      ['', 'Prize day'],
      ['32 October 2026', 'Nowhere']
    ]));
    expect(short(r).map((x) => [x[0], x[2]])).toEqual([['2026-10-01', 'Holiday'], ['2026-10-02', 'Cultural day'], ['2026-10-02', 'Tests']]);
    expect(r.events.map((e) => !!e.check)).toEqual([false, true, true]);
    expect(r.problems.join(' ')).toMatch(/3 October 2026.*Prize day.*32 October/);
  });
  it('plain lines, and years that contradict the session', () => {
    const r = read(p('Calendar 2026/2027'), p('Open Day: Monday 25 January 2027'), p('12th to 14th February – Sports festival'), p('Staff resume Friday 7th January, 2026'), p('We wish you a happy term.'));
    expect(short(r)).toEqual([['2027-01-25', undefined, 'Open Day'], ['2027-02-12', '2027-02-14', 'Sports festival']]);
    expect(r.problems).toHaveLength(1);
    expect(r.problems[0]).toMatch(/Staff resume/);
    expect(read(p('Nothing here')).problems[0]).toMatch(/No dates/);
  });
});

describe('each section uploads its own calendar', () => {
  const GRADE = 'user-section-grade';
  const run = (db: DbState, who: string, args: unknown) => runAction(db, as(db, who), 'importEvents', args);
  const e = (title: string, startsOn: string, section?: string, more = {}) => ({ title, startsOn, section, ...more });
  it('a corrected list takes the place of the earlier one of that section only', () => {
    const db = makeDb();
    run(db, ADMIN, { events: [e('Fair', '2027-01-20', 'Grade School'), e('Quiz', '2027-01-21', 'Grade School'), e('Old term', '2026-10-01', 'Grade School'), e('Prom', '2027-01-21', 'Secondary School'), e('Holiday', '2027-01-21')] });
    db.calendar[0].reminded = ['early'];
    const id = db.calendar[0].id;
    const r = run(db, GRADE, { replace: true, events: [e('Fair', '2027-01-20', 'Grade School', { endsOn: '2027-01-21' }), e('Quiz', '2027-01-22', 'Grade School')] });
    expect(r.ok).toBe(true);
    expect(db.calendar.map((x) => `${x.title} ${x.startsOn}`).sort()).toEqual(['Fair 2027-01-20', 'Holiday 2027-01-21', 'Old term 2026-10-01', 'Prom 2027-01-21', 'Quiz 2027-01-22']);
    expect(db.calendar.find((x) => x.title === 'Fair')).toMatchObject({ id, reminded: ['early'], endsOn: '2027-01-21' });
  });
  it('nobody replaces another section’s list or the whole school’s', () => {
    const db = makeDb();
    run(db, ADMIN, { events: [e('Prom', '2027-01-21', 'Secondary School'), e('Holiday', '2027-01-21')] });
    for (const section of ['Secondary School', undefined]) expect(run(db, GRADE, { replace: true, events: [e('X', '2027-01-21', section)] }).ok).toBe(false);
    expect(run(db, ADMIN, { replace: true, events: [e('X', '2027-01-21'), e('Y', '2027-01-21', 'Grade School')] }).ok).toBe(false);
    expect(db.calendar).toHaveLength(2);
  });
});

it('everyone is called by their position', () => {
  const say = (role: string, more = {}) => designation({ role, ...more });
  expect(say('admin', { title: 'Headteacher' })).toBe('Super Admin');
  expect(['Nursery Section', 'Grade School', 'Secondary School'].map((section) => say('section_admin', { linkedEntities: { section } }))).toEqual(['Head of Nursery', 'Head of Grade School', 'Head of Secondary School']);
  expect(say('section_admin')).toBe('Head of Section');
  expect(say('executive', { title: 'Head of Schools' })).toBe('Head of Schools');
  expect(say('executive', { title: 'Human Resource Manager' })).toBe('HR Manager');
  expect(['teacher', 'student', 'parent'].map((r) => say(r))).toEqual(['Teacher', 'Student', 'Parent']);
});
