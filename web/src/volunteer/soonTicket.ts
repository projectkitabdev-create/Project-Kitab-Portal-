/* The Coming Soon ticket as a thing you can hold: it leans towards the pointer, follows a drag one to
   one, swings back when let go, and its stub tears off along the perforation. One loop moves every
   part, only while something is moving, and it touches only transform and opacity. */
import { calm, rubber, Spring } from './motion';

/** One value on a spring. r is response in seconds, d is damping (1 = no bounce). */
class Val {
  x = 0; v = 0; t = 0; held = false;
  constructor(public r: number, public d: number) {}
  step(s: number): void {
    if (this.held) return;
    const w = (2 * Math.PI) / this.r;
    this.v += (-w * w * (this.x - this.t) - 2 * this.d * w * this.v) * s;
    this.x += this.v * s;
  }
  get still(): boolean { return !this.held && Math.abs(this.x - this.t) < 0.02 && Math.abs(this.v) < 0.3; }
  rest(): void { this.x = this.t; this.v = 0; }
}

const clamp = (n: number, m: number) => Math.max(-m, Math.min(m, n));
const TEAR = 84;      // how far the stub is pulled, in px, before the paper gives
const REJOIN = 28;    // a torn stub let go this close to its place joins up again

/** Paper: fine grain, short fibres and a few specks, drawn once and tiled. */
function paper(): string {
  const n = 256;
  const c = document.createElement('canvas');
  c.width = c.height = n;
  const x = c.getContext('2d');
  if (!x) return 'none';
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const px = x.createImageData(n, n);
  for (let i = 0; i < px.data.length; i += 4) {
    const g = rnd();
    px.data[i] = px.data[i + 1] = px.data[i + 2] = g > 0.5 ? 255 : 24;
    px.data[i + 3] = Math.abs(g - 0.5) * 44;
  }
  x.putImageData(px, 0, 0);
  x.lineCap = 'round';
  for (let i = 0; i < 150; i++) {
    const [a, b, turn, len] = [rnd() * n, rnd() * n, rnd() * 6.3, 5 + rnd() * 15];
    const [dx, dy] = [Math.cos(turn) * len, Math.sin(turn) * len];
    const bend = (rnd() - 0.5) * 9;
    // Each fibre is a light line with its own shadow. Drawn again across the edges so the tile has no seam.
    for (const ox of [-n, 0, n]) for (const oy of [-n, 0, n]) for (const [off, ink] of [[0.9, '#3a2f1c1f'], [0, '#ffffff47']] as const) {
      x.strokeStyle = ink; x.lineWidth = 0.8;
      x.beginPath(); x.moveTo(a + ox, b + oy + off);
      x.quadraticCurveTo(a + ox + dx / 2 - bend, b + oy + dy / 2 + bend + off, a + ox + dx, b + oy + dy + off);
      x.stroke();
    }
  }
  for (let i = 0; i < 26; i++) { x.fillStyle = '#4a3a1e3d'; x.beginPath(); x.arc(rnd() * n, rnd() * n, 0.4 + rnd() * 0.7, 0, 7); x.fill(); }
  return `url(${c.toDataURL()})`;
}

export class Ticket {
  private obj: HTMLElement; private tk: HTMLElement; private stub: HTMLElement; private bits: HTMLElement;
  private lights: HTMLElement[]; private shades: HTMLElement[];
  private x = new Val(0.55, 0.62); private y = new Val(0.55, 0.62);
  private rx = new Val(0.34, 0.8); private ry = new Val(0.34, 0.8); private rz = new Val(0.7, 0.32);
  private lift = new Val(0.3, 0.9);
  private sx = new Val(0.42, 0.7); private sy = new Val(0.42, 0.7); private sr = new Val(0.5, 0.5);
  private all = [this.x, this.y, this.rx, this.ry, this.rz, this.lift, this.sx, this.sy, this.sr];
  private torn = false;
  private frame = 0; private last = 0;
  private g: { id: number; on: 'ticket' | 'stub'; x0: number; y0: number; ox: number; oy: number; px: number; py: number; vx: number; vy: number; at: number; gx: number; gy: number; lagX: number; lagY: number; moved: boolean; wasTorn: boolean } | null = null;
  private swallow = false;
  private off = new AbortController();
  private seen: ResizeObserver;

