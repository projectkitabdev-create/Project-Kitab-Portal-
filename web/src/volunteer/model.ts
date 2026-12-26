import type { ArtName } from './art';
import { daysUntil, type MyVolunteer } from '../lib/volunteer';

/** One drive as api.volunteer_drives returns it. `place` comes only with a place on the drive. */
export type Drive = {
  driveId: string; kind: 'drive' | 'event'; title: string; area: string | null; startsAt: string; endsAt: string;
  status: 'open' | 'completed' | 'cancelled'; cancelReason: string | null; cover?: string | null;
  /** The teaching module of a drive they have a place on. */
  module?: { versionId: string; title: string; read: boolean } | null;
  /** null: no limit on places. */
  placesLeft: number | null; canJoin: boolean; clash: boolean;
  mine: {
    status: 'going' | 'cancelled'; standby: boolean; confirmedAt: string | null; briefedAt: string | null; lateMinutes: number | null;
    arrivedAt: string | null; leftAt: string | null; hours: number | null; outcome: string | null; feedbackSent: boolean;
    /** Their report of a mistake in the hours: waiting, corrected or left as it was. */
    hoursReport: 'open' | 'changed' | 'kept' | null;
  } | null;
  place?: {
    location: string; lat: number | null; lng: number | null; details: string | null; leadName: string; briefedAt: string | null;
    brief: { reportingPoint: string; mapUrl: string | null; dressCode: string | null; bring: string | null; contact: string; groupUrl: string | null; notes: string | null } | null;
  };
};
export type Drives = { totalHours: number; drives: Drive[] };
export type Volunteer = NonNullable<MyVolunteer['volunteer']>;

/* ---- times are always India's, whatever the phone is set to ---- */
const IST = 'Asia/Kolkata';
const fmt = (o: Intl.DateTimeFormatOptions) => {
  const f = new Intl.DateTimeFormat('en-GB', { timeZone: IST, ...o });
  return (iso: string) => f.format(new Date(iso));
};
const clock = new Intl.DateTimeFormat('en-US', { timeZone: IST, hour: 'numeric', minute: '2-digit' });
/** "9:30 am" */
export const time = (iso: string) => clock.format(new Date(iso)).replace(/\s/g, ' ').toLowerCase();
/** "9:30" */
export const bareTime = (iso: string) => time(iso).split(' ')[0];
/** "9:30 to 11:30 am", or "11:00 am to 1:00 pm" */
export const span = (d: Drive) => {
  const [a, b] = [time(d.startsAt), time(d.endsAt)];
  return `${a.slice(-2) === b.slice(-2) ? bareTime(d.startsAt) : a} to ${b}`;
};
export const weekday = fmt({ weekday: 'long' });
export const shortDay = fmt({ weekday: 'short' });
export const dayNo = fmt({ day: 'numeric' });
export const month = fmt({ month: 'long' });
export const shortMonth = fmt({ month: 'short' });
export const shortDate = (iso: string) => `${shortDay(iso)} ${dayNo(iso)} ${shortMonth(iso)}`;
export const longDate = (iso: string) => `${weekday(iso)} ${dayNo(iso)} ${month(iso)}`;
export const monthKey = fmt({ month: 'long', year: 'numeric' });
/** Whole days from today (in India) to that moment: 0 today, 1 tomorrow. */
export const daysTo = (iso: string) => daysUntil(new Date(iso).toLocaleDateString('en-CA', { timeZone: IST }));

export function artOf(d: Drive): ArtName {
  if (/math|number|count|abacus/i.test(d.title)) return 'maths';
  if (/stor(y|ies)|tale|theatre|kahani/i.test(d.title)) return 'story';
  if (/sort|donat|collect|pack|librar|book drive/i.test(d.title) || d.kind === 'event') return 'books';
  return 'reading';
}

