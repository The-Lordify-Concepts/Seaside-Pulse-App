// ============================================================
// PULSE – Core Type Definitions
// ============================================================

export type UserRole = 'student' | 'parent' | 'teacher' | 'admin';

export type CategoryId =
  | 'attendance_punctuality'
  | 'assignments'
  | 'projects'
  | 'behaviour_character'
  | 'participation'
  | 'pta_meetings'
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
export type MessageAudienceType = 'all' | 'class' | 'year' | 'family' | 'individual' | 'student' | 'staff';

export type PointStatus = 'approved' | 'under_review' | 'corrected' | 'declined' | 'voided';
export type CorrectionStatus = 'pending' | 'resolved' | 'declined';

// ------------------------------------------------------------
// Linked entities on a UserAccount (role-dependent)
// ------------------------------------------------------------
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

  // Admin may have none of the above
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
  avatarInitials?: string;
  title?: string;
  /** Optional profile photo URL; UI shows placeholder when missing */
  photoUrl?: string | null;
}

// ------------------------------------------------------------
// Domain entities
// ------------------------------------------------------------
export interface Student {
  id: string;
  name: string;
  familyId: string;
  classId: string;
  className: string;
  yearGroup: string;
  isActive?: boolean;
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
  email?: string;
  /** Optional profile photo URL; UI shows placeholder when missing */
  photoUrl?: string | null;
  subject?: string;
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
}
