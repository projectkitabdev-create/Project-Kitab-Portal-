import { MOVING_ICONS } from './movingIcons';

/* Plays an animated icon once (lib/movingIcons.ts) with the browser's own animations: no library, and
   nothing moves for people who ask for less motion. */
const calm = window.matchMedia('(prefers-reduced-motion: reduce)');
const fine = window.matchMedia('(hover: hover) and (pointer: fine)');
const playing = new WeakMap<Element, Animation[]>();

export function playIcon(svg: Element | null | undefined) {
  const name = (svg as SVGElement | null | undefined)?.dataset.icon;
  const moves = name && MOVING_ICONS[name]?.[1];
  if (!svg || !moves || calm.matches || playing.get(svg)?.some((a) => a.playState === 'running')) return;
  playing.set(svg, moves.flatMap(([part, frames, duration, delay, easing, iterations = 1]) => {
    const el = svg.querySelector(`[data-k="${part}"]`);
    return el ? [el.animate(frames, { duration, delay, easing, iterations, fill: 'backwards' })] : [];
  }));
}

/** Pointing at a link or button with a mouse plays its icon. Returns the clean-up. */
export function playIconsOnHover() {
  const over = (e: PointerEvent) => {
    if (e.pointerType !== 'mouse' || !fine.matches) return;
    const on = (e.target as Element).closest?.('a, button');
    if (on && !on.contains(e.relatedTarget as Node | null)) on.querySelectorAll(':scope .nav-icon[data-icon]').forEach(playIcon);
  };
  document.addEventListener('pointerover', over);
  return () => document.removeEventListener('pointerover', over);
}
