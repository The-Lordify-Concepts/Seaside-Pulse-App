// ============================================================
// PULSE – Privacy / data-scoping layer (shared by server + browser)
//
// Every collection sent to a client goes through these functions first.
// Fields the viewer may not see are REMOVED from the returned objects,
// not merely hidden by the UI. The API server calls these before it
// responds, so a parent's browser never receives another family's data.
// ============================================================
import type {
  AppSettings,
  AuditLogEntry,
  CategoryId,
  CorrectionRequest,
  Family,
  FamilyChild,
  Parent,
  PointEntry,
  Student,
  UserAccount
} from '../src/types/pulse';

export type Viewer = Pick<UserAccount, 'id' | 'role' | 'linkedEntities'> & Partial<UserAccount>;

export const CATEGORY_IDS: CategoryId[] = [
  'attendance_punctuality',
  'assignments',
  'projects',
  'behaviour_character',
  'participation',
  'pta_meetings',
  'event_attendance',
  'communication',
  'volunteering'
];

export const emptyCategoryScores = (): Record<CategoryId, number> =>
  CATEGORY_IDS.reduce((acc, id) => ({ ...acc, [id]: 0 }), {} as Record<CategoryId, number>);

export const DEFAULT_SETTINGS: AppSettings = {
  publicTopCount: 3,
  showPublicLeaderboard: true,
  showScoresOnPublicLeaderboard: true,
  showChildFirstNamesOnPublicLeaderboard: false,
  flagThresholdPoints: 25,
  flagRapidAwardCount: 3
};

// ---------- Who is the viewer? ----------
export const viewerFamilyId = (user: Viewer | null | undefined): string | undefined => {
  const le = user?.linkedEntities as { familyId?: string; familyIdRef?: string } | undefined;
  return le?.familyId || le?.familyIdRef;
};
export const viewerClassNames = (user: Viewer | null | undefined): string[] =>
  user?.role === 'teacher' ? user.linkedEntities?.assignedClasses || [] : [];
export const viewerStaffIds = (user: Viewer | null | undefined): string[] =>
  user ? ([user.id, user.linkedEntities?.teacherId].filter(Boolean) as string[]) : [];
export const isStaff = (user: Viewer | null | undefined): boolean => user?.role === 'admin' || user?.role === 'teacher';

// ---------- Access rules ----------
export const canSeeFamilyDetail = (user: Viewer | null | undefined, family: Family): boolean => {
  if (!user) return false;
  if (user.role === 'admin') return true;
  if (user.role === 'parent' || user.role === 'student') return viewerFamilyId(user) === family.id;
  if (user.role === 'teacher') {
    const mine = viewerClassNames(user);
    return (family.children || []).some((c) => mine.includes(c.className));
  }
  return false;
};

export const canSeeStudentDetail = (user: Viewer | null | undefined, student: Student): boolean => {
  if (!user) return false;
  if (user.role === 'admin') return true;
  if (user.role === 'parent') return viewerFamilyId(user) === student.familyId;
  if (user.role === 'student') return user.linkedEntities?.studentId === student.id;
  if (user.role === 'teacher') return viewerClassNames(user).includes(student.className);
  return false;
};

// ---------- Redaction ----------
/** A family as a non-authorised viewer would see it: a name tag and nothing else. */
export const redactFamily = (family: Family): Family => ({
  id: family.id,
  displayTitle: family.displayTitle,
  parentNames: '',
  children: [],
  weeklyScore: 0,
  monthlyScore: 0,
  termlyScore: 0,
  categoryScores: emptyCategoryScores()
});

/** Strips fields that are only for the school office. */
const stripRankFields = (f: Family, keepPrivate: boolean): Family => {
  const copy = { ...f };
  if (!keepPrivate) {
    delete copy.privateRank;
  }
  return copy;
};

export const scopeFamily = (user: Viewer | null | undefined, family: Family): Family => {
  if (!canSeeFamilyDetail(user, family)) return redactFamily(family);
  if (user?.role === 'student') {
    const own = (family.children || []).filter((c) => c.id === user.linkedEntities?.studentId);
    return stripRankFields({ ...family, parentNames: '', children: own }, false);
  }
  return stripRankFields(family, user?.role === 'admin' || user?.role === 'parent');
};

