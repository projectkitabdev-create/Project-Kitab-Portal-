import { useEffect, useState } from 'react';
import { supabase } from './supabase';

export type Department = { department_id: string; name: string; division_id: string; status: string };

// The catalogue is fetched once per page load and shared by every caller. The last copy is kept
// in this browser (department names are the organisation's catalogue, not member data), so a
// return visit shows real names at once instead of raw IDs while the fetch runs.
const CACHE_KEY = 'pk-departments';
let shared: Record<string, Department> | null = null;
let pending: Promise<Record<string, Department>> | null = null;

function cached(): Record<string, Department> | null {
  if (shared) return shared;
  try { const raw = localStorage.getItem(CACHE_KEY); return raw ? (JSON.parse(raw) as Record<string, Department>) : null; } catch { return null; }
}

function load(): Promise<Record<string, Department>> {
  pending ??= Promise.resolve(supabase.from('departments').select('department_id, name, division_id, status').order('name'))
    .then(({ data, error }) => {
      if (error || !data) { pending = null; return cached() ?? {}; }
      const map: Record<string, Department> = {};
      data.forEach((d) => { map[d.department_id] = d as Department; });
      shared = map;
      try { localStorage.setItem(CACHE_KEY, JSON.stringify(map)); } catch { /* private mode */ }
      return map;
    });
  return pending;
}

/** Department names for display. RLS allows any active member to read the catalogue. */
export function useDepartments(): { byId: Record<string, Department>; loading: boolean } {
  const [byId, setById] = useState<Record<string, Department>>(() => cached() ?? {});
  const [loading, setLoading] = useState(() => !shared);
  useEffect(() => {
    // The catalogue may have arrived between this component's first render and now.
    if (shared) { setById(shared); setLoading(false); return; }
    let active = true;
    void load().then((map) => { if (active) { setById(map); setLoading(false); } });
    return () => { active = false; };
  }, []);
  return { byId, loading };
}

/** The department's name; before the catalogue arrives, its ID made readable ("content_writing" reads "Content writing"). */
export function departmentName(byId: Record<string, Department>, id: string | null | undefined): string {
  if (!id) return 'Not set';
  const name = byId[id]?.name;
  if (name) return name;
  const words = id.replace(/[_-]+/g, ' ').trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}
