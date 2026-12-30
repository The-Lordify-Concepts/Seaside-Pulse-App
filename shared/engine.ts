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
import { allClassNames, familyTitleFromSurname, fullName, parseSchoolClass, tidyName } from './school';
import type {
  AcademicTerm,
  AppSettings,
  AuditLogEntry,
  CategoryId,
  CategoryRule,
  CorrectionRequest,
  Family,
  FamilyChild,
  LeaderboardCategory,
  Message,
  Parent,
  PointEntry,
  SchoolClass,
  Student,
  Teacher,
  Timeframe,
  UserAccount
} from '../src/types/pulse';
import { DEFAULT_SETTINGS, canSeeFamilyDetail, canSeeStudentDetail, emptyCategoryScores, publicFamilyView, scopeActivities, scopeAuditLogs, scopeCorrections, scopeFamilies, scopeParents, scopeStudents, viewerClassNames, viewerFamilyId, viewerStaffIds, type Viewer } from './privacy';
import { isMessageVisibleTo, notificationCounts, redactMessage, visibleMessagesFor } from './messages';
import { effectivePoints, evaluateAwardFlags, rankFamilies } from './points';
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
  auditLogs: AuditLogEntry[];
  terms: AcademicTerm[];
  settings: AppSettings;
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
const roleLabel = (u: Viewer) => (u.role === 'admin' ? 'School Admin' : u.role === 'teacher' ? 'Teacher' : u.role === 'student' ? 'Student' : 'Parent');
const staffIdOf = (u: Viewer) => u.linkedEntities?.teacherId || u.id;
const isAdmin = (u: Viewer) => u.role === 'admin';

// ------------------------------------------------------------
// Migration – makes databases created by older versions valid
// ------------------------------------------------------------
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
  if (addOpeningBalances(d)) d.families = scoreFamilies(d);
  return d;
};

// ------------------------------------------------------------
// Helpers operating on the db
// ------------------------------------------------------------
const activeTermOf = (db: DbState) => db.terms.find((t) => t.status === 'active');

