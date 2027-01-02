import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { UserAccount, UserRole } from '../types/pulse';
import { INITIAL_USERS } from '../data/mockData';
import { canManageUsers } from '../utils/permissions';
import { api, ApiError, isApiConfigured, setStoredToken, getStoredToken } from '../lib/api';
import { forgetPush, pushEndpoint } from '../lib/push';

interface AuthContextType {
  currentUser: UserAccount | null;
  isAuthenticated: boolean;
  users: UserAccount[];
  login: (email: string, password?: string) => Promise<{ success: boolean; error?: string }>;
  loginAsDemoUser: (userId: string) => Promise<{ success: boolean; error?: string }>;
  /** Sign in with the code sent to the person's WhatsApp (server mode only) */
  loginWithPhoneCode: (phone: string, code: string) => Promise<{ success: boolean; error?: string }>;
  logout: () => void;
  /** Demo mode only: keeps the sign-in list in step with accounts created by the admin tools. */
  syncUsers: (users: UserAccount[]) => void;
  refreshLinks: (linked: UserAccount['linkedEntities'], now?: Pick<UserAccount, 'off' | 'viewOnly'>) => void;
  /** True when sign-in is handled by the real school server */
  serverMode: boolean;
  requestPasswordReset: (email: string) => { success: boolean; message: string };
  updateUserAccount: (updated: Partial<UserAccount>) => void;
  assignTeacherClasses: (userId: string, classNames: string[]) => { success: boolean; message: string };
  updateUserByAdmin: (userId: string, updates: Partial<UserAccount>) => { success: boolean; message: string };
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

const AUTH_STORAGE_KEY = 'pulse_auth_session_v1';
const USERS_STORAGE_KEY = 'pulse_auth_users_v1';

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [users, setUsers] = useState<UserAccount[]>(() => {
    try {
      const saved = localStorage.getItem(USERS_STORAGE_KEY);
      return saved ? JSON.parse(saved) : INITIAL_USERS;
    } catch {
      return INITIAL_USERS;
    }
  });

  const [currentUser, setCurrentUser] = useState<UserAccount | null>(() => {
    try {
      if (isApiConfigured() && !getStoredToken()) return null; // a server session needs a token
      const saved = localStorage.getItem(AUTH_STORAGE_KEY);
      return saved ? JSON.parse(saved) : null;
    } catch {
      return null;
    }
  });

