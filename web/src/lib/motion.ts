/**
 * Project Kitab motion system. One small module, no dependencies.
 *
 * - Press: anticipation (a squash on pointer-down) and a spring back on release. Buttons and
 *   cards only: navigation links and task rows are used too often to animate.
 * - Pending: if a pressed button is still busy after 400ms (Doherty threshold), it shows
 *   a progress state; faster responses never flash a spinner.
 * - Celebrate: a finished action earns a "date stamp" slip that flies on an arc from
 *   where the person tapped, lands with a squash, and is stamped (exaggeration, peak-end);
 *   a few gold flecks burst from the tap point (secondary action). Repeated successes
 *   within 8 seconds get a quiet slip only (frequency of use).
 * - Coin (Geometry Box): handing work in on a page with a week tray drops a gold coin into the
 *   next socket instead (coinToTray), and the rows close the gap once (closeGap). The page then
 *   tells Notice it celebrates itself, so the slip never plays as well.
 * - Rubber band: the drawer stretches with resistance past its edge, then springs back.
 *
 * Everything respects prefers-reduced-motion: movement is dropped, meaning is kept.
 */

import { sounds } from './sound';

const SPRING = 'linear(0, 0.009, 0.035 2.1%, 0.141, 0.281 6.7%, 0.723 12.9%, 0.938 16.7%, 1.017, 1.077, 1.121, 1.149 24.3%, 1.159, 1.163, 1.161, 1.154 29.9%, 1.129 32.8%, 1.051 39.6%, 1.017 43.1%, 0.991, 0.977 51%, 0.974 53.8%, 0.975 57.1%, 0.997 69.8%, 1.003 76.9%, 1)';
const EASE_OUT = 'cubic-bezier(0.22, 1, 0.36, 1)';
const EASE_IN = 'cubic-bezier(0.55, 0, 1, 0.45)';
const EASE_IN_OUT = 'cubic-bezier(0.65, 0, 0.35, 1)';

