/** Keeps the volunteer app opening with no signal (volunteer-sw.js, written by vite.config.ts). A new
    version takes over while the app is out of sight, and only when nothing is open or half typed. If it
    arrives just after the page opened and nobody has touched the page, it takes over at once: otherwise
    the first visit after a release shows the old page. */
export function installVolunteerWorker(idle: () => boolean): void {
  if (!('serviceWorker' in navigator) || import.meta.env.DEV) return;
  let fresh = false;
  let touched = false;
  for (const e of ['pointerdown', 'keydown', 'wheel']) addEventListener(e, () => { touched = true; }, { once: true, passive: true });
  const had = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    fresh = had;
    if (fresh && !touched && performance.now() < 20_000 && idle()) location.reload();
  });
  void navigator.serviceWorker.register('/volunteer-sw.js').then((reg: ServiceWorkerRegistration | undefined) => {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') { if (navigator.onLine) void reg?.update().catch(() => undefined); }
      else if (fresh && idle()) location.reload();
    });
  }).catch(() => undefined);
}
