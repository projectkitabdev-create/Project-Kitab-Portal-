import { registerSW } from 'virtual:pwa-register';

/**
 * Registers the service worker (offline shell + push).
 *
 * A new version is applied straight away if the member has not touched the page yet (it has
 * just opened, so nothing can be lost). Once they have pressed or typed anything, it waits
 * until they leave the tab (switch app, lock the phone), then takes over and reloads there,
 * so nobody loses a half-filled form to an update.
 */
export function installServiceWorker(): void {
  if (!('serviceWorker' in navigator) || import.meta.env.DEV) return;

  let touched = false;
  const markTouched = () => {
    touched = true;
    for (const type of ['pointerdown', 'keydown', 'input'] as const) removeEventListener(type, markTouched, true);
  };
  for (const type of ['pointerdown', 'keydown', 'input'] as const) addEventListener(type, markTouched, true);

  let waiting = false;
  let reg: ServiceWorkerRegistration | undefined;
  const updateSW = registerSW({
    immediate: true,
    onNeedRefresh() {
      if (!touched) { void updateSW(true); return; }
      waiting = true;
    },
    onRegisteredSW(_url, registration) {
      reg = registration;
      // Phones keep tabs open for days: look for a new version every few hours.
      if (registration) setInterval(() => { if (navigator.onLine) void registration.update(); }, 4 * 3600_000);
    }
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      if (waiting) { waiting = false; void updateSW(true); }
    } else if (reg && navigator.onLine) {
      // Coming back to a tab left open: check for a new version now, not hours later.
      void reg.update();
    }
  });
}
