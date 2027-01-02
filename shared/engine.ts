// ============================================================
// PULSE – rule engine
//
// Every change to school data goes through `runAction`. The API server
// runs it against the real database; the browser demo (no API configured)
// runs the very same code against localStorage. Permission checks, the
// anti-gaming flags, per-family confirmations, admin overrides and term
// handling are therefore written, and tested, once.
// ============================================================
import { normalizePhone } from './phone';
import { SECONDARY_ARMS, SECTIONS, allClassNames, sectionOfClass, familyTitleFromSurname, fullName, sectionFromText, parseSchoolClass, tidyName } from './school';
import type {
  AcademicTerm,
  AppSettings,
  AuditLogEntry,
  CategoryId,
  CategoryRule,
  Certificate,
  ClassMessage,
  CorrectionRequest,
  Family,
  FamilyChild,
  LeaderboardCategory,
  Message,
  Parent,
  PointEntry,
  Poll,
  PollAnswer,
  PollQuestion,
  SchoolClass,
  SchoolEvent,
  Student,
  Teacher,
  Timeframe,
  UserAccount,
  VoiceKind,
  Department,
  HomeworkCheck,
  RegisterDay,
  SubjectRule,
  TeachingJob,
  VoiceNote
} from '../src/types/pulse';
import { FEATURES, GROUPS, groupOf, offFor, switchedOff, type AccessRules, type Feature, type Group } from './access';
import { DEFAULT_SETTINGS, canSeeFamilyDetail, canSeeStudentDetail, designation, emptyCategoryScores, publicFamilyView, scopeActivities, scopeAuditLogs, scopeCorrections, scopeFamilies, scopeParents, scopeStudents, sectionHead, isClassStaff, seesWholeSchool, taughtClassNames, teacherInScope, viewerClassNames, viewerFamilyId, viewerSection, viewerStaffIds, withSectionClasses, type Viewer } from './privacy';
import { DEPARTMENTS, HOMEWORK_EXTRA_POINTS, isSenior, ruleSays, extraHomeworkLeft, homeworkClass, homeworkWeek, mayCheckHomework, takesSubject, weekOf } from './homework';
import { classTeam, type TeamMember } from './classbook';
import { classTeacherClasses, classesOfSection, findSubject, postSubjects, isSubjectOnly, jobLines, jobsOf, splitClasses, subjectFromText, subjectsIn, unsortedClasses, withAllClasses, type Jobs } from './teaching';
import { eventsForSections, isDay, viewerSections, type CalendarRow } from './calendar';
import { isMessageVisibleTo, isWaiting, mayApprove, maySeeClassMessage, notificationCounts, redactMessage, visibleMessagesFor } from './messages';
import { effectivePoints, evaluateAwardFlags, rankFamilies } from './points';
import { certificateLevel, certificateTerm, strongestArea, termAwards } from './certificates';
import { VOICE_KINDS, VOICE_POINTS, VOICE_POINTS_DAYS, pollIsOpen, readAnswers, voiceLabel } from './voice';
import { schoolDay } from './oversight';
import { attendanceTotal, attendanceWeek, markOf, registerDays, weekWords } from './register';
import { addOpeningBalances, scoreFamilies, scoringTermId } from './scoring';

// ------------------------------------------------------------
// State shape (the "database")
// ------------------------------------------------------------
export interface DbState {
  users: (UserAccount & { passwordHash?: string; mustChangePassword?: boolean })[];
  families: Family[];
  students: Student[];
  parents: Parent[];
  teachers: Teacher[];
  classes: SchoolClass[];
  activities: PointEntry[];
  messages: Message[];
  corrections: CorrectionRequest[];
  categoryRules: CategoryRule[];
  /** What the Super Admin switched off for whole groups */
  access: AccessRules;
  auditLogs: AuditLogEntry[];
  terms: AcademicTerm[];
  settings: AppSettings;
  calendar: SchoolEvent[];
  polls: Poll[];
  pollAnswers: PollAnswer[];
  voices: VoiceNote[];
  certificates: Certificate[];
  homework: HomeworkCheck[];
  registers: RegisterDay[];
  classMessages: ClassMessage[];
}

export type Actor = Viewer & { name: string };

export interface ActionResult<T = unknown> {
  ok: boolean;
  message: string;
  /** UI hint for how to show the message */
  tone?: 'success' | 'info' | 'warning';
  data?: T;
}

const ok = <T,>(message: string, data?: T, tone: ActionResult['tone'] = 'success'): ActionResult<T> => ({ ok: true, message, tone, data });
const fail = (message: string): ActionResult => ({ ok: false, message, tone: 'warning' });

const uid = (prefix: string) => `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));
const roleLabel = (u: Viewer) => designation(u);
/** Runs the section this class is in. */
const viewerSectionHas = (u: Viewer, className: string) => u.role === 'section_admin' && viewerClassNames(u).includes(className);
const staffIdOf = (u: Viewer) => u.linkedEntities?.teacherId || u.id;
/** The super admin. Section admins and leaders get their own, narrower permissions one by one. */
const isAdmin = (u: Viewer) => u.role === 'admin';
const isLeader = (u: Viewer) => u.role === 'admin' || u.role === 'section_admin' || u.role === 'executive';
/** How a leader's name appears on what they send: "Mrs. Bello (Head of Schools)". */
const signedName = (u: Actor) => (u.role === 'section_admin' || u.role === 'executive' ? `${u.name} (${roleLabel(u)})` : u.name);

// ------------------------------------------------------------
// Migration – makes databases created by older versions valid
// ------------------------------------------------------------
/** Took the place of PTA / consultation attendance. */
const OPEN_DAY = { name: 'Open Day Attendance', description: 'Attending the school’s Open Day', examples: ['Attended Open Day (+10 pts)'] };

export const migrateDb = (db: Partial<DbState> & Record<string, unknown>): DbState => {
  const d = db as DbState;
  d.users ||= [];
  d.families ||= [];
  d.students ||= [];
  d.parents ||= [];
  d.teachers ||= [];
  d.classes ||= [];
  d.activities ||= [];
  d.messages ||= [];
  d.corrections ||= [];
  d.categoryRules ||= [];
  d.auditLogs ||= [];
  d.calendar ||= [];
  d.polls ||= [];
  d.pollAnswers ||= [];
  d.voices ||= [];
  d.certificates ||= [];
  d.homework ||= [];
  d.registers ||= [];
  d.classMessages ||= [];
  d.access ||= {};
  d.settings = { ...DEFAULT_SETTINGS, ...(d.settings || {}) };
  if (!Array.isArray(d.terms) || d.terms.length === 0) {
    d.terms = [{ id: 'term-initial', name: 'Current Term', startedAt: new Date().toISOString(), status: 'active' }];
  } else if (!d.terms.some((t) => t.status === 'active')) {
    // all archived is a valid state (admin archived on purpose) – leave as is
  }
  d.users.forEach((u) => { if (!u.username) u.username = makeUsername(d, u.name, u.id); });
  d.families.forEach((f) => {
    f.children ||= [];
    f.categoryScores = { ...emptyCategoryScores(), ...(f.categoryScores || {}) };
    f.weeklyScore ||= 0;
    f.monthlyScore ||= 0;
    f.termlyScore ||= 0;
  });
  const openDay = d.categoryRules.find((r) => r.id === 'pta_meetings');
  if (openDay && /PTA|Consultation/i.test(openDay.name)) Object.assign(openDay, { name: OPEN_DAY.name, description: OPEN_DAY.description, examples: OPEN_DAY.examples });
  if (addOpeningBalances(d)) d.families = scoreFamilies(d);
  return d;
};

// ------------------------------------------------------------
// Helpers operating on the db
// ------------------------------------------------------------
const activeTermOf = (db: DbState) => db.terms.find((t) => t.status === 'active');

/** One line for the audit log. */
export const auditEntry = (actor: Actor, action: string, details: string, related?: { familyId?: string; studentId?: string }): AuditLogEntry => ({
  id: uid('aud'),
  timestamp: new Date().toISOString(),
  actorName: actor.name,
  actor: actor.name,
  actorId: actor.id,
  actorRole: roleLabel(actor),
  action,
  details,
  relatedFamilyId: related?.familyId,
  relatedStudentId: related?.studentId
});

const audit = (db: DbState, actor: Actor, action: string, details: string, related?: { familyId?: string; studentId?: string }) => {
  db.auditLogs.unshift(auditEntry(actor, action, details, related));
  // keep the stored log bounded
  if (db.auditLogs.length > 5000) db.auditLogs.length = 5000;
};

const denied = (db: DbState, actor: Actor, details: string, message: string): ActionResult => {
  audit(db, actor, 'SECURITY_PERMISSION_DENIED', details);
  return fail(message);
};

const visCtx = (db: DbState) => ({ families: db.families, students: db.students, classes: db.classes });

// ------------------------------------------------------------
// Awarding points
// ------------------------------------------------------------
export interface AwardArgs {
  familyId: string;
  studentId?: string;
  categoryId: CategoryId;
  title: string;
  description?: string;
  points: number;
  timeframe?: Timeframe;
  /** The subject it was earned in. Filled in by itself for a teacher of one subject. */
  subject?: string;
}

/** The classes whose students someone may award and give homework. Leaders who also teach have theirs too. */
const workingClasses = (actor: Actor) => [...viewerClassNames(actor), ...taughtClassNames(actor)];
const canAwardToStudent = (actor: Actor, s: Student) => isAdmin(actor) || workingClasses(actor).includes(s.className);
const canAwardToFamily = (actor: Actor, f: Family) =>
  isAdmin(actor) || f.children.some((c) => workingClasses(actor).includes(c.className));

const award = (db: DbState, actor: Actor, a: AwardArgs): ActionResult<{ activity: PointEntry }> => {
  if (!isClassStaff(actor) && !isAdmin(actor) && !taughtClassNames(actor).length) return denied(db, actor, `${actor.name} (${actor.role}) tried to award points.`, 'Only teachers and administrators can award points.') as ActionResult<{ activity: PointEntry }>;
  const term = activeTermOf(db);
  if (!term) return fail('There is no active term. Ask an administrator to start a new term.') as ActionResult<{ activity: PointEntry }>;
  const pts = Math.round(Number(a.points));
  if (!Number.isFinite(pts) || pts === 0) return fail('Please enter a valid number of points.') as ActionResult<{ activity: PointEntry }>;
  if (Math.abs(pts) > 500) return fail('That is too many points for one entry (maximum 500).') as ActionResult<{ activity: PointEntry }>;
  const title = String(a.title || '').trim();
  if (!title) return fail('Please add a short reason for the award.') as ActionResult<{ activity: PointEntry }>;

  const student = a.studentId ? db.students.find((s) => s.id === a.studentId) : undefined;
  if (a.studentId && !student) return fail('That student could not be found.') as ActionResult<{ activity: PointEntry }>;
  if (student && student.isActive === false) return fail(`${student.name} is marked inactive.`) as ActionResult<{ activity: PointEntry }>;
  const familyId = student ? student.familyId : a.familyId;
  const family = db.families.find((f) => f.id === familyId);
  if (!family) return fail('That family could not be found.') as ActionResult<{ activity: PointEntry }>;

  const allowed = student ? canAwardToStudent(actor, student) : canAwardToFamily(actor, family);
  if (!allowed) {
    return denied(
      db,
      actor,
      `Access Denied: ${actor.name} (${actor.role}) attempted to award points to ${student ? student.name : family.displayTitle}, outside their assigned classes.`,
      `You can only award points to students in your assigned classes (${workingClasses(actor).join(', ') || 'none yet'}).`
    ) as ActionResult<{ activity: PointEntry }>;
  }

  // the register belongs to the class teacher: with 15 subjects, one early morning must not count 15 times
  const jobs = jobsOf(actor);
  if (student && a.categoryId === 'attendance_punctuality' && !isAdmin(actor) && !viewerSectionHas(actor, student.className) && isSubjectOnly(jobs, student.className)) {
    return fail(`Punctuality and attendance in ${student.className} are recorded by the class teacher. You can award ${student.name.split(' ')[0]} for homework, projects, participation and behaviour.`) as ActionResult<{ activity: PointEntry }>;
  }
  // the register already gives the points for the day, so they are never given twice
  if (student && a.categoryId === 'attendance_punctuality' && pts > 0 && db.registers.some((r) => r.date === schoolDay() && markOf(r, student.id))) {
    return fail(`Today’s register already counts ${student.name.split(' ')[0]}’s attendance. To change it, open the register under My Classes.`) as ActionResult<{ activity: PointEntry }>;
  }
  const taught = student ? subjectsIn(jobs, student.className) : [];
  const subject = student && a.categoryId !== 'attendance_punctuality'
    ? findSubject(taught, String(a.subject || '')) || (taught.length === 1 && isSubjectOnly(jobs, student.className) ? taught[0] : undefined)
    : undefined;

  // homework itself is ticked and scored by the share done; extra praise is limited, so that a child
  // with 15 teachers cannot collect more of it than a child with one
  if (student && a.categoryId === 'assignments' && pts > 0) {
    const left = extraHomeworkLeft(db.activities, student.id);
    if (pts > left) return fail(`${student.name.split(' ')[0]} can get ${left ? `only ${left} more` : 'no more'} extra homework points this week (${HOMEWORK_EXTRA_POINTS} from all teachers together). Homework that was done is counted when it is ticked under My Classes.`) as ActionResult<{ activity: PointEntry }>;
  }

  const rule = db.categoryRules.find((r) => r.id === a.categoryId);
  const awarderId = staffIdOf(actor);
  const nowMs = Date.now();
  const flagReasons = evaluateAwardFlags({ points: pts, rule, studentId: student?.id, awarderId, nowMs, existing: db.activities, settings: db.settings });

  const activity: PointEntry = {
    id: uid('act'),
    familyId,
    studentId: student?.id,
    studentName: student?.name,
    awardedByTeacherId: awarderId,
    recordedByTeacher: actor.name,
    awardedByRole: isLeader(actor) ? 'admin' : 'teacher',
    categoryId: a.categoryId,
    categoryName: rule?.name || a.categoryId,
    categoryType: rule?.type || (student ? 'student' : 'parent'),
    title,
    ...(subject ? { subject } : {}),
    description: String(a.description || '').trim(),
    rawPoints: pts,
    timestamp: new Date(nowMs).toISOString(),
    timeframe: a.timeframe || 'weekly',
    status: 'approved',
    termId: term.id,
    ...(flagReasons.length ? { flagged: true, flagReasons } : {})
  };
  db.activities.unshift(activity);

  audit(db, actor, 'AWARD_POINTS', `Awarded +${pts} pts to ${family.displayTitle} (${student ? student.name : 'Parent Participation'}) in ${activity.categoryName}: ${title}`, { familyId, studentId: student?.id });
  if (flagReasons.length) audit(db, actor, 'FLAGGED_AWARD', `Award flagged for admin review: ${flagReasons.join('; ')}`, { familyId, studentId: student?.id });

  db.messages.unshift({
    id: uid('msg-auto'),
    sender: `PULSE (${actor.name})`,
    senderId: awarderId,
    senderRole: isLeader(actor) ? 'admin' : 'teacher',
    recipientFamilyId: familyId,
    recipientStudentId: student?.id,
    recipientName: family.displayTitle,
    targetAudience: 'family',
    title: `Points Awarded: ${pts > 0 ? '+' : ''}${pts} pts for ${student ? student.name : 'Parent Participation'}`,
    body: `${title}${activity.description ? `. ${activity.description}` : ''}${subject ? ` (${subject})` : ''}. Credited by ${actor.name} to your family Impact Score.`,
    priority: 'personal',
    channels: ['app'],
    sentAt: activity.timestamp,
    relatedStudentId: student?.id,
    relatedChildName: student?.name,
    isAutomated: true,
    automatedType: 'points_awarded'
  });
  return ok(`${pts > 0 ? '+' : ''}${pts} points recorded for ${student ? student.name : family.displayTitle}.`, { activity });
};

const batchAward = (db: DbState, actor: Actor, a: Omit<AwardArgs, 'familyId' | 'studentId'> & { studentIds: string[] }): ActionResult<{ done: number; skipped: number }> => {
  let done = 0;
  let skipped = 0;
  let first = '';
  for (const sid of a.studentIds || []) {
    const s = db.students.find((x) => x.id === sid);
    if (!s) {
      skipped++;
      continue;
    }
    const r = award(db, actor, { ...a, familyId: s.familyId, studentId: sid });
    if (r.ok) done++;
    else {
      skipped++;
      first ||= r.message;
    }
  }
  if (!done) return { ok: false, tone: 'warning', message: first || 'No points were awarded.', data: { done, skipped } };
  return ok(`+${a.points} pts awarded to ${done} student${done === 1 ? '' : 's'}${skipped ? ` (${skipped} skipped: outside your classes, inactive, or at this week’s limit)` : ''}.`, { done, skipped }, skipped ? 'info' : 'success');
};

// ------------------------------------------------------------
// Corrections
// ------------------------------------------------------------
const submitCorrection = (db: DbState, actor: Actor, a: { activityId: string; reason: string }): ActionResult => {
  const act = db.activities.find((x) => x.id === a.activityId);
  if (!act) return fail('That record could not be found.');
  const reason = String(a.reason || '').trim();
  if (!reason) return fail('Please tell us briefly why this record should be reviewed.');
  if (actor.role !== 'parent' || viewerFamilyId(actor) !== act.familyId) {
    return denied(db, actor, `Denied correction submission by ${actor.name} for "${act.title}" (family ${act.familyId}).`, 'Only registered parents of this family can request record corrections.');
  }
  if (act.status === 'under_review' || db.corrections.some((c) => c.activityId === act.id && c.status === 'pending')) {
    return ok('A correction request for this record is already with the school.', undefined, 'info');
  }
  const family = db.families.find((f) => f.id === act.familyId);
  db.corrections.unshift({
    id: uid('cor'),
    activityId: act.id,
    familyId: act.familyId,
    studentId: act.studentId,
    parentName: actor.name || family?.parentNames || 'Parent',
    studentName: act.studentName || 'Parent Entry',
    activityTitle: act.title,
    reason,
    status: 'pending',
    submittedAt: new Date().toISOString()
  });
  act.status = 'under_review';
  audit(db, actor, 'SUBMIT_CORRECTION', `Requested review for "${act.title}". Reason: "${reason}"`, { familyId: act.familyId, studentId: act.studentId });
  return ok('Correction submitted. School staff will review your request shortly.', undefined, 'info');
};

/** An award that belongs to the classes this person looks after. */
const awardInScope = (db: DbState, actor: Actor, e: PointEntry) => scopeActivities(actor, [e], db.students, db.families).length > 0;

const resolveCorrection = (db: DbState, actor: Actor, a: { correctionId: string; decision: 'resolved' | 'declined'; note: string; pointsDelta?: number }): ActionResult => {
  const c = db.corrections.find((x) => x.id === a.correctionId);
  if (!c) return fail('That request could not be found.');
  if (c.status !== 'pending') return fail('This request has already been resolved.');
  if (a.decision !== 'resolved' && a.decision !== 'declined') return fail('Choose whether to approve or decline.');
  const act = db.activities.find((x) => x.id === c.activityId);
  const isOwn = !!act && viewerStaffIds(actor).includes(act.awardedByTeacherId);
  const inMySection = actor.role === 'section_admin' && !!act && awardInScope(db, actor, act);
  if (!(isAdmin(actor) || inMySection || ((actor.role === 'teacher' || taughtClassNames(actor).length > 0) && isOwn))) {
    return denied(db, actor, `Unauthorized attempt by ${actor.name} to resolve a correction for "${c.activityTitle}".`, 'Teachers can only review corrections for their own awards. School administrators can resolve all requests.');
  }
  const note = String(a.note || '').trim();
  const delta = a.decision === 'resolved' ? Math.round(Number(a.pointsDelta) || 0) : 0;
  const now = new Date().toISOString();
  c.status = a.decision;
  c.resolutionNote = note;
  c.resolvedAt = now;
  c.resolvedBy = actor.name;
  c.resolvedById = actor.id;
  c.pointsDelta = delta;
  if (act) {
    act.status = a.decision === 'resolved' ? 'corrected' : 'approved';
    act.rawPoints += delta;
    act.correctionNote = note;
  }
  audit(db, actor, 'RESOLVE_CORRECTION', `Correction ${a.decision.toUpperCase()} for ${c.activityTitle}. Adjusted points: ${delta >= 0 ? '+' : ''}${delta}. Note: "${note}"`, { familyId: c.familyId, studentId: c.studentId });
  db.messages.unshift({
    id: uid('msg-res'),
    sender: actor.name,
    senderId: staffIdOf(actor),
    senderRole: isLeader(actor) ? 'admin' : 'teacher',
    recipientFamilyId: c.familyId,
    recipientName: c.parentName,
    targetAudience: 'family',
    title: `Correction request ${a.decision === 'resolved' ? 'approved' : 'reviewed'}: ${c.activityTitle}`,
    body: `Decision: ${a.decision === 'resolved' ? 'Record corrected' : 'Record kept as it was'}. Staff note: ${note || 'none'}.${delta !== 0 ? ` The award was changed by ${delta} points.` : ''}`,
    priority: 'personal',
    channels: ['app'],
    sentAt: now,
    isAutomated: true
  });
  return ok(a.decision === 'resolved' ? 'Correction approved.' : 'Correction declined.', undefined, a.decision === 'resolved' ? 'success' : 'info');
};

// ------------------------------------------------------------
// Admin oversight of points
// ------------------------------------------------------------
const overridePoints = (db: DbState, actor: Actor, a: { activityId: string; action: 'adjust' | 'void' | 'restore'; newPoints?: number; reason: string }): ActionResult => {
  const target = db.activities.find((x) => x.id === a.activityId);
  // Section admins act on their own section. The school's leaders may only reject an award.
  const allowed = isAdmin(actor) || (actor.role === 'section_admin' && !!target && awardInScope(db, actor, target)) || (actor.role === 'executive' && a.action === 'void');
  if (!allowed) return denied(db, actor, `Unauthorized attempt by ${actor.name} (${actor.role}) to override a point entry.`, actor.role === 'executive' ? 'You can reject an award, but only an administrator can change or restore one.' : 'Only School Administrators can override point entries.');
  const reason = String(a.reason || '').trim();
  if (reason.length < 5) return fail('A reason of at least 5 characters is required for every override.');
  const e = db.activities.find((x) => x.id === a.activityId);
  if (!e) return fail('That point entry could not be found.');
  const before = effectivePoints(e);
  let after = before;
  if (a.action === 'void') {
    if (e.status === 'voided') return fail('This entry is already voided.');
    after = 0;
  } else if (a.action === 'restore') {
    if (e.status !== 'voided') return fail('Only voided entries can be restored.');
    after = e.rawPoints;
  } else if (a.action === 'adjust') {
    if (e.status === 'voided') return fail('Restore this entry before adjusting its points.');
    const np = Math.round(Number(a.newPoints));
    if (!Number.isFinite(np) || Math.abs(np) > 500) return fail('Enter a valid number of points (up to 500).');
    after = np;
  } else return fail('Unknown override action.');

  const now = new Date().toISOString();
  e.overrideHistory = [...(e.overrideHistory || []), { at: now, byId: actor.id, byName: actor.name, reason, fromPoints: before, toPoints: after, action: a.action }];
  if (a.action === 'void') e.status = 'voided';
  else if (a.action === 'restore') e.status = 'corrected';
  else {
    e.rawPoints = after;
    e.status = 'corrected';
  }
  e.correctionNote = reason;
  if (e.flagged && !e.flagReviewedAt) {
    e.flagReviewedAt = now;
    e.flagReviewedBy = actor.name;
  }
  audit(db, actor, 'ADMIN_OVERRIDE_POINTS', `${a.action.toUpperCase()} on "${e.title}" (${e.studentName || 'Parent entry'}): ${before} → ${after} pts. Reason: "${reason}"`, { familyId: e.familyId, studentId: e.studentId });
  if (a.action === 'void' && actor.role !== 'admin' && e.awardedByRole !== 'automated') { // tell whoever gave it, privately
    db.messages.unshift({
      id: uid('msg-rej'), sender: signedName(actor), senderId: actor.id, senderRole: 'admin', targetAudience: 'staff', recipientStaffId: e.awardedByTeacherId, recipientName: e.recordedByTeacher,
      title: `Award not accepted: ${e.title}`, body: `The award of ${before} points to ${e.studentName || 'the family'} was not accepted. Reason: ${reason}`,
      priority: 'personal', channels: ['app'], sentAt: now, isAutomated: false
    });
  }
  const delta = after - before;
  return ok(`Entry updated (${delta >= 0 ? '+' : ''}${delta} points).`);
};

const reviewFlag = (db: DbState, actor: Actor, a: { activityId: string; note?: string }): ActionResult => {
  const e = db.activities.find((x) => x.id === a.activityId);
  if (!isAdmin(actor) && !(actor.role === 'section_admin' && !!e && awardInScope(db, actor, e))) return fail('Only School Administrators can review flagged awards.');
  if (!e || !e.flagged) return fail('That entry is not flagged.');
  e.flagReviewedAt = new Date().toISOString();
  e.flagReviewedBy = actor.name;
  audit(db, actor, 'REVIEW_FLAGGED_AWARD', `Reviewed flagged award "${e.title}" – kept as recorded.${a.note ? ` Note: "${a.note}"` : ''}`, { familyId: e.familyId, studentId: e.studentId });
  return ok('Marked as reviewed.');
};

// ------------------------------------------------------------
// Messages
// ------------------------------------------------------------
export interface SendArgs {
  targetAudience: Message['targetAudience'];
  targetFilter?: string;
  recipientFamilyId?: string;
  recipientStudentId?: string;
  recipientParentId?: string;
  recipientName?: string;
  title: string;
  body: string;
  priority?: Message['priority'];
  channels?: Message['channels'];
  requiresAcknowledgement?: boolean;
  pointsOnAcknowledge?: number;
  relatedStudentId?: string;
  relatedChildName?: string;
  /** With audience 'staff': one teacher (their account), or nobody for all teachers of targetFilter (a section) */
  recipientStaffId?: string;
}

const sendMessage = (db: DbState, actor: Actor, a: SendArgs): ActionResult<{ message: Message }> => {
  if (!isLeader(actor)) return denied(db, actor, `${actor.name} (${actor.role}) tried to send a message.`, actor.role === 'teacher' ? 'Teachers send assignments. A class teacher can also write to the parents of the class, and the school approves it first.' : 'Only the school office can send messages.') as ActionResult<{ message: Message }>;
  const title = String(a.title || '').trim();
  const body = String(a.body || '').trim();
  if (!title || !body) return fail('Please add a headline and some message content.') as ActionResult<{ message: Message }>;
  const audience = a.targetAudience;
  if (!['all', 'section', 'class', 'year', 'family', 'individual', 'student', 'staff'].includes(audience)) return fail('Choose who the message is for.') as ActionResult<{ message: Message }>;

  const teacher = audience === 'staff' && a.recipientStaffId ? db.users.find((u) => (u.id === a.recipientStaffId || u.linkedEntities?.teacherId === a.recipientStaffId) && u.role === 'teacher' && u.isActive !== false) : undefined;
  const teacherRecord = teacher && db.teachers.find((t) => t.id === teacher.linkedEntities?.teacherId);
  if (actor.role === 'section_admin') {
    const mine = viewerClassNames(actor);
    const section = viewerSection(actor);
    const family = (id?: string) => { const f = db.families.find((x) => x.id === id); return !!f && canSeeFamilyDetail(actor, f); };
    const allowed =
      audience === 'section' ? !!section && a.targetFilter === section
      : audience === 'class' ? !!a.targetFilter && mine.includes(a.targetFilter)
      : audience === 'year' ? db.classes.some((c) => c.yearGroup === a.targetFilter) && db.classes.filter((c) => c.yearGroup === a.targetFilter).every((c) => mine.includes(c.name))
      : audience === 'family' ? family(a.recipientFamilyId)
      : audience === 'student' ? db.students.some((s) => s.id === a.recipientStudentId && canSeeStudentDetail(actor, s))
      : audience === 'individual' ? family(db.parents.find((p) => p.id === a.recipientParentId)?.familyId)
      : audience === 'staff' ? (a.recipientStaffId ? !!teacherRecord && teacherInScope(actor, teacherRecord) : !!section && a.targetFilter === section)
      : false;
    if (!allowed) {
      return denied(db, actor, `Unauthorized message dispatch attempt by ${actor.name} to audience "${audience}${a.targetFilter ? `: ${a.targetFilter}` : ''}".`, `You can message the teachers, classes and families of the ${section || 'section you run'}, not other parts of the school.`) as ActionResult<{ message: Message }>;
    }
  }

  // Never report "delivered" for a class, year group or person that does not exist
  const exists =
    audience === 'class' ? db.classes.some((c) => c.name === a.targetFilter && !c.isArchived)
    : audience === 'year' ? db.students.some((s) => s.yearGroup === a.targetFilter && s.isActive !== false)
    : audience === 'family' ? db.families.some((f) => f.id === a.recipientFamilyId)
    : audience === 'student' ? db.students.some((s) => s.id === a.recipientStudentId)
    : audience === 'individual' ? db.parents.some((p) => p.id === a.recipientParentId)
    : audience === 'section' ? SECTIONS.some((x) => x === a.targetFilter)
    : audience === 'staff' ? (a.recipientStaffId ? !!teacher : !a.targetFilter || SECTIONS.some((x) => x === a.targetFilter))
    : true;
  if (!exists) return fail(audience === 'year' ? 'Choose a year group that has students in it.' : 'Choose who the message is for.') as ActionResult<{ message: Message }>;

  const needsAction = !!a.requiresAcknowledgement && audience !== 'student' && audience !== 'staff';
  const now = new Date().toISOString();
  const cls = audience === 'class' ? db.classes.find((c) => c.name === a.targetFilter) : undefined;
  const message: Message = {
    id: uid('msg'),
    sender: signedName(actor),
    senderId: actor.id,
    senderRole: isLeader(actor) ? 'admin' : 'teacher',
    recipientFamilyId: a.recipientFamilyId,
    recipientStudentId: a.recipientStudentId,
    recipientParentId: a.recipientParentId,
    recipientStaffId: teacher?.id,
    recipientName: teacher?.name || a.recipientName,
    targetAudience: audience,
    targetFilter: a.targetFilter,
    targetClassId: cls?.id,
    title,
    body,
    priority: a.priority || 'general',
    channels: a.channels?.includes('app') ? a.channels : ['app', ...(a.channels || [])],
    sentAt: now,
    requiresAcknowledgement: needsAction,
    pointsOnAcknowledge: needsAction ? clamp(Math.round(Number(a.pointsOnAcknowledge ?? 5)) || 5, 1, 10) : undefined,
    acknowledgements: [],
    readBy: { [actor.id]: now },
    relatedStudentId: a.relatedStudentId,
    relatedChildName: a.relatedChildName,
    isAutomated: false
  };
  db.messages.unshift(message);
  audit(db, actor, 'DISPATCH_MESSAGE', `Sent "${title}" to ${audience}${a.targetFilter ? ` (${a.targetFilter})` : ''}${needsAction ? ' – confirmation required' : ''}.`);
  return ok(needsAction ? 'Message sent. Families will be asked to confirm and earn points.' : 'Message delivered to the selected audience.', { message });
};

// ------------------------------------------------------------
// Class teachers write to parents; the school approves it first
// ------------------------------------------------------------
const headOfSchools = (u: UserAccount) => u.role === 'executive' && designation(u) === 'Head of Schools';

const writeToParents = (db: DbState, actor: Actor, a: { className: string; studentId?: string; title: string; body: string }): ActionResult<{ id: string }> => {
  type R = ActionResult<{ id: string }>;
  const className = String(a.className || '');
  if (actor.role !== 'teacher' || !classTeacherClasses(jobsOf(actor)).includes(className)) {
    return denied(db, actor, `${actor.name} (${actor.role}) tried to write to the parents of ${className || 'no class'}.`, 'Only the class teacher can write to the parents of a class. Please ask the class teacher to send it.') as R;
  }
  const cls = db.classes.find((c) => c.name === className && !c.isArchived);
  if (!cls) return fail('Please choose a class.') as R;
  const title = String(a.title || '').trim();
  const body = String(a.body || '').trim();
  if (!title || !body) return fail('Please write a title and a message.') as R;
  if (title.length > 120 || body.length > 2000) return fail('A title can have 120 characters and a message 2,000.') as R;
  const child = a.studentId ? db.students.find((s) => s.id === a.studentId && s.className === className && s.isActive !== false) : undefined;
  if (a.studentId && !child) return fail('Please choose a student of your class.') as R;
  const section = sectionOfClass(cls);
  const active = db.users.filter((u) => u.isActive !== false && !u.viewOnly);
  // without both of them it would wait for ever
  const missing = !active.some((u) => u.role === 'section_admin' && !!section && u.linkedEntities?.section === section) ? sectionHead(section) : !active.some(headOfSchools) ? 'Head of Schools' : '';
  if (missing || !section) return fail(`There is no ${missing} in PULSE yet to approve it. Please tell the school office.`) as R;
  const r: ClassMessage = {
    id: uid('cm'), className, section, studentId: child?.id, familyId: child?.familyId,
    to: child ? `The parents of ${child.name}` : `All parents of ${className}`,
    title, body, byId: actor.id, byName: actor.name, at: new Date().toISOString(), status: 'section', approvals: []
  };
  db.classMessages.unshift(r);
  audit(db, actor, 'WRITE_TO_PARENTS', `Asked to send "${title}" to: ${r.to}.`, { familyId: r.familyId, studentId: r.studentId });
  return ok(`Sent to the ${sectionHead(section)} for approval. Parents get it after the Head of Schools approves it too.`, { id: r.id });
};

const decideClassMessage = (db: DbState, actor: Actor, a: { id: string; approve: boolean; reason?: string }): ActionResult<{ id: string }> => {
  type R = ActionResult<{ id: string }>;
  const r = db.classMessages.find((x) => x.id === a.id);
  if (!r || !maySeeClassMessage(r, actor)) return fail('That message could not be found.') as R;
  if (!isWaiting(r)) return fail(r.status === 'sent' ? 'This message was already approved and sent.' : 'This message is no longer waiting for approval.') as R;
  if (!mayApprove(r, actor)) return denied(db, actor, `${actor.name} (${roleLabel(actor)}) tried to decide on a class teacher's message.`, `This message is waiting for the ${r.status === 'section' ? sectionHead(r.section) : 'Head of Schools'}.`) as R;
  const now = new Date().toISOString();
  const step = { by: actor.name, byId: actor.id, position: roleLabel(actor), at: now };
  const about = { familyId: r.familyId, studentId: r.studentId };
  if (a.approve !== true) {
    const reason = String(a.reason || '').trim().slice(0, 500);
    if (!reason) return fail('Please tell the teacher why.') as R;
    r.status = 'declined';
    r.declined = { ...step, reason };
    audit(db, actor, 'DECLINE_CLASS_MESSAGE', `Declined "${r.title}" by ${r.byName} to: ${r.to}.`, about);
    return ok(`Declined. ${r.byName} sees your reason, and nothing was sent to parents.`, { id: r.id }) as R;
  }
  const child = r.studentId ? db.students.find((s) => s.id === r.studentId) : undefined;
  if (r.studentId && (!child || child.isActive === false || child.className !== r.className)) return fail('This student is no longer in that class. Please decline the message.') as R;
  r.approvals = [...r.approvals, step];
  if (r.status === 'section') {
    r.status = 'head';
    audit(db, actor, 'APPROVE_CLASS_MESSAGE', `Approved "${r.title}" by ${r.byName} to: ${r.to}. It now waits for the Head of Schools.`, about);
    return ok('Approved. It now waits for the Head of Schools.', { id: r.id }) as R;
  }
  const cls = db.classes.find((c) => c.name === r.className);
  const message: Message = {
    id: uid('msg'), sender: `${r.byName} (Class teacher, ${r.className})`, senderId: r.byId, senderRole: 'teacher', fromClassTeacher: r.className,
    ...(child ? { targetAudience: 'family' as const, recipientFamilyId: child.familyId, recipientName: r.to, relatedStudentId: child.id, relatedChildName: child.name }
      : { targetAudience: 'class' as const, targetFilter: r.className, targetClassId: cls?.id, recipientName: r.to }),
    title: r.title, body: r.body, priority: child ? 'personal' : 'general', channels: ['app'], sentAt: now,
    readBy: Object.fromEntries(r.approvals.map((x) => [x.byId, now])), isAutomated: false
  };
  db.messages.unshift(message);
  r.status = 'sent';
  r.messageId = message.id;
  audit(db, actor, 'APPROVE_CLASS_MESSAGE', `Approved "${r.title}" by ${r.byName}. Sent to: ${r.to}.`, about);
  return ok(`Approved and sent. ${r.to} can read it now.`, { id: r.id }) as R;
};

