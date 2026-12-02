import { uiSound } from './music';

/**
 * The member's "Sounds and vibration" setting: off unless they turn it on (Focus page), stored on
 * this device only. The portal never makes a sound or buzzes unasked.
 */
const KEY = 'pk-sounds';
const listeners = new Set<(on: boolean) => void>();

export function soundsOn(): boolean {
  try { return localStorage.getItem(KEY) === 'on'; } catch { return false; }
}
export function setSoundsOn(on: boolean) {
  try { localStorage.setItem(KEY, on ? 'on' : 'off'); } catch { /* private mode: setting lasts this visit */ }
  listeners.forEach((fn) => fn(on));
}
export function onSoundsChange(fn: (on: boolean) => void): () => void { listeners.add(fn); return () => listeners.delete(fn); }

function buzz(ms: number) {
  try { if (typeof navigator !== 'undefined' && navigator.vibrate) navigator.vibrate(ms); } catch { /* unsupported */ }
}

/** The task wheel clicking past a card. */
export function tickFeedback() { if (soundsOn()) { uiSound('tick'); buzz(5); } }
/** Opening something chosen (a task from the wheel). */
export function popFeedback() { if (soundsOn()) { uiSound('pop'); buzz(10); } }
