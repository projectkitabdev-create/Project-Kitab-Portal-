/** Keeps the volunteer app opening with no signal (volunteer-sw.js, written by vite.config.ts). A new
    version takes over while the app is out of sight, and only when nothing is open or half typed. */
export function installVolunteerWorker(idle: () => boolean): void {
  if (!('serviceWorker' in navigator) || import.meta.env.DEV) return;
  let fresh = false;
  const had = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => { fresh = had; });
  void navigator.serviceWorker.register('/volunteer-sw.js').then((reg: ServiceWorkerRegistration | undefined) => {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') { if (navigator.onLine) void reg?.update().catch(() => undefined); }
      else if (fresh && idle()) location.reload();
    });
  }).catch(() => undefined);
}