  useEffect(() => {
    if (currentUser) {
      localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(currentUser));
    } else {
      localStorage.removeItem(AUTH_STORAGE_KEY);
    }
  }, [currentUser]);

  useEffect(() => {
    localStorage.setItem(USERS_STORAGE_KEY, JSON.stringify(users));
  }, [users]);

  const serverMode = isApiConfigured();

  const applyLocalUser = (found: UserAccount) => {
    const updatedUser = { ...found, lastLoginAt: new Date().toISOString() };
    setCurrentUser(updatedUser);
    setUsers((prev) => prev.map((u) => (u.id === found.id ? updatedUser : u)));
    return updatedUser;
  };

  const startServerSession = (res: { token: string; user: Record<string, unknown> }) => {
    setStoredToken(res.token);
    setCurrentUser(res.user as unknown as UserAccount);
  };

  const errorText = (e: unknown) =>
    e instanceof ApiError && e.status !== 0 && e.status < 500
      ? e.message
      : 'We could not reach the school system. Please check your connection and try again.';

  const login = async (email: string, password?: string): Promise<{ success: boolean; error?: string }> => {
    const cleanEmail = email.trim().toLowerCase();
    if (serverMode) {
      try {
        startServerSession(await api.login(cleanEmail, password));
        return { success: true };
      } catch (e) {
        return { success: false, error: errorText(e) };
      }
    }
    const found = users.find((u) => (u.email.toLowerCase() === cleanEmail || (u.username || '').toLowerCase() === cleanEmail) && u.isActive !== false);
    if (!found) {
      return {
        success: false,
        error: 'No active school account found with this username or email. Please check spelling or contact the school office.'
      };
    }
    applyLocalUser(found);
    return { success: true };
  };

  const loginWithPhoneCode = async (phone: string, code: string): Promise<{ success: boolean; error?: string }> => {
    try {
      startServerSession(await api.phoneVerify(phone, code));
      return { success: true };
    } catch (e) {
      return { success: false, error: errorText(e) };
    }
  };

  const loginAsDemoUser = async (userId: string): Promise<{ success: boolean; error?: string }> => {
    if (serverMode) {
      try {
        startServerSession(await api.loginDemo(userId));
        return { success: true };
      } catch (e) {
        return {
          success: false,
          error:
            e instanceof ApiError && e.status === 403
              ? 'Demo sign-in is switched off for the live school system. Please use your school email and password.'
              : errorText(e)
        };
      }
    }
    const found = users.find((u) => u.id === userId);
    if (!found) return { success: false, error: 'That demo account is not available.' };
    applyLocalUser(found);
    return { success: true };
  };

  const logout = () => {
    if (serverMode) {
      // An expired session (the server says no) keeps this phone connected; signing out does not
      if (getStoredToken()) api.logout(pushEndpoint()).then(forgetPush).catch(() => undefined);
      setStoredToken(null);
    }
    setCurrentUser(null);
  };

  /** The school changed this person's classes or subjects: show them without a new sign-in. */
  const refreshLinks = useCallback((linked: UserAccount['linkedEntities'], now?: Pick<UserAccount, 'off' | 'viewOnly'>) => {
    setCurrentUser((cur) => {
      if (!cur) return cur;
      const next = { ...cur, linkedEntities: linked, ...(now ? { off: now.off, viewOnly: now.viewOnly } : {}) };
      return JSON.stringify([cur.linkedEntities, cur.off, cur.viewOnly]) !== JSON.stringify([next.linkedEntities, next.off, next.viewOnly]) ? next : cur;
    });
  }, []);

  const syncUsers = (next: UserAccount[]) => {
    if (serverMode) return;
    setUsers((next as (UserAccount & { passwordHash?: string })[]).map(({ passwordHash: _p, ...u }) => u as UserAccount));
    const mine = next.find((u) => u.id === currentUser?.id);
    if (mine) refreshLinks(mine.linkedEntities);
  };

  const requestPasswordReset = (email: string): { success: boolean; message: string } => {
    const cleanEmail = email.trim().toLowerCase();
    if (serverMode) {
      // Passwords are reset by the school office; we never reveal whether an email is registered.
      return {
        success: true,
        message:
          'Please contact the school office to reset your password. They will issue you a new temporary password that you can change after signing in.'
      };
    }
    const found = users.find((u) => u.email.toLowerCase() === cleanEmail);
    if (!found) {
      return {
        success: false,
        message: 'No registered school account found with that email.'
      };
    }

    return {
      success: true,
      message: `Password reset instructions have been sent to ${found.email}. Please follow the link in your school inbox.`
    };
  };

  const updateUserAccount = (updated: Partial<UserAccount>) => {
    if (!currentUser) return;
    const modified = { ...currentUser, ...updated };
    setCurrentUser(modified);
    setUsers((prev) => prev.map((u) => (u.id === modified.id ? modified : u)));
  };

  /**
   * Admin-only: Assign or update teacher classes
   */
  const assignTeacherClasses = (userId: string, classNames: string[]): { success: boolean; message: string } => {
    if (!canManageUsers(currentUser)) {
      return {
        success: false,
        message: 'Permission Denied: Only School Administrators can assign classes or modify accounts.'
      };
    }

    const targetUser = users.find((u) => u.id === userId);
    if (!targetUser) {
      return { success: false, message: 'User account not found.' };
    }

    const updatedUser: UserAccount = {
      ...targetUser,
      linkedEntities: {
        ...targetUser.linkedEntities,
        assignedClasses: classNames
      }
    };

    setUsers((prev) => prev.map((u) => (u.id === userId ? updatedUser : u)));
    if (currentUser?.id === userId) {
      setCurrentUser(updatedUser);
    }

    return {
      success: true,
      message: `Successfully updated class assignments for ${targetUser.name}: ${classNames.join(', ')}`
    };
  };

  /**
   * Admin-only: Edit user accounts
   */
  const updateUserByAdmin = (userId: string, updates: Partial<UserAccount>): { success: boolean; message: string } => {
    if (!canManageUsers(currentUser)) {
      return {
        success: false,
        message: 'Permission Denied: Only School Administrators can modify accounts.'
      };
    }

    const targetUser = users.find((u) => u.id === userId);
    if (!targetUser) {
      return { success: false, message: 'User account not found.' };
    }

    const updatedUser: UserAccount = {
      ...targetUser,
      ...updates,
      linkedEntities: {
        ...targetUser.linkedEntities,
        ...(updates.linkedEntities || {})
      }
    };

    setUsers((prev) => prev.map((u) => (u.id === userId ? updatedUser : u)));
    if (currentUser?.id === userId) {
      setCurrentUser(updatedUser);
    }

    return {
      success: true,
      message: `Account settings updated for ${targetUser.name}`
    };
  };

  return (
    <AuthContext.Provider
      value={{
        currentUser,
        isAuthenticated: !!currentUser,
        users,
        login,
        loginAsDemoUser,
        loginWithPhoneCode,
        logout,
        syncUsers,
        refreshLinks,
        serverMode,
        requestPasswordReset,
        updateUserAccount,
        assignTeacherClasses,
        updateUserByAdmin
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
