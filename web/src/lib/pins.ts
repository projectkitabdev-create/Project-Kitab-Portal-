import { useCallback, useEffect, useState } from 'react';
import { useSession } from './session';

/** Pages pinned to the rail, kept on this device for this member. At most five. */
export const MAX_PINS = 5;
const key = (memberId: string) => `pk-pins:${memberId}`;

function read(memberId: string): string[] | null {
  try { const v = JSON.parse(localStorage.getItem(key(memberId)) ?? 'null'); return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : null; }
  catch { return null; }
}

/** Pages folded into others (12 Dec 2026): a pin to the old address follows the page. */
const MOVED: Record<string, string> = { '/operations': '/dashboard', '/management': '/workspace', '/guide': '/manual', '/contribution': '/volunteering' };

/** The member's pins, or `defaults` until they pin or unpin something. */
export function usePins(defaults: string[]): { pins: string[]; toggle: (to: string) => void } {
  const { state } = useSession();
  const memberId = state.status === 'ready' ? state.profile.member.memberId : '';
  const [saved, setSaved] = useState<string[] | null>(() => (memberId ? read(memberId) : null));
  useEffect(() => {
    setSaved(memberId ? read(memberId) : null);
    const onStorage = (e: StorageEvent) => { if (e.key === key(memberId)) setSaved(read(memberId)); };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [memberId]);
  const pins = (saved ?? defaults).map((p) => MOVED[p] ?? p);
  const toggle = useCallback((to: string) => {
    const next = pins.includes(to) ? pins.filter((p) => p !== to) : [...pins, to].slice(-MAX_PINS);
    setSaved(next);
    try { localStorage.setItem(key(memberId), JSON.stringify(next)); } catch { /* private mode */ }
  }, [pins, memberId]);
  return { pins, toggle };
}
