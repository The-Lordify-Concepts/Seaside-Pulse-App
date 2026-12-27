import { INITIAL_ACTIVITIES, INITIAL_AUDIT_LOGS, INITIAL_CATEGORY_RULES, INITIAL_CLASSES, INITIAL_CORRECTIONS, INITIAL_FAMILIES, INITIAL_MESSAGES, INITIAL_PARENTS, INITIAL_STUDENTS, INITIAL_TEACHERS, INITIAL_USERS } from '../../src/data/mockData';
import { migrateDb, type Actor, type DbState } from '../engine';
import type { UserAccount } from '../../src/types/pulse';

const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x));

export const makeDb = (): DbState => {
  const extraUsers: UserAccount[] = [
    { id: 'user-parent-adebayo', name: 'Folake Adebayo', email: 'folake@x.edu', role: 'parent', linkedEntities: { familyId: 'fam-adebayo', parentId: 'par-folake' } },
    { id: 'user-parent-chen', name: 'David Chen', email: 'david@x.edu', role: 'parent', linkedEntities: { familyId: 'fam-chen', parentId: 'par-david' } }
  ];
  return migrateDb({
    users: clone([...INITIAL_USERS, ...extraUsers]),
    families: clone(INITIAL_FAMILIES),
    students: clone(INITIAL_STUDENTS),
    parents: clone(INITIAL_PARENTS),
    teachers: clone(INITIAL_TEACHERS),
    classes: clone(INITIAL_CLASSES),
    activities: clone(INITIAL_ACTIVITIES),
    messages: clone(INITIAL_MESSAGES),
    corrections: clone(INITIAL_CORRECTIONS),
    categoryRules: clone(INITIAL_CATEGORY_RULES),
    auditLogs: clone(INITIAL_AUDIT_LOGS)
  } as never);
};

export const as = (db: DbState, userId: string): Actor => {
  const u = db.users.find((x) => x.id === userId)!;
  return { ...u } as Actor;
};

export const BENNETT = 'user-parent-bennett';
export const ADEBAYO = 'user-parent-adebayo';
export const CHEN = 'user-parent-chen';
export const REED = 'user-teacher-reed'; // 5A, 5B
export const OKAFOR = 'user-teacher-okafor'; // 2B, 2P
export const ADMIN = 'user-admin-shaw';
export const LEO = 'user-student-leo';
