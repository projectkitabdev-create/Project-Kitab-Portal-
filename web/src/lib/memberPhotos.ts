import { useEffect, useState } from 'react';
import { supabase } from './supabase';

/* Profile photos shown to everyone (migration 7400), for avatars in Messages. A member's own photo
   also comes back to them, whatever its setting; nobody else gets an "only me" photo. Links are
   short-lived, so they are kept for 50 minutes and then fetched again. */

const TTL = 50 * 60_000;
const cache = new Map<string, { url: string | null; at: number }>();
const pending = new Map<string, Promise<void>>();

async function fetchPhotos(ids: string[]): Promise<void> {
  const { data } = await supabase.from('member_cards').select('member_id, photo_path').in('member_id', ids).not('photo_path', 'is', null);
  const rows = (Array.isArray(data) ? data : []) as { member_id: string; photo_path: string }[];
  const urls: Record<string, string> = {};
  if (rows.length) {
    const { data: signed } = await supabase.storage.from('member-photos').createSignedUrls(rows.map((r) => r.photo_path), 3600);
    (signed ?? []).forEach((s, i) => { if (s.signedUrl) urls[rows[i].member_id] = s.signedUrl; });
  }
  const now = Date.now();
  for (const id of ids) cache.set(id, { url: urls[id] ?? null, at: now });
}

/** Photo links for these members, by member ID. Members without a shared photo are left out. */
export function useMemberPhotos(ids: string[]): Record<string, string> {
  const key = [...new Set(ids.filter((id) => id && id !== 'all'))].sort().join(',');
  const [photos, setPhotos] = useState<Record<string, string>>({});
  useEffect(() => {
    if (!key) return;
    let live = true;
    const wanted = key.split(',');
    const read = () => {
      const out: Record<string, string> = {};
      for (const id of wanted) { const c = cache.get(id); if (c?.url) out[id] = c.url; }
      return out;
    };
    setPhotos(read());
    const stale = wanted.filter((id) => { const c = cache.get(id); return (!c || Date.now() - c.at > TTL) && !pending.has(id); });
    const waits = wanted.map((id) => pending.get(id)).filter(Boolean) as Promise<void>[];
    if (stale.length) {
      const p = fetchPhotos(stale).catch(() => undefined).finally(() => stale.forEach((id) => pending.delete(id)));
      stale.forEach((id) => pending.set(id, p));
      waits.push(p);
    }
    if (waits.length) void Promise.all(waits).then(() => { if (live) setPhotos(read()); });
    return () => { live = false; };
  }, [key]);
  return photos;
}
