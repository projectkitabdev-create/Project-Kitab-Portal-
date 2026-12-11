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

/*
 * Vibration: its own setting, also off unless the member turns it on (Profile), on this device only.
 * Android browsers have navigator.vibrate. iPhone Safari has no vibration API; from iOS 18 toggling a
 * native switch (<input type="checkbox" switch>) gives one light system tap, so on iPhone every
 * pattern becomes one or two light taps. Elsewhere (desktops) haptics do nothing.
 */
const VKEY = 'pk-vibration';
const vListeners = new Set<(on: boolean) => void>();

export function vibrationOn(): boolean {
  try { return localStorage.getItem(VKEY) === 'on'; } catch { return false; }
}
export function setVibrationOn(on: boolean) {
  try { localStorage.setItem(VKEY, on ? 'on' : 'off'); } catch { /* private mode: setting lasts this visit */ }
  vListeners.forEach((fn) => fn(on));
  if (on) haptic('success');
}
export function onVibrationChange(fn: (on: boolean) => void): () => void { vListeners.add(fn); return () => vListeners.delete(fn); }

/** What this device can do: 'vibrate' (Android), 'ios' (a light tap), or nothing. Desktop Chrome has
 *  navigator.vibrate but no motor, so only touch-first devices count. */
export function hapticSupport(): 'vibrate' | 'ios' | 'none' {
  if (typeof navigator === 'undefined' || typeof matchMedia !== 'function' || !matchMedia('(pointer: coarse)').matches) return 'none';
  if (typeof navigator.vibrate === 'function') return 'vibrate';
  const ios = /iP(hone|od|ad)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  return ios ? 'ios' : 'none';
}

let iosSwitch: HTMLLabelElement | null = null;
function iosTap() {
  if (typeof document === 'undefined') return;
  if (!iosSwitch) {
    const label = document.createElement('label');
    label.setAttribute('aria-hidden', 'true');
    label.style.cssText = 'position:fixed;left:-9999px;top:0;width:1px;height:1px;overflow:hidden;opacity:0;pointer-events:none';
    const input = document.createElement('input');
    input.type = 'checkbox'; input.setAttribute('switch', ''); input.tabIndex = -1;
    label.appendChild(input);
    document.body.appendChild(label);
    iosSwitch = label;
  }
  iosSwitch.click();
}

/** Vibration patterns (ms) for Android; iPhone gets the tap count instead. */
const PATTERNS = { tick: [5], light: [10], success: [12, 60, 18], error: [30, 50, 30, 50, 30] } as const;
const IOS_TAPS = { tick: 1, light: 1, success: 1, error: 2 } as const;
export type Haptic = keyof typeof PATTERNS;

/** One haptic, only when the member turned vibration on. Never throws. */
export function haptic(kind: Haptic) {
  if (!vibrationOn()) return;
  try {
    const support = hapticSupport();
    if (support === 'vibrate') navigator.vibrate([...PATTERNS[kind]]);
    else if (support === 'ios') { iosTap(); if (IOS_TAPS[kind] > 1) setTimeout(iosTap, 140); }
  } catch { /* unsupported */ }
}

/*
 * The new-message chime: its own setting, ON unless the member turns it off (Profile → Sounds),
 * on this device only. Owner's choice, 11 Dec 2026: members should hear new messages without
 * hunting for a setting. Browsers keep audio locked until the first tap on the page, so a message
 * before that is silent.
 */
const CKEY = 'pk-message-chime';
export function messageChimeOn(): boolean {
  try { return localStorage.getItem(CKEY) !== 'off'; } catch { return true; }
}
export function setMessageChimeOn(on: boolean) {
  try { localStorage.setItem(CKEY, on ? 'on' : 'off'); } catch { /* private mode: setting lasts this visit */ }
}

/** A new message or announcement popped up: the chime and a light buzz, each if the member allows it. */
export function messageFeedback() { if (messageChimeOn()) uiSound('message'); haptic('light'); }

/** The task wheel clicking past a card. */
export function tickFeedback() { if (soundsOn()) uiSound('tick'); haptic('tick'); }
/** Opening something chosen (a task from the wheel). */
export function popFeedback() { if (soundsOn()) uiSound('pop'); haptic('light'); }
