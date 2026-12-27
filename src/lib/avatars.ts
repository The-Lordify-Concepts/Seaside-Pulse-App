/**
 * Profile photos on the client.
 *  - API mode: photos are fetched with the signed-in token (never public URLs) and cached as blob URLs.
 *  - Demo mode: photos are small data URLs kept in this browser only.
 * A photo is resized and compressed here before upload, so a phone camera picture becomes ~20-60 KB.
 */
import { useEffect, useSyncExternalStore } from 'react';
import { getApiBase, getStoredToken, isApiConfigured } from './api';
import { AVATAR_MAX_BYTES } from '../../shared/avatars';

const DEMO_KEY = 'pulse_demo_avatars_v1';
const SIZE = 320;

type Listener = () => void;
const listeners = new Set<Listener>();
let snapshot = 0;
const bump = () => { snapshot++; listeners.forEach((l) => l()); };

let versions: Record<string, number> = {};
const urls = new Map<string, string>(); // "key@version" -> object/data URL
const inflight = new Set<string>();
let indexToken: string | null | undefined;
let indexLoading: Promise<void> | null = null;

const demoRead = (): Record<string, string> => {
  try { return JSON.parse(localStorage.getItem(DEMO_KEY) || '{}'); } catch { return {}; }
};
const demoWrite = (m: Record<string, string>) => {
  try { localStorage.setItem(DEMO_KEY, JSON.stringify(m)); } catch { /* storage full or blocked */ }
};

const authHeaders = (): Record<string, string> => {
  const t = getStoredToken();
  return t ? { Authorization: `Bearer ${t}` } : {};
};

async function loadIndex(): Promise<void> {
  const token = getStoredToken();
  if (indexToken === token && indexLoading) return indexLoading;
  if (indexToken !== token) { // someone else signed in: forget the previous person's photos
    versions = {};
    urls.forEach((u) => { if (u.startsWith('blob:')) URL.revokeObjectURL(u); });
    urls.clear();
    inflight.clear();
  }
  indexToken = token;
  if (!token) { bump(); return Promise.resolve(); }
  indexLoading = fetch(`${getApiBase()}/api/avatars/index`, { headers: authHeaders() })
    .then((r) => (r.ok ? r.json() : { versions: {} }))
    .then((d: { versions: Record<string, number> }) => { versions = d.versions || {}; bump(); })
    .catch(() => { /* photos are optional; initials are shown */ });
  return indexLoading;
}

async function fetchPhoto(key: string, ver: number) {
  const id = `${key}@${ver}`;
  if (urls.has(id) || inflight.has(id)) return;
  inflight.add(id);
  try {
    const r = await fetch(`${getApiBase()}/api/avatars/${encodeURIComponent(key)}?v=${ver}`, { headers: authHeaders() });
    if (r.ok) urls.set(id, URL.createObjectURL(await r.blob()));
  } catch { /* leave initials */ }
  inflight.delete(id);
  bump();
}

/** The photo for a slot like "student:abc", or null while loading / when there is none. */
export function useAvatarUrl(key?: string | null): string | null {
  useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => snapshot);
  const api = isApiConfigured();
  useEffect(() => {
    if (!key) return;
    if (api) {
      void loadIndex().then(() => { const v = versions[key]; if (v) void fetchPhoto(key, v); });
    }
  });
  if (!key) return null;
  if (!api) return demoRead()[key] || null;
  const v = versions[key];
  return v ? urls.get(`${key}@${v}`) || null : null;
}

/** Resize + centre-crop to a square JPEG that fits the server limit. */
export async function photoToBlob(file: File): Promise<Blob> {
  if (!/^image\/(jpeg|png|webp|heic|heif)$/i.test(file.type) && !file.type.startsWith('image/')) {
    throw new Error('Please choose a photo (JPEG, PNG or WebP).');
  }
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    throw new Error('This photo format is not supported by your browser. Try a JPEG or PNG.');
  }
  const side = Math.min(bitmap.width, bitmap.height);
  const canvas = document.createElement('canvas');
  canvas.width = SIZE; canvas.height = SIZE;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, SIZE, SIZE);
  ctx.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, SIZE, SIZE);
  bitmap.close?.();
  for (const q of [0.85, 0.75, 0.65, 0.5]) {
    const blob: Blob | null = await new Promise((res) => canvas.toBlob(res, 'image/jpeg', q));
    if (blob && blob.size <= AVATAR_MAX_BYTES) return blob;
  }
  throw new Error('That photo is too detailed to shrink. Try another one.');
}

const toDataUrl = (b: Blob) => new Promise<string>((res, rej) => {
  const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = rej; r.readAsDataURL(b);
});

export async function saveAvatar(key: string, file: File): Promise<void> {
  const blob = await photoToBlob(file);
  if (!isApiConfigured()) {
    const m = demoRead(); m[key] = await toDataUrl(blob); demoWrite(m); bump(); return;
  }
  const r = await fetch(`${getApiBase()}/api/avatars/${encodeURIComponent(key)}`, {
    method: 'PUT', headers: { ...authHeaders(), 'Content-Type': 'image/jpeg' }, body: blob
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error((d as { error?: string }).error || 'The photo could not be saved.');
  versions = { ...versions, [key]: (d as { version: number }).version };
  bump();
}

export async function removeAvatar(key: string): Promise<void> {
  if (!isApiConfigured()) { const m = demoRead(); delete m[key]; demoWrite(m); bump(); return; }
  const r = await fetch(`${getApiBase()}/api/avatars/${encodeURIComponent(key)}`, { method: 'DELETE', headers: authHeaders() });
  if (!r.ok) throw new Error('The photo could not be removed.');
  const next = { ...versions }; delete next[key]; versions = next;
  bump();
}
