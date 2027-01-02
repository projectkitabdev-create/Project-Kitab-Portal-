import { Fragment, lazy, Suspense, useEffect, useState, type CSSProperties, type FormEvent, type ReactNode } from 'react';
import { PinPicker } from '../components/PinPicker';
import { directionsUrl, type LatLng } from '../lib/places';
import { Link, useSearchParams } from 'react-router-dom';
import { DriveCover, DriveCoverTools, useDriveCovers } from '../components/DriveCover';
import { DriveModuleCard, DriveModuleStep } from '../components/DriveLearn';
import { ShareDrive } from '../components/ShareDrive';
import { supabase } from '../lib/supabase';
import { useProfile, useSession } from '../lib/session';
import { rows, rpc, useAction, useLoad } from '../lib/data';
import { departmentName, useDepartments } from '../lib/useDepartments';
import { departmentColour } from '../lib/departmentColours';
import { DataTable, Field, Notice, PageHeader, Reveal, Status } from '../components/Ui';
import { EmptyState, ErrorState } from '../components/States';
import { PageBones, SkeletonList } from '../components/Skeleton';
import type { RosterRow } from '../components/TaskForm';
import { Drawer } from '../components/Drawer';
import { WelcomeNudge, useWelcomeRights } from './Welcome';
import { VolunteerPipeline } from './Journey';
import { UniversityList } from './Universities';
import { useCanSeePartners } from '../lib/access';
import { coverUrl } from '../lib/driveCover';
import { DriveLink } from '../components/DriveLink';
import { DriveWeather } from '../components/DriveWeather';
import { AddToGoogleCalendar } from '../components/GoogleCalendar';
import { useWide } from '../lib/useWide';

const PlaceMap = lazy(() => import('../components/PlaceMap'));

export type Drive = {
  drive_id: string; department_id: string; kind: 'drive' | 'event'; title: string; location: string; site_id?: string | null; lat?: number | null; lng?: number | null; starts_at: string; ends_at: string;
  details: string; capacity: number | null; poc_member_id: string; status: 'open' | 'completed' | 'cancelled'; briefed_at: string | null;
  reminders_sent_at: string | null; feedback_reminded_at?: string | null; volunteers_called_at?: string | null; list_locked_at?: string | null; created_at?: string; photo_url: string | null; closed_at: string | null; cancel_reason: string | null;
  volunteers_welcome?: boolean; volunteer_area?: string | null; cover_path?: string | null; learn_version_id?: string | null;
};
type Rsvp = { drive_id: string; member_id: string; status: 'going' | 'cancelled'; confirmed_at: string | null; late_notice_at: string | null; cancelled_late: boolean; outcome: string | null; standby?: boolean };
type Attendance = { drive_id: string; member_id: string; arrived_at: string; left_at: string | null; hours: number | null; outcome: string | null };
type Feedback = { drive_id: string; member_id: string; rating: number; went_well: string; improve: string; submitted_at: string };
type Count = { drive_id: string; going: number; confirmed: number };
type Shift = { shift_id: string; drive_id: string; role: string; starts_at: string; ends_at: string; places: number; notes: string };
type ShiftMember = { shift_id: string; drive_id: string; member_id: string; backup: boolean };
type MyShift = { s: Shift; backup: boolean };
type Brief = { drive_id: string; reporting_point: string; map_url: string | null; dress_code: string; bring: string; contact: string; group_url: string | null; notes: string; updated_at: string };
type RegisterRow = {
  member_id: string; display_name: string; rsvp_status: string; confirmed_at: string | null; late_notice_at: string | null; cancelled_late: boolean;
  arrived_at: string | null; left_at: string | null; hours: number | null; attendance_outcome: string | null; rsvp_outcome: string | null; past_no_shows: number; on_no_show_list: boolean;
  standby?: boolean;
  /** Set for on-field volunteers, who are not members: member_id then holds their VOL- id (api.drive_volunteers). */
  volunteer?: boolean; under18?: boolean; consent_in?: boolean; late_minutes?: number | null; feedback?: Omit<Feedback, 'drive_id' | 'member_id'> | null;
};
type Action = ReturnType<typeof useAction>;

const HOUR = 3600e3;
const SHIFT_COLUMNS = 'shift_id, drive_id, role, starts_at, ends_at, places, notes';
const SHIFT_MEMBER_COLUMNS = 'shift_id, drive_id, member_id, backup';
const BRIEF_COLUMNS = 'drive_id, reporting_point, map_url, dress_code, bring, contact, group_url, notes, updated_at';
const DRIVE_COLUMNS = 'drive_id, department_id, kind, title, location, site_id, lat, lng, starts_at, ends_at, details, capacity, poc_member_id, status, briefed_at, reminders_sent_at, feedback_reminded_at, volunteers_called_at, list_locked_at, created_at, photo_url, closed_at, cancel_reason, volunteers_welcome, volunteer_area, cover_path, learn_version_id';

