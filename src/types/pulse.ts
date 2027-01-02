// ============================================================
// PULSE – Core Type Definitions
// ============================================================

/** 'admin' is the super admin. 'section_admin' runs one section (linkedEntities.section). 'executive' is
 *  the Head of Schools, HR Manager or Managing Director: sees everything, may message and reject awards. */
export type UserRole = 'student' | 'parent' | 'teacher' | 'admin' | 'section_admin' | 'executive';

export type CategoryId =
  | 'attendance_punctuality'
  | 'assignments'
  | 'projects'
  | 'behaviour_character'
  | 'participation'
  | 'pta_meetings' // shown as Open Day Attendance; the stored id is kept so older records still count
  | 'event_attendance'
  | 'communication'
  | 'volunteering';

export type Timeframe = 'weekly' | 'monthly' | 'termly';

export type LeaderboardCategory =
  | 'overall'
  | 'punctuality'
  | 'assignments'
  | 'behaviour'
  | 'parent_participation'
  | 'most_improved'
  | 'character';

export type MessagePriority = 'urgent' | 'high' | 'normal' | 'personal' | 'general' | 'important' | 'critical';
export type MessageChannel = 'app' | 'email' | 'sms' | 'whatsapp';
export type MessageAudienceType = 'all' | 'section' | 'class' | 'year' | 'family' | 'individual' | 'student' | 'staff';

export type PointStatus = 'approved' | 'under_review' | 'corrected' | 'declined' | 'voided';
export type CorrectionStatus = 'pending' | 'resolved' | 'declined';

// ------------------------------------------------------------
// Linked entities on a UserAccount (role-dependent)
// ------------------------------------------------------------
export interface TeachingJob { subject: string; className: string }

export interface LinkedEntities {
  // Parent
  parentId?: string;
  /** Canonical family id for parents and students */
  familyId?: string;
  children?: { id: string; name: string; yearGroup?: string; className?: string; classId?: string }[];

  // Student
  studentId?: string;
  className?: string;
  classId?: string;
  yearGroup?: string;

  // Teacher
  teacherId?: string;
  assignedClasses?: string[]; // e.g. ['5A', '5B']
  /** The classes this person is the class teacher of. Missing for teachers from before this was recorded. */
  classTeacherOf?: string[];
  /** The subjects this person teaches, class by class */
  teaching?: TeachingJob[];
  /** School leaders who also teach: the classes they teach (their other rights do not depend on it) */
  taughtClasses?: string[];

  // Section admin: the one section they run (their classes are worked out from it)
  section?: string;
}

export interface UserAccount {
  id: string;
  name: string;
  email: string;
  /** Sign-in name, made from the person's name (e.g. ada.okoro); they can change it */
  username?: string;
  role: UserRole;
  linkedEntities: LinkedEntities;
  lastLoginAt?: string;
  isActive?: boolean;
  /** Set by the server for accounts created with a temporary password */
  mustChangePassword?: boolean;
  /** International format, e.g. +2348031234567. Used for phone sign-in and WhatsApp alerts. */
  phone?: string;
  phoneVerifiedAt?: string;
  /** WhatsApp alerts are sent only when this is true (self or recorded by the school office) */
  whatsappOptIn?: boolean;
  whatsappOptInSource?: 'self' | 'office';
  /** Parents: hear about each award at once, or only in the summary at the end of the school day */
  awardAlerts?: 'now' | 'day_end';
  /** The Super Admin's limits for this one person (see shared/access) */
  switchedOff?: import('../../shared/access').Feature[];
  viewOnly?: boolean;
  /** Everything switched off for this person, worked out by the server when they sign in */
  off?: import('../../shared/access').Feature[];
  avatarInitials?: string;
  title?: string;
  /** Optional profile photo URL; UI shows placeholder when missing */
  photoUrl?: string | null;
}

// ------------------------------------------------------------
// Domain entities
// ------------------------------------------------------------
export type Department = 'Science' | 'Arts' | 'Commercial';
/** Who takes a subject: the senior students of these departments, or only students chosen one by one. No rule means everyone. */
export type SubjectRule = Department[] | 'chosen';

export interface Student {
  id: string;
  name: string;
  familyId: string;
  classId: string;
  className: string;
  yearGroup: string;
  isActive?: boolean;
  /** Senior secondary only */
  department?: Department;
  /** Exceptions to the subject's rule: does not take it, or takes it all the same */
  notTaking?: string[];
  alsoTaking?: string[];
  /** Optional profile photo URL; UI shows placeholder when missing */
  photoUrl?: string | null;
}

