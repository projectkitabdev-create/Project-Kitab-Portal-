import { useEffect, useState, type CSSProperties, type FormEvent, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { useProfile, useSession } from '../lib/session';
import { rows, rpc, useAction, useLoad } from '../lib/data';
import { departmentName, useDepartments } from '../lib/useDepartments';
import { departmentColour } from '../lib/departmentColours';
import { DataTable, Field, Notice, PageHeader, Status } from '../components/Ui';
import { EmptyState, ErrorState, SkeletonList } from '../components/States';
import type { RosterRow } from '../components/TaskForm';
import { Drawer } from '../components/Drawer';

export type Drive = {
  drive_id: string; department_id: string; kind: 'drive' | 'event'; title: string; location: string; starts_at: string; ends_at: string;
  details: string; capacity: number | null; poc_member_id: string; status: 'open' | 'completed' | 'cancelled'; briefed_at: string | null;
  reminders_sent_at: string | null; photo_url: string | null; closed_at: string | null; cancel_reason: string | null;
};
type Rsvp = { drive_id: string; member_id: string; status: 'going' | 'cancelled'; confirmed_at: string | null; late_notice_at: string | null; cancelled_late: boolean; outcome: string | null };
type Attendance = { drive_id: string; member_id: string; arrived_at: string; left_at: string | null; hours: number | null; outcome: string | null };
type Feedback = { drive_id: string; member_id: string; rating: number; went_well: string; improve: string; submitted_at: string };
type Count = { drive_id: string; going: number; confirmed: number };
type RegisterRow = {
  member_id: string; display_name: string; rsvp_status: string; confirmed_at: string | null; late_notice_at: string | null; cancelled_late: boolean;
  arrived_at: string | null; left_at: string | null; hours: number | null; attendance_outcome: string | null; rsvp_outcome: string | null; past_no_shows: number; on_no_show_list: boolean;
};
type Action = ReturnType<typeof useAction>;

const HOUR = 3600e3;
const DRIVE_COLUMNS = 'drive_id, department_id, kind, title, location, starts_at, ends_at, details, capacity, poc_member_id, status, briefed_at, reminders_sent_at, photo_url, closed_at, cancel_reason';

const day = (iso: string) => new Intl.DateTimeFormat('en-IN', { day: 'numeric' }).format(new Date(iso));
const month = (iso: string) => new Intl.DateTimeFormat('en-IN', { month: 'short' }).format(new Date(iso));
const weekday = (iso: string) => new Intl.DateTimeFormat('en-IN', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date(iso));
const clock = (iso: string) => new Intl.DateTimeFormat('en-IN', { hour: 'numeric', minute: '2-digit' }).format(new Date(iso));
const hhmm = (iso: string | null) => { if (!iso) return ''; const d = new Date(iso); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
/** "HH:MM" on the drive's own day, as an ISO timestamp. */
const onDriveDay = (d: Drive, time: string) => { const at = new Date(d.starts_at); const [h, m] = time.split(':').map(Number); at.setHours(h, m, 0, 0); return at.toISOString(); };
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
  return open ? <DriveDesk key={open} driveId={open} /> : <DriveList />;
}

function DriveList() {
  const { me, planIn, manages } = useDriveRights();
  const [planning, setPlanning] = useState(false);
  const { data, error, loading, reload } = useLoad(async () => {
    const since = new Date(Date.now() - 45 * 24 * HOUR).toISOString();
    const [drives, rsvps, attendance, feedback, counts] = await Promise.all([
      rows<Drive>(supabase.from('drives').select(DRIVE_COLUMNS).gte('starts_at', since).order('starts_at').range(0, 199)),
      rows<Rsvp>(supabase.from('drive_rsvps').select('drive_id, member_id, status, confirmed_at, late_notice_at, cancelled_late, outcome').eq('member_id', me)),
      rows<Attendance>(supabase.from('drive_attendance').select('drive_id, member_id, arrived_at, left_at, hours, outcome').eq('member_id', me)),
      rows<Feedback>(supabase.from('drive_feedback').select('drive_id, member_id, rating, went_well, improve, submitted_at').eq('member_id', me)),
      rpc<Count[]>('drive_going_counts')
    ]);
    const mine = <T extends { member_id: string }>(list: T[]) => list.filter((x) => x.member_id === me);
    return { drives, rsvps: mine(rsvps), attendance: mine(attendance), feedback: mine(feedback), counts: counts ?? [] };
  }, [me]);
  const action = useAction(reload);

  if (error && !data) return <div className="page box"><ErrorState message={error} onRetry={() => void reload()} /></div>;
  const now = Date.now();
  const all = [...(data?.drives ?? [])].sort((x, y) => x.starts_at.localeCompare(y.starts_at));
  const upcoming = all.filter((d) => d.status !== 'completed' && new Date(d.ends_at).getTime() > now && !(d.status === 'cancelled' && !data?.rsvps.some((r) => r.drive_id === d.drive_id)));
  const earlier = all.filter((d) => !upcoming.includes(d) && d.status !== 'cancelled').reverse();   // newest first
  const myRsvp = (d: Drive) => data?.rsvps.find((r) => r.drive_id === d.drive_id);
  const myAtt = (d: Drive) => data?.attendance.find((a) => a.drive_id === d.drive_id);
  const goingSoon = upcoming.filter((d) => d.status === 'open' && myRsvp(d)?.status === 'going');
  const toConfirm = goingSoon.filter((d) => !myRsvp(d)?.confirmed_at && new Date(d.starts_at).getTime() - now <= 48 * HOUR);
  const hours = (data?.attendance ?? []).filter((a) => a.outcome === 'counted').reduce((sum, a) => sum + Number(a.hours ?? 0), 0);
  const feedbackDue = all.filter((d) => myAtt(d) && !data?.feedback.some((f) => f.drive_id === d.drive_id) && (d.status === 'completed' || new Date(d.ends_at).getTime() <= now));
  const card = (d: Drive) => (
    <li key={d.drive_id}>
      <DriveCard d={d} now={now} manage={manages(d)} action={action}
        rsvp={data!.rsvps.find((r) => r.drive_id === d.drive_id)} att={data!.attendance.find((a) => a.drive_id === d.drive_id)}
        fb={data!.feedback.find((f) => f.drive_id === d.drive_id)} count={data!.counts.find((c) => c.drive_id === d.drive_id)} />
    </li>
  );

  return (
    <div className="page box">
      <PageHeader eyebrow="On the ground" title="Drives and events"
        action={planIn.length > 0 ? <button type="button" className="btn btn-primary" onClick={() => setPlanning(true)}>Plan a drive</button> : undefined}
        lead="Say you’re going, confirm in the last two days, and mark your arrival with the POC. Your hours are added from the attendance register." />
      {!planning && <Notice notice={action.notice} />}
      {planIn.length > 0 && planning && (
        <Drawer label="Plan a drive" onClose={() => setPlanning(false)}>
          <button type="button" className="btn btn-secondary drawer-close" onClick={() => setPlanning(false)}>Close<span className="visually-hidden"> the form</span></button>
          <Notice notice={action.notice} />
          <PlanDriveForm depts={planIn} action={action} onDone={() => setPlanning(false)} />
        </Drawer>
      )}
      {loading && !data ? <SkeletonList label="Loading drives" /> : (
        <>
          <section className="stats" aria-label="Summary">
            <div className="stat">
              <span className="stat-label">Coming up</span>
              <span className="stat-n">{upcoming.filter((d) => d.status === 'open').length}</span>
              <span className="stat-hint">Drives and events open to everyone</span>
            </div>
            <div className={`stat${toConfirm.length ? ' is-alert' : ''}`}>
              <span className="stat-label">You’re going</span>
              <span className="stat-n">{goingSoon.length}</span>
              <span className="stat-hint">{toConfirm.length ? `${toConfirm.length} to confirm now` : goingSoon.length ? 'Nothing to confirm yet' : 'Pick one below'}</span>
            </div>
            <div className="stat">
              <span className="stat-label">Your hours</span>
              <span className="stat-n">{hours}</span>
              <span className="stat-hint">From drives in the last 45 days</span>
            </div>
            <div className={`stat${feedbackDue.length ? ' is-alert' : ''}`}>
              <span className="stat-label">Feedback to give</span>
              <span className="stat-n">{feedbackDue.length}</span>
              <span className="stat-hint">{feedbackDue.length ? 'Tell the POC how it went' : 'All sent'}</span>
            </div>
          </section>
          <section aria-labelledby="upcoming-heading">
            <h2 id="upcoming-heading">Coming up</h2>
            {upcoming.length === 0
              ? <EmptyState title="No drives planned yet">When a department plans a drive or event, it appears here for everyone.</EmptyState>
              : <ul className="drive-list">{upcoming.map(card)}</ul>}
          </section>
          {earlier.length > 0 && (
            <section aria-labelledby="earlier-heading">
              <h2 id="earlier-heading">Earlier</h2>
              <ul className="drive-list">{earlier.map(card)}</ul>
            </section>
          )}
        </>
      )}
    </div>
  );
}

function DriveCard({ d, now, rsvp, att, fb, count, manage, action }: {
  d: Drive; now: number; rsvp?: Rsvp; att?: Attendance; fb?: Feedback; count?: Count; manage: boolean; action: Action;
}) {
  const { byId } = useDepartments();
  const start = new Date(d.starts_at).getTime();
  const end = new Date(d.ends_at).getTime();
  const going = rsvp?.status === 'going';
  const full = d.capacity != null && (count?.going ?? 0) >= d.capacity;
  const call = (name: string, success: string, extra: Record<string, unknown> = {}) =>
    void action.run(() => rpc(name, { p_drive_id: d.drive_id, ...extra }), success);
  const [pullingOut, setPullingOut] = useState(false);

  let state = '';
  if (d.status === 'cancelled') state = `Cancelled: ${d.cancel_reason ?? ''}`;
  else if (att?.outcome === 'counted') state = `You came · ${hoursText(att.hours)} added`;
  else if (att?.outcome === 'late_not_counted') state = 'You arrived more than 15 minutes late without telling anyone, so this drive doesn’t count.';
  else if (rsvp?.outcome === 'no_show') state = 'You said you were going but weren’t marked as arriving.';
  else if (att) state = att.left_at ? 'Your attendance is recorded. Hours are added when the POC closes the drive.' : 'You’re marked as arrived. Check out with the POC when you leave.';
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

  return (
    <article className={`drive${d.status === 'cancelled' ? ' is-cancelled' : ''}`} style={{ '--c': departmentColour(byId, d.department_id) } as CSSProperties}
      aria-labelledby={`drive-${d.drive_id}`}>
      <p className="drive-date" aria-hidden="true"><span className="drive-day">{day(d.starts_at)}</span><span className="drive-month">{month(d.starts_at)}</span></p>
      <div className="drive-body">
        <div className="drive-head">
          <h3 id={`drive-${d.drive_id}`}>{d.title}</h3>
          {d.kind === 'event' && <span className="drive-kind">Event</span>}
          {d.status !== 'open' && <Status value={d.status} />}
        </div>
        <p className="drive-when">{weekday(d.starts_at)}, {clock(d.starts_at)} to {clock(d.ends_at)}</p>
        <p className="drive-where">{d.location} · {departmentName(byId, d.department_id)}</p>
        <p className="drive-count">
          {count?.going ?? 0} going{d.capacity != null ? ` of ${d.capacity} places` : ''}
          {full && d.status === 'open' && !going ? ' · full' : ''}
        </p>
        {d.details && <p className="drive-details">{d.details}</p>}
        {state && <p className="drive-state">{state}</p>}
        {d.photo_url && <p><a href={d.photo_url} target="_blank" rel="noopener noreferrer">Drive photos</a></p>}

        {pullingOut ? (
          <div className="drive-confirm" role="group" aria-label="Pull out of this drive">
            <p>{late ? 'This is under 24 hours’ notice, so it’s recorded as a late cancellation. The POC will be told.' : 'You can join again later if there’s space.'}</p>
            <div className="actions">
              <button type="button" className="btn btn-danger" disabled={action.busy}
                onClick={() => { setPullingOut(false); call('rsvp_drive', 'You’ve pulled out.', { p_going: false }); }}>Yes, I can’t come</button>
              <button type="button" className="btn btn-text" onClick={() => setPullingOut(false)}>Keep my place</button>
            </div>
          </div>
        ) : (
          <div className="actions">
            {canJoin && <button type="button" className="btn btn-primary" disabled={action.busy || full}
              onClick={() => call('rsvp_drive', 'You’re going. Watch for the briefing.', { p_going: true })}>{full ? 'Full' : 'I’m going'}</button>}
            {canConfirm && <button type="button" className="btn btn-primary" disabled={action.busy} onClick={() => call('confirm_drive', 'Thanks for confirming.')}>Still coming</button>}
            {canLate && <button type="button" className="btn btn-secondary" disabled={action.busy} onClick={() => call('tell_drive_running_late', 'The POC knows you’re running late.')}>Running late</button>}
            {canPullOut && <button type="button" className="btn btn-text" onClick={() => setPullingOut(true)}>Can’t come</button>}
            {manage && d.status !== 'cancelled' && <Link className="btn btn-secondary" to={`/drives?drive=${encodeURIComponent(d.drive_id)}`}>Run this {d.kind}<span className="visually-hidden">: {d.title}</span></Link>}
          </div>
        )}
        {canFeedback && <FeedbackForm d={d} action={action} />}
        {fb && <p className="muted">You rated this {d.kind} {fb.rating} out of 5. Thank you.</p>}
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

type DriveSite = { place_id: string; name: string; area: string | null; city: string; ready: boolean; in_launch: boolean };

function PlanDriveForm({ depts, action, onDone }: { depts: string[]; action: Action; onDone: () => void }) {
  const { me } = useDriveRights();
  const { byId } = useDepartments();
  const sorted = [...depts].sort((a, b) => departmentName(byId, a).localeCompare(departmentName(byId, b)));
  const [dept, setDept] = useState(sorted.find((d) => d === 'volunteer_management') ?? sorted[0]);
  const [f, setF] = useState({ kind: 'drive', title: '', location: '', date: '', start: '10:00', end: '12:00', capacity: '', poc: me, details: '', site: '' });
  const [roster, setRoster] = useState<RosterRow[]>([]);
  // Sites from the places register (feature G). Picking one fills in the location; drives in a city
  // at Set up or Pilot should name their site so they count towards the pilot.
  const [sites, setSites] = useState<DriveSite[]>([]);
  useEffect(() => {
    let live = true;
    rpc<DriveSite[]>('drive_sites').then((r) => { if (live) setSites(Array.isArray(r) ? r : []); }).catch(() => { if (live) setSites([]); });
    return () => { live = false; };
  }, []);
  const site = sites.find((s) => s.place_id === f.site);
  useEffect(() => {
    let live = true;
    rpc<RosterRow[]>('department_roster', { p_department_id: dept }).then((r) => { if (live) setRoster(r ?? []); }).catch(() => { if (live) setRoster([]); });
    return () => { live = false; };
  }, [dept]);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const at = (t: string) => new Date(`${f.date}T${t}`).toISOString();
    const ok = await action.run(() => rpc('create_drive', {
      p_department_id: dept, p_kind: f.kind, p_title: f.title, p_location: f.location, p_starts_at: at(f.start), p_ends_at: at(f.end),
      p_details: f.details, p_capacity: f.capacity ? Number(f.capacity) : null, p_poc_member_id: f.poc, p_site_id: f.site || null
    }), `${f.kind === 'event' ? 'Event' : 'Drive'} planned.`);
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
          <Field label="Type">
            <select value={f.kind} onChange={set('kind')}><option value="drive">Drive</option><option value="event">Event (MUN, Volfest, …)</option></select>
          </Field>
        </div>
        <Field label="Title"><input type="text" value={f.title} onChange={set('title')} minLength={3} maxLength={120} required /></Field>
        {sites.length > 0 && (
          <Field label="Site" hint={site?.in_launch ? 'This city is in Set up or Pilot: this drive counts towards its pilot.'
            : 'Optional. Required for drives in a city at Set up or Pilot, so they count towards the pilot.'}>
            <select value={f.site} onChange={set('site')}>
              <option value="">No site from the register</option>
              {[...new Set(sites.map((s) => s.city))].map((city) => (
                <optgroup key={city} label={city}>
                  {sites.filter((s) => s.city === city).map((s) => (
                    <option key={s.place_id} value={s.place_id} disabled={!s.ready}>
                      {s.name}{s.area ? `, ${s.area}` : ''}{s.in_launch ? ' (pilot city)' : ''}{s.ready ? '' : ' (needs a coordinator and POC)'}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          </Field>
        )}
        <Field label="Location" hint={f.site ? 'Optional: the site’s name and area are used when this is empty.' : 'The site, and the city or campus.'}>
          <input type="text" value={f.location} onChange={set('location')} minLength={3} maxLength={200} required={!f.site}
            placeholder={site ? [site.name, site.area].filter(Boolean).join(', ') : undefined} />
        </Field>
        <div className="form-row">
          <Field label="Date"><input type="date" value={f.date} onChange={set('date')} required /></Field>
          <Field label="Starts"><input type="time" value={f.start} onChange={set('start')} required /></Field>
          <Field label="Ends" hint="At most 2 hours on location for a drive."><input type="time" value={f.end} onChange={set('end')} required /></Field>
        </div>
        <div className="form-row">
          <Field label="Places" hint="Leave empty for no limit."><input type="number" min={1} max={500} value={f.capacity} onChange={set('capacity')} /></Field>
          <Field label="POC" hint="Owns the drive from start to finish.">
            <select value={f.poc} onChange={set('poc')}>
              <option value={me}>Me</option>
              {roster.filter((r) => r.member_id !== me).map((r) => <option key={r.member_id} value={r.member_id}>{r.display_name}</option>)}
            </select>
          </Field>
        </div>
        <Field label="Details" hint="What to bring, the curriculum, the reporting point."><textarea rows={3} maxLength={2000} value={f.details} onChange={set('details')} /></Field>
        <div className="actions">
          <button type="submit" className="btn btn-primary" disabled={action.busy}>Plan it</button>
          <button type="button" className="btn btn-text" onClick={onDone}>Cancel</button>
        </div>
      </form>
    </>
  );
}

/** The POC's page for one drive: brief, remind, register, close, then photos and feedback. */
function DriveDesk({ driveId }: { driveId: string }) {
  const { manages } = useDriveRights();
  const { byId } = useDepartments();
  const { data, error, loading, reload } = useLoad(async () => {
    const found = (await rows<Drive>(supabase.from('drives').select(DRIVE_COLUMNS).eq('drive_id', driveId))).find((d) => d.drive_id === driveId);
    if (!found) return { drive: null, register: [] as RegisterRow[], feedback: [] as Feedback[] };
    const [register, feedback] = await Promise.all([
      rpc<RegisterRow[]>('drive_register', { p_drive_id: driveId }),
      rows<Feedback>(supabase.from('drive_feedback').select('drive_id, member_id, rating, went_well, improve, submitted_at').eq('drive_id', driveId))
    ]);
    return { drive: found, register: register ?? [], feedback: feedback.filter((x) => x.drive_id === driveId) };
  }, [driveId]);
  const action = useAction(reload);
  const back = <Link className="btn btn-text" to="/drives">Back to all drives</Link>;

  if (error && !data) return <div className="page box">{back}<ErrorState message={error} onRetry={() => void reload()} /></div>;
  if (loading && !data) return <div className="page box"><SkeletonList label="Loading the drive" /></div>;
  const d = data!.drive;
  if (!d || !manages(d)) return <div className="page box">{back}<EmptyState title="Drive not found">Only a drive’s POC and its department’s leaders can run it.</EmptyState></div>;

  const now = Date.now();
  const start = new Date(d.starts_at).getTime();
  const end = new Date(d.ends_at).getTime();
  const going = data!.register.filter((r) => r.rsvp_status === 'going');
  const pulled = data!.register.filter((r) => r.rsvp_status === 'cancelled');
  const open = d.status === 'open';
  const remindOpen = open && now >= start - 48 * HOUR && now < start;
  const call = (name: string, success: string, extra: Record<string, unknown> = {}) =>
    void action.run(() => rpc(name, { p_drive_id: d.drive_id, ...extra }), success);
  const stillOut = going.filter((r) => r.arrived_at && !r.left_at).length;
  const confirmed = going.filter((r) => r.confirmed_at).length;

  return (
    <div className="page box drive-desk" style={{ '--c': departmentColour(byId, d.department_id) } as CSSProperties}>
      {back}
      <PageHeader eyebrow={departmentName(byId, d.department_id)} title={d.title}
        lead={`${weekday(d.starts_at)}, ${clock(d.starts_at)} to ${clock(d.ends_at)} · ${d.location}`} />
      <Notice notice={action.notice} />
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

      <ol className="drive-steps">
        <Step done={going.length > 0} title="Spread the word">
          <p>{going.length} going{d.capacity != null ? ` of ${d.capacity} places` : ''}. Post the drive on the on-field group 7 days before.</p>
        </Step>
        <Step done={!!d.briefed_at} title="Brief everyone">
          <p>Guidelines, do’s and don’ts, the curriculum, every doubt answered, 1–2 days before. No briefing, no drive.</p>
          {d.briefed_at ? <p className="drive-ok">Briefing done.</p>
            : open && <button type="button" className="btn btn-primary" disabled={action.busy} onClick={() => call('mark_drive_briefed', 'Briefing marked as done.')}>Mark briefing done</button>}
        </Step>
        <Step done={going.length > 0 && confirmed === going.length} title="Confirm 48 and 24 hours before">
          <p>{confirmed} of {going.length} have confirmed they’re still coming.</p>
          {open && now < start && (
            <>
              <button type="button" className="btn btn-secondary" disabled={action.busy || !remindOpen} onClick={() => call('send_drive_reminders', 'Reminders sent.')}>Remind those not confirmed</button>
              {!remindOpen && <p className="field-hint">Reminders open 48 hours before the start.</p>}
            </>
          )}
        </Step>
        <Step done={d.status === 'completed'} title="Run it: the register">
          <p>Mark everyone on arrival and when they leave. More than 15 minutes late without telling anyone means the drive doesn’t count.</p>
          {going.length === 0 ? <p className="muted">Nobody has said they’re going yet.</p> : (
            <ul className="register">
              {going.map((r) => <RegisterEntry key={r.member_id} d={d} r={r} now={now} action={action} />)}
            </ul>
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
          <FeedbackSummary feedback={data!.feedback} />
        </Step>
      </ol>

      {open && data!.register.every((r) => !r.arrived_at) && <CancelDrive d={d} action={action} />}
    </div>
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

function RegisterEntry({ d, r, now, action }: { d: Drive; r: RegisterRow; now: number; action: Action }) {
  const [editing, setEditing] = useState(false);
  const [arrived, setArrived] = useState(hhmm(r.arrived_at));
  const [left, setLeft] = useState(hhmm(r.left_at));
  const open = d.status === 'open';
  const started = now >= new Date(d.starts_at).getTime() - 2 * HOUR;
  const record = (arrivedAt: string, leftAt: string | null, success: string) =>
    action.run(() => rpc('record_drive_attendance', { p_drive_id: d.drive_id, p_member_id: r.member_id, p_arrived_at: arrivedAt, p_left_at: leftAt }), success);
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
          {r.confirmed_at && <span>Confirmed</span>}
          {r.late_notice_at && <span className="register-flag">Said running late</span>}
          {r.on_no_show_list
            ? <span className="register-flag">On the no-show list{r.past_no_shows > 0 ? ` (missed ${r.past_no_shows})` : ''}</span>
            : r.past_no_shows > 0 && <span className="register-flag">Missed {r.past_no_shows} before</span>}
        </span>
      </div>
      <p className="register-times">
        {r.arrived_at ? `Arrived ${clock(r.arrived_at)}` : 'Not arrived'}{r.left_at ? ` · left ${clock(r.left_at)}` : ''}
        {outcome && <> · <strong>{outcome}</strong></>}
      </p>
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
              onClick={() => void action.run(() => rpc('remove_drive_attendance', { p_drive_id: d.drive_id, p_member_id: r.member_id }), 'Attendance removed.').then((ok) => ok && setEditing(false))}>Remove</button>}
            <button type="button" className="btn btn-text" onClick={() => setEditing(false)}>Cancel</button>
          </div>
        </form>
      )}
    </li>
  );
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

function FeedbackSummary({ feedback }: { feedback: Feedback[] }) {
  if (feedback.length === 0) return <p className="muted">No feedback yet. Attendees get the form once the drive ends.</p>;
  const avg = feedback.reduce((s, f) => s + f.rating, 0) / feedback.length;
  const notes = (key: 'went_well' | 'improve') => feedback.map((f) => f[key]).filter(Boolean);
  return (
    <div className="drive-feedback-summary">
      <p><strong>{avg.toFixed(1)} out of 5</strong> from {feedback.length} {feedback.length === 1 ? 'volunteer' : 'volunteers'}.</p>
      <DataTable caption="Feedback comments" headers={['What went well', 'What should change']} empty=""
        rows={feedback.filter((f) => f.went_well || f.improve).map((f) => [f.went_well || '—', f.improve || '—'])} />
      {notes('went_well').length + notes('improve').length === 0 && <p className="muted">No written comments.</p>}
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
