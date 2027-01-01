import { MOVING_ICONS } from '../lib/movingIcons';

/**
 * Small line icons, so each space can be found by shape as well as by name, in the current text
 * colour. Most come from the moving set (lib/movingIcons.ts) and play when you point at them or the
 * navigation marker lands on them; the rest are drawn here on the same 24px grid and stay still.
 */
const PATHS: Record<string, string> = {
  check: 'M5 12.5l4.5 4.5L19 7.5',
  contribution: 'M12 3l2.6 5.6 6 .7-4.5 4.1 1.2 6L12 16.4 6.7 19.4l1.2-6L3.4 9.3l6-.7z',
  joint: 'M3 20V11l4-3 4 3v9 M13 20V9l4-3 4 3v11 M2 20h20 M6 13h2 M16 12h2',
  operations: 'M4 17a8 8 0 0 1 16 0 M12 17l4-5',
  next: 'M5 12h13 M13 6l6 6-6 6',
  rail: 'M4 4h16v16H4z M9 4v16 M15 10l-2 2 2 2',
  expand: 'M4 4h16v16H4z M9 4v16 M13 10l2 2-2 2',
  megaphone: 'M3 10v4h4l6 4V6L7 10z M17 9a4 4 0 0 1 0 6',
  back: 'M15 5l-7 7 7 7',
  send: 'M4 12h14 M13 6l6 6-6 6',
  reply: 'M9 7l-5 5 5 5 M4 12h10a6 6 0 0 1 6 6v1',
  flag: 'M5 21V4 M5 4h11l-2 4 2 4H5',
  pin: 'M9 4h6l-1 6 3 3H7l3-3z M12 13v7',
  edit: 'M4 20h4L19 9l-4-4L4 16z M13 7l4 4',
  dots: 'M6 11a1 1 0 1 0 0 2a1 1 0 1 0 0-2z M12 11a1 1 0 1 0 0 2a1 1 0 1 0 0-2z M18 11a1 1 0 1 0 0 2a1 1 0 1 0 0-2z',
  close: 'M6 6l12 12 M18 6L6 18',
  more: 'M4 7h16 M4 12h16 M4 17h16'
};

export function NavIcon({ name }: { name: string }) {
  const moving = MOVING_ICONS[name]?.[0], d = PATHS[name];
  if (!moving && !d) return null;
  const svg = {
    className: 'nav-icon', viewBox: '0 0 24 24', width: 20, height: 20, fill: 'none', stroke: 'currentColor',
    strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true, focusable: false
  } as const;
  // The shapes are our own constants, never anything a member typed.
  return moving ? <svg {...svg} data-icon={name} dangerouslySetInnerHTML={{ __html: moving }} /> : <svg {...svg}><path d={d} /></svg>;
}
