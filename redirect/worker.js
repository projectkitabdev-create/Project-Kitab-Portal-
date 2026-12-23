// The old workers.dev address. Sends every visit to the same path on the portal's own domain.
const NEW = 'https://portal.projectkitab.org';

// Installed copies of the old site are served from their service worker and would never see the
// redirect. A browser refuses a redirected /sw.js, so serve one that removes itself.
const SW = `self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil((async () => {
  for (const key of await caches.keys()) await caches.delete(key);
  await self.registration.unregister();
  for (const c of await self.clients.matchAll({ type: 'window' })) {
    const u = new URL(c.url);
    c.navigate('${NEW}' + u.pathname + u.search + u.hash);
  }
})()));
`;

export default {
  fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === '/sw.js') {
      return new Response(SW, { headers: { 'content-type': 'application/javascript', 'cache-control': 'no-cache' } });
    }
    // 302, not 301: browsers keep a 301 for good, so it could not be undone.
    return Response.redirect(NEW + url.pathname + url.search, 302);
  }
};
