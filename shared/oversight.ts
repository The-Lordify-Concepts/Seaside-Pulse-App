import type { HomeworkCheck, PointEntry, RegisterDay, SchoolClass, SchoolEvent, Student, Teacher } from '../src/types/pulse';
import { SECTIONS, sectionOfClass } from './school';
import { classTeacherClasses, unsortedClasses } from './teaching';

/** The school's calendar day (Lagos), as YYYY-MM-DD. */
export const schoolDay = (at: string | number | Date = Date.now()): string => new Date(new Date(at).getTime() + 3600000).toISOString().slice(0, 10); // UTC+1 all year
export const isWeekend = (day: string): boolean => [0, 6].includes(new Date(`${day}T12:00:00Z`).getUTCDay());

export interface SectionOverview {
  section: string;
  classes: number;
  students: number;
  teachers: number;
  awardsThisWeek: number;
  pointsThisWeek: number;
  /** Teachers with a class who have given no award today. Empty when there is no school. */
  quietToday: Teacher[];
}

/** The classes a teacher is expected to award every school day: their own. A subject teacher may not
 *  meet a class every day, so nobody is reminded about those. */
export const dailyClasses = (t: Teacher): string[] => [...classTeacherClasses(t), ...unsortedClasses(t)];

/** Teachers who look after at least one class but gave no award on that day. */
export const teachersWithoutAwards = (teachers: Teacher[], activities: PointEntry[], day: string, calendar: SchoolEvent[] = [], classes: SchoolClass[] = [], ticked: Pick<HomeworkCheck, 'at' | 'byId'>[] = []): Teacher[] => {
  if (isWeekend(day)) return [];
  const gave = new Set(activities.filter((a) => a.status !== 'voided' && schoolDay(a.timestamp) === day).map((a) => a.awardedByTeacherId));
  ticked.forEach((h) => { if (schoolDay(h.at) === day) gave.add(h.byId); }); // ticking homework and taking the register give points too
  const closed = calendar.filter((e) => e.noSchool && e.startsOn <= day && (e.endsOn || e.startsOn) >= day);
  const atSchool = (name: string) => !closed.some((e) => !e.section || e.section === sectionOfClass(classes.find((c) => c.name === name) || { name }));
  return teachers.filter((t) => dailyClasses(t).some(atSchool) && !gave.has(t.id));
};

export const sectionOverview = (
  data: { classes: SchoolClass[]; students: Student[]; teachers: Teacher[]; activities: PointEntry[]; calendar?: SchoolEvent[]; homework?: HomeworkCheck[]; registers?: RegisterDay[] },
  now = Date.now()
): SectionOverview[] => {
  const classes = data.classes.filter((c) => !c.isArchived);
  const quiet = new Set(teachersWithoutAwards(data.teachers, data.activities, schoolDay(now), data.calendar, data.classes, [...(data.homework || []), ...(data.registers || [])]).map((t) => t.id));
  const students = data.students.filter((s) => s.isActive !== false);
  return SECTIONS.map((section) => {
    const names = new Set(classes.filter((c) => sectionOfClass(c) === section).map((c) => c.name));
    const ids = new Set(students.filter((s) => names.has(s.className)).map((s) => s.id));
    const teachers = data.teachers.filter((t) => t.assignedClasses.some((c) => names.has(c)));
    const week = data.activities.filter((a) => a.status !== 'voided' && !!a.studentId && ids.has(a.studentId) && now - Date.parse(a.timestamp) < 7 * 86400000);
    return {
      section, classes: names.size, students: ids.size, teachers: teachers.length,
      awardsThisWeek: week.length, pointsThisWeek: week.reduce((n, a) => n + a.rawPoints, 0),
      quietToday: teachers.filter((t) => quiet.has(t.id))
    };
  });
};
