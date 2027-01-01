import { playIcon } from './iconPlay';
import { prefetch } from './routes';

/**
 * Glide (owner, 1 Jan 2027): the "you are here" marker of a bar moves like a real thing. Tap and it
 * stretches to the new place; drag or flick it and it follows the finger, then opens where it lands.
 *
 * The links stay ordinary links. The marker is a copy of the bar in the "you are here" colours, hidden
 * from screen readers and clicks, and cut to the marker's shape. Without this script, or while it has
 * nothing to measure, the plain current-page styles show instead.
 */
const calm = window.matchMedia('(prefers-reduced-motion: reduce)');
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const rubber = (over: number, dim: number) => (over * dim * 0.4) / (dim + 0.4 * Math.abs(over));

/* One clock for every bar. */
const live = new Set<Glide>();
let raf = 0, last = 0;
const tick = (now: number) => {
  const dt = clamp((now - last) / 1000, 0.001, 0.034);
  last = now;
  for (const t of [...live]) if (!t.step(dt)) live.delete(t);
  raf = live.size ? requestAnimationFrame(tick) : 0;
};
const wake = (t: Glide) => { live.add(t); if (!raf) { last = performance.now(); raf = requestAnimationFrame(tick); } };

/* A keyboard move is instant: people who tab through should not wait for it. */
let byKeys = false;
window.addEventListener('keydown', () => { byKeys = true; }, true);
window.addEventListener('pointerdown', () => { byKeys = false; }, true);

/** r: seconds to arrive. z: 1 settles without a bounce. */
class Spring {
  x = 0; v = 0; to = 0; r = 0.3; z = 1;
  step(dt: number) {
    const w = (2 * Math.PI) / this.r, n = Math.max(1, Math.ceil(dt / 0.004)), d = dt / n;
    for (let i = 0; i < n; i++) { this.v += (w * w * (this.to - this.x) - 2 * this.z * w * this.v) * d; this.x += this.v * d; }
    if (Math.abs(this.to - this.x) < 0.1 && Math.abs(this.v) < 4) { this.set(this.to); return false; }
    return true;
  }
  set(x: number) { this.x = this.to = x; this.v = 0; }
}

export type GlideOptions = {
  /** The links and buttons the marker moves between, inside the bar. */
  items: string;
  axis: 'x' | 'y';
  /** How far the marker grows while it is held, in px. */
  swell: number;
  /** Corner roundness: 1 is a pill. */
  round?: number;
  /** A see-through marker: the links under it are cut away, so they do not show twice. */
  glass?: boolean;
  /** A small tick under the thumb at each item, on phones that allow it. */
  buzz?: boolean;
};
type Place = { c: number; s: number; o: number; os: number };

export class Glide {
  private items: HTMLElement[] = [];
  private twins: HTMLElement[] = [];
  private at: Place[] = [];
  private box = { w: 0, h: 0, ex: 0, ey: 0 };
  private low = new Spring();
  private high = new Spring();
  private grow = new Spring();
  private shown = 0;
  private i = -1;
  private near = -1;
  private html = '';
  private pointer: number | null = null;
  private drag = false;
  private held = false;
  private off = 0;
  private x = 0;
  private before = 0;
  private start = 0;
  private trail: [number, number][] = [];
  private eat = false;
  private droppedAt = -1e4;
  private late = 0;
  private stop = new AbortController();
  private sizes: ResizeObserver;

  constructor(private root: HTMLElement, private row: HTMLElement, private layer: HTMLElement, private o: GlideOptions) {
    const on = { signal: this.stop.signal };
    root.addEventListener('dragstart', (e) => e.preventDefault(), on);
    root.addEventListener('pointerdown', (e) => this.down(e), on);
    root.addEventListener('pointermove', (e) => this.move(e), on);
    root.addEventListener('pointerup', (e) => this.up(e, false), on);
    root.addEventListener('pointercancel', (e) => this.up(e, true), on);
    root.addEventListener('click', (e) => this.click(e), { ...on, capture: true });
    this.sizes = new ResizeObserver(() => this.measure());
    this.sizes.observe(root);
    void document.fonts?.ready.then(() => { if (!this.stop.signal.aborted) this.measure(); });
    this.sync();
  }

