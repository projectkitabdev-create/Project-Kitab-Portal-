import { useEffect, useState } from 'react';
import { supabase } from './supabase';

export type Department = { department_id: string; name: string; division_id: string; status: string };

/** Department names for display. RLS allows any active member to read the catalogue. */
export function useDepartments(): { byId: Record<string, Department>; loading: boolean } {
  const [byId, setById] = useState<Record<string, Department>>({});
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    let active = true;
    supabase.from('departments').select('department_id, name, division_id, status').order('name')
      .then(({ data }) => {
        if (!active) return;
        const map: Record<string, Department> = {};
        (data ?? []).forEach((d) => { map[d.department_id] = d as Department; });
        setById(map);
        setLoading(false);
      });
    return () => { active = false; };
  }, []);
  return { byId, loading };
}

export function departmentName(byId: Record<string, Department>, id: string | null | undefined): string {
  if (!id) return 'Not set';
  return byId[id]?.name ?? id;
}
