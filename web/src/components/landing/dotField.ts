// The sign-in landing's background: dot contours. A contour map of soft hills, printed as a
// halftone screen: dots swell on each contour line and shrink to specks between, and every fifth
// line is a shade brighter. The cursor raises a gentle hill, so the lines gather round it and the
// dots near it light up teal. A press sends a ring out through the map; scrolling drifts it slowly.
//
// Smoothness:
//  - The dots are drawn by a WebGL fragment shader, so a frame costs the main thread almost nothing
//    and dot edges are anti-aliased at sub-pixel precision (no size steps).
//  - The hill follows the pointer on a critically damped spring, integrated with the real frame
//    time, so it starts and settles without a jolt at any refresh rate.
//  - It redraws only while something moves. Under reduced motion it draws once and stays still.
//  - On a touch screen the map is a still picture: it is drawn once and never again while the page
//    scrolls, so scrolling and the tin get the whole frame.
//  - Without WebGL it falls back to the same picture drawn with 2D canvas sprites.

const STEP = 0.24;            // contour interval, in field units
const WIDTH = 0.2;            // how wide a contour line is, as a share of the interval
const HILL = 1.15;            // height of the cursor's hill
const RESPONSE = 0.26;        // spring response of the hill following the pointer, in seconds
const FADE_MS = 260;          // how fast the hill rises and settles as the pointer arrives or leaves
const WAVE_MS = 1700;
const WAVE_SPEED = 0.55;      // px per ms
const WAVE_BAND = 70;
const MAX_WAVES = 3;

type Wave = { x: number; y: number; t: number };
type Renderer = { resize(): void; frame(now: number, sy: number): void; dispose(): void };

