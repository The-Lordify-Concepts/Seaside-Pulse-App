// The files that set up the school: what each one holds, how PULSE recognises it, and how its rows are
// read. Saving (and trying everything out first) is done by shared/engine.ts.
import { readCalendarRows, type CalendarRow } from './calendar';
import type { CsvCell } from './csv';
import { SETUP_ORDER, type SetupKind } from './engine';
import type { SubjectRules } from './homework';
import type { Student } from '../src/types/pulse';
import { isSenior } from './homework';
import { familyTitleFromSurname, fullName, parseSchoolClass } from './school';

export type SetupRow = Record<string, string | number>;
interface Column { key: string; aliases: string[] }
interface SetupFile {
  label: string;
  /** "3 students" */
  one: string;
  many: string;
  about: string;
  columns: Column[];
  /** The columns that are missing, in words */
  missing: (has: (key: string) => boolean) => string[];
  /** The blank file. Rows after the first are examples and are never saved. */
  blank: string[][];
}

const col = (key: string, ...aliases: string[]): Column => ({ key, aliases: [key.toLowerCase(), ...aliases] });
const PERSON = [
  col('firstName', 'first name', 'first', 'given name'), col('otherNames', 'other names', 'other name', 'middle name', 'middle names'), col('surname', 'last name', 'lastname', 'family name'),
  col('name', 'student', 'student name', 'full name')
];
const CLASS = [col('className', 'class', 'class name', 'classroom', 'level'), col('arm', 'stream', 'division')];
const needs = (has: (k: string) => boolean, ...wanted: [string, string][]) => wanted.filter(([k]) => !k.split('|').some((x) => x.split('+').every(has))).map(([, label]) => label);

