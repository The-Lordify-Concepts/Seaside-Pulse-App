/**
 * What the Super Admin has switched off, for a whole group or for one person. Switches only take
 * away: nobody can be given more than their role allows (a parent never sees another family).
 * The server, the screens and the phone alerts all read this one list.
 */
import type { UserAccount } from '../src/types/pulse';

export const GROUPS = [
  { id: 'head_of_schools', one: 'the Head of Schools', label: 'Head of Schools' },
  { id: 'managing_director', one: 'the Managing Director', label: 'Managing Director' },
  { id: 'hr_manager', one: 'the HR Manager', label: 'HR Manager' },
  { id: 'section_head', one: 'heads of section', label: 'Heads of section' },
  { id: 'teacher', one: 'teachers', label: 'Teachers' },
  { id: 'parent', one: 'parents', label: 'Parents' },
  { id: 'student', one: 'students', label: 'Students' }
] as const;
export type Group = (typeof GROUPS)[number]['id'];

const TOP: Group[] = ['head_of_schools', 'managing_director', 'hr_manager'];
const LEADERS: Group[] = [...TOP, 'section_head'];
const STAFF: Group[] = [...LEADERS, 'teacher'];
const ALL: Group[] = [...STAFF, 'parent', 'student'];

interface Def { id: string; kind: 'see' | 'do'; label: string; for: Group[]; needs?: string; hint?: Partial<Record<Group | 'all', string>> }
const DEFS = [
  { id: 'messages', kind: 'see', label: 'Messages', for: ['managing_director', 'hr_manager', 'teacher', 'parent', 'student'] },
  { id: 'calendar', kind: 'see', label: 'Calendar', for: ALL },
  { id: 'leaderboard', kind: 'see', label: 'Leaderboard', for: [...STAFF, 'parent'] },
  { id: 'points', kind: 'see', label: 'Points and reports', for: ALL, hint: { teacher: 'The Activity and Reports pages. Teachers still see the points of their own classes.', parent: 'Their family’s points, awards and homework record.', student: 'Their own points, awards and badges.', all: 'Awards, reports and the overview of the sections.' } },
  { id: 'families', kind: 'see', label: 'Families', for: LEADERS, hint: { all: 'The Families page and the parents’ details.' } },
  { id: 'people', kind: 'see', label: 'People', for: ['section_head'], hint: { all: 'The accounts, teachers and students of the section.' } },
  { id: 'corrections', kind: 'see', label: 'Corrections', for: [...STAFF, 'parent'] },
  { id: 'voice', kind: 'see', label: 'Have Your Say', for: [...LEADERS, 'parent'], hint: { parent: 'Polls, suggestions and complaints.', all: 'What parents answer, suggest and complain about.' } },
  { id: 'certificates', kind: 'see', label: 'Certificates', for: [...LEADERS, 'parent', 'student'] },

  { id: 'award', kind: 'do', label: 'Give points', for: STAFF, hint: { head_of_schools: 'Only if they also teach.', managing_director: 'Only if they also teach.', hr_manager: 'Only if they also teach.' } },
  { id: 'homework', kind: 'do', label: 'Tick homework', for: STAFF },
  { id: 'register', kind: 'do', label: 'Take the register', for: STAFF },
  { id: 'assignments', kind: 'do', label: 'Send assignments', for: STAFF, needs: 'messages' },
  { id: 'writeParents', kind: 'do', label: 'Write to parents', for: ['teacher'], needs: 'messages', hint: { all: 'Class teachers only. The school still approves each message.' } },
  { id: 'sendMessages', kind: 'do', label: 'Send school messages', for: LEADERS, needs: 'messages' },
  { id: 'reply', kind: 'do', label: 'Reply to messages', for: ['parent'], needs: 'messages' },
  { id: 'changePoints', kind: 'do', label: 'Reject or change points', for: LEADERS, needs: 'points' },
  { id: 'fixCorrections', kind: 'do', label: 'Answer corrections', for: STAFF, needs: 'corrections' },
  { id: 'askCorrections', kind: 'do', label: 'Ask for a correction', for: ['parent'], needs: 'corrections' },
  { id: 'editPeople', kind: 'do', label: 'Change people', for: ['section_head'], needs: 'people', hint: { all: 'Add teachers, edit students, reset passwords.' } },
  { id: 'editCalendar', kind: 'do', label: 'Change the calendar', for: ['section_head'], needs: 'calendar' },
  { id: 'polls', kind: 'do', label: 'Run polls and answer parents', for: ['section_head'], needs: 'voice' },
  { id: 'sendVoice', kind: 'do', label: 'Answer polls and write to the school', for: ['parent'], needs: 'voice' },
  { id: 'getCertificates', kind: 'do', label: 'Request certificates', for: ['section_head', 'parent', 'student'], needs: 'certificates' },
  { id: 'changePhotos', kind: 'do', label: 'Change photos', for: ALL },
  { id: 'changeUsername', kind: 'do', label: 'Change their username', for: ALL }
] as const satisfies readonly Def[];
export type Feature = (typeof DEFS)[number]['id'];
export const FEATURES = DEFS as readonly (Def & { id: Feature; needs?: Feature })[];