export interface Parent {
  id: string;
  name: string;
  familyId: string;
  email?: string;
  relationship?: string;
  phone?: string;
  isActive?: boolean;
}

export interface Teacher {
  id: string;
  name: string;
  assignedClasses: string[];
  classTeacherOf?: string[];
  teaching?: TeachingJob[];
  /** Set when this is a school leader who also teaches: their account */
  leaderUserId?: string;
  email?: string;
  /** Optional profile photo URL; UI shows placeholder when missing */
  photoUrl?: string | null;
  isActive?: boolean;
}

export interface SchoolClass {
  id: string;
  name: string; // e.g. "Year 7 Alpha", "Grade 3"
  yearGroup: string;
  /** Nursery Section, Grade School or Secondary School */
  section?: string;
  /** Alpha / Beta for Years 7-12 */
  arm?: string;
  teacherIds: string[];
  studentIds: string[];
  isArchived?: boolean;
}

export interface FamilyChild {
  id: string;
  name: string;
  yearGroup: string;
  className: string;
  classId?: string;
  /** How much of the family's Impact Score this child earned this term */
  impact?: number;
}

export interface Family {
  id: string;
  displayTitle: string; // e.g. "The Bennett Family"
  parentNames: string;
  children: FamilyChild[];
  weeklyScore: number;
  monthlyScore: number;
  termlyScore: number;
  /** This term's Impact Score split by category (see shared/scoring.ts) */
  categoryScores: Record<CategoryId, number>;
  /** The same split for the last 7 and 30 days */
  recentCategoryScores?: { weekly: Record<CategoryId, number>; monthly: Record<CategoryId, number> };
  /** Score brought into this term from the one before */
  carried?: { total: number; categories: Partial<Record<CategoryId, number>> };
  privateRank?: number;
  previousTermScore?: number;
  /** Named automatically after a surname during a CSV import (unrelated families can share a surname) */
  autoFromSurname?: boolean;
  /** The office has checked that every child in this family really belongs together */
  reviewed?: boolean;
}

/** One piece of homework, looked at for a whole class. Everyone is in exactly one of the three lists. */
export interface HomeworkCheck {
  id: string;
  /** The assignment message it belongs to, when it was sent through PULSE */
  assignmentId?: string;
  className: string;
  subject: string;
  title: string;
  /** The Monday of the week it counts in */
  week: string;
  termId: string;
  at: string;
  byId: string;
  byName: string;
  done: string[];
  missed: string[];
  /** Absent or let off: it does not count */
  excused: string[];
}

export interface HomeworkItem { subject: string; title: string; at: string; result: 'done' | 'missed' | 'excused' }
export interface HomeworkWeek {
  week: string;
  set: number;
  done: number;
  /** The points the share gives, before any correction */
  base: number;
  items: HomeworkItem[];
}

export type AttendanceMark = 'present' | 'late' | 'absent';
/** One class's register for one school day. Everyone is in exactly one of the three lists. */
export interface RegisterDay {
  id: string;
  className: string;
  /** The school day it is for, YYYY-MM-DD */
  date: string;
  /** The Monday of that week */
  week: string;
  termId: string;
  at: string;
  byId: string;
  byName: string;
  /** In school and on time */
  present: string[];
  late: string[];
  absent: string[];
}
export interface AttendanceDay { date: string; mark: AttendanceMark; at: string }
export interface AttendanceWeek {
  week: string;
  /** The points the days give, before any correction */
  base: number;
  days: AttendanceDay[];
}

export interface PointEntry {
  id: string;
  familyId: string;
  studentId?: string;
  studentName?: string;
  awardedByTeacherId: string;
  recordedByTeacher: string;
  awardedByRole: 'teacher' | 'admin' | 'automated';
  categoryId: CategoryId;
  categoryName: string;
  categoryType: 'student' | 'parent';
  title: string;
  /** The subject it was earned in, when a subject teacher gave it */
  subject?: string;
  /** Set on the one entry a child has for each week's homework */
  homework?: HomeworkWeek;
  /** Set on the one entry a child has for each week's register */
  attendance?: AttendanceWeek;
  description: string;
  rawPoints: number;
  timestamp: string;
  timeframe?: Timeframe;
  status: PointStatus;
  correctionNote?: string;
  termId?: string;
  /** Anti-gaming: set when an award looks unusual and needs admin review (admin-only field) */
  flagged?: boolean;
  flagReasons?: string[];
  flagReviewedBy?: string;
  flagReviewedAt?: string;
  /** Admin overrides always carry a reason (admin-only field) */
  overrideHistory?: PointOverride[];
}