/** Starts the field on `cv`; returns a function that stops it and frees the GPU context. */
export function startDotField(cv: HTMLCanvasElement, calm: () => boolean): () => void {
  let w = 0, h = 0, dpr = 1, P = 11, R = 220, raf = 0, last = 0;
  let cx = -1e4, cy = -1e4, vx = 0, vy = 0, tx = -1e4, ty = -1e4, on = 0, ton = 0;
  const waves: Wave[] = [];
  const fine = window.matchMedia('(hover: hover) and (pointer: fine)').matches;

  const gl = cv.getContext('webgl', { premultipliedAlpha: true, antialias: false, alpha: true });
  const draw: Renderer = (gl && glRenderer(gl)) || canvasRenderer();

  function layout() {
    const nw = cv.clientWidth || window.innerWidth, nh = cv.clientHeight || window.innerHeight;
    const nd = Math.min(fine ? 2 : 1.5, window.devicePixelRatio || 1);
    // A phone resizes the window every time its address bar slides; the canvas does not change then.
    if (nw === w && nh === h && nd === dpr && cv.width) return;
    w = nw; h = nh; dpr = nd;
    cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
    P = w < 700 ? 10 : 11; R = w < 700 ? 150 : 220;
    draw.resize();
    ask();
  }

  function frame(now: number) {
    raf = 0;
    const dt = last ? Math.min(0.05, (now - last) / 1000) : 1 / 60; last = now;
    const still = calm();
    if (still) { on = 0; waves.length = 0; vx = vy = 0; }
    else {
      // Critically damped spring: x'' = w²(target − x) − 2w·x'. Two half steps keep it stable at low frame rates.
      const wn = (2 * Math.PI) / RESPONSE;
      for (let s = 0; s < 2; s++) {
        const d = dt / 2;
        vx += (wn * wn * (tx - cx) - 2 * wn * vx) * d; cx += vx * d;
        vy += (wn * wn * (ty - cy) - 2 * wn * vy) * d; cy += vy * d;
      }
      on += (ton - on) * (1 - Math.exp((-dt * 1000) / FADE_MS));
      while (waves.length && now - waves[0].t > WAVE_MS) waves.shift();
    }
    draw.frame(now, still || !fine ? 0 : window.scrollY);
    const moving = !still && (Math.abs(tx - cx) + Math.abs(ty - cy) > 0.1 || Math.abs(vx) + Math.abs(vy) > 1 || Math.abs(ton - on) > 0.002 || waves.length > 0);
    if (moving) ask(); else last = 0;
  }
  function ask() { if (!raf) raf = requestAnimationFrame(frame); }

  // ---------- WebGL: one full-screen triangle; the fragment shader finds each pixel's dot ----------
  function glRenderer(g: WebGLRenderingContext): Renderer | null {
    const vs = 'attribute vec2 a;void main(){gl_Position=vec4(a,0.,1.);}';
    const fs = `
precision highp float;
uniform vec2 uRes; uniform float uDpr, uP, uR, uSy, uOn, uStep, uWidth, uHill;
uniform vec2 uC; uniform vec4 uW[${MAX_WAVES}];
const vec3 BASE = vec3(135., 170., 190.) / 255.;
const vec3 HI = vec3(159., 224., 236.) / 255.;
void main() {
  vec2 p = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y) / uDpr;
  float row = floor(p.y / uP + .5);
  float y0 = row * uP;
  float shift = mod(row, 2.) * uP * .5;
  float x0 = floor((p.x - shift) / uP + .5) * uP + shift;
  vec2 c = vec2(x0, y0);
  float Y = y0 + uSy * .2;
  float n = sin(x0 * .0042 + 1.3 * sin(Y * .0031)) + sin(Y * .0047 - .9 * sin(x0 * .0026 + 1.7)) + .55 * sin((x0 + Y) * .0061 + .4);
  vec2 dc = c - uC; float d2 = dot(dc, dc);
  n += uHill * uOn * exp(-d2 / (2. * uR * uR));
  float glo = uOn * exp(-d2 / (uR * uR * 2.4));
  for (int i = 0; i < ${MAX_WAVES}; i++) {
    vec4 v = uW[i];
    if (v.w > 0.) { float e = length(c - v.xy) - v.z; n += .5 * v.w * exp(-(e * e) / ${(WAVE_BAND * WAVE_BAND) / 2}.); }
  }
  float t = n / uStep; float k = floor(t + .5); float f = t - k;
  float line = exp(-(f * f) / (2. * uWidth * uWidth));
  float rad = uP * .5 * (.12 + .62 * line);
  float major = (mod(k, 5.) < .5 ? 1. : 0.) * smoothstep(.35, .65, line);
  float cover = clamp((rad - length(p - c)) * uDpr + .5, 0., 1.);
  float aB = mix(.14, .24, major), aH = glo * .42;
  vec3 col = BASE * aB * (1. - aH) + HI * aH;
  float a = aB + aH * (1. - aB);
  gl_FragColor = vec4(col, a) * cover;
}`;
    const sh = (type: number, src: string) => {
      const s = g.createShader(type);
      if (!s) return null;
      g.shaderSource(s, src); g.compileShader(s);
      return g.getShaderParameter(s, g.COMPILE_STATUS) ? s : null;
    };
    const v = sh(g.VERTEX_SHADER, vs), f = sh(g.FRAGMENT_SHADER, fs);
    const prog = g.createProgram();
    if (!v || !f || !prog) return null;
    g.attachShader(prog, v); g.attachShader(prog, f); g.linkProgram(prog);
    if (!g.getProgramParameter(prog, g.LINK_STATUS)) return null;
    g.useProgram(prog);
    g.bindBuffer(g.ARRAY_BUFFER, g.createBuffer());
    g.bufferData(g.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), g.STATIC_DRAW);
    const loc = g.getAttribLocation(prog, 'a');
    g.enableVertexAttribArray(loc); g.vertexAttribPointer(loc, 2, g.FLOAT, false, 0, 0);
    const u = (name: string) => g.getUniformLocation(prog, name);
    const U = { res: u('uRes'), dpr: u('uDpr'), p: u('uP'), r: u('uR'), sy: u('uSy'), on: u('uOn'), c: u('uC'), w: u('uW') };
    g.uniform1f(u('uStep'), STEP); g.uniform1f(u('uWidth'), WIDTH); g.uniform1f(u('uHill'), HILL);
    const wv = new Float32Array(MAX_WAVES * 4);
    const onLost = (e: Event) => e.preventDefault();
    cv.addEventListener('webglcontextlost', onLost);
    return {
      resize() { g.viewport(0, 0, cv.width, cv.height); g.uniform2f(U.res, cv.width, cv.height); g.uniform1f(U.dpr, dpr); g.uniform1f(U.p, P); g.uniform1f(U.r, R); },
      frame(now, sy) {
        wv.fill(0);
        waves.forEach((q, i) => { wv[i * 4] = q.x; wv[i * 4 + 1] = q.y; wv[i * 4 + 2] = (now - q.t) * WAVE_SPEED; wv[i * 4 + 3] = 1 - (now - q.t) / WAVE_MS; });
        g.uniform1f(U.sy, sy); g.uniform1f(U.on, on); g.uniform2f(U.c, cx, cy); g.uniform4fv(U.w, wv);
        g.clearColor(0, 0, 0, 0); g.clear(g.COLOR_BUFFER_BIT);
        g.drawArrays(g.TRIANGLES, 0, 3);
      },
      dispose() { cv.removeEventListener('webglcontextlost', onLost); g.getExtension('WEBGL_lose_context')?.loseContext(); },
    };
  }

  // ---------- 2D canvas fallback: the same picture, stamped from pre-drawn dot sprites ----------
  function canvasRenderer(): Renderer {
    const ctx = cv.getContext('2d');
    type Sprite = HTMLCanvasElement & { s: number };
    let sprites: { base: Sprite[]; hi: Sprite[] } = { base: [], hi: [] };
    const sprite = (set: 'base' | 'hi', rq: number): Sprite => {
      let c = sprites[set][rq];
      if (!c) {
        const rr = rq / 4, s = Math.ceil(rr * 2 + 2);
        c = Object.assign(document.createElement('canvas'), { s });
        c.width = c.height = Math.ceil(s * dpr);
        const g = c.getContext('2d');
        if (g) { g.scale(dpr, dpr); g.fillStyle = set === 'hi' ? 'rgb(159,224,236)' : 'rgb(135,170,190)'; g.beginPath(); g.arc(s / 2, s / 2, rr, 0, 6.2832); g.fill(); }
        sprites[set][rq] = c;
      }
      return c;
    };
    let xs = new Float32Array(0), ys = new Float32Array(0), count = 0;
    return {
      resize() {
        if (!ctx) return;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0); sprites = { base: [], hi: [] };
        const pts: number[] = [];
        for (let row = 0, y = 0; y < h + P; row++, y += P) {
          const shift = (row & 1) * P / 2;
          for (let x = shift - P; x < w + P; x += P) pts.push(x, y);
        }
        count = pts.length / 2; xs = new Float32Array(count); ys = new Float32Array(count);
        for (let i = 0; i < count; i++) { xs[i] = pts[i * 2]; ys[i] = pts[i * 2 + 1]; }
      },
      frame(now, sy) {
        if (!ctx) return;
        ctx.clearRect(0, 0, w, h);
        const live = waves.map((v) => ({ x: v.x, y: v.y, r: (now - v.t) * WAVE_SPEED, a: 1 - (now - v.t) / WAVE_MS }));
        for (let i = 0; i < count; i++) {
          const x = xs[i], y = ys[i], Y = y + sy * 0.2;
          let n = Math.sin(x * 0.0042 + 1.3 * Math.sin(Y * 0.0031)) + Math.sin(Y * 0.0047 - 0.9 * Math.sin(x * 0.0026 + 1.7)) + 0.55 * Math.sin((x + Y) * 0.0061 + 0.4);
          const dx = x - cx, dy = y - cy, d2 = dx * dx + dy * dy;
          n += HILL * on * Math.exp(-d2 / (2 * R * R));
          const glow = on * Math.exp(-d2 / (R * R * 2.4));
          for (const v of live) { const e = Math.hypot(x - v.x, y - v.y) - v.r; n += 0.5 * v.a * Math.exp(-(e * e) / ((WAVE_BAND * WAVE_BAND) / 2)); }
          const t = n / STEP, k = Math.round(t), f = t - k;
          const line = Math.exp(-(f * f) / (2 * WIDTH * WIDTH));
          const rad = P * 0.5 * (0.12 + 0.62 * line);
          if (rad < 0.5) continue;
          const s = Math.min(1, Math.max(0, (line - 0.35) / 0.3));
          const major = ((k % 5) + 5) % 5 === 0 ? s * s * (3 - 2 * s) : 0;
          const rq = Math.round(rad * 4), c = sprite('base', rq);
          ctx.globalAlpha = 0.14 + 0.1 * major; ctx.drawImage(c, x - c.s / 2, y - c.s / 2, c.s, c.s);
          if (glow > 0.01) { const ch = sprite('hi', rq); ctx.globalAlpha = glow * 0.42; ctx.drawImage(ch, x - ch.s / 2, y - ch.s / 2, ch.s, ch.s); }
        }
        ctx.globalAlpha = 1;
      },
      dispose() { /* nothing held */ },
    };
  }

  const onScroll = () => { if (!calm()) ask(); };
  const onMove = (e: PointerEvent) => {
    if (on < 0.01 && ton === 0) { cx = e.clientX; cy = e.clientY; vx = vy = 0; } // rise where the pointer is, not glide in from a corner
    tx = e.clientX; ty = e.clientY; ton = 1; ask();
  };
  const onLeave = () => { ton = 0; ask(); };
  const onDown = (e: PointerEvent) => {
    if (calm() || (e.target as Element | null)?.closest?.('button, a, input')) return;
    waves.push({ x: e.clientX, y: e.clientY, t: performance.now() });
    if (waves.length > MAX_WAVES) waves.shift();
    ask();
  };
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  window.addEventListener('resize', layout);
  motion.addEventListener('change', ask);
  if (fine) {
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('pointerdown', onDown, { passive: true });
    window.addEventListener('pointermove', onMove, { passive: true });
    document.documentElement.addEventListener('pointerleave', onLeave);
  }
  layout();

  return () => {
    if (raf) cancelAnimationFrame(raf);
    window.removeEventListener('resize', layout);
    window.removeEventListener('scroll', onScroll);
    motion.removeEventListener('change', ask);
    window.removeEventListener('pointermove', onMove);
    document.documentElement.removeEventListener('pointerleave', onLeave);
    window.removeEventListener('pointerdown', onDown);
    draw.dispose();
  };
}