const day = (iso: string) => new Intl.DateTimeFormat('en-IN', { day: 'numeric' }).format(new Date(iso));
const wday = (iso: string) => new Intl.DateTimeFormat('en-IN', { weekday: 'short' }).format(new Date(iso));
const short = (iso: string) => new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short' }).format(new Date(iso));
const month = (iso: string) => new Intl.DateTimeFormat('en-IN', { month: 'short' }).format(new Date(iso));
const weekday = (iso: string) => new Intl.DateTimeFormat('en-IN', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date(iso));
const clock = (iso: string) => new Intl.DateTimeFormat('en-IN', { hour: 'numeric', minute: '2-digit' }).format(new Date(iso));
const hhmm = (iso: string | null) => { if (!iso) return ''; const d = new Date(iso); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
/** "HH:MM" on the drive's own day, as an ISO timestamp. */
const onDriveDay = (d: Drive, time: string) => { const at = new Date(d.starts_at); const [h, m] = time.split(':').map(Number); at.setHours(h, m, 0, 0); return at.toISOString(); };
const shiftTimes = (s: Shift) => `${clock(s.starts_at)} to ${clock(s.ends_at)}`;
const hoursText = (h: number | null) => `${Number(h ?? 0)} ${Number(h) === 1 ? 'hour' : 'hours'}`;

/** Department leaders (or organisation-wide work authority) and the drive's POC manage a drive. */
function useDriveRights() {
  const profile = useProfile();
  const { can, canInDepartment } = useSession();
  const { byId } = useDepartments();
  const me = profile.member.memberId;
  const planIn = can('work.assign.all') ? Object.keys(byId).filter((d) => byId[d]?.status !== 'inactive')
    : [...new Set(profile.capabilities.filter((c) => c.code === 'work.assign.department' && c.departmentId).map((c) => c.departmentId!))];
  const manages = (d: Drive) => d.poc_member_id === me || can('work.assign.all') || canInDepartment('work.assign.department', d.department_id);
  return { me, planIn, manages };
}

/**
 * Drives and events: say you're going, confirm in the last 48 hours, say if you're running
 * late, then send feedback. Leaders plan drives; the POC runs each one from its own page.
 */
export function DrivesPage() {
  const [params] = useSearchParams();
  const open = params.get('drive');
  // welcome and journey were two views until 12 Dec 2026; old links open the merged pipeline.
  if (['pipeline', 'welcome', 'journey'].includes(params.get('view') ?? '')) return <VolunteerPipeline />;
  if (params.get('view') === 'universities') return <UniversityList />;
  return open ? <DriveDesk key={open} driveId={open} /> : <DriveList />;
}

function DriveList() {
  const { me, planIn, manages } = useDriveRights();
  const welcome = useWelcomeRights();
  const partners = useCanSeePartners();
  const [planning, setPlanning] = useState(false);
  const { data, error, loading, reload } = useLoad(async () => {
    const since = new Date(Date.now() - 45 * 24 * HOUR).toISOString();
    const [drives, rsvps, attendance, feedback, counts, myShiftRows, briefs] = await Promise.all([
      rows<Drive>(supabase.from('drives').select(DRIVE_COLUMNS).gte('starts_at', since).order('starts_at').range(0, 199)),
      rows<Rsvp>(supabase.from('drive_rsvps').select('drive_id, member_id, status, confirmed_at, late_notice_at, cancelled_late, outcome, standby').eq('member_id', me)),
      rows<Attendance>(supabase.from('drive_attendance').select('drive_id, member_id, arrived_at, left_at, hours, outcome').eq('member_id', me)),
      rows<Feedback>(supabase.from('drive_feedback').select('drive_id, member_id, rating, went_well, improve, submitted_at').eq('member_id', me)),
      rpc<Count[]>('drive_going_counts'),
      rows<ShiftMember>(supabase.from('drive_shift_members').select(SHIFT_MEMBER_COLUMNS).eq('member_id', me)),
      rows<Brief>(supabase.from('drive_briefs').select(BRIEF_COLUMNS))
    ]);
    const mine = <T extends { member_id: string }>(list: T[]) => list.filter((x) => x.member_id === me);
    const onShifts = mine(myShiftRows);
    const shiftIds = [...new Set(onShifts.map((m) => m.shift_id))];
    const shifts = shiftIds.length
      ? (await rows<Shift>(supabase.from('drive_shifts').select(SHIFT_COLUMNS).in('shift_id', shiftIds))).filter((s) => shiftIds.includes(s.shift_id))
      : [];
    const myShifts: MyShift[] = onShifts.flatMap((m) => { const s = shifts.find((x) => x.shift_id === m.shift_id); return s ? [{ s, backup: m.backup }] : []; })
      .sort((x, y) => x.s.starts_at.localeCompare(y.s.starts_at));
    return { drives, rsvps: mine(rsvps), attendance: mine(attendance), feedback: mine(feedback), counts: counts ?? [], myShifts, briefs };
  }, [me]);
  const action = useAction(reload);
  // The POC of a location on the Places page can schedule drives there (api.create_drive).
  const sites = useDriveSites();
  const ownSites = sites.some((s) => s.poc_member_id === me);
  const canPlan = planIn.length > 0 || ownSites;
  const desk = useWide();
  const Desk = desk ? 'div' : Fragment;
  const canSetCover = useDriveCovers((data?.drives ?? []).map((d) => d.cover_path));

  if (error && !data) return <div className="page box"><ErrorState message={error} onRetry={() => void reload()} /></div>;
  const now = Date.now();
  const all = [...(data?.drives ?? [])].sort((x, y) => x.starts_at.localeCompare(y.starts_at));
  const upcoming = all.filter((d) => d.status !== 'completed' && new Date(d.ends_at).getTime() > now && !(d.status === 'cancelled' && !data?.rsvps.some((r) => r.drive_id === d.drive_id)));
  // Yours first: the ones you said you are going to.
  const yours = upcoming.filter((d) => data?.rsvps.some((r) => r.drive_id === d.drive_id && r.status === 'going'));
  const toJoin = upcoming.filter((d) => !yours.includes(d));
  const earlier = all.filter((d) => !upcoming.includes(d) && d.status !== 'cancelled').reverse();   // newest first
  const pinned = upcoming.filter((d) => d.lat != null && d.lng != null && d.status !== 'cancelled');
  const card = (d: Drive, compact = false) => (
    <li key={d.drive_id}>
      <DriveCard compact={compact} canSetCover={canSetCover} d={d} now={now} manage={manages(d)} action={action}
        rsvp={data!.rsvps.find((r) => r.drive_id === d.drive_id)} att={data!.attendance.find((a) => a.drive_id === d.drive_id)}
        fb={data!.feedback.find((f) => f.drive_id === d.drive_id)} count={data!.counts.find((c) => c.drive_id === d.drive_id)}
        shifts={data!.myShifts.filter((x) => x.s.drive_id === d.drive_id)} brief={data!.briefs.find((b) => b.drive_id === d.drive_id)} />
    </li>
  );

  return (
    <div className="page box">
      <PageHeader title="Drives and events"
        action={canPlan ? <button type="button" className="btn btn-primary" onClick={() => setPlanning(true)}>Plan a drive</button> : undefined}
        />
      {!planning && <Notice notice={action.notice} />}
      {welcome.reader && <WelcomeNudge />}
      {(welcome.reader || partners) && (
        <p className="drive-links">{welcome.reader && <><Link to="/drives?view=pipeline">Volunteer pipeline</Link></>}<Link to="/drives?view=universities">University partners and their POCs</Link> <Link to="/internships">Internships</Link> <Link to="/conduct">Conduct notes</Link></p>
      )}
      {canPlan && planning && (
        <Drawer label="Plan a drive" onClose={() => setPlanning(false)}>
          <button type="button" className="btn btn-secondary drawer-close" onClick={() => setPlanning(false)}>Close<span className="visually-hidden"> the form</span></button>
          <Notice notice={action.notice} />
          <PlanDriveForm depts={planIn} sites={sites} action={action} onDone={() => setPlanning(false)} />
        </Drawer>
      )}
      {loading && !data ? <PageBones label="Loading drives" /> : (
        <Desk {...(desk ? { className: 'drives-desk' } : {})}>
          <section aria-labelledby="upcoming-heading">
            <h2 id="upcoming-heading" className="visually-hidden">Coming up</h2>
            {upcoming.length === 0
              ? <EmptyState title="No drives planned yet">When a department plans a drive or event, it appears here for everyone.</EmptyState>
              : <>
                {yours.length > 0 && <ul className="drv-list">{yours.map((d) => card(d))}</ul>}
                {toJoin.length > 0 && <>{yours.length > 0 && <h2 className="drv-join">You could join</h2>}<ul className="drv-list">{toJoin.map((d) => card(d))}</ul></>}
              </>}
          </section>
          {desk && pinned.length > 0 && (
            <section className="drives-map" aria-label="Where the next drives are">
              <Suspense fallback={null}>
                <PlaceMap label="Map of the next drives" focus={pinned.map((d): LatLng => [Number(d.lat), Number(d.lng)])}
                  pins={pinned.map((d) => ({ id: d.drive_id, lat: Number(d.lat), lng: Number(d.lng), name: d.title, group: d.drive_id, groupName: d.title, tone: 'run' as const }))} />
              </Suspense>
            </section>
          )}
          {earlier.length > 0 && (
            <section className="well drv-earlier" aria-labelledby="earlier-heading">
              <h2 id="earlier-heading">Earlier</h2>
              <ul className="drow-list">{earlier.map((d) => card(d, true))}</ul>
            </section>
          )}
        </Desk>
      )}
    </div>
  );
}

function DriveCard({ d, now, rsvp, att, fb, count, manage, action, shifts = [], brief, compact = false, canSetCover = false }: {
  compact?: boolean; canSetCover?: boolean; d: Drive; now: number; rsvp?: Rsvp; att?: Attendance; fb?: Feedback; count?: Count; manage: boolean; action: Action; shifts?: MyShift[]; brief?: Brief;
}) {
  const { byId } = useDepartments();
  const start = new Date(d.starts_at).getTime();
  const end = new Date(d.ends_at).getTime();
  const going = rsvp?.status === 'going';
  // Once an event's list is locked, anyone can still join on standby (migration 6500).
  const locked = !!d.list_locked_at;
  const full = !locked && d.capacity != null && (count?.going ?? 0) >= d.capacity;
  const call = (name: string, success: string, extra: Record<string, unknown> = {}) =>
    void action.run(() => rpc(name, { p_drive_id: d.drive_id, ...extra }), success);
  const [pullingOut, setPullingOut] = useState(false);

  let state = '';
  if (d.status === 'cancelled') state = `Cancelled: ${d.cancel_reason ?? ''}`;
  else if (att?.outcome === 'counted') state = `You came · ${hoursText(att.hours)} added`;
  else if (att?.outcome === 'late_not_counted') state = 'You arrived more than 15 minutes late without telling anyone, so this drive doesn’t count.';
  else if (rsvp?.outcome === 'no_show') state = 'You said you were going but weren’t marked as arriving.';
  else if (att) state = att.left_at ? 'Your attendance is recorded. Hours are added when the POC closes the drive.' : 'You’re marked as arrived. Check out with the POC when you leave.';
  else if (going && rsvp?.standby) state = locked ? 'You’re on standby. The list is locked; the POC will tell you if a place opens.' : 'You’re on the waitlist. If a place opens, it goes to whoever has waited longest.';
  else if (going && rsvp?.late_notice_at) state = 'You’re going. The POC knows you’re running late.';
  else if (going && rsvp?.confirmed_at) state = 'You’re going, and you’ve confirmed.';
  else if (going) state = 'You’re going.';
  else if (rsvp?.status === 'cancelled') state = rsvp.cancelled_late ? 'You pulled out with under 24 hours’ notice.' : 'You pulled out.';

  const canJoin = d.status === 'open' && !going && now < end;
  const canConfirm = d.status === 'open' && going && !rsvp?.confirmed_at && now >= start - 48 * HOUR && now < start;
  const canLate = d.status === 'open' && going && !att && !rsvp?.late_notice_at && now >= start - 3 * HOUR && now <= start + 15 * 60e3;
  const canPullOut = d.status === 'open' && going && !att && now < start;
  const canFeedback = !!att && !fb && (d.status === 'completed' || now >= end);
  const late = start - now < 24 * HOUR;

  const cancelled = d.status === 'cancelled';
  const goingNow = going && !cancelled;
  const n = count?.going ?? 0;
  // Earlier drives are compact rows in one compartment, as in prototype D.
  if (compact) {
    const chip = att?.outcome === 'counted' ? <span className="status-pill st-done">{hoursText(att.hours)} added</span>
      : att?.outcome === 'late_not_counted' ? <span className="status-pill st-late">Not counted</span>
      : att ? <span className="status-pill st-review">Attended</span>
      : rsvp?.outcome === 'no_show' ? <span className="status-pill st-late">Not marked</span>
      : <Status value={d.status} />;
    return (
      <article className="drow" aria-labelledby={`drive-${d.drive_id}`} style={{ '--c': departmentColour(byId, d.department_id) } as CSSProperties}>
        <p className="dslip" aria-hidden="true"><b>{day(d.starts_at)}</b><span>{month(d.starts_at)}</span></p>
        <div className="rbody">
          <h3 id={`drive-${d.drive_id}`}>{d.title}</h3>
          <p className="rmeta">{short(d.starts_at)} · {d.location}{d.kind === 'event' ? ' · Event' : ''}</p>
        </div>
        {chip}
        {(canFeedback || fb || d.photo_url || manage) && (
          <div className="drow-more">
            {canFeedback && <Reveal label="Give feedback"><FeedbackForm d={d} action={action} /></Reveal>}
            {fb && <p className="muted">You rated this {d.kind} {fb.rating} out of 5. Thank you.</p>}
            {d.photo_url && <DriveLink url={d.photo_url} label="Drive photos" />}
            {manage && <Link className="btn btn-text" to={`/drives?drive=${encodeURIComponent(d.drive_id)}`}>Run this {d.kind}<span className="visually-hidden">: {d.title}</span></Link>}
          </div>
        )}
      </article>
    );
  }

  return (
    <article className={`drv${coverUrl(d.cover_path) ? ' has-cover' : ''}${cancelled ? ' is-cancelled' : ''}${goingNow ? ' going' : ''}`} style={{ '--c': departmentColour(byId, d.department_id) } as CSSProperties}
      aria-labelledby={`drive-${d.drive_id}`}>
      <p className="ddate" aria-hidden="true"><span>{wday(d.starts_at)}</span><b>{day(d.starts_at)}</b><span>{month(d.starts_at)}</span></p>
      <DriveCover path={d.cover_path} />
      <div className="dmain">
        <div className="dhead"><h3 id={`drive-${d.drive_id}`}>{d.title}</h3>
          {goingNow && <span className={`status-pill ${rsvp?.standby ? 'st-review' : rsvp?.late_notice_at ? 'st-changes' : 'st-done'}`}>{rsvp?.standby ? 'On standby' : rsvp?.late_notice_at ? 'Running late' : 'You’re going'}</span>}
          {d.kind === 'event' && <span className="drive-kind">Event</span>}
          {d.status !== 'open' && <Status value={d.status} />}
        </div>
        <p className="dwhen"><span className="visually-hidden">{weekday(d.starts_at)}, </span>{clock(d.starts_at)} to {clock(d.ends_at)} · {d.location}
          {d.lat != null && d.lng != null && <> · <a href={directionsUrl(Number(d.lat), Number(d.lng))} target="_blank" rel="noopener noreferrer">Directions</a></>}</p>
        <p className="dcap">
          {d.capacity != null ? <><b>{n} of {d.capacity}</b> places taken</> : <><b>{n}</b> going</>}
          {full && d.status === 'open' && !going ? ' · full' : ''} · {departmentName(byId, d.department_id)}
        </p>
        {d.capacity != null && d.capacity > 0 && (
          <span className="capbar" aria-hidden="true"><i style={{ transform: `scaleX(${Math.min(1, n / d.capacity)})` }} /></span>
        )}
        <DriveWeather d={d} />
        {d.details && <p className="drive-details">{d.details}</p>}
        {state && !(goingNow && /^You’re going\.$|^You’re going, and|^You’re going\. The POC/.test(state)) && <p className="drive-state">{state}</p>}
        {goingNow && shifts.length > 0 && (
          <ul className="drive-my-shifts" aria-label="Your shifts">
            {shifts.map(({ s, backup }) => (
              <li key={s.shift_id}>
                {backup ? 'Backup for ' : 'Your shift: '}<strong>{s.role}</strong>, {shiftTimes(s)}{s.notes ? ` · ${s.notes}` : ''}
              </li>
            ))}
          </ul>
        )}
        {goingNow && shifts.length > 0 && now > start - 2 * HOUR && now < end + 48 * HOUR && (
          <p className="drive-links"><Link to={`/conduct?drive=${encodeURIComponent(d.drive_id)}`}>Record a conduct note</Link></p>
        )}
        {going && d.status === 'open' && d.briefed_at && brief && now < end && (
          <details className="drive-brief-card" open={start - now <= 48 * HOUR}>
            <summary>Your briefing</summary>
            <BriefView b={brief} />
          </details>
        )}
        {going && !rsvp?.standby && d.status === 'open' && d.learn_version_id && now < end && <DriveModuleCard versionId={d.learn_version_id} />}
        {d.photo_url && <p><DriveLink url={d.photo_url} label="Drive photos" /></p>}
        {canSetCover && !cancelled && <DriveCoverTools id={d.drive_id} title={d.title} path={d.cover_path} action={action} />}
        {canFeedback && <Reveal label="Give feedback"><FeedbackForm d={d} action={action} /></Reveal>}
        {fb && <p className="muted">You rated this {d.kind} {fb.rating} out of 5. Thank you.</p>}
      </div>
      <div className="dside">
        {pullingOut ? (
          <div className="drive-confirm" role="group" aria-label="Pull out of this drive">
            <p>{late ? 'This is under 24 hours’ notice, so it’s recorded as a late cancellation. The POC will be told.' : 'You can join again later if there’s space.'}</p>
            <div className="actions">
              <button type="button" className="btn btn-danger" disabled={action.busy}
                onClick={() => { setPullingOut(false); call('rsvp_drive', 'You’ve pulled out.', { p_going: false }); }}>Yes, I can’t come</button>
              <button type="button" className="btn btn-text" onClick={() => setPullingOut(false)}>Keep my place</button>
            </div>
          </div>
        ) : going && d.status === 'open' && !att && now < start ? (
          <div className="dplan">
            <p className="dpl" id={`plan-${d.drive_id}`}>Your plan</p>
            <div className="pseg" role="group" aria-labelledby={`plan-${d.drive_id}`}>
              <button type="button" aria-pressed={!rsvp?.late_notice_at} disabled={action.busy || (!canConfirm && !!rsvp?.late_notice_at)}
                onClick={() => { if (canConfirm) call('confirm_drive', 'Thanks for confirming.'); }}>{canConfirm ? 'Still coming' : 'Coming'}</button>
              <button type="button" aria-pressed={!!rsvp?.late_notice_at} disabled={action.busy || (!canLate && !rsvp?.late_notice_at)}
                onClick={() => { if (canLate) call('tell_drive_running_late', 'The POC knows you’re running late.'); }}>Running late</button>
              <button type="button" aria-pressed={false} disabled={action.busy} onClick={() => setPullingOut(true)}>Can’t come</button>
            </div>
          </div>
        ) : (canJoin || canConfirm || canLate || canPullOut) ? (
          <div className="actions">
            {canJoin && <button type="button" className="btn btn-primary" disabled={action.busy}
              onClick={() => call('rsvp_drive', locked ? 'You’re on standby. The POC will tell you if a place opens.' : full ? 'You’re on the waitlist. A place that opens is yours.' : 'You’re going. Watch for the briefing.', { p_going: true })}>{full ? 'Join the waitlist' : locked ? 'Join on standby' : 'Take a place'}</button>}
            {canConfirm && <button type="button" className="btn btn-primary" disabled={action.busy} onClick={() => call('confirm_drive', 'Thanks for confirming.')}>Still coming</button>}
            {canLate && <button type="button" className="btn btn-secondary" disabled={action.busy} onClick={() => call('tell_drive_running_late', 'The POC knows you’re running late.')}>Running late</button>}
            {canPullOut && <button type="button" className="btn btn-text" onClick={() => setPullingOut(true)}>Can’t come</button>}
          </div>
        ) : null}
        {(manage && !cancelled) || (d.status === 'open' && now < end) ? (
          <div className="dside-links">
            {d.status === 'open' && now < end && <AddToGoogleCalendar item={{ title: d.title, startsAt: d.starts_at, endsAt: d.ends_at, location: d.location, details: d.details }} />}
            {manage && !cancelled && <Link className="btn btn-secondary" to={`/drives?drive=${encodeURIComponent(d.drive_id)}`}>Run this {d.kind}<span className="visually-hidden">: {d.title}</span></Link>}
          </div>
        ) : null}
      </div>
    </article>
  );
}

function FeedbackForm({ d, action }: { d: Drive; action: Action }) {
  const [rating, setRating] = useState(0);
  const [wentWell, setWentWell] = useState('');
  const [improve, setImprove] = useState('');
  const submit = (e: FormEvent) => {
    e.preventDefault();
    void action.run(() => rpc('submit_drive_feedback', { p_drive_id: d.drive_id, p_rating: rating, p_went_well: wentWell, p_improve: improve }), 'Feedback sent. Thank you.');
  };
  return (
    <form className="form drive-feedback" onSubmit={submit} aria-label={`Feedback for ${d.title}`}>
      <fieldset className="rating">
        <legend className="field-label">How did it go?</legend>
        <div className="rating-options">
          {[1, 2, 3, 4, 5].map((n) => (
            <label key={n} className="rating-option">
              <input type="radio" name={`rating-${d.drive_id}`} value={n} checked={rating === n} onChange={() => setRating(n)} required />
              <span>{n}</span>
            </label>
          ))}
        </div>
        <span className="field-hint">1 is poor, 5 is great.</span>
      </fieldset>
      <Field label="What went well"><textarea rows={2} maxLength={1000} value={wentWell} onChange={(e) => setWentWell(e.target.value)} /></Field>
      <Field label="What should change next time"><textarea rows={2} maxLength={1000} value={improve} onChange={(e) => setImprove(e.target.value)} /></Field>
      <button type="submit" className="btn btn-primary" disabled={action.busy || rating === 0}>Send feedback</button>
    </form>
  );
}

type DriveSite = { place_id: string; name: string; area: string | null; city: string; ready: boolean; in_launch: boolean; poc_member_id: string | null; poc_name: string | null };

/** Active locations from the Places page. */
function useDriveSites(): DriveSite[] {
  const [sites, setSites] = useState<DriveSite[]>([]);
  useEffect(() => {
    let live = true;
    rpc<DriveSite[]>('drive_sites').then((r) => { if (live) setSites(Array.isArray(r) ? r : []); }).catch(() => { if (live) setSites([]); });
    return () => { live = false; };
  }, []);
  return sites;
}

function SiteSelect({ sites, value, onChange, required, none }: { sites: DriveSite[]; value: string; onChange: (id: string) => void; required?: boolean; none: string }) {
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)} required={required}>
      <option value="">{none}</option>
      {[...new Set(sites.map((s) => s.city))].map((city) => (
        <optgroup key={city} label={city}>
          {sites.filter((s) => s.city === city).map((s) => (
            <option key={s.place_id} value={s.place_id} disabled={!s.ready}>
              {s.name}{s.area ? `, ${s.area}` : ''}{s.in_launch ? ' (pilot city)' : ''}{s.ready ? '' : ' (needs a POC)'}
            </option>
          ))}
        </optgroup>
      ))}
    </select>
  );
}