/**
 * Families included in a client's payload. Admins get every family; teachers get families
 * with a child in their classes; parents and students get only their own household.
 * Other families are not sent at all (not even as stubs).
 */
export const scopeFamilies = (user: Viewer | null | undefined, families: Family[]): Family[] =>
  families.filter((f) => canSeeFamilyDetail(user, f)).map((f) => scopeFamily(user, f));

export const scopeStudents = (user: Viewer | null | undefined, students: Student[]): Student[] =>
  students.filter((s) => canSeeStudentDetail(user, s));

export const scopeParents = (user: Viewer | null | undefined, parents: Parent[], families: Family[]): Parent[] => {
  if (!user) return [];
  if (user.role === 'admin') return parents;
  if (user.role === 'student') return [];
  const visible = new Set(families.filter((f) => canSeeFamilyDetail(user, f)).map((f) => f.id));
  return parents
    .filter((p) => visible.has(p.familyId))
    // teachers get names only – contact details stay with the office
    .map((p) => (user.role === 'teacher' ? ({ id: p.id, name: p.name, familyId: p.familyId } as Parent) : p));
};

/** Admin-only fields never leave the office. */
const stripAdminFields = (a: PointEntry): PointEntry => {
  const { flagged: _f, flagReasons: _r, flagReviewedBy: _b, flagReviewedAt: _t, overrideHistory: _o, ...rest } = a;
  return rest;
};

export const scopeActivities = (user: Viewer | null | undefined, activities: PointEntry[], students: Student[], families: Family[]): PointEntry[] => {
  if (!user) return [];
  if (user.role === 'admin') return activities;
  if (user.role === 'parent') {
    const fid = viewerFamilyId(user);
    return activities.filter((a) => a.familyId === fid).map(stripAdminFields);
  }
  if (user.role === 'student') {
    // a student sees only their own awards – not siblings, not parent entries
    return activities.filter((a) => a.studentId && a.studentId === user.linkedEntities?.studentId).map(stripAdminFields);
  }
  if (user.role === 'teacher') {
    const mine = viewerClassNames(user);
    const myStudentIds = new Set(students.filter((s) => mine.includes(s.className)).map((s) => s.id));
    const cohort = new Set(families.filter((f) => canSeeFamilyDetail(user, f)).map((f) => f.id));
    const myIds = viewerStaffIds(user);
    return activities
      .filter((a) => (a.studentId && myStudentIds.has(a.studentId)) || (!a.studentId && cohort.has(a.familyId)) || myIds.includes(a.awardedByTeacherId))
      .map(stripAdminFields);
  }
  return [];
};

export const scopeCorrections = (user: Viewer | null | undefined, corrections: CorrectionRequest[], visibleActivityIds: Set<string>): CorrectionRequest[] => {
  if (!user) return [];
  if (user.role === 'admin') return corrections;
  if (user.role === 'parent') return corrections.filter((c) => c.familyId === viewerFamilyId(user));
  if (user.role === 'teacher') return corrections.filter((c) => visibleActivityIds.has(c.activityId));
  return [];
};

export const scopeAuditLogs = (user: Viewer | null | undefined, logs: AuditLogEntry[]): AuditLogEntry[] => {
  if (!user) return [];
  if (user.role === 'admin') return logs;
  if (user.role !== 'teacher') return [];
  const ids = viewerStaffIds(user);
  return logs.filter((l) => ids.includes(l.actorId));
};

// ---------- Public leaderboard ----------
const firstName = (full: string) => full.trim().split(/\s+/)[0] || full;

/**
 * A family as shown on the official public top list. Child names are omitted
 * unless the school has switched first names on in settings.
 */
export const publicFamilyView = (family: Family, settings: AppSettings): Family => {
  const base = redactFamily(family);
  if (!settings.showChildFirstNamesOnPublicLeaderboard) return base;
  const children: FamilyChild[] = (family.children || []).map((c) => ({ id: c.id, name: firstName(c.name), yearGroup: '', className: '' }));
  return { ...base, children };
};