const withdrawClassMessage = (db: DbState, actor: Actor, a: { id: string }): ActionResult => {
  const r = db.classMessages.find((x) => x.id === a.id && x.byId === actor.id);
  if (!r) return fail('That message could not be found.');
  if (!isWaiting(r)) return fail('This message is no longer waiting, so it cannot be taken back.');
  r.status = 'withdrawn';
  audit(db, actor, 'WITHDRAW_CLASS_MESSAGE', `Took back "${r.title}" before it was sent.`);
  return ok('Taken back. Nothing was sent to parents.');
};

/** Homework for one class. Parents get it in the app and, if they agreed to alerts, on WhatsApp. */
const sendAssignment = (db: DbState, actor: Actor, a: { className: string; subject?: string; title: string; details?: string; dueOn?: string }): ActionResult => {
  const className = String(a.className || '');
  if (!isAdmin(actor) && !workingClasses(actor).includes(className)) {
    return denied(db, actor, `${actor.name} (${actor.role}) tried to send an assignment to ${className || 'no class'}.`, 'You can send assignments only to the classes you teach.');
  }
  const cls = db.classes.find((c) => c.name === className && !c.isArchived);
  if (!cls) return fail('Please choose a class.');
  const title = String(a.title || '').trim().slice(0, 120);
  if (!title) return fail('Please say what the assignment is.');
  const details = String(a.details || '').trim().slice(0, 2000);
  const asked = String(a.subject || '').trim().slice(0, 60);
  // a subject teacher sets homework in their own subjects, and the class teacher in any
  const mine = isAdmin(actor) || viewerSectionHas(actor, className) ? 'any' : postSubjects(jobsOf(actor), className);
  if (mine !== 'any' && !mine.length) return fail(`You have no subject in ${className} yet. Please ask the school office to add it.`);
  if (mine !== 'any' && asked && !findSubject(mine, asked)) return fail(`In ${className} you teach ${mine.join(' and ')}. Please choose one of your own subjects.`);
  const subject = (mine === 'any' ? findSubject(db.settings.subjects, asked) || asked : findSubject(mine, asked) || (mine.length === 1 ? mine[0] : '')) || 'Assignment';
  const dueOn = String(a.dueOn || '').trim();
  if (dueOn && (!/^\d{4}-\d{2}-\d{2}$/.test(dueOn) || Number.isNaN(Date.parse(dueOn)))) return fail('Please choose a valid due date.');
  const notFor = db.students.filter((s) => s.className === cls.name && !takesSubject(s, subject, db.settings.subjectRules)).map((s) => s.id);
  const now = new Date().toISOString();
  const due = dueOn ? new Date(`${dueOn}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }) : '';
  db.messages.unshift({
    id: uid('msg-hw'), sender: signedName(actor), senderId: actor.id, senderRole: isLeader(actor) ? 'admin' : 'teacher',
    targetAudience: 'class', targetFilter: cls.name, targetClassId: cls.id,
    title: `${subject}: ${title}`, body: [details || title, due && `Due: ${due}.`].filter(Boolean).join('\n\n'),
    priority: 'general', channels: ['app', 'whatsapp'], sentAt: now, readBy: { [actor.id]: now }, isAutomated: false,
    assignment: { subject, className: cls.name, ...(dueOn ? { dueOn } : {}), ...(notFor.length ? { notFor } : {}) }
  });
  audit(db, actor, 'SEND_ASSIGNMENT', `Sent an assignment to ${cls.name}: ${subject}, "${title}".`);
  return ok(`Assignment sent to ${cls.name} and their parents.`);
};

// ------------------------------------------------------------
// Homework: ticked for a whole class, scored by the share done
// ------------------------------------------------------------
/** Works out one child's homework entry for one week again. Corrections made to it are kept. */
const refreshHomework = (db: DbState, checks: HomeworkCheck[], studentId: string, week: string, termId: string) => {
  const s = db.students.find((x) => x.id === studentId);
  if (!s) return;
  const id = `hw-${termId}-${week}-${studentId}`;
  const at = db.activities.findIndex((x) => x.id === id);
  const old = at >= 0 ? db.activities[at] : undefined;
  const homework = homeworkWeek(checks, studentId, week);
  const changedBy = old ? old.rawPoints - (old.homework?.base || 0) : 0;
  if (!homework.set && (!old || (old.status === 'approved' && !changedBy))) {
    if (old) db.activities.splice(at, 1);
    return;
  }
  const rule = db.categoryRules.find((r) => r.id === 'assignments');
  const from = new Date(`${week}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' });
  const names = (r: 'done' | 'missed') => [...new Set(homework.items.filter((i) => i.result === r).map((i) => i.subject))].join(', ');
  const next: PointEntry = {
    ...(old || {
      id, familyId: s.familyId, studentId: s.id, studentName: s.name, awardedByTeacherId: 'sys-homework', recordedByTeacher: 'Homework check', awardedByRole: 'automated' as const,
      categoryId: 'assignments' as const, categoryName: rule?.name || 'Homework', categoryType: 'student' as const, timeframe: 'weekly' as const, status: 'approved' as const, termId
    }),
    title: `Homework, week of ${from}: ${homework.done} of ${homework.set} done`,
    description: [names('done') && `Done: ${names('done')}.`, names('missed') && `Not done: ${names('missed')}.`, 'Counted by the share done, whatever the number of subjects.'].filter(Boolean).join(' '),
    rawPoints: Math.max(0, homework.base + changedBy),
    timestamp: homework.items.length ? homework.items[homework.items.length - 1].at : old!.timestamp,
    homework
  };
  if (old) db.activities[at] = next;
  else db.activities.unshift(next);
};

const mayCheck = (actor: Actor, className: string, subject: string) => isAdmin(actor) || viewerSectionHas(actor, className) || mayCheckHomework(actor, className, subject);

/** Everyone who takes the subject did the homework, except those named here. Give `id` to change an earlier check. */
const checkHomework = (db: DbState, actor: Actor, a: { id?: string; assignmentId?: string; className?: string; subject?: string; title?: string; missed?: string[]; excused?: string[] }): ActionResult<{ id: string }> => {
  type R = ActionResult<{ id: string }>;
  const term = activeTermOf(db);
  if (!term) return fail('There is no active term. Ask an administrator to start a new term.') as R;
  const sent = a.assignmentId ? db.messages.find((m) => m.id === a.assignmentId && m.assignment) : undefined;
  const old = db.homework.find((h) => (a.id ? h.id === a.id : !!sent && h.assignmentId === sent.id));
  if (a.id && !old) return fail('That homework could not be found.') as R;
  if (a.assignmentId && !sent && !old) return fail('That assignment could not be found.') as R;
  if (old && old.termId !== term.id) return fail('That homework belongs to an earlier term and can no longer be changed.') as R;
  const className = old?.className || sent?.assignment?.className || String(a.className || '');
  const asked = old?.subject || sent?.assignment?.subject || String(a.subject || '').trim().slice(0, 60);
  const subject = findSubject(db.settings.subjects, asked) || asked;
  if (!mayCheck(actor, className, subject)) return denied(db, actor, `${actor.name} (${actor.role}) tried to tick ${subject || 'homework'} in ${className || 'no class'}.`, 'You can tick homework only in the subjects and classes you teach.') as R;
  if (!old && !openClass(db, className)) return fail('Please choose a class.') as R;
  if (!subject) return fail('Please choose the subject.') as R;
  const title = old?.title || (sent ? sent.title.replace(`${asked}: `, '') : String(a.title || '').trim().slice(0, 120)) || 'Homework';
  const now = new Date().toISOString();
  if (!old && !sent && db.homework.some((h) => h.className === className && h.subject === subject && h.title.toLowerCase() === title.toLowerCase() && schoolDay(h.at) === schoolDay(now))) {
    return fail(`${subject} “${title}” was already ticked for ${className} today. Open it under “Ticked” to change it, or give this one another name.`) as R;
  }
  const ids = old ? [...old.done, ...old.missed, ...old.excused] : homeworkClass(db.students, className, subject, db.settings.subjectRules).map((s) => s.id);
  if (!ids.length) return fail(`${className} has no students who take ${subject} yet.`) as R;
  const excused = ids.filter((id) => (a.excused || []).includes(id));
  const missed = ids.filter((id) => (a.missed || []).includes(id) && !excused.includes(id));
  const done = ids.filter((id) => !missed.includes(id) && !excused.includes(id));
  const check: HomeworkCheck = {
    ...(old || { id: uid('hwk'), ...(sent ? { assignmentId: sent.id } : {}), className, subject, title, week: weekOf(now), termId: term.id, at: now, byId: staffIdOf(actor), byName: actor.name }),
    done, missed, excused
  };
  // checks from before the last term are no longer needed: the weekly entries keep the result
  const kept = new Set(db.terms.slice(-2).map((t) => t.id));
  db.homework = old ? db.homework.map((h) => (h === old ? check : h)) : [check, ...db.homework.filter((h) => kept.has(h.termId))];
  const week = db.homework.filter((h) => h.week === check.week && h.termId === check.termId);
  ids.forEach((id) => refreshHomework(db, week, id, check.week, check.termId));
  audit(db, actor, 'CHECK_HOMEWORK', `${old ? 'Changed' : 'Ticked'} ${subject} homework in ${className}, “${title}”: ${done.length} done, ${missed.length} not done, ${excused.length} absent.`);
  return ok(`Saved. ${done.length} of ${done.length + missed.length} did the ${subject} homework${excused.length ? `. ${excused.length} absent, not counted` : ''}.`, { id: check.id });
};

/** Takes back homework that was ticked by mistake. */
const removeHomework = (db: DbState, actor: Actor, a: { id: string }): ActionResult => {
  const h = db.homework.find((x) => x.id === a.id);
  if (!h) return fail('That homework could not be found.');
  if (!mayCheck(actor, h.className, h.subject)) return denied(db, actor, `${actor.name} (${actor.role}) tried to remove ${h.subject} homework in ${h.className}.`, 'You can change homework only in the subjects and classes you teach.');
  if (h.termId !== activeTermOf(db)?.id) return fail('That homework belongs to an earlier term and can no longer be changed.');
  db.homework = db.homework.filter((x) => x !== h);
  const week = db.homework.filter((x) => x.week === h.week && x.termId === h.termId);
  [...h.done, ...h.missed, ...h.excused].forEach((id) => refreshHomework(db, week, id, h.week, h.termId));
  audit(db, actor, 'REMOVE_HOMEWORK', `Removed ${h.subject} homework in ${h.className}, “${h.title}”.`);
  return ok(`Removed. ${h.subject} “${h.title}” no longer counts.`);
};

// ------------------------------------------------------------
// The daily register: marked by the class teacher, scored by PULSE
// ------------------------------------------------------------
/** Works out one child's attendance entry for one week again. Corrections made to it are kept. */
const refreshAttendance = (db: DbState, registers: RegisterDay[], studentId: string, week: string, termId: string) => {
  const s = db.students.find((x) => x.id === studentId);
  if (!s) return;
  const id = `reg-${termId}-${week}-${studentId}`;
  const at = db.activities.findIndex((x) => x.id === id);
  const old = at >= 0 ? db.activities[at] : undefined;
  const attendance = attendanceWeek(registers, studentId, week);
  const changedBy = old ? old.rawPoints - (old.attendance?.base || 0) : 0;
  if (!attendance.days.length && (!old || (old.status === 'approved' && !changedBy))) {
    if (old) db.activities.splice(at, 1);
    return;
  }
  const rule = db.categoryRules.find((r) => r.id === 'attendance_punctuality');
  const from = new Date(`${week}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' });
  const next: PointEntry = {
    ...(old || {
      id, familyId: s.familyId, studentId: s.id, studentName: s.name, awardedByTeacherId: 'sys-register', recordedByTeacher: 'Daily register', awardedByRole: 'automated' as const,
      categoryId: 'attendance_punctuality' as const, categoryName: rule?.name || 'Punctuality & Attendance', categoryType: 'student' as const, timeframe: 'weekly' as const, status: 'approved' as const, termId
    }),
    title: `Attendance, week of ${from}: ${weekWords(attendanceTotal([{ attendance } as PointEntry])) || 'no days marked'}`,
    description: 'Counted from the class register.',
    rawPoints: Math.max(0, attendance.base + changedBy),
    timestamp: attendance.days.map((d) => d.at).sort().pop() || old!.timestamp,
    attendance
  };
  if (old) db.activities[at] = next;
  else db.activities.unshift(next);
};

const mayTakeRegister = (actor: Actor, className: string) => isAdmin(actor) || viewerSectionHas(actor, className) || classTeacherClasses(jobsOf(actor)).includes(className);
const dayWords = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });

/** Everyone was in school on time, except those named here. Saving the same day again changes it. */
const takeRegister = (db: DbState, actor: Actor, a: { className: string; date?: string; late?: string[]; absent?: string[] }): ActionResult<{ id: string }> => {
  type R = ActionResult<{ id: string }>;
  const className = String(a.className || '');
  if (!mayTakeRegister(actor, className)) return denied(db, actor, `${actor.name} (${actor.role}) tried to take the register of ${className || 'no class'}.`, 'The register is taken by the class teacher, the head of the section or the school office.') as R;
  const term = activeTermOf(db);
  if (!term) return fail('There is no active term. Ask an administrator to start a new term.') as R;
  const cls = db.classes.find((c) => c.name === className && !c.isArchived);
  if (!cls) return fail('Please choose a class.') as R;
  const date = a.date === undefined ? schoolDay() : String(a.date);
  if (!registerDays(db.calendar, sectionOfClass(cls), term.startedAt).includes(date)) {
    return fail(/^\d{4}-\d\d-\d\d$/.test(date) && date <= schoolDay() ? 'That day cannot be marked. It is not a school day in this term, or it is more than two weeks ago.' : 'Please choose a school day up to today.') as R;
  }
  const old = db.registers.find((r) => r.className === className && r.date === date && r.termId === term.id);
  const was = old ? [...old.present, ...old.late, ...old.absent] : [];
  // someone who has left the class since keeps the mark of that day; someone who was marked elsewhere that day is not marked again
  const elsewhere = new Set(db.registers.filter((r) => r !== old && r.date === date).flatMap((r) => [...r.present, ...r.late, ...r.absent]));
  const now = db.students.filter((s) => s.className === className && s.isActive !== false && !elsewhere.has(s.id)).map((s) => s.id);
  const ids = [...new Set([...was, ...now])];
  if (!ids.length) return fail(`${className} has no students to mark.`) as R;
  const absent = ids.filter((id) => (a.absent || []).includes(id));
  const late = ids.filter((id) => (a.late || []).includes(id) && !absent.includes(id));
  const present = ids.filter((id) => !absent.includes(id) && !late.includes(id));
  const entry: RegisterDay = { ...(old || { id: uid('reg'), className, date, week: weekOf(`${date}T12:00:00Z`), termId: term.id, at: new Date().toISOString(), byId: staffIdOf(actor), byName: actor.name }), present, late, absent };
  const kept = new Set(db.terms.slice(-2).map((t) => t.id));
  db.registers = old ? db.registers.map((r) => (r === old ? entry : r)) : [entry, ...db.registers.filter((r) => kept.has(r.termId))];
  const week = db.registers.filter((r) => r.week === entry.week && r.termId === entry.termId);
  ids.forEach((id) => refreshAttendance(db, week, id, entry.week, entry.termId));
  const count = `${present.length} on time, ${late.length} late, ${absent.length} absent`;
  audit(db, actor, 'TAKE_REGISTER', `${old ? 'Changed' : 'Took'} the register of ${className} for ${dayWords(date)}: ${count}.`);
  return ok(`Register saved for ${dayWords(date)}: ${count}.`, { id: entry.id });
};

/** Takes back a register saved by mistake, with its points. */
const removeRegister = (db: DbState, actor: Actor, a: { id: string }): ActionResult => {
  const r = db.registers.find((x) => x.id === a.id);
  if (!r) return fail('That register could not be found.');
  if (!mayTakeRegister(actor, r.className)) return denied(db, actor, `${actor.name} (${actor.role}) tried to remove a register of ${r.className}.`, 'The register is changed by the class teacher, the head of the section or the school office.');
  if (r.termId !== activeTermOf(db)?.id) return fail('That register belongs to an earlier term and can no longer be changed.');
  db.registers = db.registers.filter((x) => x !== r);
  const week = db.registers.filter((x) => x.week === r.week && x.termId === r.termId);
  [...r.present, ...r.late, ...r.absent].forEach((id) => refreshAttendance(db, week, id, r.week, r.termId));
  audit(db, actor, 'REMOVE_REGISTER', `Removed the register of ${r.className} for ${dayWords(r.date)}.`);
  return ok(`Removed. The register for ${dayWords(r.date)} no longer counts.`);
};

/** For optional subjects: which students of a class do not take it. */
const setSubjectStudents = (db: DbState, actor: Actor, a: { className: string; subject: string; notTaking: string[] }): ActionResult => {
  const subject = findSubject(db.settings.subjects, String(a.subject || ''));
  const className = String(a.className || '');
  if (!subject) return fail('Please choose a subject from the school’s list.');
  if (!mayCheck(actor, className, subject)) return denied(db, actor, `${actor.name} (${actor.role}) tried to change who takes ${subject} in ${className || 'no class'}.`, 'You can change this only in the subjects and classes you teach.');
  const out = new Set((a.notTaking || []).map(String));
  const group = db.students.filter((s) => s.className === className && s.isActive !== false);
  if (group.length && group.every((s) => out.has(s.id))) return fail(`At least one student must take ${subject}.`);
  group.forEach((s) => { // only what differs from the subject's rule is kept, so a later change of department still counts
    const takes = !out.has(s.id);
    const usual = ruleSays(s, subject, db.settings.subjectRules);
    s.notTaking = [...(s.notTaking || []).filter((x) => x !== subject), ...(!takes && usual ? [subject] : [])];
    s.alsoTaking = [...(s.alsoTaking || []).filter((x) => x !== subject), ...(takes && !usual ? [subject] : [])];
  });
  const count = group.filter((s) => !out.has(s.id)).length;
  audit(db, actor, 'SET_SUBJECT_STUDENTS', `${count} of ${group.length} students in ${className} take ${subject}.`);
  return ok(`Saved. ${count} of ${group.length} students in ${className} take ${subject}.`);
};

/** Senior classes: Science, Arts or Commercial for each student. */
const setDepartments = (db: DbState, actor: Actor, a: { className: string; departments: Record<string, string> }): ActionResult => {
  const className = String(a.className || '');
  if (!isAdmin(actor) && !viewerSectionHas(actor, className) && !classTeacherClasses(jobsOf(actor)).includes(className)) {
    return denied(db, actor, `${actor.name} (${actor.role}) tried to change departments in ${className || 'no class'}.`, 'Departments are set by the class teacher, the head of the section or the school office.');
  }
  if (!isSenior(className)) return fail('Departments are for senior secondary classes, from Year 10.');
  const wanted = Object.entries(a.departments || {});
  if (wanted.some(([, d]) => d && !DEPARTMENTS.includes(d as Department))) return fail('Please choose Science, Arts or Commercial.');
  let count = 0;
  for (const [id, d] of wanted) {
    const s = db.students.find((x) => x.id === id && x.className === className);
    if (!s || (s.department || '') === d) continue;
    s.department = (d || undefined) as Department | undefined;
    count++;
  }
  audit(db, actor, 'SET_DEPARTMENTS', `Changed the department of ${count} ${count === 1 ? 'student' : 'students'} in ${className}.`);
  return ok(`Saved. ${count} ${count === 1 ? 'student' : 'students'} in ${className} updated.`);
};

/** Who takes a subject: everyone, some departments, or students chosen one by one. */
const setSubjectRule = (db: DbState, actor: Actor, a: { subject: string; rule: 'everyone' | SubjectRule }): ActionResult => {
  const d = requireAdmin(db, actor, 'change who takes a subject');
  if (d) return d;
  const subject = findSubject(db.settings.subjects, String(a.subject || ''));
  if (!subject) return fail('That subject is not on the list.');
  const { [subject]: _old, ...others } = db.settings.subjectRules;
  const picked = Array.isArray(a.rule) ? DEPARTMENTS.filter((x) => a.rule.includes(x)) : [];
  if (Array.isArray(a.rule) ? !picked.length : a.rule !== 'everyone' && a.rule !== 'chosen') return fail('Please choose at least one department.');
  db.settings = { ...db.settings, subjectRules: a.rule === 'everyone' ? others : { ...others, [subject]: a.rule === 'chosen' ? 'chosen' : picked } };
  const who = a.rule === 'everyone' ? 'everyone' : a.rule === 'chosen' ? 'only the students chosen for it' : `${picked.join(' and ')} in the senior classes, and everyone in the junior ones`;
  audit(db, actor, 'EDIT_SUBJECTS', `${subject} is now taken by ${who}.`);
  return ok(`${subject} is taken by ${who}.`);
};

const replyToMessage = (db: DbState, actor: Actor, a: { messageId: string; body: string }): ActionResult => {
  if (actor.role !== 'parent') return fail('Only parents can reply to school messages.');
  const original = db.messages.find((m) => m.id === a.messageId);
  if (!original || !isMessageVisibleTo(original, actor, visCtx(db))) return fail('That message could not be found.');
  const text = String(a.body || '').trim();
  if (!text) return fail('Please write a short reply first.');
  if (text.length > 2000) return fail('Replies can be up to 2,000 characters.');
  if (original.isAutomated || original.senderRole === 'system' || original.senderRole === 'parent') {
    return ok('This is an automated notice. Please message the school office instead.', undefined, 'info') as ActionResult;
  }
  const now = new Date().toISOString();
  db.messages.unshift({
    id: uid('msg-reply'),
    sender: actor.name,
    senderId: actor.id,
    senderRole: 'parent',
    senderFamilyId: viewerFamilyId(actor),
    recipientStaffId: original.senderId,
    replyToId: original.id,
    recipientName: original.sender,
    ...(original.fromClassTeacher ? { fromClassTeacher: original.fromClassTeacher } : {}),
    targetAudience: 'staff',
    title: `Re: ${original.title}`,
    body: text,
    priority: 'general',
    channels: ['app'],
    sentAt: now,
    readBy: { [actor.id]: now },
    isAutomated: false
  });
  audit(db, actor, 'REPLY_MESSAGE', `Replied to "${original.title}".`, { familyId: viewerFamilyId(actor) });
  return ok(`Reply sent to ${original.sender}.`);
};

const markRead = (db: DbState, actor: Actor, a: { messageId?: string }): ActionResult => {
  const now = new Date().toISOString();
  const targets = a.messageId ? db.messages.filter((m) => m.id === a.messageId) : visibleMessagesFor(db.messages, actor, visCtx(db));
  let n = 0;
  targets.forEach((m) => {
    if (!isMessageVisibleTo(m, actor, visCtx(db)) || m.readBy?.[actor.id]) return;
    m.readBy = { ...(m.readBy || {}), [actor.id]: now };
    n++;
  });
  return ok(n ? `${n} marked as read.` : 'Nothing to mark.', { count: n }, 'info');
};

/** A parent confirms a message: credits the family once, records who/when, writes the point entry. */
const acknowledge = (db: DbState, actor: Actor, a: { messageId: string }): ActionResult<{ points: number }> => {
  const msg = db.messages.find((m) => m.id === a.messageId);
  if (!msg) return fail('That message could not be found.') as ActionResult<{ points: number }>;
  const fid = viewerFamilyId(actor);
  if (actor.role !== 'parent' || !fid || !msg.requiresAcknowledgement || !isMessageVisibleTo(msg, actor, visCtx(db))) {
    return denied(db, actor, `Unauthorized confirmation attempt by ${actor.name} (${actor.role}) for "${msg.title}".`, 'Only a registered parent of the family this message was sent to can confirm it.') as ActionResult<{ points: number }>;
  }
  msg.acknowledgements ||= [];
  if (msg.acknowledgements.some((x) => x.familyId === fid)) return ok('Your family has already confirmed this message.', { points: 0 }, 'info');
  const family = db.families.find((f) => f.id === fid);
  if (!family) return fail('Your family record could not be found.') as ActionResult<{ points: number }>;

  const rule = db.categoryRules.find((r) => r.id === 'communication');
  const requested = Math.round(Number(msg.pointsOnAcknowledge ?? 5)) || 0;
  const points = clamp(requested, 0, Math.max(rule?.maxPointsPerEntry ?? 5, requested));
  const now = new Date().toISOString();
  msg.acknowledgements.push({ familyId: fid, byUserId: actor.id, byName: actor.name, at: now, pointsAwarded: points });
  msg.readBy = { ...(msg.readBy || {}), [actor.id]: now };

  if (points > 0) {
    db.activities.unshift({
      id: uid('act'),
      familyId: fid,
      awardedByTeacherId: 'sys-pulse',
      recordedByTeacher: 'PULSE Participation System',
      awardedByRole: 'automated',
      categoryId: 'communication',
      categoryName: rule?.name || 'Message Confirmation & Engagement',
      categoryType: 'parent',
      title: 'Parent Communication Response',
      description: `Confirmed school message: "${msg.title}" (confirmed by ${actor.name})`,
      rawPoints: points,
      timestamp: now,
      timeframe: 'weekly',
      status: 'approved',
      termId: activeTermOf(db)?.id
    });
  }
  audit(db, actor, 'ACKNOWLEDGE_MESSAGE', `Confirmed "${msg.title}". Credited +${points} participation points to ${family.displayTitle}.`, { familyId: fid });
  return ok(points ? `+${points} communication points earned. Thank you for staying connected!` : 'Thank you for confirming.', { points });
};

// ------------------------------------------------------------
// Rules, settings, terms
// ------------------------------------------------------------
const updateWeights = (db: DbState, actor: Actor, a: { weights?: Record<string, number>; reset?: boolean }): ActionResult => {
  if (!isAdmin(actor)) return denied(db, actor, `Unauthorized attempt by ${actor.name} (${actor.role}) to adjust point rules.`, 'Point rules and weights can only be changed by School Administrators.');
  if (a.reset) {
    db.categoryRules.forEach((r) => (r.currentWeight = r.defaultWeight));
    audit(db, actor, 'RESET_WEIGHTS', 'Restored the default 80% student / 20% parent weights.');
    return ok('Restored the default weights.', undefined, 'info');
  }
  const w = a.weights || {};
  for (const [, v] of Object.entries(w)) if (!Number.isFinite(Number(v)) || Number(v) < 0 || Number(v) > 100) return fail('Each weight must be a number between 0 and 100.');
  db.categoryRules.forEach((r) => {
    if (w[r.id] !== undefined) r.currentWeight = Number(w[r.id]);
  });
  audit(db, actor, 'UPDATE_WEIGHTS', `Updated category weights: ${JSON.stringify(w)}`);
  return ok('New weighting applied across all impact calculations.');
};

const updateSettings = (db: DbState, actor: Actor, a: { patch: Partial<AppSettings> }): ActionResult => {
  if (!isAdmin(actor)) return denied(db, actor, `${actor.name} (${actor.role}) tried to change settings.`, 'Only School Administrators can change system settings.');
  const next: AppSettings = { ...db.settings, ...(a.patch || {}) };
  next.subjectRules = db.settings.subjectRules;
  next.subjects = db.settings.subjects; // changed only through the list of subjects
  next.publicTopCount = clamp(Math.round(Number(next.publicTopCount)) || 3, 1, 10);
  next.flagThresholdPoints = clamp(Math.round(Number(next.flagThresholdPoints)) || 25, 5, 500);
  next.flagRapidAwardCount = clamp(Math.round(Number(next.flagRapidAwardCount)) || 3, 2, 20);
  next.showPublicLeaderboard = !!next.showPublicLeaderboard;
  next.showScoresOnPublicLeaderboard = !!next.showScoresOnPublicLeaderboard;
  next.showChildFirstNamesOnPublicLeaderboard = !!next.showChildFirstNamesOnPublicLeaderboard;
  next.eventNoticeDays = clamp(Math.round(Number(next.eventNoticeDays)) || 3, 1, 14);
  next.teacherReminders = !!next.teacherReminders;
  next.quietTeacherAlerts = !!next.quietTeacherAlerts;
  next.whatsappSummary = !!next.whatsappSummary;
  next.pollsOpen = !!next.pollsOpen;
  next.certificatesOpen = !!next.certificatesOpen;
  const term = activeTermOf(db);
  if (next.certificatesOpen && !term) return fail('There is no active term. Certificates for the last term can be requested already.');
  if (![next.morningTime, next.teacherReminderTime, next.dayEndTime].every((t) => /^([01]\d|2[0-3]):[0-5]\d$/.test(String(t)))) return fail('Please give each time as hours and minutes, for example 16:00.');
  // phones stay quiet from 9 pm to 6 am, so these must fall inside the day
  if (next.morningTime < '06:00' || next.dayEndTime > '20:30') return fail('Choose times between 6:00 am and 8:30 pm.');
  if (!(next.morningTime < next.teacherReminderTime && next.teacherReminderTime < next.dayEndTime)) return fail('The times must follow each other: morning reminders, then the teachers’ reminder, then the daily summary.');
  if (next.certificatesOpen && !db.settings.certificatesOpen) {
    const now = new Date().toISOString();
    db.messages.unshift({
      id: uid('msg-cert'), sender: 'The Seaside Schools', senderId: actor.id, senderRole: 'admin', targetAudience: 'all', automatedType: 'certificates',
      title: `Certificates for ${term!.name} are ready`, body: 'Open Certificates in PULSE to request yours, then save or print it.',
      priority: 'general', channels: ['app'], sentAt: now, readBy: { [actor.id]: now }, isAutomated: false
    });
  }
  db.settings = next;
  audit(db, actor, 'UPDATE_SETTINGS', `Changed system settings: ${Object.keys(a.patch || {}).join(', ')}.`);
  return ok('Settings saved.');
};

const standingsOf = (db: DbState) => rankFamilies(scoreFamilies(db), 'termly', 'overall').map((r) => ({ familyId: r.family.id, displayTitle: r.family.displayTitle, score: r.score, rank: r.rank }));

const startTerm = (db: DbState, actor: Actor, a: { name: string; carryForwardPercent: number }): ActionResult => {
  if (!isAdmin(actor)) return denied(db, actor, `${actor.name} tried to start a term.`, 'Only School Administrators can manage terms.');
  const name = String(a.name || '').trim();
  if (!name) return fail('Please name the new term (for example “Term 2 2027”).');
  if (db.terms.some((t) => t.name.toLowerCase() === name.toLowerCase())) return fail('A term with that name already exists.');
  const pct = clamp(Math.round(Number(a.carryForwardPercent)) || 0, 0, 100);
  const now = new Date().toISOString();
  const standings = standingsOf(db);
  const finished = scoreFamilies(db); // the term's final scores
  const ending = scoringTermId(db.terms);
  db.activities.forEach((x) => { if (!x.termId) x.termId = ending; });
  db.terms = [
    ...db.terms.map((t) => (t.status === 'active' ? { ...t, status: 'archived' as const, endedAt: now, standings } : t)),
    { id: uid('term'), name, startedAt: now, status: 'active' as const, carryForwardPercent: pct }
  ];
  db.settings = { ...db.settings, certificatesOpen: false }; // the term that just ended now has its certificates
  db.families = finished.map((f) => ({
    ...f,
    previousTermScore: f.termlyScore,
    carried: {
      total: (f.termlyScore * pct) / 100,
      categories: Object.fromEntries(Object.entries(f.categoryScores).map(([k, v]) => [k, (v * pct) / 100]))
    }
  }));
  audit(db, actor, 'START_TERM', `Archived the previous term with final standings and started "${name}" (carry-forward ${pct}%).`);
  return ok(`“${name}” has started. Previous standings were archived.`);
};

const archiveTerm = (db: DbState, actor: Actor): ActionResult => {
  if (!isAdmin(actor)) return denied(db, actor, `${actor.name} tried to archive a term.`, 'Only School Administrators can manage terms.');
  const t = activeTermOf(db);
  if (!t) return fail('There is no active term to archive.');
  t.status = 'archived';
  t.endedAt = new Date().toISOString();
  t.standings = standingsOf(db);
  audit(db, actor, 'ARCHIVE_TERM', `Archived "${t.name}". Awards are paused until a new term starts.`);
  return ok(`“${t.name}” archived. Start a new term to resume awarding points.`);
};

// ------------------------------------------------------------
// Audit of sensitive views (staff only, once per 10 minutes per record)
// ------------------------------------------------------------
const logView = (db: DbState, actor: Actor, a: { kind: 'family' | 'student'; id: string; label?: string }): ActionResult => {
  if (!seesWholeSchool(actor) && !isClassStaff(actor)) return ok('', undefined, 'info');
  const action = a.kind === 'family' ? 'VIEW_FAMILY_RECORD' : 'VIEW_STUDENT_RECORD';
  const tenMin = Date.now() - 10 * 60 * 1000;
  const related = a.kind === 'family' ? { familyId: a.id } : { studentId: a.id };
  // access check: teachers can only "view" records they are allowed to see
  if (isClassStaff(actor)) {
    const fam = a.kind === 'family' ? db.families.find((f) => f.id === a.id) : undefined;
    const stu = a.kind === 'student' ? db.students.find((s) => s.id === a.id) : undefined;
    if ((fam && !canSeeFamilyDetail(actor, fam)) || (stu && !canSeeStudentDetail(actor, stu)) || (!fam && !stu)) return fail('That record is not available to you.');
  }
  const recent = db.auditLogs.some(
    (l) => l.actorId === actor.id && l.action === action && (a.kind === 'family' ? l.relatedFamilyId === a.id : l.relatedStudentId === a.id) && new Date(l.timestamp).getTime() > tenMin
  );
  if (!recent) audit(db, actor, action, `Viewed ${a.kind} record: ${String(a.label || a.id).slice(0, 120)}`, related);
  return ok('', undefined, 'info');
};

// ------------------------------------------------------------
// Admin: people, families, classes
// ------------------------------------------------------------
const requireAdmin = (db: DbState, actor: Actor, what: string): ActionResult | null =>
  isAdmin(actor) ? null : denied(db, actor, `Unauthorized attempt by ${actor.name} (${actor.role}) to ${what}.`, 'Only School Administrators can do this.');

/** The super admin, or the section's own admin when the person or class concerned is in their section. */
const requireSection = (db: DbState, actor: Actor, what: string, inSection: boolean): ActionResult | null =>
  isAdmin(actor) || (actor.role === 'section_admin' && inSection) ? null
    : denied(db, actor, `Unauthorized attempt by ${actor.name} (${actor.role}) to ${what}.`, actor.role === 'section_admin' ? 'That is outside your section. The super admin can do this.' : 'Only School Administrators can do this.');

/** Teachers, parents and students of the section. Never other administrators or leaders. */
export const accountInSection = (db: DbState, actor: Viewer, u: UserAccount | undefined): boolean => {
  if (!u || actor.role !== 'section_admin') return false;
  if (u.role === 'teacher') { const t = db.teachers.find((x) => x.id === u.linkedEntities?.teacherId); return !!t && teacherInScope(actor, t); }
  if (u.role === 'student') return db.students.some((s) => s.id === u.linkedEntities?.studentId && canSeeStudentDetail(actor, s));
  if (u.role === 'parent') return db.families.some((f) => f.id === u.linkedEntities?.familyId && canSeeFamilyDetail(actor, f));
  return false;
};

const hasParentLogin = (db: DbState, familyId: string) => db.users.some((u) => u.role === 'parent' && u.isActive !== false && u.linkedEntities?.familyId === familyId);

/** A family named after a surname with two or more children has to be checked by the office before parents are linked to it. */
export const needsFamilyReview = (f: Family) => !!f.autoFromSurname && !f.reviewed && f.children.length >= 2;

const syncParentUsers = (db: DbState, familyId: string) => {
  const fam = db.families.find((f) => f.id === familyId);
  if (!fam) return;
  db.users.forEach((u) => {
    if (u.role === 'parent' && u.linkedEntities?.familyId === familyId) u.linkedEntities = { ...u.linkedEntities, children: fam.children };
  });
};

const toChild = (s: Student): FamilyChild => ({ id: s.id, name: s.name, yearGroup: s.yearGroup, className: s.className, classId: s.classId });

const addStudent = (db: DbState, actor: Actor, a: { name: string; yearGroup?: string; className: string; familyId: string }): ActionResult => {
  const d = requireAdmin(db, actor, 'add a student');
  if (d) return d;
  const name = String(a.name || '').trim();
  const cls = db.classes.find((c) => c.name === a.className && !c.isArchived);
  const fam = db.families.find((f) => f.id === a.familyId);
  if (!name) return fail('Please enter the student’s name.');
  if (!cls) return fail('Please choose an active class.');
  if (!fam) return fail('Please choose the student’s family.');
  if (db.students.some((s) => s.name.toLowerCase() === name.toLowerCase() && s.className === cls.name)) return fail(`${name} is already in ${cls.name}.`);
  const student: Student = { id: uid('stu'), name, familyId: fam.id, className: cls.name, classId: cls.id, yearGroup: String(a.yearGroup || '').trim() || cls.yearGroup, isActive: true };
  db.students.push(student);
  fam.children.push(toChild(student));
  cls.studentIds.push(student.id);
  syncParentUsers(db, fam.id);
  audit(db, actor, 'ADD_STUDENT', `Added student ${name} to ${cls.name} (${fam.displayTitle}).`, { familyId: fam.id, studentId: student.id });
  return ok(`${name} added to ${cls.name}.`);
};

const updateStudent = (db: DbState, actor: Actor, a: { id: string; name?: string; yearGroup?: string; className?: string }): ActionResult => {
  const s = db.students.find((x) => x.id === a.id);
  const mine = viewerClassNames(actor);
  const d = requireSection(db, actor, 'edit a student', !!s && mine.includes(s.className) && (!a.className || mine.includes(a.className)));
  if (d) return d;
  if (!s) return fail('Student not found.');
  const name = String(a.name ?? s.name).trim();
  if (!name) return fail('The student’s name cannot be empty.');
  const cls = a.className ? db.classes.find((c) => c.name === a.className && !c.isArchived) : db.classes.find((c) => c.name === s.className);
  if (a.className && !cls) return fail('Please choose an active class.');
  const oldClass = s.className;
  s.name = name;
  s.yearGroup = String(a.yearGroup ?? s.yearGroup).trim();
  if (cls) {
    s.className = cls.name;
    s.classId = cls.id;
  }
  const fam = db.families.find((f) => f.id === s.familyId);
  if (fam) fam.children = fam.children.map((c) => (c.id === s.id ? toChild(s) : c));
  if (cls && cls.name !== oldClass) db.classes.forEach((c) => (c.studentIds = c.id === cls.id ? Array.from(new Set([...c.studentIds, s.id])) : c.studentIds.filter((x) => x !== s.id)));
  syncParentUsers(db, s.familyId);
  audit(db, actor, 'EDIT_STUDENT', `Updated student record for ${name}.`, { familyId: s.familyId, studentId: s.id });
  return ok('Student updated.');
};

const setStudentActive = (db: DbState, actor: Actor, a: { id: string; active: boolean }): ActionResult => {
  const s = db.students.find((x) => x.id === a.id);
  const d = requireSection(db, actor, 'change a student status', !!s && viewerClassNames(actor).includes(s.className));
  if (d) return d;
  if (!s) return fail('Student not found.');
  s.isActive = !!a.active;
  audit(db, actor, a.active ? 'ACTIVATE_STUDENT' : 'DEACTIVATE_STUDENT', `${a.active ? 'Reactivated' : 'Deactivated'} ${s.name}. History is kept.`, { familyId: s.familyId, studentId: s.id });
  return ok(`${s.name} ${a.active ? 'reactivated' : 'deactivated – their history is kept'}.`);
};

const addFamily = (db: DbState, actor: Actor, a: { displayTitle: string; parentNames?: string }): ActionResult<{ familyId: string }> => {
  const d = requireAdmin(db, actor, 'add a family');
  if (d) return d as ActionResult<{ familyId: string }>;
  const title = String(a.displayTitle || '').trim();
  if (!title) return fail('Please give the family a display name (for example “The Okoro Family”).') as ActionResult<{ familyId: string }>;
  if (db.families.some((f) => f.displayTitle.toLowerCase() === title.toLowerCase())) return fail('A family with that name already exists.') as ActionResult<{ familyId: string }>;
  const fam: Family = { id: uid('fam'), displayTitle: title, parentNames: String(a.parentNames || '').trim(), children: [], weeklyScore: 0, monthlyScore: 0, termlyScore: 0, categoryScores: emptyCategoryScores() };
  db.families.push(fam);
  audit(db, actor, 'ADD_FAMILY', `Created family ${title}.`, { familyId: fam.id });
  return ok(`${title} created.`, { familyId: fam.id });
};

/** "Ngozi & Emeka Okoro" from the parents linked to a family, for families without names typed in by the office. */
export const linkedParentNames = (db: Pick<DbState, 'parents'>, familyId: string): string => {
  const names = db.parents.filter((p) => p.familyId === familyId && p.isActive !== false).map((p) => p.name.trim().split(/\s+/));
  const surname = names[0]?.[names[0].length - 1];
  const shared = names.length > 1 && names.every((n) => n.length > 1 && n[n.length - 1] === surname);
  return shared ? `${names.map((n) => n.slice(0, -1).join(' ')).join(' & ')} ${surname}` : names.map((n) => n.join(' ')).join(' & ');
};

const updateFamily = (db: DbState, actor: Actor, a: { id: string; displayTitle?: string; parentNames?: string }): ActionResult => {
  const d = requireAdmin(db, actor, 'edit a family');
  if (d) return d;
  const f = db.families.find((x) => x.id === a.id);
  if (!f) return fail('Family not found.');
  const title = String(a.displayTitle ?? f.displayTitle).trim();
  if (!title) return fail('The family name cannot be empty.');
  f.displayTitle = title;
  const typed = String(a.parentNames ?? f.parentNames).trim();
  f.parentNames = typed === linkedParentNames(db, f.id) ? '' : typed; // keep following the linked parents unless the office chose other words
  audit(db, actor, 'EDIT_FAMILY', `Updated family details for ${title}.`, { familyId: f.id });
  return ok('Family updated.');
};

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Accounts for people without email get a placeholder address that can never receive mail. */
export const isPlaceholderEmail = (e: string | undefined) => !!e && (e.endsWith('@phone.pulse.invalid') || e.endsWith('@users.pulse.invalid'));

/** Usernames: 3-30 characters, lower-case letters, digits, dot, dash, underscore. Never contain @. */
export const USERNAME_RE = /^[a-z0-9][a-z0-9._-]{2,29}$/;

const plain = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** first.last from a name, with a number added when someone already has it. */
export const makeUsername = (db: { users: UserAccount[] }, name: string, ignoreUserId?: string): string => {
  const parts = plain(name).split(' ').filter(Boolean);
  let base = parts.length > 1 ? `${parts[0]}.${parts[parts.length - 1]}` : parts[0] || 'user';
  base = base.slice(0, 24);
  if (base.length < 3) base = `${base}user`.slice(0, 8);
  const taken = new Set(db.users.filter((u) => u.id !== ignoreUserId).map((u) => (u.username || '').toLowerCase()));
  if (!taken.has(base)) return base;
  for (let n = 2; ; n++) {
    const c = `${base}${n}`;
    if (!taken.has(c)) return c;
  }
};

const createUser = (db: DbState, u: Omit<UserAccount, 'id'>): UserAccount | string => {
  let email = u.email.trim().toLowerCase();
  const username = makeUsername(db, u.name);
  if (!email && u.phone) email = `p${u.phone.replace(/\D/g, '')}@phone.pulse.invalid`;
  if (!email) email = `${username}@users.pulse.invalid`;
  if (!EMAIL_RE.test(email)) return 'Please enter a valid email address.';
  if (u.phone && db.users.some((x) => x.isActive !== false && x.phone === u.phone)) return 'That phone number is already used by another account.';
  if (db.users.some((x) => x.email.toLowerCase() === email)) return 'An account with this email already exists.';
  const user = {
    ...u,
    id: uid(`user-${u.role}`),
    email,
    username,
    isActive: true,
    mustChangePassword: true,
    avatarInitials: u.name.trim().split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase()
  } as UserAccount;
  db.users.push(user);
  return user;
};

const addParent = (db: DbState, actor: Actor, a: { name: string; email?: string; phone?: string; whatsappConsent?: boolean; familyId: string; createAccount?: boolean }): ActionResult<{ newUserIds: string[] }> => {
  const d = requireAdmin(db, actor, 'add a parent');
  if (d) return d as ActionResult<{ newUserIds: string[] }>;
  const name = String(a.name || '').trim();
  const fam = db.families.find((f) => f.id === a.familyId);
  if (!name) return fail('Please enter the parent’s name.') as ActionResult<{ newUserIds: string[] }>;
  if (!fam) return fail('Please choose a family to link this parent to.') as ActionResult<{ newUserIds: string[] }>;
  const phone = a.phone ? normalizePhone(a.phone) : null;
  if (a.phone && !phone) return fail('That phone number does not look right. Example: 0803 123 4567.') as ActionResult<{ newUserIds: string[] }>;
  const parent: Parent = { id: uid('par'), name, familyId: fam.id, email: String(a.email || '').trim() || undefined, phone: phone || undefined, isActive: true };
  const newUserIds: string[] = [];
  if (a.createAccount) {
    const r = createUser(db, {
      name, email: String(a.email || ''), role: 'parent',
      linkedEntities: { familyId: fam.id, parentId: parent.id, children: fam.children },
      ...(phone ? { phone, whatsappOptIn: !!a.whatsappConsent, whatsappOptInSource: a.whatsappConsent ? ('office' as const) : undefined } : {})
    });
    if (typeof r === 'string') return fail(r) as ActionResult<{ newUserIds: string[] }>;
    newUserIds.push(r.id);
  }
  db.parents.push(parent);
  audit(db, actor, 'ADD_PARENT', `Added parent ${name} to ${fam.displayTitle}${a.createAccount ? ' with a login' : ''}.`, { familyId: fam.id });
  return ok(`${name} linked to ${fam.displayTitle}${a.createAccount ? ' and given a login' : ''}.`, { newUserIds });
};

/** Office sets a person's phone number and records whether they agreed to WhatsApp alerts. */
const setContact = (db: DbState, actor: Actor, a: { userId: string; phone?: string; whatsappConsent?: boolean }): ActionResult => {
  const user = db.users.find((u) => u.id === a.userId);
  const d = requireSection(db, actor, 'change a phone number', accountInSection(db, actor, user));
  if (d) return d;
  if (!user) return fail('Account not found.');
  const raw = String(a.phone ?? '').trim();
  const phone = raw ? normalizePhone(raw) : null;
  if (raw && !phone) return fail('That phone number does not look right. Example: 0803 123 4567.');
  if (phone && db.users.some((x) => x.id !== user.id && x.isActive !== false && x.phone === phone)) return fail('That phone number is already used by another account.');
  const changed = (user.phone || '') !== (phone || '');
  user.phone = phone || undefined;
  if (changed) user.phoneVerifiedAt = undefined;
  if (!phone) { user.whatsappOptIn = false; user.whatsappOptInSource = undefined; }
  else if (a.whatsappConsent !== undefined) {
    user.whatsappOptIn = !!a.whatsappConsent;
    user.whatsappOptInSource = a.whatsappConsent ? 'office' : undefined;
  }
  const lp = user.linkedEntities?.parentId ? db.parents.find((p) => p.id === user.linkedEntities.parentId) : undefined;
  if (lp) lp.phone = phone || undefined;
  audit(db, actor, 'SET_CONTACT', `${phone ? 'Saved' : 'Removed'} the phone number for ${user.name}${phone && a.whatsappConsent ? ' (WhatsApp consent recorded by the office)' : ''}.`, {});
  return ok(phone ? `Phone number saved for ${user.name}.` : `Phone number removed for ${user.name}.`);
};

/**
 * Office reset for someone who forgot their password. The old password stops working at once and the
 * API issues a one-time temporary password (shown to the administrator once); the person must choose a new one.
 */
const resetPassword = (db: DbState, actor: Actor, a: { userId: string }): ActionResult => {
  const user = db.users.find((u) => u.id === a.userId);
  const d = requireSection(db, actor, 'reset a password', accountInSection(db, actor, user));
  if (d) return d;
  if (!user) return fail('Account not found.');
  if (user.id === actor.id) return fail('To change your own password, use Change password in your account menu.');
  if (user.isActive === false) return fail('This account is deactivated. Reactivate it first.');
  (user as { passwordHash?: string }).passwordHash = undefined;
  user.mustChangePassword = true;
  audit(db, actor, 'RESET_PASSWORD', `Reset the password for ${user.name} (${user.role}).`, {});
  return ok(`Password reset for ${user.name}. Give them the temporary password shown next.`);
};

/** A person turns their own WhatsApp alerts on or off. */
// ------------------------------------------------------------
// School calendar
// ------------------------------------------------------------
const mayEditEvent = (actor: Actor, section?: string) => isAdmin(actor) || (actor.role === 'section_admin' && !!section && section === viewerSection(actor));

/** Checks one calendar entry and gives it back tidied, or says what is wrong. */
const readEvent = (a: Partial<CalendarRow>): CalendarRow | string => {
  const text = (v: unknown, max: number) => String(v ?? '').trim().replace(/\s+/g, ' ').slice(0, max) || undefined;
  const title = text(a.title, 100);
  if (!title) return 'Please give the activity a name.';
  if (!isDay(a.startsOn)) return 'Please choose the date.';
  if (a.endsOn && !isDay(a.endsOn)) return 'Please choose a valid last day.';
  if (a.endsOn && a.endsOn < a.startsOn) return 'The last day cannot be before the first day.';
  if (a.section && !SECTIONS.some((s) => s === a.section)) return 'Choose a section of the school.';
  return { title, startsOn: a.startsOn, endsOn: a.endsOn && a.endsOn !== a.startsOn ? a.endsOn : undefined, time: text(a.time, 30), section: a.section || undefined, noSchool: a.noSchool ? true : undefined, quiet: typeof a.quiet === 'boolean' ? a.quiet : undefined, note: text(a.note, 400) };
};
const eventDenied = (db: DbState, actor: Actor) =>
  denied(db, actor, `${actor.name} (${actor.role}) tried to change the school calendar.`, actor.role === 'section_admin' ? 'You can change the activities of your own section. The super admin looks after the rest.' : 'Only the school’s administrators can change the calendar.');

const saveEvent = (db: DbState, actor: Actor, a: Partial<CalendarRow> & { id?: string }): ActionResult => {
  const old = a.id ? db.calendar.find((e) => e.id === a.id) : undefined;
  if (!mayEditEvent(actor, a.section) || (old && !mayEditEvent(actor, old.section))) return eventDenied(db, actor);
  if (a.id && !old) return fail('That activity is no longer on the calendar.');
  const e = readEvent(a);
  if (typeof e === 'string') return fail(e);
  if (!old && db.calendar.length >= 1000) return fail('The calendar is full. Remove some old activities first.');
  if (old) {
    const moved = old.startsOn !== e.startsOn || old.section !== e.section;
    db.calendar = db.calendar.map((x) => (x === old ? { ...e, id: old.id, reminded: moved ? undefined : old.reminded } : x)); // a new date is announced again
  } else db.calendar = [...db.calendar, { ...e, id: uid('ev') }];
  audit(db, actor, old ? 'UPDATE_EVENT' : 'ADD_EVENT', `${old ? 'Changed' : 'Added'} “${e.title}” (${e.startsOn}${e.endsOn ? ` to ${e.endsOn}` : ''}) ${old ? 'on' : 'to'} the calendar.`);
  return ok(old ? 'Activity saved.' : `${e.title} is on the calendar.`);
};

const deleteEvent = (db: DbState, actor: Actor, a: { id: string }): ActionResult => {
  const e = db.calendar.find((x) => x.id === a.id);
  if (!e) return fail('That activity is no longer on the calendar.');
  if (!mayEditEvent(actor, e.section)) return eventDenied(db, actor);
  db.calendar = db.calendar.filter((x) => x !== e);
  audit(db, actor, 'DELETE_EVENT', `Removed “${e.title}” (${e.startsOn}) from the calendar.`);
  return ok(`${e.title} was removed from the calendar.`);
};

const importEvents = (db: DbState, actor: Actor, a: { events: Partial<CalendarRow>[]; replace?: boolean }): ActionResult => {
  const rows = Array.isArray(a.events) ? a.events : [];
  if (!rows.length) return fail('There are no activities to add.');
  if (rows.length > 1000) return fail('That is too many activities (1,000 at most).');
  if (!rows.every((r) => mayEditEvent(actor, r?.section))) return eventDenied(db, actor);
  const section = rows[0].section || undefined;
  if (a.replace && !rows.every((r) => (r.section || undefined) === section)) return fail('Only a list for one section, or for the whole school, can take the place of an earlier one.');
  const key = (e: Partial<CalendarRow>) => `${e.startsOn}|${e.section || ''}|${String(e.title).trim().replace(/\s+/g, ' ').toLowerCase()}`;
  const old = new Map(db.calendar.map((e) => [key(e), e]));
  const known = new Set<string>();
  const kept = new Map<string, SchoolEvent>();
  const fresh: SchoolEvent[] = [];
  let skipped = 0;
  for (const r of rows) {
    const e = readEvent(r);
    if (typeof e === 'string') return fail(`${r.title || 'One activity'}: ${e}`);
    const k = key(e);
    if (known.has(k)) { skipped++; continue; }
    known.add(k);
    const had = old.get(k);
    if (!had) { fresh.push({ ...e, id: uid('ev') }); continue; }
    skipped++;
    kept.set(had.id, { ...had, ...e, quiet: e.quiet ?? had.quiet });
  }
  let next = db.calendar;
  let removed = 0;
  if (a.replace) {
    // The new list stands for its own dates: from its first day to its last. Other terms stay.
    const days = [...kept.values(), ...fresh].map((e) => e.startsOn).sort();
    const [first, last] = [days[0], days[days.length - 1]];
    next = next.flatMap((e) => {
      const same = kept.get(e.id);
      if (same) return [same];
      return (e.section || undefined) === section && e.startsOn >= first && e.startsOn <= last ? [] : [e];
    });
    removed = db.calendar.length - next.length;
  }
  if (next.length + fresh.length > 1000) return fail('The calendar would hold more than 1,000 activities. Remove some old ones first.');
  db.calendar = [...next, ...fresh];
  const where = section && rows.every((r) => r.section === section) ? ` for the ${section}` : '';
  if (fresh.length || removed) audit(db, actor, 'IMPORT_EVENTS', `Added ${fresh.length} activities to the calendar${where}${removed ? ` and removed ${removed} of the earlier list` : ''}.`);
  return ok(`${fresh.length} ${fresh.length === 1 ? 'activity' : 'activities'} added${skipped ? `, ${skipped} already there` : ''}${removed ? `, ${removed} of the earlier list removed` : ''}.`, undefined, fresh.length ? 'success' : 'info');
};

// ------------------------------------------------------------
// Have Your Say: polls, suggestions and complaints from parents
// ------------------------------------------------------------
const mayRunPoll = mayEditEvent; // the super admin everywhere, a section admin in their section
const pollDenied = (db: DbState, actor: Actor) =>
  denied(db, actor, `${actor.name} (${actor.role}) tried to change a parents’ poll.`, actor.role === 'section_admin' ? 'You can prepare polls for the parents of your own section.' : 'Only the school’s administrators can prepare polls.');

const readQuestions = (raw: unknown): PollQuestion[] | string => {
  const list = Array.isArray(raw) ? raw : [];
  if (!list.length) return 'Please add at least one question.';
  if (list.length > 15) return 'A poll can have up to 15 questions.';
  const out: PollQuestion[] = [];
  for (const [i, q] of list.entries()) {
    const text = String(q?.text ?? '').trim().slice(0, 300);
    if (!text) return `Please write question ${i + 1}.`;
    if (!['choice', 'many', 'rating', 'text'].includes(q.kind)) return `Choose how question ${i + 1} is answered.`;
    const options = (Array.isArray(q.options) ? q.options : []).map((o: unknown) => String(o ?? '').trim().slice(0, 120)).filter(Boolean);
    const choosing = q.kind === 'choice' || q.kind === 'many';
    if (choosing && options.length < 2) return `Question ${i + 1} needs at least two answers to choose from.`;
    if (choosing && (options.length > 12 || new Set(options.map((o: string) => o.toLowerCase())).size !== options.length)) return `Question ${i + 1}: use up to 12 different answers.`;
    out.push({ id: `q${i + 1}`, kind: q.kind, text, ...(choosing ? { options } : {}), ...(q.optional ? { optional: true } : {}) });
  }
  return out;
};

const savePoll = (db: DbState, actor: Actor, a: Partial<Poll>): ActionResult<{ id: string }> => {
  type R = ActionResult<{ id: string }>;
  const old = a.id ? db.polls.find((p) => p.id === a.id) : undefined;
  if (!mayRunPoll(actor, a.section || undefined) || (old && !mayRunPoll(actor, old.section))) return pollDenied(db, actor) as R;
  if (a.id && !old) return fail('That poll no longer exists.') as R;
  const title = String(a.title || '').trim().slice(0, 120);
  if (!title) return fail('Please give the poll a title.') as R;
  if (a.section && !SECTIONS.some((s) => s === a.section)) return fail('Choose a section of the school.') as R;
  if (a.closesOn && !isDay(a.closesOn)) return fail('Please choose a valid last day.') as R;
  if (a.closesOn && a.closesOn < schoolDay() && a.closesOn !== old?.closesOn) return fail('The last day has already passed.') as R;
  const words = { title, intro: String(a.intro || '').trim().slice(0, 1000) || undefined, closesOn: a.closesOn || undefined, whatsapp: a.whatsapp ? true : undefined };
  if (old && db.pollAnswers.some((x) => x.pollId === old.id)) { // answers belong to the questions they were given to
    db.polls = db.polls.map((p) => (p === old ? { ...old, ...words } : p));
    audit(db, actor, 'UPDATE_POLL', `Changed the poll “${title}”.`);
    return ok('Saved. The questions stay as they are, because parents have already answered.', { id: old.id }, 'info');
  }
  const questions = readQuestions(a.questions);
  if (typeof questions === 'string') return fail(questions) as R;
  if (!old && db.polls.length >= 200) return fail('There are too many polls. Remove some old ones first.') as R;
  const rest = { ...words, section: a.section || undefined, questions, points: clamp(Math.round(Number(a.points ?? 5)) || 0, 1, 20) };
  const poll: Poll = old ? { ...old, ...rest } : { ...rest, id: uid('poll'), status: 'draft', createdAt: new Date().toISOString(), createdBy: actor.name };
  db.polls = old ? db.polls.map((p) => (p === old ? poll : p)) : [poll, ...db.polls];
  audit(db, actor, old ? 'UPDATE_POLL' : 'ADD_POLL', `${old ? 'Changed' : 'Prepared'} the poll “${title}”.`);
  return ok(old ? 'Poll saved.' : 'Poll saved. Parents see it once you open it.', { id: poll.id });
};

const setPollStatus = (db: DbState, actor: Actor, a: { id: string; open: boolean }): ActionResult => {
  const p = db.polls.find((x) => x.id === a.id);
  if (!p) return fail('That poll no longer exists.');
  if (!mayRunPoll(actor, p.section)) return pollDenied(db, actor);
  if (a.open && !db.settings.pollsOpen) return fail(isAdmin(actor) ? 'Turn on “Have Your Say” first, so that parents can see the poll.' : '“Have Your Say” is switched off for the whole school. Please ask the super admin to turn it on.');
  const now = new Date().toISOString();
  const passed = !!p.closesOn && p.closesOn < schoolDay();
  const next: Poll = { ...p, status: a.open ? 'open' : 'closed', closesOn: a.open && passed ? undefined : p.closesOn, announcedAt: p.announcedAt || (a.open ? now : undefined) };
  db.polls = db.polls.map((x) => (x === p ? next : x));
  if (a.open && !p.announcedAt) {
    db.messages.unshift({
      id: uid('msg-poll'), sender: signedName(actor), senderId: actor.id, senderRole: 'admin', targetAudience: p.section ? 'section' : 'all', targetFilter: p.section, automatedType: 'poll',
      title: `Your opinion, please: ${p.title}`, body: `${p.intro ? `${p.intro}\n\n` : ''}Open Have Your Say in PULSE to answer${next.closesOn ? ` by ${new Date(`${next.closesOn}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })}` : ''}. Your family earns ${p.points} ${p.points === 1 ? 'point' : 'points'}.`,
      priority: 'general', channels: p.whatsapp ? ['app', 'whatsapp'] : ['app'], sentAt: now, readBy: { [actor.id]: now }, isAutomated: false
    });
  }
  audit(db, actor, a.open ? 'OPEN_POLL' : 'CLOSE_POLL', `${a.open ? 'Opened' : 'Closed'} the poll “${p.title}”.`);
  return ok(a.open ? (p.announcedAt ? 'The poll is open again.' : 'The poll is open and parents have been told.') : 'The poll is closed. The answers are kept.');
};

