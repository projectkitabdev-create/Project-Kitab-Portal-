import { useEffect, useState } from 'react';
import { supabase } from './supabase';

/* The portal banner (migration 7200): one short announcement across every page for 24 hours. */

export type Banner = { bannerId: string; body: string; endsAt: string; postedBy: string };

const CHANGED = 'pk-banner-changed';
/** Tell every banner on the page to look again (after putting one up or taking it down). */
export const bannerChanged = () => window.dispatchEvent(new Event(CHANGED));

async function current(): Promise<Banner | null> {
  const { data, error } = await supabase.from('portal_banners').select('banner_id, body, ends_at, posted_by')
    .is('taken_down_at', null).gt('ends_at', new Date().toISOString())
    .order('starts_at', { ascending: false }).limit(1).maybeSingle();
  if (error || !data) return null;
  const r = data as { banner_id: string; body: string; ends_at: string; posted_by: string };
  return { bannerId: r.banner_id, body: r.body, endsAt: r.ends_at, postedBy: r.posted_by };
}

/** The banner showing now. Looks again every five minutes, when the tab comes back, and when
    one is put up or taken down here; it disappears on its own when its 24 hours end. */
export function useBanner(): { banner: Banner | null; loaded: boolean } {
  const [state, setState] = useState<{ banner: Banner | null; loaded: boolean }>({ banner: null, loaded: false });
  useEffect(() => {
    let live = true;
    let end: ReturnType<typeof setTimeout> | undefined;
    const load = () => {
      void current().then((b) => {
        if (!live) return;
        setState({ banner: b, loaded: true });
        clearTimeout(end);
        if (b) end = setTimeout(load, Math.max(1000, Math.min(new Date(b.endsAt).getTime() - Date.now() + 500, 2 ** 31 - 1)));
      });
    };
    load();
    const every = setInterval(load, 5 * 60_000);
    const onShow = () => { if (document.visibilityState === 'visible') load(); };
    document.addEventListener('visibilitychange', onShow);
    window.addEventListener(CHANGED, load);
    return () => {
      live = false; clearTimeout(end); clearInterval(every);
      document.removeEventListener('visibilitychange', onShow);
      window.removeEventListener(CHANGED, load);
    };
  }, []);
  return state;
}