export function reducedMotion(): boolean {
  return typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/** Springs need CSS linear(); older browsers fall back to a plain ease-out. */
const springEasing = (() => {
  try { return typeof CSS !== 'undefined' && CSS.supports('transition-timing-function', SPRING) ? SPRING : EASE_OUT; }
  catch { return EASE_OUT; }
})();

/** Where the person last pressed, so feedback can grow out of that point. */
const lastPointer = { x: 0, y: 0, at: 0 };

let installed = false;
export function installMotion(): void {
  if (installed || typeof document === 'undefined') return;
  installed = true;
  document.addEventListener('pointerdown', onPointerDown, { passive: true });
  document.addEventListener('click', onClickCapture, true);
}

// --------------------------------------------------------------------------- press

const PRESSABLE = '.btn, .press';

function onPointerDown(e: PointerEvent) {
  lastPointer.x = e.clientX; lastPointer.y = e.clientY; lastPointer.at = performance.now();
  if (e.button !== 0) return;
  const el = (e.target as Element | null)?.closest<HTMLElement>(PRESSABLE);
  if (!el || el.matches(':disabled, [aria-disabled="true"]')) return;

  const r = el.getBoundingClientRect();
  const x = e.clientX - r.left; const y = e.clientY - r.top;
  el.style.setProperty('--px', `${x}px`);
  el.style.setProperty('--py', `${y}px`);
  el.classList.add('is-pressed');

  let done = false;
  const finish = () => {
    if (done) return;
    done = true;
    el.removeEventListener('pointerup', finish);
    el.removeEventListener('pointercancel', finish);
    el.removeEventListener('pointerleave', finish);
    el.classList.remove('is-pressed');
  };
  el.addEventListener('pointerup', finish);
  el.addEventListener('pointercancel', finish);
  el.addEventListener('pointerleave', finish);
}

// --------------------------------------------------------------------------- pending (Doherty)

function onClickCapture(e: MouseEvent) {
  const btn = (e.target as Element | null)?.closest<HTMLButtonElement>('button.btn');
  if (!btn) return;
  // Actions disable their button while they run. If that happens, mark it pending;
  // CSS only reveals the progress state if it is still pending after 400ms.
  setTimeout(() => {
    if (!btn.disabled) return;
    btn.classList.add('is-pending');
    const watch = new MutationObserver(() => {
      if (!btn.disabled) { btn.classList.remove('is-pending'); watch.disconnect(); }
    });
    watch.observe(btn, { attributes: true, attributeFilter: ['disabled'] });
    setTimeout(() => { btn.classList.remove('is-pending'); watch.disconnect(); }, 30000);
  }, 0);
}

// --------------------------------------------------------------------------- celebrate

let layer: HTMLDivElement | null = null;
let lastStamp = -Infinity;
let currentToast: HTMLElement | null = null;

function fxLayer(): HTMLDivElement {
  if (layer && document.body.contains(layer)) return layer;
  layer = document.createElement('div');
  layer.className = 'fx-layer';
  layer.setAttribute('aria-hidden', 'true');   // the page's own live region announces the outcome
  document.body.appendChild(layer);
  return layer;
}

function origin() {
  const fresh = performance.now() - lastPointer.at < 2500 && lastPointer.at > 0;
  return fresh ? { x: lastPointer.x, y: lastPointer.y, fresh } : { x: window.innerWidth / 2, y: window.innerHeight, fresh };
}

/** Confirms a completed action. Visual only; screen readers hear the page's Notice. */
export function celebrate(text: string): void {
  if (typeof document === 'undefined') return;
  const now = performance.now();
  const big = !reducedMotion() && now - lastStamp > 8000;
  if (big) lastStamp = now;
  const from = origin();
  showSlip(text, from, big);
  if (big && from.fresh) burst(from.x, from.y);
}

function showSlip(text: string, from: { x: number; y: number }, stamped: boolean) {
  // The previous slip fades out instead of blinking away.
  const prev = currentToast;
  if (prev?.isConnected) {
    prev.style.pointerEvents = 'none';
    prev.animate([{ opacity: 1 }, { opacity: 0 }], { duration: reducedMotion() ? 1 : 120, easing: EASE_OUT, fill: 'forwards' })
      .finished.then(() => prev.remove()).catch(() => prev.remove());
  }
  const host = fxLayer();
  const flyX = document.createElement('div');
  flyX.className = 'fx-toast';
  const flyY = document.createElement('div');
  const slip = document.createElement('div');
  slip.className = 'fx-slip';
  const stamp = document.createElement('span');
  stamp.className = 'fx-stamp';
  stamp.innerHTML = '<svg viewBox="0 0 40 40" width="40" height="40"><circle cx="20" cy="20" r="17" fill="none" stroke="currentColor" stroke-width="2.5"/><circle cx="20" cy="20" r="13" fill="none" stroke="currentColor" stroke-width="1" stroke-dasharray="2 2.6"/><path d="M13 20.5l4.6 4.6L27.5 15" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const ink = document.createElement('span');
  ink.className = 'fx-ink';
  stamp.appendChild(ink);
  const label = document.createElement('span');
  label.className = 'fx-text';
  label.textContent = text;
  slip.append(stamp, label);
  flyY.appendChild(slip);
  flyX.appendChild(flyY);
  host.appendChild(flyX);
  currentToast = flyX;

  const leave = () => {
    if (!flyX.isConnected) return;
    const a = flyX.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(12px) scale(0.96)' }],
      { duration: reducedMotion() ? 1 : 180, easing: EASE_OUT, fill: 'forwards' });
    a.finished.then(() => flyX.remove()).catch(() => flyX.remove());
  };
  let timer = window.setTimeout(leave, stamped ? 3600 : 2600);

  // Drag down to dismiss; drag up rubber-bands.
  slip.addEventListener('pointerdown', (e) => {
    window.clearTimeout(timer);
    slip.setPointerCapture(e.pointerId);
    const startY = e.clientY;
    let dy = 0;
    const move = (ev: PointerEvent) => {
      dy = ev.clientY - startY;
      slip.style.transform = `translateY(${dy > 0 ? dy : rubber(dy, 120)}px)`;
    };
    const up = () => {
      slip.removeEventListener('pointermove', move);
      slip.removeEventListener('pointerup', up);
      slip.removeEventListener('pointercancel', up);
      slip.style.transform = '';
      if (dy > 40 || Math.abs(dy) < 4) { leave(); return; }   // a tap or a downward flick dismisses
      slip.animate([{ transform: `translateY(${rubber(dy, 120)}px)` }, { transform: 'none' }], { duration: 300, easing: springEasing });
      timer = window.setTimeout(leave, 2400);
    };
    slip.addEventListener('pointermove', move);
    slip.addEventListener('pointerup', up);
    slip.addEventListener('pointercancel', up);
  });

  if (reducedMotion()) {
    flyX.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 120 });
    return;
  }

  // Flight on an arc: horizontal and vertical travel use different easing curves.
  const r = slip.getBoundingClientRect();
  const dx = from.x - (r.left + r.width / 2);
  const dy = from.y - (r.top + r.height / 2);
  const FLIGHT = 260;
  flyX.animate([{ transform: `translateX(${dx}px)` }, { transform: 'translateX(0)' }], { duration: FLIGHT, easing: EASE_OUT });
  flyY.animate([{ transform: `translateY(${dy}px)` }, { transform: 'translateY(0)' }], { duration: FLIGHT, easing: EASE_IN_OUT });
  // Stretch in motion, squash on landing, settle (follow-through).
  slip.animate([
    { transform: 'scale(0.35, 0.35)', opacity: 0 },
    { transform: 'scale(0.9, 1.08)', opacity: 1, offset: 0.55 },
    { transform: 'scale(1.06, 0.9)', offset: 0.78 },
    { transform: 'scale(0.98, 1.02)', offset: 0.9 },
    { transform: 'scale(1, 1)' }
  ], { duration: FLIGHT + 120, easing: EASE_OUT });

  if (!stamped) { stamp.classList.add('is-quiet'); return; }
  // The stamp: lift (anticipation), slam (exaggerated squash), rebound, rest at an angle.
  const STAMP_AT = FLIGHT + 40;
  stamp.animate([
    { transform: 'scale(2.3) rotate(-30deg)', opacity: 0 },
    { transform: 'scale(2.6) rotate(-32deg)', opacity: 1, offset: 0.3 },
    { transform: 'scale(0.82, 0.78) rotate(-9deg)', offset: 0.7 },
    { transform: 'scale(1.08) rotate(-13deg)', offset: 0.86 },
    { transform: 'scale(1) rotate(-12deg)', opacity: 1 }
  ], { duration: 280, delay: STAMP_AT, easing: EASE_IN, fill: 'backwards' });
  // The slip dips under the impact; the ink ring keeps spreading a beat later.
  slip.animate([{ transform: 'none' }, { transform: 'translateY(2px) scale(1.015, 0.97)' }, { transform: 'none' }],
    { duration: 180, delay: STAMP_AT + 190, easing: EASE_OUT });
  ink.animate([{ transform: 'scale(1)', opacity: 0.55 }, { transform: 'scale(1.9)', opacity: 0 }],
    { duration: 280, delay: STAMP_AT + 200, easing: EASE_OUT, fill: 'backwards' });
}