export const SETUP_FILES: Record<SetupKind, SetupFile> = {
  subjects: {
    label: 'Subjects', one: 'subject', many: 'subjects',
    about: 'Every subject, and who takes it: Everyone, Chosen students, or departments such as Science; Arts. The blank file already holds the subjects in PULSE.',
    columns: [col('subject', 'subjects', 'subject name', 'name'), col('takenBy', 'taken by', 'who takes it', 'department', 'departments', 'students')],
    missing: (has) => needs(has, ['subject', 'Subject']),
    blank: [['Subject', 'Taken by']]
  },
  leaders: {
    label: 'School leaders', one: 'school leader', many: 'school leaders',
    about: 'Head of Schools, Managing Director, HR Manager, and the heads of Nursery, Grade School and Secondary School. Each needs an email address.',
    columns: [col('name', 'full name', 'leader'), col('email', 'email address', 'e-mail'), col('position', 'role', 'title', 'designation', 'job'), col('section', 'school section')],
    missing: (has) => needs(has, ['name', 'Name'], ['email', 'Email'], ['position', 'Position']),
    blank: [['Name', 'Email', 'Position'], ['Bola Example', 'bola@example.com', 'Head of Schools'], ['Sade Example', 'sade@example.com', 'Head of Nursery']]
  },
  students: {
    label: 'Students', one: 'student', many: 'students',
    about: 'One student in each row. The family is named after the surname, so brothers and sisters land together. Department is only for Year 10 and above.',
    columns: [...PERSON, col('section', 'school section'), ...CLASS, col('department', 'dept'), col('family', 'household')],
    missing: (has) => needs(has, ['firstName+surname|name+family', 'First name and Surname'], ['className', 'Class']),
    blank: [
      ['First name', 'Other names', 'Surname', 'Section', 'Class', 'Arm', 'Department', 'Family'],
      ['Ada', 'Chioma', 'Example', 'Secondary School', 'Year 10', 'Alpha', 'Science', ''], ['Tobi', '', 'Example', 'Grade School', 'Grade 3', '', '', ''], ['Zainab', 'Aisha', 'Sample', 'Nursery Section', 'Nursery 2', '', '', '']
    ]
  },
  parents: {
    label: 'Parents', one: 'parent', many: 'parents',
    about: 'One parent in each row, with the name of one child and the child’s class. PULSE links the parent to the whole family.',
    columns: [col('name', 'parent', 'parent name', 'guardian', 'full name'), col('child', 'student', 'child name', 'student name', 'ward'), ...CLASS, col('family', 'household'), col('surname', 'last name', 'lastname'), col('email', 'email address', 'e-mail'), col('phone', 'phone number', 'mobile', 'whatsapp', 'telephone')],
    missing: (has) => needs(has, ['name', 'Name'], ['child|family|surname', 'Child, Family or Surname']),
    blank: [['Name', 'Child', 'Class', 'Arm', 'Email', 'Phone', 'Family'], ['Ngozi Example', 'Ada Chioma Example', 'Year 10', 'Alpha', 'ngozi@example.com', '0803 123 4567', ''], ['Umar Sample', '', '', '', '', '0803 765 4321', 'The Sample Family']]
  },
  teachers: {
    label: 'Teachers', one: 'teacher', many: 'teachers',
    about: 'One row for each subject a teacher takes, with the classes: Year 7 to 9, Grade School, or Junior Secondary School. Use many rows for a teacher with many subjects. A school leader who also teaches keeps their login: write the name exactly as it is in PULSE.',
    columns: [col('name', 'teacher', 'teacher name', 'full name'), col('email', 'email address', 'e-mail'), col('classTeacher', 'class teacher of', 'class teacher', 'form teacher', 'form teacher of', 'form class'), col('subject', 'subjects', 'subject taught', 'subjects taught'), col('classes', 'class', 'assigned classes', 'class names', 'classes taught')],
    missing: (has) => needs(has, ['name', 'Name'], ['subject|classTeacher|classes', 'Subject, Classes or Class teacher of']),
    blank: [
      ['Name', 'Email', 'Class teacher of', 'Subject', 'Classes'],
      ['Grace Example', 'grace@example.com', '', 'Home Economics', 'Grade School; Junior Secondary School'], ['Marcus Sample', 'marcus@example.com', 'Year 12 Alpha', 'Physics', 'Year 7 to 12'], ['Marcus Sample', '', '', 'Mathematics', 'Year 9 Alpha; Year 10'], ['Funke Example', '', 'Nursery 2', '', '']
    ]
  },
  departments: {
    label: 'Departments', one: 'student', many: 'students',
    about: 'Science, Arts or Commercial for students from Year 10 who are already in PULSE. The blank file already lists them: fill in the last column.',
    columns: [...PERSON, ...CLASS, col('department', 'dept')],
    missing: (has) => needs(has, ['name|firstName+surname', 'Name'], ['className', 'Class'], ['department', 'Department']),
    blank: [['Name', 'Class', 'Department']]
  },
  calendar: {
    label: 'Calendar', one: 'activity', many: 'activities',
    about: 'The term’s activities and holidays. Write dates with the day first. Leave Section empty for the whole school.',
    columns: [], missing: () => [],
    blank: [['Date', 'End date', 'Activity', 'Time', 'Section', 'No school', 'Note'], ['25/01/2027', '', 'Example: Open Day', '10 am', '', '', 'Parents of all sections are welcome'], ['15/02/2027', '19/02/2027', 'Example: Mid-term break', '', '', 'Yes', '']]
  }
};
export { SETUP_ORDER, type SetupKind };

export const SECTION_KEYS = ['nursery', 'grade', 'secondary'] as const;
export type SectionKey = (typeof SECTION_KEYS)[number];
export const SECTION_NAMES: Record<SectionKey, string> = { nursery: 'Nursery', grade: 'Grade School', secondary: 'Secondary' };

/** Students and teachers have a blank file for each section, because the classes and the columns differ:
 *  Nursery and Grade School have no arms or departments, Secondary has both. */
