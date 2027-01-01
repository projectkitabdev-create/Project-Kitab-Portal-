import { useSyncExternalStore } from 'react';
import { playerBusy } from './player';

/**
 * The service worker (offline shell + push), and how a new version reaches an open portal.
 *
 * The portal looks for a new version when it opens, when the member comes back to it, when the
 * connection returns, and every ten minutes while it is on screen. A new version goes in by itself:
 *  - at once, if nothing on the page has been touched yet;
 *  - otherwise when the member leaves the tab, or has not touched it for three minutes.
 * It never reloads over something being typed, an open panel, a playing song or video, or a Focus
 * session. Until it goes in, components/UpdateNotice.tsx says it is ready and offers Update now.
 */
const LOOK_EVERY = 10 * 60_000;
const IDLE_MS = 3 * 60_000;
const KEY = 'pk-version';

type Update = { /** A new version is waiting. */ ready: boolean; /** Update now was pressed. */ going: boolean; /** This load is the first on a new version. */ updated: boolean };
let state: Update = { ready: false, going: false, updated: false };
const listeners = new Set<() => void>();
function set(next: Partial<Update>) { state = { ...state, ...next }; listeners.forEach((l) => l()); }
export const useUpdate = () => useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l); }; }, () => state);
export const closeUpdated = () => set({ updated: false });

/** Fields changed on this page. One that left the page, or was emptied, no longer counts. */
const changed = new Set<Element>();
function unsaved(): boolean {
  for (const el of changed) {
    const value = el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement ? el.value : el.textContent ?? '';
    if (el.isConnected && value.trim()) return true;
    changed.delete(el);
  }
  return false;
}
const busy = () => unsaved() || playerBusy() || location.pathname === '/focus'
  || !!document.querySelector('dialog[open], [role="dialog"]') || [...document.querySelectorAll<HTMLMediaElement>('video, audio')].some((m) => !m.paused && !m.muted);

let reg: ServiceWorkerRegistration | undefined;
let tookOver = false;      // the new version already runs the page's files (another tab may have let it in)
let reloading = false;
function reload() { if (!reloading) { reloading = true; location.reload(); } }
function goIn() {
  if (tookOver) { reload(); return; }
  reg?.waiting?.postMessage({ type: 'SKIP_WAITING' });   // it takes over, and controllerchange reloads the page
}

/** The Update now button. */
export function updateNow(): void {
  set({ going: true });
  goIn();
  // Nothing happened (another tab already let it in, or the browser dropped the worker): reload anyway.
  setTimeout(reload, 5000);
}

/** This build's own file name, which changes with every version. */
function noteVersion(): void {
  const version = new URL(import.meta.url).pathname;
  try {
    const last = localStorage.getItem(KEY);
    if (last !== version) localStorage.setItem(KEY, version);
    if (last && last !== version) set({ updated: true });
  } catch { /* storage blocked: no notice */ }
}

export function installServiceWorker(): void {
  if (!('serviceWorker' in navigator) || import.meta.env.DEV) return;
  noteVersion();

  let touched = 0;         // when the page was last touched, or 0
  for (const type of ['pointerdown', 'keydown', 'input', 'wheel', 'touchmove'] as const) {
    addEventListener(type, () => { touched = Date.now(); }, { capture: true, passive: true });
  }
  addEventListener('input', (e) => {
    const el = e.target;
    if (el instanceof Element && !(el instanceof HTMLInputElement && el.type === 'search')) changed.add(el);
  }, true);
  const quiet = () => !busy() && (!touched || document.visibilityState === 'hidden' || Date.now() - touched > IDLE_MS);

  const sw = navigator.serviceWorker;
  // False on a first visit (and after a forced refresh): the worker does not run this page yet.
  const had = !!sw.controller;
  sw.addEventListener('controllerchange', () => {
    if (!had) return;
    tookOver = true;
    if (state.going || quiet()) reload(); else set({ ready: true });
  });

  // The registration is read directly. The plugin's own helper (virtual:pwa-register) listens only for
  // what happens after it has registered, and missed versions that arrived while the page was opening.
  const check = () => {
    if (had && reg?.waiting && !state.ready) set({ ready: true });
    ifQuiet();
  };
  const follow = (worker: ServiceWorker | null) => {
    const replaces = !!reg?.active;
    worker?.addEventListener('statechange', () => {
      // With no page to wait for, a newer version starts straight away: this page only has to reload.
      if (!had && replaces && worker.state === 'activated') { tookOver = true; set({ ready: true }); }
      check();
    });
  };
  let looked = Date.now();
  const look = () => {
    if (!navigator.onLine || state.ready) return;
    looked = Date.now();
    reg?.update().then(check, () => undefined);
  };
  sw.register('/sw.js', { scope: '/' }).then((r: ServiceWorkerRegistration | undefined) => {
    if (!r) return;
    reg = r;
    r.addEventListener('updatefound', () => follow(r.installing));
    follow(r.installing);
    check();
  }).catch(() => undefined);

  function ifQuiet() { if (state.ready && quiet()) goIn(); }
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') ifQuiet(); else look(); });
  addEventListener('online', look);
  setInterval(() => {
    if (document.visibilityState === 'visible' && Date.now() - looked >= LOOK_EVERY) look();
    check();
  }, 15_000);
}
