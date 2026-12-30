import { api, getStoredToken, isApiConfigured } from './api';

/** Where this phone or browser stands with notifications.
 *  install = iPhone: only possible once PULSE is on the Home Screen. */
export type PushState = 'loading' | 'unavailable' | 'install' | 'blocked' | 'off' | 'on';

const ENDPOINT_KEY = 'pulse_push_endpoint_v1';
export const isIphone = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (/macintosh/i.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
const onHomeScreen = () => window.matchMedia?.('(display-mode: standalone)').matches || (navigator as unknown as { standalone?: boolean }).standalone === true;
const supported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

const remember = (endpoint: string | null) => {
  try { if (endpoint) localStorage.setItem(ENDPOINT_KEY, endpoint); else localStorage.removeItem(ENDPOINT_KEY); } catch { /* storage blocked */ }
};
/** The address of this phone, sent along when signing out so its notifications stop. */
export const pushEndpoint = (): string | undefined => { try { return localStorage.getItem(ENDPOINT_KEY) || undefined; } catch { return undefined; } };

const toBytes = (key: string) => Uint8Array.from(atob(key.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const sameKey = (sub: PushSubscription, key: string) => {
  const has = sub.options.applicationServerKey;
  if (!has) return true;
  const a = new Uint8Array(has);
  const b = toBytes(key);
  return a.length === b.length && a.every((x, i) => x === b[i]);
};

export async function pushState(): Promise<PushState> {
  if (!isApiConfigured()) return 'unavailable'; // demo mode
  if (!supported()) return isIphone() && !onHomeScreen() ? 'install' : 'unavailable';
  if (Notification.permission === 'denied') return 'blocked';
  const reg = await navigator.serviceWorker.getRegistration();
  if (!reg) return 'unavailable';
  return Notification.permission === 'granted' && (await reg.pushManager.getSubscription()) && pushEndpoint() ? 'on' : 'off';
}

async function connect(): Promise<void> {
  const { publicKey } = await api.pushKey();
  if (!publicKey) throw new Error('The school system cannot send notifications yet.');
  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (sub && !sameKey(sub, publicKey)) { await sub.unsubscribe(); sub = null; }
  sub ||= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: toBytes(publicKey) });
  await api.pushOn(sub.toJSON());
  remember(sub.endpoint);
}

/** Must be called from a tap: phones only then ask for permission. */
export async function turnPushOn(): Promise<PushState> {
  const answer = await Notification.requestPermission();
  if (answer !== 'granted') return answer === 'denied' ? 'blocked' : 'off';
  await connect();
  void api.pushTest().catch(() => undefined);
  return 'on';
}

export async function turnPushOff(): Promise<PushState> {
  const endpoint = pushEndpoint();
  if (endpoint) await api.pushOff(endpoint);
  await dropLocally();
  return 'off';
}

const dropLocally = async () => {
  remember(null);
  const reg = 'serviceWorker' in navigator ? await navigator.serviceWorker.getRegistration() : undefined;
  await (await reg?.pushManager?.getSubscription())?.unsubscribe();
};

/** After signing out here, this phone no longer shows that person's notifications. */
export const forgetPush = (): void => { if (pushEndpoint()) void dropLocally().catch(() => undefined); };

/** Whoever is signed in on this phone now is the one it notifies. Also renews an old connection. */
export async function syncPush(): Promise<void> {
  if (!isApiConfigured() || !getStoredToken() || !supported() || Notification.permission !== 'granted' || !pushEndpoint()) return;
  await connect().catch(() => undefined);
}
