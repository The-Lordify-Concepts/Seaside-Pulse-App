/**
 * Alerts for parents: when points are awarded or the school sends a message, queue a WhatsApp
 * template message. Queued items are sent by a background worker with retries, a quiet-hours rule
 * and a daily cap per person.
 */
import crypto from 'crypto';
import { isMessageVisibleTo } from '../../shared/messages.js';
import { commitDb, readDb, refreshDb, type DbShape } from '../db.js';
import { sendTemplate, providerMode, type TemplateKind } from './whatsapp.js';

export interface OutboxItem {
  id: string;
  kind: TemplateKind;
  userId: string;
  to: string;
  params: string[];
  /** critical messages ignore quiet hours and the daily cap */
  urgent?: boolean;
  status: 'queued' | 'sent' | 'failed' | 'skipped';
  attempts: number;
  nextAttemptAt: string;
  createdAt: string;
  sentAt?: string;
  error?: string;
  messageId?: string;
  test?: boolean;
}

const DAILY_CAP = Number(process.env.WHATSAPP_DAILY_CAP || 6);
const MAX_KEEP = 400;
const TZ = process.env.NOTIFY_TIMEZONE || 'Africa/Lagos';
/** "21-6" means no alerts between 21:00 and 06:00 local time. Use "off" to disable. */
const QUIET = (process.env.NOTIFY_QUIET_HOURS || '21-6').toLowerCase();

export const appLink = () => (process.env.APP_URL || (process.env.ALLOWED_ORIGINS || '').split(',')[0] || 'the PULSE app').trim();

export function inQuietHours(now = new Date()): boolean {
  if (QUIET === 'off') return false;
  const m = QUIET.match(/^(\d{1,2})-(\d{1,2})$/);
  if (!m) return false;
  const [from, to] = [Number(m[1]), Number(m[2])];
  const hour = Number(new Intl.DateTimeFormat('en-GB', { hour: 'numeric', hour12: false, timeZone: TZ }).format(now)) % 24;
  return from > to ? hour >= from || hour < to : hour >= from && hour < to;
}

const firstName = (n: string) => (n || '').replace(/^(Mr|Mrs|Ms|Dr|Chief|Engr|Pastor|Prof)\.?\s+/i, '').split(/\s+/)[0] || 'there';
const childFirst = (n: string) => (n || 'Your child').split(/\s+/)[0];

