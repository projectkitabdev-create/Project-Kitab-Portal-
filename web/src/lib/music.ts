/**
 * Generative focus music and interface sounds, made live with the Web Audio API.
 * No audio files and no licences: every note is synthesised in the browser, so the music never
 * repeats exactly and nothing is downloaded. Nothing plays until the member presses play
 * (browsers require that gesture too). Where Web Audio is missing, every call is a quiet no-op.
 */

export type MoodId = 'library' | 'monsoon' | 'train';
type Mood = { label: string; bpm: number; stepsPerChord: number; cutoff: number; melodyP: number; swing: number; chords: number[][]; scale: number[] };

let ctx: AudioContext | null = null;
let master: GainNode, musicBus: GainNode, tone: BiquadFilterNode, reverb: ConvolverNode, analyser: AnalyserNode, uiBus: GainNode;
let mood: MoodId = 'library';
let playing = false;
let timer: number | null = null;
let nextTime = 0;
let step = 0;
let melodyNote = 2;
let rainNode: { s: AudioBufferSourceNode; g: GainNode; lfo: OscillatorNode } | null = null;
let volume = 0.7;
let noiseBuf: AudioBuffer | null = null;

const mtof = (m: number) => 440 * Math.pow(2, (m - 69) / 12);
const rand = (a: number, b: number) => a + Math.random() * (b - a);
const pick = <T,>(arr: T[]): T => arr[Math.floor(Math.random() * arr.length)];

// Each mood: tempo, chord progression (MIDI notes), a pentatonic scale for the melody, and a tone colour.
const MOODS: Record<MoodId, Mood> = {
  library: {
    label: 'Library', bpm: 60, stepsPerChord: 32, cutoff: 5200, melodyP: 0.22, swing: 0,
    chords: [[50, 57, 61, 64, 66], [47, 54, 57, 62, 66], [43, 50, 54, 59, 64], [45, 52, 55, 59, 64]],
    scale: [74, 76, 78, 81, 83, 86, 88, 90]
  },
  monsoon: {
    label: 'Monsoon', bpm: 66, stepsPerChord: 32, cutoff: 3600, melodyP: 0.18, swing: 0,
    chords: [[45, 52, 55, 60, 64], [41, 48, 52, 57, 64], [48, 55, 59, 64, 67], [43, 50, 55, 59, 64]],
    scale: [69, 72, 74, 76, 79, 81, 84, 86]
  },
  train: {
    label: 'Night Train', bpm: 76, stepsPerChord: 16, cutoff: 1900, melodyP: 0.14, swing: 0.14,
    chords: [[41, 51, 56, 60, 63], [37, 48, 53, 56, 60], [39, 51, 55, 58, 63], [36, 46, 51, 55, 58]],
    scale: [65, 68, 70, 72, 75, 77, 80, 82]
  }
};
export const MOOD_LIST = (Object.keys(MOODS) as MoodId[]).map((id) => ({ id, label: MOODS[id].label }));
export const isMood = (v: unknown): v is MoodId => typeof v === 'string' && v in MOODS;

type AudioWindow = Window & { webkitAudioContext?: typeof AudioContext };
export const audioSupported = () => typeof window !== 'undefined' && !!(window.AudioContext || (window as AudioWindow).webkitAudioContext);

function ensure(): AudioContext | null {
  if (ctx) return ctx;
  if (!audioSupported()) return null;
  const Ctor = window.AudioContext || (window as AudioWindow).webkitAudioContext!;
  ctx = new Ctor();
  master = ctx.createGain(); master.gain.value = 0;
  const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -18; comp.ratio.value = 3;
  analyser = ctx.createAnalyser(); analyser.fftSize = 512;
  musicBus = ctx.createGain();
  tone = ctx.createBiquadFilter(); tone.type = 'lowpass'; tone.frequency.value = 5200; tone.Q.value = 0.4;
  const dry = ctx.createGain(); dry.gain.value = 0.85;
  const wet = ctx.createGain(); wet.gain.value = 0.4;
  reverb = ctx.createConvolver(); reverb.buffer = impulse(ctx, 3.6, 2.6);
  musicBus.connect(tone);
  tone.connect(dry).connect(comp);
  tone.connect(reverb).connect(wet).connect(comp);
  comp.connect(master).connect(analyser).connect(ctx.destination);
  uiBus = ctx.createGain(); uiBus.gain.value = 0.5; uiBus.connect(ctx.destination);
  return ctx;
}

