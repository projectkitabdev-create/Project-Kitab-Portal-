/**
 * Small interaction sounds, made in the browser with Web Audio (no files to download).
 * On by default; a member can turn them off on this device. Browsers only allow sound after
 * the first press or key on the page, so anything before that is silently skipped.
 */
const KEY = 'kitab-sound';

export function soundEnabled(): boolean {
  try { return localStorage.getItem(KEY) !== 'off'; } catch { return true; }
}
export function setSoundEnabled(on: boolean): void {
  try { localStorage.setItem(KEY, on ? 'on' : 'off'); } catch { /* private mode: keep the default */ }
}

let ctx: AudioContext | null = null;
// Every sound goes through one soft bus: a gentle low-pass takes the edge off and keeps them quiet.
let bus: AudioNode | null = null;
function out(a: AudioContext): AudioNode {
  if (!bus) {
    const lp = a.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2600; lp.Q.value = 0.5;
    const g = a.createGain(); g.gain.value = 0.7;
    lp.connect(g).connect(a.destination); bus = lp;
  }
  return bus;
}
const pick = <T,>(xs: T[]): T => xs[Math.floor(Math.random() * xs.length)];
// A pentatonic set, so any two sounds played close together still sit well together.
const NOTES = [523.3, 587.3, 659.3, 784, 880];
function audio(): AudioContext | null {
  if (!soundEnabled() || typeof window === 'undefined') return null;
  const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  ctx ??= new Ctor();
  if (ctx.state === 'suspended') void ctx.resume().catch(() => undefined);
  return ctx.state === 'running' ? ctx : null;
}

function tone(freq: number, { type = 'sine' as OscillatorType, at = 0, dur = 0.5, gain = 0.05, attack = 0.006, detune = 0 } = {}) {
  const a = audio(); if (!a) return;
  const t = a.currentTime + at;
  const o = a.createOscillator(); const g = a.createGain();
  o.type = type; o.frequency.value = freq; o.detune.value = detune;
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(out(a)); o.start(t); o.stop(t + dur + 0.05);
}

/** A short burst of filtered noise that dies away fast: the "tick" of something landing. */
function noise({ at = 0, dur = 0.05, freq = 3400, gain = 0.05 } = {}) {
  const a = audio(); if (!a) return;
  const t = a.currentTime + at;
  const buf = a.createBuffer(1, Math.max(1, Math.floor(a.sampleRate * dur)), a.sampleRate);
  const ch = buf.getChannelData(0);
  for (let i = 0; i < ch.length; i++) ch[i] = (Math.random() * 2 - 1) * (1 - i / ch.length) ** 3;
  const src = a.createBufferSource(); src.buffer = buf;
  const lp = a.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = freq;
  const g = a.createGain(); g.gain.value = gain;
  src.connect(lp).connect(g).connect(out(a)); src.start(t);
}

let lastChoir = 0;