  end() {
    this.stop.abort(); this.sizes.disconnect(); live.delete(this); clearTimeout(this.late);
    this.layer.replaceChildren(); this.row.style.clipPath = '';
    this.root.classList.remove('is-gliding', 'is-held'); document.documentElement.classList.remove('is-grabbing');
  }

  /** After every render: copy the bar again if it changed, then go to the current page. */
  sync() {
    const html = this.row.innerHTML.replace(/ aria-(current|expanded)="[^"]*"| class="[^"]*"| data-here=""/g, '');
    const changed = html !== this.html;
    if (changed) { this.html = html; this.copy(); this.measure(); }
    const now = this.current();
    if (this.drag || now === this.i) return;
    if (now < 0) { this.i = this.near = -1; wake(this); } else this.go(now, { instant: changed || byKeys });
  }

  private current() { return this.items.findIndex((el) => el.getAttribute('aria-current') === 'page' || el.getAttribute('aria-expanded') === 'true'); }

  private copy() {
    this.items = [...this.row.querySelectorAll<HTMLElement>(this.o.items)];
    const parts = [...this.row.cloneNode(true).childNodes];
    this.layer.replaceChildren(...parts);
    const all = [...this.row.querySelectorAll('a, button')].map((el) => this.items.indexOf(el as HTMLElement));
    this.twins = [];
    [...this.layer.querySelectorAll('a, button')].forEach((el, k) => {
      const twin = document.createElement('span');
      twin.className = `${el.className} ${all[k] < 0 ? 'glide-none' : 'glide-here'}`;
      twin.append(...el.childNodes);
      el.replaceWith(twin);
      if (all[k] >= 0) this.twins[all[k]] = twin;
    });
    this.layer.querySelectorAll('[id], [aria-labelledby]').forEach((el) => { el.removeAttribute('id'); el.removeAttribute('aria-labelledby'); });
    if (this.i >= this.items.length) this.i = -1;
  }

  private measure() {
    const b = this.layer.getBoundingClientRect(), R = this.row.getBoundingClientRect(), y = this.o.axis === 'y';
    const ready = b.width > 0 && this.items.length > 0;
    this.root.classList.toggle('is-gliding', ready);
    if (!ready) { this.at = []; this.row.style.clipPath = ''; return; }
    this.box = { w: b.width, h: b.height, ex: b.left - R.left, ey: b.top - R.top };
    // The copy is measured, not the links: a pressed link is drawn a little smaller.
    this.at = this.twins.map((el) => {
      const r = el.getBoundingClientRect();
      return y ? { c: r.top - b.top + r.height / 2, s: r.height, o: r.left - b.left, os: r.width } : { c: r.left - b.left + r.width / 2, s: r.width, o: r.top - b.top, os: r.height };
    });
    if (!this.drag && this.i >= 0) this.jump(this.i); else if (!this.drag) this.draw();
  }

  private get c() { return (this.low.x + this.high.x) / 2; }
  private nearest(c: number) { return this.at.reduce((n, a, i) => (Math.abs(a.c - c) < Math.abs(this.at[n].c - c) ? i : n), 0); }
  private play(i: number) { for (const el of [this.items[i], this.twins[i]]) playIcon(el?.querySelector('.nav-icon')); }

  private jump(i: number) {
    const a = this.at[i];
    this.i = this.near = i; this.shown = 1;
    if (!a) return;
    this.low.set(a.c - a.s / 2); this.high.set(a.c + a.s / 2);
    this.draw();
  }