function impulse(c: AudioContext, seconds: number, decay: number): AudioBuffer {
  const len = Math.floor(c.sampleRate * seconds);
  const buf = c.createBuffer(2, len, c.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
  }
  return buf;
}

function noise(c: AudioContext): AudioBuffer {
  if (noiseBuf) return noiseBuf;
  noiseBuf = c.createBuffer(1, c.sampleRate * 2, c.sampleRate);
  const d = noiseBuf.getChannelData(0);
  let b = 0;
  for (let i = 0; i < d.length; i++) { const w = Math.random() * 2 - 1; b = 0.97 * b + 0.03 * w; d[i] = w * 0.6 + b * 2.2; }
  return noiseBuf;
}

function panner(c: AudioContext, x: number): StereoPannerNode { const p = c.createStereoPanner(); p.pan.value = x; return p; }

// A soft pad: detuned triangles that breathe in and out across the chord.
function pad(c: AudioContext, notes: number[], t: number, dur: number) {
  for (const n of notes) {
    for (const det of [-6, 5]) {
      const o = c.createOscillator(); o.type = 'triangle'; o.frequency.value = mtof(n); o.detune.value = det;
      const g = c.createGain();
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(0.022, t + 2.4);
      g.gain.setValueAtTime(0.022, t + dur - 0.2);
      g.gain.linearRampToValueAtTime(0, t + dur + 2.8);
      o.connect(g).connect(panner(c, det < 0 ? -0.3 : 0.3)).connect(musicBus);
      o.start(t); o.stop(t + dur + 3);
    }
  }
}

// A felt-piano / electric-piano voice: a sine with a quiet overtone and a long natural decay.
function keyNote(c: AudioContext, n: number, t: number, vel = 0.12, decay = 2.6, trem = false) {
  const f = mtof(n);
  const g = c.createGain();
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(vel, t + 0.006);
  g.gain.exponentialRampToValueAtTime(0.0008, t + decay);
  const o1 = c.createOscillator(); o1.type = 'sine'; o1.frequency.value = f;
  const o2 = c.createOscillator(); o2.type = 'triangle'; o2.frequency.value = f * 2;
  const g2 = c.createGain(); g2.gain.value = 0.18;
  o1.connect(g); o2.connect(g2).connect(g);
  let out: AudioNode = g;
  if (trem) {
    const tg = c.createGain(); tg.gain.value = 0.85;
    const lfo = c.createOscillator(); lfo.frequency.value = 4.8; const lg = c.createGain(); lg.gain.value = 0.15;
    lfo.connect(lg).connect(tg.gain); lfo.start(t); lfo.stop(t + decay);
    g.connect(tg); out = tg;
  }
  out.connect(panner(c, rand(-0.45, 0.45))).connect(musicBus);
  o1.start(t); o2.start(t); o1.stop(t + decay + 0.05); o2.stop(t + decay + 0.05);
}

function bass(c: AudioContext, n: number, t: number, dur: number) {
  const o = c.createOscillator(); o.type = 'sine'; o.frequency.value = mtof(n - 12);
  const g = c.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.16, t + 0.02); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  o.connect(g).connect(musicBus); o.start(t); o.stop(t + dur + 0.05);
}

function kick(c: AudioContext, t: number) {
  const o = c.createOscillator(); o.frequency.setValueAtTime(120, t); o.frequency.exponentialRampToValueAtTime(42, t + 0.14);
  const g = c.createGain(); g.gain.setValueAtTime(0.42, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.32);
  o.connect(g).connect(musicBus); o.start(t); o.stop(t + 0.35);
}

function hit(c: AudioContext, t: number, { type = 'bandpass' as BiquadFilterType, freq = 1800, q = 0.8, gain = 0.08, decay = 0.16, dest = null as AudioNode | null } = {}) {
  const s = c.createBufferSource(); s.buffer = noise(c); s.playbackRate.value = rand(0.9, 1.1);
  const f = c.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
  const g = c.createGain(); g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.0005, t + decay);
  s.connect(f).connect(g).connect(dest ?? musicBus); s.start(t, rand(0, 1.5)); s.stop(t + decay + 0.02);
}

