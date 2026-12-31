// Homework is scored by the share done, never by the number of pieces: a child with 15 subjects and a
// child in Nursery can earn exactly the same. Each week a child has one homework entry, worth up to
// HOMEWORK_WEEK_POINTS, which moves as teachers tick more homework.
import { addDays } from './calendar';
import { schoolDay } from './oversight';
import { homeworkSubjects, isSubjectOnly, jobsOf, subjectsIn } from './teaching';
import type { Department, HomeworkCheck, HomeworkItem, HomeworkWeek, LinkedEntities, PointEntry, Student, SubjectRule, UserRole } from '../src/types/pulse';

export const HOMEWORK_WEEK_POINTS = 20;
/** Extra praise for homework ("Excellent essay"), from all teachers together, for one child in one week. */
export const HOMEWORK_EXTRA_POINTS = 10;

/** The Monday of a school week, as YYYY-MM-DD. */
export const weekOf = (at: string | number | Date = Date.now()): string => {
  const day = schoolDay(at);
  return addDays(day, -((new Date(`${day}T12:00:00Z`).getUTCDay() + 6) % 7));
};

export const DEPARTMENTS: Department[] = ['Science', 'Arts', 'Commercial'];
export type SubjectRules = Record<string, SubjectRule>;
/** Senior secondary starts in Year 10. */
export const isSenior = (className: string): boolean => { const m = className.match(/^year\s*(\d{1,2})\b/i); return !!m && +m[1] >= 10; };

/** What the subject's rule says, before exceptions. In junior classes a department does not matter,
 *  and a senior student without a department appears everywhere until someone gives them one. */
export const ruleSays = (s: Pick<Student, 'department' | 'className'>, subject: string, rules: SubjectRules): boolean => {
  const rule = rules[subject];
  if (!rule) return true;
  if (rule === 'chosen') return false;
  return !isSenior(s.className) || !s.department || rule.includes(s.department);
};
export const takesSubject = (s: Pick<Student, 'department' | 'className' | 'notTaking' | 'alsoTaking'>, subject: string, rules: SubjectRules): boolean =>
  !!s.alsoTaking?.includes(subject) || (!s.notTaking?.includes(subject) && ruleSays(s, subject, rules));

/** Is this one of my students? Where I only teach subjects, that means they take one of them. */
export const isMyStudent = (user: { role: UserRole; linkedEntities?: LinkedEntities } | null | undefined, s: Student, rules: SubjectRules): boolean => {
  const jobs = jobsOf(user);
  return !isSubjectOnly(jobs, s.className) || subjectsIn(jobs, s.className).some((x) => takesSubject(s, x, rules));
};

/** Everyone in the class who takes the subject. */
export const homeworkClass = (students: Student[], className: string, subject: string, rules: SubjectRules): Student[] =>
  students.filter((s) => s.isActive !== false && s.className === className && takesSubject(s, subject, rules)).sort((a, b) => a.name.localeCompare(b.name));

export const mayCheckHomework = (user: { role: UserRole; linkedEntities?: LinkedEntities } | null | undefined, className: string, subject: string): boolean => {
  const mine = homeworkSubjects(jobsOf(user), className);
  return mine === 'any' || mine.includes(subject);
};

const resultFor = (c: HomeworkCheck, studentId: string): HomeworkItem['result'] | undefined =>
  c.done.includes(studentId) ? 'done' : c.missed.includes(studentId) ? 'missed' : c.excused.includes(studentId) ? 'excused' : undefined;

/** The points for the share done. Homework a child was excused from does not count for or against them. */
export const homeworkBase = (items: HomeworkItem[]): number => {
  const set = items.filter((i) => i.result !== 'excused').length;
  return set ? Math.round((HOMEWORK_WEEK_POINTS * items.filter((i) => i.result === 'done').length) / set) : 0;
};

/** One child's homework week. */
export const homeworkWeek = (checks: HomeworkCheck[], studentId: string, week: string): HomeworkWeek => {
  const items = checks.flatMap((c): HomeworkItem[] => {
    const result = resultFor(c, studentId);
    return result ? [{ subject: c.subject, title: c.title, at: c.at, result }] : [];
  }).sort((a, b) => a.at.localeCompare(b.at));
  const set = items.filter((i) => i.result !== 'excused').length;
  const done = items.filter((i) => i.result === 'done').length;
  return { week, set, done, base: homeworkBase(items), items };
};

/** What is left of the week's extra homework points for one child. */
export const extraHomeworkLeft = (activities: PointEntry[], studentId: string, now = Date.now()): number => {
  const week = weekOf(now);
  const used = activities.filter((a) => a.studentId === studentId && a.categoryId === 'assignments' && !a.homework && a.status !== 'voided' && weekOf(a.timestamp) === week).reduce((n, a) => n + Math.max(0, a.rawPoints), 0);
  return Math.max(0, HOMEWORK_EXTRA_POINTS - used);
};