const deletePoll = (db: DbState, actor: Actor, a: { id: string }): ActionResult => {
  const p = db.polls.find((x) => x.id === a.id);
  if (!p) return fail('That poll no longer exists.');
  if (!mayRunPoll(actor, p.section)) return pollDenied(db, actor);
  const n = db.pollAnswers.filter((x) => x.pollId === p.id).length;
  db.polls = db.polls.filter((x) => x !== p);
  if (n) db.pollAnswers = db.pollAnswers.filter((x) => x.pollId !== p.id);
  audit(db, actor, 'DELETE_POLL', `Removed the poll “${p.title}” with ${n} ${n === 1 ? 'answer' : 'answers'}.`);
  return ok('The poll was removed. Points already earned stay.');
};

/** The parent taking part and their family, or why they cannot. */
const voiceParent = (db: DbState, actor: Actor): Family | ActionResult => {
  if (actor.role !== 'parent') return denied(db, actor, `${actor.name} (${actor.role}) tried to use the parents’ section.`, 'This section is for parents.');
  if (!db.settings.pollsOpen) return fail('This section is closed at the moment.');
  return db.families.find((f) => f.id === viewerFamilyId(actor)) || fail('Your account is not linked to a family yet. Please ask the school office.');
};

const thankFamily = (db: DbState, family: Family, points: number, title: string, description: string) => {
  const rule = db.categoryRules.find((r) => r.id === 'communication');
  db.activities.unshift({
    id: uid('act'), familyId: family.id, awardedByTeacherId: 'sys-voice', recordedByTeacher: 'PULSE Participation System', awardedByRole: 'automated',
    categoryId: 'communication', categoryName: rule?.name || 'Message Confirmation & Engagement', categoryType: 'parent',
    title, description, rawPoints: points, timestamp: new Date().toISOString(), timeframe: 'weekly', status: 'approved', termId: activeTermOf(db)?.id
  });
};

