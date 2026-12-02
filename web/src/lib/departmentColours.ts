import type { Department } from './useDepartments';

/**
 * Each department owns one colour, used only on that department's own work
 * (its rows on Home, and later its workspace, task cards and shelf books).
 *
 * Interim rule until the owner decides how colours are chosen (README §5, D9): colours are
 * handed out from a fixed six-colour palette (tokens.css --dept-1..6) in alphabetical order
 * of department name, so the same department always gets the same colour on every screen.
 * With more than six departments the palette repeats.
 */
const PALETTE = ['var(--dept-1)', 'var(--dept-2)', 'var(--dept-3)', 'var(--dept-4)', 'var(--dept-5)', 'var(--dept-6)'];

export function departmentColour(byId: Record<string, Department>, id: string | null | undefined): string {
  if (!id) return 'var(--kitab-mist)';
  const ordered = Object.values(byId).sort((a, b) => a.name.localeCompare(b.name) || a.department_id.localeCompare(b.department_id));
  const index = ordered.findIndex((d) => d.department_id === id);
  return index < 0 ? 'var(--kitab-mist)' : PALETTE[index % PALETTE.length];
}
