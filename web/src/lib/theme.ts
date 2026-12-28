/**
 * Dark, light, or the device's own setting (owner asked for a light mode, 29 Dec 2026). Kept on this
 * device only; dark unless the member chooses. public/theme-boot.js applies it before the first
 * paint, with the same key and rules. The light colours are in styles/light.css.
 */
export type ThemeChoice = 'dark' | 'light' | 'system';
const KEY = 'pk-theme-choice';
const listeners = new Set<() => void>();
const device = () => window.matchMedia('(prefers-color-scheme: light)');
let choice: ThemeChoice = read();

function read(): ThemeChoice {
  try { const v = localStorage.getItem(KEY); return v === 'light' || v === 'system' ? v : 'dark'; } catch { return 'dark'; }
}
export const themeChoice = () => choice;
export const isLight = () => choice === 'light' || (choice === 'system' && device().matches);

function apply() {
  const light = isLight();
  document.documentElement.dataset.theme = light ? 'light' : 'dark';
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', light ? '#ebe1d0' : '#071721');
  document.querySelector('meta[name="color-scheme"]')?.setAttribute('content', light ? 'light' : 'dark');
  listeners.forEach((fn) => fn());
}
export function setThemeChoice(next: ThemeChoice) {
  choice = next;
  try { localStorage.setItem(KEY, next); } catch { /* private mode: lasts this visit */ }
  apply();
}
export function onThemeChange(fn: () => void): () => void { listeners.add(fn); return () => { listeners.delete(fn); }; }
export function installTheme() {
  apply();
  device().addEventListener('change', () => { if (choice === 'system') apply(); });
}
