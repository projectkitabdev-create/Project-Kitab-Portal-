import { isIos, isStandalone } from './push';

/* Phone setup (owner, 12 Dec 2026): on a phone, the portal asks first to be added to the Home
   Screen, then (inside the installed app) to turn on notifications. See components/PhoneSetup. */

/** A phone: a touch screen whose shorter side is under 600px. Tablets and laptops are left alone. */
export function isPhone(): boolean {
  return window.matchMedia?.('(pointer: coarse)').matches === true && Math.min(window.screen.width, window.screen.height) < 600;
}

export { isIos, isStandalone };

// Android Chrome offers its own install prompt once, early, as an event. It is kept here, from
// the first moment the code runs, so the setup screen can show an Install button.
type InstallEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }> };
let deferred: InstallEvent | null = null;
const listeners = new Set<() => void>();
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferred = e as InstallEvent;
  listeners.forEach((l) => l());
});
window.addEventListener('appinstalled', () => { deferred = null; listeners.forEach((l) => l()); });

export const canPromptInstall = () => deferred !== null;
export function onInstallPromptChange(l: () => void): () => void { listeners.add(l); return () => { listeners.delete(l); }; }

/** Shows the browser's own install prompt. */
export async function promptInstall(): Promise<'accepted' | 'dismissed' | 'unavailable'> {
  const e = deferred;
  if (!e) return 'unavailable';
  deferred = null;
  await e.prompt();
  const { outcome } = await e.userChoice;
  listeners.forEach((l) => l());
  return outcome;
}

// "Not now" lasts for this visit only (this tab, or this launch of the app), so the screen
// comes back at the next sign-in or reconnection, as the owner asked.
const LATER = { install: 'pk-setup-install-later', push: 'pk-setup-push-later' } as const;
export function isLater(step: keyof typeof LATER): boolean {
  try { return sessionStorage.getItem(LATER[step]) === '1'; } catch { return false; }
}
export function setLater(step: keyof typeof LATER): void {
  try { sessionStorage.setItem(LATER[step], '1'); } catch { /* private mode: shown again next time */ }
}
