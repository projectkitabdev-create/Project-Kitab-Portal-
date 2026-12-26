import type { Face } from './kipoBrain';
import { calm } from './motion';

/* Kipo's movement. Each reaction is a loop that begins and ends on its first frame, and each change of
   reaction has ten frames of its own, drawn from the same 3D model (plans/comps/kipo/between.cjs).
   To change he hurries back to his first frame, plays the frames in between, and starts the new loop.
   A change can turn round halfway. With no signal, or a slow one, he fades to the new picture. */

/** Pictures in each loop, six to a row, and how long one round takes. Files: public/kipo. */
const LOOPS: Record<Face, [number, number]> = {
  idle: [42, 3], hello: [24, 1.6], listening: [36, 2.4], thinking: [36, 2.4], answering: [24, 1.6], happy: [18, 1], celebrate: [18, 1.2],
  thanks: [30, 2], unsure: [30, 2.2], private: [24, 1.8], sorry: [42, 2.8], serious: [36, 2.4], asleep: [48, 3.6]
};
const LOOP_ROW = 6;
/** Changes drawn directly. Every other one goes through waiting. Files: public/kipo/join, five to a row. */
const DIRECT = ['listening-thinking', 'listening-serious', 'thinking-answering', 'thinking-unsure', 'thinking-private', 'thinking-sorry', 'thinking-thanks', 'thinking-hello',
  'answering-happy', 'answering-sorry', 'unsure-thanks'];
const JOIN_FRAMES = 10;
const JOIN_ROW = 5;
/** What usually comes next, fetched early so the change is ready in time. */
const AHEAD: Partial<Record<Face, string[]>> = {
  idle: ['idle-thinking', 'thinking', 'idle-listening', 'listening'], listening: ['listening-thinking', 'thinking'], thinking: ['thinking-answering', 'answering']
};
const W = 340;
const H = 324;
const JOIN_MS = 1000 / 30;
const FADE = 220;

/** failed: when it could not be fetched. It is asked for again after a while, not on every frame. */
type Strip = { img: HTMLImageElement; ready: boolean; failed: number };
const RETRY = 15_000;
type Now =
  | { t: 'loop'; ms: number }
  | { t: 'home'; from: number; ms: number }                               // hurrying back to the first frame
  | { t: 'join'; name: string; a: Face; b: Face; k: number; back: boolean }   // k: 0 is a's first frame
  | { t: 'fade'; ms: number };

/** The files are named from one end only, and played backwards for the other way. */
const joinOf = (a: Face, b: Face) => (a === 'idle' || DIRECT.includes(`${a}-${b}`) ? `${a}-${b}` : b === 'idle' || DIRECT.includes(`${b}-${a}`) ? `${b}-${a}` : null);

export class KipoMotion {
  private at: Face | null = null;
  private want: Face;
  private asked = performance.now();
  private now: Now = { t: 'loop', ms: 0 };
  private strips = new Map<string, Strip>();
  private canvas = document.createElement('canvas');
  private before = document.createElement('canvas');
  private pen: CanvasRenderingContext2D;
  private last = 0;
  private frame = 0;
  private shown = '';

  constructor(readonly el: HTMLElement, face: Face) {
    for (const c of [this.canvas, this.before]) { c.width = W; c.height = H; }
    this.pen = this.canvas.getContext('2d')!;
    el.replaceChildren(this.canvas);
    this.want = face;
    this.go(face);
    this.frame = requestAnimationFrame(this.tick);
  }

  stop(): void { cancelAnimationFrame(this.frame); }

  go(face: Face): void {
    this.el.dataset.face = face;
    if (face !== this.want) this.asked = performance.now();
    this.want = face;
    this.get(`still-${face}`);
    if (calm.matches) return;
    this.get(face);
    if (this.at && this.at !== face) { const next = this.next(this.at); this.get(joinOf(this.at, next)!); if (next !== face) this.get(joinOf(next, face)!); }
  }

  private get(name: string): Strip {
    let s = this.strips.get(name);
    if (s && (!s.failed || performance.now() - s.failed < RETRY)) return s;
    const img = new Image();
    s = { img, ready: false, failed: 0 };
    const mine = s;
    img.src = `/kipo/${name.includes('-') && !name.startsWith('still-') ? 'join/' : ''}${name}.webp`;
    img.decode().then(() => { mine.ready = true; }, () => { mine.failed = performance.now(); });
    this.strips.set(name, s);
    return s;
  }
  private has(name: string): boolean { return !!this.strips.get(name)?.ready; }

  private next(from: Face): Face { return joinOf(from, this.want) ? this.want : 'idle'; }

  private tick = (time: number): void => {
    if (!this.el.isConnected) return;
    this.frame = requestAnimationFrame(this.tick);
    const dt = Math.min(100, this.last ? time - this.last : 16);
    this.last = time;
    if (!this.at) { this.arrive(); return; }
    const n = this.now;
    if (n.t === 'fade') {
      n.ms += dt;
      this.drawFade(Math.min(1, n.ms / FADE));
      if (n.ms >= FADE) this.now = { t: 'loop', ms: 0 };
    } else if (n.t === 'join') this.join(n, dt);
    else if (this.at === this.want) this.loop(n, dt);
    else this.leave(n, dt);
  };

