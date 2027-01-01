// Who teaches what. A person can be the class teacher of a class, teach one or more subjects in any
// classes, or both. `assignedClasses` stays the full list of classes they work with (it decides whom
// they may see); the jobs below say why. School leaders who also teach carry the same jobs.
import { SCHOOL_CLASSES, SECTIONS, sectionOfClass } from './school';
import type { LinkedEntities, TeachingJob, UserRole } from '../src/types/pulse';

export interface Jobs { assignedClasses?: string[]; classTeacherOf?: string[]; teaching?: TeachingJob[] }

/** What the school starts with. The super admin adds, renames and removes subjects. */
export const STARTER_SUBJECTS = [
  'Mathematics', 'English Language', 'Basic Science', 'Basic Technology', 'Computer Studies', 'Physics', 'Chemistry', 'Biology',
  'Further Mathematics', 'Agricultural Science', 'Literature in English', 'Economics', 'Government', 'Geography', 'History',
  'Civic Education', 'Social Studies', 'Commerce', 'Financial Accounting', 'Business Studies', 'Christian Religious Studies',
  'French', 'Nigerian Languages', 'Music', 'Fine Art', 'Home Economics', 'Physical and Health Education'
];

const isSecondary = (name: string) => sectionOfClass({ name }) === 'Secondary School';
const sameText = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
export const findSubject = (subjects: string[], name: string): string | undefined => subjects.find((s) => sameText(s, name));

/** The jobs of a signed-in person: teachers, and leaders who also teach. */
export const jobsOf = (user: { role: UserRole; linkedEntities?: LinkedEntities } | null | undefined): Jobs => {
  const le = user?.linkedEntities;
  if (!user || !le) return {};
  if (user.role === 'teacher') return { assignedClasses: le.assignedClasses, classTeacherOf: le.classTeacherOf, teaching: le.teaching };
  return le.taughtClasses ? { assignedClasses: le.taughtClasses, classTeacherOf: le.classTeacherOf || [], teaching: le.teaching } : {};
};

export const subjectsIn = (j: Jobs, className: string): string[] => (j.teaching || []).filter((t) => t.className === className).map((t) => t.subject);

/** Before class teachers were recorded, a teacher simply had classes. In Nursery and Grade School that
 *  means the class teacher. In Secondary it could mean either, so those wait for someone to say. */
export const classTeacherClasses = (j: Jobs): string[] =>
  j.classTeacherOf || (j.assignedClasses || []).filter((c) => !isSecondary(c) && !subjectsIn(j, c).length);
export const unsortedClasses = (j: Jobs): string[] => {
  const known = new Set([...classTeacherClasses(j), ...(j.teaching || []).map((t) => t.className)]);
  return (j.assignedClasses || []).filter((c) => !known.has(c));
};
/** Teaches a subject there, and nothing more. */
export const isSubjectOnly = (j: Jobs, className: string): boolean =>
  subjectsIn(j, className).length > 0 && !classTeacherClasses(j).includes(className);

/** The subjects whose homework someone ticks: a list, or 'any' for those who teach the class everything. */
export const homeworkSubjects = (j: Jobs, className: string): string[] | 'any' => {
  if (!(j.assignedClasses || []).includes(className)) return [];
  if (unsortedClasses(j).includes(className)) return 'any';
  if (classTeacherClasses(j).includes(className) && !isSecondary(className)) return 'any';
  return subjectsIn(j, className);
};

/** The subjects someone may post homework for. A class teacher may post any subject's homework to
 *  their own class; the subject teacher still ticks it. */
export const postSubjects = (j: Jobs, className: string): string[] | 'any' =>
  classTeacherClasses(j).includes(className) && (j.assignedClasses || []).includes(className) ? 'any' : homeworkSubjects(j, className);

/** "Year 7 Alpha, Year 7 Beta, Year 8 Alpha, Year 8 Beta" is easier to read as "Year 7 to 8". */
export const shortClasses = (names: string[]): string => {
  const left = new Set(names);
  const out: string[] = [];
  let run: string[] = [];
  const close = () => {
    if (run.length > 1) out.push(`${run[0]} to ${run[run.length - 1].replace(/^\D+/, '')}`);
    else if (run.length) out.push(run[0]);
    run = [];
  };
  for (const c of SCHOOL_CLASSES) {
    const full = c.arms.length ? c.arms.map((a) => `${c.base} ${a}`) : [c.base];
    const have = full.filter((n) => left.has(n));
    have.forEach((n) => left.delete(n));
    if (have.length === full.length) {
      if (run.length && run[0].replace(/\d+$/, '') !== c.base.replace(/\d+$/, '')) close();
      if (/\d$/.test(c.base)) run.push(c.base);
      else { close(); out.push(c.base); }
    } else {
      close();
      out.push(...have);
    }
  }
  close();
  return [...out, ...left].join(', ');
};

