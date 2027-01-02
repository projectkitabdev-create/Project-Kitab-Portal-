/* The demo's pretend server: the real volunteer app talks to this instead of the database. Nothing
   leaves the page. build.mjs puts it in place of web/src/volunteer/server.ts and lib/data.ts. */
import { practiceRpc, startPractice } from '../../../web/src/volunteer/practice';
import type { Drive, Drives } from '../../../web/src/volunteer/model';
import type { MyVolunteer, VolunteerNotice } from '../../../web/src/lib/volunteer';

type Args = Record<string, unknown>;
type Mine = NonNullable<Drive['mine']>;
const HOUR = 3_600_000;
const iso = (ms: number) => new Date(ms).toISOString();
const halfHour = (ms: number) => Math.ceil(ms / (HOUR / 2)) * (HOUR / 2);

const sample = startPractice().volunteer!;
let samples: Drive[] = [];
/** Call once, before anything else. */
export async function prepare(): Promise<void> { samples = (await practiceRpc<Drives>('volunteer_drives')).drives; }
let mine: MyVolunteer;
let drives: Drive[];
let news: VolunteerNotice[];
let parent: 'ask' | 'agreed' | 'refused';

const give = (d: Drive, over: Partial<Mine> = {}) => {
  const base = structuredClone(samples[1]);
  d.mine = { ...base.mine!, ...over };
  d.canJoin = false;
  d.place = { ...base.place!, location: `Sample School, ${d.area}` };
};
const module = () => structuredClone(samples[1].module);
const notice = (title: string, body: string, driveId: string | null = null) => {
  news.unshift({ id: `DEMO-${news.length}-${Date.now()}`, kind: 'place', title, body, driveId, at: iso(Date.now()), read: false });
  if (mine.volunteer) mine.volunteer.unread = news.filter((n) => !n.read).length;
};
const tell = () => { for (const f of hears) f(mine); };
const hears = new Set<(m: MyVolunteer) => void>();

export function reset(signedIn: boolean): MyVolunteer | null {
  parent = 'ask';
  news = [];
  mine = { ok: true, signupOpen: true, consentDays: 7, volunteer: null };
  drives = structuredClone(samples.slice(1));
  Object.assign(drives[0], { mine: null, canJoin: true, placesLeft: 4, place: undefined, module: null });
  return signedIn ? mine : null;
}
/** An account in the given state. Keeps the one made in sign-up, when there is one. */
export function account(status: 'waiting' | 'approved'): MyVolunteer {
  const v = mine.volunteer ??= { ...structuredClone(sample), unread: 0 };
  v.status = status;
  if (status === 'approved' && v.under18 && v.consent !== 'agreed') v.consentDueOn = iso(Date.now() + 7 * 24 * HOUR).slice(0, 10);
  return mine;
}
export const hasAccount = () => !!mine.volunteer;
export const askedParent = () => mine.volunteer?.consent === 'email_given';

/** The drive the ticket is for: the one they joined, or the first. */
const held = () => {
  const d = drives.find((x) => x.mine && !x.mine.standby && x.status === 'open') ?? drives[0];
  if (!d.mine) give(d);
  d.module ??= module();
  return d;
};
export function moveTo(when: 'tomorrow' | 'day' | 'in' | 'after'): void {
  const d = held();
  const now = Date.now();
  const m = d.mine!;
  const at = (start: number) => { d.startsAt = iso(start); d.endsAt = iso(start + 2 * HOUR); };
  d.status = 'open';
  if (when === 'tomorrow') { at(Date.parse(samples[1].startsAt)); Object.assign(m, { confirmedAt: null, briefedAt: null, arrivedAt: null, lateMinutes: null }); }
  else { m.confirmedAt ??= iso(now); m.briefedAt ??= iso(now); }
  if (when === 'day') { at(halfHour(now + HOUR / 2)); m.arrivedAt = null; }
  if (when === 'in') { at(halfHour(now) - HOUR / 2); m.arrivedAt = iso(now); }
  if (when === 'after') { at(halfHour(now) - 3 * HOUR); m.arrivedAt = d.startsAt; m.leftAt = d.endsAt; m.hours = 2; m.outcome = 'counted'; m.feedbackSent = false; d.status = 'completed'; }
}

export const isPractice = () => true;
export async function rpc<T>(name: string, args: Args = {}): Promise<T> {
  await new Promise((r) => setTimeout(r, 180));
  const d = drives.find((x) => x.driveId === args.p_drive_id);
  const v = mine.volunteer;
  const now = iso(Date.now());
  let out: unknown = { ok: true };
  switch (name) {
    case 'volunteer_drives': out = { totalHours: drives.reduce((n, x) => n + (x.mine?.hours ?? 0), 0), drives: [...drives].sort((a, b) => a.startsAt.localeCompare(b.startsAt)) }; break;
    case 'my_volunteer': out = mine; break;
    case 'volunteer_notices': out = news; break;
    case 'volunteer_notices_read': news.forEach((n) => { n.read = true; }); if (v) v.unread = 0; break;
    case 'volunteer_sign_up': {
      const young = !args.p_adult;
      mine.volunteer = { ...structuredClone(sample), name: String(args.p_name), city: String(args.p_city), area: String(args.p_area), phone: args.p_phone as string | null, askedAt: now,
        status: 'waiting', under18: young, consent: young ? 'needed' : 'not_needed', unread: 0 };
      out = mine; break;
    }
    case 'volunteer_set_parent_email': v!.parentEmail = String(args.p_email); v!.consent = 'email_given'; out = mine; break;
    case 'volunteer_set_reminders': v!.notifyDrives = !!args.p_on; out = mine; break;
    case 'volunteer_set_phone': v!.phone = String(args.p_phone); out = mine; break;
    case 'volunteer_confirm_drive': if (d?.mine) d.mine.confirmedAt = now; break;
    case 'volunteer_read_briefing': if (d?.mine) d.mine.briefedAt = now; break;
    case 'volunteer_running_late': if (d?.mine) d.mine.lateMinutes = Number(args.p_minutes); break;
    case 'volunteer_send_feedback': if (d?.mine) d.mine.feedbackSent = true; break;
    case 'volunteer_report_hours': if (d?.mine) d.mine.hoursReport = 'open'; break;
    case 'volunteer_join_drive': if (d) {
      const standby = d.placesLeft === 0;
      give(d, { standby });
      if (standby) delete d.place; else { d.module ??= module(); if (d.placesLeft !== null) d.placesLeft -= 1; notice('You have a place', `${d.title}. Your ticket is on Today.`, d.driveId); }
      out = { ok: true, standby };
    } break;
    case 'volunteer_leave_drive': if (d) { if (d.mine && !d.mine.standby && d.placesLeft !== null) d.placesLeft += 1; d.mine = null; d.canJoin = true; d.module = null; delete d.place; } break;
    case 'learn_read': for (const x of drives) if (x.module?.versionId === args.p_version_id) x.module.read = true; await practiceRpc(name, args); break;
    case 'consent_view': out = { state: parent, name: v?.name.split(' ')[0] ?? 'Asha' }; break;
    case 'consent_answer': parent = args.p_agree ? 'agreed' : 'refused'; if (v) v.consent = parent; out = { state: parent, name: v?.name.split(' ')[0] ?? 'Asha' }; tell(); break;
    case 'team_for_volunteers': out = { people: [] }; break;
    case 'volunteer_coming_soon': out = true; break;
    default: return practiceRpc<T>(name, args);
  }
  return structuredClone(out) as T;
}