export const SECTION_FILES: Partial<Record<SetupKind, Record<SectionKey, { about: string; blank: string[][] }>>> = {
  students: {
    nursery: {
      about: 'Nursery Section: Preschool, Transition, Nursery 1 and Nursery 2. No arm and no department.',
      blank: [['First name', 'Other names', 'Surname', 'Class'], ['Zainab', 'Aisha', 'Example', 'Nursery 2'], ['Tobi', '', 'Sample', 'Preschool']]
    },
    grade: {
      about: 'Grade School: Grade 1 to Grade 5. No arm and no department.',
      blank: [['First name', 'Other names', 'Surname', 'Class'], ['Tobi', 'Chidi', 'Example', 'Grade 3'], ['Amaka', '', 'Sample', 'Grade 5']]
    },
    secondary: {
      about: 'Secondary School: Year 7 to Year 12. The arm (Alpha or Beta) is needed for everyone. Department (Science, Arts or Commercial) is for Year 10 and above.',
      blank: [['First name', 'Other names', 'Surname', 'Class', 'Arm', 'Department'], ['Ada', 'Chioma', 'Example', 'Year 7', 'Alpha', ''], ['Emeka', '', 'Sample', 'Year 10', 'Beta', 'Science']]
    }
  },
  teachers: {
    nursery: {
      about: 'Nursery Section: the class teacher of each class, and the subjects taught in Preschool to Nursery 2.',
      blank: [['Name', 'Email', 'Class teacher of', 'Subject', 'Classes'], ['Funke Example', 'funke@example.com', 'Nursery 2', 'English Language; Mathematics', 'Nursery 2'], ['Grace Sample', 'grace.sample@example.com', '', 'Music', 'Nursery Section']]
    },
    grade: {
      about: 'Grade School: the class teacher of each class, and the subjects taught in Grade 1 to Grade 5.',
      blank: [['Name', 'Email', 'Class teacher of', 'Subject', 'Classes'], ['Bisi Example', 'bisi@example.com', 'Grade 3', 'English Language; Mathematics; Basic Science', 'Grade 3'], ['Uche Sample', 'uche.sample@example.com', '', 'Physical and Health Education', 'Grade 1 to 5']]
    },
    secondary: {
      about: 'Secondary School: the class teacher of each class (with its arm), and the subjects with the classes taught. “Year 8” on its own means both arms. Use many rows for a teacher with many subjects.',
      blank: [['Name', 'Email', 'Class teacher of', 'Subject', 'Classes'], ['Marcus Example', 'marcus.example@example.com', 'Year 12 Alpha', 'Physics', 'Year 10 to 12'], ['Marcus Example', '', '', 'Further Mathematics', 'Year 11 Alpha; Year 12'], ['Ngozi Sample', 'ngozi.sample@example.com', '', 'Chemistry', 'Year 7 Alpha; Year 8 Beta']]
    }
  }
};

/** The blank file, holding what PULSE already knows where that saves typing. */
export const blankFile = (kind: SetupKind, now: { subjects: string[]; rules: SubjectRules; students: Student[] }): CsvCell[][] => {
  const { blank } = SETUP_FILES[kind];
  if (kind === 'subjects') return [...blank, ...now.subjects.map((s) => { const r = now.rules[s]; return [s, !r ? 'Everyone' : r === 'chosen' ? 'Chosen students' : r.join('; ')]; })];
  if (kind === 'departments') return [...blank, ...now.students.filter((s) => s.isActive !== false && isSenior(s.className)).sort((a, b) => a.className.localeCompare(b.className, undefined, { numeric: true }) || a.name.localeCompare(b.name)).map((s) => [s.name, s.className, s.department || ''])];
  return blank;
};

const clean = (h: string) => h.toLowerCase().replace(/[*:()]/g, ' ').replace(/\s+/g, ' ').trim();
const places = (kind: SetupKind, head: string[]) => {
  const names = head.map(clean);
  return Object.fromEntries(SETUP_FILES[kind].columns.map((c) => [c.key, names.findIndex((h) => c.aliases.includes(h))]));
};
const missingIn = (kind: SetupKind, head: string[]): string[] => {
  const at = places(kind, head);
  return SETUP_FILES[kind].missing((k) => at[k] >= 0);
};

/** Which of the files this is, by the names of its columns, then by the name of the file. */
export const recognise = (table: string[][], fileName = ''): SetupKind | undefined => {
  const head = table[0] || [];
  const names = head.map(clean);
  const has = (...any: string[]) => any.some((x) => names.includes(x));
  const fits = (k: SetupKind) => !missingIn(k, head).length;
  if (has('date', 'dates', 'start date') && has('activity', 'activities', 'event', 'events')) return 'calendar';
  const named = fileName.toLowerCase();
  const byName = ([['students', /student|pupil/], ['parents', /parent|guardian/], ['teachers', /teacher/], ['leaders', /leader/], ['departments', /department/], ['subjects', /subject/]] as [SetupKind, RegExp][]).filter(([, re]) => re.test(named));
  if (byName.length === 1 && fits(byName[0][0])) return byName[0][0];
  if (has('position', 'designation') && fits('leaders')) return 'leaders';
  if (has('class teacher of', 'class teacher', 'form teacher', 'teacher', 'teacher name') && fits('teachers')) return 'teachers';
  if (has('parent', 'parent name', 'guardian', 'child', 'child name', 'ward', 'phone', 'phone number') && fits('parents')) return 'parents';
  if (has('first name', 'firstname', 'surname') && fits('students')) return 'students';
  if (has('department', 'dept') && fits('departments')) return 'departments';
  if (has('subject', 'subjects')) return has('name', 'full name') && fits('teachers') ? 'teachers' : 'subjects';
  return fits('students') ? 'students' : undefined;
};

