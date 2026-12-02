// Generative focus music and interface sounds, made live with the Web Audio API.
// No audio files and no licences: every note is synthesised, so the music never repeats exactly.
// Nothing plays until the member presses play (browsers also require a gesture).

let ctx = null;
let master, musicBus, tone, dry, wet, reverb, analyser, uiBus;
let mood = 'library';
let playing = false;
let timer = null;
let nextTime = 0;
let step = 0;
let melodyNote = 2;
let rainNode = null;
let volume = 0.7;

const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);
const rand = (a, b) => a + Math.random() * (b - a);
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

// Each mood: tempo, chord progression (MIDI notes), a pentatonic scale for the melody, and a tone colour.
const MOODS = {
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
export const MOOD_LIST = Object.entries(MOODS).map(([id, m]) => ({ id, label: m.label }));

function ensure() {
  if (ctx) return ctx;
  ctx = new (window.AudioContext || window.webkitAudioContext)();
  master = ctx.createGain(); master.gain.value = 0;
  const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -18; comp.ratio.value = 3;
  analyser = ctx.createAnalyser(); analyser.fftSize = 512;
  musicBus = ctx.createGain();
  tone = ctx.createBiquadFilter(); tone.type = 'lowpass'; tone.frequency.value = 5200; tone.Q.value = 0.4;
  dry = ctx.createGain(); dry.gain.value = 0.85;
  wet = ctx.createGain(); wet.gain.value = 0.4;
  reverb = ctx.createConvolver(); reverb.buffer = impulse(3.6, 2.6);
  musicBus.connect(tone);
  tone.connect(dry).connect(comp);
  tone.connect(reverb).connect(wet).connect(comp);
  comp.connect(master).connect(analyser).connect(ctx.destination);
  uiBus = ctx.createGain(); uiBus.gain.value = 0.5; uiBus.connect(ctx.destination);
  return ctx;
}

function impulse(seconds, decay) {
  const len = Math.floor(ctx.sampleRate * seconds);
  const buf = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let c = 0; c < 2; c++) {
    const d = buf.getChannelData(c);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
  }
  return buf;
}

let noiseBuf = null;
function noise() {
  if (noiseBuf) return noiseBuf;
  noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
  const d = noiseBuf.getChannelData(0);
  let b = 0;
  for (let i = 0; i < d.length; i++) { const w = Math.random() * 2 - 1; b = 0.97 * b + 0.03 * w; d[i] = w * 0.6 + b * 2.2; }
  return noiseBuf;
}

function panner(x) { const p = ctx.createStereoPanner(); p.pan.value = x; return p; }

// A soft pad: detuned triangles that breathe in and out across the chord.
function pad(notes, t, dur) {
  for (const n of notes) {
    for (const det of [-6, 5]) {
      const o = ctx.createOscillator(); o.type = 'triangle'; o.frequency.value = mtof(n); o.detune.value = det;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(0.022, t + 2.4);
      g.gain.setValueAtTime(0.022, t + dur - 0.2);
      g.gain.linearRampToValueAtTime(0, t + dur + 2.8);
      o.connect(g).connect(panner(det < 0 ? -0.3 : 0.3)).connect(musicBus);
      o.start(t); o.stop(t + dur + 3);
    }
  }
}

// A felt-piano / electric-piano voice: a sine with a quiet overtone and a long natural decay.
function keyNote(n, t, vel = 0.12, decay = 2.6, trem = false) {
  const f = mtof(n);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(vel, t + 0.006);
  g.gain.exponentialRampToValueAtTime(0.0008, t + decay);
  const o1 = ctx.createOscillator(); o1.type = 'sine'; o1.frequency.value = f;
  const o2 = ctx.createOscillator(); o2.type = 'triangle'; o2.frequency.value = f * 2; const g2 = ctx.createGain(); g2.gain.value = 0.18;
  o1.connect(g); o2.connect(g2).connect(g);
  let out = g;
  if (trem) {
    const tg = ctx.createGain(); tg.gain.value = 0.85;
    const lfo = ctx.createOscillator(); lfo.frequency.value = 4.8; const lg = ctx.createGain(); lg.gain.value = 0.15;
    lfo.connect(lg).connect(tg.gain); lfo.start(t); lfo.stop(t + decay);
    g.connect(tg); out = tg;
  }
  out.connect(panner(rand(-0.45, 0.45))).connect(musicBus);
  o1.start(t); o2.start(t); o1.stop(t + decay + 0.05); o2.stop(t + decay + 0.05);
}

function bass(n, t, dur) {
  const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = mtof(n - 12);
  const g = ctx.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.16, t + 0.02); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  o.connect(g).connect(musicBus); o.start(t); o.stop(t + dur + 0.05);
}

function kick(t) {
  const o = ctx.createOscillator(); o.frequency.setValueAtTime(120, t); o.frequency.exponentialRampToValueAtTime(42, t + 0.14);
  const g = ctx.createGain(); g.gain.setValueAtTime(0.42, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.32);
  o.connect(g).connect(musicBus); o.start(t); o.stop(t + 0.35);
}

