import { useSyncExternalStore } from 'react';

/**
 * What's new (owner, 1 Jan 2027): the pop-up after an update that brings something new.
 * A small fix needs nothing here: members then see only "The portal was updated"
 * (components/UpdateNotice.tsx).
 *
 * To announce something, add a release at the TOP of the list, in the same pull request:
 *  - id: the date, or the date and a letter for a second one that day ("2027-01-01b").
 *  - items: what changed, for the person using it. `roles` limits an item to people with one of
 *    those roles; put those first. At most three show. No names of people.
 *  - pic: a small picture drawn in components/WhatsNew.tsx and styles/whats-new.css.
 *  - short: one line for Earlier updates.
 */
export type NewsItem = { pic: 'applicants' | 'today' | 'glide' | 'light'; title: string; text: string; link?: { to: string; label: string }; roles?: string[] };
export type Release = { id: string; items: NewsItem[]; fixed?: string; short: string };

export const RELEASES: Release[] = [
  { id: '2027-01-02c', items: [], short: 'Drives: rain and heat warnings for the week ahead.' },
  { id: '2027-01-02b', items: [], short: 'Content calendar: links that show which posts bring volunteers.' },
  { id: '2027-01-02', items: [], short: 'Content calendar: preview a post as Instagram and LinkedIn will show it.' },
  { id: '2027-01-01b', items: [], short: 'Partners: find places on a map, write messages, scan business cards and plan visits.' },
  {
    id: '2027-01-01',
    items: [
      { pic: 'applicants', title: 'Applicants in one place', text: 'Applications, interview times and scorecards, from first form to answer.', link: { to: '/applicants', label: 'Open Applicants' }, roles: ['hr_admin', 'department_hr', 'executive_council', 'managing_trustee'] },
      { pic: 'today', title: 'Today is made for you', text: 'Your department’s numbers, your week and your folders come first.', link: { to: '/', label: 'Open Today' } },
      { pic: 'glide', title: 'Slide between pages', text: 'Drag the marker along the menu. Tapping still works.' },
      { pic: 'light', title: 'A light mode', text: 'Warm paper instead of navy.', link: { to: '/profile', label: 'Choose it in Profile' } }
    ],
    fixed: 'Messages open faster, and the map fits phones properly.',
    short: 'A Today page for each department. A menu marker you can drag.'
  },
  { id: '2026-12-31', items: [], short: 'Related pages sit in one bar above the page.' },
  { id: '2026-12-29', items: [], short: 'Private chats and groups across departments. An organisation calendar. Light mode.' },
  { id: '2026-12-28', items: [], short: 'One task can have parts, with a different person on each.' }
];

const KEY = 'pk-news-seen';
/** A device that has never shown news gets the newest only while it is still news. */
const FRESH_MS = 14 * 24 * 3600_000;
export const releaseDate = (id: string) => new Date(`${id.slice(0, 10)}T00:00:00+05:30`);
export const newsDate = (id: string) => new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Kolkata' }).format(releaseDate(id));

/** Releases this device has not shown, newest first. Several missed ones are shown together. */
function unseen(): Release[] {
  let seen: string | null;
  try { seen = localStorage.getItem(KEY); } catch { return []; }   // storage blocked: it would show on every open
  const list = RELEASES.filter((r) => r.items.length);
  if (seen !== null) return list.filter((r) => r.id > seen);
  return list.slice(0, 1).filter((r) => Date.now() - releaseDate(r.id).getTime() < FRESH_MS);
}

let waiting = unseen();
const listeners = new Set<() => void>();
/** Unseen releases, before asking who they are for. */
export const useNews = () => useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l); }; }, () => waiting);

/** Shown and closed, nothing in it for this person, or a new member who has just had the introduction. */
export function markNewsSeen(): void {
  try { localStorage.setItem(KEY, RELEASES[0].id); } catch { /* storage blocked */ }
  waiting = [];
  listeners.forEach((l) => l());
}
