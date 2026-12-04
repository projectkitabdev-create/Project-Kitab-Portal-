import { useSyncExternalStore } from 'react';

/**
 * Day and night. By default the portal is light from 06:00 to 18:30 India time and dark otherwise,
 * matching the sky on Home. A member can pin Light or Dark on this device instead (saved in
 * localStorage, never on the account). public/theme-boot.js applies the same rule before the first
 * paint; this module keeps it current while the page stays open.
 */
export type ThemePref = 'auto' | 'light' | 'dark';
export type Theme = 'light' | 'dark';

const KEY = 'pk-theme';
export const DAY_STARTS = 6;      // hours, India time
export const NIGHT_STARTS = 18.5;
const META_COLOUR: Record<Theme, string> = { light: '#f3f6f8', dark: '#071721' };

export const THEME_OPTIONS: { value: ThemePref; label: string }[] = [
  { value: 'auto', label: 'Day and night' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' }
];

export function indiaHour(at = new Date()): number {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: 'numeric', hourCycle: 'h23' }).formatToParts(at);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? 0);
  return get('hour') + get('minute') / 60;
}
export const themeForHour = (h: number): Theme => (h >= DAY_STARTS && h < NIGHT_STARTS ? 'light' : 'dark');

function readPref(): ThemePref {
  try { const v = localStorage.getItem(KEY); return v === 'light' || v === 'dark' ? v : 'auto'; } catch { return 'auto'; }
}

let pref: ThemePref = readPref();
let theme: Theme = pref === 'auto' ? themeForHour(indiaHour()) : pref;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

/** Puts the theme on <html>. A change while the page is open cross-fades, unless motion is reduced. */
function apply(next: Theme, fade: boolean) {
  const root = document.documentElement;
  const meta = document.querySelector('meta[name="theme-color"]');
  const swap = () => { root.dataset.theme = next; meta?.setAttribute('content', META_COLOUR[next]); };
  if (root.dataset.theme === next) { swap(); return; }
  const doc = document as Document & { startViewTransition?: (cb: () => void) => unknown };
  const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (fade && !still && doc.startViewTransition) { root.classList.add('theme-fade'); const t = doc.startViewTransition(swap) as { finished?: Promise<void> }; void t.finished?.finally(() => root.classList.remove('theme-fade')); }
  else swap();
}

function update(fade: boolean) {
  const next: Theme = pref === 'auto' ? themeForHour(indiaHour()) : pref;
  if (next !== theme || document.documentElement.dataset.theme !== next) { theme = next; apply(next, fade); emit(); }
}

/** Called once at start-up: applies the theme and re-checks the clock every minute. */
export function installTheme() {
  apply(theme, false);
  window.setInterval(() => update(true), 60 * 1000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) update(false); });
  window.addEventListener('storage', (e) => { if (e.key === KEY) { pref = readPref(); update(true); emit(); } });
}

export function setThemePref(next: ThemePref) {
  pref = next;
  try { if (next === 'auto') localStorage.removeItem(KEY); else localStorage.setItem(KEY, next); } catch { /* private mode: this visit only */ }
  update(true);
  emit();
}

const subscribe = (l: () => void) => { listeners.add(l); return () => listeners.delete(l); };
export function useTheme(): { pref: ThemePref; theme: Theme } {
  const p = useSyncExternalStore(subscribe, () => pref);
  const t = useSyncExternalStore(subscribe, () => theme);
  return { pref: p, theme: t };
}