function hit(t, { type = 'bandpass', freq = 1800, q = 0.8, gain = 0.08, decay = 0.16, dest } = {}) {
  const s = ctx.createBufferSource(); s.buffer = noise(); s.playbackRate.value = rand(0.9, 1.1);
  const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
  const g = ctx.createGain(); g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.0005, t + decay);
  s.connect(f).connect(g).connect(dest || musicBus); s.start(t, rand(0, 1.5)); s.stop(t + decay + 0.02);
}

function startRain() {
  if (rainNode) return;
  const s = ctx.createBufferSource(); s.buffer = noise(); s.loop = true;
  const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 500;
  const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 5200;
  const g = ctx.createGain(); g.gain.value = 0;
  g.gain.linearRampToValueAtTime(0.11, ctx.currentTime + 2);
  const lfo = ctx.createOscillator(); lfo.frequency.value = 0.07; const lg = ctx.createGain(); lg.gain.value = 0.035;
  lfo.connect(lg).connect(g.gain); lfo.start();
  s.connect(hp).connect(lp).connect(g).connect(master); s.start();
  rainNode = { s, g, lfo };
}
function stopRain() {
  if (!rainNode) return;
  const { s, g, lfo } = rainNode; rainNode = null;
  g.gain.cancelScheduledValues(ctx.currentTime); g.gain.setTargetAtTime(0, ctx.currentTime, 0.4);
  s.stop(ctx.currentTime + 2); lfo.stop(ctx.currentTime + 2);
}

function schedule(stepIdx, t) {
  const m = MOODS[mood];
  const sixteenth = 60 / m.bpm / 4;
  const chordIdx = Math.floor(stepIdx / m.stepsPerChord) % m.chords.length;
  const chord = m.chords[chordIdx];
  const inChord = stepIdx % m.stepsPerChord;

  if (inChord === 0) {
    if (mood === 'train') { keyNote(chord[1], t, 0.07, 2.2, true); keyNote(chord[2], t + 0.02, 0.06, 2.2, true); keyNote(chord[3], t + 0.04, 0.06, 2.2, true); keyNote(chord[4], t + 0.06, 0.05, 2.2, true); }
    else pad(chord.slice(1), t, m.stepsPerChord * sixteenth);
    bass(chord[0], t, mood === 'train' ? 0.9 : 4);
  }
  if (mood === 'train') {
    const s = stepIdx % 16;
    if (s === 0 || s === 10) kick(t);
    if (s === 4 || s === 12) hit(t, { freq: 1700, gain: 0.07, decay: 0.18 });
    if (s % 2 === 0 && Math.random() < 0.85) hit(t, { type: 'highpass', freq: 7200, gain: s % 4 === 2 ? 0.035 : 0.02, decay: 0.045 });
    if (s === 8) bass(chord[0], t, 0.6);
    if (s === 7) { keyNote(chord[2], t, 0.045, 1.4, true); keyNote(chord[3], t + 0.02, 0.045, 1.4, true); }
    if (Math.random() < 0.3) hit(t + rand(0, sixteenth), { type: 'highpass', freq: 3000, gain: 0.012, decay: 0.008, dest: master });
  }
  if (mood === 'monsoon' && Math.random() < 0.07) {
    const o = ctx.createOscillator(); o.frequency.value = rand(1800, 3400);
    const g = ctx.createGain(); g.gain.setValueAtTime(0.03, t); g.gain.exponentialRampToValueAtTime(0.0005, t + 0.09);
    o.connect(g).connect(panner(rand(-0.8, 0.8))).connect(musicBus); o.start(t); o.stop(t + 0.1);
  }
  // Melody: a gentle random walk over the scale, on eighth notes, with plenty of rests.
  if (stepIdx % 2 === 0 && Math.random() < m.melodyP) {
    melodyNote = Math.max(0, Math.min(m.scale.length - 1, melodyNote + pick([-2, -1, -1, 1, 1, 2, 0])));
    keyNote(m.scale[melodyNote], t, rand(0.06, 0.12), mood === 'train' ? 1.6 : 3.2, mood !== 'library');
    if (Math.random() < 0.18) keyNote(m.scale[Math.max(0, melodyNote - 2)], t + sixteenth * 2, 0.05, 2.4, mood !== 'library');
  }
}

function tick() {
  const m = MOODS[mood];
  const sixteenth = 60 / m.bpm / 4;
  while (nextTime < ctx.currentTime + 0.15) {
    const swing = step % 2 === 1 ? m.swing * sixteenth : 0;
    schedule(step, nextTime + swing);
    nextTime += sixteenth;
    step++;
  }
}

export function setMood(id) {
  if (!MOODS[id] || id === mood) { mood = id in MOODS ? id : mood; return; }
  mood = id;
  if (!ctx) return;
  const now = ctx.currentTime;
  musicBus.gain.cancelScheduledValues(now);
  musicBus.gain.setTargetAtTime(0, now, 0.25);
  tone.frequency.setTargetAtTime(MOODS[id].cutoff, now, 0.6);
  setTimeout(() => {
    step = 0; nextTime = ctx.currentTime + 0.05;
    musicBus.gain.setTargetAtTime(1, ctx.currentTime, 0.5);
  }, 700);
  if (playing) { if (id === 'monsoon') startRain(); else stopRain(); }
}

