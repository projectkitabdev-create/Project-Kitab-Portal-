import { registerSW } from 'virtual:pwa-register';

/**
 * Registers the service worker (offline shell + push). A new version waits until the
 * member leaves the tab (switches app, locks the phone), then takes over and reloads there,
 * so nobody loses a half-filled form to an update.
 */
export function installServiceWorker(): void {
  if (!('serviceWorker' in navigator) || import.meta.env.DEV) return;
  let waiting = false;
  const updateSW = registerSW({
    immediate: true,
    onNeedRefresh() { waiting = true; },
    onRegisteredSW(_url, registration) {
      // Phones keep tabs open for days: look for a new version every few hours.
      if (registration) setInterval(() => { if (navigator.onLine) void registration.update(); }, 4 * 3600_000);
    }
  });
  document.addEventListener('visibilitychange', () => {
    if (waiting && document.visibilityState === 'hidden') { waiting = false; void updateSW(true); }
  });
}