const answerPoll = (db: DbState, actor: Actor, a: { pollId: string; answers: unknown }): ActionResult<{ points: number }> => {
  type R = ActionResult<{ points: number }>;
  const family = voiceParent(db, actor);
  if ('ok' in family) return family as R;
  const p = db.polls.find((x) => x.id === a.pollId);
  if (!p || p.status === 'draft' || !eventsForSections([p as never], viewerSections(actor, db)).length) return fail('That poll could not be found.') as R;
  if (!pollIsOpen(p, db.settings)) return fail('This poll has closed. Thank you for your interest.') as R;
  if (db.pollAnswers.some((x) => x.pollId === p.id && x.userId === actor.id)) return ok('You have already answered this poll. Thank you.', { points: 0 }, 'info');
  const answers = readAnswers(p.questions, a.answers);
  if (typeof answers === 'string') return fail(answers) as R;
  // both parents may answer; the family earns the points once
  const points = db.pollAnswers.some((x) => x.pollId === p.id && x.familyId === family.id) ? 0 : p.points;
  db.pollAnswers.unshift({ id: uid('ans'), pollId: p.id, userId: actor.id, familyId: family.id, byName: actor.name, familyName: family.displayTitle, at: new Date().toISOString(), answers });
  if (points) thankFamily(db, family, points, 'Shared an opinion', `Answered the school’s poll: ${p.title}`);
  audit(db, actor, 'ANSWER_POLL', `Answered the poll “${p.title}”.`, { familyId: family.id });
  return ok(points ? `Thank you! Your family earned ${points} ${points === 1 ? 'point' : 'points'}.` : 'Thank you for your answers.', { points });
};

