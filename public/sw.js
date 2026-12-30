/* PULSE service worker: caches the app shell so it opens fast on slow
   connections. API calls and sign-in are NEVER cached (private data). */
const CACHE = 'pulse-shell-v1';
const SHELL = ['/', '/manifest.webmanifest', '/icons/icon-192.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// Phone notifications. The text comes ready from the school's server, encrypted for this phone only.
self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { /* show the general text */ }
  e.waitUntil(Promise.all([
    self.registration.showNotification(d.title || 'The Seaside Schools', {
      body: d.body || 'There is something new for you in PULSE.',
      icon: '/icons/icon-192.png',
      badge: '/icons/badge-96.png',
      tag: d.id || 'pulse',
      renotify: true, // every one makes itself heard, also when another is still showing
      silent: false,
      vibrate: [250, 120, 250], // Android; the sound itself is the one chosen on the phone
      timestamp: Date.now(),
      data: { open: d.open || 'home' }
    }),
    tellPages({ type: 'pulse-new' })
  ]));
});

const pages = () => self.clients.matchAll({ type: 'window', includeUncontrolled: true });
const tellPages = async (message) => { for (const c of await pages()) c.postMessage(message); };

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const open = (e.notification.data && e.notification.data.open) || 'home';
  e.waitUntil((async () => {
    const [page] = await pages();
    if (page) {
      page.postMessage({ type: 'pulse-open', open });
      try { await page.focus(); return; } catch { /* open a new one instead */ }
    }
    await self.clients.openWindow(`/?open=${encodeURIComponent(open)}`);
  })());
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin) return; // API is cross-origin: untouched
  if (req.mode === 'navigate') {
    // Network first so updates arrive; fall back to the cached shell offline.
    e.respondWith(fetch(req).catch(() => caches.match('/')));
    return;
  }
  if (url.pathname.startsWith('/assets/') || url.pathname.startsWith('/icons/')) {
    // Hashed build files never change: cache first.
    e.respondWith(
      caches.match(req).then((hit) => hit || fetch(req).then((res) => {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(req, copy));
        return res;
      }))
    );
  }
});