function PlanDriveForm({ depts, sites: all, action, onDone }: { depts: string[]; sites: DriveSite[]; action: Action; onDone: () => void }) {
  const { me } = useDriveRights();
  const { byId } = useDepartments();
  // A location's POC who runs no department schedules drives at their own locations only, and owns them.
  const pocOnly = depts.length === 0;
  const sites = pocOnly ? all.filter((s) => s.poc_member_id === me) : all;
  const ready = sites.filter((s) => s.ready);
  const sorted = [...depts].sort((a, b) => departmentName(byId, a).localeCompare(departmentName(byId, b)));
  const [dept, setDept] = useState(sorted.find((d) => d === 'volunteer_management') ?? sorted[0] ?? 'volunteer_management');
  const [f, setF] = useState({ kind: 'drive', title: '', location: '', date: '', start: '10:00', end: '12:00', capacity: '', poc: me, details: '', site: pocOnly && ready.length === 1 ? ready[0].place_id : '' });
  const [roster, setRoster] = useState<RosterRow[]>([]);
  const site = sites.find((s) => s.place_id === f.site);
  const event = f.kind === 'event';
  // Choosing a location offers its POC as the drive's owner.
  const pickSite = (id: string) => setF({ ...f, site: id, poc: (!pocOnly && sites.find((s) => s.place_id === id)?.poc_member_id) || me });
  // A pin on the map for this drive. Places pinned on earlier drives are offered by name.
  const [pinning, setPinning] = useState(false);
  const [point, setPoint] = useState<LatLng | null>(null);
  const [spots, setSpots] = useState<Spot[]>([]);
  useEffect(() => {
    let live = true;
    rows<Spot>(supabase.from('drives').select('location, lat, lng').not('lat', 'is', null).order('starts_at', { ascending: false }).limit(200))
      .then((r) => { if (live) setSpots([...new Map(r.map((x) => [x.location, x])).values()]); }).catch(() => undefined);
    return () => { live = false; };
  }, []);
  const saved = spots.find((s) => s.location === f.location);
  useEffect(() => {
    if (pocOnly) return;
    let live = true;
    rpc<RosterRow[]>('department_roster', { p_department_id: dept }).then((r) => { if (live) setRoster(r ?? []); }).catch(() => { if (live) setRoster([]); });
    return () => { live = false; };
  }, [dept, pocOnly]);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const at = (t: string) => new Date(`${f.date}T${t}`).toISOString();
    const ok = await action.run(async () => {
      const made = await rpc<{ driveId: string }>('create_drive', {
      p_department_id: dept, p_kind: f.kind, p_title: f.title, p_location: event ? f.location : '', p_starts_at: at(f.start), p_ends_at: at(f.end),
      p_details: f.details, p_capacity: f.capacity ? Number(f.capacity) : null, p_poc_member_id: f.poc, p_site_id: f.site || null
      });
      // A drive's pin is its location's.
      const pin: LatLng | null = !event ? null : point ?? (saved ? [Number(saved.lat), Number(saved.lng)] : null);
      if (pin) await rpc('set_drive_location', { p_drive_id: made.driveId, p_lat: pin[0], p_lng: pin[1] });
    }, event ? 'Event planned.' : 'Drive planned. On-field volunteers can see it now.');
    if (ok) onDone();
  };
  return (
    <>
      <h2 id="plan-heading">Plan a drive</h2>
      <p className="muted">Post it at least 7 days ahead. Everyone who says they’re going is this drive’s list.</p>
      <form className="form" onSubmit={(e) => void submit(e)}>
        <div className="form-row">
          {sorted.length > 1 && (
            <Field label="Department">
              <select value={dept} onChange={(e) => { setDept(e.target.value); setF({ ...f, poc: me }); }}>
                {sorted.map((d) => <option key={d} value={d}>{departmentName(byId, d)}</option>)}
              </select>
            </Field>
          )}
          {!pocOnly && (
            <Field label="Type">
              <select value={f.kind} onChange={set('kind')}><option value="drive">Drive</option><option value="event">Event (MUN, Volfest, …)</option></select>
            </Field>
          )}
        </div>
        <Field label="Title"><input type="text" value={f.title} onChange={set('title')} minLength={3} maxLength={120} required /></Field>
        {!event && (ready.length === 0
          ? <p className="subtle">{sites.length === 0 ? 'No location can host a drive yet. Leadership adds locations on the Places page.' : 'No location can host a drive yet. Each one needs a POC, set on the Places page.'}</p>
          : <Field label="Location" hint={site?.in_launch ? 'This city is in Set up or Pilot: this drive counts towards its pilot.' : 'From the Places page. Volunteers see only the area until they have a place.'}>
              <SiteSelect sites={sites} value={f.site} onChange={pickSite} required none="Choose a location" />
            </Field>)}
        {event && (
          <>
            {sites.length > 0 && <Field label="Site" hint="Optional."><SiteSelect sites={sites} value={f.site} onChange={pickSite} none="No site from the register" /></Field>}
            <Field label="Location" hint={f.site ? 'Optional: the site’s name and area are used when this is empty.' : 'The site, and the city or campus.'}>
              <input type="text" list="drive-spots" value={f.location} onChange={set('location')} minLength={3} maxLength={200} required={!f.site}
                placeholder={site ? [site.name, site.area].filter(Boolean).join(', ') : undefined} />
            </Field>
            <datalist id="drive-spots">{spots.map((s) => <option key={s.location} value={s.location} />)}</datalist>
            {saved && !pinning && <p className="subtle">This location already has a pin on the map.</p>}
            <div className="actions">
              <button type="button" className="btn btn-secondary" aria-expanded={pinning} onClick={() => { setPinning(!pinning); setPoint(null); }}>
                {pinning ? 'Leave it off the map' : saved ? 'Change the pin' : 'Add it on the map'}
              </button>
            </div>
            {pinning && <PinPicker start={saved ? [Number(saved.lat), Number(saved.lng)] : null} onChange={setPoint} />}
          </>
        )}
        <div className="form-row">
          <Field label="Date"><input type="date" value={f.date} onChange={set('date')} required /></Field>
          <Field label="Starts"><input type="time" value={f.start} onChange={set('start')} required /></Field>
          <Field label="Ends" hint="At most 2 hours on location for a drive."><input type="time" value={f.end} onChange={set('end')} required /></Field>
        </div>
        <div className="form-row">
          <Field label="Places" hint="Leave empty for no limit."><input type="number" min={1} max={500} value={f.capacity} onChange={set('capacity')} /></Field>
          {!pocOnly && <Field label="POC" hint="Owns the drive from start to finish.">
            <select value={f.poc} onChange={set('poc')}>
              <option value={me}>Me</option>
              {site?.poc_member_id && site.poc_member_id !== me && <option value={site.poc_member_id}>{site.poc_name} (this location’s POC)</option>}
              {roster.filter((r) => r.member_id !== me && r.member_id !== site?.poc_member_id).map((r) => <option key={r.member_id} value={r.member_id}>{r.display_name}</option>)}
            </select>
          </Field>}
        </div>
        <Field label="Details" hint="What to bring, the curriculum, the reporting point."><textarea rows={3} maxLength={2000} value={f.details} onChange={set('details')} /></Field>
        <div className="actions">
          <button type="submit" className="btn btn-primary" disabled={action.busy || (!event && ready.length === 0)}>Plan it</button>
          <button type="button" className="btn btn-text" onClick={onDone}>Cancel</button>
        </div>
      </form>
    </>
  );
}

