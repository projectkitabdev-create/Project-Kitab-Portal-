/* Kipo on the donation page: the portal's approved animation sheets, six pictures to a row. */
export type Face = 'idle' | 'hello' | 'listening' | 'answering' | 'happy' | 'celebrate' | 'thanks' | 'sorry';
const MOVES: Record<Face, [number, number]> = { idle: [42, 3], hello: [24, 1.6], listening: [36, 2.4], answering: [24, 1.6], happy: [18, 1], celebrate: [18, 1.2], thanks: [30, 2], sorry: [42, 2.8] };
const calm = matchMedia('(prefers-reduced-motion: reduce)');
let frame = 0, back: ReturnType<typeof setTimeout> | undefined, face: Face | null = null;

/** Plays a reaction on the `.kipo` inside `root`; `then` is what he goes back to. */
export function show(root: HTMLElement, next: Face, then?: Face): void {
  const el = root.querySelector<HTMLElement>('.kipo');
  if (!el) return;
  face = next; cancelAnimationFrame(frame); clearTimeout(back);
  if (then) back = setTimeout(() => show(root, then), MOVES[next][1] * 2000);
  const still = `url(/kipo/still-${next}.webp)`;
  if (calm.matches) { el.style.backgroundImage = still; return; }
  if (!el.style.backgroundImage) el.style.backgroundImage = still;
  const sheet = new Image();
  sheet.src = `/kipo/${next}.webp`;
  sheet.decode().then(() => {
    if (face !== next || !el.isConnected) return;
    const [n, secs] = MOVES[next], rows = Math.ceil(n / 6);
    const h = el.clientHeight, w = h * (sheet.naturalWidth / 6) / (sheet.naturalHeight / rows);
    el.style.cssText = `width:${w}px;background-image:url(${sheet.src});background-size:${w * 6}px ${h * rows}px`;
    const began = performance.now();
    const step = (now: number) => {
      if (face !== next || !el.isConnected) return;
      const i = Math.floor(Math.max(0, now - began) / 1000 / secs * n) % n;
      el.style.backgroundPosition = `${-(i % 6) * w}px ${-Math.floor(i / 6) * h}px`;
      frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
  }).catch(() => { el.style.backgroundImage = still; });
}
