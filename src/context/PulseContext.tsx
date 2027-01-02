import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  Family,
  PointEntry,
  CategoryRule,
  Message,
  CorrectionRequest,
  AuditLogEntry,
  UserRole,
  CategoryId,
  Timeframe,
  LeaderboardCategory,
  SchoolClass,
  Teacher,
  Student,
  Parent,
  FamilyChild,
  AcademicTerm,
  AppSettings,
  SchoolEvent,
  UserAccount
} from '../types/pulse';
import {
  INITIAL_FAMILIES,
  INITIAL_ACTIVITIES,
  INITIAL_CATEGORY_RULES,
  INITIAL_MESSAGES,
  INITIAL_CORRECTIONS,
  INITIAL_AUDIT_LOGS,
  INITIAL_CLASSES,
  INITIAL_TEACHERS,
  INITIAL_STUDENTS,
  INITIAL_PARENTS,
  sampleCalendar,
  samplePolls
} from '../data/mockData';
import { useAuth } from './AuthContext';
import { api, ApiError, isApiConfigured, getStoredToken, type TempCredential } from '../lib/api';
import {
  buildClientState,
  migrateDb,
  runAction as runEngineAction,
  type ActionName,
  type ActionResult,
  type Actor,
  type ClientState,
  type DbState,
  type LeaderboardResult
} from '../../shared/engine';
import { DEFAULT_SETTINGS } from '../../shared/privacy';
import { syncPush } from '../lib/push';

export interface Toast {
  id: string;
  type: 'success' | 'info' | 'warning';
  title: string;
  description: string;
}

export interface FamilyImpactBreakdown {
  family: Family;
  studentRawPoints: number;
  parentRawPoints: number;
  totalRawPoints: number;
  studentWeightRatio: number;
  parentWeightRatio: number;
  weightedImpactScore: number;
  studentContributions: {
    student: Student | FamilyChild;
    points: number;
    activityCount: number;
    recentActivities: PointEntry[];
  }[];
  parentEntries: PointEntry[];
  categoryTotals: Record<CategoryId, number>;
}

export type LoadState = 'loading' | 'ready' | 'error';

export interface RunResult extends ActionResult {
  credentials?: TempCredential[];
}

export interface LeaderboardView {
  rankedFamilies: LeaderboardResult['rankedFamilies'];
  topThree: LeaderboardResult['topThree'];
  currentUserRank?: { rank: number; score: number; pointsToNextRank: number; nextFamilyName?: string };
  categoryWinner?: LeaderboardResult['categoryWinner'];
  publicEnabled: boolean;
  scoresHidden: boolean;
}

interface PulseContextType {
  role: UserRole;
  setRole: (role: UserRole) => void;
  currentFamilyId: string;
  setCurrentFamilyId: (id: string) => void;
  currentFamily: Family | undefined;

  /** 'api' = real server; 'demo' = browser-only sample data */
  mode: 'api' | 'demo';
  loadState: LoadState;
  loadError: string | null;
  reload: () => void;
  busy: boolean;

  families: Family[];
  classes: SchoolClass[];
  teachers: Teacher[];
  students: Student[];
  parents: Parent[];
  activities: PointEntry[];
  categoryRules: CategoryRule[];
  messages: Message[];
  corrections: CorrectionRequest[];
  auditLogs: AuditLogEntry[];
  /** The Super Admin only: what is switched off for each group */
  access: NonNullable<ClientState['access']>;
  terms: AcademicTerm[];
  activeTerm: AcademicTerm | undefined;
  settings: AppSettings;
  calendar: SchoolEvent[];
  polls: ClientState['polls'];
  pollAnswers: ClientState['pollAnswers'];
  voices: ClientState['voices'];
  certificates: ClientState['certificates'];
  homework: ClientState['homework'];
  registers: ClientState['registers'];
  classMessages: ClientState['classMessages'];
  classTeam: ClientState['classTeam'];
  certificateTerm: ClientState['certificateTerm'];
  /** My own account as the school has it now */
  me: UserAccount | undefined;
  notifications: ClientState['notifications'];
  accounts: NonNullable<ClientState['accounts']>;
  toasts: Toast[];
  addToast: (type: Toast['type'], title: string, description: string) => void;
  removeToast: (id: string) => void;

