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
// Every sound goes through one bus. The choir runs through a gentle low-pass; the recorded sounds go straight out.
let bus: AudioNode | null = null;
let level: GainNode | null = null;
function out(a: AudioContext): AudioNode {
  if (!bus) {
    const lp = a.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2600; lp.Q.value = 0.5;
    const g = a.createGain(); g.gain.value = 0.7;
    lp.connect(g).connect(a.destination); bus = lp;
  }
  return bus;
}
function direct(a: AudioContext): GainNode {
  if (!level) { level = a.createGain(); level.gain.value = 0.32; level.connect(a.destination); }
  return level;
}
const pick = <T,>(xs: T[]): T => xs[Math.floor(Math.random() * xs.length)];
/** The shared context, created on first use (still locked until the first press). */
function created(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  ctx ??= new Ctor();
  return ctx;
}
function context(): AudioContext | null {
  const a = created(); if (!a) return null;
  if (a.state === 'suspended') void a.resume().catch(() => undefined);
  return a.state === 'running' ? a : null;
}
function audio(): AudioContext | null { return soundEnabled() ? context() : null; }

/*
 * The sounds are SND01 "sine" by Dentsu Lab Tokyo (https://snd.dev), free for commercial use;
 * the files may ship inside the portal but not be handed out on their own. Owner's pick,
 * 16 Dec 2026. Each is a short mono WAV in public/sounds, about 116 KB in all, decoded once.
 */
export type SndName = 'tap_01' | 'tap_02' | 'tap_03' | 'tap_04' | 'tap_05' | 'button' | 'select'
  | 'transition_up' | 'toggle_on' | 'toggle_off' | 'notification' | 'disabled';
const FILES: SndName[] = ['tap_01', 'tap_02', 'tap_03', 'tap_04', 'tap_05', 'button', 'select', 'transition_up', 'toggle_on', 'toggle_off', 'notification', 'disabled'];
const TAPS: SndName[] = ['tap_01', 'tap_02', 'tap_03', 'tap_04', 'tap_05'];
const decoded = new Map<SndName, AudioBuffer>();
let loading: Promise<void> | null = null;
function load(a: AudioContext): Promise<void> {
  loading ??= Promise.all(FILES.map(async (name) => {
    try {
      const res = await fetch(`/sounds/${name}.wav`);
      if (res.ok) decoded.set(name, await a.decodeAudioData(await res.arrayBuffer()));
    } catch { /* offline before the files were cached: that sound stays silent */ }
  })).then(() => undefined);
  return loading;
}
/** Play one recorded sound. A sound asked for before the files are ready is skipped, never played late. */
function play(name: SndName, { gain = 1, force = false } = {}): boolean {
  const a = force ? context() : audio(); if (!a) return false;
  const buf = decoded.get(name);
  if (!buf) { void load(a); return false; }
  const src = a.createBufferSource(); src.buffer = buf;
  const g = a.createGain(); g.gain.value = gain;
  src.connect(g).connect(direct(a)); src.start();
  return true;
}
/** The new-message chime: its own setting (lib/feedback.ts), so it plays even with interaction sounds off. */
export function playChime() { play('notification', { gain: 1.3, force: true }); }

let lastChoir = 0;

export const sounds = {
  /** A button press: one of five short taps. */
  tap() { play(pick(TAPS)); },
  /** Following a link (choosing a page): the softest tap, at half volume. The rising step was too loud
      for something done this often (owner, 16 Dec 2026). */
  nav() { play(pick(TAPS), { gain: 0.5 }); },
  /** Switching a tab, view or filter chip. */
  tab() { play('select'); },
  /** A main action (gold button). */
  confirm() { play('button'); },
  /** Pressing something that cannot be used yet. */
  disabled() { play('disabled', { gain: 0.8 }); },
  /** A switch or tick box, rising when on and falling when off. */
  toggle(on: boolean) { play(on ? 'toggle_on' : 'toggle_off'); },
  /** Hovering the member card: the choir, at most once every 6 seconds. */
  cardHover() { const now = Date.now(); if (now - lastChoir < 6000) return; lastChoir = now; sounds.choir(2.6); },
  /** Someone arrived. */
  join() { play('notification'); },
  /** A coin dropping into its socket in the week tray (lib/motion.ts coinToTray). Off with the other
      sounds, and never under reduced motion (coinToTray does not call it then). It announces itself
      with a 'kitab-sound' event so the UI check can tell it from the other sounds. */
  drop() { if (play('select')) document.dispatchEvent(new CustomEvent('kitab-sound', { detail: 'drop' })); },
  /** One count of a countdown; the last count is the fuller press sound. */
  tick(last = false) { play(last ? 'button' : 'select'); },
  /** The task wheel clicking past a card. Gated by its own setting in lib/feedback.ts. */
  wheel() { play(pick(TAPS), { gain: 0.8, force: true }); },
  /** Opening something chosen (a task from the wheel). */
  pop() { play('transition_up', { gain: 0.8, force: true }); },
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
    if (!t || quiet(t)) return;
    if (t.matches(':disabled, [aria-disabled="true"]')) { sounds.disabled(); return; }
    if (t.matches('.btn-primary')) sounds.confirm();
    else if (t.matches('[role="tab"]')) sounds.tab();
    else if (t.matches('a[href]')) sounds.nav();
    else sounds.tap();
  };
  document.addEventListener('pointerdown', (e) => {
    // The first press unlocks audio; start decoding then so the next sounds are ready.
    const a = created(); if (a) { if (a.state === 'suspended') void a.resume().catch(() => undefined); void load(a); }
    if (e.button === 0) press(e.target as Element);
  }, { capture: true, passive: true });
  // No sound on Enter or Space: keyboard actions come too often to sound every time (audit, 12 Dec 2026).
  // Bubble phase, after React has run the change: a switch that turns sounds on is heard.
  document.addEventListener('change', (e) => {
    const t = e.target as HTMLInputElement;
    if ((t.type === 'checkbox' || t.type === 'radio') && !quiet(t)) sounds.toggle(t.checked);
  });
}