function burst(x: number, y: number) {
  const host = fxLayer();
  const count = 7;
  for (let i = 0; i < count; i++) {
    const p = document.createElement('span');
    p.className = 'fx-fleck';
    p.style.left = `${x}px`;
    p.style.top = `${y}px`;
    host.appendChild(p);
    const angle = (-90 + (i - (count - 1) / 2) * 24 + (Math.random() * 10 - 5)) * (Math.PI / 180);
    const dist = 34 + Math.random() * 26;
    const dx = Math.cos(angle) * dist; const dy = Math.sin(angle) * dist;
    // A short parabola: up and out, then gravity takes it.
    p.animate([
      { transform: 'translate(-50%, -50%) scale(1)', opacity: 1 },
      { transform: `translate(calc(-50% + ${dx * 0.7}px), calc(-50% + ${dy * 0.9}px)) scale(1)`, opacity: 1, offset: 0.55 },
      { transform: `translate(calc(-50% + ${dx}px), calc(-50% + ${dy * 0.6 + 18}px)) scale(0.4)`, opacity: 0 }
    ], { duration: 300, easing: EASE_OUT, fill: 'forwards' }).finished.then(() => p.remove()).catch(() => p.remove());
  }
}

/** Exaggerated "no": a quick, decaying shake. */
export function shake(el: Element | null): void {
  if (!el || reducedMotion()) return;
  (el as HTMLElement).animate([
    { transform: 'translateX(0)' }, { transform: 'translateX(-10px)' }, { transform: 'translateX(9px)' },
    { transform: 'translateX(-6px)' }, { transform: 'translateX(3px)' }, { transform: 'translateX(0)' }
  ], { duration: 280, easing: EASE_OUT });
}

// --------------------------------------------------------------------------- rubber band

/** Resistance curve: the further past the edge, the less it moves (never more than `limit`). */
export function rubber(distance: number, limit: number): number {
  const d = Math.abs(distance);
  return Math.sign(distance) * (1 - 1 / ((d * 0.55) / limit + 1)) * limit;
}

/** Spring an element back to rest after a rubber-band pull. */
export function springBack(el: HTMLElement, fromTransform: string): void {
  el.style.transform = '';
  if (reducedMotion()) return;
  el.animate([{ transform: fromTransform }, { transform: 'none' }], { duration: 300, easing: springEasing });
}