type Spot = { location: string; lat: number; lng: number };

/** The drive's pin on its own page: see it, open it in Google Maps, set or move it. */
function DrivePin({ d, action }: { d: Drive; action: ReturnType<typeof useAction> }) {
  const [open, setOpen] = useState(false);
  const [point, setPoint] = useState<LatLng | null>(null);
  const pin: LatLng | null = d.lat != null && d.lng != null ? [Number(d.lat), Number(d.lng)] : null;
  const save = async (p: LatLng | null) => {
    if (await action.run(() => rpc('set_drive_location', { p_drive_id: d.drive_id, p_lat: p?.[0] ?? null, p_lng: p?.[1] ?? null }), p ? 'Location saved.' : 'Pin removed.')) setOpen(false);
  };
  return (
    <section className="partner-section" aria-label="Location on the map">
      {!open && (
        <div className="actions">
          {d.site_id && !pin && <p className="subtle">This location has no pin yet. Add it on the Places page.</p>}
          {pin && <a className="btn btn-secondary" href={directionsUrl(pin[0], pin[1])} target="_blank" rel="noopener noreferrer">Directions</a>}
          {!d.site_id && <button type="button" className="btn btn-text" onClick={() => { setPoint(pin); setOpen(true); }}>{pin ? 'Move the pin' : 'Add the location on the map'}</button>}
        </div>
      )}
      {open && (
        <form className="form" onSubmit={(e) => { e.preventDefault(); if (point) void save(point); }}>
          <PinPicker start={pin} onChange={setPoint} />
          <div className="actions">
            <button type="submit" className="btn btn-primary" disabled={action.busy || !point}>Save location</button>
            {pin && <button type="button" className="btn btn-text" disabled={action.busy} onClick={() => void save(null)}>Remove pin</button>}
            <button type="button" className="btn btn-text" onClick={() => setOpen(false)}>Cancel</button>
          </div>
        </form>
      )}
    </section>
  );
}