const sendVoice = (db: DbState, actor: Actor, a: { kind: VoiceKind; text: string; studentId?: string }): ActionResult<{ id: string; points: number }> => {
  type R = ActionResult<{ id: string; points: number }>;
  const family = voiceParent(db, actor);
  if ('ok' in family) return family as R;
  if (!VOICE_KINDS.some((k) => k.id === a.kind)) return fail('Please choose what you want to send.') as R;
  const text = String(a.text || '').trim();
  if (text.length < 10) return fail('Please write a little more, so that the school understands you.') as R;
  if (text.length > 3000) return fail('Please keep it to 3,000 characters.') as R;
  const child = a.studentId ? db.students.find((s) => s.id === a.studentId && s.familyId === family.id) : undefined;
  if (a.studentId && !child) return fail('Please choose one of your own children.') as R;
  const nowMs = Date.now();
  const since = (days: number) => new Date(nowMs - days * 86400000).toISOString();
  if (db.voices.filter((v) => v.userId === actor.id && v.at > since(1)).length >= 5) return fail('You have sent five messages today. Please continue tomorrow, or call the school if it is urgent.') as R;
  const points = db.voices.some((v) => v.familyId === family.id && v.at > since(VOICE_POINTS_DAYS)) ? 0 : VOICE_POINTS;
  const section = child ? sectionOfClass(db.classes.find((c) => c.name === child.className) || { name: child.className }) : undefined;
  const note: VoiceNote = { id: uid('voice'), kind: a.kind, text, at: new Date(nowMs).toISOString(), userId: actor.id, familyId: family.id, byName: actor.name, familyName: family.displayTitle, studentId: child?.id, studentName: child?.name, section, status: 'new' };
  db.voices.unshift(note);
  if (points) thankFamily(db, family, points, 'Wrote to the school', 'Shared a thought with the school through Have Your Say');
  audit(db, actor, 'SEND_VOICE', `Sent a ${a.kind} to the school.`, { familyId: family.id });
  return ok(`Thank you. Your ${a.kind} has reached the school.${points ? ` Your family earned ${points} points.` : ''}`, { id: note.id, points });
};

/** Who may read what a parent wrote: the whole-school leaders, and the section's admin when it is about a child there. */
const maySeeVoice = (user: Viewer, v: VoiceNote) => seesWholeSchool(user) || (user.role === 'section_admin' && !!v.section && v.section === viewerSection(user));
export const voiceReaders = (db: Pick<DbState, 'users'>, v: VoiceNote) => db.users.filter((u) => u.isActive !== false && maySeeVoice(u, v));

const answerVoice = (db: DbState, actor: Actor, a: { id: string; reply?: string; reopen?: boolean }): ActionResult => {
  const v = db.voices.find((x) => x.id === a.id);
  if (!v || !maySeeVoice(actor, v)) return denied(db, actor, `${actor.name} (${actor.role}) tried to handle a parent’s message.`, 'That message could not be found.');
  if (actor.role === 'executive') return fail('An administrator replies to parents here. You can write to the family from Messages.');
  if (a.reopen) {
    db.voices = db.voices.map((x) => (x === v ? { ...v, status: 'new' as const } : x));
    return ok('Marked as new again.', undefined, 'info');
  }
  const reply = String(a.reply || '').trim().slice(0, 2000);
  const now = new Date().toISOString();
  db.voices = db.voices.map((x) => (x === v ? { ...v, status: 'handled' as const, reply: reply || v.reply, handledBy: signedName(actor), handledAt: now } : x));
  if (reply) { // only to the parent who wrote, not to the rest of the family
    db.messages.unshift({
      id: uid('msg-voice'), sender: signedName(actor), senderId: actor.id, senderRole: 'admin', targetAudience: 'individual', recipientParentId: v.userId, recipientName: v.byName,
      title: `Reply to your ${v.kind}`, body: reply, priority: 'personal', channels: ['app'], sentAt: now, readBy: { [actor.id]: now }, isAutomated: false
    });
  }
  audit(db, actor, 'HANDLE_VOICE', `${reply ? 'Replied to' : 'Handled'} a ${voiceLabel(v.kind).toLowerCase()} from ${v.byName}.`, { familyId: v.familyId });
  return ok(reply ? `Your reply was sent to ${v.byName}.` : 'Marked as handled.');
};

// ------------------------------------------------------------
// Certificates
// ------------------------------------------------------------
/** Issued at once from the term's records. Asking again gives the same certificate with the latest records. */
const requestCertificate = (db: DbState, actor: Actor, a: { for: 'student' | 'family'; id: string }): ActionResult<{ id: string }> => {
  type R = ActionResult<{ id: string }>;
  const office = isAdmin(actor) || actor.role === 'section_admin';
  const student = a.for === 'student' ? db.students.find((s) => s.id === a.id) : undefined;
  const family = db.families.find((f) => f.id === (student ? student.familyId : a.for === 'family' ? a.id : ''));
  const allowed = student ? (office || actor.role === 'parent' || actor.role === 'student') && canSeeStudentDetail(actor, student) : (office || actor.role === 'parent') && !!family && canSeeFamilyDetail(actor, family);
  if (!allowed) return denied(db, actor, `${actor.name} (${actor.role}) asked for a certificate outside their reach.`, 'You can request certificates for yourself and your own family.') as R;
  if (!family) return fail('That family could not be found.') as R;
  const term = certificateTerm(db.terms, db.settings);
  if (!term) return fail('Certificates open at the end of the term.') as R;
  const old = db.certificates.find((c) => c.termId === term.id && c.for === a.for && (student ? c.studentId === student.id : c.familyId === family.id));
  const best = strongestArea(termAwards(db.activities, term, db.terms).filter((x) => (student ? x.studentId === student.id : x.familyId === family.id)));
  const level = certificateLevel(best?.points || 0);
  const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const cert: Certificate = {
    id: old?.id || uid('cert'), code: old?.code || `TSS-${Array.from({ length: 6 }, () => letters[Math.floor(Math.random() * letters.length)]).join('')}`,
    termId: term.id, termName: term.name, for: a.for, familyId: family.id, studentId: student?.id,
    name: student ? student.name : family.displayTitle, className: student?.className,
    areaId: best?.areaId, level, points: best?.points || 0, issuedAt: new Date().toISOString(), requestedBy: old?.requestedBy || actor.name,
    signer: db.users.find((u) => u.role === 'executive' && u.title === 'Head of Schools' && u.isActive !== false)?.name
  };
  db.certificates = old ? db.certificates.map((c) => (c === old ? cert : c)) : [cert, ...db.certificates];
  audit(db, actor, old ? 'UPDATE_CERTIFICATE' : 'ISSUE_CERTIFICATE', `${old ? 'Updated' : 'Issued'} certificate ${cert.code} for ${cert.name} (${term.name}).`, { familyId: family.id, studentId: student?.id });
  return ok(old ? 'The certificate has the latest records.' : `The certificate for ${cert.name} is ready.`, { id: cert.id });
};

const setNotificationPrefs = (db: DbState, actor: Actor, a: { whatsapp?: boolean; awardAlerts?: 'now' | 'day_end' }): ActionResult => {
  const user = db.users.find((u) => u.id === actor.id);
  if (!user) return fail('Account not found.');
  if (a.awardAlerts !== undefined) {
    if (user.role !== 'parent') return fail('This choice is for parents.');
    user.awardAlerts = a.awardAlerts === 'day_end' ? 'day_end' : 'now';
    audit(db, actor, 'CHANGE_ALERTS', `Chose to hear about awards ${user.awardAlerts === 'now' ? 'straight away' : 'at the end of the day'}.`);
    return ok(user.awardAlerts === 'now' ? 'You will hear about each award straight away, and get the daily summary.' : 'You will get one summary at the end of the school day.');
  }
  if (!user.phone) return fail('There is no phone number on your account yet. Please ask the school office to add it.');
  user.whatsappOptIn = !!a.whatsapp;
  user.whatsappOptInSource = a.whatsapp ? 'self' : undefined;
  audit(db, actor, 'CHANGE_ALERTS', `Turned WhatsApp alerts ${a.whatsapp ? 'on' : 'off'}.`);
  return ok(a.whatsapp ? 'WhatsApp alerts are on.' : 'WhatsApp alerts are off. You will still see everything in the app.');
};

const linkParent = (db: DbState, actor: Actor, a: { parentId: string; familyId: string }): ActionResult => {
  const d = requireAdmin(db, actor, 'link a parent');
  if (d) return d;
  const p = db.parents.find((x) => x.id === a.parentId);
  const fam = db.families.find((f) => f.id === a.familyId);
  if (!p || !fam) return fail('Parent or family not found.');
  p.familyId = fam.id;
  db.users.forEach((u) => {
    if (u.role === 'parent' && (u.linkedEntities?.parentId === p.id || (!!p.email && u.email.toLowerCase() === p.email.toLowerCase()))) {
      u.linkedEntities = { ...u.linkedEntities, familyId: fam.id, parentId: p.id, children: fam.children };
    }
  });
  audit(db, actor, 'LINK_PARENT', `Linked ${p.name} to ${fam.displayTitle}.`, { familyId: fam.id });
  return ok(`${p.name} is now linked to ${fam.displayTitle}.`);
};

/** Saves someone's jobs on the teacher record, the classes and the account together. */
const setTeacherJobs = (db: DbState, teacherId: string, jobs: Jobs & { assignedClasses: string[] }) => {
  const t = db.teachers.find((x) => x.id === teacherId);
  if (!t) return;
  const { assignedClasses, classTeacherOf, teaching } = jobs;
  Object.assign(t, { assignedClasses, classTeacherOf, teaching });
  db.classes.forEach((c) => {
    c.teacherIds = assignedClasses.includes(c.name) ? Array.from(new Set([...c.teacherIds, teacherId])) : c.teacherIds.filter((id) => id !== teacherId);
  });
  db.users.forEach((u) => {
    if (u.linkedEntities?.teacherId !== teacherId) return;
    if (u.role === 'teacher') u.linkedEntities = { ...u.linkedEntities, assignedClasses, classTeacherOf, teaching };
    else if (isLeader(u)) u.linkedEntities = { ...u.linkedEntities, taughtClasses: assignedClasses, classTeacherOf, teaching };
  });
};

const openClass = (db: DbState, name: string) => db.classes.some((k) => k.name === name && !k.isArchived);
const jobsText = (j: Jobs) => jobLines(j).join('; ') || 'no classes';

/** Reads jobs sent by the browser, keeping only real classes and subjects on the school's list. */
const readJobs = (db: DbState, a: { classTeacherOf?: unknown; teaching?: unknown; otherClasses?: unknown }): Required<Jobs> | string => {
  const names = (v: unknown) => (Array.isArray(v) ? v : []).map(String).filter((c) => openClass(db, c));
  const teaching: TeachingJob[] = [];
  for (const t of Array.isArray(a.teaching) ? (a.teaching as Partial<TeachingJob>[]) : []) {
    const subject = findSubject(db.settings.subjects, String(t?.subject || ''));
    if (!subject) return `“${String(t?.subject || '')}” is not on the school’s list of subjects.`;
    if (openClass(db, String(t?.className))) teaching.push({ subject, className: String(t.className) });
  }
  return withAllClasses(names(a.classTeacherOf), teaching, names(a.otherClasses));
};

/** A school leader who also teaches has a teacher record of their own, tied to their login. */
const teacherRecordFor = (db: DbState, leader: UserAccount): Teacher => {
  const known = db.teachers.find((x) => x.id === leader.linkedEntities?.teacherId);
  if (known) return known;
  const t: Teacher = { id: uid('teach'), name: leader.name, email: leader.email, assignedClasses: [], leaderUserId: leader.id, isActive: true };
  db.teachers.push(t);
  leader.linkedEntities = { ...leader.linkedEntities, teacherId: t.id };
  return t;
};

const SUBJECTS_MAX = 80;
interface JobArgs { classTeacherOf?: string[]; teaching?: TeachingJob[] }

const addTeacher = (db: DbState, actor: Actor, a: { name: string; email: string; assignedClasses?: string[] } & JobArgs): ActionResult<{ newUserIds: string[]; teacherId: string }> => {
  type R = ActionResult<{ newUserIds: string[]; teacherId: string }>;
  const named = a.classTeacherOf || a.teaching ? readJobs(db, a) : undefined;
  if (typeof named === 'string') return fail(named) as R;
  const wanted = named ? named.assignedClasses : a.assignedClasses || [];
  const d = requireSection(db, actor, 'add a teacher', wanted.every((c) => viewerClassNames(actor).includes(c)));
  if (d) return d as R;
  const name = String(a.name || '').trim();
  if (!name) return fail('Please enter the teacher’s name.') as R;
  if (actor.role === 'section_admin' && !wanted.length) return fail('Please choose at least one class for this teacher.') as R;
  const jobs = named || { assignedClasses: wanted.filter((c) => db.classes.some((k) => k.name === c)) };
  const teacher: Teacher = { id: uid('teach'), name, email: String(a.email || '').trim(), assignedClasses: [], isActive: true };
  const r = createUser(db, { name, email: teacher.email || '', role: 'teacher', linkedEntities: { teacherId: teacher.id, ...jobs } });
  if (typeof r === 'string') return fail(r) as R;
  db.teachers.push(teacher);
  setTeacherJobs(db, teacher.id, jobs);
  audit(db, actor, 'ADD_TEACHER', `Added teacher ${name} (${jobsText(jobs)}).`);
  return ok(`${name} added.`, { newUserIds: [r.id], teacherId: teacher.id });
};