// --------------------------------------------------------------------------- coin (Geometry Box)

const COIN_EASE_OUT = 'cubic-bezier(0.23, 1, 0.32, 1)';
const COIN_X = 'cubic-bezier(0.33, 0, 0.3, 1)';
const ROWS_EASE = 'cubic-bezier(0.77, 0, 0.175, 1)';
const PRESS_MS = 110;
const GHOST_MS = 200;
const FLIGHT_MS = 480;
const FADE_MS = 240;
const CHECK_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.2 4.2L19 7" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';
let lastCoin = -Infinity;

/** Resolves a design token (for example --well) on an element, for Web Animations keyframes. */
function token(el: Element, name: string): string {
  return getComputedStyle(el).getPropertyValue(name).trim();
}

/** True when the whole element is inside the window: where a coin can be seen to land. */
export function onScreen(el: Element | null): el is HTMLElement {
  if (!el || !el.isConnected) return false;
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0 && r.top >= 0 && r.left >= 0 && r.bottom <= window.innerHeight && r.right <= window.innerWidth;
}

const settle = (a: Animation) => a.finished.then(() => undefined, () => undefined);
const wait = (ms: number) => new Promise<void>((res) => window.setTimeout(res, ms));

/**
 * The coin moment (DESIGN.md, Components › Coin). `source` (the tile or focus lid that was handed
 * in) presses in, a ghost of it drops away, and a gold coin arcs into `socket`, the next empty
 * socket of the week tray, where a disc lands with a squash, a ring and the `drop` sound.
 *
 * Everything moves in the fx layer outside React, so a re-render cannot cut it short. The page
 * should reload its data only after the Promise resolves, so the grid does not jump under the
 * animation. The Promise resolves with `release()`: call it once the reload has rendered the real
 * disc (and removed the tile). It removes the stand-in disc and shows the source again if it is
 * still there (for example when the reload failed). It also runs by itself after 8 seconds.
 *
 * Under reduced motion, or when the socket is missing or off screen, there is no press, flight
 * or sound: the disc just fades in (about 240ms). A second coin within 8 seconds is silent.
 */
