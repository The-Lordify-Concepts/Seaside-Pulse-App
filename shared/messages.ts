// ============================================================
// PULSE – message visibility, read state & confirmations
// One source of truth for the Communications page, the header bell,
// the Parent Portal, the Student Dashboard and the API server.
// ============================================================
import { mayCheckHomework } from './homework';
import { classTeacherClasses, jobsOf } from './teaching';
import type { ClassMessage, Family, Message, SchoolClass, Student } from '../src/types/pulse';
import { designation, isClassStaff, seesWholeSchool, viewerClassNames, viewerFamilyId, viewerSection, viewerStaffIds, type Viewer } from './privacy';
import { sectionOfClass } from './school';

export type PriorityLevel = 'critical' | 'important' | 'general' | 'personal';

/** Maps legacy priority names (urgent/high/normal) onto the four shown in the UI. */
export const normalizePriority = (p: Message['priority']): PriorityLevel => {
  switch (p) {
    case 'critical':
    case 'urgent':
      return 'critical';
    case 'important':
    case 'high':
      return 'important';
    case 'personal':
      return 'personal';
    default:
      return 'general';
  }
};

export type MessageKind = 'school' | 'class' | 'family' | 'confirmation' | 'reply' | 'automated' | 'direct';

export const messageKind = (m: Message): MessageKind => {
  if (m.replyToId || m.senderRole === 'parent') return 'reply';
  if (m.requiresAcknowledgement) return 'confirmation';
  if (m.isAutomated) return 'automated';
  if (m.targetAudience === 'all') return 'school';
  if (m.targetAudience === 'class' || m.targetAudience === 'year') return 'class';
  if (m.targetAudience === 'family') return 'family';
  return 'direct';
};

export const KIND_LABEL: Record<MessageKind, string> = {
  school: 'School announcement',
  class: 'Class message',
  family: 'Family message',
  confirmation: 'Needs your confirmation',
  reply: 'Reply',
  automated: 'Automated notice',
  direct: 'Direct message'
};

export interface VisibilityContext {
  families: Family[];
  students: Student[];
  /** Needed only for classes whose name does not show their section */
  classes?: SchoolClass[];
}

const sectionsOf = (classNames: string[], ctx: VisibilityContext) =>
  classNames.map((name) => sectionOfClass(ctx.classes?.find((c) => c.name === name) || { name }));

const addressedToFamily = (m: Message, familyId: string | undefined, childClasses: string[], childYears: string[], childSections: (string | undefined)[], userId: string, parentId?: string) => {
  if (!familyId) return false;
  if (m.senderRole === 'parent') return false;
  return (
    m.targetAudience === 'all' ||
    (m.targetAudience === 'section' && !!m.targetFilter && childSections.includes(m.targetFilter)) ||
    m.recipientFamilyId === familyId ||
    (!!m.recipientParentId && (m.recipientParentId === parentId || m.recipientParentId === userId)) ||
    (m.targetAudience === 'class' && childClasses.includes(m.targetFilter || '')) ||
    (m.targetAudience === 'year' && childYears.includes(m.targetFilter || ''))
  );
};

export const isMessageVisibleTo = (m: Message, user: Viewer | null | undefined, ctx: VisibilityContext): boolean => {
  if (!user) return false;
  if (seesWholeSchool(user)) return true;
  if (m.automatedType === 'quiet_teachers') return user.role === 'section_admin' && m.targetFilter === viewerSection(user); // about teachers, never to them

  // polls are for parents only; certificates concern parents and students
  if (m.automatedType === 'poll' && user.role !== 'parent') return false;
  if (m.automatedType === 'certificates' && user.role !== 'parent' && user.role !== 'student') return false;

  if (user.role === 'parent') {
    const fid = viewerFamilyId(user);
    const family = ctx.families.find((f) => f.id === fid);
    const classes = (family?.children || []).map((c) => c.className);
    const years = (family?.children || []).map((c) => c.yearGroup);
    if (m.senderId === user.id) return true; // my own replies
    // homework in an optional subject none of my children in that class take
    const skipped = m.assignment?.notFor;
    if (skipped && !(family?.children || []).some((c) => c.className === m.assignment!.className && !skipped.includes(c.id))) return false;
    const sections = m.targetAudience === 'section' ? sectionsOf(classes, ctx) : [];
    return addressedToFamily(m, fid, classes, years, sections, user.id, user.linkedEntities?.parentId);
  }

  if (isClassStaff(user)) {
    const ids = viewerStaffIds(user);
    if (m.targetAudience === 'staff' && m.senderRole !== 'parent') { // from the school's leadership to teachers
      if (ids.includes(m.senderId)) return true;
      if (m.recipientStaffId) return ids.includes(m.recipientStaffId);
      return !m.targetFilter || sectionsOf(viewerClassNames(user), ctx).includes(m.targetFilter);
    }
    if (m.isAutomated) return false; // system notices stay out of the teacher inbox
    if (ids.includes(m.senderId)) return true; // messages I sent
    // what class teachers write to parents, and the answers, are open to the head of their section
    if (m.fromClassTeacher && user.role === 'section_admin' && viewerClassNames(user).includes(m.fromClassTeacher)) return true;
    if (m.targetAudience === 'all' && m.senderRole !== 'parent') return true; // school-wide announcements
    // homework someone else posted: for whoever ticks it, and for the class teacher
    if (m.assignment && (mayCheckHomework(user as Parameters<typeof jobsOf>[0], m.assignment.className, m.assignment.subject) || classTeacherClasses(jobsOf(user as Parameters<typeof jobsOf>[0])).includes(m.assignment.className))) return true;
    if (m.senderRole === 'parent') {
      // replies from the families of my students
      if (m.recipientStaffId && ids.includes(m.recipientStaffId)) return true;
      const mine = viewerClassNames(user);
      const fam = ctx.families.find((f) => f.id === m.senderFamilyId);
      return !!fam && (fam.children || []).some((c) => mine.includes(c.className)) && !m.recipientStaffId;
    }
    if (user.role === 'section_admin') { // oversees what goes out to their section
      if (m.targetAudience === 'section') return m.targetFilter === viewerSection(user);
      if (m.targetAudience === 'class') return viewerClassNames(user).includes(m.targetFilter || '');
    }
    return false;
  }

  if (user.role === 'student') {
    if (m.senderRole === 'parent') return false;
    if (m.requiresAcknowledgement || m.fromClassTeacher) return false; // for parents, not for children
    const sid = user.linkedEntities?.studentId;
    if (sid && m.assignment?.notFor?.includes(sid)) return false; // a subject I do not take
    if (m.targetAudience === 'all') return true;
    if (m.targetAudience === 'section') return sectionsOf([user.linkedEntities?.className || ''], ctx).includes(m.targetFilter);
    if (m.recipientStudentId && m.recipientStudentId === sid) return true;
    if (m.targetAudience === 'class') {
      return m.targetFilter === user.linkedEntities?.className || (!!m.targetClassId && m.targetClassId === user.linkedEntities?.classId);
    }
    if (m.targetAudience === 'year') return m.targetFilter === user.linkedEntities?.yearGroup;
    return false;
  }
  return false;
};