  getStudentById: (studentId: string) => Student | undefined;
  getFamilyById: (familyId: string) => Family | undefined;
  getClassById: (classId: string) => SchoolClass | undefined;
  getTeacherById: (teacherId: string) => Teacher | undefined;
  getStudentsByClass: (classIdOrName: string) => Student[];
  getStudentsByFamily: (familyId: string) => Student[];
  getActivitiesByStudent: (studentId: string) => PointEntry[];
  getActivitiesByFamily: (familyId: string) => PointEntry[];
  getActivitiesByTeacher: (teacherId: string) => PointEntry[];
  getFamilyImpactBreakdown: (familyId: string) => FamilyImpactBreakdown | undefined;

  /** Generic write path used by the admin tools. Returns the engine result (never throws). */
  run: (name: ActionName, args?: unknown, opts?: { quiet?: boolean }) => Promise<RunResult>;
  /** Records that a teacher/admin opened a family or student record (audit trail). Silent. */
  logRecordView: (kind: 'family' | 'student', id: string, label?: string) => void;

  awardPoints: (params: {
    familyId: string;
    studentId?: string;
    categoryId: CategoryId;
    title: string;
    subject?: string;
    description: string;
    points: number;
    timeframe?: Timeframe;
  }) => Promise<RunResult>;

  batchAwardPoints: (params: {
    studentIds: string[];
    categoryId: CategoryId;
    title: string;
    subject?: string;
    description: string;
    points: number;
  }) => Promise<RunResult>;

  submitCorrection: (activityId: string, reason: string) => void;
  resolveCorrection: (correctionId: string, decision: 'resolved' | 'declined', note: string, pointsDelta?: number) => void;

  sendMessage: (msg: Partial<Message> & { title: string; body: string; targetAudience: Message['targetAudience'] }) => Promise<RunResult>;
  replyToMessage: (messageId: string, body: string) => Promise<RunResult>;
  markMessageRead: (messageId: string) => void;
  acknowledgeMessage: (messageId: string) => Promise<RunResult>;

  updateCategoryWeights: (weights: Record<CategoryId, number>) => void;
  resetCategoryWeightsToDefault: () => void;

  triggerAutomatedAlert: (type: 'late_arrival' | 'assignment_reminder' | 'event_reminder' | 'milestone_congratulations') => void;
  /** Demo mode only */
  resetAllData: () => void;
  canResetDemoData: boolean;

  getLeaderboardData: (timeframe: Timeframe, category: LeaderboardCategory) => LeaderboardView;
}

const PulseContext = createContext<PulseContextType | undefined>(undefined);

const NO_TEAM: ClientState['classTeam'] = [];
const NO_LIMITS: NonNullable<ClientState['access']> = {};
const DEMO_DB_KEY = 'pulse_demo_db_v3';
const EMPTY_NOTIFICATIONS: ClientState['notifications'] = { unread: 0, confirmations: 0, total: 0 };

const freshDemoDb = (users: DbState['users']): DbState =>
  migrateDb(
    JSON.parse(
      JSON.stringify({
        users,
        families: INITIAL_FAMILIES,
        students: INITIAL_STUDENTS,
        parents: INITIAL_PARENTS,
        teachers: INITIAL_TEACHERS,
        classes: INITIAL_CLASSES,
        activities: INITIAL_ACTIVITIES,
        messages: INITIAL_MESSAGES,
        corrections: INITIAL_CORRECTIONS,
        categoryRules: INITIAL_CATEGORY_RULES,
        auditLogs: INITIAL_AUDIT_LOGS,
        calendar: sampleCalendar(),
        polls: samplePolls(),
        settings: { pollsOpen: true, certificatesOpen: true }
      })
    )
  );

