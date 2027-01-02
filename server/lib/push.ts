/**
 * Phone notifications (Web Push). They work without any account at an outside company: the server
 * makes its own pair of keys the first time it starts and keeps them with the school's data.
 *
 * Optional environment: VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY replace the stored pair. Changing the
 * keys means every phone has to be connected again (the app does that by itself when it is opened).
 */
import crypto from 'crypto';
import { createRequire } from 'module';
import type { PushText } from '../../shared/wording.js';
import { commitDb, readDb, updateDb, type DbShape } from '../db.js';
import { wantsAlert } from '../../shared/access.js';
import { appLink, inQuietHours } from './notify.js';
import { noteAlerts, type AlertResult } from './record.js';

// This package has no module form that both the server and the tests can import directly
const webpush = createRequire(import.meta.url)('web-push') as typeof import('web-push');

export interface Device { id: string; userId: string; endpoint: string; p256dh: string; auth: string; since: string }
export interface PushItem extends PushText {
  id: string;
  userId: string;
  /** Page of the app that opens when it is tapped */
  open?: string;
  /** Critical messages are delivered at night too */
  urgent?: boolean;
  createdAt: string;
  expiresAt: string;
  attempts?: number;
}

const MAX_DEVICES = 5; // per person
const DAY = 86400000;

export async function ensurePushKeys(): Promise<void> {
  if (process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY) return;
  if (readDb().pushKeys) return;
  await commitDb((db) => { db.pushKeys ||= webpush.generateVAPIDKeys(); });
}
const keys = (db: DbShape) =>
  process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY ? { publicKey: process.env.VAPID_PUBLIC_KEY, privateKey: process.env.VAPID_PRIVATE_KEY } : db.pushKeys;
export const publicPushKey = (): string | undefined => keys(readDb())?.publicKey;

/** Only the phone makers' own delivery services are accepted, so the server can never be made to
 *  call another address. PUSH_TEST_HOST is for the automatic tests and is ignored in production. */
const SERVICES = /(^|\.)(fcm\.googleapis\.com|push\.services\.mozilla\.com|push\.apple\.com|notify\.windows\.com)$/;
function allowedEndpoint(raw: unknown): boolean {
  try {
    const u = new URL(String(raw));
    if (process.env.NODE_ENV !== 'production' && process.env.PUSH_TEST_HOST && u.host === process.env.PUSH_TEST_HOST) return true;
    return u.protocol === 'https:' && !u.port && !u.username && SERVICES.test(u.hostname);
  } catch { return false; }
}
const deviceId = (endpoint: string) => `dev-${crypto.createHash('sha256').update(endpoint).digest('hex').slice(0, 24)}`;

/** Connects this phone to this person. A phone belongs to whoever signed in on it last. */
export function addDevice(userId: string, sub: { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } }): boolean {
  const { endpoint } = sub || {};
  const p256dh = String(sub?.keys?.p256dh || '');
  const auth = String(sub?.keys?.auth || '');
  if (!allowedEndpoint(endpoint) || String(endpoint).length > 1000 || !/^[\w-]{80,100}={0,2}$/.test(p256dh) || !/^[\w-]{20,30}={0,2}$/.test(auth)) return false;
  const id = deviceId(String(endpoint));
  updateDb((db) => {
    const all = db.devices || [];
    if (all.some((d) => d.id === id && d.userId === userId && d.p256dh === p256dh && d.auth === auth)) return db;
    const mine = all.filter((d) => d.userId === userId && d.id !== id).slice(-(MAX_DEVICES - 1));
    return { ...db, devices: [...all.filter((d) => d.userId !== userId && d.id !== id), ...mine, { id, userId, endpoint: String(endpoint), p256dh, auth, since: new Date().toISOString() }] };
  });
  return true;
}
export function removeDevice(userId: string, endpoint: unknown): void {
  const id = deviceId(String(endpoint));
  updateDb((db) => (db.devices?.some((d) => d.id === id && d.userId === userId) ? { ...db, devices: db.devices.filter((d) => d.id !== id) } : db));
}

/** People who can be reached on a phone or computer right now. */
export const connected = (db: DbShape): DbShape['users'] => {
  const ids = new Set((db.devices || []).map((d) => d.userId));
  return ids.size ? db.users.filter((u) => ids.has(u.id) && u.isActive !== false) : [];
};

/** Adds notifications to the waiting list; the worker sends them within seconds. */
export function queuePush(db: DbShape, list: ({ userId: string; open?: string; urgent?: boolean; hours?: number } & PushText)[], now = Date.now()): void {
  // nobody is alerted about something the Super Admin switched off for them
  const people = new Map(db.users.map((u) => [u.id, u]));
  list = list.filter((x) => wantsAlert(db.access, people.get(x.userId), x.open));
  if (!list.length) return;
  db.pushQueue = [
    ...(db.pushQueue || []),
    ...list.map(({ hours, ...x }) => ({
      ...x, title: x.title.slice(0, 80), body: x.body.slice(0, 240), id: `push-${now}-${crypto.randomBytes(4).toString('hex')}`,
      createdAt: new Date(now).toISOString(), expiresAt: new Date(now + (hours ? hours * 3600000 : DAY)).toISOString()
    }))
  ];
}

