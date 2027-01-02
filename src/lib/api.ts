/**
 * PULSE API client
 *
 * Enable the real backend with either:
 *   VITE_API_URL=http://localhost:3001
 * or (same-origin / Vite proxy):
 *   VITE_USE_API=true
 *
 * When not configured, the UI keeps using local mock + localStorage.
 */

const rawUrl = import.meta.env.VITE_API_URL as string | undefined;
const useApiFlag = import.meta.env.VITE_USE_API === 'true';

/** null = API disabled; '' = same-origin; otherwise absolute base */
const API_BASE: string | null =
  rawUrl !== undefined && String(rawUrl).trim() !== ''
    ? String(rawUrl).replace(/\/$/, '')
    : useApiFlag
      ? ''
      : null;

const TOKEN_KEY = 'pulse_api_token_v1';

export function getApiBase(): string | null {
  return API_BASE;
}

export function isApiConfigured(): boolean {
  return API_BASE !== null;
}

export function getStoredToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setStoredToken(token: string | null): void {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  } catch {
    /* ignore */
  }
}

/** True when API is configured and a session token exists */
export function isApiSessionActive(): boolean {
  return isApiConfigured() && Boolean(getStoredToken());
}

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  if (API_BASE === null) {
    throw new ApiError(0, 'API not configured (set VITE_API_URL or VITE_USE_API=true)');
  }

  const token = getStoredToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string> | undefined)
  };
  if (token) headers.Authorization = `Bearer ${token}`;

  let res: Response;
  let data: unknown;
  for (let attempt = 0; ; attempt++) {
    res = await fetch(`${API_BASE}${path}`, { ...options, headers });
    data = await res.json().catch(() => ({}));
    // "retry" means the server stored nothing of this request, so sending it again is safe
    if (res.status !== 503 || (data as { retry?: boolean }).retry !== true || attempt >= 2) break;
    await new Promise((r) => setTimeout(r, 400 * (attempt + 1)));
  }
  if (!res.ok) {
    const body = data as { error?: string; message?: string };
    throw new ApiError(res.status, body.error || body.message || res.statusText || 'Request failed');
  }
  return data as T;
}

import type { ClientState, ActionName, ActionResult } from '../../shared/engine';

export type BootstrapPayload = ClientState;

export interface TempCredential {
  name: string;
  role?: string;
  username?: string;
  email: string;
  /** Class, family or classes taught, to help the office hand slips to the right person */
  detail?: string;
  tempPassword: string;
}

export interface OutboxReport {
  provider: 'meta' | 'console' | 'none';
  quietNow: boolean;
  templates: Record<string, string>;
  counts: Record<string, number>;
  reachableParents: number;
  parentsWithPhone: number;
  items: { id: string; kind: string; to: string; person: string; status: string; attempts: number; createdAt: string; sentAt?: string; error?: string; test?: boolean }[];
}

/** One line of the Super Admin's record */
export interface RecordLine { id: string; at: string; name: string; role: string; title: string; text: string; status?: string; tone: 'green' | 'rose' | 'slate' }

export type ActionResponse = ActionResult & { credentials?: TempCredential[]; state?: ClientState };

export const api = {
  health: () => request<{ ok: boolean; seeded: boolean }>('/api/health'),

  login: (email: string, password?: string) =>
    request<{ token: string; user: Record<string, unknown> }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password })
    }),

  loginDemo: (userId: string) =>
    request<{ token: string; user: Record<string, unknown> }>('/api/auth/demo', {
      method: 'POST',
      body: JSON.stringify({ userId })
    }),

  me: () => request<{ user: Record<string, unknown> }>('/api/auth/me'),

  /** `endpoint`: this phone, which then stops receiving the person's notifications */
  logout: (endpoint?: string) => request<{ success: boolean }>('/api/auth/logout', { method: 'POST', body: JSON.stringify({ endpoint }) }),

  pushKey: () => request<{ publicKey: string | null }>('/api/notifications/push'),
  pushOn: (subscription: PushSubscriptionJSON) => request<{ ok: boolean }>('/api/notifications/push', { method: 'POST', body: JSON.stringify({ subscription }) }),
  pushOff: (endpoint: string) => request<{ ok: boolean }>('/api/notifications/push/off', { method: 'POST', body: JSON.stringify({ endpoint }) }),
  pushTest: () => request<{ ok: boolean }>('/api/notifications/push/test', { method: 'POST' }),

  authMethods: () => request<{ phone: boolean; messaging: boolean }>('/api/auth/methods'),
  phoneRequest: (phone: string) =>
    request<{ ok: boolean; devCode?: string }>('/api/auth/phone/request', { method: 'POST', body: JSON.stringify({ phone }) }),
  phoneVerify: (phone: string, code: string) =>
    request<{ token: string; user: Record<string, unknown> }>('/api/auth/phone/verify', { method: 'POST', body: JSON.stringify({ phone, code }) }),
  record: (kind: string, q = '', skip = 0) => request<{ total: number; items: RecordLine[] }>(`/api/record?${new URLSearchParams({ kind, q, skip: String(skip) })}`),
  outbox: () => request<OutboxReport>('/api/notifications/outbox'),

  demoAccounts: () =>
    request<{ accounts: { id: string; name: string; email: string; role: string }[] }>('/api/auth/demo-accounts'),

  /** Everything the signed-in user is allowed to see, already scoped on the server. */
  bootstrap: () => request<BootstrapPayload>('/api/pulse/bootstrap'),

  /** The single write path. The server validates permissions and returns the refreshed state. */
  action: (action: ActionName, args: unknown) =>
    request<ActionResponse>('/api/pulse/action', {
      method: 'POST',
      body: JSON.stringify({ action, args })
    }),

  changePassword: (currentPassword: string, newPassword: string) =>
    request<{ success: boolean }>('/api/auth/change-password', {
      method: 'POST',
      body: JSON.stringify({ currentPassword, newPassword })
    })
};
