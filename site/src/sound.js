/* Ambient sound and effects, made live with Web Audio. No recordings, so nothing to license or download.
   Starts by itself on the visitor's first tap, click or key (browsers allow it no sooner) and fades in slowly.
   Ambient means ambient (owner, 27 Dec 2026): no melody, no beat, no plucked notes, no birds. Long tones
   swell and fade on loops of different lengths, so they drift against each other and never repeat. */
export const Snd = (() => {
  const hz = m => 440 * 2 ** ((m - 69) / 12), rnd = (a, b) => a + Math.random() * (b - a);
  let c, out, amb, bed, colour, fxBus, hiss, chalkG, on = false, night = false, timer, voices = [], tables = [];

  /* A string-and-breath tone built in the frequency domain: every harmonic is smeared into a narrow band
     with random phase, which sounds like many players at once and loops without a seam. */
  function table(f0, bright) {
    const N = 1 << 17, re = new Float32Array(N), im = new Float32Array(N), sr = c.sampleRate;
    for (let h = 1; h < 26; h++) {
      const f = f0 * h; if (f > 5000) break;
      const amp = h ** -bright * (h % 2 ? 1 : .62), w = f * .0045 + .1, mid = f * N / sr, sp = w * N / sr;
      for (let k = Math.max(1, mid - sp * 3 | 0); k < Math.min(N / 2, mid + sp * 3); k++) { const a = amp * (k === Math.round(mid) ? 1 : .26 * Math.exp(-(((k - mid) / sp) ** 2)) / Math.sqrt(sp)), p = Math.random() * 6.2832; re[k] += a * Math.cos(p); im[k] += a * Math.sin(p); }
    }
    for (let i = 1, j = 0; i < N; i++) { let b = N >> 1; for (; j & b; b >>= 1) j ^= b; j ^= b; if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; } }
    for (let L = 2; L <= N; L <<= 1) {
      const H = L >> 1, st = 6.283185307179586 / L, cs = new Float32Array(H), sn = new Float32Array(H); for (let k = 0; k < H; k++) { cs[k] = Math.cos(st * k); sn[k] = Math.sin(st * k); }
      for (let i = 0; i < N; i += L) for (let k = 0; k < H; k++) { const a = i + k, b = a + H, x = re[b] * cs[k] - im[b] * sn[k], y = re[b] * sn[k] + im[b] * cs[k]; re[b] = re[a] - x; im[b] = im[a] - y; re[a] += x; im[a] += y; }
    }
    let s = 0; for (let i = 0; i < N; i++) s += re[i] * re[i]; s = .2 / Math.sqrt(s / N);
    const buf = c.createBuffer(1, N, sr), d = buf.getChannelData(0); for (let i = 0; i < N; i++) d[i] = re[i] * s; return { buf, f0 };
  }

  function build(ctx) {
    c = ctx; const comp = c.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 3;
    out = c.createGain(); comp.connect(out).connect(c.destination);
    hiss = c.createBuffer(1, c.sampleRate * 4, c.sampleRate); const h = hiss.getChannelData(0); for (let i = 0; i < h.length; i++) h[i] = Math.random() * 2 - 1;
    // a large, dark room: the top dies away long before the bottom
    const len = c.sampleRate * 7 | 0, ir = c.createBuffer(2, len, c.sampleRate);
    for (let k = 0; k < 2; k++) { const d = ir.getChannelData(k); let y = 0; for (let i = 0; i < len; i++) { const t = i / len, a = .5 * (1 - t) ** 2 + .015; y += a * ((Math.random() * 2 - 1) - y); d[i] = y * Math.min(1, i / 2600) * (1 - t) ** 2.4; } }
    const room = c.createConvolver(); room.buffer = ir; const wet = c.createGain(); wet.gain.value = .85; const dry = c.createGain(); dry.gain.value = .42;
    bed = c.createGain(); bed.gain.value = .36; colour = c.createBiquadFilter(); colour.type = 'lowpass'; colour.Q.value = .3; colour.frequency.value = night ? 620 : 1150;
    amb = c.createGain(); bed.connect(colour).connect(amb); amb.connect(dry).connect(comp); amb.connect(room); room.connect(wet).connect(comp);
    fxBus = c.createGain(); fxBus.gain.value = 2.5; fxBus.connect(comp); const fxRoom = c.createGain(); fxRoom.gain.value = .05; fxBus.connect(fxRoom).connect(room);
    // still air under everything, slowly breathing
    const w = c.createBufferSource(), wf = c.createBiquadFilter(), wg = c.createGain(), l = c.createOscillator(), lg = c.createGain(); w.buffer = hiss; w.loop = true; wf.type = 'lowpass'; wf.frequency.value = 340; wg.gain.value = .06; l.frequency.value = .043; lg.gain.value = .02; l.connect(lg).connect(wg.gain); w.connect(wf).connect(wg).connect(amb); w.start(); l.start();
    const s = c.createBufferSource(), f = c.createBiquadFilter(); s.buffer = hiss; s.loop = true; f.type = 'bandpass'; f.frequency.value = 3100; f.Q.value = .9; chalkG = c.createGain(); chalkG.gain.value = 0; s.connect(f).connect(chalkG).connect(fxBus); s.start();
    tables = [];
  }
  // The three tones take a moment to compute, so they are made one at a time while the page is idle.
  const more = () => { const k = tables.length; if (k < 3) tables.push(table(hz([38, 50, 62][k]), [1.5, 1.75, 2.1][k])); return tables.length < 3; };
  function cast() {
    while (more()); const t = c.currentTime;
    // [day note, night note, loop length in seconds, first entry, level]
    voices = [[38, 35, 29.3, 0, .3], [45, 42, 23.7, 1.5, .26], [50, 50, 19.9, 0, .36], [57, 54, 31.1, 5, .28], [52, 49, 26.3, 11, .2], [61, 57, 37.7, 15, .19], [64, 62, 33.1, 21, .19], [69, 66, 43.9, 27, .12]].map(([d, n, loop, at, v]) => ({ d, n, loop, v, next: t + .1 + at, first: at < 2 }));
  }
  /* one tone: many seconds to arrive, many to leave */
  function swell(m, t, dur, v, quick) {
    const T = tables[m < 45 ? 0 : m < 57 ? 1 : 2], up = quick ? 3.2 : dur * .42;
    for (const side of [-1, 1]) {
      const s = c.createBufferSource(), g = c.createGain(), p = c.createStereoPanner(); s.buffer = T.buf; s.loop = true; s.playbackRate.value = hz(m) / T.f0 * (1 + side * .0011); p.pan.value = side * .7;
      const N = 48, a = new Float32Array(N); for (let i = 0; i < N; i++) a[i] = v * Math.sin(i / (N - 1) * Math.PI / 2) ** 2; const z = a.slice().reverse(); z[N - 1] = 0;
      g.gain.setValueAtTime(0, t); g.gain.setValueCurveAtTime(a, t + .01, up); g.gain.setValueCurveAtTime(z, t + up + .05, dur - up);
      s.connect(g).connect(p).connect(bed); s.start(t, Math.random() * 2.5); s.stop(t + dur + .2);
    }
  }
  function drift(until) { for (const v of voices) while (v.next < until) { const dur = v.loop * rnd(.82, 1.02); swell(night ? v.n : v.d, v.next, dur, v.v * rnd(.8, 1), v.first); v.first = false; v.next += v.loop * rnd(.6, .76); } }
  function pump() { if (!on) return; const t = c.currentTime; for (const v of voices) if (v.next < t) v.next = t + .1; drift(t + 1.5); timer = setTimeout(pump, 400); }

  /* effects: paper, cloth, wood, chalk and leather. No notes. */
  function thud(f, t, dur, vol, to = f * .5) { const o = c.createOscillator(), g = c.createGain(); o.frequency.setValueAtTime(f, t); o.frequency.exponentialRampToValueAtTime(to, t + dur); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + .004); g.gain.exponentialRampToValueAtTime(.0004, t + dur); o.connect(g).connect(fxBus); o.start(t); o.stop(t + dur + .03); }
  function air(t, dur, vol, f, { to, q = .8, a = .004 } = {}) { const s = c.createBufferSource(), b = c.createBiquadFilter(), g = c.createGain(); s.buffer = hiss; b.type = 'bandpass'; b.Q.value = q; b.frequency.setValueAtTime(f, t); if (to) b.frequency.exponentialRampToValueAtTime(to, t + dur); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + a); g.gain.exponentialRampToValueAtTime(.0004, t + dur); s.connect(b).connect(g).connect(fxBus); s.start(t, Math.random() * 3); s.stop(t + dur + .03); }
  const FX = {
    tap: t => { thud(210, t, .04, .1, 130); air(t, .025, .09, 2600); },
    pop: t => { air(t, .09, .15, 900, { to: 2200, a: .02 }); air(t + .1, .06, .1, 1500); thud(120, t + .42, .09, .13); },
    pull: t => { air(t, .3, .16, 500, { to: 1900, a: .05 }); thud(140, t + .28, .09, .2, 78); },
    book: t => { air(t, .24, .15, 700, { to: 1500, a: .03 }); thud(110, t + .2, .12, .24, 62); },
    stack: t => { for (let i = 0; i < 6; i++) { thud(124 - i * 7, t + .36 + i * .095, .12, .19, 58); air(t + .36 + i * .095, .05, .07, 900); } },
    pen: t => air(t, rnd(.05, .11), .15, rnd(2300, 3500), { to: rnd(1700, 2700), q: 1.6 }),
    sticker: t => { air(t, .13, .1, 1300, { to: 4200, a: .03 }); thud(170, t + .15, .05, .11, 110); },
    pluck: t => { air(t, .03, .15, 2900); thud(260, t, .035, .08, 180); },
    dust: t => { for (let i = 0; i < 3; i++) air(t + i * .17, .19, .13, 1300, { to: i % 2 ? 800 : 2100, a: .05 }); },
    tear: t => { air(t, .5, .1, 1900, { to: 4300, a: .02 }); for (let i = 0; i < 26; i++) air(t + i * .017 + rnd(0, .01), .018, rnd(.08, .24), rnd(1800, 6000), { q: 2 }); },
    kick: t => { thud(175, t, .13, .4, 60); air(t, .035, .17, 1500); },
    land: t => { thud(120, t, .16, .26, 50); thud(98, t + .2, .1, .12, 50); },
    clap: t => { for (const d of [0, .011, .021]) air(t + d, .08, .2, 1500, { q: 1 }); },
    stamp: t => { thud(130, t, .17, .5, 44); air(t, .05, .2, 850); air(t + .16, .12, .05, 1500, { a: .04 }); },
    full: t => { for (let i = 0; i < 22; i++) { air(t + .3 + i * .11 + rnd(0, .06), .09, rnd(.03, .09), rnd(700, 2200), { a: .02 }); if (i % 3 === 0) thud(rnd(85, 130), t + .5 + i * .12, .1, .1); } [50, 57, 62, 66, 69].forEach((m, i) => swell(m, t + .5 + i * .35, 11, .3 - i * .035)); },
    save: t => { air(t, .2, .13, 700, { to: 1700, a: .04 }); thud(120, t + .19, .09, .17); },
  };
  return {
    get on() { return on; },
    toggle() {
      if (!this.ready()) return false; if (!voices.length) { cast(); amb.gain.value = 0; }
      on = !on; clearTimeout(timer); const t = c.currentTime, g = out.gain; g.cancelScheduledValues(t); g.setValueAtTime(g.value, t);
      if (on) { // effects are there at once; the ambient bed takes eight seconds to arrive
        c.resume(); g.linearRampToValueAtTime(1, t + .15); const a = amb.gain, N = 64, up = new Float32Array(N); for (let i = 0; i < N; i++) up[i] = (i / (N - 1)) ** 2;
        a.cancelScheduledValues(0); a.setValueAtTime(0, t); a.setValueCurveAtTime(up, t + .02, 8); pump();
      } else { g.linearRampToValueAtTime(0, t + .8); setTimeout(() => { if (!on) c.suspend(); }, 900); }
      return on;
    },
    ready() { if (!c) { const A = window.AudioContext || window.webkitAudioContext; if (!A) return false; build(new A()); } return true; },
    allowed() { return this.ready() && c.state === 'running'; }, warm() { return this.ready() && more(); }, level() { return amb.gain.value; },
    fx(k) { if (on && c.state === 'running') FX[k](c.currentTime + .005); },
    chalk(speed) { if (!on) return; const t = c.currentTime, g = chalkG.gain; g.cancelScheduledValues(t); g.setTargetAtTime(Math.min(.2, .05 + speed * .011), t, .012); g.setTargetAtTime(0, t + .05, .03); },
    night(v) { night = v; if (c) colour.frequency.setTargetAtTime(v ? 620 : 1150, c.currentTime, 2.5); },
    hush(v) { if (c && on) v ? c.suspend() : c.resume(); },
    async test(secs, opt = {}) { night = !!opt.night; const o = new OfflineAudioContext(2, 44100 * secs, 44100), t0 = performance.now(); build(o); cast(); const ms = performance.now() - t0; out.gain.value = 1; if (opt.fx) FX[opt.fx](.05); else drift(secs); const r = await o.startRendering(); return { getChannelData: k => r.getChannelData(k), ms }; },
  };
})();
document.addEventListener('visibilitychange', () => Snd.hush(document.hidden));