/** A head of section decides only about their own classes. What the teacher does elsewhere stays. */
const keepElsewhere = (actor: Actor, before: Jobs | undefined, wanted: Required<Jobs>): { jobs: Required<Jobs>; allowed: boolean } => {
  if (actor.role !== 'section_admin') return { jobs: wanted, allowed: true };
  const mine = viewerClassNames(actor);
  const away = (c: string) => !mine.includes(c);
  const old = { own: classTeacherClasses(before || {}).filter(away), teaching: (before?.teaching || []).filter((t) => away(t.className)), other: unsortedClasses(before || {}).filter(away) };
  const had = new Set([...old.own, ...old.teaching.map((t) => t.className), ...old.other]);
  return {
    allowed: wanted.assignedClasses.every((c) => !away(c) || had.has(c)),
    jobs: withAllClasses(
      [...wanted.classTeacherOf.filter((c) => !away(c)), ...old.own],
      [...wanted.teaching.filter((t) => !away(t.className)), ...old.teaching],
      [...wanted.assignedClasses.filter((c) => !away(c)), ...old.other]
    )
  };
};

/** What a teacher does: class teacher of these classes, these subjects in those classes. A school leader
 *  who also teaches is given by their account; the super admin decides about them. */
const setTeaching = (db: DbState, actor: Actor, a: { teacherId?: string; userId?: string; otherClasses?: string[] } & JobArgs): ActionResult => {
  let t = db.teachers.find((x) => x.id === a.teacherId);
  const leader = a.userId ? db.users.find((u) => u.id === a.userId && isLeader(u)) : undefined;
  if (leader && !t) t = db.teachers.find((x) => x.id === leader.linkedEntities?.teacherId);
  const jobs = readJobs(db, a);
  if (typeof jobs === 'string') return fail(jobs);
  // a class nobody has sorted yet can be kept or dropped here, but not added
  const before = t && { ...t };
  const other = new Set(unsortedClasses(before || {}));
  const wanted = withAllClasses(jobs.classTeacherOf, jobs.teaching, (a.otherClasses || []).filter((c) => other.has(c)));
  const own = keepElsewhere(actor, before, wanted);
  const d = leader || t?.leaderUserId
    ? requireAdmin(db, actor, 'change what a school leader teaches')
    : requireSection(db, actor, 'assign classes', !!t && teacherInScope(actor, t) && own.allowed);
  if (d) return d;
  if (!t && !leader) return fail('Teacher not found.');
  t ||= teacherRecordFor(db, leader!);
  setTeacherJobs(db, t.id, own.jobs);
  audit(db, actor, 'ASSIGN_CLASSES', `Set what ${t.name} teaches: ${jobsText(own.jobs)}.`);
  return ok(own.jobs.assignedClasses.length ? `Saved. ${t.name}: ${jobsText(own.jobs)}.` : `${t.name} has no classes now.`);
};

/** The plain list of classes, from before subjects. Jobs in the classes that stay are kept. */
const assignTeacher = (db: DbState, actor: Actor, a: { teacherId: string; classNames: string[] }): ActionResult => {
  const t = db.teachers.find((x) => x.id === a.teacherId);
  const mine = viewerClassNames(actor);
  const wanted = a.classNames || [];
  const elsewhere = actor.role === 'section_admin' && t ? t.assignedClasses.filter((c) => !mine.includes(c)) : [];
  const d = t?.leaderUserId ? requireAdmin(db, actor, 'change what a school leader teaches')
    : requireSection(db, actor, 'assign classes', !!t && teacherInScope(actor, t) && wanted.every((c) => mine.includes(c) || elsewhere.includes(c)));
  if (d) return d;
  if (!t) return fail('Teacher not found.');
  const names = [...new Set([...elsewhere, ...wanted])].filter((c) => openClass(db, c));
  setTeacherJobs(db, t.id, { assignedClasses: names, classTeacherOf: t.classTeacherOf?.filter((c) => names.includes(c)), teaching: t.teaching?.filter((x) => names.includes(x.className)) });
  audit(db, actor, 'ASSIGN_CLASSES', `Assigned ${t.name} to: ${names.join(', ') || 'no classes'}.`);
  return ok(`${t.name} now teaches ${names.join(', ') || 'no classes'}.`);
};

/** The school's list of subjects. Renaming one also renames it for everyone who teaches it. */
const editSubjects = (db: DbState, actor: Actor, a: { add?: string; rename?: { from: string; to: string }; remove?: string }): ActionResult => {
  const d = requireAdmin(db, actor, 'change the list of subjects');
  if (d) return d;
  const list = db.settings.subjects;
  const clean = (v: unknown) => String(v || '').trim().replace(/\s+/g, ' ').slice(0, 60);
  const save = (subjects: string[], what: string) => { db.settings = { ...db.settings, subjects }; audit(db, actor, 'EDIT_SUBJECTS', what); return ok(what); };
  const next = clean(a.add || a.rename?.to);
  if (a.add || a.rename) {
    if (!next) return fail('Please type the name of the subject.');
    const same = findSubject(list, next);
    if (same && same !== findSubject(list, a.rename?.from || '')) return fail(`${same} is already on the list.`);
  }
  if (a.add) return list.length >= SUBJECTS_MAX ? fail('The list is full. Remove a subject first.') : save([...list, next], `${next} added to the subjects.`);
  const old = findSubject(list, a.rename?.from || a.remove || '');
  if (!old) return fail('That subject is not on the list.');
  const taughtBy = db.teachers.filter((t) => t.teaching?.some((x) => x.subject === old));
  if (a.remove) {
    if (taughtBy.length) return fail(`${old} is taught by ${taughtBy.slice(0, 3).map((t) => t.name).join(', ')}${taughtBy.length > 3 ? ` and ${taughtBy.length - 3} more` : ''}. Take it away from them first.`);
    const { [old]: _rule, ...rules } = db.settings.subjectRules;
    db.settings = { ...db.settings, subjectRules: rules };
    return save(list.filter((s) => s !== old), `${old} removed from the subjects.`);
  }
  taughtBy.forEach((t) => setTeacherJobs(db, t.id, { assignedClasses: t.assignedClasses, classTeacherOf: t.classTeacherOf, teaching: t.teaching!.map((x) => (x.subject === old ? { ...x, subject: next } : x)) }));
  db.students.forEach((s) => {
    if (s.notTaking?.includes(old)) s.notTaking = s.notTaking.map((x) => (x === old ? next : x));
    if (s.alsoTaking?.includes(old)) s.alsoTaking = s.alsoTaking.map((x) => (x === old ? next : x));
  });
  const { [old]: rule, ...rules } = db.settings.subjectRules;
  if (rule) db.settings = { ...db.settings, subjectRules: { ...rules, [next]: rule } };
  db.homework = db.homework.map((h) => (h.subject === old ? { ...h, subject: next } : h));
  return save(list.map((s) => (s === old ? next : s)), `${old} is now called ${next}.`);
};

export const LEADER_TITLES = ['Head of Schools', 'Managing Director', 'HR Manager'] as const;

/** Section admins, the school's leaders, or another super admin. */
const addLeader = (db: DbState, actor: Actor, a: { name: string; email: string; role: 'admin' | 'section_admin' | 'executive'; section?: string; title?: string }): ActionResult<{ newUserIds: string[] }> => {
  type R = ActionResult<{ newUserIds: string[] }>;
  const d = requireAdmin(db, actor, 'create an administrator account');
  if (d) return d as R;
  const name = String(a.name || '').trim();
  if (!name) return fail('Please enter the person’s name.') as R;
  if (!['admin', 'section_admin', 'executive'].includes(a.role)) return fail('Please choose what this person will do.') as R;
  if (!EMAIL_RE.test(String(a.email || '').trim())) return fail('Please enter a valid email address.') as R;
  if (a.role === 'section_admin' && !SECTIONS.some((s) => s === a.section)) return fail('Please choose the section this person will run.') as R;
  if (a.role === 'executive' && !LEADER_TITLES.some((t) => t === a.title)) return fail('Please choose this person’s position.') as R;
  const r = createUser(db, { name, email: a.email, role: a.role, linkedEntities: a.role === 'section_admin' ? { section: a.section } : {}, ...(a.role === 'executive' ? { title: a.title } : {}) });
  if (typeof r === 'string') return fail(r) as R;
  audit(db, actor, 'ADD_LEADER', `Created a ${roleLabel(r)} account for ${name}.`);
  return ok(`${name} added as ${a.role === 'admin' ? 'Super Admin' : roleLabel(r)}.`, { newUserIds: [r.id] });
};

const setAccountActive = (db: DbState, actor: Actor, a: { userId: string; active: boolean }): ActionResult => {
  const d = requireAdmin(db, actor, 'change an account status');
  if (d) return d;
  if (actor.id === a.userId && !a.active) return fail('You cannot deactivate your own account.');
  const u = db.users.find((x) => x.id === a.userId);
  if (!u) return fail('Account not found.');
  if (!a.active && u.role === 'admin' && db.users.filter((x) => x.role === 'admin' && x.isActive !== false).length <= 1) return fail('At least one administrator account must stay active.');
  u.isActive = !!a.active;
  audit(db, actor, a.active ? 'ACTIVATE_ACCOUNT' : 'DEACTIVATE_ACCOUNT', `${a.active ? 'Reactivated' : 'Deactivated'} the account for ${u.name}.`);
  return ok(`${u.name}’s account ${a.active ? 'reactivated' : 'deactivated'}.`);
};

/** Switches one thing on or off for a group or for one person, or limits a person to looking. */
const setAccess = (db: DbState, actor: Actor, a: { group?: Group; userId?: string; feature?: Feature; allowed?: boolean; viewOnly?: boolean }): ActionResult => {
  const d = requireAdmin(db, actor, 'change what people can see and do');
  if (d) return d;
  const u = a.userId ? db.users.find((x) => x.id === a.userId) : undefined;
  if (a.userId && !u) return fail('Account not found.');
  const g = u ? groupOf(u) : GROUPS.find((x) => x.id === a.group)?.id;
  if (!g) return fail(u ? 'A Super Admin cannot be limited. You can deactivate the account instead.' : 'Please choose a group.');
  const who = u ? u.name : GROUPS.find((x) => x.id === g)!.one;
  if (u && typeof a.viewOnly === 'boolean') {
    u.viewOnly = a.viewOnly;
    audit(db, actor, a.viewOnly ? 'RESTRICT_ACCOUNT' : 'UNRESTRICT_ACCOUNT', a.viewOnly ? `${who} can only look at PULSE now.` : `${who} can use PULSE fully again.`);
    return ok(a.viewOnly ? `${who} can now look, but not change or send anything.` : `${who} can use PULSE again.`);
  }
  const f = FEATURES.find((x) => x.id === a.feature && x.for.includes(g));
  if (!f || typeof a.allowed !== 'boolean') return fail('That cannot be switched for this group.');
  const list = (old: Feature[] = []) => (a.allowed ? old.filter((x) => x !== f.id) : [...new Set([...old, f.id])]);
  if (u) u.switchedOff = list(u.switchedOff);
  else db.access = { ...db.access, [g]: list(db.access[g]) };
  audit(db, actor, 'CHANGE_ACCESS', `Switched "${f.label}" ${a.allowed ? 'on' : 'off'} for ${who}.`);
  return ok(`“${f.label}” is ${a.allowed ? 'on' : 'off'} for ${who}.`);
};

const createClass = (db: DbState, actor: Actor, a: { name: string; yearGroup?: string; section?: string }): ActionResult => {
  const d = requireAdmin(db, actor, 'create a class');
  if (d) return d;
  const name = String(a.name || '').trim();
  if (!name) return fail('Please name the class (for example “4B”).');
  if (db.classes.some((c) => c.name.toLowerCase() === name.toLowerCase())) return fail('A class with that name already exists.');
  db.classes.push({ id: `class-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`, name, yearGroup: String(a.yearGroup || '').trim() || 'Year 1', section: SECTIONS.find((x) => x === a.section) || sectionOfClass({ name, yearGroup: a.yearGroup }), teacherIds: [], studentIds: [] });
  audit(db, actor, 'CREATE_CLASS', `Created class ${name}.`);
  return ok(`Class ${name} created.`);
};

const setupSchoolClasses = (db: DbState, actor: Actor): ActionResult<{ created: number }> => {
  const d = requireAdmin(db, actor, 'set up the school classes');
  if (d) return d as ActionResult<{ created: number }>;
  let created = 0;
  for (const c of allClassNames()) {
    const existing = db.classes.find((k) => k.name.toLowerCase() === c.name.toLowerCase());
    if (existing) {
      existing.section ||= c.section;
      existing.arm ||= c.arm;
      continue;
    }
    db.classes.push({ id: `class-${c.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`, name: c.name, yearGroup: c.base, section: c.section, arm: c.arm, teacherIds: [], studentIds: [] });
    created++;
  }
  if (created) audit(db, actor, 'SETUP_CLASSES', `Created the ${created} standard Seaside classes.`);
  return ok(created ? `${created} classes created.` : 'All the standard classes already exist.', { created }, created ? 'success' : 'info');
};

const archiveClass = (db: DbState, actor: Actor, a: { classId: string; archived: boolean }): ActionResult => {
  const d = requireAdmin(db, actor, 'archive a class');
  if (d) return d;
  const c = db.classes.find((x) => x.id === a.classId);
  if (!c) return fail('Class not found.');
  c.isArchived = !!a.archived;
  audit(db, actor, a.archived ? 'ARCHIVE_CLASS' : 'RESTORE_CLASS', `${a.archived ? 'Archived' : 'Restored'} class ${c.name}.`);
  return ok(`Class ${c.name} ${a.archived ? 'archived' : 'restored'}.`);
};

export interface ImportRow {
  /** Either the full name, or first name + other names + surname (the surname also names the family) */
  name?: string;
  firstName?: string;
  otherNames?: string;
  surname?: string;
  section?: string;
  yearGroup?: string;
  className: string;
  arm?: string;
  /** Optional: overrides the family named after the surname */
  family?: string;
  /** Optional, senior classes only: Science, Arts or Commercial */
  department?: string;
}

/** Passwords are hashed one at a time, so an import is sent in small batches. */
export const IMPORT_BATCH = 50;
const IMPORT_MAX = 100;
/** The row's number in the person's own file. */
const rowLine = (a: { offset?: number; rows?: unknown[] }, i: number) => Number((a.rows?.[i] as { line?: number } | undefined)?.line) || (Number(a.offset) || 0) + i + 2;

const DEPARTMENT_WORDS: [RegExp, Department][] = [[/^sciences?$/i, 'Science'], [/^(arts?|humanities)$/i, 'Arts'], [/^(commercials?|commerce|business)$/i, 'Commercial']];
const readDepartment = (raw: unknown): Department | undefined => {
  const t = String(raw || '').trim().replace(/\s+(department|dept\.?|class|student)$/i, '');
  return DEPARTMENT_WORDS.find(([re]) => re.test(t))?.[1];
};

const importStudents = (db: DbState, actor: Actor, a: { rows: ImportRow[]; createAccounts?: boolean; offset?: number }): ActionResult<{ added: number; errors: string[] }> => {
  const d = requireAdmin(db, actor, 'import students');
  if (d) return { ...d, data: { added: 0, errors: [d.message] } };
  if ((a.rows || []).length > IMPORT_MAX) return { ...fail(`Send at most ${IMPORT_MAX} rows at a time.`), data: { added: 0, errors: [`Send at most ${IMPORT_MAX} rows at a time.`] } };
  const rows = a.rows || [];
  const errors: string[] = [];
  let added = 0;
  rows.forEach((r, i) => {
    const line = rowLine(a, i);
    const name = fullName(r);
    if (!name) return void errors.push(`Row ${line}: name is missing.`);
    // Find the class; a standard Seaside class that does not exist yet is created on the spot.
    const parsed = parseSchoolClass(r.className, r.arm, r.section);
    if (parsed && 'error' in parsed) return void errors.push(`Row ${line}: ${parsed.error}`);
    const wanted = parsed ? parsed.name : String(r.className || '').trim();
    let cls = db.classes.find((c) => c.name.toLowerCase() === wanted.toLowerCase() && !c.isArchived);
    if (!cls && parsed) {
      cls = { id: `class-${parsed.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`, name: parsed.name, yearGroup: parsed.base, section: parsed.section, arm: parsed.arm, teacherIds: [], studentIds: [] };
      db.classes.push(cls);
    }
    if (!cls) return void errors.push(`Row ${line}: class “${r.className}” does not exist (create it first).`);
    const explicitFamily = String(r.family || '').trim();
    const famName = explicitFamily || familyTitleFromSurname(r.surname);
    if (!famName) return void errors.push(`Row ${line}: the surname (or family) is missing.`);
    if (db.students.some((s) => s.name.toLowerCase() === name.toLowerCase() && s.className === cls.name)) return void errors.push(`Row ${line}: ${name} is already in ${cls.name}.`);
    let fam = db.families.find((f) => f.displayTitle.toLowerCase() === famName.toLowerCase());
    // A surname alone must never attach a child to a family whose parents can already sign in: they would
    // see a child who may belong to a different family with the same surname.
    if (fam && !explicitFamily && hasParentLogin(db, fam.id)) return void errors.push(`Row ${line}: ${fam.displayTitle} already has parents signed in, so ${name} was not added to it automatically. If ${name} is their child, tick ${fam.displayTitle} under “Are these children brothers and sisters?”, or put exactly “${fam.displayTitle}” in a Family column. If not, use a different family name there, for example “${fam.displayTitle} (${name.split(' ')[0]})”.`);
    // Checked before this child came: with one more child, the family has to be checked again.
    if (fam && !explicitFamily && fam.children.length) { fam.autoFromSurname = true; fam.reviewed = false; }
    if (!fam) {
      fam = { id: uid('fam'), displayTitle: famName, parentNames: '', children: [], weeklyScore: 0, monthlyScore: 0, termlyScore: 0, categoryScores: emptyCategoryScores(), ...(explicitFamily ? { reviewed: true } : { autoFromSurname: true, reviewed: false }) };
      db.families.push(fam);
    }
    const student: Student = { id: uid('stu'), name, familyId: fam.id, className: cls.name, classId: cls.id, yearGroup: String(r.yearGroup || '').trim() || cls.yearGroup, isActive: true };
    const dep = readDepartment(r.department);
    if (dep && !isSenior(cls.name)) errors.push(`Row ${line}: ${name} was added without a department, because departments start in Year 10.`);
    else if (dep) student.department = dep;
    else if (String(r.department || '').trim()) errors.push(`Row ${line}: ${name} was added, but “${r.department}” is not a department. Use Science, Arts or Commercial.`);
    db.students.push(student);
    fam.children.push(toChild(student));
    cls.studentIds.push(student.id);
    if (a.createAccounts) {
      const u = createUser(db, { name, email: '', role: 'student', linkedEntities: { studentId: student.id, familyId: fam.id, className: cls.name, classId: cls.id, yearGroup: student.yearGroup } });
      if (typeof u === 'string') errors.push(`Row ${line}: ${name} was added but no login was made (${u})`);
    }
    syncParentUsers(db, fam.id);
    added++;
  });
  if (added) audit(db, actor, 'IMPORT_STUDENTS', `Imported ${added} student${added === 1 ? '' : 's'} from CSV (${errors.length} row${errors.length === 1 ? '' : 's'} skipped).`);
  return ok(added ? `${added} student${added === 1 ? '' : 's'} imported.` : 'No students were imported.', { added, errors }, added ? 'success' : 'warning');
};


export interface ParentImportRow { name: string; email?: string; phone?: string; family?: string; surname?: string; child?: string; className?: string; arm?: string }
export interface TeacherImportRow { name: string; email?: string; classTeacher?: string; subject?: string; classes?: string }

const importParents = (db: DbState, actor: Actor, a: { rows: ParentImportRow[]; offset?: number }): ActionResult<{ added: number; errors: string[] }> => {
  const d = requireAdmin(db, actor, 'import parents');
  if (d) return { ...d, data: { added: 0, errors: [d.message] } };
  if ((a.rows || []).length > IMPORT_MAX) return { ...fail(`Send at most ${IMPORT_MAX} rows at a time.`), data: { added: 0, errors: [`Send at most ${IMPORT_MAX} rows at a time.`] } };
  const errors: string[] = [];
  let added = 0;
  (a.rows || []).forEach((r, i) => {
    const line = rowLine(a, i);
    const name = String(r.name || '').trim();
    if (!name) return void errors.push(`Row ${line}: name is missing.`);
    const childName = String(r.child || '').trim();
    const famName = String(r.family || '').trim() || (childName ? '' : familyTitleFromSurname(r.surname));
    let fam: Family | undefined;
    if (famName) {
      fam = db.families.find((f) => f.displayTitle.toLowerCase() === famName.toLowerCase());
      if (!fam) return void errors.push(`Row ${line}: family “${famName}” was not found. Import the students first.`);
    } else if (childName) {
      const pc = r.className ? parseSchoolClass(r.className, r.arm) : null;
      const cn = (pc && !('error' in pc) ? pc.name : String(r.className || '').trim()).toLowerCase();
      const hits = db.students.filter((s) => s.isActive !== false && s.name.toLowerCase() === childName.toLowerCase() && (!cn || s.className.toLowerCase() === cn));
      if (hits.length === 0) return void errors.push(`Row ${line}: no student called “${childName}” was found. Import the students first.`);
      if (hits.length > 1) return void errors.push(`Row ${line}: more than one student is called “${childName}”. Add the Class column or use the Family column.`);
      fam = db.families.find((f) => f.id === hits[0].familyId);
    } else return void errors.push(`Row ${line}: give the Family, the Surname or the Child.`);
    if (!fam) return void errors.push(`Row ${line}: the family could not be found.`);
    if (needsFamilyReview(fam)) return void errors.push(`Row ${line}: ${fam.displayTitle} has ${fam.children.length} children named after a surname and has not been checked yet. Open People, Families, Review families, then import ${name} again.`);
    if (db.parents.some((p) => p.familyId === fam!.id && p.name.toLowerCase() === name.toLowerCase())) return void errors.push(`Row ${line}: ${name} is already linked to ${fam.displayTitle}.`);
    const rawPhone = String(r.phone || '').trim();
    const phone = rawPhone ? normalizePhone(rawPhone) : null;
    if (rawPhone && !phone) return void errors.push(`Row ${line}: the phone number “${rawPhone}” does not look right.`);
    const email = String(r.email || '').trim();
    const parent: Parent = { id: uid('par'), name, familyId: fam.id, email: email || undefined, phone: phone || undefined, isActive: true };
    const u = createUser(db, { name, email, role: 'parent', linkedEntities: { familyId: fam.id, parentId: parent.id, children: fam.children }, ...(phone ? { phone } : {}) });
    if (typeof u === 'string') return void errors.push(`Row ${line}: ${name} could not be added (${u})`);
    db.parents.push(parent);
    added++;
  });
  if (added) audit(db, actor, 'IMPORT_PARENTS', `Imported ${added} parent${added === 1 ? '' : 's'} from CSV (${errors.length} row${errors.length === 1 ? '' : 's'} skipped).`);
  return ok(added ? `${added} parent${added === 1 ? '' : 's'} imported.` : 'No parents were imported.', { added, errors }, added ? 'success' : 'warning');
};