const HOUR = 3_600_000;
const ms = (iso: string) => Date.parse(iso);
export const ended = (d: Drive, now = Date.now()) => d.status === 'completed' || ms(d.endsAt) <= now;
export const holds = (d: Drive) => d.mine?.status === 'going' && !d.mine.standby;
export const waits = (d: Drive) => d.mine?.status === 'going' && d.mine.standby;
/** A place on a drive that is still to come or on now. */
export const booked = (d: Drive, now = Date.now()) => holds(d) && d.status === 'open' && !ended(d, now);
export const canLeave = (d: Drive, now = Date.now()) => d.status === 'open' && now < ms(d.startsAt) && !d.mine?.arrivedAt;
export const leavingLate = (d: Drive, now = Date.now()) => ms(d.startsAt) - now < 24 * HOUR;
export const canSayLate = (d: Drive, now = Date.now()) => now >= ms(d.startsAt) - 3 * HOUR && now <= ms(d.startsAt) + HOUR / 4;
/** When "Are you still coming?" opens: 48 hours before the start (api.volunteer_confirm_drive). */
export const confirmFrom = (d: Drive) => new Date(ms(d.startsAt) - 48 * HOUR).toISOString();
export const owesFeedback = (d: Drive, now = Date.now()) =>
  !!d.mine?.arrivedAt && !d.mine.feedbackSent && ended(d, now) && d.status !== 'cancelled' && now - ms(d.endsAt) < 14 * 24 * HOUR;

export type Phase = 'joined' | 'confirm' | 'brief' | 'ready' | 'day' | 'in' | 'after';

/** The one thing a ticket asks for now. */
export function phaseOf(d: Drive, now = Date.now()): Phase {
  const m = d.mine!;
  if (m.arrivedAt) return ended(d, now) ? 'after' : 'in';
  if (now >= ms(d.startsAt)) return 'day';
  if (now < ms(d.startsAt) - 48 * HOUR) return 'joined';
  if (!m.confirmedAt) return 'confirm';
  if (d.place?.brief && !m.briefedAt) return 'brief';
  return daysTo(d.startsAt) <= 0 ? 'day' : 'ready';
}

/** The drive whose ticket Today shows: one coming in 48 hours, then feedback owed, then the next one. */
export function ticketDrive(drives: Drive[], now = Date.now()): Drive | null {
  const next = drives.find((d) => booked(d, now)) ?? null;
  if (next && (next.mine!.arrivedAt || ms(next.startsAt) - now < 48 * HOUR)) return next;
  return drives.find((d) => owesFeedback(d, now)) ?? next;
}

/** The ticket's four holes. Each is punched by a real event, never by the clock. */
export const holes = (d: Drive): boolean[] => [true, !!d.mine?.confirmedAt, !!d.mine?.briefedAt, !!d.mine?.arrivedAt];

/** Drives to choose from: open, not over, and not already the volunteer's. */
export const onOffer = (drives: Drive[], now = Date.now()) => drives.filter((d) => d.status === 'open' && !ended(d, now) && !holds(d));
/** Past drives they came to, or were marked absent from. */
export const history = (drives: Drive[], now = Date.now()) => drives.filter((d) => (d.mine?.arrivedAt || d.mine?.outcome === 'no_show') && ended(d, now)).reverse();
/** A mistake in the hours can be reported once, for 30 days after the drive. */
export const canReport = (d: Drive, now = Date.now()) => d.status === 'completed' && !!d.mine?.outcome && !d.mine.hoursReport && now - ms(d.endsAt) < 30 * 24 * HOUR;

export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function mapLink(d: Drive): string {
  const p = d.place!;
  if (p.brief?.mapUrl && /^https:\/\//i.test(p.brief.mapUrl)) return p.brief.mapUrl;
  const where = p.lat !== null && p.lng !== null ? `${p.lat},${p.lng}` : p.location;
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(where)}`;
}
/** The first phone number written in "who to call on the day", ready for a tel: link. */
export function phoneIn(text: string | undefined): string | null {
  const m = text?.match(/\+?\d[\d\s().-]{8,16}\d/);
  const n = m?.[0].replace(/[^\d+]/g, '') ?? '';
  return n.length >= 10 && n.length <= 14 ? n : null;
}

const ics = (s: string) => s.replace(/\\/g, '\\\\').replace(/[,;]/g, (c) => `\\${c}`).replace(/\r?\n/g, '\\n');
const stamp = (iso: string) => new Date(iso).toISOString().replace(/[-:]|\.\d+/g, '');
export function calendarFile(d: Drive): File {
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Project Kitab//Volunteer//EN', 'BEGIN:VEVENT', `UID:${d.driveId}@projectkitab.org`,
    `DTSTAMP:${stamp(new Date().toISOString())}`, `DTSTART:${stamp(d.startsAt)}`, `DTEND:${stamp(d.endsAt)}`, `SUMMARY:${ics(d.title)}`,
    `LOCATION:${ics(d.place?.location ?? d.area ?? '')}`, 'END:VEVENT', 'END:VCALENDAR'];
  return new File([lines.join('\r\n')], 'project-kitab-drive.ics', { type: 'text/calendar' });
}
