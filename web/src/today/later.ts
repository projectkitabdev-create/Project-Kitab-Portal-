import { useState } from 'react';

const KEY = 'pk-later';
const read = (day: string): string[] => { try { const x = JSON.parse(localStorage.getItem(KEY) ?? 'null'); return x?.day === day && Array.isArray(x.keys) ? x.keys : []; } catch { return []; } };

/** "Do this later": kept on this device, for today only. */
export function useLater(day: string) {
  const [kept, setKept] = useState(() => ({ day, keys: read(day) }));
  const keys = kept.day === day ? kept.keys : [];
  return {
    /** 0 when not put off; then 1, 2, 3 in the order they were. */
    at: (key: string) => keys.indexOf(key) + 1,
    has: (key: string) => keys.includes(key),
    add: (key: string) => { const next = [...keys.filter((k) => k !== key), key]; setKept({ day, keys: next }); try { localStorage.setItem(KEY, JSON.stringify({ day, keys: next })); } catch { /* private mode */ } }
  };
}