export const visibleMessagesFor = (messages: Message[], user: Viewer | null | undefined, ctx: VisibilityContext): Message[] =>
  messages.filter((m) => isMessageVisibleTo(m, user, ctx)).sort((a, b) => new Date(b.sentAt).getTime() - new Date(a.sentAt).getTime());

// ---------- What class teachers write to parents ----------
/** Whose approval is missing: first the head of the section, then the Head of Schools. */
export const mayApprove = (r: ClassMessage, user: Viewer | null | undefined): boolean =>
  r.status === 'section' ? !!r.section && viewerSection(user) === r.section
    : r.status === 'head' ? user?.role === 'executive' && designation(user) === 'Head of Schools'
    : false;
/** The teacher who wrote it, the head of that section, and everyone who leads the whole school. */
export const maySeeClassMessage = (r: ClassMessage, user: Viewer | null | undefined): boolean =>
  seesWholeSchool(user) || (!!r.section && viewerSection(user) === r.section) || (user?.role === 'teacher' && viewerStaffIds(user).includes(r.byId));
export const isWaiting = (r: ClassMessage): boolean => r.status === 'section' || r.status === 'head';

export const isReadBy = (m: Message, user: Viewer | null | undefined): boolean => !!user && (!!m.readBy?.[user.id] || m.senderId === user.id);

export const hasFamilyAcknowledged = (m: Message, familyId: string | undefined): boolean =>
  !!familyId && (!!m.acknowledgements?.some((a) => a.familyId === familyId));

/** Parent-only: does this message still need the family's confirmation? */
export const needsConfirmationFrom = (m: Message, user: Viewer | null | undefined, ctx: VisibilityContext): boolean => {
  if (!user || user.role !== 'parent') return false;
  if (!m.requiresAcknowledgement) return false;
  if (!isMessageVisibleTo(m, user, ctx)) return false;
  return !hasFamilyAcknowledged(m, viewerFamilyId(user));
};

export interface NotificationCounts {
  unread: number;
  confirmations: number;
  /** Number shown in the header bell (each message counted once) */
  total: number;
}

export const notificationCounts = (messages: Message[], user: Viewer | null | undefined, ctx: VisibilityContext): NotificationCounts => {
  const visible = visibleMessagesFor(messages, user, ctx);
  const unread = visible.filter((m) => !isReadBy(m, user)).length;
  const confirmations = visible.filter((m) => needsConfirmationFrom(m, user, ctx)).length;
  const total = visible.filter((m) => !isReadBy(m, user) || needsConfirmationFrom(m, user, ctx)).length;
  return { unread, confirmations, total };
};

/**
 * What a viewer receives for a message: only their own read receipt, and for parents
 * only their own family's confirmation (never another family's).
 */
export const redactMessage = (m: Message, user: Viewer | null | undefined): Message => {
  if (!user || seesWholeSchool(user)) return m;
  const fid = viewerFamilyId(user);
  const copy: Message = { ...m };
  copy.readBy = m.readBy?.[user.id] ? { [user.id]: m.readBy[user.id] } : undefined;
  if (copy.assignment?.notFor) copy.assignment = { ...copy.assignment, notFor: undefined }; // about other children
  if (user.role === 'parent') copy.acknowledgements = (m.acknowledgements || []).filter((a) => a.familyId === fid);
  else if (isClassStaff(user)) {
    // teachers see who confirmed only on messages they sent themselves
    if (!viewerStaffIds(user).includes(m.senderId)) copy.acknowledgements = undefined;
  } else copy.acknowledgements = undefined;
  return copy;
};
