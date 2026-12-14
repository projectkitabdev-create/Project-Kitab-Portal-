/**
 * Link-based Google integration (owner decision D11(c), 14 Dec 2026). No Google sign-in, OAuth
 * or Google Cloud project: the portal only recognises links and builds Google's own URLs.
 *  - Docs, Sheets, Slides, Forms and Drive files/folders open inside the portal in Google's own
 *    viewer (components/DriveLink.tsx), under the member's own Google login.
 *  - Meet links: only https://meet.google.com/… (the database checks the same rule, migration 8700).
 *  - "Add to Google Calendar" uses Google's public event template URL.
 */

export type GoogleKind = 'doc' | 'sheet' | 'slides' | 'form' | 'file' | 'folder';

export type GoogleLink = {
  kind: GoogleKind;
  id: string;
  /** What the link is, in words: "Google Doc". */
  label: string;
  /** Google's read-only viewer, for the iframe. */
  previewUrl: string;
  /** Google's editor, for the iframe, or null when Google has no embeddable editor (files, folders, forms). */
  editUrl: string | null;
  /** The link to open in a new tab (the original, so Google keeps any sharing settings in it). */
  openUrl: string;
};

const KINDS: Record<string, { kind: GoogleKind; label: string }> = {
  document: { kind: 'doc', label: 'Google Doc' },
  spreadsheets: { kind: 'sheet', label: 'Google Sheet' },
  presentation: { kind: 'slides', label: 'Google Slides' },
  forms: { kind: 'form', label: 'Google Form' }
};

const ID = /^[A-Za-z0-9_-]{10,200}$/;

/**
 * Recognises a Google Docs, Sheets, Slides, Forms or Drive link and returns the URLs to show it;
 * null for anything else (including look-alike hosts). Only these exact hosts count:
 * docs.google.com and drive.google.com, over https.
 */
export function parseGoogleLink(raw: string | null | undefined): GoogleLink | null {
  if (!raw) return null;
  let u: URL;
  try { u = new URL(raw.trim()); } catch { return null; }
  if (u.protocol !== 'https:' || u.username || u.password || u.port) return null;
  // /u/1/ picks one of several signed-in Google accounts; it is not part of the file's address.
  const parts = u.pathname.split('/').filter(Boolean).filter((p, i, all) => !(p === 'u' || (i > 0 && all[i - 1] === 'u')));

  if (u.hostname === 'docs.google.com') {
    const type = KINDS[parts[0]];
    if (!type) return null;
    // Published forms use /forms/d/e/<id>/viewform; editable ones /forms/d/<id>/edit.
    if (type.kind === 'form') {
      const published = parts[1] === 'd' && parts[2] === 'e';
      const id = published ? parts[3] : parts[1] === 'd' ? parts[2] : '';
      if (!ID.test(id ?? '')) return null;
      const base = `https://docs.google.com/forms/d/${published ? 'e/' : ''}${id}`;
      return { kind: 'form', id, label: type.label, previewUrl: `${base}/viewform?embedded=true`, editUrl: null, openUrl: u.href };
    }
    const id = parts[1] === 'd' ? parts[2] : '';
    if (!ID.test(id ?? '')) return null;
    const base = `https://docs.google.com/${parts[0]}/d/${id}`;
    return { kind: type.kind, id, label: type.label, previewUrl: `${base}/preview`, editUrl: `${base}/edit`, openUrl: u.href };
  }

  if (u.hostname === 'drive.google.com') {
    // drive.google.com/file/d/<id>/view, /open?id=<id>, /drive/folders/<id>, /drive/u/0/folders/<id>
    let id = '';
    let kind: GoogleKind = 'file';
    if (parts[0] === 'file' && parts[1] === 'd') id = parts[2] ?? '';
    else if (parts[0] === 'open' || parts[0] === 'uc') id = u.searchParams.get('id') ?? '';
    else if (parts[0] === 'drive' && parts.includes('folders')) { id = parts[parts.indexOf('folders') + 1] ?? ''; kind = 'folder'; }
    if (!ID.test(id)) return null;
    return kind === 'folder'
      ? { kind, id, label: 'Google Drive folder', previewUrl: `https://drive.google.com/embeddedfolderview?id=${id}#list`, editUrl: null, openUrl: u.href }
      : { kind, id, label: 'Google Drive file', previewUrl: `https://drive.google.com/file/d/${id}/preview`, editUrl: null, openUrl: u.href };
  }
  return null;
}

/** Same rule as app.meet_url_or_null (migration 8700). */
export const MEET_URL = /^https:\/\/meet\.google\.com\/(lookup\/)?[A-Za-z0-9_-]{3,60}(\?[^\s#]{0,200})?$/;
export const isMeetUrl = (url: string | null | undefined): url is string => !!url && url.length <= 300 && MEET_URL.test(url);

/** 20261217T043000Z */
const utcStamp = (iso: string) => new Date(iso).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
/** 20261217 (a date, for all-day items) */
const dayStamp = (day: string) => day.slice(0, 10).replace(/-/g, '');
const nextDay = (day: string) => {
  const d = new Date(`${day.slice(0, 10)}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
};

export type CalendarItem = {
  title: string;
  /** ISO times for a timed item... */
  startsAt?: string; endsAt?: string;
  /** ...or a YYYY-MM-DD day for an all-day one. */
  day?: string;
  details?: string | null;
  location?: string | null;
  meetUrl?: string | null;
};

/** Google Calendar's "create event" page, filled in. The member checks it and presses Save. */
export function googleCalendarUrl(item: CalendarItem): string | null {
  let dates: string;
  if (item.startsAt && item.endsAt) dates = `${utcStamp(item.startsAt)}/${utcStamp(item.endsAt)}`;
  else if (item.day) dates = `${dayStamp(item.day)}/${dayStamp(nextDay(item.day))}`;
  else return null;
  const details = [item.meetUrl ? `Join on Google Meet: ${item.meetUrl}` : '', (item.details ?? '').trim().slice(0, 900),
    `Open in the portal: ${window.location.origin}`].filter(Boolean).join('\n\n');
  const q = new URLSearchParams({ action: 'TEMPLATE', text: item.title, dates, details, ctz: 'Asia/Kolkata' });
  if (item.location) q.set('location', item.location);
  return `https://calendar.google.com/calendar/render?${q.toString()}`;
}

/** The member's calendar feed address, served by the calendar-feed Edge Function. */
export function calendarFeedUrl(token: string): string {
  const base = String(import.meta.env.VITE_SUPABASE_URL ?? '').replace(/\/+$/, '');
  return `${base}/functions/v1/calendar-feed?token=${encodeURIComponent(token)}`;
}

/** One click to subscribe in Google Calendar (it asks the member to confirm). */
export function googleSubscribeUrl(feedUrl: string): string {
  return `https://calendar.google.com/calendar/render?cid=${encodeURIComponent(feedUrl.replace(/^https:/, 'webcal:'))}`;
}