export type AccessRules = Partial<Record<Group, Feature[]>>;
type Person = Pick<UserAccount, 'role'> & Partial<Pick<UserAccount, 'title' | 'switchedOff' | 'viewOnly' | 'off'>>;

export const groupOf = (u: { role: string; title?: string } | null | undefined): Group | undefined => {
  switch (u?.role) {
    case 'section_admin': return 'section_head';
    case 'teacher': case 'parent': case 'student': return u.role;
    case 'executive': return u.title === 'Managing Director' ? 'managing_director' : /^(HR|Human Resource) Manager$/.test(u.title || '') ? 'hr_manager' : 'head_of_schools';
    default: return undefined; // the Super Admin is never limited
  }
};
export const featuresFor = (g: Group) => FEATURES.filter((f) => f.for.includes(g));
export const hintFor = (f: Def, g: Group) => f.hint?.[g] || f.hint?.all;

/** Everything switched off for this person: by the group, by name, by "look only", and what depends on it. */
export const offFor = (rules: AccessRules | undefined, u: Person): Feature[] => {
  const g = groupOf(u);
  if (!g) return [];
  const mine = featuresFor(g);
  const off = new Set<Feature>([...(rules?.[g] || []), ...(u.switchedOff || [])]);
  return mine.filter((f) => off.has(f.id) || (!!f.needs && off.has(f.needs) && mine.some((x) => x.id === f.needs)) || (!!u.viewOnly && f.kind === 'do')).map((f) => f.id);
};

/** For the screens: `off` is worked out by the server and travels with the signed-in person. */
export const can = (u: { off?: string[] } | null | undefined, f: Feature): boolean => !u?.off?.includes(f);

/** The switch each action belongs to */
const NEEDS: Record<string, Feature> = {
  awardPoints: 'award', batchAwardPoints: 'award', checkHomework: 'homework', removeHomework: 'homework', takeRegister: 'register', removeRegister: 'register',
  sendAssignment: 'assignments', writeToParents: 'writeParents', sendMessage: 'sendMessages', replyToMessage: 'reply', acknowledgeMessage: 'messages',
  overridePoints: 'changePoints', reviewFlag: 'changePoints', resolveCorrection: 'fixCorrections', submitCorrection: 'askCorrections',
  updateStudent: 'editPeople', setStudentActive: 'editPeople', setContact: 'editPeople', resetPassword: 'editPeople', addTeacher: 'editPeople', assignTeacher: 'editPeople',
  setTeaching: 'editPeople', setSubjectStudents: 'editPeople', setDepartments: 'editPeople', importStudents: 'editPeople', importTeachers: 'editPeople',
  saveEvent: 'editCalendar', deleteEvent: 'editCalendar', importEvents: 'editCalendar', savePoll: 'polls', setPollStatus: 'polls', deletePoll: 'polls', answerVoice: 'polls',
  answerPoll: 'sendVoice', sendVoice: 'sendVoice', requestCertificate: 'getCertificates', setUsername: 'changeUsername'
};
/** Someone who may only look can still read, confirm that they have read, and choose their own alerts. */
const LOOKING = ['markRead', 'acknowledgeMessage', 'logView', 'setNotificationPrefs'];

/** Why this person may not do this now, or nothing if they may (the role's own rules still apply). */
export const switchedOff = (rules: AccessRules | undefined, u: Person, action: string): string | undefined => {
  if (!groupOf(u)) return undefined;
  if (u.viewOnly && !LOOKING.includes(action)) return 'Your account can only look at PULSE for now. Please ask the school office.';
  const f = NEEDS[action];
  return f && offFor(rules, u).includes(f) ? 'The school has switched this off for your account. Please ask the school office.' : undefined;
};

/** The switch behind the page a phone alert opens */
const ALERTS: Record<string, Feature> = { communications: 'messages', calendar: 'calendar', voice: 'voice', certificates: 'certificates', home: 'points', 'my-classes': 'award' };
export const wantsAlert = (rules: AccessRules | undefined, u: Person | undefined, open: string | undefined): boolean =>
  !u || !open || !ALERTS[open] || !offFor(rules, u).includes(ALERTS[open]);
