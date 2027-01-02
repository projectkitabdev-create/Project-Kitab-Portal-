import { rpc } from './data';

/* Tracked links (docs/departments/social-media-marketing.md, "Tracked links"). Someone who opens a post's link
   is counted once a day on this device, and the link is remembered here until they sign up, so the post gets
   the credit. Only the link's code is kept: nothing about the person, here or in the database. */
const KEY = 'pk-post-link';
const KEEP = 30 * 86_400_000;
type Kept = { code: string; at: number };

const kept = (): Kept | null => {
  try {
    const k = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Kept | null;
    return k && typeof k.code === 'string' && Date.now() - k.at < KEEP ? k : null;
  } catch { return null; }
};

/** Call once as a public page starts: /p/<code> on the volunteer site, /apply?from=<code> on the portal. */
export function noticePostLink(): void {
  const applying = /^\/apply\/?$/.test(location.pathname);
  const raw = applying ? new URLSearchParams(location.search).get('from') : /^\/p\/([^/]+)\/?$/.exec(location.pathname)?.[1];
  if (!raw) return;
  history.replaceState(null, '', applying ? '/apply' : '/');
  const code = raw.toLowerCase();
  if (!/^[a-z0-9]{3,20}$/.test(code)) return;
  const before = kept();
  const day = (t: number) => new Date(t).toDateString();
  const counted = before?.code === code && day(before.at) === day(Date.now());
  try { localStorage.setItem(KEY, JSON.stringify({ code, at: Date.now() })); } catch { /* storage blocked: the visit still counts */ }
  if (!counted) rpc('link_opened', { p_code: code }).catch(() => undefined);
}

/** The link that brought this person, for the sign-up call. */
export const postLink = (): string | null => kept()?.code ?? null;
export function forgetPostLink(): void { try { localStorage.removeItem(KEY); } catch { /* storage blocked */ } }