async function deliver(item: PushItem, device: Device, pair: { publicKey: string; privateKey: string }): Promise<'sent' | 'gone' | 'retry' | 'refused'> {
  try {
    const link = appLink();
    const r = webpush.generateRequestDetails(
      { endpoint: device.endpoint, keys: { p256dh: device.p256dh, auth: device.auth } },
      JSON.stringify({ title: item.title, body: item.body, open: item.open || 'home', id: item.id }),
      {
        vapidDetails: { subject: link.startsWith('https://') ? link : 'https://seaside-pulse.vercel.app', ...pair },
        TTL: Math.max(60, Math.round((Date.parse(item.expiresAt) - Date.now()) / 1000)),
        urgency: 'high' // otherwise a sleeping phone shows it only when it is next picked up
      }
    );
    const headers = Object.fromEntries(Object.entries(r.headers).filter(([k]) => k.toLowerCase() !== 'content-length').map(([k, v]) => [k, String(v)]));
    const res = await fetch(r.endpoint, { method: 'POST', headers, body: new Uint8Array(r.body as Buffer), redirect: 'error', signal: AbortSignal.timeout(10000) });
    await res.arrayBuffer().catch(() => undefined);
    if (res.ok) return 'sent';
    if (res.status === 404 || res.status === 410) return 'gone'; // turned off, or the app was removed
    return res.status === 429 || res.status >= 500 ? 'retry' : 'refused';
  } catch { return 'retry'; }
}

let running = false;
/** Sends what is waiting. Items are taken off the list first, so two servers never send the same one. */
export async function processPushes(limit = 200): Promise<number> {
  if (running) return 0;
  running = true;
  let sent = 0;
  try {
    if (!readDb().pushQueue?.length) return 0; // the outbox worker has just looked for newer data
    const mayGo = (i: PushItem) => !inQuietHours() || i.urgent || Date.parse(i.expiresAt) <= Date.now();
    if (!readDb().pushQueue!.some(mayGo)) return 0;
    const batch = await commitDb((db) => {
      const take = (db.pushQueue || []).filter(mayGo).slice(0, limit);
      const ids = new Set(take.map((i) => i.id));
      db.pushQueue = (db.pushQueue || []).filter((i) => !ids.has(i.id));
      return take;
    });
    const db = readDb();
    const pair = keys(db);
    if (!pair) return 0;
    const active = new Set(connected(db).map((u) => u.id));
    const jobs = batch.filter((i) => Date.parse(i.expiresAt) > Date.now() && active.has(i.userId)).flatMap((item) => (db.devices || []).filter((d) => d.userId === item.userId).map((device) => ({ item, device })));
    const gone = new Set<string>();
    const reached = new Set<string>();
    const again = new Map<string, PushItem>();
    let refused = 0;
    let next = 0;
    await Promise.all(Array.from({ length: Math.min(20, jobs.length) }, async () => {
      for (let j = jobs[next++]; j; j = jobs[next++]) {
        const r = await deliver(j.item, j.device, pair);
        if (r === 'sent') { sent++; reached.add(j.item.id); }
        else if (r === 'gone') gone.add(j.device.id);
        else if (r === 'refused') refused++;
        else again.set(j.item.id, j.item);
      }
    }));
    if (refused) console.warn(`${refused} phone notifications were refused by the delivery service.`);
    // try again only for people none of whose devices got it, a few times at most
    const retry = [...again.values()].filter((i) => !reached.has(i.id) && (i.attempts || 0) < 3).map((i) => ({ ...i, attempts: (i.attempts || 0) + 1 }));
    const later = new Set(retry.map((i) => i.id));
    const tried = new Set(jobs.filter((j) => !gone.has(j.device.id)).map((j) => j.item.id));
    const result = (i: PushItem): AlertResult => (reached.has(i.id) ? 'sent' : Date.parse(i.expiresAt) <= Date.now() ? 'expired' : tried.has(i.id) ? 'failed' : 'off');
    const done = batch.filter((i) => !later.has(i.id)).map((item) => ({ item, result: result(item) }));
    if (batch.length) {
      await commitDb((d) => {
        if (done.length) d.pushLog = noteAlerts(d, done);
        if (gone.size) d.devices = (d.devices || []).filter((x) => !gone.has(x.id));
        if (retry.length) d.pushQueue = [...(d.pushQueue || []), ...retry];
      });
    }
  } catch (e) {
    console.error('Phone notifications stopped early:', (e as Error).message);
  } finally {
    running = false;
  }
  return sent;
}