  constructor(private root: HTMLElement) {
    const q = (s: string) => root.querySelector<HTMLElement>(s)!;
    this.obj = q('.soon-obj'); this.tk = q('.soon-tk'); this.stub = q('.soon-stub'); this.bits = q('.soon-bits');
    this.lights = [...root.querySelectorAll<HTMLElement>('.soon-light')];
    this.shades = [...root.querySelectorAll<HTMLElement>('.soon-shade')];
    root.style.setProperty('--paper', paper());
    const o = { signal: this.off.signal };
    this.obj.addEventListener('pointerdown', this.down, o);
    this.obj.addEventListener('pointermove', this.move, o);
    this.obj.addEventListener('pointerup', this.up, o);
    this.obj.addEventListener('pointercancel', this.up, o);
    this.obj.addEventListener('pointerleave', this.leave, o);
    this.obj.addEventListener('dragstart', (e) => e.preventDefault(), o);
    // The click that ends a drag must not also punch a hole.
    this.obj.addEventListener('click', (e) => { if (this.swallow) { e.preventDefault(); e.stopPropagation(); } this.swallow = false; }, { ...o, capture: true });
    // Out of the printer: stop clipping, so it can be carried anywhere, and let it swing a little.
    const feed = q('.soon-feed');
    const out = () => { if (feed.classList.contains('out')) return; feed.classList.add('out'); if (!calm.matches && !this.g) { this.rz.v = 16; this.rx.v = -50; this.wake(); } };
    if (calm.matches) out(); else { q('.soon-out').addEventListener('animationend', out, o); setTimeout(out, 1700); }
    // A page that fits the screen gives the ticket every direction; a longer one keeps up and down for scrolling.
    this.seen = new ResizeObserver(() => { this.obj.style.touchAction = root.scrollHeight > root.clientHeight + 1 ? 'pan-y' : 'none'; if (this.torn && !this.g) this.restStub(); });
    this.seen.observe(root); this.seen.observe(this.obj);
  }

  destroy(): void { this.off.abort(); this.seen.disconnect(); cancelAnimationFrame(this.frame); }

  /** The punch goes through: the paper dips where it was hit and the cut-out circle falls. */
  punch(hole: HTMLElement): void {
    if (calm.matches) return;
    const [nx, ny] = this.where(hole);
    this.ry.v += nx * 150; this.rx.v -= ny * 150 + 30; this.lift.v -= 1.2;
    this.wake();
    navigator.vibrate?.(8);
    const r = hole.getBoundingClientRect();
    this.drop(r.left + r.width / 2, r.top + r.height / 2, r.width, true);
  }

  private where(el: HTMLElement): [number, number] {
    const a = el.getBoundingClientRect(), b = this.obj.getBoundingClientRect();
    return [((a.left + a.width / 2 - b.left) / b.width) * 2 - 1, ((a.top + a.height / 2 - b.top) / b.height) * 2 - 1];
  }