export interface PointOverride {
  at: string;
  byId: string;
  byName: string;
  reason: string;
  fromPoints: number;
  toPoints: number;
  action: 'adjust' | 'void' | 'restore';
}

/** Alias used in some components */
export type PointActivity = PointEntry;

export interface CategoryRule {
  id: CategoryId;
  name: string;
  type: 'student' | 'parent';
  description?: string;
  defaultWeight: number;
  currentWeight: number;
  maxPointsPerEntry?: number;
  examples?: string[];
}

export interface Message {
  id: string;
  sender: string;
  senderId: string;
  senderRole: UserRole | 'automated' | 'system';
  recipientFamilyId?: string;
  recipientStudentId?: string;
  recipientName?: string;
  targetAudience: MessageAudienceType;
  targetFilter?: string; // class name or family id etc.
  title: string;
  body: string;
  priority: MessagePriority;
  channels: MessageChannel[];
  sentAt: string;
  readAt?: string;
  requiresAcknowledgement?: boolean;
  acknowledgedAt?: string;
  acknowledgedBy?: string;
  relatedStudentId?: string;
  relatedChildName?: string;
  isAutomated?: boolean;
  pointsOnAcknowledge?: number;
  targetClassId?: string;
  recipientParentId?: string;
  /** Set on parent replies so teachers can see them */
  senderFamilyId?: string;
  recipientStaffId?: string;
  replyToId?: string;
  /** Per-user read receipts: userId -> ISO time (a viewer only ever receives their own) */
  readBy?: Record<string, string>;
  /** Per-family confirmations (one family confirming never confirms for another) */
  acknowledgements?: MessageAcknowledgement[];
  acknowledged?: boolean;
  actionRequired?: boolean;
  actionCompleted?: boolean;
  automatedType?: string;
  /** Set when a teacher sends homework: shown to the class and forwarded to the parents */
  assignment?: { subject: string; className: string; dueOn?: string; /** Students who do not take the subject */ notFor?: string[] };
  /** Written by the class teacher of this class and approved by the school. For parents only, never the students. */
  fromClassTeacher?: string;
}

/** section: waiting for the head of the section. head: waiting for the Head of Schools. */
export type ClassMessageStatus = 'section' | 'head' | 'sent' | 'declined' | 'withdrawn';
export interface ClassMessageStep { by: string; byId: string; position: string; at: string }
/** What a class teacher wants to tell parents. It becomes a message only after both approvals. */
export interface ClassMessage {
  id: string;
  className: string;
  section: string;
  /** Only the parents of this child; without it, all parents of the class */
  studentId?: string;
  familyId?: string;
  /** "All parents of Year 10 Alpha", "The parents of Chidera Okoro" */
  to: string;
  title: string;
  body: string;
  byId: string;
  byName: string;
  at: string;
  status: ClassMessageStatus;
  approvals: ClassMessageStep[];
  declined?: ClassMessageStep & { reason: string };
  /** The message the parents received */
  messageId?: string;
}

export interface MessageAcknowledgement {
  familyId: string;
  byUserId: string;
  byName: string;
  at: string;
  pointsAwarded: number;
}

export interface CorrectionRequest {
  id: string;
  activityId: string;
  familyId: string;
  studentId?: string;
  parentName: string;
  studentName: string;
  activityTitle: string;
  reason: string;
  status: CorrectionStatus;
  submittedAt: string;
  resolvedAt?: string;
  resolvedBy?: string;
  resolvedById?: string;
  resolutionNote?: string;
  pointsDelta?: number;
}

export interface AuditLogEntry {
  id: string;
  timestamp: string;
  actorName?: string;
  actor?: string;
  actorId: string;
  actorRole: string;
  action: string;
  details: string;
  ipHash?: string;
  relatedFamilyId?: string;
  relatedStudentId?: string;
}


