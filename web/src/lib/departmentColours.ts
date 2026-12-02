import type { Department } from './useDepartments';

/**
 * Each department owns one colour, used only on that department's own work
 * (its rows on Home, its onboarding pages, and later its workspace, task cards and shelf books).
 *
 * D9 (decided by the owner on 2026-12-02): colours are chosen at random. The "random" pick is
 * made from the department's id (a hash), so it is different for every department yet the
 * same on every screen and every visit, needs no database column, and does not shift when
 * other departments are added or renamed. Two departments can land on the same colour, as
 * with any random pick; the palette (tokens.css --dept-1..8) keeps that rare.
 */
const PALETTE = ['var(--dept-1)', 'var(--dept-2)', 'var(--dept-3)', 'var(--dept-4)',
  'var(--dept-5)', 'var(--dept-6)', 'var(--dept-7)', 'var(--dept-8)'];

/** FNV-1a: a small, well-mixed string hash. */
function hash(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) { h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return h >>> 0;
}

export function departmentColour(_byId: Record<string, Department>, id: string | null | undefined): string {
  if (!id) return 'var(--kitab-mist)';
  return PALETTE[hash(id) % PALETTE.length];
}
