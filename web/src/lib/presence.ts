import { useEffect } from 'react';
import { rpc } from './data';

/** Tells the portal this member is here: a beat every 45 seconds while the site is on screen. */
export function usePresenceBeat() {
  useEffect(() => {
    const beat = () => { if (document.visibilityState === 'visible') void rpc('presence_ping').catch(() => undefined); };
    beat();
    const timer = setInterval(beat, 45_000);
    document.addEventListener('visibilitychange', beat);
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', beat); };
  }, []);
}

/** "Online", "Last seen 12 min ago", "Last seen 3 Dec", or nothing for someone never seen. */
export function seenText(online: boolean, lastSeen: string | null, now = Date.now()): string {
  if (online) return 'Online';
  if (!lastSeen) return '';
  const min = Math.max(1, Math.round((now - new Date(lastSeen).getTime()) / 60_000));
  if (min < 60) return `Last seen ${min} min ago`;
  if (min < 24 * 60) return `Last seen ${Math.round(min / 60)} h ago`;
  return `Last seen ${new Date(lastSeen).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}`;
}