/** One line for each job: "Class teacher of Year 12 Alpha", "Physics: Year 7 to 12". */
export const jobLines = (j: Jobs): string[] => {
  const bySubject = new Map<string, string[]>();
  (j.teaching || []).forEach((t) => bySubject.set(t.subject, [...(bySubject.get(t.subject) || []), t.className]));
  const own = classTeacherClasses(j);
  const rest = unsortedClasses(j);
  return [
    ...(own.length ? [`Class teacher of ${shortClasses(own)}`] : []),
    ...[...bySubject].map(([s, classes]) => `${s}: ${shortClasses(classes)}`),
    ...(rest.length ? [`${shortClasses(rest)}`] : [])
  ];
};

/** Keeps the list of classes in step with the jobs. */
export const withAllClasses = (classTeacherOf: string[], teaching: TeachingJob[], others: string[] = []): Required<Jobs> => ({
  assignedClasses: [...new Set([...classTeacherOf, ...teaching.map((t) => t.className), ...others])],
  classTeacherOf: [...new Set(classTeacherOf)],
  teaching: teaching.filter((t, i) => teaching.findIndex((x) => x.subject === t.subject && x.className === t.className) === i)
});

const SHORT_NAMES: Record<string, string> = {
  maths: 'Mathematics', math: 'Mathematics', 'f/maths': 'Further Mathematics', 'further maths': 'Further Mathematics', english: 'English Language',
  literature: 'Literature in English', 'english literature': 'Literature in English', agric: 'Agricultural Science', agriculture: 'Agricultural Science',
  accounting: 'Financial Accounting', accounts: 'Financial Accounting', ict: 'Computer Studies', computer: 'Computer Studies', 'computer science': 'Computer Studies',
  crs: 'Christian Religious Studies', crk: 'Christian Religious Studies', phe: 'Physical and Health Education', 'physical education': 'Physical and Health Education',
  civic: 'Civic Education', business: 'Business Studies', 'fine arts': 'Fine Art', art: 'Fine Art'
};
/** What a file calls a subject, as it is written on the school's own list. */
export const subjectFromText = (raw: string, subjects: string[]): { name: string; known: boolean } => {
  const text = raw.trim().replace(/\s+/g, ' ').slice(0, 60);
  const found = findSubject(subjects, text) || findSubject(subjects, SHORT_NAMES[text.toLowerCase()] || '');
  return { name: found || text, known: !!found };
};

/** "Grade School" or "Junior Secondary School" stands for every class in it. Junior is Year 7 to 9. */
export const classesOfSection = (raw: string): string[] | undefined => {
  if (/\d/.test(raw)) return undefined; // "Grade 3" is one class
  const t = raw.toLowerCase().replace(/[^a-z]+/g, ' ').replace(/\b(the|all|every|classes|class|section|school|whole)\b/g, ' ').replace(/\s+/g, ' ').trim();
  const all = /\b(all|whole|every)\b/i.test(raw);
  const pick = (section: string, from = 0, to = 99) => SCHOOL_CLASSES.filter((c) => c.section === section && (section !== SECTIONS[2] || (+c.base.slice(5) >= from && +c.base.slice(5) <= to)))
    .flatMap((c) => (c.arms.length ? c.arms.map((a) => `${c.base} ${a}`) : [c.base]));
  if (!t) return all ? SECTIONS.flatMap((s) => pick(s)) : undefined;
  if (/^(nursery|nur)$/.test(t)) return pick(SECTIONS[0]);
  if (/^(grade|primary)$/.test(t)) return pick(SECTIONS[1]);
  if (/^(secondary|high)$/.test(t)) return pick(SECTIONS[2]);
  if (/^(junior( secondary| high)?|jss?)$/.test(t)) return pick(SECTIONS[2], 7, 9);
  if (/^(senior( secondary| high)?|sss?)$/.test(t)) return pick(SECTIONS[2], 10, 12);
  return undefined;
};

/** Splits "Year 7 to 12; Grade 3 and 4, Year 9 Alpha / Beta" into single classes.
 *  A number on its own, or an arm on its own, continues the class before it. */
export const splitClasses = (raw: unknown): string[] => {
  const out: string[] = [];
  let kind = '';
  let base = '';
  for (const w of String(raw || '').split(/[;|,/&\n]+|\band\b/i).map((x) => x.trim().replace(/\s+/g, ' ')).filter(Boolean)) {
    const range = w.match(/^([a-z]*)\s*(\d{1,2})\s*(?:-|–|—|\bto\b)\s*[a-z]*\s*(\d{1,2})(?:\s+(alpha|beta|a|b))?$/i);
    const from = range ? +range[2] : 0;
    const to = range ? +range[3] : 0;
    if (range && (range[1] || kind) && to >= from && to - from < 12) {
      kind = range[1] || kind;
      for (let n = from; n <= to; n++) out.push(`${kind} ${n}${range[4] ? ` ${range[4]}` : ''}`);
      base = `${kind} ${to}`;
    } else if (/^(alpha|beta|a|b)$/i.test(w) && base) out.push(`${base} ${w}`);
    else if (/^\d{1,2}(\s*(alpha|beta)|\s+[ab])?$/i.test(w) && kind) {
      out.push(`${kind} ${w}`);
      base = `${kind} ${w.match(/^\d+/)![0]}`;
    } else {
      out.push(w);
      const m = w.match(/^([a-z]+)\s*(\d{1,2})/i);
      if (m) { kind = m[1]; base = `${m[1]} ${m[2]}`; }
    }
  }
  return out;
};