/** The POC's page for one drive: brief, remind, register, close, then photos and feedback. */
function DriveDesk({ driveId }: { driveId: string }) {
  const { manages } = useDriveRights();
  const { byId } = useDepartments();
  const { data, error, loading, reload } = useLoad(async () => {
    const found = (await rows<Drive>(supabase.from('drives').select(DRIVE_COLUMNS).eq('drive_id', driveId))).find((d) => d.drive_id === driveId);
    if (!found) return { drive: null, register: [] as RegisterRow[], feedback: [] as Feedback[], shifts: [] as Shift[], shiftMembers: [] as ShiftMember[], brief: null };
    const [members, feedback, shifts, shiftMembers, briefs, volunteers] = await Promise.all([
      rpc<RegisterRow[]>('drive_register', { p_drive_id: driveId }),
      rows<Feedback>(supabase.from('drive_feedback').select('drive_id, member_id, rating, went_well, improve, submitted_at').eq('drive_id', driveId)),
      rows<Shift>(supabase.from('drive_shifts').select(SHIFT_COLUMNS).eq('drive_id', driveId).order('starts_at')),
      rows<ShiftMember>(supabase.from('drive_shift_members').select(SHIFT_MEMBER_COLUMNS).eq('drive_id', driveId)),
      rows<Brief>(supabase.from('drive_briefs').select(BRIEF_COLUMNS).eq('drive_id', driveId)),
      rpc<RegisterRow[]>('drive_volunteers', { p_drive_id: driveId })
    ]);
    const vols = Array.isArray(volunteers) ? volunteers : [];
    return {
      drive: found, register: [...(members ?? []), ...vols],
      feedback: [...feedback.filter((x) => x.drive_id === driveId), ...vols.flatMap((v) => (v.feedback ? [{ ...v.feedback, drive_id: driveId, member_id: v.member_id }] : []))],
      shifts: shifts.filter((s) => s.drive_id === driveId).sort((x, y) => x.starts_at.localeCompare(y.starts_at)),
      shiftMembers: shiftMembers.filter((m) => m.drive_id === driveId),
      brief: briefs.find((b) => b.drive_id === driveId) ?? null
    };
  }, [driveId]);
  const action = useAction(reload);
  const sites = useDriveSites();
  const back = <Link className="btn btn-text" to="/drives">Back to all drives</Link>;

  if (error && !data) return <div className="page box">{back}<ErrorState message={error} onRetry={() => void reload()} /></div>;
  if (loading && !data) return <div className="page box"><SkeletonList label="Loading the drive" /></div>;
  const d = data!.drive;
  if (!d || !manages(d)) return <div className="page box">{back}<EmptyState title="Drive not found">Only a drive’s POC and its department’s leaders can run it.</EmptyState></div>;

  const now = Date.now();
  const start = new Date(d.starts_at).getTime();
  const end = new Date(d.ends_at).getTime();
  const going = data!.register.filter((r) => r.rsvp_status === 'going' && !r.standby);
  const standby = data!.register.filter((r) => r.rsvp_status === 'going' && r.standby);
  const isEvent = d.kind === 'event';
  const pulled = data!.register.filter((r) => r.rsvp_status === 'cancelled');
  const open = d.status === 'open';
  const remindOpen = open && now >= start - 48 * HOUR && now < start;
  const call = (name: string, success: string, extra: Record<string, unknown> = {}) =>
    void action.run(() => rpc(name, { p_drive_id: d.drive_id, ...extra }), success);
  const stillOut = going.filter((r) => r.arrived_at && !r.left_at).length;
  const confirmed = going.filter((r) => r.confirmed_at).length;
  const shifts = data!.shifts;
  const shiftsFilled = shifts.length > 0 && shifts.every((s) => data!.shiftMembers.filter((m) => m.shift_id === s.shift_id && !m.backup).length >= s.places);

  return (
    <div className="page box drive-desk" style={{ '--c': departmentColour(byId, d.department_id) } as CSSProperties}>
      {back}
      <PageHeader title={d.title}
        lead={`${weekday(d.starts_at)}, ${clock(d.starts_at)} to ${clock(d.ends_at)} · ${d.location}`} />
      <Notice notice={action.notice} />
      <DrivePin d={d} action={action} />
      <DriveWeather d={d} desk />
      {d.status !== 'open' && <p className="drive-state"><Status value={d.status} /> {d.status === 'cancelled' ? d.cancel_reason : 'Hours have been added from the register.'}</p>}
      <section className="stats" aria-label="This drive">
        <div className="stat">
          <span className="stat-label">Going</span>
          <span className="stat-n">{going.length}</span>
          <span className="stat-hint">{d.capacity != null ? `of ${d.capacity} places` : 'No limit on places'}{pulled.length ? ` · ${pulled.length} pulled out` : ''}</span>
        </div>
        <div className="stat">
          <span className="stat-label">Confirmed</span>
          <span className="stat-n">{confirmed}</span>
          <span className="stat-hint">{going.length - confirmed} not yet</span>
        </div>
        <div className={`stat${stillOut ? ' is-alert' : ''}`}>
          <span className="stat-label">Arrived</span>
          <span className="stat-n">{going.filter((r) => r.arrived_at).length}</span>
          <span className="stat-hint">{stillOut ? `${stillOut} still need a leaving time` : 'Register up to date'}</span>
        </div>
        <div className="stat">
          <span className="stat-label">Feedback</span>
          <span className="stat-n">{data!.feedback.length ? (data!.feedback.reduce((sum, f) => sum + f.rating, 0) / data!.feedback.length).toFixed(1) : '—'}</span>
          <span className="stat-hint">{data!.feedback.length ? `out of 5, from ${data!.feedback.length}` : 'None yet'}</span>
        </div>
      </section>

      {isEvent && <EventTimeline d={d} now={now} rolesDone={shiftsFilled && (data!.shiftMembers.some((m) => m.backup) || standby.length > 0)}
        afterDone={d.status === 'completed' && !!d.photo_url && data!.feedback.length > 0} />}
      <ol className="drive-steps">
        {isEvent ? (
          <Step done={!!d.volunteers_called_at && !!d.list_locked_at} title="Call for volunteers, then lock the list">
            <EventCallStep d={d} going={going.length} standby={standby} now={now} action={action} />
          </Step>
        ) : (
          <Step done={going.length > 0} title="Spread the word">
            <p>{going.length} going{d.capacity != null ? ` of ${d.capacity} places` : ''}. Post the drive on the on-field group 7 days before.</p>
          </Step>
        )}
        <Step done={!!d.volunteers_welcome} title="Open it to volunteers">
          <VolunteersOpen key={`${d.volunteers_welcome}`} d={d} coming={data!.register.filter((r) => r.volunteer && r.rsvp_status === 'going').length} editable={open && now < end} action={action} sites={sites} />
        </Step>
        <Step done={shiftsFilled} title="Roles and shifts">
          <ShiftPlanner d={d} shifts={shifts} members={data!.shiftMembers} going={going.filter((r) => !r.volunteer)} action={action} editable={open && now < end} />
        </Step>
        <Step done={!!d.briefed_at} title="Brief everyone">
          <p>Guidelines, do’s and don’ts, the curriculum, every doubt answered, 1–2 days before. No briefing, no drive.</p>
          {d.kind === 'drive' && <DriveModuleStep driveId={d.drive_id} />}
          <BriefStep d={d} brief={data!.brief} action={action} editable={open && now < end} />
          {d.briefed_at ? <p className="drive-ok">Briefing done. Everyone going can read the pack on their card.</p>
            : open && (
              <>
                <button type="button" className="btn btn-primary" disabled={action.busy || !data!.brief} onClick={() => call('mark_drive_briefed', 'Briefing done. Everyone going has been sent the pack.')}>Mark briefing done</button>
                {!data!.brief && <p className="field-hint">Write the briefing pack first.</p>}
              </>
            )}
        </Step>
        <Step done={going.length > 0 && confirmed === going.length} title="Confirm 48 and 24 hours before">
          <p>{confirmed} of {going.length} have confirmed they’re still coming.</p>
          {open && now < start && (
            <>
              <button type="button" className="btn btn-secondary" disabled={action.busy || !remindOpen} onClick={() => call('send_drive_reminders', 'Reminders sent.')}>Remind those not confirmed</button>
              {!remindOpen && <p className="field-hint">Reminders open 48 hours before the start.</p>}
              {going.some((r) => r.volunteer) && <p className="field-hint">Reminders reach members only. On-field volunteers don’t get notifications yet, so call them.</p>}
            </>
          )}
        </Step>
        <Step done={d.status === 'completed'} title="Run it: the register">
          <p>Mark everyone on arrival and when they leave. More than 15 minutes late without telling anyone means the drive doesn’t count.</p>
          {going.length === 0 ? <p className="muted">Nobody has said they’re going yet.</p> : (
            <RegisterByRole d={d} going={going} shifts={shifts} members={data!.shiftMembers} now={now} action={action} />
          )}
          {pulled.length > 0 && (
            <p className="muted">Pulled out: {pulled.map((r) => `${r.display_name}${r.cancelled_late ? ' (under 24 hours’ notice)' : ''}`).join(', ')}.</p>
          )}
        </Step>
        <Step done={d.status === 'completed'} title="Close the drive">
          <p>Closing adds everyone’s hours, records no-shows and opens the feedback form. Your own hours go to your reviewer.</p>
          {open && (
            <>
              <button type="button" className="btn btn-primary" disabled={action.busy || now < end || !d.briefed_at || stillOut > 0}
                onClick={() => call('close_drive', 'Drive closed. Hours added.')}>Close and add hours</button>
              {now < end && <p className="field-hint">You can close it once it has ended.</p>}
              {stillOut > 0 && <p className="field-hint">{stillOut === 1 ? '1 person still needs' : `${stillOut} people still need`} a leaving time.</p>}
            </>
          )}
        </Step>
        <Step done={!!d.photo_url && data!.feedback.length > 0} title="Photos and feedback">
          <PhotoLink d={d} action={action} />
          <FeedbackSummary d={d} feedback={data!.feedback} register={data!.register} action={action} />
        </Step>
      </ol>

      {open && data!.register.every((r) => !r.arrived_at) && <CancelDrive d={d} action={action} />}
    </div>
  );
}

/** Roles and shifts: each with its own times and places, people in those places, and backups on standby. */
function ShiftPlanner({ d, shifts, members, going, action, editable }: {
  d: Drive; shifts: Shift[]; members: ShiftMember[]; going: RegisterRow[]; action: Action; editable: boolean;
}) {
  const [adding, setAdding] = useState(false);
  return (
    <>
      <p>
        {d.kind === 'event'
          ? 'One week before: give everyone going a role and a shift, and keep backups on standby.'
          : 'Optional for a small drive: give people a role and a time, with backups on standby.'}
        {' '}Each person is told their shift. If someone pulls out, you’re told about the gap.
      </p>
      {shifts.length === 0
        ? <p className="muted">No shifts yet.</p>
        : <ul className="shift-list">{shifts.map((s) => <ShiftRow key={s.shift_id} d={d} s={s} members={members} going={going} action={action} editable={editable} />)}</ul>}
      {editable && (adding
        ? <ShiftForm d={d} action={action} onDone={() => setAdding(false)} />
        : <button type="button" className="btn btn-secondary" onClick={() => setAdding(true)}>Add a shift</button>)}
    </>
  );
}

