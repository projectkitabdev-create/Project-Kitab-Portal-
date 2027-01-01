import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { useProfile } from '../lib/session';
import { loadTeam, pendingTour } from '../lib/team';
import { markNewsSeen, useNews } from '../lib/whatsNew';
import { closeUpdated } from '../lib/pwa';

const WhatsNew = lazy(() => import('./WhatsNew').then((m) => ({ default: m.WhatsNew })));

/** Opens What's new once after an update that has something for this person. It gives way to the
    team tour and to any panel already open: then it waits for the next time the portal opens. */
export function WhatsNewGate() {
  const { roles } = useProfile();
  const news = useNews();
  const items = useMemo(() => news.flatMap((r) => r.items).filter((i) => !i.roles || roles.some((r) => i.roles!.includes(r.roleCode))).slice(0, 3), [news, roles]);
  const [open, setOpen] = useState(false);
  const due = news.length > 0;
  const forMe = items.length > 0;
  useEffect(() => {
    if (!due) return;
    if (!forMe) { markNewsSeen(); return; }
    let live = true;
    loadTeam().then((t) => !pendingTour(t), () => true).then((free) => {
      if (!live || !free || document.querySelector('dialog[open], [role="dialog"]')) return;
      closeUpdated();
      setOpen(true);
    });
    return () => { live = false; };
  }, [due, forMe]);
  if (!open || !due) return null;
  return <Suspense fallback={null}><WhatsNew news={news} items={items} onClose={markNewsSeen} /></Suspense>;
}