const importTeachers = (db: DbState, actor: Actor, a: { rows: TeacherImportRow[]; offset?: number }): ActionResult<{ added: number; updated?: number; errors: string[] }> => {
  const d = requireAdmin(db, actor, 'import teachers');
  if (d) return { ...d, data: { added: 0, errors: [d.message] } };
  if ((a.rows || []).length > IMPORT_MAX) return { ...fail(`Send at most ${IMPORT_MAX} rows at a time.`), data: { added: 0, errors: [`Send at most ${IMPORT_MAX} rows at a time.`] } };
  const errors: string[] = [];
  let added = 0;
  const updated = new Set<string>();
  /** Finds the classes named in one cell. Real Seaside classes that are missing are created. */
  const classesFrom = (cell: unknown, line: number, name: string, one = false): string[] => {
    const found: string[] = [];
    const add = (n: string) => { if (!found.includes(n)) found.push(n); };
    const ensure = (pc: { name: string; base: string; section: string; arm?: string }) => {
      let c = db.classes.find((k) => k.name.toLowerCase() === pc.name.toLowerCase() && !k.isArchived);
      if (!c) {
        c = { id: `class-${pc.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`, name: pc.name, yearGroup: pc.base, section: pc.section, arm: pc.arm, teacherIds: [], studentIds: [] };
        db.classes.push(c);
      }
      return c.name;
    };
    splitClasses(cell).forEach((w) => {
      const named = db.classes.some((k) => k.name.toLowerCase() === w.toLowerCase() && !k.isArchived);
      const many = named ? undefined : classesOfSection(w);
      if (many && one) return void errors.push(`Row ${line}: “${w}” is many classes. Under Class teacher of, name the class ${name} looks after.`);
      if (many) return many.forEach((n) => { const x = parseSchoolClass(n); if (x && !('error' in x)) add(ensure(x)); });
      const pc = parseSchoolClass(w);
      if (pc && 'error' in pc && /needs an arm/.test(pc.error)) {
        // "Year 8" with no arm means both arms
        SECONDARY_ARMS.forEach((arm) => { const x = parseSchoolClass(w, arm); if (x && !('error' in x)) add(ensure(x)); });
        return;
      }
      if (pc && 'error' in pc) return void errors.push(`Row ${line}: ${pc.error} (${name} was not given “${w}”).`);
      if (pc) return add(ensure(pc));
      const c = db.classes.find((k) => k.name.toLowerCase() === w.toLowerCase() && !k.isArchived);
      if (c) add(c.name);
      else errors.push(`Row ${line}: class “${w}” is not a Seaside class, so ${name} was not given it.`);
    });
    return found;
  };
  (a.rows || []).forEach((r, i) => {
    const line = rowLine(a, i);
    const name = String(r.name || '').trim();
    if (!name) return void errors.push(`Row ${line}: name is missing.`);
    const email = String(r.email || '').trim();
    const sameEmail = (x?: string) => !!email && (x || '').toLowerCase() === email.toLowerCase();
    const sameName = (x: string) => x.toLowerCase() === name.toLowerCase();
    const withJobs = !!(String(r.subject || '').trim() || String(r.classTeacher || '').trim());
    let teacher = db.teachers.find((t) => t.isActive !== false && sameEmail(t.email)) || db.teachers.find((t) => t.isActive !== false && sameName(t.name));
    if (teacher && !withJobs) return void errors.push(`Row ${line}: ${name} is already a teacher.`);
    // the same name with another email could be another person
    if (teacher && email && teacher.email && !isPlaceholderEmail(teacher.email) && !sameEmail(teacher.email)) return void errors.push(`Row ${line}: there is already a teacher called ${name} with another email address, so this row was skipped.`);

    const classes = classesFrom(r.classes, line, name);
    const own = classesFrom(r.classTeacher, line, name, true);
    const teaching: TeachingJob[] = [];
    const subjects = String(r.subject || '').split(/[;|,/&\n]+/).map((x) => x.trim()).filter(Boolean);
    if (subjects.length && !classes.length) errors.push(`Row ${line}: no class was given for ${subjects.join(', ')}, so ${name} was not given it.`);
    else subjects.forEach((x) => {
      const { name: subject, known } = subjectFromText(x, db.settings.subjects);
      if (!known) {
        if (db.settings.subjects.length >= SUBJECTS_MAX) return void errors.push(`Row ${line}: the list of subjects is full, so “${subject}” was left out.`);
        db.settings = { ...db.settings, subjects: [...db.settings.subjects, subject] };
        errors.push(`Row ${line}: “${subject}” was not on the list of subjects, so it was added. If it is a spelling mistake, correct it under People, Teachers, Subjects.`);
      }
      classes.forEach((className) => teaching.push({ subject, className }));
    });
    const plain = subjects.length ? [] : classes;

    const leader = !teacher ? db.users.find((u) => isLeader(u) && u.isActive !== false && sameEmail(u.email)) || (!email ? db.users.find((u) => isLeader(u) && u.isActive !== false && sameName(u.name)) : undefined) : undefined;
    if (leader && !withJobs) return void errors.push(`Row ${line}: ${name} already has a login as ${roleLabel(leader)}. Add a Subject or a Class teacher column to say what they teach.`);
    if (leader) teacher = teacherRecordFor(db, leader);
    if (teacher) {
      setTeacherJobs(db, teacher.id, withAllClasses([...classTeacherClasses(teacher), ...own], [...(teacher.teaching || []), ...teaching], [...unsortedClasses(teacher), ...plain]));
      updated.add(teacher.id);
      return;
    }
    const jobs: Jobs & { assignedClasses: string[] } = withJobs ? withAllClasses(own, teaching, plain) : { assignedClasses: plain };
    teacher = { id: uid('teach'), name, email, assignedClasses: [], isActive: true };
    const u = createUser(db, { name, email, role: 'teacher', linkedEntities: { teacherId: teacher.id, ...jobs } });
    if (typeof u === 'string') return void errors.push(`Row ${line}: ${name} could not be added (${u})`);
    db.teachers.push(teacher);
    setTeacherJobs(db, teacher.id, jobs);
    added++;
  });
  const more = updated.size;
  if (added || more) audit(db, actor, 'IMPORT_TEACHERS', `Imported ${added} teacher${added === 1 ? '' : 's'} from a file and added to what ${more} already teach${more === 1 ? 'es' : ''} (${errors.length} note${errors.length === 1 ? '' : 's'}).`);
  const said = [added ? `${added} teacher${added === 1 ? '' : 's'} imported.` : '', more ? `${more} already here: their subjects and classes were added.` : ''].filter(Boolean).join(' ');
  return ok(said || 'No teachers were imported.', { added, updated: more, errors }, said ? 'success' : 'warning');
};

type ImportResult = ActionResult<{ added: number; updated?: number; errors: string[] }>;
/** The same start for every file: who may do it, and how many rows at once. */
const importRefused = (db: DbState, actor: Actor, rows: unknown, what: string): ImportResult | null => {
  const no = (r: ActionResult): ImportResult => ({ ...r, data: { added: 0, errors: [r.message] } });
  const d = requireAdmin(db, actor, what);
  if (d) return no(d);
  return (Array.isArray(rows) ? rows : []).length > IMPORT_MAX ? no(fail(`Send at most ${IMPORT_MAX} rows at a time.`)) : null;
};
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const importDone = (added: number, updated: number, errors: string[], said: string): ImportResult =>
  ok(said, { added, updated, errors }, added || updated ? 'success' : errors.length ? 'warning' : 'info');

export interface SubjectImportRow { subject: string; takenBy?: string }
/** The school's subjects and who takes each. Subjects that are not in the file stay as they are. */
const importSubjects = (db: DbState, actor: Actor, a: { rows: SubjectImportRow[]; offset?: number }): ImportResult => {
  const d = importRefused(db, actor, a.rows, 'import subjects');
  if (d) return d;
  const errors: string[] = [];
  let added = 0;
  let updated = 0;
  (a.rows || []).forEach((r, i) => {
    const line = rowLine(a, i);
    const { name, known } = subjectFromText(String(r.subject || ''), db.settings.subjects);
    if (!name) return void errors.push(`Row ${line}: the subject is missing.`);
    if (!known) {
      if (db.settings.subjects.length >= SUBJECTS_MAX) return void errors.push(`Row ${line}: the list of subjects is full, so “${name}” was left out.`);
      db.settings = { ...db.settings, subjects: [...db.settings.subjects, name] };
      added++;
    }
    const who = String(r.takenBy || '').trim();
    if (!who) return;
    let rule: 'everyone' | SubjectRule;
    if (/^(every|all\b|whole)/i.test(who)) rule = 'everyone';
    else if (/^(chosen|selected|some|optional)/i.test(who)) rule = 'chosen';
    else {
      const parts = who.split(/[;|,/&+\n]+|\band\b/i).map((x) => x.trim()).filter(Boolean);
      const wrong = parts.find((x) => !readDepartment(x));
      if (wrong) return void errors.push(`Row ${line}: “${wrong}” under Taken by was not understood, so who takes ${name} was not changed. Write Everyone, Chosen students, or departments such as Science; Arts.`);
      rule = DEPARTMENTS.filter((x) => parts.some((p) => readDepartment(p) === x));
      if (rule.length === DEPARTMENTS.length) rule = 'everyone';
    }
    if (JSON.stringify(rule) === JSON.stringify(db.settings.subjectRules[name] || 'everyone')) return;
    const { [name]: _old, ...others } = db.settings.subjectRules;
    db.settings = { ...db.settings, subjectRules: rule === 'everyone' ? others : { ...others, [name]: rule } };
    if (known) updated++;
  });
  if (added || updated) audit(db, actor, 'EDIT_SUBJECTS', `From a file: ${plural(added, 'subject')} added, and who takes ${plural(updated, 'other')} changed.`);
  return importDone(added, updated, errors, `${plural(added, 'subject')} added.`);
};

export interface LeaderImportRow { name: string; email?: string; position?: string; section?: string }
/** Heads of sections and the school's leaders. Another super admin is added by hand, never from a file. */
const importLeaders = (db: DbState, actor: Actor, a: { rows: LeaderImportRow[]; offset?: number }): ImportResult => {
  const d = importRefused(db, actor, a.rows, 'import school leaders');
  if (d) return d;
  const errors: string[] = [];
  let added = 0;
  (a.rows || []).forEach((r, i) => {
    const line = rowLine(a, i);
    const name = String(r.name || '').trim();
    const email = String(r.email || '').trim();
    const position = String(r.position || '').trim().replace(/\s+/g, ' ');
    if (!name) return void errors.push(`Row ${line}: name is missing.`);
    const has = db.users.find((u) => isLeader(u) && u.isActive !== false && (email ? u.email.toLowerCase() === email.toLowerCase() : u.name.toLowerCase() === name.toLowerCase()));
    if (has) return void errors.push(`Row ${line}: ${name} already has a login as ${roleLabel(has)}.`);
    if (/super|admin(istrator)?$/i.test(position)) return void errors.push(`Row ${line}: a Super Admin can change everything, so ${name} must be added by hand under People.`);
    const short = position.toLowerCase().replace(/^human resources? /, 'hr ').replace(/^md$/, 'managing director').replace(/^head of (the )?school$/, 'head of schools');
    const title = LEADER_TITLES.find((t) => t.toLowerCase() === short);
    const section = title ? undefined : sectionFromText(r.section) || sectionFromText(position);
    if (!title && !section) return void errors.push(`Row ${line}: “${position || 'no position'}” was not understood for ${name}. Use ${LEADER_TITLES.join(', ')}, or Head of Nursery, Head of Grade School, Head of Secondary School.`);
    const made = addLeader(db, actor, title ? { name, email, role: 'executive', title } : { name, email, role: 'section_admin', section });
    if (!made.ok) return void errors.push(`Row ${line}: ${name} could not be added (${made.message})`);
    added++;
  });
  return importDone(added, 0, errors, `${plural(added, 'school leader')} added.`);
};

export interface DepartmentImportRow { name?: string; firstName?: string; otherNames?: string; surname?: string; className: string; arm?: string; department: string }
/** Science, Arts or Commercial for students who are already in PULSE. */
const importDepartments = (db: DbState, actor: Actor, a: { rows: DepartmentImportRow[]; offset?: number }): ImportResult => {
  const d = importRefused(db, actor, a.rows, 'import departments');
  if (d) return d;
  const errors: string[] = [];
  let updated = 0;
  (a.rows || []).forEach((r, i) => {
    const line = rowLine(a, i);
    const name = fullName(r);
    if (!name) return void errors.push(`Row ${line}: name is missing.`);
    const department = readDepartment(r.department);
    if (!department) return void errors.push(`Row ${line}: “${r.department || 'nothing'}” is not a department, so ${name} was not changed. Use Science, Arts or Commercial.`);
    const pc = parseSchoolClass(r.className, r.arm);
    // "Year 10" without an arm is enough when only one student there has the name
    const base = pc && 'error' in pc && /needs an arm/.test(pc.error) ? String(pc.error).split(' needs')[0] : '';
    if (pc && 'error' in pc && !base) return void errors.push(`Row ${line}: ${pc.error}`);
    const wanted = (pc && !('error' in pc) ? pc.name : String(r.className || '').trim()).toLowerCase();
    const hits = db.students.filter((s) => s.isActive !== false && s.name.toLowerCase() === name.toLowerCase() && (base ? s.className.startsWith(`${base} `) : s.className.toLowerCase() === wanted));
    if (!hits.length) return void errors.push(`Row ${line}: no student called “${name}” was found in ${base || (pc && !('error' in pc) ? pc.name : r.className || 'that class')}.`);
    if (hits.length > 1) return void errors.push(`Row ${line}: more than one student is called “${name}” there. Add the Arm.`);
    if (!isSenior(hits[0].className)) return void errors.push(`Row ${line}: ${name} is in ${hits[0].className}. Departments start in Year 10.`);
    if (hits[0].department === department) return;
    hits[0].department = department;
    updated++;
  });
  if (updated) audit(db, actor, 'SET_DEPARTMENTS', `From a file: changed the department of ${plural(updated, 'student')}.`);
  return importDone(0, updated, errors, `${plural(updated, 'student')} given a department.`);
};

/** Files are always used in this order, because later ones need what earlier ones add. */
export const SETUP_ORDER = ['subjects', 'leaders', 'students', 'parents', 'teachers', 'departments', 'calendar'] as const;
export type SetupKind = (typeof SETUP_ORDER)[number];
export const SETUP_ROWS_MAX = 2000;
const SETUP_IMPORTS = { subjects: importSubjects, leaders: importLeaders, students: importStudents, parents: importParents, teachers: importTeachers, departments: importDepartments };
export interface SetupCheck { kind: SetupKind; added: number; updated: number; errors: string[] }

/** Tries all the files on a copy, one after another, and tells what would happen. Nothing is saved. */
const checkSetup = (db: DbState, actor: Actor, a: { files: { kind: SetupKind; rows: unknown[] }[] }): ActionResult<{ files: SetupCheck[] }> => {
  type R = ActionResult<{ files: SetupCheck[] }>;
  const d = requireAdmin(db, actor, 'set up the school from files');
  if (d) return d as R;
  const files = (Array.isArray(a.files) ? a.files : []).filter((f) => SETUP_ORDER.includes(f?.kind) && Array.isArray(f.rows));
  if (!files.length) return fail('Please choose at least one file.') as R;
  if (files.some((f) => f.rows.length > SETUP_ROWS_MAX) || files.reduce((n, f) => n + f.rows.length, 0) > SETUP_ROWS_MAX * 2) return fail(`That is too much at once (at most ${SETUP_ROWS_MAX} rows in one file). Please do it in parts.`) as R;
  const { users, students, parents, teachers, families, classes, settings, calendar } = db;
  const copy = JSON.parse(JSON.stringify({ users, students, parents, teachers, families, classes, settings, calendar })) as Partial<DbState>;
  const trial: DbState = { ...db, ...copy, auditLogs: [], messages: [], activities: [] };
  const out = [...files].sort((x, y) => SETUP_ORDER.indexOf(x.kind) - SETUP_ORDER.indexOf(y.kind)).map(({ kind, rows }): SetupCheck => {
    if (kind === 'calendar') {
      const before = trial.calendar.length;
      const r = importEvents(trial, actor, { events: rows as Partial<CalendarRow>[] });
      return { kind, added: trial.calendar.length - before, updated: 0, errors: r.ok ? [] : [r.message] };
    }
    const sum: SetupCheck = { kind, added: 0, updated: 0, errors: [] };
    for (let i = 0; i < rows.length; i += IMPORT_BATCH) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const r = (SETUP_IMPORTS[kind] as any)(trial, actor, { rows: rows.slice(i, i + IMPORT_BATCH), offset: i }) as ImportResult;
      sum.added += r.data?.added || 0;
      sum.updated += r.data?.updated || 0;
      sum.errors.push(...(r.data?.errors || []));
    }
    return { ...sum, errors: sum.errors.slice(0, 300) };
  });
  return ok('Checked. Nothing has been saved yet.', { files: out }, 'info');
};

/** Anyone can change their own username. */
const setUsername = (db: DbState, actor: Actor, a: { username: string }): ActionResult => {
  const user = db.users.find((u) => u.id === actor.id);
  if (!user) return fail('Account not found.');
  const username = String(a.username || '').trim().toLowerCase();
  if (!USERNAME_RE.test(username)) return fail('A username needs 3 to 30 characters: letters, numbers, dot, dash or underscore, starting with a letter or number.');
  if (db.users.some((u) => u.id !== user.id && (u.username || '').toLowerCase() === username)) return fail('That username is already taken. Please try another.');
  user.username = username;
  audit(db, actor, 'CHANGE_USERNAME', `${user.name} changed their username.`);
  return ok('Your username has been changed.', { username });
};

/** Office puts a person back to a fresh, automatic username. */
const resetUsername = (db: DbState, actor: Actor, a: { userId: string }): ActionResult => {
  const d = requireAdmin(db, actor, 'reset a username');
  if (d) return d;
  const user = db.users.find((u) => u.id === a.userId);
  if (!user) return fail('Account not found.');
  user.username = makeUsername(db, user.name, user.id);
  audit(db, actor, 'RESET_USERNAME', `Reset the username for ${user.name} (${user.role}).`);
  return ok(`${user.name}’s username is now ${user.username}.`, { username: user.username });
};

const confirmFamily = (db: DbState, actor: Actor, a: { familyId?: string; all?: boolean }): ActionResult<{ confirmed: number }> => {
  const d = requireAdmin(db, actor, 'confirm a family');
  if (d) return d as ActionResult<{ confirmed: number }>;
  const list = a.all ? db.families.filter(needsFamilyReview) : db.families.filter((f) => f.id === a.familyId);
  if (!list.length) return fail(a.all ? 'No families are waiting for review.' : 'Family not found.') as ActionResult<{ confirmed: number }>;
  list.forEach((f) => (f.reviewed = true));
  audit(db, actor, 'CONFIRM_FAMILY', a.all ? `Confirmed ${list.length} families as correct.` : `Confirmed that ${list[0].displayTitle} is one family.`);
  return ok(a.all ? `${list.length} families confirmed.` : `${list[0].displayTitle} confirmed.`, { confirmed: list.length });
};

/** Moves a child into another family (existing, or a new one). Only before the child has any points history. */
const moveStudent = (db: DbState, actor: Actor, a: { studentId: string; familyId?: string; newFamilyTitle?: string }): ActionResult => {
  const d = requireAdmin(db, actor, 'move a student to another family');
  if (d) return d;
  const s = db.students.find((x) => x.id === a.studentId);
  if (!s) return fail('Student not found.');
  if (db.activities.some((x) => x.studentId === s.id)) return fail(`${s.name} already has points recorded with their current family, so they cannot be moved. Ask for help to correct this.`);
  const from = db.families.find((f) => f.id === s.familyId);
  let to = a.familyId ? db.families.find((f) => f.id === a.familyId) : undefined;
  if (!to) {
    const title = String(a.newFamilyTitle || '').trim();
    if (!title) return fail('Choose a family, or give the new family a name.');
    to = db.families.find((f) => f.displayTitle.toLowerCase() === title.toLowerCase());
    if (!to) {
      to = { id: uid('fam'), displayTitle: title, parentNames: '', children: [], weeklyScore: 0, monthlyScore: 0, termlyScore: 0, categoryScores: emptyCategoryScores(), reviewed: true };
      db.families.push(to);
    }
  }
  if (from && to.id === from.id) return fail(`${s.name} is already in ${to.displayTitle}.`);
  if (from) from.children = from.children.filter((c) => c.id !== s.id);
  s.familyId = to.id;
  to.children.push(toChild(s));
  db.users.forEach((u) => { if (u.role === 'student' && u.linkedEntities?.studentId === s.id) u.linkedEntities = { ...u.linkedEntities, familyId: to!.id }; });
  if (from) syncParentUsers(db, from.id);
  syncParentUsers(db, to.id);
  audit(db, actor, 'MOVE_STUDENT', `Moved ${s.name} from ${from?.displayTitle || 'no family'} to ${to.displayTitle}.`, { familyId: to.id, studentId: s.id });
  return ok(`${s.name} is now in ${to.displayTitle}.`);
};

const SAMPLE_ADMIN_IDS = ['user-admin-shaw', 'user-section-grade', 'user-exec-head'];

/** Removes the sample school and anything imported so far: everyone except the real administrators.
 *  Classes that were set up for the real school (they have a section) are kept, emptied. */
const clearSampleData = (db: DbState, actor: Actor, a: { confirm?: string }): ActionResult => {
  const d = requireAdmin(db, actor, 'clear the school data');
  if (d) return d;
  if (String(a.confirm || '').trim().toUpperCase() !== 'CLEAR') return fail('Type CLEAR to confirm.');
  const keepUsers = db.users.filter((u) => isLeader(u) && !(SAMPLE_ADMIN_IDS.includes(u.id) && u.id !== actor.id));
  if (!keepUsers.some((u) => u.id === actor.id)) return fail('Your own account could not be found.');
  const counts = { families: db.families.length, students: db.students.length, parents: db.parents.length, teachers: db.teachers.length, accounts: db.users.length - keepUsers.length };
  db.users = keepUsers.map((u) => {
    const { teacherId: _t, taughtClasses: _c, classTeacherOf: _o, teaching: _s, ...rest } = u.linkedEntities || {};
    return { ...u, linkedEntities: rest };
  });
  db.families = [];
  db.students = [];
  db.parents = [];
  db.teachers = [];
  db.activities = [];
  db.messages = [];
  db.corrections = [];
  db.pollAnswers = [];
  db.voices = [];
  db.certificates = [];
  db.homework = [];
  db.registers = [];
  db.classMessages = [];
  db.polls = db.polls.filter((p) => !p.id.startsWith('poll-sample'));
  db.classes = db.classes.filter((c) => !!c.section).map((c) => ({ ...c, teacherIds: [], studentIds: [] }));
  const dbx = db as DbState & { sessions?: { userId: string }[]; avatars?: Record<string, number>; outbox?: unknown[]; otps?: unknown[]; pushQueue?: unknown[]; devices?: { userId: string }[]; signIns?: { userId: string }[]; pushLog?: { userId: string }[] };
  const keepIds = new Set(keepUsers.map((u) => u.id));
  if (dbx.sessions) dbx.sessions = dbx.sessions.filter((x) => keepIds.has(x.userId));
  dbx.avatars = Object.fromEntries(Object.entries(dbx.avatars || {}).filter(([k]) => k.startsWith('admin:') && keepIds.has(k.slice(6))));
  dbx.outbox = [];
  dbx.pushQueue = [];
  if (dbx.signIns) dbx.signIns = dbx.signIns.filter((x) => keepIds.has(x.userId));
  if (dbx.pushLog) dbx.pushLog = dbx.pushLog.filter((x) => keepIds.has(x.userId));
  if (dbx.devices) dbx.devices = dbx.devices.filter((x) => keepIds.has(x.userId));
  dbx.otps = [];
  audit(db, actor, 'CLEAR_SCHOOL_DATA', `Cleared the school data: ${counts.families} families, ${counts.students} students, ${counts.parents} parents, ${counts.teachers} teachers and ${counts.accounts} accounts removed. Administrators kept.`);
  return ok(`All sample data removed (${counts.students} students, ${counts.parents} parents, ${counts.teachers} teachers). Administrators were kept.`);
};