function ShiftRow({ d, s, members, going, action, editable }: {
  d: Drive; s: Shift; members: ShiftMember[]; going: RegisterRow[]; action: Action; editable: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const [pick, setPick] = useState('');
  const on = members.filter((m) => m.shift_id === s.shift_id)
    .sort((x, y) => Number(x.backup) - Number(y.backup));
  const placed = on.filter((m) => !m.backup).length;
  const backups = on.length - placed;
  const full = placed >= s.places;
  const name = (id: string) => going.find((r) => r.member_id === id)?.display_name ?? 'Someone who pulled out';
  const free = going.filter((r) => !on.some((m) => m.member_id === r.member_id));
  const assign = (member: string, backup: boolean, success: string) =>
    action.run(() => rpc('assign_drive_shift', { p_shift_id: s.shift_id, p_member_id: member, p_backup: backup }), success);

  return (
    <li className="register-row shift-row">
      <div className="register-who">
        <span className="register-name">{s.role}</span>
        <span className="register-flags">
          <span className={full ? '' : 'register-flag'}>{placed} of {s.places} {s.places === 1 ? 'place' : 'places'} filled</span>
          {backups > 0 && <span>{backups} {backups === 1 ? 'backup' : 'backups'}</span>}
        </span>
      </div>
      <p className="register-times">{shiftTimes(s)}{s.notes ? ` · ${s.notes}` : ''}</p>
      {on.length > 0 && (
        <ul className="shift-people">
          {on.map((m) => (
            <li key={m.member_id}>
              <span className="shift-person">{name(m.member_id)}{m.backup && <span className="shift-backup"> · backup</span>}</span>
              {editable && (
                <span className="actions">
                  {m.backup
                    ? <button type="button" className="btn btn-text" disabled={action.busy || full} aria-label={`Give a place: ${name(m.member_id)}`}
                        onClick={() => void assign(m.member_id, false, `${name(m.member_id)} has a place on ${s.role}.`)}>Give a place</button>
                    : <button type="button" className="btn btn-text" disabled={action.busy} aria-label={`Make backup: ${name(m.member_id)}`}
                        onClick={() => void assign(m.member_id, true, `${name(m.member_id)} is a backup now.`)}>Make backup</button>}
                  <button type="button" className="btn btn-text" disabled={action.busy} aria-label={`Take off ${s.role}: ${name(m.member_id)}`}
                    onClick={() => void action.run(() => rpc('unassign_drive_shift', { p_shift_id: s.shift_id, p_member_id: m.member_id }), `${name(m.member_id)} is off ${s.role}.`)}>Take off</button>
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
      {editable && !editing && (
        <div className="shift-add">
          {free.length > 0 && (
            <Field label={`Add to ${s.role}`}>
              <select value={pick} onChange={(e) => setPick(e.target.value)}>
                <option value="">Choose someone going</option>
                {free.map((r) => <option key={r.member_id} value={r.member_id}>{r.display_name}</option>)}
              </select>
            </Field>
          )}
          <div className="actions">
            {free.length > 0 && (
              <>
                <button type="button" className="btn btn-primary" disabled={!pick || action.busy || full} aria-label={`Give a place on ${s.role}`}
                  onClick={() => void assign(pick, false, 'Shift given.').then((ok) => ok && setPick(''))}>Give a place</button>
                <button type="button" className="btn btn-secondary" disabled={!pick || action.busy} aria-label={`Add as backup on ${s.role}`}
                  onClick={() => void assign(pick, true, 'Backup added.').then((ok) => ok && setPick(''))}>As backup</button>
              </>
            )}
            <button type="button" className="btn btn-text" onClick={() => setEditing(true)}>Edit shift<span className="visually-hidden">: {s.role}</span></button>
          </div>
        </div>
      )}
      {editing && <ShiftForm d={d} shift={s} action={action} onDone={() => setEditing(false)} />}
    </li>
  );
}

function ShiftForm({ d, shift, action, onDone }: { d: Drive; shift?: Shift; action: Action; onDone: () => void }) {
  const [role, setRole] = useState(shift?.role ?? '');
  const [start, setStart] = useState(hhmm(shift?.starts_at ?? d.starts_at));
  const [end, setEnd] = useState(hhmm(shift?.ends_at ?? d.ends_at));
  const [places, setPlaces] = useState(String(shift?.places ?? 1));
  const [notes, setNotes] = useState(shift?.notes ?? '');
  const [removing, setRemoving] = useState(false);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    void action.run(() => rpc('save_drive_shift', {
      p_drive_id: d.drive_id, p_role: role, p_starts_at: onDriveDay(d, start), p_ends_at: onDriveDay(d, end),
      p_places: Number(places), p_notes: notes, p_shift_id: shift?.shift_id ?? null
    }), shift ? 'Shift saved.' : 'Shift added.').then((ok) => ok && onDone());
  };
  return (
    <form className="register-edit shift-form" onSubmit={submit} aria-label={shift ? `Edit ${shift.role}` : 'New shift'}>
      <Field label="Role"><input type="text" value={role} onChange={(e) => setRole(e.target.value)} minLength={2} maxLength={60} required placeholder="Registration desk" /></Field>
      <Field label="Starts"><input type="time" value={start} onChange={(e) => setStart(e.target.value)} required /></Field>
      <Field label="Ends"><input type="time" value={end} onChange={(e) => setEnd(e.target.value)} required /></Field>
      <Field label="Places"><input type="number" inputMode="numeric" min={1} max={100} value={places} onChange={(e) => setPlaces(e.target.value)} required /></Field>
      <Field label="Notes" hint="Optional: where to report, what to bring."><input type="text" value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={300} /></Field>
      {removing ? (
        <div className="actions" role="group" aria-label="Remove this shift">
          <p>Everyone on it is told, and stays going to the {d.kind}.</p>
          <button type="button" className="btn btn-danger" disabled={action.busy}
            onClick={() => void action.run(() => rpc('delete_drive_shift', { p_shift_id: shift!.shift_id }), 'Shift removed.').then((ok) => ok && onDone())}>Yes, remove it</button>
          <button type="button" className="btn btn-text" onClick={() => setRemoving(false)}>Keep it</button>
        </div>
      ) : (
        <div className="actions">
          <button type="submit" className="btn btn-primary" disabled={action.busy}>{shift ? 'Save shift' : 'Add shift'}</button>
          {shift && <button type="button" className="btn btn-danger" onClick={() => setRemoving(true)}>Remove shift</button>}
          <button type="button" className="btn btn-text" onClick={onDone}>Cancel</button>
        </div>
      )}
    </form>
  );
}

const DAY = 24 * HOUR;
const shortDate = (ms: number) => new Intl.DateTimeFormat('en-IN', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' }).format(new Date(ms));

/** When a stage is due, or how late it is, in words. */
export function dueText(due: number, now: number): { text: string; late: boolean } {
  const days = Math.floor((due - now) / DAY);
  if (now > due) {
    const lateDays = Math.max(1, Math.floor((now - due) / DAY));
    return { text: lateDays === 1 ? '1 day late' : `${lateDays} days late`, late: true };
  }
  if (days === 0) return { text: 'Due today', late: false };
  if (days === 1) return { text: 'Due tomorrow', late: false };
  return { text: `Due ${shortDate(due)}`, late: false };
}

/**
 * The event timeline (VM spec "Event timeline", migration 6500): seven stages counted back from the
 * start, each done, due or late. Only events have it; ordinary drives keep their four-step plan.
 */
function EventTimeline({ d, now, rolesDone, afterDone }: { d: Drive; now: number; rolesDone: boolean; afterDone: boolean }) {
  const start = Date.parse(d.starts_at);
  const end = Date.parse(d.ends_at);
  const created = d.created_at ? Date.parse(d.created_at) : start - 30 * DAY;
  const startedLate = created > start - 21 * DAY;
  const stages = [
    { title: 'Brief in', due: start - 21 * DAY, done: true },
    { title: 'Call for volunteers', due: start - 14 * DAY, done: !!d.volunteers_called_at },
    { title: 'Roles and backups', due: start - 7 * DAY, done: rolesDone },
    { title: 'Lock the list', due: start - 7 * DAY, done: !!d.list_locked_at },
    { title: 'Brief everyone', due: start - DAY, done: !!d.briefed_at },
    { title: 'On the day', due: start, done: now >= end || d.status === 'completed' },
    { title: 'Photos, feedback, hours', due: end + DAY, done: afterDone }
  ];
  const cancelled = d.status === 'cancelled';
  return (
    <section className="event-timeline" aria-label="Event timeline">
      <h2 className="event-timeline-h">Timeline</h2>
      {startedLate && <p className="field-hint">Started late: the timeline expects 3 weeks.</p>}
      <ol>
        {stages.map((st) => {
          const due = st.done ? null : dueText(st.due, now);
          return (
            <li key={st.title} className={st.done ? 'is-done' : due?.late && !cancelled ? 'is-late' : ''}>
              <span className="event-timeline-dot" aria-hidden="true" />
              <span className="event-timeline-title">{st.title}</span>
              <span className="event-timeline-when">{st.done ? 'Done' : cancelled ? '—' : due!.text}</span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

/** Calling for volunteers and locking the list; people who joined after the lock wait on standby. */
function EventCallStep({ d, going, standby, now, action }: { d: Drive; going: number; standby: RegisterRow[]; now: number; action: Action }) {
  const start = Date.parse(d.starts_at);
  const upcoming = d.status === 'open' && now < start;
  const canUnlock = start - now > 48 * HOUR;
  const run = (name: string, args: Record<string, unknown>, success: string) =>
    void action.run(() => rpc(name, { p_drive_id: d.drive_id, ...args }), success);
  return (
    <>
      <p>{going} going{d.capacity != null ? ` of ${d.capacity} places` : ''}. Two to three weeks before, call for volunteers, with backups. One week before, lock the list.</p>
      {d.volunteers_called_at
        ? <p className="drive-ok">Volunteers called {shortDate(Date.parse(d.volunteers_called_at))}.</p>
        : upcoming && <button type="button" className="btn btn-primary" disabled={action.busy}
            onClick={() => run('call_event_volunteers', {}, 'Every active member has been told.')}>Call for volunteers</button>}
      {!d.volunteers_called_at && upcoming && <p className="field-hint">Sends one notice to every active member who isn’t already going.</p>}
      {d.list_locked_at ? (
        <>
          <p className="drive-ok">List locked {shortDate(Date.parse(d.list_locked_at))}. New sign-ups join on standby.</p>
          {upcoming && (canUnlock
            ? <button type="button" className="btn btn-text" disabled={action.busy} onClick={() => run('set_event_list_locked', { p_locked: false }, 'List unlocked.')}>Unlock the list</button>
            : <p className="field-hint">The list can’t be unlocked in the last 48 hours.</p>)}
        </>
      ) : upcoming && (
        <button type="button" className="btn btn-secondary" disabled={action.busy}
          onClick={() => run('set_event_list_locked', { p_locked: true }, 'List locked. New sign-ups will join on standby.')}>Lock the list</button>
      )}
      {standby.length > 0 && (
        <div className="event-standby">
          <h3>On standby</h3>
          <ul className="plain-list">
            {standby.map((r) => (
              <li key={r.member_id}>
                <span>{r.display_name}</span>
                {d.status === 'open' && <button type="button" className="btn btn-text" disabled={action.busy}
                  onClick={() => (r.volunteer ? run('promote_volunteer_standby', { p_volunteer_id: r.member_id }, `${r.display_name} is on the list.`) : run('promote_event_standby', { p_member_id: r.member_id }, `${r.display_name} is on the list.`))}>
                  Move onto the list<span className="visually-hidden">: {r.display_name}</span></button>}
              </li>
            ))}
          </ul>
        </div>
      )}
    </>
  );
}

function Step({ done, title, children }: { done: boolean; title: string; children: ReactNode }) {
  return (
    <li className={`drive-step${done ? ' is-done' : ''}`}>
      <h2>{title}{done && <span className="visually-hidden"> (done)</span>}</h2>
      {children}
    </li>
  );
}

/** The briefing pack, as everyone going reads it. */
function BriefView({ b }: { b: Brief }) {
  return (
    <dl className="drive-brief">
      <div><dt>Report at</dt><dd>{b.reporting_point}{b.map_url && <> · <a href={b.map_url} target="_blank" rel="noopener noreferrer">Map</a></>}</dd></div>
      {b.dress_code && <div><dt>Wear</dt><dd>{b.dress_code}</dd></div>}
      {b.bring && <div><dt>Bring</dt><dd>{b.bring}</dd></div>}
      <div><dt>On the day</dt><dd>{b.contact}</dd></div>
      {b.group_url && <div><dt>Drive group</dt><dd><a href={b.group_url} target="_blank" rel="noopener noreferrer">Join the group</a></dd></div>}
      {b.notes && <div><dt>Also</dt><dd>{b.notes}</dd></div>}
    </dl>
  );
}

/** The POC writes the pack before marking the briefing done; a change later reaches everyone going. */
function BriefStep({ d, brief, action, editable }: { d: Drive; brief: Brief | null; action: Action; editable: boolean }) {
  const [editing, setEditing] = useState(false);
  if (brief && !editing) {
    return (
      <div className="drive-brief-desk">
        <BriefView b={brief} />
        {editable && <button type="button" className="btn btn-secondary" onClick={() => setEditing(true)}>Change the briefing</button>}
      </div>
    );
  }
  if (!editable) return brief ? null : <p className="muted">No briefing pack was written.</p>;
  return <BriefForm d={d} brief={brief} action={action} onDone={() => setEditing(false)} onCancel={brief ? () => setEditing(false) : undefined} />;
}

function BriefForm({ d, brief, action, onDone, onCancel }: { d: Drive; brief: Brief | null; action: Action; onDone: () => void; onCancel?: () => void }) {
  const [f, setF] = useState({
    point: brief?.reporting_point ?? '', map: brief?.map_url ?? '', dress: brief?.dress_code ?? '', bring: brief?.bring ?? '',
    contact: brief?.contact ?? '', group: brief?.group_url ?? '', notes: brief?.notes ?? ''
  });
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }));
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const ok = await action.run(() => rpc('save_drive_brief', {
      p_drive_id: d.drive_id, p_reporting_point: f.point, p_contact: f.contact, p_map_url: f.map.trim() || null, p_dress_code: f.dress,
      p_bring: f.bring, p_group_url: f.group.trim() || null, p_notes: f.notes
    }), d.briefed_at ? 'Briefing saved. Everyone going has been told it changed.' : 'Briefing saved. Mark it done once everyone has been briefed.');
    if (ok) onDone();
  };
  return (
    <form className="form drive-brief-form" onSubmit={(e) => void submit(e)} aria-label="Briefing pack">
      <Field label="Where to report" hint="The gate, room or landmark, and the time to be there.">
        <input type="text" value={f.point} onChange={set('point')} required minLength={3} maxLength={200} />
      </Field>
      <Field label="Map link (optional)" hint="https://…">
        <input type="url" value={f.map} onChange={set('map')} placeholder="https://" maxLength={500} />
      </Field>
      <Field label="What to wear (optional)">
        <input type="text" value={f.dress} onChange={set('dress')} maxLength={200} />
      </Field>
      <Field label="What to bring (optional)">
        <input type="text" value={f.bring} onChange={set('bring')} maxLength={300} />
      </Field>
      <Field label="Who to call on the day" hint="Only people going see this.">
        <input type="text" value={f.contact} onChange={set('contact')} required minLength={3} maxLength={200} />
      </Field>
      <Field label="Drive group link (optional)" hint="https://…">
        <input type="url" value={f.group} onChange={set('group')} placeholder="https://" maxLength={500} />
      </Field>
      <Field label="Anything else (optional)" hint="Do’s and don’ts, the curriculum, answers to questions.">
        <textarea value={f.notes} onChange={set('notes')} rows={3} maxLength={1000} />
      </Field>
      <div className="actions">
        <button type="submit" className="btn btn-primary" disabled={action.busy}>Save briefing</button>
        {onCancel && <button type="button" className="btn btn-text" onClick={onCancel}>Cancel</button>}
      </div>
    </form>
  );
}

/** Check-in by role: each shift with its people and backups, so a gap shows at a glance. */
function RegisterByRole({ d, going, shifts, members, now, action }: {
  d: Drive; going: RegisterRow[]; shifts: Shift[]; members: ShiftMember[]; now: number; action: Action;
}) {
  const entry = (r: RegisterRow) => <RegisterEntry key={r.member_id} d={d} r={r} now={now} action={action} />;
  if (shifts.length === 0) return <ul className="register">{going.map(entry)}</ul>;
  const placed = new Set<string>();
  const groups = shifts.map((s) => {
    const people = going.filter((r) => !placed.has(r.member_id) && members.some((m) => m.shift_id === s.shift_id && m.member_id === r.member_id && !m.backup));
    people.forEach((r) => placed.add(r.member_id));
    const backups = going.filter((r) => members.some((m) => m.shift_id === s.shift_id && m.member_id === r.member_id && m.backup));
    return { s, people, backups };
  });
  const rest = going.filter((r) => !placed.has(r.member_id));
  return (
    <div className="register-groups">
      {groups.map(({ s, people, backups }) => {
        const arrived = people.filter((r) => r.arrived_at).length;
        const short = d.status === 'open' && now >= new Date(s.starts_at).getTime() && arrived < s.places;
        return (
          <section key={s.shift_id} className={`register-group${short ? ' is-short' : ''}`} aria-label={`${s.role}, ${shiftTimes(s)}`}>
            <h4>{s.role}<span className="register-group-meta">{shiftTimes(s)} · {arrived} of {s.places} arrived</span></h4>
            {short && <p className="register-gap">{s.places - arrived === 1 ? '1 place' : `${s.places - arrived} places`} not covered{backups.length ? `. Backups: ${backups.map((b) => b.display_name).join(', ')}` : ''}.</p>}
            {!short && backups.length > 0 && <p className="muted">Backups: {backups.map((b) => b.display_name).join(', ')}</p>}
            {people.length === 0 ? <p className="muted">Nobody on this role.</p> : <ul className="register">{people.map(entry)}</ul>}
          </section>
        );
      })}
      {rest.length > 0 && (
        <section className="register-group" aria-label="Not on a role">
          <h4>Not on a role</h4>
          <ul className="register">{rest.map(entry)}</ul>
        </section>
      )}
    </div>
  );
}

function RegisterEntry({ d, r, now, action }: { d: Drive; r: RegisterRow; now: number; action: Action }) {
  const [editing, setEditing] = useState(false);
  const [arrived, setArrived] = useState(hhmm(r.arrived_at));
  const [left, setLeft] = useState(hhmm(r.left_at));
  const open = d.status === 'open';
  const started = now >= new Date(d.starts_at).getTime() - 2 * HOUR;
  const record = (arrivedAt: string, leftAt: string | null, success: string) =>
    action.run(() => (r.volunteer
      ? rpc('record_volunteer_attendance', { p_drive_id: d.drive_id, p_volunteer_id: r.member_id, p_arrived_at: arrivedAt, p_left_at: leftAt })
      : rpc('record_drive_attendance', { p_drive_id: d.drive_id, p_member_id: r.member_id, p_arrived_at: arrivedAt, p_left_at: leftAt })), success);
  const [phone, setPhone] = useState<string | null>(null);
  const phoneAction = useAction();
  const nowIso = new Date().toISOString();

  let outcome = '';
  if (r.attendance_outcome === 'counted') outcome = hoursText(r.hours);
  else if (r.attendance_outcome === 'late_not_counted') outcome = 'Late without notice · not counted';
  else if (r.rsvp_outcome === 'no_show') outcome = 'No-show';

  return (
    <li className="register-row">
      <div className="register-who">
        <span className="register-name">{r.display_name}</span>
        <span className="register-flags">
          {r.volunteer && <span>On-field volunteer</span>}
          {r.under18 && <span className="register-flag">{r.consent_in ? 'Under 18' : 'Under 18, consent not in yet'}</span>}
          {r.confirmed_at && <span>Confirmed</span>}
          {r.late_notice_at && <span className="register-flag">Said running late{r.late_minutes ? (r.late_minutes === 30 ? ' (30 minutes or more)' : ` (about ${r.late_minutes} minutes)`) : ''}</span>}
          {r.on_no_show_list
            ? <span className="register-flag">On the no-show list{r.past_no_shows > 0 ? ` (missed ${r.past_no_shows})` : ''}</span>
            : r.past_no_shows > 0 && <span className="register-flag">Missed {r.past_no_shows} before</span>}
        </span>
      </div>
      <p className="register-times">
        {r.arrived_at ? `Arrived ${clock(r.arrived_at)}` : 'Not arrived'}{r.left_at ? ` · left ${clock(r.left_at)}` : ''}
        {outcome && <> · <strong>{outcome}</strong></>}
      </p>
      {r.volunteer && open && (phone === '' ? <p className="muted">No phone number. We don’t ask under-18s for one until a parent agrees.</p>
        : phone ? <p><a className="btn btn-text" href={`tel:${phone}`}>Call {phone}</a></p>
        : <div className="actions"><button type="button" className="btn btn-text" disabled={phoneAction.busy}
            onClick={() => void phoneAction.run(async () => {
              const got = await rpc<{ phone: string | null }>('drive_volunteer_phone', { p_drive_id: d.drive_id, p_volunteer_id: r.member_id });
              setPhone(got.phone ?? '');
            }, 'Contact checked.')}>Show phone number<span className="visually-hidden">: {r.display_name}</span></button></div>)}
      <Notice notice={phoneAction.notice} celebratesItself />
      {open && d.briefed_at && started && !editing && (
        <div className="actions">
          {!r.arrived_at && <button type="button" className="btn btn-primary" disabled={action.busy} aria-label={`Arrived: ${r.display_name}`} onClick={() => void record(nowIso, null, `${r.display_name} arrived.`)}>Arrived</button>}
          {r.arrived_at && !r.left_at && <button type="button" className="btn btn-primary" disabled={action.busy} aria-label={`Left: ${r.display_name}`} onClick={() => void record(r.arrived_at!, nowIso, `${r.display_name} left.`)}>Left</button>}
          <button type="button" className="btn btn-text" onClick={() => setEditing(true)}>{r.arrived_at ? 'Change times' : 'Enter times'}<span className="visually-hidden">: {r.display_name}</span></button>
        </div>
      )}
      {editing && (
        <form className="register-edit" onSubmit={(e) => { e.preventDefault(); void record(onDriveDay(d, arrived), left ? onDriveDay(d, left) : null, 'Times saved.').then((ok) => ok && setEditing(false)); }}>
          <Field label="Arrived"><input type="time" value={arrived} onChange={(e) => setArrived(e.target.value)} required /></Field>
          <Field label="Left"><input type="time" value={left} onChange={(e) => setLeft(e.target.value)} /></Field>
          <div className="actions">
            <button type="submit" className="btn btn-primary" disabled={action.busy}>Save times</button>
            {r.arrived_at && <button type="button" className="btn btn-danger" disabled={action.busy}
              onClick={() => void action.run(() => (r.volunteer
                ? rpc('record_volunteer_attendance', { p_drive_id: d.drive_id, p_volunteer_id: r.member_id, p_arrived_at: null })
                : rpc('remove_drive_attendance', { p_drive_id: d.drive_id, p_member_id: r.member_id })), 'Attendance removed.').then((ok) => ok && setEditing(false))}>Remove</button>}
            <button type="button" className="btn btn-text" onClick={() => setEditing(false)}>Cancel</button>
          </div>
        </form>
      )}
    </li>
  );
}

/** Volunteers see the area, date and places left. The address comes with a place (api.volunteer_drives). */
function VolunteersOpen({ d, coming, editable, action, sites }: { d: Drive; coming: number; editable: boolean; action: Action; sites: DriveSite[] }) {
  const [area, setArea] = useState(d.volunteer_area ?? '');
  const [site, setSite] = useState('');
  const save = (open: boolean, success: string) =>
    void action.run(() => rpc('set_drive_volunteers', { p_drive_id: d.drive_id, p_open: open, p_area: area }), success);
  if (!editable) return <p>{d.volunteers_welcome ? `${coming} on-field ${coming === 1 ? 'volunteer' : 'volunteers'} signed up.` : 'This was for members only.'}</p>;
  // Planned before drives came from the Places page: give it its location first.
  if (d.kind === 'drive' && !d.site_id) return (
    <form className="form" onSubmit={(e) => { e.preventDefault(); void action.run(() => rpc('link_place', { p_kind: 'drive', p_ref_id: d.drive_id, p_place_id: site }), 'Location set.'); }}>
      <p>{d.volunteers_welcome ? `Open to on-field volunteers. ${coming} signed up.` : 'Only members can see this drive now.'} Choose its location from the Places page {d.volunteers_welcome ? 'to keep its address up to date' : 'before opening it to volunteers'}. This replaces the address typed for it.</p>
      <Field label="Location"><SiteSelect sites={sites} value={site} onChange={setSite} required none="Choose a location" /></Field>
      <div className="actions"><button type="submit" className="btn btn-primary" disabled={action.busy || !site}>Use this location</button></div>
    </form>
  );
  return (<>
    <form className="form" onSubmit={(e) => { e.preventDefault(); save(true, d.volunteers_welcome ? 'Area saved.' : 'Open to volunteers.'); }}>
      <p>{d.volunteers_welcome ? `Open to on-field volunteers. ${coming} signed up. They share this drive’s places and waitlist with members.` : 'Only members can see this drive now. Opening it lets approved on-field volunteers join.'}</p>
      <Field label="Area volunteers see" hint="The neighbourhood, not the address. The address shows once they have a place. Keep it out of the title too.">
        <input type="text" value={area} onChange={(e) => setArea(e.target.value)} minLength={2} maxLength={80} required />
      </Field>
      <div className="actions">
        <button type="submit" className={`btn ${d.volunteers_welcome ? 'btn-secondary' : 'btn-primary'}`} disabled={action.busy || (!!d.volunteers_welcome && area.trim() === d.volunteer_area)}>{d.volunteers_welcome ? 'Save the area' : 'Open to volunteers'}</button>
        {d.volunteers_welcome && coming === 0 && <button type="button" className="btn btn-text" disabled={action.busy} onClick={() => save(false, 'Members only again.')}>Close to volunteers</button>}
      </div>
    </form>
    {d.volunteers_welcome && d.volunteer_area && <ShareDrive id={d.drive_id} kind={d.kind} area={d.volunteer_area} startsAt={d.starts_at} />}
  </>);
}

function PhotoLink({ d, action }: { d: Drive; action: Action }) {
  const [url, setUrl] = useState(d.photo_url ?? '');
  if (d.status === 'cancelled') return null;
  return (
    <form className="form" onSubmit={(e) => { e.preventDefault(); void action.run(() => rpc('set_drive_photo_link', { p_drive_id: d.drive_id, p_url: url }), 'Photo link saved.'); }}>
      <Field label="Photo folder link" hint="A shared folder (https://…). Photos stay with the NGO, never on personal accounts.">
        <input type="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://" />
      </Field>
      <button type="submit" className="btn btn-secondary" disabled={action.busy || url === (d.photo_url ?? '')}>Save link</button>
    </form>
  );
}

/**
 * The drive's feedback for its managers (VM spec, "Feedback summary"): how many of those who came
 * replied, the spread of ratings, the comments, and who has not replied yet, with one reminder a
 * day for 14 days after the drive (api.remind_drive_feedback, migration 6300).
 */
function FeedbackSummary({ d, feedback, register, action }: { d: Drive; feedback: Feedback[]; register: RegisterRow[]; action: Action }) {
  const me = useProfile().member.memberId;
  const came = register.filter((r) => r.arrived_at);
  const sent = new Set(feedback.map((f) => f.member_id));
  // You are never reminded by yourself (the server skips you too).
  // On-field volunteers can't be reminded yet.
  const missing = came.filter((r) => !sent.has(r.member_id) && r.member_id !== me && !r.volunteer);
  const now = Date.now();
  const ended = now >= Date.parse(d.ends_at);
  const inWindow = ended && now < Date.parse(d.ends_at) + 14 * 864e5 && d.status !== 'cancelled';
  const remindedAt = d.feedback_reminded_at ? Date.parse(d.feedback_reminded_at) : 0;
  const canRemind = inWindow && missing.length > 0 && now - remindedAt >= 864e5;
  const remind = (
    <>
      {canRemind && (
        <button type="button" className="btn btn-secondary" disabled={action.busy}
          onClick={() => void action.run(() => rpc('remind_drive_feedback', { p_drive_id: d.drive_id }),
            `Reminder sent to ${missing.length === 1 ? '1 person' : `${missing.length} people`}.`)}>
          {missing.length === 1 ? 'Remind the 1 person who hasn’t replied' : `Remind the ${missing.length} people who haven’t replied`}
        </button>
      )}
      {inWindow && missing.length > 0 && !canRemind && remindedAt > 0 && (
        <p className="field-hint">Reminded {new Date(remindedAt).toLocaleString('en-IN', { weekday: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' })}. You can remind again a day later.</p>
      )}
    </>
  );
  if (feedback.length === 0) {
    return (
      <div className="drive-feedback-summary">
        <p className="muted">{ended ? (came.length ? `No feedback yet from the ${came.length === 1 ? '1 person' : `${came.length} people`} who came.` : 'No one was checked in, so there is no one to ask.')
          : 'No feedback yet. Everyone who comes gets the form once the drive ends.'}</p>
        {remind}
      </div>
    );
  }
  const avg = feedback.reduce((sum, f) => sum + f.rating, 0) / feedback.length;
  const counts = [5, 4, 3, 2, 1].map((n) => ({ n, count: feedback.filter((f) => f.rating === n).length }));
  const most = Math.max(...counts.map((c) => c.count));
  const low = feedback.filter((f) => f.rating <= 2).length;
  const comments = feedback.filter((f) => f.went_well || f.improve);
  return (
    <div className="drive-feedback-summary">
      <p><strong>{avg.toFixed(1)} out of 5</strong> from {feedback.length} of the {came.length || feedback.length} who came
        {came.length > 0 && ` (${Math.round((feedback.length / came.length) * 100)}% replied)`}.
        {low > 0 && <> <strong className="text-late">{low === 1 ? '1 rating' : `${low} ratings`} of 2 or less</strong>: read what they said.</>}</p>
      <ul className="rating-bars" aria-label="Ratings">
        {counts.map((c) => (
          <li key={c.n}>
            <span className="rating-bars-n">{c.n} ★</span>
            <span className="rating-bars-track" aria-hidden="true"><span style={{ width: most ? `${(c.count / most) * 100}%` : '0%' }} /></span>
            <span className="rating-bars-count">{c.count}<span className="visually-hidden"> {c.count === 1 ? 'rating' : 'ratings'}</span></span>
          </li>
        ))}
      </ul>
      <DataTable caption="Feedback comments" headers={['Rating', 'What went well', 'What should change']} empty=""
        rows={[...comments].sort((x, y) => x.rating - y.rating).map((f) => [String(f.rating), f.went_well || '—', f.improve || '—'])} />
      {comments.length === 0 && <p className="muted">No written comments.</p>}
      {missing.length > 0 && <p className="muted">Not replied yet: {missing.map((r) => r.display_name).join(', ')}.</p>}
      {remind}
    </div>
  );
}

function CancelDrive({ d, action }: { d: Drive; action: Action }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  if (!open) return <div className="actions"><button type="button" className="btn btn-danger" onClick={() => setOpen(true)}>Cancel this {d.kind}</button></div>;
  return (
    <section className="card" aria-labelledby="cancel-heading">
      <h2 id="cancel-heading">Cancel this {d.kind}</h2>
      <p className="muted">Everyone going is told straight away, with your reason.</p>
      <form className="form" onSubmit={(e) => { e.preventDefault(); void action.run(() => rpc('cancel_drive', { p_drive_id: d.drive_id, p_reason: reason }), `${d.kind === 'event' ? 'Event' : 'Drive'} cancelled.`); }}>
        <Field label="Reason (10+ characters)"><input type="text" value={reason} onChange={(e) => setReason(e.target.value)} minLength={10} maxLength={500} required /></Field>
        <div className="actions">
          <button type="submit" className="btn btn-danger" disabled={action.busy}>Cancel it</button>
          <button type="button" className="btn btn-text" onClick={() => setOpen(false)}>Keep it</button>
        </div>
      </form>
    </section>
  );
}