const audit = (db: DbState, actor: Actor, action: string, details: string, related?: { familyId?: string; studentId?: string }) => {
  db.auditLogs.unshift({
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
  // keep the stored log bounded
  if (db.auditLogs.length > 5000) db.auditLogs.length = 5000;
};

const denied = (db: DbState, actor: Actor, details: string, message: string): ActionResult => {
  audit(db, actor, 'SECURITY_PERMISSION_DENIED', details);
  return fail(message);
};

const visCtx = (db: DbState) => ({ families: db.families, students: db.students });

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
}

const canAwardToStudent = (actor: Actor, s: Student) => isAdmin(actor) || (actor.role === 'teacher' && viewerClassNames(actor).includes(s.className));
const canAwardToFamily = (actor: Actor, f: Family) =>
  isAdmin(actor) || (actor.role === 'teacher' && f.children.some((c) => viewerClassNames(actor).includes(c.className)));

const award = (db: DbState, actor: Actor, a: AwardArgs): ActionResult<{ activity: PointEntry }> => {
  if (actor.role !== 'teacher' && actor.role !== 'admin') return denied(db, actor, `${actor.name} (${actor.role}) tried to award points.`, 'Only teachers and administrators can award points.') as ActionResult<{ activity: PointEntry }>;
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
      `You can only award points to students in your assigned classes (${viewerClassNames(actor).join(', ') || 'none yet'}).`
    ) as ActionResult<{ activity: PointEntry }>;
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
    awardedByRole: isAdmin(actor) ? 'admin' : 'teacher',
    categoryId: a.categoryId,
    categoryName: rule?.name || a.categoryId,
    categoryType: rule?.type || (student ? 'student' : 'parent'),
    title,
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
    senderRole: isAdmin(actor) ? 'admin' : 'teacher',
    recipientFamilyId: familyId,
    recipientStudentId: student?.id,
    recipientName: family.displayTitle,
    targetAudience: 'family',
    title: `Points Awarded: ${pts > 0 ? '+' : ''}${pts} pts for ${student ? student.name : 'Parent Participation'}`,
    body: `${title}${activity.description ? `. ${activity.description}` : ''}. Credited by ${actor.name} to your family Impact Score.`,
    priority: 'personal',
    channels: ['app'],
    sentAt: activity.timestamp,
    relatedStudentId: student?.id,
    relatedChildName: student?.name,
    isAutomated: true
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
  return ok(`+${a.points} pts awarded to ${done} student${done === 1 ? '' : 's'}${skipped ? ` (${skipped} skipped – outside your classes or inactive)` : ''}.`, { done, skipped }, skipped ? 'info' : 'success');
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

const resolveCorrection = (db: DbState, actor: Actor, a: { correctionId: string; decision: 'resolved' | 'declined'; note: string; pointsDelta?: number }): ActionResult => {
  const c = db.corrections.find((x) => x.id === a.correctionId);
  if (!c) return fail('That request could not be found.');
  if (c.status !== 'pending') return fail('This request has already been resolved.');
  if (a.decision !== 'resolved' && a.decision !== 'declined') return fail('Choose whether to approve or decline.');
  const act = db.activities.find((x) => x.id === c.activityId);
  const isOwn = !!act && viewerStaffIds(actor).includes(act.awardedByTeacherId);
  if (!(isAdmin(actor) || (actor.role === 'teacher' && isOwn))) {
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
    senderRole: isAdmin(actor) ? 'admin' : 'teacher',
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
  if (!isAdmin(actor)) return denied(db, actor, `Unauthorized attempt by ${actor.name} (${actor.role}) to override a point entry.`, 'Only School Administrators can override point entries.');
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
  const delta = after - before;
  return ok(`Entry updated (${delta >= 0 ? '+' : ''}${delta} points).`);
};

const reviewFlag = (db: DbState, actor: Actor, a: { activityId: string; note?: string }): ActionResult => {
  if (!isAdmin(actor)) return fail('Only School Administrators can review flagged awards.');
  const e = db.activities.find((x) => x.id === a.activityId);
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
}

const sendMessage = (db: DbState, actor: Actor, a: SendArgs): ActionResult<{ message: Message }> => {
  if (actor.role !== 'teacher' && actor.role !== 'admin') return denied(db, actor, `${actor.name} (${actor.role}) tried to send a message.`, 'Only staff can send messages.') as ActionResult<{ message: Message }>;
  const title = String(a.title || '').trim();
  const body = String(a.body || '').trim();
  if (!title || !body) return fail('Please add a headline and some message content.') as ActionResult<{ message: Message }>;
  const audience = a.targetAudience;
  if (!['all', 'class', 'year', 'family', 'individual', 'student', 'staff'].includes(audience)) return fail('Choose who the message is for.') as ActionResult<{ message: Message }>;

  if (actor.role === 'teacher') {
    const mine = viewerClassNames(actor);
    let allowed = false;
    if (audience === 'class') allowed = !!a.targetFilter && mine.includes(a.targetFilter);
    else if (audience === 'family') {
      const f = db.families.find((x) => x.id === a.recipientFamilyId);
      allowed = !!f && canSeeFamilyDetail(actor, f);
    } else if (audience === 'student') {
      const s = db.students.find((x) => x.id === a.recipientStudentId);
      allowed = !!s && canSeeStudentDetail(actor, s);
    } else if (audience === 'individual') {
      const p = db.parents.find((x) => x.id === a.recipientParentId);
      const f = p && db.families.find((x) => x.id === p.familyId);
      allowed = !!f && canSeeFamilyDetail(actor, f);
    } else if (audience === 'staff') allowed = true;
    if (!allowed) {
      return denied(db, actor, `Unauthorized message dispatch attempt by ${actor.name} to audience "${audience}${a.targetFilter ? `: ${a.targetFilter}` : ''}".`, 'Teachers can message their own classes, and the students and families in them – not the whole school or other classes.') as ActionResult<{ message: Message }>;
    }
  }

  // Never report "delivered" for a class, year group or person that does not exist
  const exists =
    audience === 'class' ? db.classes.some((c) => c.name === a.targetFilter && !c.isArchived)
    : audience === 'year' ? db.students.some((s) => s.yearGroup === a.targetFilter && s.isActive !== false)
    : audience === 'family' ? db.families.some((f) => f.id === a.recipientFamilyId)
    : audience === 'student' ? db.students.some((s) => s.id === a.recipientStudentId)
    : audience === 'individual' ? db.parents.some((p) => p.id === a.recipientParentId)
    : true;
  if (!exists) return fail(audience === 'year' ? 'Choose a year group that has students in it.' : 'Choose who the message is for.') as ActionResult<{ message: Message }>;

  const needsAction = !!a.requiresAcknowledgement && audience !== 'student' && audience !== 'staff';
  const maxPts = isAdmin(actor) ? 10 : 5;
  const now = new Date().toISOString();
  const cls = audience === 'class' ? db.classes.find((c) => c.name === a.targetFilter) : undefined;
  const message: Message = {
    id: uid('msg'),
    sender: actor.name,
    senderId: actor.id,
    senderRole: isAdmin(actor) ? 'admin' : 'teacher',
    recipientFamilyId: a.recipientFamilyId,
    recipientStudentId: a.recipientStudentId,
    recipientParentId: a.recipientParentId,
    recipientName: a.recipientName,
    targetAudience: audience,
    targetFilter: a.targetFilter,
    targetClassId: cls?.id,
    title,
    body,
    priority: a.priority || 'general',
    channels: a.channels?.includes('app') ? a.channels : ['app', ...(a.channels || [])],
    sentAt: now,
    requiresAcknowledgement: needsAction,
    pointsOnAcknowledge: needsAction ? clamp(Math.round(Number(a.pointsOnAcknowledge ?? 5)) || 5, 1, maxPts) : undefined,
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
  next.publicTopCount = clamp(Math.round(Number(next.publicTopCount)) || 3, 1, 10);
  next.flagThresholdPoints = clamp(Math.round(Number(next.flagThresholdPoints)) || 25, 5, 500);
  next.flagRapidAwardCount = clamp(Math.round(Number(next.flagRapidAwardCount)) || 3, 2, 20);
  next.showPublicLeaderboard = !!next.showPublicLeaderboard;
  next.showScoresOnPublicLeaderboard = !!next.showScoresOnPublicLeaderboard;
  next.showChildFirstNamesOnPublicLeaderboard = !!next.showChildFirstNamesOnPublicLeaderboard;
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
  if (actor.role !== 'admin' && actor.role !== 'teacher') return ok('', undefined, 'info');
  const action = a.kind === 'family' ? 'VIEW_FAMILY_RECORD' : 'VIEW_STUDENT_RECORD';
  const tenMin = Date.now() - 10 * 60 * 1000;
  const related = a.kind === 'family' ? { familyId: a.id } : { studentId: a.id };
  // access check: teachers can only "view" records they are allowed to see
  if (actor.role === 'teacher') {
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
  const d = requireAdmin(db, actor, 'edit a student');
  if (d) return d;
  const s = db.students.find((x) => x.id === a.id);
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
  const d = requireAdmin(db, actor, 'change a student status');
  if (d) return d;
  const s = db.students.find((x) => x.id === a.id);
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
  const d = requireAdmin(db, actor, 'change a phone number');
  if (d) return d;
  const user = db.users.find((u) => u.id === a.userId);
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
  const d = requireAdmin(db, actor, 'reset a password');
  if (d) return d;
  const user = db.users.find((u) => u.id === a.userId);
  if (!user) return fail('Account not found.');
  if (user.id === actor.id) return fail('To change your own password, use Change password in your account menu.');
  if (user.isActive === false) return fail('This account is deactivated. Reactivate it first.');
  (user as { passwordHash?: string }).passwordHash = undefined;
  user.mustChangePassword = true;
  audit(db, actor, 'RESET_PASSWORD', `Reset the password for ${user.name} (${user.role}).`, {});
  return ok(`Password reset for ${user.name}. Give them the temporary password shown next.`);
};

/** A person turns their own WhatsApp alerts on or off. */
const setNotificationPrefs = (db: DbState, actor: Actor, a: { whatsapp: boolean }): ActionResult => {
  const user = db.users.find((u) => u.id === actor.id);
  if (!user) return fail('Account not found.');
  if (!user.phone) return fail('There is no phone number on your account yet. Please ask the school office to add it.');
  user.whatsappOptIn = !!a.whatsapp;
  user.whatsappOptInSource = a.whatsapp ? 'self' : undefined;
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

const setTeacherClasses = (db: DbState, teacherId: string, classNames: string[]) => {
  const t = db.teachers.find((x) => x.id === teacherId);
  if (!t) return;
  t.assignedClasses = classNames;
  db.classes.forEach((c) => {
    c.teacherIds = classNames.includes(c.name) ? Array.from(new Set([...c.teacherIds, teacherId])) : c.teacherIds.filter((id) => id !== teacherId);
  });
  db.users.forEach((u) => {
    if (u.role === 'teacher' && u.linkedEntities?.teacherId === teacherId) u.linkedEntities = { ...u.linkedEntities, assignedClasses: classNames };
  });
};

const addTeacher = (db: DbState, actor: Actor, a: { name: string; email: string; assignedClasses?: string[] }): ActionResult<{ newUserIds: string[] }> => {
  const d = requireAdmin(db, actor, 'add a teacher');
  if (d) return d as ActionResult<{ newUserIds: string[] }>;
  const name = String(a.name || '').trim();
  if (!name) return fail('Please enter the teacher’s name.') as ActionResult<{ newUserIds: string[] }>;
  const classes = (a.assignedClasses || []).filter((c) => db.classes.some((k) => k.name === c));
  const teacher: Teacher = { id: uid('teach'), name, email: String(a.email || '').trim(), assignedClasses: [], isActive: true };
  const r = createUser(db, { name, email: teacher.email || '', role: 'teacher', linkedEntities: { teacherId: teacher.id, assignedClasses: classes } });
  if (typeof r === 'string') return fail(r) as ActionResult<{ newUserIds: string[] }>;
  db.teachers.push(teacher);
  setTeacherClasses(db, teacher.id, classes);
  audit(db, actor, 'ADD_TEACHER', `Added teacher ${name} (${classes.join(', ') || 'no classes yet'}).`);
  return ok(`${name} added.`, { newUserIds: [r.id] });
};

const assignTeacher = (db: DbState, actor: Actor, a: { teacherId: string; classNames: string[] }): ActionResult => {
  const d = requireAdmin(db, actor, 'assign classes');
  if (d) return d;
  const t = db.teachers.find((x) => x.id === a.teacherId);
  if (!t) return fail('Teacher not found.');
  const names = (a.classNames || []).filter((c) => db.classes.some((k) => k.name === c && !k.isArchived));
  setTeacherClasses(db, t.id, names);
  audit(db, actor, 'ASSIGN_CLASSES', `Assigned ${t.name} to: ${names.join(', ') || 'no classes'}.`);
  return ok(`${t.name} now teaches ${names.join(', ') || 'no classes'}.`);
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

const createClass = (db: DbState, actor: Actor, a: { name: string; yearGroup?: string }): ActionResult => {
  const d = requireAdmin(db, actor, 'create a class');
  if (d) return d;
  const name = String(a.name || '').trim();
  if (!name) return fail('Please name the class (for example “4B”).');
  if (db.classes.some((c) => c.name.toLowerCase() === name.toLowerCase())) return fail('A class with that name already exists.');
  db.classes.push({ id: `class-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`, name, yearGroup: String(a.yearGroup || '').trim() || 'Year 1', teacherIds: [], studentIds: [] });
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
}

/** Passwords are hashed one at a time, so an import is sent in small batches. */
export const IMPORT_BATCH = 50;
const IMPORT_MAX = 100;
const rowLine = (a: { offset?: number }, i: number) => (Number(a.offset) || 0) + i + 2;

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
    if (fam && !explicitFamily && hasParentLogin(db, fam.id)) return void errors.push(`Row ${line}: ${fam.displayTitle} already has parents signed in, so ${name} was not added to it automatically. If ${name} is their child, put exactly “${fam.displayTitle}” in the Family column. If not, use a different family name, for example “${fam.displayTitle} (${name.split(' ')[0]})”.`);
    if (!fam) {
      fam = { id: uid('fam'), displayTitle: famName, parentNames: '', children: [], weeklyScore: 0, monthlyScore: 0, termlyScore: 0, categoryScores: emptyCategoryScores(), ...(explicitFamily ? { reviewed: true } : { autoFromSurname: true, reviewed: false }) };
      db.families.push(fam);
    }
    const student: Student = { id: uid('stu'), name, familyId: fam.id, className: cls.name, classId: cls.id, yearGroup: String(r.yearGroup || '').trim() || cls.yearGroup, isActive: true };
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
export interface TeacherImportRow { name: string; email?: string; classes?: string }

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

const importTeachers = (db: DbState, actor: Actor, a: { rows: TeacherImportRow[]; offset?: number }): ActionResult<{ added: number; errors: string[] }> => {
  const d = requireAdmin(db, actor, 'import teachers');
  if (d) return { ...d, data: { added: 0, errors: [d.message] } };
  if ((a.rows || []).length > IMPORT_MAX) return { ...fail(`Send at most ${IMPORT_MAX} rows at a time.`), data: { added: 0, errors: [`Send at most ${IMPORT_MAX} rows at a time.`] } };
  const errors: string[] = [];
  let added = 0;
  (a.rows || []).forEach((r, i) => {
    const line = rowLine(a, i);
    const name = String(r.name || '').trim();
    if (!name) return void errors.push(`Row ${line}: name is missing.`);
    const email = String(r.email || '').trim();
    if (db.teachers.some((t) => t.isActive !== false && ((email && (t.email || '').toLowerCase() === email.toLowerCase()) || t.name.toLowerCase() === name.toLowerCase()))) return void errors.push(`Row ${line}: ${name} is already a teacher.`);
    const wanted = String(r.classes || '').split(/[;|,\/&]+|\band\b/i).map((x) => x.trim()).filter(Boolean);
    const classNames: string[] = [];
    let lastBase = '';
    const addClass = (c: { name: string }) => { if (!classNames.includes(c.name)) classNames.push(c.name); };
    const ensure = (pc: { name: string; base: string; section: string; arm?: string }) => {
      let c = db.classes.find((k) => k.name.toLowerCase() === pc.name.toLowerCase() && !k.isArchived);
      if (!c) {
        c = { id: `class-${pc.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`, name: pc.name, yearGroup: pc.base, section: pc.section, arm: pc.arm, teacherIds: [], studentIds: [] };
        db.classes.push(c);
      }
      return c;
    };
    wanted.forEach((w) => {
      // "Beta" on its own continues the class before it: "Year 7 Alpha / Beta"
      const token = /^(alpha|beta|a|b)$/i.test(w) && lastBase ? `${lastBase} ${w}` : w;
      let pc = parseSchoolClass(token);
      if (pc && 'error' in pc && /needs an arm/.test(pc.error)) {
        // "Year 8" with no arm means both arms
        const both = ['Alpha', 'Beta'].map((arm) => parseSchoolClass(token, arm)).filter((x): x is Exclude<typeof x, null | { error: string }> => !!x && !('error' in x));
        both.forEach((x) => { addClass(ensure(x)); lastBase = x.base; });
        return;
      }
      if (pc && 'error' in pc) return void errors.push(`Row ${line}: ${pc.error} (${name} was not given “${w}”).`);
      if (pc) { addClass(ensure(pc)); lastBase = pc.base; return; }
      const c = db.classes.find((k) => k.name.toLowerCase() === w.toLowerCase() && !k.isArchived);
      if (c) addClass(c);
      else errors.push(`Row ${line}: class “${w}” is not a Seaside class, so ${name} was not given it.`);
    });
    const teacher: Teacher = { id: uid('teach'), name, email, assignedClasses: [], isActive: true };
    const u = createUser(db, { name, email, role: 'teacher', linkedEntities: { teacherId: teacher.id, assignedClasses: classNames } });
    if (typeof u === 'string') return void errors.push(`Row ${line}: ${name} could not be added (${u})`);
    db.teachers.push(teacher);
    setTeacherClasses(db, teacher.id, classNames);
    added++;
  });
  if (added) audit(db, actor, 'IMPORT_TEACHERS', `Imported ${added} teacher${added === 1 ? '' : 's'} from CSV (${errors.length} note${errors.length === 1 ? '' : 's'}).`);
  return ok(added ? `${added} teacher${added === 1 ? '' : 's'} imported.` : 'No teachers were imported.', { added, errors }, added ? 'success' : 'warning');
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

const SAMPLE_ADMIN_IDS = ['user-admin-shaw'];

/** Removes the sample school and anything imported so far: everyone except the real administrators.
 *  Classes that were set up for the real school (they have a section) are kept, emptied. */
const clearSampleData = (db: DbState, actor: Actor, a: { confirm?: string }): ActionResult => {
  const d = requireAdmin(db, actor, 'clear the school data');
  if (d) return d;
  if (String(a.confirm || '').trim().toUpperCase() !== 'CLEAR') return fail('Type CLEAR to confirm.');
  const keepUsers = db.users.filter((u) => u.role === 'admin' && !(SAMPLE_ADMIN_IDS.includes(u.id) && u.id !== actor.id));
  if (!keepUsers.some((u) => u.id === actor.id)) return fail('Your own account could not be found.');
  const counts = { families: db.families.length, students: db.students.length, parents: db.parents.length, teachers: db.teachers.length, accounts: db.users.length - keepUsers.length };
  db.users = keepUsers;
  db.families = [];
  db.students = [];
  db.parents = [];
  db.teachers = [];
  db.activities = [];
  db.messages = [];
  db.corrections = [];
  db.classes = db.classes.filter((c) => !!c.section).map((c) => ({ ...c, teacherIds: [], studentIds: [] }));
  const dbx = db as DbState & { sessions?: { userId: string }[]; avatars?: Record<string, number>; outbox?: unknown[]; otps?: unknown[] };
  const keepIds = new Set(keepUsers.map((u) => u.id));
  if (dbx.sessions) dbx.sessions = dbx.sessions.filter((x) => keepIds.has(x.userId));
  dbx.avatars = Object.fromEntries(Object.entries(dbx.avatars || {}).filter(([k]) => k.startsWith('admin:') && keepIds.has(k.slice(6))));
  dbx.outbox = [];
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
  addTeacher,
  assignTeacher,
  setAccountActive,
  createClass,
  setupSchoolClasses,
  confirmFamily,
  moveStudent,
  clearSampleData,
  archiveClass,
  importStudents,
  importParents,
  importTeachers,
  setUsername,
  resetUsername,
  triggerAlert
} as const;

export type ActionName = keyof typeof ACTIONS;

export const isActionName = (n: unknown): n is ActionName => typeof n === 'string' && Object.prototype.hasOwnProperty.call(ACTIONS, n);

/** Runs one action against the db (mutates it). Always returns a result; never throws for bad input. */
export const runAction = (db: DbState, actor: Actor, name: ActionName, args: unknown): ActionResult => {
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const result = (ACTIONS[name] as any)(db, actor, (args || {}) as any) as ActionResult;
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

export const buildLeaderboard = (all: Family[], settings: AppSettings, viewer: Viewer, timeframe: Timeframe, category: LeaderboardCategory): LeaderboardResult => {
  const ranked = rankFamilies(all, timeframe, category);
  const topCount = clamp(settings.publicTopCount, 1, 10);
  const staff = viewer.role === 'admin' || viewer.role === 'teacher';
  const publicEnabled = settings.showPublicLeaderboard || staff;
  const scoresHidden = !settings.showScoresOnPublicLeaderboard && !staff;

  const topItems = ranked.filter((r) => r.rank <= topCount && r.score > 0);
  const topThree = publicEnabled ? topItems.map((r) => ({ family: staff ? scopeFamily0(viewer, r.family, settings) : publicFamilyView(r.family, settings), score: scoresHidden ? 0 : r.score, rank: r.rank })) : [];

  let rankedFamilies: LeaderboardResult['rankedFamilies'] = [];
  if (viewer.role === 'admin') rankedFamilies = ranked;
  else if (viewer.role === 'teacher') rankedFamilies = ranked.filter((r) => canSeeFamilyDetail(viewer, r.family)).map((r) => ({ ...r, deltaPoints: 0 }));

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
  leaderboards: Record<string, LeaderboardResult>;
  notifications: ReturnType<typeof notificationCounts>;
  /** Admin only */
  accounts?: { id: string; name: string; email: string; username?: string; role: string; isActive: boolean; linkedEntities: UserAccount['linkedEntities']; phone?: string; phoneVerified?: boolean; whatsappOptIn?: boolean; whatsappOptInSource?: string }[];
}

/** Builds the full payload for one viewer. Nothing outside it ever reaches that viewer's browser. */
export const buildClientState = (stored: DbState, user: Actor & Partial<UserAccount>): ClientState => {
  // worked out at the moment of viewing, so "this week" is right even when nothing was saved since
  const db: DbState = { ...stored, families: scoreFamilies(stored).map((f) => ({ ...f, parentNames: f.parentNames || linkedParentNames(stored, f.id) })) };
  const ctx = visCtx(db);
  const families = scopeFamilies(user, db.families);
  const students = scopeStudents(user, db.students);
  const parents = scopeParents(user, db.parents, db.families);
  const activities = scopeActivities(user, db.activities, db.students, db.families);
  const corrections = scopeCorrections(user, db.corrections, new Set(activities.map((a) => a.id)));
  const messages = visibleMessagesFor(db.messages, user, ctx).map((m) => redactMessage(m, user));

  let classes: SchoolClass[];
  let teachers: Teacher[];
  if (user.role === 'admin') {
    classes = db.classes;
    teachers = db.teachers;
  } else if (user.role === 'teacher') {
    const mine = viewerClassNames(user);
    classes = db.classes.filter((c) => mine.includes(c.name));
    teachers = db.teachers.filter((t) => viewerStaffIds(user).includes(t.id));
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
    user: (({ passwordHash: _p, ...u }) => u)(user as Actor & { passwordHash?: string }),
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
    leaderboards,
    notifications: notificationCounts(db.messages, user, ctx)
  };
  if (user.role === 'admin') {
    state.accounts = db.users.map((u) => ({ id: u.id, name: u.name, email: u.email, username: u.username, role: u.role, isActive: u.isActive !== false, linkedEntities: u.linkedEntities, phone: u.phone, phoneVerified: !!u.phoneVerifiedAt, whatsappOptIn: u.whatsappOptIn, whatsappOptInSource: u.whatsappOptInSource }));
  }
  return state;
};