function startRain(c: AudioContext) {
  if (rainNode) return;
  const s = c.createBufferSource(); s.buffer = noise(c); s.loop = true;
  const hp = c.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 500;
  const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 5200;
  const g = c.createGain(); g.gain.value = 0;
  g.gain.linearRampToValueAtTime(0.11, c.currentTime + 2);
  const lfo = c.createOscillator(); lfo.frequency.value = 0.07; const lg = c.createGain(); lg.gain.value = 0.035;
  lfo.connect(lg).connect(g.gain); lfo.start();
  s.connect(hp).connect(lp).connect(g).connect(master); s.start();
  rainNode = { s, g, lfo };
}
function stopRain(c: AudioContext) {
  if (!rainNode) return;
  const { s, g, lfo } = rainNode; rainNode = null;
  g.gain.cancelScheduledValues(c.currentTime); g.gain.setTargetAtTime(0, c.currentTime, 0.4);
  s.stop(c.currentTime + 2); lfo.stop(c.currentTime + 2);
}

function schedule(c: AudioContext, stepIdx: number, t: number) {
  const m = MOODS[mood];
  const sixteenth = 60 / m.bpm / 4;
  const chord = m.chords[Math.floor(stepIdx / m.stepsPerChord) % m.chords.length];
  const inChord = stepIdx % m.stepsPerChord;

  if (inChord === 0) {
    if (mood === 'train') { chord.slice(1).forEach((n, i) => keyNote(c, n, t + i * 0.02, 0.07 - i * 0.005, 2.2, true)); }
    else pad(c, chord.slice(1), t, m.stepsPerChord * sixteenth);
    bass(c, chord[0], t, mood === 'train' ? 0.9 : 4);
  }
  if (mood === 'train') {
    const s = stepIdx % 16;
    if (s === 0 || s === 10) kick(c, t);
    if (s === 4 || s === 12) hit(c, t, { freq: 1700, gain: 0.07, decay: 0.18 });
    if (s % 2 === 0 && Math.random() < 0.85) hit(c, t, { type: 'highpass', freq: 7200, gain: s % 4 === 2 ? 0.035 : 0.02, decay: 0.045 });
    if (s === 8) bass(c, chord[0], t, 0.6);
    if (s === 7) { keyNote(c, chord[2], t, 0.045, 1.4, true); keyNote(c, chord[3], t + 0.02, 0.045, 1.4, true); }
    if (Math.random() < 0.3) hit(c, t + rand(0, sixteenth), { type: 'highpass', freq: 3000, gain: 0.012, decay: 0.008, dest: master });
  }
  if (mood === 'monsoon' && Math.random() < 0.07) {   // a bird between the showers
    const o = c.createOscillator(); o.frequency.value = rand(1800, 3400);
    const g = c.createGain(); g.gain.setValueAtTime(0.03, t); g.gain.exponentialRampToValueAtTime(0.0005, t + 0.09);
    o.connect(g).connect(panner(c, rand(-0.8, 0.8))).connect(musicBus); o.start(t); o.stop(t + 0.1);
  }
  // Melody: a gentle random walk over the scale, on eighth notes, with plenty of rests.
  if (stepIdx % 2 === 0 && Math.random() < m.melodyP) {
    melodyNote = Math.max(0, Math.min(m.scale.length - 1, melodyNote + pick([-2, -1, -1, 1, 1, 2, 0])));
    keyNote(c, m.scale[melodyNote], t, rand(0.06, 0.12), mood === 'train' ? 1.6 : 3.2, mood !== 'library');
    if (Math.random() < 0.18) keyNote(c, m.scale[Math.max(0, melodyNote - 2)], t + sixteenth * 2, 0.05, 2.4, mood !== 'library');
  }
}

function tick() {
  const c = ctx; if (!c) return;
  const sixteenth = 60 / MOODS[mood].bpm / 4;
  // Browsers slow timers in background tabs to about once a second, so schedule further ahead there.
  const ahead = typeof document !== 'undefined' && document.hidden ? 1.4 : 0.15;
  while (nextTime < c.currentTime + ahead) {
    const swing = step % 2 === 1 ? MOODS[mood].swing * sixteenth : 0;
    schedule(c, step, nextTime + swing);
    nextTime += sixteenth;
    step++;
  }
}

export function setMood(id: MoodId) {
  if (id === mood) return;
  mood = id;
  const c = ctx; if (!c) return;
  const now = c.currentTime;
  musicBus.gain.cancelScheduledValues(now);
  musicBus.gain.setTargetAtTime(0, now, 0.25);
  tone.frequency.setTargetAtTime(MOODS[id].cutoff, now, 0.6);
  window.setTimeout(() => {
    step = 0; nextTime = c.currentTime + 0.05;
    musicBus.gain.setTargetAtTime(1, c.currentTime, 0.5);
  }, 700);
  if (playing) { if (id === 'monsoon') startRain(c); else stopRain(c); }
}