// ------------------------------------------------------------
// Terms & settings (admin managed)
// ------------------------------------------------------------
export interface AcademicTerm {
  id: string;
  name: string; // e.g. "Term 1 2026"
  startedAt: string;
  endedAt?: string;
  status: 'active' | 'archived';
  carryForwardPercent?: number;
  /** Frozen standings written when the term is archived (admin only) */
  standings?: { familyId: string; displayTitle: string; score: number; rank: number }[];
}

/** One entry of the school calendar. Days are YYYY-MM-DD. */
export interface SchoolEvent {
  id: string;
  title: string;
  startsOn: string;
  /** Last day, for activities longer than one day */
  endsOn?: string;
  /** As written by the school, e.g. "10 am" */
  time?: string;
  /** Empty = the whole school */
  section?: string;
  /** Holidays and breaks: no summaries, reminders or missing-award alerts on these days */
  noSchool?: boolean;
  /** True = only in Monday's message, false = also a reminder of its own. Not chosen yet = by its name. */
  quiet?: boolean;
  note?: string;
  /** Reminders already sent (server only) */
  reminded?: string[];
}

export interface AppSettings {
  /** How many families appear on the official public leaderboard */
  publicTopCount: number;
  showPublicLeaderboard: boolean;
  showScoresOnPublicLeaderboard: boolean;
  /** Child first names are OFF by default for privacy */
  showChildFirstNamesOnPublicLeaderboard: boolean;
  /** Awards at or above this many points are flagged for admin review */
  flagThresholdPoints: number;
  /** This many awards to one student by one staff member in an hour are flagged */
  flagRapidAwardCount: number;
  /** Times are HH:MM in Lagos. Calendar reminders go out in the morning. */
  morningTime: string;
  teacherReminderTime: string;
  /** Daily summaries for families and the missing-award alert for administrators */
  dayEndTime: string;
  /** The first reminder of an activity comes this many days before it (another comes the day before) */
  eventNoticeDays: number;
  teacherReminders: boolean;
  quietTeacherAlerts: boolean;
  /** Also send the daily summary by WhatsApp to parents who agreed to alerts */
  whatsappSummary: boolean;
  /** The parents' section "Have Your Say" (polls, suggestions and complaints) is on */
  pollsOpen: boolean;
  /** Certificates can already be requested for the running term */
  certificatesOpen: boolean;
  /** The subjects taught at the school */
  subjects: string[];
  /** Subjects that not everyone takes */
  subjectRules: Record<string, SubjectRule>;
}

export interface PollQuestion {
  id: string;
  kind: 'choice' | 'many' | 'rating' | 'text';
  text: string;
  options?: string[];
  optional?: boolean;
}

/** Prepared by the super admin for all parents, or by a section admin for the parents of the section. */
export interface Poll {
  id: string;
  title: string;
  intro?: string;
  section?: string;
  questions: PollQuestion[];
  /** Earned once by each family that answers */
  points: number;
  /** Last day for answers */
  closesOn?: string;
  /** Tell parents by WhatsApp too when it opens */
  whatsapp?: boolean;
  status: 'draft' | 'open' | 'closed';
  createdAt: string;
  createdBy: string;
  announcedAt?: string;
  /** Only for a parent: they have answered it */
  answered?: boolean;
}

export interface PollAnswer {
  id: string;
  pollId: string;
  userId: string;
  familyId: string;
  byName: string;
  familyName: string;
  at: string;
  /** Question id -> chosen option (from 0), options, rating (1-5) or text */
  answers: Record<string, number | number[] | string>;
}

export type VoiceKind = 'suggestion' | 'report' | 'recommendation' | 'complaint';

/** Something a parent wrote to the school's leaders. */
export interface VoiceNote {
  id: string;
  kind: VoiceKind;
  text: string;
  at: string;
  userId: string;
  familyId: string;
  byName: string;
  familyName: string;
  /** When it is about one of their children */
  studentId?: string;
  studentName?: string;
  section?: string;
  status: 'new' | 'handled';
  reply?: string;
  handledBy?: string;
  handledAt?: string;
}

export interface Certificate {
  id: string;
  /** Printed on the certificate so the office can look it up */
  code: string;
  termId: string;
  termName: string;
  for: 'student' | 'family';
  familyId: string;
  studentId?: string;
  name: string;
  className?: string;
  areaId?: CategoryId;
  level: 'excellence' | 'achievement' | 'participation';
  points: number;
  issuedAt: string;
  requestedBy: string;
  /** Head of Schools at the time, when there is one */
  signer?: string;
}
