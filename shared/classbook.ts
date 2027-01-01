// How a child is doing in each subject: homework done, and what the teachers praised. The class teacher
// sees this for the whole class, and a parent sees it for their own child, from the same sums.
import type { HomeworkItem, PointEntry, Student, Teacher } from '../src/types/pulse';
import { homeworkClass, takesSubject, weekOf, type SubjectRules } from './homework';
import { effectivePoints } from './points';
import { attendanceTotal, type AttendanceTotal } from './register';
import { classTeacherClasses } from './teaching';

/** Who teaches a class. Without a subject, it is the class teacher. Names only. */
export interface TeamMember { className: string; subject?: string; name: string }

export const classTeam = (teachers: Teacher[], classNames: string[]): TeamMember[] => {
  const wanted = new Set(classNames);
  return teachers.filter((t) => t.isActive !== false).flatMap((t): TeamMember[] => [
    ...classTeacherClasses(t).filter((c) => wanted.has(c)).map((className) => ({ className, name: t.name })),
    ...(t.teaching || []).filter((j) => wanted.has(j.className)).map(({ className, subject }) => ({ className, subject, name: t.name }))
  ]);
};

export interface SubjectRecord {
  subject: string;
  teachers: string[];
  /** Homework that counted: given while the child was in school */
  set: number;
  done: number;
  absent: number;
  /** Newest first */
  items: HomeworkItem[];
  /** Points a teacher gave in this subject, without the homework points */
  points: number;
  awards: PointEntry[];
}

/** 'term' for everything in the list, or one week (its Monday). */
export type Period = 'term' | { week: string };
const within = (a: PointEntry, p: Period) => p === 'term' || (a.homework?.week || a.attendance?.week || weekOf(a.timestamp)) === p.week;
export const inPeriod = (awards: PointEntry[], p: Period): PointEntry[] => awards.filter((a) => a.status !== 'voided' && within(a, p));

/** One child's subjects, in alphabetical order. `awards` are that child's own, in the running term.
 *  A subject nobody has recorded anything in is still listed when it has a teacher. */
export const subjectRecords = (student: Pick<Student, 'className' | 'department' | 'notTaking' | 'alsoTaking'>, awards: PointEntry[], team: TeamMember[], rules: SubjectRules, period: Period = 'term'): SubjectRecord[] => {
  const map = new Map<string, SubjectRecord>();
  const row = (subject: string) => {
    if (!map.has(subject)) map.set(subject, { subject, teachers: [], set: 0, done: 0, absent: 0, items: [], points: 0, awards: [] });
    return map.get(subject)!;
  };
  for (const m of team) if (m.className === student.className && m.subject && takesSubject(student, m.subject, rules)) row(m.subject).teachers.push(m.name);
  for (const a of inPeriod(awards, period)) {
    if (a.homework) {
      for (const i of a.homework.items) {
        const r = row(i.subject);
        r.items.push(i);
        if (i.result === 'excused') r.absent += 1;
        else { r.set += 1; if (i.result === 'done') r.done += 1; }
      }
    } else if (a.subject) {
      const r = row(a.subject);
      r.points += effectivePoints(a);
      r.awards.push(a);
    }
  }
  const own = team.filter((m) => m.className === student.className && !m.subject).map((m) => m.name);
  return [...map.values()].map((r) => ({
    ...r,
    teachers: r.teachers.length ? r.teachers : own, // in Nursery and Grade School the class teacher teaches most things
    items: r.items.sort((a, b) => b.at.localeCompare(a.at)),
    awards: r.awards.sort((a, b) => b.timestamp.localeCompare(a.timestamp))
  })).sort((a, b) => a.subject.localeCompare(b.subject));
};

export const homeworkTotal = (records: Pick<SubjectRecord, 'set' | 'done'>[]) => records.reduce((n, r) => ({ set: n.set + r.set, done: n.done + r.done }), { set: 0, done: 0 });

/** Half or less done, once there is enough homework to say so. */
export const needsAWord = (t: { set: number; done: number }): boolean => t.set >= 2 && t.done * 2 <= t.set;

export interface ClassRow { student: Student; records: SubjectRecord[]; set: number; done: number; points: number; attendance: AttendanceTotal }
export interface ClassBook {
  rows: ClassRow[];
  subjects: { subject: string; teachers: string[]; set: number; done: number }[];
  /** Subjects with a teacher, taken by someone here, with no homework ticked in this time */
  quiet: { subject: string; teachers: string[] }[];
}

/** The whole class: a row for each student, a column for each subject with homework. */
export const classBook = (className: string, students: Student[], awards: PointEntry[], team: TeamMember[], rules: SubjectRules, period: Period): ClassBook => {
  const byStudent = new Map<string, PointEntry[]>();
  for (const a of awards) if (a.studentId) byStudent.set(a.studentId, [...(byStudent.get(a.studentId) || []), a]);
  const rows = students.filter((s) => s.isActive !== false && s.className === className).sort((a, b) => a.name.localeCompare(b.name)).map((student): ClassRow => {
    const own = byStudent.get(student.id) || [];
    const records = subjectRecords(student, own, team, rules, period);
    return { student, records, ...homeworkTotal(records), attendance: attendanceTotal(inPeriod(own, period)), points: inPeriod(own, period).reduce((n, a) => n + effectivePoints(a), 0) };
  });
  const names = [...new Set(rows.flatMap((r) => r.records.map((x) => x.subject)))].sort((a, b) => a.localeCompare(b));
  const all = names.map((subject) => {
    const of = rows.flatMap((r) => r.records.filter((x) => x.subject === subject));
    return { subject, teachers: of[0].teachers, ticked: of.some((x) => x.items.length), ...homeworkTotal(of) };
  });
  const taught = new Set(team.filter((m) => m.className === className && m.subject).map((m) => m.subject));
  return {
    rows,
    subjects: all.filter((s) => s.ticked).map(({ ticked: _t, ...s }) => s),
    quiet: all.filter((s) => !s.ticked && taught.has(s.subject) && homeworkClass(students, className, s.subject, rules).length).map(({ subject, teachers }) => ({ subject, teachers }))
  };
};