export async function play() {
  ensure();
  if (ctx.state === 'suspended') await ctx.resume();
  if (playing) return;
  playing = true;
  tone.frequency.value = MOODS[mood].cutoff;
  musicBus.gain.value = 1;
  master.gain.cancelScheduledValues(ctx.currentTime);
  master.gain.setTargetAtTime(volume, ctx.currentTime, 0.6);
  step = 0; nextTime = ctx.currentTime + 0.08;
  if (mood === 'monsoon') startRain();
  timer = setInterval(tick, 25);
}

export function pause() {
  if (!ctx || !playing) return;
  playing = false;
  clearInterval(timer); timer = null;
  master.gain.cancelScheduledValues(ctx.currentTime);
  master.gain.setTargetAtTime(0, ctx.currentTime, 0.25);
  stopRain();
}

export const isPlaying = () => playing;
export function setVolume(v) { volume = v; if (ctx && playing) master.gain.setTargetAtTime(v, ctx.currentTime, 0.1); }

/** 0..1, how loud the music is right now (for the glow behind the timer). */
export function level() {
  if (!analyser || !playing) return 0;
  const d = new Uint8Array(analyser.fftSize);
  analyser.getByteTimeDomainData(d);
  let s = 0; for (const v of d) { const x = (v - 128) / 128; s += x * x; }
  return Math.min(1, Math.sqrt(s / d.length) * 5);
}

/** A bell in the current key: the end of a focus session. */
export async function chime() {
  ensure(); if (ctx.state === 'suspended') await ctx.resume();
  const root = MOODS[mood].scale[0];
  const t = ctx.currentTime + 0.05;
  [[root, 0], [root + 7, 0.16], [root + 12, 0.32]].forEach(([n, dt]) => {
    [1, 2.76, 5.4].forEach((ratio, i) => {
      const o = ctx.createOscillator(); o.frequency.value = mtof(n) * ratio;
      const g = ctx.createGain(); g.gain.setValueAtTime(0, t + dt); g.gain.linearRampToValueAtTime([0.16, 0.05, 0.025][i], t + dt + 0.005);
      g.gain.exponentialRampToValueAtTime(0.0005, t + dt + [3.4, 1.6, 0.8][i]);
      o.connect(g).connect(reverb); o.connect(g).connect(uiBus);
      o.start(t + dt); o.stop(t + dt + 3.5);
    });
  });
}

// ---- Interface sounds (separate switch from the music) ----
export function uiSound(kind) {
  ensure(); if (ctx.state === 'suspended') ctx.resume();
  const t = ctx.currentTime + 0.005;
  if (kind === 'tick') {
    hit(t, { freq: 3200, q: 2, gain: 0.18, decay: 0.022, dest: uiBus });
    const o = ctx.createOscillator(); o.frequency.value = 1900;
    const g = ctx.createGain(); g.gain.setValueAtTime(0.05, t); g.gain.exponentialRampToValueAtTime(0.0005, t + 0.03);
    o.connect(g).connect(uiBus); o.start(t); o.stop(t + 0.04);
  } else if (kind === 'pop') {
    const o = ctx.createOscillator(); o.frequency.setValueAtTime(520, t); o.frequency.exponentialRampToValueAtTime(880, t + 0.07);
    const g = ctx.createGain(); g.gain.setValueAtTime(0.12, t); g.gain.exponentialRampToValueAtTime(0.0005, t + 0.12);
    o.connect(g).connect(uiBus); o.start(t); o.stop(t + 0.14);
  } else if (kind === 'thud') {
    const o = ctx.createOscillator(); o.frequency.setValueAtTime(150, t); o.frequency.exponentialRampToValueAtTime(55, t + 0.16);
    const g = ctx.createGain(); g.gain.setValueAtTime(0.5, t); g.gain.exponentialRampToValueAtTime(0.0005, t + 0.24);
    o.connect(g).connect(uiBus); o.start(t); o.stop(t + 0.26);
    hit(t, { freq: 900, q: 0.6, gain: 0.2, decay: 0.09, dest: uiBus });
  } else if (kind === 'page') {
    hit(t, { type: 'bandpass', freq: 2400, q: 0.5, gain: 0.08, decay: 0.28, dest: uiBus });
    hit(t + 0.08, { type: 'highpass', freq: 4200, gain: 0.05, decay: 0.16, dest: uiBus });
  } else if (kind === 'success') {
    [0, 4, 7, 12].forEach((iv, i) => {
      const o = ctx.createOscillator(); o.type = 'triangle'; o.frequency.value = mtof(72 + iv);
      const g = ctx.createGain(); const tt = t + i * 0.07;
      g.gain.setValueAtTime(0, tt); g.gain.linearRampToValueAtTime(0.09, tt + 0.01); g.gain.exponentialRampToValueAtTime(0.0005, tt + 0.6);
      o.connect(g).connect(uiBus); o.start(tt); o.stop(tt + 0.65);
    });
  }
}
