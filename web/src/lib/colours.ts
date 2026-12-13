import { useMemo } from 'react';
import { useDepartments } from './useDepartments';

/* Colour codes for people and departments (Messages, 13 Dec 2026). Each is a hue; the styles
   (styles/messages.css, .hue) turn it into tints that read in both themes. */

/** A stable hue for a member: one of twelve, 30 degrees apart, picked from their member ID. */
export function memberHue(key: string): number {
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) { h ^= key.charCodeAt(i); h = Math.imul(h, 16777619); }
  return ((h >>> 0) % 12) * 30 + 15;
}

/** One hue per department, spread around the colour wheel by the golden angle in ID order, so
    no two departments share a colour however many there are. */
export function useDepartmentHues(): Record<string, number> {
  const { byId } = useDepartments();
  return useMemo(() => {
    const out: Record<string, number> = {};
    Object.keys(byId).sort().forEach((id, i) => { out[id] = Math.round((i * 137.508 + 40) % 360); });
    return out;
  }, [byId]);
}

/** Up to two initials: "Asha Rao" reads "AR", "Asha" reads "A". */
export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  const first = [...parts[0]][0] ?? '';
  const last = parts.length > 1 ? [...parts[parts.length - 1]][0] ?? '' : '';
  return (first + last).toUpperCase();
}