  /** A scrap of paper falls: thrown a little, then gravity, turning over as it goes. */
  private drop(cx: number, cy: number, size: number, round = false): void {
    const box = this.bits.getBoundingClientRect();
    const e = document.createElement('i');
    e.style.cssText = `left:${cx - box.left - size / 2}px;top:${cy - box.top - size / 2}px;width:${size}px;height:${size}px;border-radius:${round ? '50%' : '2px'}`;
    this.bits.append(e);
    const vx = (Math.random() - 0.5) * 190, vy = -60 - Math.random() * 120, T = 1.15;
    const [tx, ty, tz] = [500 + Math.random() * 500, (Math.random() - 0.5) * 700, (Math.random() - 0.5) * 300];
    const at = (t: number) => ({ transform: `translate3d(${vx * t}px,${vy * t + 950 * t * t}px,0) rotateX(${tx * t}deg) rotateY(${ty * t}deg) rotate(${tz * t}deg)`, opacity: t > 0.9 ? 1 - (t - 0.9) / 0.25 : 1 });
    const fall = e.animate(Array.from({ length: 24 }, (_, i) => at((T * i) / 23)), { duration: T * 1000, fill: 'forwards' });
    fall.onfinish = () => e.remove();
  }

  private lean(e: PointerEvent, k: number): void {
    const b = this.obj.getBoundingClientRect();
    this.ry.t = clamp(((e.clientX - b.left) / b.width) * 2 - 1, 1) * k;
    this.rx.t = -clamp(((e.clientY - b.top) / b.height) * 2 - 1, 1) * k * 0.7;
    this.wake();
  }

  private down = (e: PointerEvent): void => {
    if (this.g || e.button) return;
    this.swallow = false;
    const on = this.stub.contains(e.target as Node) ? 'stub' : 'ticket';
    const b = this.obj.getBoundingClientRect();
    this.g = { id: e.pointerId, on, x0: e.clientX, y0: e.clientY, px: e.clientX, py: e.clientY, vx: 0, vy: 0, at: e.timeStamp, moved: false, wasTorn: this.torn, lagX: 0, lagY: 0,
      ox: on === 'stub' && this.torn ? this.sx.x : this.x.x, oy: on === 'stub' && this.torn ? this.sy.x : this.y.x,
      gx: (e.clientX - b.left - b.width / 2) / b.width, gy: (e.clientY - b.top - b.height / 2) / b.height };
    if (!calm.matches) { this.lean(e, 7); this.lift.t = 1; }
  };

  private move = (e: PointerEvent): void => {
    const g = this.g;
    if (!g) { if (e.pointerType === 'mouse' && !calm.matches) this.lean(e, 6); return; }
    if (e.pointerId !== g.id) return;
    const dx = e.clientX - g.x0, dy = e.clientY - g.y0;
    if (!g.moved) {
      if (Math.hypot(dx, dy) < 6) return;
      g.moved = true;
      this.obj.setPointerCapture(g.id);
      this.obj.classList.add('held');
      // Start from here, not from 6px ago, so nothing jumps.
      g.x0 = e.clientX; g.y0 = e.clientY; g.px = e.clientX; g.py = e.clientY; g.at = e.timeStamp;
      return;
    }
    const s = Math.max(0.004, (e.timeStamp - g.at) / 1000);
    const k = Math.min(1, s * 28);
    g.vx += ((e.clientX - g.px) / s - g.vx) * k; g.vy += ((e.clientY - g.py) / s - g.vy) * k;
    g.px = e.clientX; g.py = e.clientY; g.at = e.timeStamp;
    this.follow();
    this.wake();
  };