  /** The first picture: the still, saved on the phone, until the loop has arrived. */
  private arrive(): void {
    if (!calm.matches && this.has(this.want)) this.at = this.want;
    else if (this.has(`still-${this.want}`)) this.at = this.want;
    else return;
    this.now = { t: 'loop', ms: 0 };
    this.el.dataset.at = this.at;
  }

  private loop(n: Now, dt: number): void {
    const at = this.at!;
    if (calm.matches || !this.has(at)) {
      this.draw(`still-${at}`, 0, 1);
      return;
    }
    // The loop has just replaced the still picture.
    if (this.shown.startsWith('still-')) { this.fadeTo(at); return; }
    const ms = (n.t === 'loop' ? n.ms : 0) + dt;
    this.now = { t: 'loop', ms };
    this.draw(at, this.frameAt(ms), LOOP_ROW);
    AHEAD[at]?.forEach((x) => this.get(x));
  }
  private frameAt(ms: number): number { const [count, secs] = LOOPS[this.at!]; return Math.floor((ms / 1000 / secs) * count) % count; }

  private leave(n: Now & { t: 'loop' | 'home' }, dt: number): void {
    const at = this.at!;
    const to = this.next(at);
    const name = joinOf(at, to)!;
    const ready = !calm.matches && this.has(at) && this.has(name) && this.has(to) && (to === this.want || (this.has(this.want) && this.has(joinOf(to, this.want)!)));
    if (!ready) {
      // Give the pictures a moment to arrive, then fade: at once when someone may be hurt.
      const patience = calm.matches || this.want === 'serious' ? 0 : 350;
      if (performance.now() - this.asked > patience && (this.has(this.want) || this.has(`still-${this.want}`))) this.fadeTo(this.want);
      else if (n.t === 'loop' && this.has(at) && !calm.matches) { n.ms += dt; this.draw(at, this.frameAt(n.ms), LOOP_ROW); }
      return;
    }
    if (n.t === 'loop') { this.now = { t: 'home', from: this.frameAt(n.ms), ms: 0 }; return; }
    // Back to the first frame by the shorter way, slowing as he gets there.
    const count = LOOPS[at][0];
    const far = n.from > count / 2 ? n.from - count : n.from;
    const long = Math.min(220, Math.abs(far) * 18);
    n.ms += dt;
    const k = long ? Math.min(1, n.ms / long) : 1;
    this.draw(at, (Math.round(far * (1 - k) ** 2) + count) % count, LOOP_ROW);
    if (k === 1) { const back = !name.startsWith(`${at}-`); const [a, b] = name.split('-') as [Face, Face]; this.now = { t: 'join', name, a, b, k: back ? JOIN_FRAMES + 1 : 0, back }; }
  }

  private join(n: Now & { t: 'join' }, dt: number): void {
    // Changed his mind: turn round when the way back is the way there.
    const [ahead, behind] = n.back ? [n.a, n.b] : [n.b, n.a];
    if (this.want === behind) n.back = !n.back;
    // Only passing through waiting: do not linger.
    const hurry = ahead !== this.want && behind !== this.want ? 1.5 : 1;
    n.k += (n.back ? -1 : 1) * (dt / JOIN_MS) * hurry;
    if (n.k <= 0 || n.k >= JOIN_FRAMES + 1) {
      this.at = n.k <= 0 ? n.a : n.b;
      this.el.dataset.at = this.at;
      this.now = { t: 'loop', ms: 0 };
      this.draw(this.at, 0, LOOP_ROW);
      if (this.at !== this.want) { this.asked = performance.now(); this.go(this.want); }
      return;
    }
    this.draw(n.name, Math.min(JOIN_FRAMES - 1, Math.max(0, Math.round(n.k) - 1)), JOIN_ROW);
  }

  private fadeTo(face: Face): void {
    const p = this.before.getContext('2d')!;
    p.clearRect(0, 0, W, H);
    p.drawImage(this.canvas, 0, 0);
    this.at = face;
    this.el.dataset.at = face;
    this.now = { t: 'fade', ms: 0 };
  }
  private drawFade(k: number): void {
    const moving = !calm.matches && this.has(this.at!);
    // Adding the two shares keeps him solid; laying one over the other would let the page show through.
    this.draw(moving ? this.at! : `still-${this.at!}`, 0, moving ? LOOP_ROW : 1, k);
    this.pen.globalCompositeOperation = 'lighter';
    this.pen.globalAlpha = 1 - k;
    this.pen.drawImage(this.before, 0, 0);
    this.pen.globalAlpha = 1;
    this.pen.globalCompositeOperation = 'source-over';
  }

  private draw(name: string, i: number, row: number, alpha = 1): void {
    const key = `${name} ${i} ${alpha}`;
    if (key === this.shown || !this.has(name)) return;
    this.shown = key;
    const { img } = this.strips.get(name)!;
    const w = img.naturalWidth / row;
    const rows = name.startsWith('still-') ? 1 : row === JOIN_ROW ? JOIN_FRAMES / JOIN_ROW : Math.ceil(LOOPS[name as Face][0] / LOOP_ROW);
    const h = img.naturalHeight / rows;
    this.pen.clearRect(0, 0, W, H);
    this.pen.globalAlpha = alpha;
    this.pen.drawImage(img, (i % row) * w, Math.floor(i / row) * h, w, h, 0, 0, W, H);
    this.pen.globalAlpha = 1;
  }
}
