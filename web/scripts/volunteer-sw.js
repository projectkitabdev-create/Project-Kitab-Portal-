/* Service worker for volunteer.projectkitab.org only. vite.config.ts fills in VERSION and FILES at
   build time and writes it to /volunteer-sw.js. It keeps the volunteer app's own files, so the app
   opens with no signal; the ticket and briefing come from lib/offline.ts. It never keeps answers
   from the server. */
// Shows notifications (public/push-sw.js), the same code as the member portal's.
importScripts('/push-sw.js');
const VERSION = '__VERSION__';
const FILES = __FILES__;
const NAME = 'volunteer-' + VERSION;

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(NAME);
    await Promise.all(FILES.map(async (path) => {
      const res = await fetch(path, { cache: 'reload' });
      // Right after a deploy the edge can answer a new file with index.html. Failing here retries later.
      const page = (res.headers.get('content-type') || '').includes('text/html');
      if (!res.ok || page !== (path === '/')) throw new Error('Unexpected answer for ' + path);
      await cache.put(path, res);
    }));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    // Includes what the member portal's worker kept here before volunteers had their own.
    for (const key of await caches.keys()) if (key !== NAME) await caches.delete(key);
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;
  const path = request.mode === 'navigate' ? '/' : url.pathname;
  if (!FILES.includes(path)) return;
  event.respondWith(caches.open(NAME).then((c) => c.match(path)).then((kept) => kept || fetch(request)));
});