  /** Puts the held part under the finger. */
  private follow(): void {
    const g = this.g!;
    const dx = g.px - g.x0, dy = g.py - g.y0;
    if (g.on === 'ticket') {
      for (const v of [this.x, this.y]) v.held = true;
      this.x.x = g.ox + dx; this.y.x = g.oy + dy;
      return;
    }
    if (this.torn) {
      this.sx.held = this.sy.held = true;
      this.sx.x = g.ox + dx - g.lagX; this.sy.x = g.oy + dy - g.lagY;
      return;
    }
    // Still joined: the paper strains, the whole ticket is dragged along a little, then it gives.
    const pull = Math.hypot(dx, dy);
    if (pull < TEAR) {
      this.x.t = rubber(dx, 160) * 0.4; this.y.t = rubber(dy, 160) * 0.4;
      this.sx.t = dx * 0.07; this.sy.t = dy * 0.07; this.sr.t = clamp((dx + dy) * 0.045, 4);
      return;
    }
    this.torn = true;
    this.root.classList.add('torn');
    this.x.t = this.y.t = 0;
    if (!calm.matches) {
      this.x.v = (-dx / pull) * 420; this.y.v = (-dy / pull) * 420; this.rz.v += (dx < 0 ? 1 : -1) * 26; this.sr.v = 60;
      const r = this.stub.getBoundingClientRect();
      const side = this.sideways;
      for (let i = 0; i < 7; i++) this.drop(side ? r.left : r.left + r.width * Math.random(), side ? r.top + r.height * Math.random() : r.top, 3 + Math.random() * 4);
      navigator.vibrate?.([6, 24, 14]);
    }
    // It was lagging behind the finger; it catches up over the next moments (tick).
    g.ox = g.oy = 0; g.lagX = dx - this.sx.x; g.lagY = dy - this.sy.x;
    this.follow();
  }

  private up = (e: PointerEvent): void => {
    const g = this.g;
    if (!g || e.pointerId !== g.id) return;
    this.g = null;
    this.obj.classList.remove('held');
    this.swallow = g.moved && e.type === 'pointerup';
    // A finger that stopped before letting go is not a throw.
    const idle = e.timeStamp - g.at > 80;
    const [vx, vy] = idle ? [0, 0] : [clamp(g.vx, 2600), clamp(g.vy, 2600)];
    if (g.on === 'stub' && this.torn) {
      const back = g.wasTorn && (!g.moved || Math.hypot(this.sx.x, this.sy.x) < REJOIN);
      if (this.sx.held) { this.sx.v = vx; this.sy.v = vy; }
      if (back) { this.torn = false; this.root.classList.remove('torn'); this.sx.t = this.sy.t = this.sr.t = 0; navigator.vibrate?.(6); } else this.restStub();
    } else if (this.x.held) { this.x.v = vx; this.y.v = vy; }
    if (!this.torn) this.sx.t = this.sy.t = this.sr.t = 0;
    for (const v of this.all) v.held = false;
    this.x.t = this.y.t = this.rz.t = this.lift.t = 0;
    if (e.pointerType === 'mouse' && !calm.matches && this.obj.matches(':hover')) this.lean(e, 6); else this.rx.t = this.ry.t = 0;
    this.wake();
  };

  private leave = (): void => { if (!this.g) { this.rx.t = this.ry.t = 0; this.wake(); } };

  private get sideways(): boolean { return this.stub.offsetTop < 40; }
  /** A torn stub lies next to the ticket, a little askew. */
  private restStub(): void { [this.sx.t, this.sy.t, this.sr.t] = this.sideways ? [16, 5, 2.2] : [5, 13, -1.4]; this.wake(); }

  private wake(): void {
    if (this.frame) return;
    this.last = 0;
    this.frame = requestAnimationFrame(this.tick);
  }

  private tick = (now: number): void => {
    let left = this.last ? Math.min(0.05, (now - this.last) / 1000) : 1 / 120;
    this.last = now;
    const g = this.g;
    if (g?.moved) {
      if (now - g.at > 40) { const slow = Math.exp(-left * 14); g.vx *= slow; g.vy *= slow; }
      if (g.lagX || g.lagY) { const near = Math.exp(-left * 20); g.lagX *= near; g.lagY *= near; if (Math.hypot(g.lagX, g.lagY) < 0.3) g.lagX = g.lagY = 0; this.follow(); }
      if (!calm.matches) {
        // Air catches moving paper: it leans against the way it is going and turns about the grip.
        if (g.on === 'ticket') { this.ry.t = clamp(g.vx * 0.012, 15); this.rx.t = clamp(-g.vy * 0.012, 15); this.rz.t = clamp((g.gx * g.vy - g.gy * g.vx) * 0.011, 9); }
        else if (this.torn) this.sr.t = clamp(g.vx * 0.012 + 3, 14);
      }
    }
    if (calm.matches) for (const v of this.all) { if (!v.held) v.rest(); }
    else for (; left > 1e-6; left -= 1 / 480) { const s = Math.min(left, 1 / 480); for (const v of this.all) v.step(s); }
    const still = !g && this.all.every((v) => v.still);
    if (still) for (const v of this.all) v.rest();
    this.draw();
    if (still) { this.frame = 0; return; }
    this.frame = requestAnimationFrame(this.tick);
  };