export function coinToTray(source: HTMLElement | null, socket: HTMLElement | null): Promise<() => void> {
  const noop = () => undefined;
  if (typeof document === 'undefined') return Promise.resolve(noop);
  const host = fxLayer();
  const now = performance.now();
  const loud = now - lastCoin > 8000;
  lastCoin = now;
  const reduce = reducedMotion();
  const fly = !reduce && !!source?.isConnected && onScreen(socket);

  const made: Element[] = [];
  let hidden: HTMLElement | null = null;
  let released = false;
  const release = () => {
    if (released) return;
    released = true;
    made.forEach((el) => el.remove());
    if (hidden) hidden.style.visibility = '';
  };
  window.setTimeout(release, 8000);

  /** A stand-in disc over the socket until the page renders the real one. */
  const standIn = (): { disc: HTMLElement; ring: HTMLElement } | null => {
    if (!onScreen(socket)) return null;
    const r = socket.getBoundingClientRect();
    const box = document.createElement('div');
    box.className = 'coin-ghost';
    Object.assign(box.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` });
    const disc = document.createElement('span');
    disc.className = 'disc';
    disc.innerHTML = CHECK_SVG;
    const ring = document.createElement('span');
    ring.className = 'disc-ring';
    box.append(disc, ring);
    host.appendChild(box);
    made.push(box);
    return { disc, ring };
  };

  if (!fly) {
    const landed = standIn();
    if (!landed) return wait(FADE_MS).then(() => release);
    return settle(landed.disc.animate([{ opacity: 0 }, { opacity: 1 }], { duration: FADE_MS, easing: 'ease' })).then(() => release);
  }

  const src = source as HTMLElement;
  const raise = token(src, '--raise-sm') || 'none';
  const well = token(src, '--well') || 'none';
  const press = src.animate(
    [{ transform: 'none', boxShadow: raise }, { transform: 'translateY(1px)', boxShadow: well }],
    { duration: PRESS_MS, easing: COIN_EASE_OUT, fill: 'forwards' }
  );

  return settle(press).then(() => {
    // The coin leaves from the source's button (or due slip), else from its middle.
    const r = src.getBoundingClientRect();
    const from = (src.querySelector('.btn-primary, .slip') ?? src).getBoundingClientRect();
    const fx0 = from.left + from.width / 2; const fy0 = from.top + from.height / 2;

    // The ghost: a copy of the source drops away while the real one is hidden.
    const ghost = src.cloneNode(true) as HTMLElement;
    ghost.removeAttribute('id');
    ghost.querySelectorAll('[id]').forEach((e) => e.removeAttribute('id'));
    ghost.classList.add('coin-ghost');
    ghost.setAttribute('aria-hidden', 'true');
    ghost.setAttribute('inert', '');
    Object.assign(ghost.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px`, transform: 'translateY(1px)', boxShadow: well });
    host.appendChild(ghost);
    made.push(ghost);
    press.cancel();
    hidden = src;
    src.style.visibility = 'hidden';
    settle(ghost.animate(
      [{ opacity: 1, transform: 'translateY(1px)' }, { opacity: 0, transform: 'translateY(8px) scale(0.97)' }],
      { duration: GHOST_MS, easing: COIN_EASE_OUT, fill: 'forwards' }
    )).then(() => ghost.remove());

    // The coin: X and Y travel on different curves, which makes the arc; it spins as it flies.
    const s = (socket as HTMLElement).getBoundingClientRect();
    const dx = s.left + s.width / 2 - fx0; const dy = s.top + s.height / 2 - fy0;
    const lift = Math.min(110, 50 + Math.abs(dx) * 0.12);
    const ox = document.createElement('div');
    Object.assign(ox.style, { position: 'fixed', left: `${fx0}px`, top: `${fy0}px`, width: '0', height: '0' });
    const oy = document.createElement('div');
    Object.assign(oy.style, { position: 'absolute', left: '0', top: '0', width: '0', height: '0' });
    const coin = document.createElement('div');
    coin.className = 'coin-token';
    coin.innerHTML = CHECK_SVG;
    oy.appendChild(coin); ox.appendChild(oy); host.appendChild(ox);
    made.push(ox);
    ox.animate([{ transform: 'translateX(0)' }, { transform: `translateX(${dx}px)` }], { duration: FLIGHT_MS, easing: COIN_X, fill: 'forwards' });
    oy.animate([
      { transform: 'translateY(0)', easing: COIN_EASE_OUT },
      { transform: `translateY(${Math.min(0, dy) - lift}px)`, offset: 0.42, easing: 'cubic-bezier(0.5, 0, 0.9, 0.5)' },
      { transform: `translateY(${dy}px)` }
    ], { duration: FLIGHT_MS, fill: 'forwards' });
    coin.animate([
      { transform: 'scale(0.8) rotate(0deg)', opacity: 0 },
      { transform: 'scale(1.15) rotate(-80deg)', opacity: 1, offset: 0.2 },
      { transform: 'scale(1) rotate(-220deg)', opacity: 1 }
    ], { duration: FLIGHT_MS, easing: 'ease-out', fill: 'forwards' });

    return wait(FLIGHT_MS).then(() => {
      ox.remove();
      if (loud) sounds.drop();
      const landed = standIn();
      if (!landed) return release;
      landed.ring.animate([{ opacity: 0.9, transform: 'scale(1)' }, { opacity: 0, transform: 'scale(1.5)' }], { duration: 360, easing: COIN_EASE_OUT });
      return settle(landed.disc.animate(
        [{ transform: 'scale(1.25)' }, { transform: 'scale(0.92)', offset: 0.55 }, { transform: 'none' }],
        { duration: 220, easing: COIN_EASE_OUT }
      )).then(() => release);
    });
  });
}

/** Where each row is now, keyed by its data-flip value: take it before the list changes. */
export function snapshotRows(root: ParentNode | null): Map<string, number> {
  const at = new Map<string, number>();
  root?.querySelectorAll<HTMLElement>('[data-flip]').forEach((el) => at.set(el.dataset.flip!, el.getBoundingClientRect().top));
  return at;
}

/**
 * The one list motion (DESIGN.md, Motion): after a coin, the rows close the gap with FLIP, at
 * most once per hand-in. Call it after the list has re-rendered, with the snapshot taken before.
 * Under reduced motion the rows simply take their new places.
 */
export function closeGap(root: ParentNode | null, before: Map<string, number>): void {
  if (!root || reducedMotion()) return;
  root.querySelectorAll<HTMLElement>('[data-flip]').forEach((el) => {
    const top = before.get(el.dataset.flip!);
    if (top == null) return;
    const dy = top - el.getBoundingClientRect().top;
    if (Math.abs(dy) < 1) return;
    el.animate([{ transform: `translateY(${dy}px)` }, { transform: 'none' }], { duration: 280, easing: ROWS_EASE });
  });
}