  private go(i: number, { v = 0, instant = false } = {}) {
    const a = this.at[i], first = this.i < 0 && !this.shown;
    if (!a || instant || first || calm.matches) { this.jump(i); return; }
    const from = this.c, forward = a.c >= from, bounce = Math.abs(v) > 250 ? 0.8 : 1;
    this.i = i;
    // The leading edge arrives first and the trailing edge follows: that is the stretch.
    this.low.to = a.c - a.s / 2; this.high.to = a.c + a.s / 2;
    this.low.z = this.high.z = bounce;
    this.low.r = forward ? 0.4 : 0.24; this.high.r = forward ? 0.24 : 0.4;
    if (v) this.low.v = this.high.v = v;
    if (this.near === i) this.play(i);
    wake(this);
  }

  private pt(e: PointerEvent) { const b = this.layer.getBoundingClientRect(); return this.o.axis === 'y' ? e.clientY - b.top : e.clientX - b.left; }

  private down(e: PointerEvent) {
    if (e.button || this.pointer !== null || !this.at.length) return;
    this.eat = false;
    const x = this.pt(e);
    // In the tall menu a finger scrolls, unless it picks up the marker itself.
    if (this.o.axis === 'y' && e.pointerType !== 'mouse' && !(this.i >= 0 && x > this.low.x && x < this.high.x)) return;
    this.pointer = e.pointerId; this.start = this.x = x; this.trail = [[e.timeStamp, x]];
    this.grow.to = e.pointerType === 'mouse' ? 0.5 : 1; this.grow.r = 0.25;
    wake(this);
  }

  private move(e: PointerEvent) {
    if (e.pointerId !== this.pointer) return;
    const x = this.pt(e);
    if (!this.drag) {
      if (Math.abs(x - this.start) < 6) return;
      this.drag = this.eat = true;
      this.root.setPointerCapture(e.pointerId);
      this.root.classList.add('is-held'); document.documentElement.classList.add('is-grabbing');
      if (this.i < 0) this.jump(this.nearest(x));
      // Picked up by the marker, it keeps your grip. Picked up elsewhere, it comes to your finger.
      this.held = x > this.low.x - 4 && x < this.high.x + 4;
      this.off = this.c - x; this.before = this.c;
    }
    this.trail.push([e.timeStamp, x]);
    while (this.trail.length > 2 && e.timeStamp - this.trail[0][0] > 90) this.trail.shift();
    this.x = x;
    wake(this);
  }

  private up(e: PointerEvent, cancelled: boolean) {
    if (e.pointerId !== this.pointer) return;
    this.pointer = null; this.grow.to = 0; wake(this);
    this.root.classList.remove('is-held'); document.documentElement.classList.remove('is-grabbing');
    if (!this.drag) {
      // A browser may drop the click of a tap that follows a drag closely, so make sure of it.
      const el = (e.target as Element).closest<HTMLElement>(this.o.items);
      if (!cancelled && el && performance.now() - this.droppedAt < 700) this.late = window.setTimeout(() => el.click(), 60);
      return;
    }
    this.drag = false; this.droppedAt = performance.now();
    window.setTimeout(() => { this.eat = false; }, 0);
    const a = this.trail[0], b = this.trail[this.trail.length - 1], still = cancelled || e.timeStamp - b[0] > 90;
    const v = still ? 0 : clamp(((b[1] - a[1]) / Math.max(8, b[0] - a[0])) * 1000, -2600, 2600);
    const was = this.current(), i = cancelled ? was : this.nearest(this.c + v * 0.1);
    if (i < 0) { this.i = -1; wake(this); return; }
    this.go(i, { v });
    if (i !== was) { this.items[i].click(); this.items[i].scrollIntoView({ block: 'nearest', inline: 'nearest' }); }
  }

