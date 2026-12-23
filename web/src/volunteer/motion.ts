/* Movement on the volunteer app. On iPhone, anything a finger can hold runs on a live spring: it
   starts from where it is on screen, keeps the finger's speed, and can be caught at any moment.
   d is damping (1 = no bounce), r is response in seconds. Bounce is used only after a flick. */
export const calm = matchMedia('(prefers-reduced-motion:reduce)');
export const E = { ios: 'cubic-bezier(.32,.72,0,1)', out: 'cubic-bezier(.23,1,.32,1)', md: 'cubic-bezier(.05,.7,.1,1)' };

type To = { d?: number; r?: number; v?: number; done?: () => void };

export class Spring {
  v = 0;
  frame = 0;
  private target = 0;
  private d = 1;
  private w = 1;
  private done?: () => void;
  constructor(public x: number, private set: (x: number, v: number) => void) {}

  jump(x: number): void {
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.v = 0;
    this.x = x;
    this.set(x, 0);
  }

  to(target: number, { d = 1, r = 0.4, v, done }: To = {}): void {
    this.target = target;
    this.d = d;
    this.w = (2 * Math.PI) / r;
    this.done = done;
    if (v !== undefined) this.v = v;
    if (calm.matches) { this.finish(); return; }
    if (this.frame) return;
    let last = 0;
    const step = (now: number) => {
      let left = last ? Math.min(0.25, (now - last) / 1000) : 1 / 120;
      last = now;
      for (; left > 1e-6; left -= 1 / 480) {
        const s = Math.min(left, 1 / 480);
        this.v += (-this.w * this.w * (this.x - this.target) - 2 * this.d * this.w * this.v) * s;
        this.x += this.v * s;
      }
      if (Math.abs(this.x - this.target) < 0.4 && Math.abs(this.v) < 8) { this.finish(); return; }
      this.set(this.x, this.v);
      this.frame = requestAnimationFrame(step);
    };
    this.frame = requestAnimationFrame(step);
  }

  private finish(): void {
    this.jump(this.target);
    const f = this.done;
    this.done = undefined;
    f?.();
  }
}

/** Where a flick would come to rest. */
export const project = (v: number, k = 0.998): number => ((v / 1000) * k) / (1 - k);
/** The soft resistance past an edge. */
export const rubber = (over: number, size: number): number => (over * size * 0.55) / (size + 0.55 * Math.abs(over));

/** The same springs as an easing, for moves nobody can hold (a full-screen card, a sliding thumb). */
function ease(d: number, r: number): { easing: string; duration: number } {
  const w = (2 * Math.PI) / r;
  const T = 1.27 * r;
  const q = Math.sqrt(1 - d * d);
  const points = Array.from({ length: 41 }, (_, i) => {
    const t = (T * i) / 40;
    const e = Math.exp(-d * w * t);
    if (i === 40) return '1';
    return (1 - (d < 1 ? e * (Math.cos(w * q * t) + (d / q) * Math.sin(w * q * t)) : e * (1 + w * t))).toFixed(4);
  });
  return { easing: CSS.supports('transition-timing-function', 'linear(0,1)') ? `linear(${points.join()})` : E.ios, duration: Math.round(T * 1000) };
}
export const SOFT = ease(1, 0.42);
export const POP = ease(0.76, 0.38);
