import { rpc } from './data';

/** One dated thing on the organisation calendar (api.org_calendar; docs/ORG-CALENDAR.md). */
export type CalType = 'date' | 'reading' | 'drive' | 'meeting' | 'chat' | 'work' | 'post' | 'leave';
export type CalItem = {
  type: CalType; id: string; title: string; day: string; until: string; startsAt: string | null; endsAt: string | null;
  place: string | null; url: string | null; mine: boolean;
  kind?: string; note?: string; status?: string; placesLeft?: number | null; channelId?: string;
};
export type OrgCalendar = { canManage: boolean; items: CalItem[] };

export const TYPE_LABEL: Record<CalType, string> = {
  date: 'Everyone', reading: 'Reading days', drive: 'Drives and events', meeting: 'Meetings', chat: 'From your chats',
  work: 'Your work', post: 'Posts', leave: 'Leave'
};
export const DATE_KINDS: Record<string, string> = { holiday: 'Holiday', campaign: 'Campaign', deadline: 'Deadline', milestone: 'Milestone', other: 'Other' };

/** Fixed days worth planning around: books, children, volunteering and national days. Same date every year. */
const READING_DAYS: [string, string][] = [
  ['01-12', 'National Youth Day'], ['01-26', 'Republic Day'], ['02-21', 'International Mother Language Day'],
  ['04-02', 'International Children’s Book Day'], ['04-23', 'World Book Day'], ['06-19', 'National Reading Day'],
  ['08-15', 'Independence Day'], ['09-05', 'Teachers’ Day'], ['09-08', 'International Literacy Day'],
  ['10-02', 'Gandhi Jayanti'], ['11-11', 'National Education Day'], ['11-14', 'Children’s Day'], ['12-05', 'International Volunteer Day']
];
function readingDays(from: string, to: string): CalItem[] {
  const out: CalItem[] = [];
  for (let y = +from.slice(0, 4); y <= +to.slice(0, 4); y++) for (const [md, title] of READING_DAYS) {
    const day = `${y}-${md}`;
    if (day >= from && day <= to) out.push({ type: 'reading', id: `reading-${day}`, title, day, until: day, startsAt: null, endsAt: null, place: null, url: null, mine: false });
  }
  return out;
}

export async function loadOrgCalendar(from: string, to: string): Promise<OrgCalendar> {
  const r = await rpc<OrgCalendar>('org_calendar', { p_from: from, p_to: to });
  const items = [...(Array.isArray(r?.items) ? r.items : []), ...readingDays(from, to)];
  return { canManage: !!r?.canManage, items: items.sort((a, b) => a.day.localeCompare(b.day) || (a.startsAt ?? '').localeCompare(b.startsAt ?? '') || a.title.localeCompare(b.title)) };
}

/** Where a thing opens, or null for a date that is only a date. */
export function calLink(x: CalItem): string | null {
  switch (x.type) {
    case 'drive': return '/drives';
    case 'meeting': return `/meetings?m=${encodeURIComponent(x.id)}`;
    case 'chat': return `/messages?c=${encodeURIComponent(x.channelId ?? '')}&m=${encodeURIComponent(x.id)}`;
    case 'work': return `/work?task=${encodeURIComponent(x.id)}`;
    case 'post': return '/calendar';
    case 'leave': return '/leaves';
    default: return null;
  }
}
export const calClock = (iso: string) => new Intl.DateTimeFormat('en-IN', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' }).format(new Date(iso));
/** What it is, in a few words. */
export function calSub(x: CalItem): string {
  if (x.type === 'drive') return `${x.kind === 'event' ? 'Event' : 'Drive'}${x.mine ? ' · you’re going' : x.status === 'open' && x.placesLeft != null ? (x.placesLeft ? ` · ${x.placesLeft} ${x.placesLeft === 1 ? 'place' : 'places'} left` : ' · full') : ''}`;
  if (x.type === 'date') return DATE_KINDS[x.kind ?? 'other'] ?? 'Other';
  return { reading: 'A day to plan around', meeting: 'Meeting', chat: x.mine ? 'From a chat · you’re going' : 'From a chat', work: 'Your work is due', post: 'Planned post', leave: 'Leave' }[x.type];
}

const dayNo = (iso: string) => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) / 864e5;
export const plusDays = (iso: string, n: number) => new Date((dayNo(iso) + n) * 864e5).toISOString().slice(0, 10);
export const onDay = (x: CalItem, iso: string) => x.day <= iso && x.until >= iso;
export const dayText = (iso: string, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-IN', { ...o, timeZone: 'UTC' }).format(new Date(`${iso}T00:00:00Z`));