export async function play(): Promise<void> {
  const c = ensure(); if (!c) return;
  if (c.state === 'suspended') await c.resume();
  if (playing) return;
  playing = true;
  tone.frequency.value = MOODS[mood].cutoff;
  musicBus.gain.value = 1;
  master.gain.cancelScheduledValues(c.currentTime);
  master.gain.setTargetAtTime(volume, c.currentTime, 0.6);
  step = 0; nextTime = c.currentTime + 0.08;
  if (mood === 'monsoon') startRain(c);
  timer = window.setInterval(tick, 25);
}

export function pause() {
  const c = ctx; if (!c || !playing) return;
  playing = false;
  if (timer !== null) { window.clearInterval(timer); timer = null; }
  master.gain.cancelScheduledValues(c.currentTime);
  master.gain.setTargetAtTime(0, c.currentTime, 0.25);
  stopRain(c);
}

export const isPlaying = () => playing;
export function setVolume(v: number) { volume = v; if (ctx && playing) master.gain.setTargetAtTime(v, ctx.currentTime, 0.1); }

/** 0..1, how loud the music is right now (for the glow behind the timer). */
export function level(): number {
  if (!analyser || !playing) return 0;
  const d = new Uint8Array(analyser.fftSize);
  analyser.getByteTimeDomainData(d);
  let s = 0; for (const v of d) { const x = (v - 128) / 128; s += x * x; }
  return Math.min(1, Math.sqrt(s / d.length) * 5);
}

/** A bell in the current key: the end of a focus session. */
export async function chime(): Promise<void> {
  const c = ensure(); if (!c) return;
  if (c.state === 'suspended') await c.resume();
  const root = MOODS[mood].scale[0];
  const t = c.currentTime + 0.05;
  ([[root, 0], [root + 7, 0.16], [root + 12, 0.32]] as const).forEach(([n, dt]) => {
    [1, 2.76, 5.4].forEach((ratio, i) => {
      const o = c.createOscillator(); o.frequency.value = mtof(n) * ratio;
      const g = c.createGain(); g.gain.setValueAtTime(0, t + dt); g.gain.linearRampToValueAtTime([0.16, 0.05, 0.025][i], t + dt + 0.005);
      g.gain.exponentialRampToValueAtTime(0.0005, t + dt + [3.4, 1.6, 0.8][i]);
      o.connect(g); g.connect(reverb); g.connect(uiBus);
      o.start(t + dt); o.stop(t + dt + 3.5);
    });
  });
}

/** Small interface sounds; callers check the member's setting first (lib/feedback.ts).
 *  'message' is the new-message chime: two glassy bell notes, a fifth apart and falling, unlike
 *  the wheel's click (tick) and rising chirp (pop). */
export function uiSound(kind: 'tick' | 'pop' | 'message') {
  const c = ensure(); if (!c) return;
  if (c.state === 'suspended') void c.resume();
  // Before the first tap the browser keeps audio locked; a chime must not play late on that tap.
  if (kind === 'message' && c.state !== 'running') return;
  const t = c.currentTime + 0.005;
  if (kind === 'message') {
    ([[1318.5, 0], [987.8, 0.13]] as const).forEach(([f, dt]) => {
      [1, 2.76, 4.1].forEach((ratio, i) => {
        const o = c.createOscillator(); o.type = 'sine'; o.frequency.value = f * ratio;
        const g = c.createGain(); g.gain.setValueAtTime(0, t + dt); g.gain.linearRampToValueAtTime([0.09, 0.02, 0.008][i], t + dt + 0.004);
        g.gain.exponentialRampToValueAtTime(0.0005, t + dt + [0.9, 0.35, 0.18][i]);
        o.connect(g).connect(uiBus); o.start(t + dt); o.stop(t + dt + 0.95);
      });
    });
  } else if (kind === 'tick') {
    hit(c, t, { freq: 3200, q: 2, gain: 0.18, decay: 0.022, dest: uiBus });
    const o = c.createOscillator(); o.frequency.value = 1900;
    const g = c.createGain(); g.gain.setValueAtTime(0.05, t); g.gain.exponentialRampToValueAtTime(0.0005, t + 0.03);
    o.connect(g).connect(uiBus); o.start(t); o.stop(t + 0.04);
  } else {
    const o = c.createOscillator(); o.frequency.setValueAtTime(520, t); o.frequency.exponentialRampToValueAtTime(880, t + 0.07);
    const g = c.createGain(); g.gain.setValueAtTime(0.12, t); g.gain.exponentialRampToValueAtTime(0.0005, t + 0.12);
    o.connect(g).connect(uiBus); o.start(t); o.stop(t + 0.14);
  }
}