export const sounds = {
  /** A button press: one soft, short note, a different one of five each time. */
  tap() { tone(pick(NOTES), { dur: 0.07, gain: 0.011, attack: 0.004, detune: Math.random() * 16 - 8 }); },
  /** Following a link: a low, wooden "tok". */
  nav() { tone(pick([329.6, 392, 440]), { type: 'triangle', dur: 0.09, gain: 0.013, attack: 0.003 }); },
  /** Switching a tab: a tiny high blip. */
  tab() { tone(pick([1046.5, 1174.7]), { dur: 0.05, gain: 0.008, attack: 0.003 }); },
  /** A main action (gold button): two soft notes rising by a third, fourth or fifth. */
  confirm() {
    const base = pick([523.3, 587.3, 659.3]);
    tone(base, { type: 'triangle', dur: 0.16, gain: 0.018 });
    tone(base * pick([1.26, 1.335, 1.5]), { type: 'triangle', at: 0.07, dur: 0.24, gain: 0.015 });
  },
  /** A switch or checkbox: two quick notes, rising when on and falling when off. */
  toggle(on: boolean) {
    const [a, b] = on ? [659.3, 880] : [587.3, 440];
    tone(a, { dur: 0.06, gain: 0.012, attack: 0.003 }); tone(b, { at: 0.045, dur: 0.08, gain: 0.011, attack: 0.003 });
  },
  /** Hovering the member card: the choir, at most once every 6 seconds. */
  cardHover() { const now = Date.now(); if (now - lastChoir < 6000) return; lastChoir = now; sounds.choir(2.6); },
  /** Someone arrived: two soft bell notes. */
  join() { tone(784, { dur: 0.35, gain: 0.03 }); tone(1175, { at: 0.06, dur: 0.4, gain: 0.022 }); },
  /** A coin dropping into its socket in the week tray (lib/motion.ts coinToTray): a noise tick,
      two bright tones and a low knock. Off with the other sounds, and never under reduced motion
      (coinToTray does not call it then). */
  drop() {
    noise({ dur: 0.05, freq: 3400, gain: 0.05 });
    tone(1568, { type: 'triangle', dur: 0.22, gain: 0.03, attack: 0.004 });
    tone(2093, { at: 0.035, dur: 0.45, gain: 0.02, attack: 0.004 });
    tone(180, { dur: 0.08, gain: 0.045, attack: 0.004 });
  },
  /** One count of a countdown; the last count is higher. */
  tick(last = false) { tone(last ? 660 : 520, { type: 'triangle', dur: 0.18, gain: 0.035 }); },
  /** A soft, choir-like "aah": a major chord of detuned voices, slow in, slow out. */
  choir(length = 3.2) {
    const a = audio(); if (!a) return;
    const t = a.currentTime;
    const lp = a.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1100; lp.Q.value = 4;
    const vol = a.createGain();
    vol.gain.setValueAtTime(0, t); vol.gain.linearRampToValueAtTime(0.05, t + 0.7); vol.gain.exponentialRampToValueAtTime(0.0001, t + length);
    lp.connect(vol).connect(out(a));
    for (const f of [261.6, 329.6, 392, 523.3]) for (const d of [-9, 0, 9]) {
      const o = a.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f; o.detune.value = d;
      const g = a.createGain(); g.gain.value = 0.045; o.connect(g).connect(lp); o.start(t); o.stop(t + length + 0.1);
    }
  }
};

const PRESSABLE = 'button, a[href], [role="button"], [role="tab"], summary, select';
let installed = false;
/** One listener for the whole portal: buttons, links, tabs, main actions and switches each
    have their own soft sound.
    The joint onboarding lobby and anything marked data-silent make their own sounds or none. */
export function installInteractionSounds(): void {
  if (installed || typeof document === 'undefined') return;
  installed = true;
  const quiet = (el: Element) => el.closest('.jl, [data-silent]') !== null;
  const press = (el: Element | null) => {
    const t = el?.closest?.(PRESSABLE);
    if (!t || quiet(t) || t.matches(':disabled, [aria-disabled="true"]')) return;
    if (t.matches('.btn-primary')) sounds.confirm();
    else if (t.matches('[role="tab"]')) sounds.tab();
    else if (t.matches('a[href]')) sounds.nav();
    else sounds.tap();
  };
  document.addEventListener('pointerdown', (e) => { if (e.button === 0) press(e.target as Element); }, { capture: true, passive: true });
  document.addEventListener('keydown', (e) => { if ((e.key === 'Enter' || e.key === ' ') && !e.repeat) press(e.target as Element); }, { capture: true });
  // Bubble phase, after React has run the change: a switch that turns sounds on is heard.
  document.addEventListener('change', (e) => {
    const t = e.target as HTMLInputElement;
    if ((t.type === 'checkbox' || t.type === 'radio') && !quiet(t)) sounds.toggle(t.checked);
  });
}
