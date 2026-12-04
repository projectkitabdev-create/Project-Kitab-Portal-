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
function audio(): AudioContext | null {
  if (!soundEnabled() || typeof window === 'undefined') return null;
  const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  ctx ??= new Ctor();
  if (ctx.state === 'suspended') void ctx.resume().catch(() => undefined);
  return ctx.state === 'running' ? ctx : null;
}

function tone(freq: number, { type = 'sine' as OscillatorType, at = 0, dur = 0.5, gain = 0.07, attack = 0.005 } = {}) {
  const a = audio(); if (!a) return;
  const t = a.currentTime + at;
  const o = a.createOscillator(); const g = a.createGain();
  o.type = type; o.frequency.value = freq;
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(a.destination); o.start(t); o.stop(t + dur + 0.05);
}

export const sounds = {
  /** Someone arrived: two soft bell notes. */
  join() { tone(784, { dur: 0.35, gain: 0.05 }); tone(1175, { at: 0.06, dur: 0.4, gain: 0.035 }); },
  /** One count of a countdown; the last count is higher. */
  tick(last = false) { tone(last ? 660 : 520, { type: 'triangle', dur: 0.18, gain: 0.06 }); },
  /** A soft, choir-like "aah": a major chord of detuned voices, slow in, slow out. */
  choir(length = 3.2) {
    const a = audio(); if (!a) return;
    const t = a.currentTime;
    const lp = a.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1400; lp.Q.value = 6;
    const out = a.createGain();
    out.gain.setValueAtTime(0, t); out.gain.linearRampToValueAtTime(0.08, t + 0.6); out.gain.exponentialRampToValueAtTime(0.0001, t + length);
    lp.connect(out).connect(a.destination);
    for (const f of [261.6, 329.6, 392, 523.3]) for (const d of [-9, 0, 9]) {
      const o = a.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f; o.detune.value = d;
      const g = a.createGain(); g.gain.value = 0.045; o.connect(g).connect(lp); o.start(t); o.stop(t + length + 0.1);
    }
  }
};
