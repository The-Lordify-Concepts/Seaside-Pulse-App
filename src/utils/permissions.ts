// ============================================================
// PULSE – Role-based Permission Helpers
// ============================================================

import { can, type Feature } from '../../shared/access';
import {
  UserAccount,
  UserRole,
  Student,
  CorrectionRequest,
  PointEntry,
  Message,
  MessageAudienceType,
  AuditLogEntry
} from '../types/pulse';
import { designation } from '../../shared/privacy';
import { classTeacherClasses, jobsOf } from '../../shared/teaching';

/** Safe role getter */
const roleOf = (user: UserAccount | null | undefined): UserRole | null =>
  user?.role ?? null;

/** Admin always has full power */
export const isAdmin = (user: UserAccount | null | undefined): boolean =>
  roleOf(user) === 'admin';

export const isTeacher = (user: UserAccount | null | undefined): boolean =>
  roleOf(user) === 'teacher';

export const isSectionAdmin = (user: UserAccount | null | undefined): boolean =>
  roleOf(user) === 'section_admin';

/** Head of Schools, HR Manager, Managing Director */
export const isExecutive = (user: UserAccount | null | undefined): boolean =>
  roleOf(user) === 'executive';

/** Super admin, section admin or school leader. The server already limits each one to what they may see. */
export const isLeader = (user: UserAccount | null | undefined): boolean =>
  isAdmin(user) || isSectionAdmin(user) || isExecutive(user);

/** A school leader who also teaches some classes, on the same login. */
export const alsoTeaches = (user: UserAccount | null | undefined): boolean =>
  !!user && isLeader(user) && !!user.linkedEntities.taughtClasses?.length;

/** The classes someone teaches or looks after. For leaders, only those they teach themselves. */
export const myClassNames = (user: UserAccount | null | undefined): string[] =>
  !user ? [] : isTeacher(user) ? user.linkedEntities.assignedClasses || [] : isLeader(user) ? user.linkedEntities.taughtClasses || [] : [];

/** Has a class of their own to look after, so they get its class record. */
export const isClassTeacher = (user: UserAccount | null | undefined): boolean => classTeacherClasses(jobsOf(user)).length > 0;

/** Anyone who may give points: teachers, section admins, the super admin, and leaders who also teach. */
export const isAwarder = (user: UserAccount | null | undefined): boolean =>
  can(user, 'award') && (isAdmin(user) || isSectionAdmin(user) || isTeacher(user) || alsoTeaches(user));

/** What to call this person on screen. */
export const roleTitle = designation;

export const isParent = (user: UserAccount | null | undefined): boolean =>
  roleOf(user) === 'parent';

export const isStudent = (user: UserAccount | null | undefined): boolean =>
  roleOf(user) === 'student';

/** The switch behind each page. Pages without one (home, how points work) are always there. */
const PAGE: Record<string, Feature> = { communications: 'messages', calendar: 'calendar', leaderboard: 'leaderboard', 'point-records': 'points', reports: 'points', 'student-profile': 'points', corrections: 'corrections', certificates: 'certificates', voice: 'voice' };
export const canOpen = (user: UserAccount | null | undefined, page: string): boolean => {
  const f = page === 'parent-portal' && isLeader(user) ? 'families' : PAGE[page];
  return !f || can(user, f);
};

// ------------------------------------------------------------
// User / account management
// ------------------------------------------------------------
export const canManageUsers = (user: UserAccount | null | undefined): boolean =>
  isAdmin(user);

// ------------------------------------------------------------
// Awarding points
// ------------------------------------------------------------
/**
 * Teachers may only award points to students in their assigned classes.
 * Admins may award to anyone.
 */
export const canAwardPoints = (
  user: UserAccount | null | undefined,
  student?: Student | null
): boolean => {
  if (!user) return false;
  if (!isAwarder(user)) return false;
  if (isAdmin(user) || isSectionAdmin(user)) return true;
  if (!student) return true; // parent-participation style awards allowed for teachers in general UI

  return myClassNames(user).includes(student.className);
};

export const canBatchAwardPoints = (user: UserAccount | null | undefined): boolean =>
  isAwarder(user);

/**
 * Returns only the students the current user is allowed to award points to.
 */
export const getPermittedStudentsForAwarding = (
  user: UserAccount | null | undefined,
  allStudents: Student[]
): Student[] => {
  if (!user) return [];
  if (isAdmin(user) || isSectionAdmin(user)) return allStudents;
  return allStudents.filter((s) => myClassNames(user).includes(s.className));
};

// ------------------------------------------------------------
// Corrections
// ------------------------------------------------------------
export const canRequestCorrection = (
  user: UserAccount | null | undefined,
  activityFamilyId: string
): boolean => {
  if (!user || !isParent(user) || !can(user, 'askCorrections')) return false;
  const familyId = user.linkedEntities.familyId;
  return familyId === activityFamilyId;
};

/**
 * Teachers can resolve corrections only for awards they themselves made.
 * Admins can resolve any.
 */
export const canResolveCorrection = (
  user: UserAccount | null | undefined,
  _correction: CorrectionRequest,
  activity?: PointEntry | null
): boolean => {
  if (!user || !can(user, 'fixCorrections')) return false;
  if (isAdmin(user) || (isSectionAdmin(user) && !!activity)) return true;
  if (!isTeacher(user) && !alsoTeaches(user)) return false;
  if (!activity) return false;

  const teacherId = user.linkedEntities.teacherId || user.id;
  return activity.awardedByTeacherId === teacherId || activity.awardedByTeacherId === user.id;
};

// ------------------------------------------------------------
// Rules & Weights
// ------------------------------------------------------------
export const canEditRulesAndWeights = (user: UserAccount | null | undefined): boolean =>
  isAdmin(user);

// ------------------------------------------------------------
// Messaging
// ------------------------------------------------------------
export const canSendMessage = (
  user: UserAccount | null | undefined,
  audience: MessageAudienceType,
  _targetFilter?: string
): boolean => {
  // Teachers send assignments only; section admins message their own section
  if (isAdmin(user) || isExecutive(user)) return true;
  return isSectionAdmin(user) && audience !== 'all';
};

export const canSendSchoolWideMessage = (user: UserAccount | null | undefined): boolean =>
  isAdmin(user) || isExecutive(user);

export const canAcknowledgeMessage = (
  user: UserAccount | null | undefined,
  message: Message
): boolean => {
  if (!user || !isParent(user)) return false;
  if (!message.requiresAcknowledgement) return false;
  if (message.acknowledgedAt) return false;

  const familyId = user.linkedEntities.familyId;
  return message.recipientFamilyId === familyId || message.targetAudience === 'all';
};

// ------------------------------------------------------------
// Audit Logs
// ------------------------------------------------------------
export const canViewAuditLogs = (user: UserAccount | null | undefined): boolean =>
  isAdmin(user) || isTeacher(user);

export const canViewFullAuditLogs = (user: UserAccount | null | undefined): boolean =>
  isAdmin(user);

/**
 * Teachers only see logs related to their own actions or their classes.
 * Admins see everything.
 */
export const getPermittedAuditLogs = (
  user: UserAccount | null | undefined,
  logs: AuditLogEntry[]
): AuditLogEntry[] => {
  if (!user) return [];
  if (isAdmin(user)) return logs;
  if (!isTeacher(user)) return [];

  const teacherId = user.linkedEntities.teacherId || user.id;
  return logs.filter(
    (l) =>
      l.actorId === teacherId ||
      l.actorId === user.id ||
      (l.details && l.details.includes(user.name))
  );
};
