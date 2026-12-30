import crypto from 'crypto';
import { commitDb, readDb, withDb } from '../db.js';
import { normalizePhone } from '../../shared/phone.js';
import { sendTemplate, providerMode } from './whatsapp.js';

const SECRET = process.env.PULSE_SESSION_SECRET || 'seaside-pulse-dev-secret-change-me';
const TTL_MS = 10 * 60_000;
const MAX_ATTEMPTS = 5;
const PER_PHONE_PER_15_MIN = 3;

const hashCode = (userId: string, code: string) => crypto.createHmac('sha256', SECRET).update(`${userId}:${code}`).digest('hex');
const sixDigits = () => String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');

/** Phone sign-in is for parents and teachers. Administrator accounts always use email and password. */
const PHONE_ROLES = new Set(['parent', 'teacher']);

export const phoneLoginAvailable = () => providerMode() !== 'none';

// In-memory limit per client address (one API process)
const ipHits = new Map<string, number[]>();
export function ipAllowed(ip: string, max = 12, windowMs = 60 * 60_000): boolean {
  const now = Date.now();
  const hits = (ipHits.get(ip) || []).filter((t) => now - t < windowMs);
  if (hits.length >= max) { ipHits.set(ip, hits); return false; }
  hits.push(now); ipHits.set(ip, hits);
  return true;
}

export interface RequestOutcome { devCode?: string }

/** Always looks the same to the caller whether or not the number exists (no account guessing). */
export async function requestCode(rawPhone: string): Promise<RequestOutcome> {
  const phone = normalizePhone(rawPhone);
  if (!phone) return {};
  const db = readDb();
  const user = db.users.find((u) => u.phone === phone && u.isActive !== false && PHONE_ROLES.has(u.role));
  if (!user) return {};

  const now = Date.now();
  const recent = (db.otps || []).filter((o) => o.userId === user.id && now - new Date(o.createdAt).getTime() < 15 * 60_000);
  if (recent.length >= PER_PHONE_PER_15_MIN) return {};

  const code = sixDigits();
  await commitDb((d) => { // saved before it is sent, so the code always works
    d.otps = [...(d.otps || []).filter((o) => new Date(o.expiresAt).getTime() > now), {
      id: crypto.randomBytes(6).toString('hex'), userId: user.id, codeHash: hashCode(user.id, code),
      expiresAt: new Date(now + TTL_MS).toISOString(), attempts: 0, createdAt: new Date(now).toISOString()
    }];
  });
  const r = await sendTemplate('otp', phone, [code]);
  if (!r.ok) console.error('Sign-in code could not be sent:', r.error);
  // Only for local testing (no WhatsApp account connected): the code is returned so the screen can be tried
  const showDev = providerMode() === 'console' && process.env.NODE_ENV !== 'production';
  return showDev ? { devCode: code } : {};
}

export type VerifyResult = { ok: true; userId: string } | { ok: false };

export function verifyCode(rawPhone: string, code: string): VerifyResult {
  const phone = normalizePhone(rawPhone);
  const clean = String(code || '').replace(/\D/g, '');
  if (!phone || clean.length !== 6) return { ok: false };
  const db = readDb();
  const user = db.users.find((u) => u.phone === phone && u.isActive !== false && PHONE_ROLES.has(u.role));
  if (!user) return { ok: false };
  const now = Date.now();
  const live = (db.otps || [])
    .filter((o) => o.userId === user.id && new Date(o.expiresAt).getTime() > now && o.attempts < MAX_ATTEMPTS)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
  if (!live) return { ok: false };

  const good = crypto.timingSafeEqual(Buffer.from(hashCode(user.id, clean)), Buffer.from(live.codeHash));
  withDb((d) => {
    const o = d.otps?.find((x) => x.id === live.id);
    if (!o) return;
    if (good) {
      d.otps = (d.otps || []).filter((x) => x.userId !== user.id); // a code works once
      const u = d.users.find((x) => x.id === user.id);
      if (u) {
        u.phoneVerifiedAt = new Date().toISOString();
        if (u.whatsappOptIn === undefined) { u.whatsappOptIn = true; u.whatsappOptInSource = 'self'; }
        u.lastLoginAt = new Date().toISOString();
        if (u.email.endsWith('@phone.pulse.invalid')) u.mustChangePassword = false; // phone-only accounts have no password to change
      }
    } else {
      o.attempts += 1;
    }
  });
  return good ? { ok: true, userId: user.id } : { ok: false };
}