// ------------------------------------------------------------
// Demo notices (admin console)
// ------------------------------------------------------------
const triggerAlert = (db: DbState, actor: Actor, a: { type: 'late_arrival' | 'assignment_reminder' | 'event_reminder' | 'milestone_congratulations'; familyId?: string }): ActionResult => {
  const d = requireAdmin(db, actor, 'trigger automated notices');
  if (d) return d;
  const fam = db.families.find((f) => f.id === a.familyId);
  const child = fam?.children[0];
  const now = new Date().toISOString();
  const base = { id: uid('msg-auto'), senderRole: 'system' as const, sentAt: now, isAutomated: true, channels: ['app'] as Message['channels'] };
  let msg: Message | undefined;
  if (a.type === 'late_arrival' && fam && child) msg = { ...base, sender: 'Automated Attendance System', senderId: 'sys-attendance', recipientFamilyId: fam.id, recipientStudentId: child.id, recipientName: fam.displayTitle, targetAudience: 'family', title: `Late Arrival Notice: ${child.name}`, body: `${child.name} arrived after the register closed today. A note has been recorded.`, priority: 'personal', relatedStudentId: child.id, relatedChildName: child.name, automatedType: 'late_arrival' };
  else if (a.type === 'assignment_reminder' && fam && child) msg = { ...base, sender: 'Curriculum Deadlines', senderId: 'sys-deadlines', recipientFamilyId: fam.id, recipientStudentId: child.id, recipientName: fam.displayTitle, targetAudience: 'family', title: `Upcoming Assignment Reminder: ${child.name}`, body: `Friendly reminder: an assignment for ${child.name} is due in 48 hours. On-time completion earns Impact Points!`, priority: 'important', relatedStudentId: child.id, relatedChildName: child.name, automatedType: 'assignment_reminder' };
  else if (a.type === 'event_reminder') msg = { ...base, sender: 'School Events', senderId: 'sys-events', targetAudience: 'all', title: 'Event Reminder: School event tomorrow', body: 'A school event takes place tomorrow. Parents attending earn points for family Event Attendance.', priority: 'general', automatedType: 'event_reminder' };
  else if (a.type === 'milestone_congratulations' && fam) msg = { ...base, sender: 'PULSE Milestone Recognition', senderId: 'sys-milestones', recipientFamilyId: fam.id, recipientName: fam.displayTitle, targetAudience: 'family', title: `Congratulations, ${fam.displayTitle}!`, body: 'Splendid achievement! Your family has reached a new milestone. Thank you for your partnership.', priority: 'personal', automatedType: 'milestone_congratulations' };
  if (!msg) return fail('Choose a family first for this kind of notice.');
  db.messages.unshift(msg);
  audit(db, actor, 'SEND_NOTICE', `Sent the automated notice "${msg.title}".`);
  return ok(`Sent: ${msg.title}`, undefined, 'info');
};

// ------------------------------------------------------------
// Dispatcher
// ------------------------------------------------------------
export const ACTIONS = {
  awardPoints: award,
  batchAwardPoints: batchAward,
  submitCorrection,
  resolveCorrection,
  overridePoints,
  reviewFlag,
  sendMessage,
  sendAssignment,
  writeToParents,
  decideClassMessage,
  withdrawClassMessage,
  replyToMessage,
  markRead,
  acknowledgeMessage: acknowledge,
  updateWeights,
  updateSettings,
  startTerm,
  archiveTerm,
  logView,
  addStudent,
  updateStudent,
  setStudentActive,
  addFamily,
  updateFamily,
  addParent,
  linkParent,
  setContact,
  resetPassword,
  setNotificationPrefs,
  saveEvent,
  deleteEvent,
  importEvents,
  savePoll,
  setPollStatus,
  deletePoll,
  answerPoll,
  sendVoice,
  answerVoice,
  requestCertificate,
  addTeacher,
  addLeader,
  assignTeacher,
  setTeaching,
  checkHomework,
  removeHomework,
  takeRegister,
  removeRegister,
  setSubjectStudents,
  setDepartments,
  setSubjectRule,
  editSubjects,
  setAccountActive,
  setAccess,
  createClass,
  setupSchoolClasses,
  confirmFamily,
  moveStudent,
  clearSampleData,
  archiveClass,
  importStudents,
  importParents,
  importTeachers,
  importSubjects,
  importLeaders,
  importDepartments,
  checkSetup,
  setUsername,
  resetUsername,
  triggerAlert
} as const;

export type ActionName = keyof typeof ACTIONS;

export const isActionName = (n: unknown): n is ActionName => typeof n === 'string' && Object.prototype.hasOwnProperty.call(ACTIONS, n);

/** Actions many people do at the same time. They only add records and edit the message they are about
 *  (markRead: any message), so the server can run them without copying everything first. */
const EVERYDAY = new Set<ActionName>(['awardPoints', 'batchAwardPoints', 'sendMessage', 'sendAssignment', 'checkHomework', 'removeHomework', 'takeRegister', 'removeRegister', 'replyToMessage', 'markRead', 'acknowledgeMessage', 'logView', 'answerPoll', 'sendVoice', 'requestCertificate']);
export const isEverydayAction = (n: ActionName): boolean => EVERYDAY.has(n);

/** Runs one action against the db (mutates it). Always returns a result; never throws for bad input. */
export const runAction = (db: DbState, actor: Actor, name: ActionName, args: unknown): ActionResult => {
  try {
    const stopped = switchedOff(db.access, actor as Actor & Partial<UserAccount>, name);
    if (stopped) return denied(db, actor, `${actor.name} (${roleLabel(actor)}) tried something that is switched off for them (${name}).`, stopped);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const result = (ACTIONS[name] as any)(db, withSectionClasses(db.classes, actor), (args || {}) as any) as ActionResult;
    db.families = scoreFamilies(db);
    return result;
  } catch (e) {
    return fail('Something went wrong while saving that. Please try again.');
  }
};

// ------------------------------------------------------------
// Client view: everything a signed-in user is allowed to receive
// ------------------------------------------------------------
export interface LeaderboardResult {
  rankedFamilies: { family: Family; score: number; rank: number; deltaPoints: number }[];
  topThree: { family: Family; score: number; rank: number }[];
  categoryWinner?: { family: Family; score: number; title: string };
  publicEnabled: boolean;
  scoresHidden: boolean;
  /** rank/score/gap for each family the viewer may see in detail (their own family, or their cohort) */
  rankByFamily: Record<string, { rank: number; score: number; pointsToNextRank: number; nextFamilyName?: string }>;
}

export const TIMEFRAMES: Timeframe[] = ['weekly', 'monthly', 'termly'];
export const LB_CATEGORIES: LeaderboardCategory[] = ['overall', 'punctuality', 'assignments', 'behaviour', 'parent_participation', 'most_improved', 'character'];

type Ranked = ReturnType<typeof rankFamilies>;
const rankings = new WeakMap<Family[], Map<string, Ranked>>();

/** The ranking is the same for every viewer, so for locked data it is worked out once. */
const rankedFor = (all: Family[], timeframe: Timeframe, category: LeaderboardCategory): Ranked => {
  if (!Object.isFrozen(all)) return rankFamilies(all, timeframe, category);
  let known = rankings.get(all);
  if (!known) rankings.set(all, (known = new Map()));
  const key = `${timeframe}:${category}`;
  let ranked = known.get(key);
  if (!ranked) known.set(key, (ranked = rankFamilies(all, timeframe, category)));
  return ranked;
};

let lastScored: { from: unknown[]; families: Family[] } | null = null;

/** Families with their scores as of now. The server's shared data is locked (frozen), so there the
 *  result is reused by everyone until something it depends on changes, and for one minute at most. */
const scoredFamilies = (db: DbState): Family[] => {
  const work = () => {
    const parents = new Map<string, Parent[]>();
    db.parents.forEach((p) => { const list = parents.get(p.familyId); if (list) list.push(p); else parents.set(p.familyId, [p]); });
    return scoreFamilies(db).map((f) => ({ ...f, parentNames: f.parentNames || linkedParentNames({ parents: parents.get(f.id) || [] }, f.id) }));
  };
  if (!Object.isFrozen(db)) return work();
  const from = [db.families, db.students, db.parents, db.activities, db.categoryRules, db.terms, Math.floor(Date.now() / 60_000)];
  if (!lastScored || from.some((x, i) => x !== lastScored!.from[i])) lastScored = { from, families: Object.freeze(work()) as Family[] };
  return lastScored.families;
};

export const buildLeaderboard = (all: Family[], settings: AppSettings, viewer: Viewer, timeframe: Timeframe, category: LeaderboardCategory): LeaderboardResult => {
  const ranked = rankedFor(all, timeframe, category);
  const topCount = clamp(settings.publicTopCount, 1, 10);
  const staff = seesWholeSchool(viewer) || isClassStaff(viewer);
  const publicEnabled = settings.showPublicLeaderboard || staff;
  const scoresHidden = !settings.showScoresOnPublicLeaderboard && !staff;

  const topItems = ranked.filter((r) => r.rank <= topCount && r.score > 0);
  const topThree = publicEnabled ? topItems.map((r) => ({ family: staff ? scopeFamily0(viewer, r.family, settings) : publicFamilyView(r.family, settings), score: scoresHidden ? 0 : r.score, rank: r.rank })) : [];

  let rankedFamilies: LeaderboardResult['rankedFamilies'] = [];
  if (seesWholeSchool(viewer)) rankedFamilies = ranked;
  else if (isClassStaff(viewer)) rankedFamilies = ranked.filter((r) => canSeeFamilyDetail(viewer, r.family)).map((r) => ({ ...r, deltaPoints: 0 }));

  const rankByFamily: LeaderboardResult['rankByFamily'] = {};
  ranked.forEach((me) => {
    if (!canSeeFamilyDetail(viewer, me.family)) return;
    const above = ranked.filter((r) => r.score > me.score);
    const next = above.length ? above[above.length - 1] : undefined;
    rankByFamily[me.family.id] = {
      rank: me.rank,
      score: me.score,
      // gap to the next family is only given as a number; a family is named only if it is on the public top list
      pointsToNextRank: next ? Math.max(1, next.score - me.score + 1) : 0,
      nextFamilyName: next && publicEnabled && next.rank <= topCount ? next.family.displayTitle : undefined
    };
  });

  const leader = topItems[0];
  const categoryWinner = leader ? { family: staff ? scopeFamily0(viewer, leader.family, settings) : publicFamilyView(leader.family, settings), score: scoresHidden ? 0 : leader.score, title: category === 'most_improved' ? 'Most Improved Family' : 'Category Champion' } : undefined;
  return { rankedFamilies, topThree, categoryWinner, publicEnabled, scoresHidden, rankByFamily };
};

// staff see the public top list with the same anonymisation (they have the detailed view elsewhere)
const scopeFamily0 = (_v: Viewer, f: Family, settings: AppSettings) => publicFamilyView(f, settings);

export interface ClientState {
  user: Omit<UserAccount, never> | Record<string, unknown>;
  families: Family[];
  students: Student[];
  parents: Parent[];
  teachers: Teacher[];
  classes: SchoolClass[];
  activities: PointEntry[];
  messages: Message[];
  corrections: CorrectionRequest[];
  categoryRules: CategoryRule[];
  auditLogs: AuditLogEntry[];
  terms: AcademicTerm[];
  settings: AppSettings;
  /** The activities of the viewer’s own section(s) and of the whole school */
  calendar: SchoolEvent[];
  /** Parents: the open polls. Leaders: the ones they look after. Nobody else gets any. */
  polls: Poll[];
  pollAnswers: PollAnswer[];
  voices: VoiceNote[];
  certificates: Certificate[];
  /** Homework ticked in the last weeks, for the staff of those classes */
  homework: HomeworkCheck[];
  /** The last weeks' registers, for the staff of those classes */
  registers: RegisterDay[];
  /** What class teachers ask to send to parents: their own, or those this leader looks after */
  classMessages: ClassMessage[];
  /** Who teaches the classes this person sees: names and subjects only */
  classTeam: TeamMember[];
  /** The term certificates can be requested for now */
  certificateTerm?: { id: string; name: string; running: boolean };
  leaderboards: Record<string, LeaderboardResult>;
  notifications: ReturnType<typeof notificationCounts>;
  /** Super admin: everyone. Section admin: the teachers, parents and students of the section. */
  accounts?: { id: string; title?: string; name: string; email: string; username?: string; role: string; isActive: boolean; linkedEntities: UserAccount['linkedEntities']; phone?: string; phoneVerified?: boolean; whatsappOptIn?: boolean; whatsappOptInSource?: string; /** For the super admin only */ lastLoginAt?: string; switchedOff?: Feature[]; viewOnly?: boolean }[];
  /** The Super Admin only: what is switched off for each group */
  access?: AccessRules;
}

const recentHomework = (db: DbState) => {
  const since = new Date(Date.now() - 28 * 86400000).toISOString();
  const term = activeTermOf(db)?.id;
  return db.homework.filter((h) => h.at >= since && h.termId === term);
};
const recentRegisters = (db: DbState) => {
  const since = schoolDay(Date.now() - 28 * 86400000);
  const term = activeTermOf(db)?.id;
  return db.registers.filter((r) => r.date >= since && r.termId === term);
};

/** Polls, parents' messages and certificates, cut down to what this viewer may see. */
const voiceState = (db: DbState, user: Viewer): Pick<ClientState, 'polls' | 'pollAnswers' | 'voices' | 'certificates' | 'certificateTerm'> => {
  const term = certificateTerm(db.terms, db.settings);
  const out: ReturnType<typeof voiceState> = { polls: [], pollAnswers: [], voices: [], certificates: [], certificateTerm: user.role !== 'teacher' && term ? { id: term.id, name: term.name, running: term.status === 'active' } : undefined };
  if (user.role === 'parent') {
    const answered = new Set(db.pollAnswers.filter((a) => a.userId === user.id).map((a) => a.pollId));
    const sections = viewerSections(user, db);
    out.polls = db.polls
      .filter((p) => pollIsOpen(p, db.settings) && (!p.section || !sections || sections.includes(p.section)))
      .map(({ createdBy: _c, whatsapp: _w, announcedAt: _a, ...p }) => ({ ...p, createdBy: '', answered: answered.has(p.id) }));
    if (db.settings.pollsOpen) out.voices = db.voices.filter((v) => v.userId === user.id);
    out.certificates = db.certificates.filter((c) => c.familyId === viewerFamilyId(user));
  } else if (user.role === 'student') {
    out.certificates = db.certificates.filter((c) => !!c.studentId && c.studentId === user.linkedEntities?.studentId);
  } else if (isLeader(user)) {
    out.polls = db.polls.filter((p) => seesWholeSchool(user) || (!!p.section && p.section === viewerSection(user)));
    const ids = new Set(out.polls.map((p) => p.id));
    out.pollAnswers = db.pollAnswers.filter((a) => ids.has(a.pollId));
    out.voices = db.voices.filter((v) => maySeeVoice(user, v));
    out.certificates = db.certificates.filter((c) => {
      const s = c.studentId ? db.students.find((x) => x.id === c.studentId) : undefined;
      const f = db.families.find((x) => x.id === c.familyId);
      return seesWholeSchool(user) || (s ? canSeeStudentDetail(user, s) : c.for === 'family' && !!f && canSeeFamilyDetail(user, f));
    });
  }
  return out;
};

/** Builds the full payload for one viewer. Nothing outside it ever reaches that viewer's browser. */
export const buildClientState = (stored: DbState, account: Actor & Partial<UserAccount>): ClientState => {
  const user = withSectionClasses(stored.classes, account);
  const off = offFor(stored.access, account);
  const hides = (f: Feature) => off.includes(f);
  const home = user.role === 'parent' || user.role === 'student';
  // worked out at the moment of viewing, so "this week" is right even when nothing was saved since
  const db: DbState = {
    ...stored,
    families: scoredFamilies(stored),
    // what is switched off is never sent
    ...(hides('messages') ? { messages: [], classMessages: [] } : home && hides('points') ? { messages: stored.messages.filter((m) => m.automatedType !== 'points_awarded') } : {}),
    ...(hides('calendar') ? { calendar: [] } : {}),
    ...(hides('corrections') ? { corrections: [] } : {})
  };
  const ctx = visCtx(db);
  const families = scopeFamilies(user, db.families);
  const students = scopeStudents(user, db.students);
  const parents = scopeParents(user, db.parents, db.families);
  // staff of a class or section are not shown that a family wrote to the school's leaders
  const activities = scopeActivities(user, db.activities, db.students, db.families).filter((a) => a.awardedByTeacherId !== 'sys-voice' || !isClassStaff(user));
  const corrections = scopeCorrections(user, db.corrections, new Set(activities.map((a) => a.id)));
  const messages = visibleMessagesFor(db.messages, user, ctx).map((m) => redactMessage(m, user));
  const counts = notificationCounts(db.messages, user, ctx);
  const theirs = db.classMessages.filter((r) => maySeeClassMessage(r, user));

  let classes: SchoolClass[];
  let teachers: Teacher[];
  if (seesWholeSchool(user)) {
    classes = db.classes;
    teachers = db.teachers;
  } else if (isClassStaff(user)) {
    const mine = [...viewerClassNames(user), ...taughtClassNames(user)];
    classes = db.classes.filter((c) => mine.includes(c.name));
    teachers = db.teachers.filter((t) => viewerStaffIds(user).includes(t.id) || teacherInScope(user, t));
  } else {
    const names = new Set(students.map((s) => s.className));
    classes = db.classes.filter((c) => names.has(c.name)).map((c) => ({ ...c, teacherIds: [], studentIds: c.studentIds.filter((id) => students.some((s) => s.id === id)) }));
    teachers = [];
  }

  const leaderboards: Record<string, LeaderboardResult> = {};
  for (const tf of TIMEFRAMES) for (const cat of LB_CATEGORIES) leaderboards[`${tf}:${cat}`] = buildLeaderboard(db.families, db.settings, user, tf, cat);

  const term = activeTermOf(db);
  const settings = user.role === 'admin' ? db.settings : { ...db.settings, flagThresholdPoints: 0, flagRapidAwardCount: 0 };
  const terms = user.role === 'admin' ? db.terms : db.terms.map(({ standings: _s, ...t }) => t as AcademicTerm).filter((t) => t.id === term?.id);

  const state: ClientState = {
    user: (({ passwordHash: _p, switchedOff: _s, ...u }) => ({ ...u, off }))(user as Actor & Partial<UserAccount> & { passwordHash?: string }),
    families,
    students,
    parents,
    teachers,
    classes,
    activities,
    messages,
    corrections,
    categoryRules: db.categoryRules,
    auditLogs: scopeAuditLogs(user, db.auditLogs).slice(0, 500),
    terms,
    settings,
    calendar: eventsForSections(db.calendar || [], viewerSections(user, db)).map(({ reminded: _r, ...e }) => e),
    ...voiceState(db, user),
    homework: isClassStaff(user) || seesWholeSchool(user) ? recentHomework(db).filter((h) => seesWholeSchool(user) || [...viewerClassNames(user), ...taughtClassNames(user)].includes(h.className)) : [],
    registers: isClassStaff(user) || seesWholeSchool(user) ? recentRegisters(db).filter((r) => seesWholeSchool(user) || [...viewerClassNames(user), ...taughtClassNames(user)].includes(r.className)) : [],
    classTeam: classTeam(db.teachers, classes.map((c) => c.name)),
    leaderboards,
    classMessages: theirs.filter((r, i) => i < 500 || isWaiting(r)),
    // the bell also counts what waits for this person's approval
    notifications: { ...counts, total: counts.total + theirs.filter((r) => mayApprove(r, user)).length }
  };
  if (user.role === 'admin' || user.role === 'section_admin') {
    state.accounts = db.users.filter((u) => user.role === 'admin' || accountInSection(db, user, u)).map((u) => ({ id: u.id, title: u.title, name: u.name, email: u.email, username: u.username, role: u.role, isActive: u.isActive !== false, linkedEntities: u.linkedEntities, phone: u.phone, phoneVerified: !!u.phoneVerifiedAt, whatsappOptIn: u.whatsappOptIn, whatsappOptInSource: u.whatsappOptInSource, ...(user.role === 'admin' ? { lastLoginAt: u.lastLoginAt, switchedOff: u.switchedOff, viewOnly: u.viewOnly } : {}) }));
  }
  if (user.role === 'admin') state.access = db.access;
  if (hides('leaderboard')) for (const k of Object.keys(leaderboards)) leaderboards[k] = { rankedFamilies: [], topThree: [], publicEnabled: false, scoresHidden: true, rankByFamily: {} };
  if (hides('points') && user.role !== 'teacher') {
    // a leader who also teaches keeps the classes they teach, and what a correction is about
    const own = new Set(home ? [] : taughtClassNames(user));
    const kids = new Set(students.filter((s) => own.has(s.className)).map((s) => s.id));
    const asked = new Set(home ? [] : corrections.map((c) => c.activityId));
    state.activities = activities.filter((a) => (!!a.studentId && kids.has(a.studentId)) || asked.has(a.id));
    state.homework = state.homework.filter((h) => own.has(h.className));
    state.registers = state.registers.filter((r) => own.has(r.className));
    state.families = state.families.map((f) => ({ ...f, weeklyScore: 0, monthlyScore: 0, termlyScore: 0, categoryScores: emptyCategoryScores(), children: f.children.map((c) => ({ ...c, impact: 0 })) }));
  }
  if (hides('families')) {
    state.parents = [];
    state.families = state.families.map((f) => ({ ...f, parentNames: '' }));
    state.accounts = state.accounts?.filter((a) => a.role !== 'parent');
  }
  if (hides('people')) state.accounts = undefined;
  if (hides('voice')) Object.assign(state, { polls: [], pollAnswers: [], voices: [] });
  if (hides('certificates')) Object.assign(state, { certificates: [], certificateTerm: undefined });
  return state;
};
