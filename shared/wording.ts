// What a phone notification says. The same news is worded differently for a parent, a pupil, a
// teacher and the school's leaders. Nothing private goes in: it can be read on a locked phone.
import type { Message, SchoolEvent, UserRole } from '../src/types/pulse';
import { eventWhen } from './calendar';

export interface PushText { title: string; body: string }
const pts = (n: number) => `${n} ${Math.abs(n) === 1 ? 'point' : 'points'}`;
const list = (names: string[]) => (names.length <= 3 ? names.join(', ') : `${names.slice(0, 2).join(', ')} and ${names.length - 2} more`);
const isLeaderRole = (r: UserRole) => r === 'admin' || r === 'section_admin' || r === 'executive';

/** Title for one or several activities: "Open Day tomorrow", "Coming up: Open Day, Sports Day". */
export const eventsTitle = (events: SchoolEvent[], today: string): string =>
  events.length === 1 ? `${events[0].title} ${eventWhen(events[0], today)}` : `Coming up: ${list(events.map((e) => e.title))}`;

const eventLines = (events: SchoolEvent[], today: string) =>
  events.slice(0, 4).map((e) => `${e.title} ${eventWhen(e, today)}${e.time ? ` at ${e.time}` : ''}${e.noSchool ? ' (no school)' : ''}`).join('; ');

export const eventPush = (role: UserRole, events: SchoolEvent[], today: string): PushText => {
  const what = eventLines(events, today);
  const closed = events.every((e) => e.noSchool);
  if (role === 'student') return { title: closed ? 'Time for a break!' : 'Get ready!', body: `${what}. ${closed ? 'Rest well and read something you enjoy.' : 'Be prepared and do your best!'}` };
  if (role === 'teacher') return { title: 'Reminder for staff', body: `${what}. ${closed ? 'Please plan your lessons around it.' : 'Please have your class ready.'}` };
  if (isLeaderRole(role)) return { title: 'On the school calendar', body: `${what}.` };
  return { title: 'A reminder for your family', body: `${what}. ${closed ? 'Please make a note of it.' : 'We look forward to it with you.'}` };
};

export const weekPush = (role: UserRole, events: SchoolEvent[], today: string): PushText => {
  const what = list(events.map((e) => e.title));
  if (role === 'student') return { title: 'Your week at school', body: `Look out for: ${what}. Have a great week!` };
  if (role === 'teacher') return { title: 'This week’s activities', body: `${what}. See the calendar for dates.` };
  if (isLeaderRole(role)) return { title: 'This week at school', body: `${events.length} on the calendar: ${what}.` };
  return { title: 'This week at your child’s school', body: `${eventLines(events, today)}. Tap to see the dates.` };
};

export const awardPush = (role: 'parent' | 'student', who: string, points: number, reason: string): PushText =>
  role === 'student' ? { title: `Yes! +${pts(points)}`, body: `${reason}. Keep going!` } : { title: `Good news about ${who}`, body: `${who} earned ${pts(points)}: ${reason}.` };

export const messagePush = (role: UserRole, m: Message): PushText => {
  if (role === 'student') return m.assignment ? { title: `New ${m.assignment.subject || 'class'} work`, body: `${m.title}. Tap to see what to do.` } : { title: 'A message from school', body: m.title };
  if (role === 'parent') {
    if (m.automatedType === 'poll') return { title: 'Your opinion counts', body: `${m.title}. Tap to answer and earn points.` };
    if (m.assignment) return { title: `Assignment for ${m.assignment.className}`, body: `${m.title}. Please help your child finish it on time.` };
    if (m.requiresAcknowledgement) return { title: 'The school needs your answer', body: `${m.title}. Please open and tap Confirm.` };
    return { title: 'A message from the school', body: m.title };
  }
  if (m.senderRole === 'parent') return { title: 'A parent has written', body: `${m.sender} sent a reply. Please read it when you can.` };
  return { title: role === 'teacher' ? 'From the school office' : 'New message', body: `${m.title} (${m.sender})` };
};

/** For the leaders. The text itself stays in the app, as it can be private. */
export const voicePush = (kind: string, section?: string): PushText => ({ title: `A parent sent a ${kind}`, body: `${section ? `About a child in the ${section}. ` : ''}Tap to read it.` });

export const teacherReminder = (classes: string[]): PushText => ({
  title: 'Have you awarded points today?',
  body: `No points yet today for ${list(classes)}. A minute is enough to recognise good work.`
});
export const quietTeachersPush = (count: number, where: string): PushText => ({
  title: 'Teachers without awards today',
  body: `${count} ${count === 1 ? 'teacher' : 'teachers'} in ${where} gave no points. Tap to see who.`
});