const newId = () => `out-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;

type Db = DbShape;
type Recipient = Db['users'][number];

/** Parents who have a phone number and have said yes to WhatsApp alerts. */
const reachable = (db: Db): Recipient[] =>
  db.users.filter((u) => u.role === 'parent' && u.isActive !== false && !!u.phone && u.whatsappOptIn === true);

function push(db: Db, item: Omit<OutboxItem, 'id' | 'status' | 'attempts' | 'nextAttemptAt' | 'createdAt'>) {
  const now = new Date().toISOString();
  db.outbox = [...(db.outbox || []), { ...item, id: newId(), status: 'queued' as const, attempts: 0, nextAttemptAt: now, createdAt: now }].slice(-MAX_KEEP);
}

/**
 * Compare the database before and after one action and queue alerts for what is new.
 * `before` holds the ids that existed before the action ran.
 */
export function queueAlerts(db: Db, before: { activities: Set<string>; messages: Set<string> }): number {
  const people = reachable(db);
  if (people.length === 0) return 0;
  const ctx = { families: db.families, students: db.students };
  let queued = 0;

  // 1. New point awards -> one alert per family per action
  const fresh = db.activities.filter((a) => !before.activities.has(a.id) && a.status !== 'voided' && a.rawPoints > 0 && a.awardedByRole !== 'automated');
  const byFamily = new Map<string, typeof fresh>();
  fresh.forEach((a) => byFamily.set(a.familyId, [...(byFamily.get(a.familyId) || []), a]));
  for (const [familyId, list] of byFamily) {
    const total = list.reduce((n, a) => n + a.rawPoints, 0);
    const kids = [...new Set(list.map((a) => childFirst(a.studentName || '')).filter(Boolean))];
    const who = kids.length === 0 ? 'Your family' : kids.length <= 2 ? kids.join(' and ') : `${kids.length} children`;
    const reason = list.length === 1 ? list[0].title : `${list.length} recent awards`;
    for (const u of people.filter((p) => p.linkedEntities?.familyId === familyId)) {
      push(db, { kind: 'points', userId: u.id, to: u.phone!, params: [firstName(u.name), who, String(total), reason, appLink()] });
      queued++;
    }
  }

  // 2. New messages from staff or the school -> alert those who can see them
  const newMessages = db.messages.filter((m) => !before.messages.has(m.id) && m.senderRole !== 'parent' && !m.replyToId);
  for (const m of newMessages) {
    const wantsPhone = !m.channels || m.channels.length === 0 || m.channels.includes('whatsapp') || m.channels.includes('sms') || m.isAutomated === true;
    if (!wantsPhone) continue;
    const urgent = m.priority === 'critical' || m.priority === 'urgent';
    for (const u of people) {
      if (!isMessageVisibleTo(m, u as never, ctx)) continue;
      const confirm = !!m.requiresAcknowledgement;
      push(db, {
        kind: confirm ? 'confirm' : 'notice',
        userId: u.id,
        to: u.phone!,
        urgent,
        params: [firstName(u.name), m.title, appLink()]
      });
      queued++;
    }
  }
  return queued;
}

let timer: NodeJS.Timeout | null = null;
let running = false;

const startOfTodayMs = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d.getTime(); };

/** Sends what is due. Safe to call repeatedly; only one run at a time. */
export async function processOutbox(limit = 20): Promise<number> {
  if (running) return 0;
  running = true;
  let sent = 0;
  try {
    if (providerMode() === 'none') return 0;
    await refreshDb();
    const quiet = inQuietHours();
    const due = (readDb().outbox || [])
      .filter((i) => i.status === 'queued' && i.nextAttemptAt <= new Date().toISOString() && (!quiet || i.urgent))
      .slice(0, limit);
    for (const item of due) {
      const db = readDb();
      const user = db.users.find((u) => u.id === item.userId);
      const today = (db.outbox || []).filter((i) => i.userId === item.userId && i.status === 'sent' && i.kind !== 'otp' && new Date(i.sentAt || 0).getTime() >= startOfTodayMs()).length;
      let skip = '';
      if (!user || user.isActive === false || !user.phone || user.whatsappOptIn !== true) skip = 'Alerts are off for this person';
      else if (user.phone !== item.to) skip = 'Phone number changed after this was queued';
      else if (!item.urgent && today >= DAILY_CAP) skip = `Daily limit of ${DAILY_CAP} alerts reached`;
      if (skip) {
        await commitDb((d) => { const o = d.outbox?.find((x) => x.id === item.id); if (o) { o.status = 'skipped'; o.error = skip; } });
        continue;
      }
      // Reserve it first, so a second server running during an update does not send it too
      const mine = await commitDb((d) => {
        const o = d.outbox?.find((x) => x.id === item.id);
        if (!o || o.status !== 'queued' || o.nextAttemptAt !== item.nextAttemptAt) return false;
        o.nextAttemptAt = new Date(Date.now() + 5 * 60_000).toISOString();
        return true;
      });
      if (!mine) continue;
      const r = await sendTemplate(item.kind, item.to, item.params);
      await commitDb((d) => {
        const o = d.outbox?.find((x) => x.id === item.id);
        if (!o) return;
        o.attempts += 1;
        if (r.ok) { o.status = 'sent'; o.sentAt = new Date().toISOString(); o.messageId = r.messageId; o.test = r.test; o.error = undefined; }
        else if (r.retry && o.attempts < 4) { o.nextAttemptAt = new Date(Date.now() + o.attempts * 5 * 60_000).toISOString(); o.error = r.error; }
        else { o.status = 'failed'; o.error = r.error; }
      });
      if (r.ok) sent++;
      await new Promise((res) => setTimeout(res, 120)); // gentle pacing
    }
  } catch (e) {
    console.error('Alert sending stopped early:', (e as Error).message);
  } finally {
    running = false;
  }
  return sent;
}

export function startOutboxWorker() {
  if (timer) return;
  timer = setInterval(() => { void processOutbox(); }, Number(process.env.OUTBOX_INTERVAL_MS || 20_000));
  timer.unref?.();
}
export function stopOutboxWorker() { if (timer) clearInterval(timer); timer = null; }