const loadDemoDb = (users: DbState['users']): DbState => {
  try {
    const saved = localStorage.getItem(DEMO_DB_KEY);
    if (saved) return migrateDb(JSON.parse(saved));
  } catch {
    /* fall through to fresh data */
  }
  return freshDemoDb(users);
};

const friendlyError = (e: unknown): string => {
  if (e instanceof ApiError) {
    if (e.status === 401) return 'Your session has ended. Please sign in again.';
    if (e.status === 0) return 'The school system is not configured yet.';
    if (e.status >= 500) return 'The school system had a problem. Please try again in a moment.';
    return e.message;
  }
  return 'We could not reach the school system. Check your connection and try again.';
};

export const PulseProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { currentUser, users: authUsers, syncUsers, refreshLinks, logout } = useAuth();
  const apiMode = isApiConfigured();

  const [role, setRole] = useState<UserRole>(currentUser ? currentUser.role : 'parent');
  const [currentFamilyId, setCurrentFamilyId] = useState<string>(currentUser?.linkedEntities.familyId || '');
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [busy, setBusy] = useState(false);

  const [serverState, setServerState] = useState<ClientState | null>(null);
  const [loadState, setLoadState] = useState<LoadState>(apiMode ? 'loading' : 'ready');
  const [loadError, setLoadError] = useState<string | null>(null);

  const [demoDb, setDemoDb] = useState<DbState>(() => loadDemoDb(authUsers as DbState['users']));
  const demoDbRef = useRef(demoDb);
  demoDbRef.current = demoDb;

  useEffect(() => {
    if (apiMode) return;
    try {
      localStorage.setItem(DEMO_DB_KEY, JSON.stringify(demoDb));
    } catch {
      /* storage full or blocked – the demo still works for this visit */
    }
  }, [demoDb, apiMode]);

  useEffect(() => {
    if (currentUser) {
      setRole(currentUser.role);
      setCurrentFamilyId(currentUser.linkedEntities.familyId || '');
    }
  }, [currentUser?.id, currentUser?.role, currentUser?.linkedEntities.familyId]);

  // ---- loading from the server ---------------------------------------------------
  const [reloadTick, setReloadTick] = useState(0);
  const reload = useCallback(() => setReloadTick((n) => n + 1), []);

  useEffect(() => {
    if (!apiMode) return;
    if (!currentUser || !getStoredToken()) {
      setServerState(null);
      return;
    }
    let cancelled = false;
    setLoadState('loading');
    setLoadError(null);
    api
      .bootstrap()
      .then((data) => {
        if (cancelled) return;
        setServerState(data);
        setLoadState('ready');
      })
      .catch((e) => {
        if (cancelled) return;
        if (e instanceof ApiError && e.status === 401) {
          logout();
          return;
        }
        setLoadError(friendlyError(e));
        setLoadState('error');
      });
    return () => {
      cancelled = true;
    };
  }, [apiMode, currentUser?.id, reloadTick]);

  // A notification arrived, or the app is looked at again after a while: fetch the news in the background
  const changes = useRef(0);
  const lastFetch = useRef(Date.now());
  useEffect(() => {
    if (!apiMode || !currentUser) return;
    void syncPush();
    const refresh = () => {
      if (!getStoredToken()) return;
      const before = changes.current;
      lastFetch.current = Date.now();
      api.bootstrap().then((data) => { if (changes.current === before && getStoredToken()) setServerState(data); }).catch(() => undefined);
    };
    const onMessage = (e: MessageEvent) => { if (e.data?.type === 'pulse-new' || e.data?.type === 'pulse-open') refresh(); };
    const onShow = () => { if (document.visibilityState === 'visible' && Date.now() - lastFetch.current > 5 * 60_000) refresh(); };
    navigator.serviceWorker?.addEventListener('message', onMessage);
    document.addEventListener('visibilitychange', onShow);
    return () => {
      changes.current++; // an answer still under way belongs to the person who just left
      navigator.serviceWorker?.removeEventListener('message', onMessage);
      document.removeEventListener('visibilitychange', onShow);
    };
  }, [apiMode, currentUser?.id]);

  // ---- the state every screen reads -----------------------------------------------
  const actor = useMemo<Actor | null>(
    () => (currentUser ? ({ ...currentUser, name: currentUser.name } as unknown as Actor) : null),
    [currentUser]
  );

  const state: ClientState | null = useMemo(() => {
    if (apiMode) return serverState;
    if (!actor) return null;
    return buildClientState(demoDb, actor as Actor & Partial<import('../types/pulse').UserAccount>);
  }, [apiMode, serverState, demoDb, actor]);

  useEffect(() => { const u = state?.user as UserAccount | undefined; if (u && u.id === currentUser?.id && u.linkedEntities) refreshLinks(u.linkedEntities, { off: u.off, viewOnly: u.viewOnly }); }, [state?.user, currentUser?.id, refreshLinks]);

  const families = state?.families ?? [];
  const students = state?.students ?? [];
  const parents = state?.parents ?? [];
  const teachers = state?.teachers ?? [];
  const classes = state?.classes ?? [];
  const activities = state?.activities ?? [];
  const messages = state?.messages ?? [];
  const corrections = state?.corrections ?? [];
  const categoryRules = state?.categoryRules ?? [];
  const auditLogs = state?.auditLogs ?? [];
  const terms = state?.terms ?? [];
  // an older server may not send every setting yet
  const settings = useMemo<AppSettings>(() => ({ ...DEFAULT_SETTINGS, ...(state?.settings || {}) }), [state?.settings]);
  const notifications = state?.notifications ?? EMPTY_NOTIFICATIONS;
  const accounts = state?.accounts ?? [];
  const calendar = state?.calendar ?? [];
  // an older server may not know these yet
  const polls = state?.polls ?? [];
  const pollAnswers = state?.pollAnswers ?? [];
  const voices = state?.voices ?? [];
  const certificates = state?.certificates ?? [];
  const homework = state?.homework ?? [];
  const registers = state?.registers ?? [];
  const classMessages = state?.classMessages ?? [];
  const access = state?.access ?? NO_LIMITS;
  const classTeam = state?.classTeam ?? NO_TEAM;
  const certificateTerm = state?.certificateTerm;
  const me = state?.user as UserAccount | undefined;
  const activeTerm = terms.find((t) => t.status === 'active');

  // ---- toasts -------------------------------------------------------------------
  const removeToast = useCallback((id: string) => setToasts((prev) => prev.filter((t) => t.id !== id)), []);
  const addToast = useCallback(
    (type: Toast['type'], title: string, description: string) => {
      const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      setToasts((prev) => [...prev.slice(-3), { id, type, title, description }]);
      setTimeout(() => removeToast(id), 5000);
    },
    [removeToast]
  );

  // ---- the single write path ------------------------------------------------------
  const run = useCallback(
    async (name: ActionName, args: unknown = {}, opts: { quiet?: boolean } = {}): Promise<RunResult> => {
      const show = (res: ActionResult) => {
        if (opts.quiet || !res.message) return;
        addToast(res.ok ? res.tone || 'success' : 'warning', res.ok ? 'Done' : 'Not completed', res.message);
      };

      if (apiMode) {
        try {
          setBusy(true);
          const res = await api.action(name, args);
          changes.current++;
          if (res.state) setServerState(res.state);
          show(res);
          return res;
        } catch (e) {
          const message = friendlyError(e);
          if (e instanceof ApiError && e.status === 401) logout();
          const res: RunResult = { ok: false, message, tone: 'warning' };
          show(res);
          return res;
        } finally {
          setBusy(false);
        }
      }

      if (!actor) return { ok: false, message: 'Please sign in first.' };
      const db: DbState = JSON.parse(JSON.stringify(demoDbRef.current));
      const res = runEngineAction(db, actor, name, args) as RunResult;
      demoDbRef.current = db;
      setDemoDb(db);
      syncUsers(db.users as never);
      show(res);
      return res;
    },
    [apiMode, actor, addToast, syncUsers, logout]
  );

  const logRecordView = useCallback(
    (kind: 'family' | 'student', id: string, label?: string) => {
      if (!currentUser || currentUser.role === 'parent' || currentUser.role === 'student') return;
      void run('logView', { kind, id, label }, { quiet: true });
    },
    [currentUser?.id, currentUser?.role, run]
  );

  // ---- relational helpers -----------------------------------------------------------
  const getStudentById = (id: string) => students.find((s) => s.id === id);
  const getFamilyById = (id: string) => families.find((f) => f.id === id);
  const getClassById = (id: string) => classes.find((c) => c.id === id || c.name === id);
  const getTeacherById = (id: string) => teachers.find((t) => t.id === id);

  const getStudentsByClass = (classIdOrName: string) => {
    const cls = classes.find((c) => c.id === classIdOrName || c.name === classIdOrName);
    if (!cls) return students.filter((s) => s.className === classIdOrName || s.classId === classIdOrName);
    return students.filter((s) => cls.studentIds.includes(s.id) || s.className === cls.name);
  };
  const getStudentsByFamily = (familyId: string) => students.filter((s) => s.familyId === familyId);
  const getActivitiesByStudent = (studentId: string) => activities.filter((a) => a.studentId === studentId);
  const getActivitiesByFamily = (familyId: string) => activities.filter((a) => a.familyId === familyId);
  const getActivitiesByTeacher = (teacherId: string) => activities.filter((a) => a.awardedByTeacherId === teacherId);

  const getFamilyImpactBreakdown = (familyId: string): FamilyImpactBreakdown | undefined => {
    const family = families.find((f) => f.id === familyId);
    if (!family) return undefined;

    const familyActivities = activities.filter((a) => a.familyId === familyId && a.status !== 'under_review');
    
    // Separate student vs parent entries
    const studentRules = categoryRules.filter((r) => r.type === 'student');
    const parentRules = categoryRules.filter((r) => r.type === 'parent');
    
    const studentCatIds = new Set(studentRules.map((r) => r.id));
    const parentCatIds = new Set(parentRules.map((r) => r.id));

    let studentRawPoints = 0;
    let parentRawPoints = 0;
    const categoryTotals: Record<CategoryId, number> = {
      attendance_punctuality: 0,
      assignments: 0,
      projects: 0,
      behaviour_character: 0,
      participation: 0,
      pta_meetings: 0,
      event_attendance: 0,
      communication: 0,
      volunteering: 0
    };

    // Initialize category totals from family's current categoryScores
    Object.keys(family.categoryScores || {}).forEach((k) => {
      const catKey = k as CategoryId;
      categoryTotals[catKey] = family.categoryScores[catKey] || 0;
      if (studentCatIds.has(catKey)) {
        studentRawPoints += categoryTotals[catKey];
      } else if (parentCatIds.has(catKey)) {
        parentRawPoints += categoryTotals[catKey];
      }
    });

    const totalRawPoints = studentRawPoints + parentRawPoints;
    const studentWeightRatio = studentRules.reduce((acc, r) => acc + r.currentWeight, 0); // 80%
    const parentWeightRatio = parentRules.reduce((acc, r) => acc + r.currentWeight, 0); // 20%

    // Calculate individual student contributions
    const studentContributions = family.children.map((child) => {
      const childActivities = familyActivities.filter((a) => a.studentId === child.id);
      const points = childActivities.reduce((acc, a) => acc + a.rawPoints, 0);
      return {
        student: child,
        points,
        activityCount: childActivities.length,
        recentActivities: childActivities.slice(0, 5)
      };
    });

    const parentEntries = familyActivities.filter((a) => !a.studentId || a.categoryType === 'parent');

    return {
      family,
      studentRawPoints,
      parentRawPoints,
      totalRawPoints,
      studentWeightRatio,
      parentWeightRatio,
      weightedImpactScore: family.termlyScore,
      studentContributions,
      parentEntries,
      categoryTotals
    };
  };

  const currentFamily = families.find((f) => f.id === currentFamilyId) || (role === 'parent' || role === 'student' ? families[0] : undefined);

  // ---- operations (thin wrappers over the engine) ----------------------------------------
  const awardPoints: PulseContextType['awardPoints'] = (p) => run('awardPoints', p);
  const batchAwardPoints: PulseContextType['batchAwardPoints'] = (p) => run('batchAwardPoints', p);
  const submitCorrection = (activityId: string, reason: string) => void run('submitCorrection', { activityId, reason });
  const resolveCorrection = (correctionId: string, decision: 'resolved' | 'declined', note: string, pointsDelta?: number) =>
    void run('resolveCorrection', { correctionId, decision, note, pointsDelta });
  const sendMessage: PulseContextType['sendMessage'] = (m) => run('sendMessage', m);
  const replyToMessage = (messageId: string, body: string) => run('replyToMessage', { messageId, body });
  const markMessageRead = (messageId: string) => void run('markRead', { messageId }, { quiet: true });
  const acknowledgeMessage = (messageId: string) => run('acknowledgeMessage', { messageId });
  const updateCategoryWeights = (weights: Record<CategoryId, number>) => void run('updateWeights', { weights });
  const resetCategoryWeightsToDefault = () => void run('updateWeights', { reset: true });
  const triggerAutomatedAlert: PulseContextType['triggerAutomatedAlert'] = (type) => void run('triggerAlert', { type, familyId: currentFamilyId || undefined });

  const resetAllData = () => {
    if (apiMode) return;
    const fresh = freshDemoDb(authUsers as DbState['users']);
    demoDbRef.current = fresh;
    setDemoDb(fresh);
    addToast('info', 'Reset complete', 'Sample school records were reloaded.');
  };

  const getLeaderboardData: PulseContextType['getLeaderboardData'] = (timeframe, category) => {
    const lb = state?.leaderboards[`${timeframe}:${category}`];
    if (!lb) {
      return { rankedFamilies: [], topThree: [], publicEnabled: true, scoresHidden: false };
    }
    return {
      rankedFamilies: lb.rankedFamilies,
      topThree: lb.topThree,
      categoryWinner: lb.categoryWinner,
      publicEnabled: lb.publicEnabled,
      scoresHidden: lb.scoresHidden,
      currentUserRank: currentFamilyId ? lb.rankByFamily[currentFamilyId] : undefined
    };
  };

  return (
    <PulseContext.Provider
      value={{
        role,
        setRole,
        currentFamilyId,
        setCurrentFamilyId,
        currentFamily,
        mode: apiMode ? 'api' : 'demo',
        loadState,
        loadError,
        reload,
        busy,
        families,
        classes,
        teachers,
        students,
        parents,
        activities,
        categoryRules,
        messages,
        corrections,
        auditLogs,
        access,
        terms,
        activeTerm,
        settings,
        calendar,
    polls,
    pollAnswers,
    voices,
    certificates,
    homework,
    registers,
    classMessages,
        classTeam,
    certificateTerm,
        me,
        notifications,
        accounts,
        toasts,
        addToast,
        removeToast,
        getStudentById,
        getFamilyById,
        getClassById,
        getTeacherById,
        getStudentsByClass,
        getStudentsByFamily,
        getActivitiesByStudent,
        getActivitiesByFamily,
        getActivitiesByTeacher,
        getFamilyImpactBreakdown,
        run,
        logRecordView,
        awardPoints,
        batchAwardPoints,
        submitCorrection,
        resolveCorrection,
        sendMessage,
        replyToMessage,
        markMessageRead,
        acknowledgeMessage,
        updateCategoryWeights,
        resetCategoryWeightsToDefault,
        triggerAutomatedAlert,
        resetAllData,
        canResetDemoData: !apiMode,
        getLeaderboardData
      }}
    >
      {children}
    </PulseContext.Provider>
  );
};

export const usePulse = () => {
  const context = useContext(PulseContext);
  if (!context) {
    throw new Error('usePulse must be used within a PulseProvider');
  }
  return context;
};
