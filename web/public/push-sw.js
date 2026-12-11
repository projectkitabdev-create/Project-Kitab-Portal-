/* Push notifications, loaded into the service worker with importScripts (vite.config.ts).
   A push holds only a title and the page to open (see supabase/functions/send-push): the
   notification body is never sent, because lock screens are seen by others and some members
   are minors. */

self.addEventListener('push', (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch (e) { data = {}; }
  const title = typeof data.title === 'string' && data.title ? data.title.slice(0, 120) : 'Project Kitab';
  const url = typeof data.url === 'string' && data.url.startsWith('/') && !data.url.startsWith('//') ? data.url : '/inbox';
  const tag = typeof data.tag === 'string' ? data.tag.slice(0, 100) : undefined;
  event.waitUntil((async () => {
    // A message while the member has the portal open on screen: the page shows its own pop-up
    // (src/components/MessageAlerts.tsx), so no banner as well. Apple's push service drops a
    // subscription whose pushes show nothing, so Safari and iPhone always get the banner.
    if (data.kind === 'message' && await portalVisible() && !(await applePush())) return;
    await self.registration.showNotification(title, {
      body: 'Open the portal',
      icon: '/brand/icon-192.png',
      badge: '/brand/favicon.png',
      tag,
      renotify: !!tag && tag.startsWith('msg:'),
      data: { url }
    });
  })());
});

async function portalVisible() {
  const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  return windows.some((c) => c.visibilityState === 'visible' && new URL(c.url).origin === self.location.origin);
}

async function applePush() {
  try {
    const sub = await self.registration.pushManager.getSubscription();
    return !!sub && new URL(sub.endpoint).hostname === 'web.push.apple.com';
  } catch (e) { return true; }
}

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const path = (event.notification.data && event.notification.data.url) || '/inbox';
  const target = new URL(path, self.location.origin).href;
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const client of windows) {
      if (new URL(client.url).origin === self.location.origin && 'focus' in client) {
        await client.focus();
        if ('navigate' in client) { try { await client.navigate(target); } catch (e) { /* uncontrolled tab */ } }
        return;
      }
    }
    await self.clients.openWindow(target);
  })());
});

/* If the browser replaces this device's subscription, the page saves the new one the next
   time it opens (src/lib/push.ts): saving needs the member's sign-in. */