export interface SetupRead {
  rows: SetupRow[] | CalendarRow[];
  /** Columns that must be added before the file can be used */
  missing: string[];
  /** What could not be read, in words */
  problems: string[];
  examples: number;
  blanks: number;
}

/** Spreadsheets may rewrite dates and numbers, so examples are known by their words. */
const words = (r: string[]) => r.join('|').toLowerCase().replace(/[^a-z|@]+/g, '').replace(/\|+$/, '');

export const readSetup = (kind: SetupKind, table: string[][]): SetupRead => {
  const sectionRows = Object.values(SECTION_FILES[kind] || {}).flatMap((f) => f.blank.slice(1));
  const samples = new Set(kind === 'subjects' || kind === 'departments' ? [] : [...SETUP_FILES[kind].blank.slice(1), ...sectionRows].map(words));
  const isSample = (r: string[]) => samples.has(words(r));
  const examples = table.slice(1).filter(isSample).length;
  if (kind === 'calendar') {
    const kept = table.map((r, i) => (i && isSample(r) ? null : r));
    // rows keep their own numbers, so what is wrong can be found in the file
    const lines = kept.flatMap((r, i) => (r ? [i + 1] : []));
    const { events, problems } = readCalendarRows(kept.filter((r): r is string[] => !!r));
    const noColumns = !events.length && problems.length === 1 && /name the columns/.test(problems[0]);
    return { rows: events, missing: noColumns ? ['Date', 'Activity'] : [], problems: noColumns ? [] : problems.map((p) => p.replace(/^Row (\d+)/, (_m, n) => `Row ${lines[+n - 1]}`)), examples, blanks: 0 };
  }
  const head = table[0] || [];
  const at = places(kind, head);
  const missing = missingIn(kind, head);
  if (missing.length) return { rows: [], missing, problems: [], examples, blanks: 0 };
  let blanks = 0;
  const rows = table.slice(1).flatMap((r, i): SetupRow[] => {
    if (isSample(r)) return [];
    if (kind === 'departments' && !r[at.department]) { blanks++; return []; } // not filled in yet
    return [{ ...Object.fromEntries(Object.entries(at).flatMap(([k, c]) => (c >= 0 && r[c] ? [[k, r[c]]] : []))), line: i + 2 }];
  });
  return { rows, missing, problems: [], examples, blanks };
};

export interface SharedSurname { title: string; children: string[] }
/** Children in a file who would become one family only because they share a surname. A person must say
 *  they really are brothers and sisters before a parent can see them all. Children already in PULSE count
 *  too, because each section's file can be loaded on a different day. */
export const sharedSurnames = (rows: SetupRow[], known: { displayTitle: string; children: { name: string; className: string }[] }[]): SharedSurname[] => {
  const have = new Map(known.map((f) => [f.displayTitle.toLowerCase(), f.children]));
  const found = new Map<string, string[]>();
  for (const r of rows) {
    const title = r.family ? '' : familyTitleFromSurname(r.surname);
    if (!title) continue;
    const here = have.get(title.toLowerCase()) || [];
    const cls = parseSchoolClass(r.className, r.arm, r.section);
    const className = cls && !('error' in cls) ? cls.name : String(r.className || '').trim();
    // the same file loaded a second time brings nobody new
    if (here.some((c) => c.name.toLowerCase() === fullName(r).toLowerCase() && c.className.toLowerCase() === className.toLowerCase())) continue;
    found.set(title, [...(found.get(title) || here.map((c) => `${c.name} (${c.className}, already in PULSE)`)), `${fullName(r)} (${[r.className, r.arm].filter(Boolean).join(' ')})`]);
  }
  return [...found].filter(([, c]) => c.length > 1).map(([title, children]) => ({ title, children })).sort((a, b) => a.title.localeCompare(b.title));
};
/** Writes the family's name on the rows of the families that were confirmed. */
export const withFamilies = (rows: SetupRow[], confirmed: Set<string>): SetupRow[] =>
  rows.map((r) => { const title = familyTitleFromSurname(r.surname); return !r.family && confirmed.has(title) ? { ...r, family: title } : r; });