  private draw(): void {
    const [x, y, rx, ry, rz, l, sx, sy, sr] = this.all.map((v) => v.x);
    // At rest there is no transform at all, so the lettering is as sharp as the rest of the page.
    this.tk.style.transform = x || y || rx || ry || rz || l ? `perspective(1300px) translate3d(${x}px,${y}px,0) rotateX(${rx}deg) rotateY(${ry}deg) rotateZ(${rz}deg) scale(${1 + l * 0.015})` : '';
    this.stub.style.transform = sx || sy || sr ? `translate3d(${sx}px,${sy}px,0) rotate(${sr}deg)` : '';
    for (const e of this.lights) e.style.transform = `translate3d(${ry * 2.2}%,${-rx * 2.2}%,0)`;
    for (const e of this.shades) { e.style.transform = `translate3d(${-ry * 1.4}px,${rx + l * 12}px,0)`; e.style.opacity = String(1 - Math.max(0, Math.min(1, l)) * 0.3); }
  }
}

/** The iPhone's glass button: it swells under the finger, stretches after it, and light follows. */
export function liveGlass(b: HTMLElement): () => void {
  const shine = b.querySelector<HTMLElement>('.shine');
  const off = new AbortController();
  const o = { signal: off.signal };
  let [cx, cy, down] = [0, 0, false];
  const st = { x: 0, y: 0, s: 0 };
  const draw = () => {
    const [ax, ay] = [Math.abs(st.x), Math.abs(st.y)];
    const s = 1 + st.s / 1000;
    b.style.transform = st.x || st.y || st.s ? `translate3d(${st.x}px,${st.y}px,0) scale(${s + ax * 0.006 - ay * 0.003},${s + ay * 0.012 - ax * 0.004})` : '';
  };
  const X = new Spring(0, (v) => { st.x = v; draw(); }), Y = new Spring(0, (v) => { st.y = v; draw(); }), S = new Spring(0, (v) => { st.s = v; draw(); });
  const light = (e: PointerEvent) => { const r = b.getBoundingClientRect(); if (shine) shine.style.transform = `translate3d(${e.clientX - r.left}px,${e.clientY - r.top}px,0)`; };
  b.addEventListener('pointerdown', (e) => { if (e.button) return; down = true; cx = e.clientX; cy = e.clientY; light(e); b.classList.add('lit'); S.to(45, { d: 0.62, r: 0.28 }); }, o);
  b.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') { light(e); b.classList.add('lit'); } }, o);
  b.addEventListener('pointerleave', () => { if (!down) b.classList.remove('lit'); }, o);
  addEventListener('pointermove', (e) => {
    if (down) { X.to(rubber(e.clientX - cx, 14), { d: 0.8, r: 0.16 }); Y.to(rubber(e.clientY - cy, 14), { d: 0.8, r: 0.16 }); }
    if (b.classList.contains('lit')) light(e);
  }, { ...o, passive: true });
  const end = () => { if (!down) return; down = false; for (const s of [X, Y, S]) s.to(0, { d: 0.5, r: 0.4 }); if (!b.matches(':hover')) b.classList.remove('lit'); };
  addEventListener('pointerup', end, o); addEventListener('pointercancel', end, o);
  return () => { off.abort(); for (const s of [X, Y, S]) s.jump(0); };
}