  /** The click that ends a drag opens nothing; any other click sends the marker off at once. */
  private click(e: MouseEvent) {
    clearTimeout(this.late);
    if (this.eat && e.detail) { e.preventDefault(); e.stopPropagation(); this.eat = false; return; }
    if (e.button || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
    const i = this.items.indexOf((e.target as Element).closest<HTMLElement>(this.o.items)!);
    if (i >= 0 && i !== this.i) this.go(i, { instant: byKeys });
  }

  step(dt: number) {
    if (!this.at.length) return false;
    let on: boolean;
    if (this.drag) {
      if (!this.held) this.off *= Math.exp(-dt * 16);
      let c = this.x + this.off;
      const a = this.at[0], z = this.at[this.at.length - 1];
      if (c < a.c) c = a.c - rubber(a.c - c, 90); else if (c > z.c) c = z.c + rubber(c - z.c, 90);
      const s = this.sizeAt(c), forward = c > this.before;
      for (const [edge, to, leads] of [[this.low, c - s / 2, !forward], [this.high, c + s / 2, forward]] as const) {
        if (leads) { edge.v = (to - edge.x) / Math.max(dt, 0.008); edge.x = edge.to = to; } else { edge.to = to; edge.r = 0.16; edge.z = 1; edge.step(dt); }
      }
      this.before = c; on = true;
    } else {
      const a = this.low.step(dt), b = this.high.step(dt);
      on = a || b;
    }
    if (this.grow.to !== this.grow.x) { on = true; this.grow.step(dt); if (Math.abs(this.grow.to - this.grow.x) < 0.01) this.grow.set(this.grow.to); }
    const show = this.i >= 0 || this.drag ? 1 : 0;
    if (this.shown !== show) { this.shown = clamp(this.shown + (show ? 1 : -1) * dt * 7, 0, 1); on = true; }
    this.draw();
    return on;
  }

  private sizeAt(c: number) {
    const k = this.at.findIndex((a) => a.c > c);
    if (k <= 0) return this.at[k ? this.at.length - 1 : 0].s;
    const a = this.at[k - 1], b = this.at[k];
    return a.s + (b.s - a.s) * ((c - a.c) / (b.c - a.c));
  }

  private draw() {
    if (!this.at.length) return;
    const i = this.nearest(this.c);
    if (i !== this.near && (this.i >= 0 || this.drag)) {
      this.near = i;
      if (this.drag || i === this.i) this.play(i);
      if (this.drag) {
        const to = this.items[i].getAttribute('href');
        if (to) prefetch(to.split('?')[0]);
        if (this.o.buzz) { try { navigator.vibrate?.(7); } catch { /* not allowed here */ } }
      }
    }
    this.items.forEach((el, k) => { if (el.hasAttribute('data-here') !== (k === this.i)) el.toggleAttribute('data-here', k === this.i); });
    const a = this.at[i], speed = Math.abs(this.low.v + this.high.v) / 2;
    const e = this.o.swell * this.grow.x - Math.min(3, speed / 700), lo = this.low.x - e, hi = this.high.x + e;
    const [l, t, r, b] = this.o.axis === 'y' ? [a.o, lo, a.o + a.os, hi] : [lo, a.o - e, hi, a.o + a.os + e];
    const rad = (Math.min(r - l, b - t) / 2) * (this.o.round ?? 1), { w, h, ex, ey } = this.box;
    this.layer.style.opacity = String(this.shown);
    this.layer.style.clipPath = `inset(${t}px ${w - r}px ${h - b}px ${l}px round ${rad}px)`;
    if (this.o.glass) {
      const [x1, x2, y1, y2] = [l + ex, r + ex, t + ey, b + ey], arc = `A${rad} ${rad} 0 0 1 `;
      this.row.style.clipPath = this.shown < 0.02 ? '' : `path(evenodd, "M-20 -20H${w + 20}V${h + 20}H-20Z M${x1 + rad} ${y1}H${x2 - rad}${arc}${x2 - rad} ${y2}H${x1 + rad}${arc}${x1 + rad} ${y1}Z")`;
    }
  }
}
