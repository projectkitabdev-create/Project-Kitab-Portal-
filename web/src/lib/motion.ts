/**
 * Project Kitab motion system. One small module, no dependencies.
 *
 * - Press: anticipation (a squash on pointer-down) and a spring back on release.
 * - Ripple: grows from the exact point that was pressed (origin awareness). If the
 *   person slides off before releasing, it runs backwards (interruptible: they changed
 *   their mind, and the browser cancels the click too).
 * - Pending: if a pressed button is still busy after 400ms (Doherty threshold), it shows
 *   a progress state; faster responses never flash a spinner.
 * - Celebrate: a finished action earns a "date stamp" slip that flies on an arc from
 *   where the person tapped, lands with a squash, and is stamped (exaggeration, peak-end);
 *   a few gold flecks burst from the tap point (secondary action). Repeated successes
 *   within 8 seconds get a quiet slip only (frequency of use).
 * - Rubber band: pull past an edge and it stretches with resistance, then springs back.
 *
 * Everything respects prefers-reduced-motion: movement is dropped, meaning is kept.
 */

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

// --------------------------------------------------------------------------- press + ripple

const PRESSABLE = '.btn, .nav-link, .press';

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

  // Frequently used navigation gets the squash only, no ripple.
  const ripple = el.classList.contains('btn') && !reducedMotion() ? spawnRipple(el, x, y, r) : null;

  let done = false;
  const finish = (ev: Event) => {
    if (done) return;
    done = true;
    el.removeEventListener('pointerup', finish);
    el.removeEventListener('pointercancel', finish);
    el.removeEventListener('pointerleave', finish);
    el.classList.remove('is-pressed');
    if (!ripple) return;
    if (ev.type === 'pointerup') {
      ripple.anim.finished.then(() => ripple.node.animate([{ opacity: 0.32 }, { opacity: 0 }], { duration: 200, easing: EASE_OUT })
        .finished.then(() => ripple.node.remove())).catch(() => ripple.node.remove());
    } else {
      // Changed their mind: the ripple retracts into the finger.
      ripple.anim.reverse();
      ripple.anim.finished.then(() => ripple.node.remove()).catch(() => ripple.node.remove());
    }
  };
  el.addEventListener('pointerup', finish);
  el.addEventListener('pointercancel', finish);
  el.addEventListener('pointerleave', finish);
}

function spawnRipple(el: HTMLElement, x: number, y: number, r: DOMRect) {
  const size = 2 * Math.hypot(Math.max(x, r.width - x), Math.max(y, r.height - y));
  const node = document.createElement('span');
  node.className = 'ripple';
  node.setAttribute('aria-hidden', 'true');
  node.style.width = node.style.height = `${size}px`;
  node.style.left = `${x - size / 2}px`;
  node.style.top = `${y - size / 2}px`;
  el.appendChild(node);
  const anim = node.animate(
    [{ transform: 'scale(0)', opacity: 0.32 }, { transform: 'scale(1)', opacity: 0.32 }],
    { duration: 280, easing: EASE_OUT, fill: 'forwards' }
  );
  return { node, anim };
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
  currentToast?.remove();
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
      { duration: reducedMotion() ? 1 : 200, easing: EASE_IN, fill: 'forwards' });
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

/**
 * Touch: pulling the page past its top or bottom stretches it and springs back on release.
 * Returns a cleanup function.
 */
export function installEdgeRubberBand(target: HTMLElement): () => void {
  if (reducedMotion()) return () => undefined;
  let startY = 0; let active: 'top' | 'bottom' | null = null; let offset = 0;
  const atTop = () => window.scrollY <= 0;
  const atBottom = () => window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 1;
  const start = (e: TouchEvent) => {
    if (e.touches.length !== 1) return;
    startY = e.touches[0].clientY; active = null; offset = 0;
  };
  const move = (e: TouchEvent) => {
    if (e.touches.length !== 1) return;
    const dy = e.touches[0].clientY - startY;
    if (!active) {
      if (dy > 6 && atTop()) active = 'top';
      else if (dy < -6 && atBottom()) active = 'bottom';
      else return;
      startY = e.touches[0].clientY;
      return;
    }
    const d = e.touches[0].clientY - startY;
    if ((active === 'top' && d < 0) || (active === 'bottom' && d > 0)) { offset = 0; target.style.transform = ''; return; }
    offset = rubber(d, 90);
    target.style.transform = `translateY(${offset}px)`;
  };
  const end = () => {
    if (active && offset) springBack(target, `translateY(${offset}px)`);
    active = null; offset = 0;
  };
  window.addEventListener('touchstart', start, { passive: true });
  window.addEventListener('touchmove', move, { passive: true });
  window.addEventListener('touchend', end, { passive: true });
  window.addEventListener('touchcancel', end, { passive: true });
  return () => {
    window.removeEventListener('touchstart', start);
    window.removeEventListener('touchmove', move);
    window.removeEventListener('touchend', end);
    window.removeEventListener('touchcancel', end);
  };
}
