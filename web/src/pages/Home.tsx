import { useEffect, useState, type CSSProperties } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { useProfile, useSession } from '../lib/session';
import { rows, useLoad } from '../lib/data';
import { firstName } from '../lib/labels';
import { departmentName, useDepartments } from '../lib/useDepartments';
import { departmentColour } from '../lib/departmentColours';
import { useNextStep } from '../lib/nextStep';
import { freshMilestone, hoursText, loadContribution, markMilestoneSeen, type Contribution } from '../lib/contribution';
import { applies } from '../lib/access';

type Assignment = { assignment_id: string; ref: string | null; member_id: string; department_id: string; title: string; status: string; priority: string | null; due_date: string | null; assigned_at: string };
type MyDrive = { drive_id: string; kind: string; title: string; starts_at: string; ends_at: string; status: string; department_id: string };
type MyRsvp = { drive_id: string; member_id: string; status: string; confirmed_at: string | null };
/** One line of the agenda: a task, or a drive the member said they are going to. */
type Line =
  | { kind: 'task'; key: string; date: string | null; late: boolean; x: Assignment }
  | { kind: 'drive'; key: string; date: string; late: false; d: MyDrive; confirmed: boolean };
type Submission = { assignment_id: string; member_id: string; review_status: string; review_note: string | null; submitted_at: string; reviewed_at?: string | null; revision_number: number };
type OnbTemplate = { template_id: string; scope_type: string; scope_id: string };
type OnbItem = { template_id: string; item_id: string; title: string; required: boolean; sort_order: number };
type OnbRun = { member_id: string; status: string; review_status: string };

const OPEN = ['assigned', 'in_progress', 'changes_requested', 'submitted'];
const VERB: Record<string, string> = { changes_requested: 'Resume', in_progress: 'Continue', assigned: 'Start', submitted: 'View' };
const STATE: Record<string, { text: string; key: string }> = {
  changes_requested: { text: 'Changes requested', key: 'changes' }, in_progress: { text: 'In progress', key: 'doing' },
  assigned: { text: 'Not started', key: 'todo' }, submitted: { text: 'With your reviewer', key: 'review' }
};

/** A read that may be closed to this member: an empty list instead of a broken Home. */
const soft = <T,>(p: Promise<T[]>) => p.catch(() => [] as T[]);

/** Today's date in India as yyyy-mm-dd, re-read every five minutes along with the greeting hour. */
function indiaNow() {
  const now = new Date();
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(now);
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: 'numeric', month: 'numeric', hourCycle: 'h23' }).formatToParts(now);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? 0);
  return { day, hour: get('hour') + get('minute') / 60, month: get('month') };
}
function useIndiaNow() {
  const [now, setNow] = useState(indiaNow);
  useEffect(() => { const id = window.setInterval(() => setNow(indiaNow()), 5 * 60 * 1000); return () => window.clearInterval(id); }, []);
  return now;
}
// ---------------------------------------------------------------- the sky window (from the first Home)
type Phase = 'dawn' | 'day' | 'dusk' | 'night';
type Season = 'monsoon' | 'festive' | 'winter' | 'summer';
const phaseOf = (h: number): Phase => (h >= 5 && h < 8 ? 'dawn' : h >= 8 && h < 16.5 ? 'day' : h >= 16.5 && h < 19.3 ? 'dusk' : 'night');
const seasonOf = (m: number): Season => (m >= 6 && m <= 9 ? 'monsoon' : m === 10 || m === 11 ? 'festive' : m === 12 || m <= 2 ? 'winter' : 'summer');
const PHASE_LABEL: Record<Phase, string> = { dawn: 'Dawn', day: 'Daytime', dusk: 'Dusk', night: 'Night' };
const SEASON_LABEL: Record<Season, string> = { monsoon: 'Monsoon', festive: 'Festival season', winter: 'Winter', summer: 'Summer' };

/** A fixed pseudo-random sequence, so the skyline and stars are the same on every visit. */
function seeded(seed: number) { let s = seed; return () => (s = (s * 16807) % 2147483647) / 2147483647; }
const SKYLINE = (() => {
  const rnd = seeded(7); const spines: { x: number; w: number; h: number; win: number[] }[] = [];
  let x = 0;
  while (x < 1220) {
    const w = 16 + Math.floor(rnd() * 22); const h = 34 + Math.floor(rnd() * 90); const win: number[] = [];
    if (rnd() > 0.35) for (let y = 160 - h + 10; y < 150; y += 16 + Math.floor(rnd() * 10)) if (rnd() > 0.45) win.push(y);
    spines.push({ x, w, h, win }); x += w;
  }
  return spines;
})();
const STARS = (() => { const rnd = seeded(3); return Array.from({ length: 46 }, () => ({ l: rnd() * 100, t: rnd() * 100, d: rnd() * 3 })); })();

/** The sky follows the time of day and the season in India, over a skyline made of books. */
function HomeSky({ hour, season }: { hour: number; season: Season }) {
  const sun = hour >= 5 && hour < 19.3;
  const t = sun ? (hour - 5) / 14.3 : ((hour < 5 ? hour + 24 : hour) - 19.3) / 9.7;
  const top = 70 - Math.sin(Math.PI * t) * 52;
  return (
    <div className="scene" aria-hidden="true">
      <div className="sky" />
      <div className="stars">{STARS.map((s, i) => <i key={i} style={{ left: `${s.l}%`, top: `${s.t}%`, animationDelay: `${s.d}s` }} />)}</div>
      <span className="celestial" style={{ ['--arc' as string]: t.toFixed(3), top: `${top}%` }} />
      <svg className="skyline" viewBox="0 0 1200 160" preserveAspectRatio="xMidYMax slice">
        {SKYLINE.map((b) => (
          <g key={b.x}>
            <rect className="spine" x={b.x} y={160 - b.h} width={b.w - 2} height={b.h} rx="2" />
            <rect className="band" x={b.x + 2} y={160 - b.h + 6} width={b.w - 6} height="2" />
            {b.win.map((y) => <rect key={y} className="win" x={b.x + b.w / 2 - 3} y={y} width="4" height="6" rx="1" />)}
          </g>
        ))}
      </svg>
      {season === 'monsoon' && <div className="rain" />}
      {season === 'festive' && <div className="diyas">{Array.from({ length: 9 }, (_, i) => <span key={i} className="diya" style={{ left: `${6 + i * 11}%`, animationDelay: `${i * 0.13}s` }} />)}</div>}
    </div>
  );
}

const greeting = (h: number) => (h < 5 ? 'Up late' : h < 12 ? 'Good morning' : h < 16.5 ? 'Good afternoon' : 'Good evening');

const dayNumber = (iso: string) => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) / 864e5;
const daysFrom = (today: string, iso: string) => dayNumber(iso.slice(0, 10)) - dayNumber(today);
const shortDate = (iso: string) => new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(iso.slice(0, 10) + 'T00:00:00Z'));
const longToday = (iso: string) => new Intl.DateTimeFormat('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(iso + 'T00:00:00Z'));
const indiaDay = (iso: string) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(iso));
const indiaClock = (iso: string) => new Intl.DateTimeFormat('en-IN', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' }).format(new Date(iso));
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const monthName = (ym: string) => new Intl.DateTimeFormat('en-IN', { month: 'long', timeZone: 'UTC' }).format(new Date(ym + '-01T00:00:00Z'));

/**
 * Home: "Your agenda" (Comp B). A band with the date, the greeting, one sentence on what needs
 * attention and four counts that each open their list; then everything assigned to the member in
 * date order, grouped as overdue, the next two weeks, later, and waiting on others, with the drives
 * they said they are going to; beside it this month against last month, the credit they have earned,
 * and onboarding until it is done. The first thing to do carries the page's only gold button.
 * Every read is the member's own rows through RLS; a read they cannot make shows empty.
 */
export function HomePage() {
  const profile = useProfile();
  const { can } = useSession();
  const { byId } = useDepartments();
  const now = useIndiaNow();
  const fallback = useNextStep();
  const me = profile.member.memberId;
  const unread = profile.unreadNotifications;
  const seesWork = can('work.read.self');

  const { data } = useLoad(async () => {
    const [assignments, submissions, contribution, templates, items, done, runs, rsvps] = await Promise.all([
      seesWork ? soft(rows<Assignment>(supabase.from('work_assignments').select('assignment_id, ref, member_id, department_id, title, status, priority, due_date, assigned_at').eq('member_id', me))) : Promise.resolve([] as Assignment[]),
      seesWork ? soft(rows<Submission>(supabase.from('work_submissions').select('assignment_id, member_id, review_status, review_note, submitted_at, reviewed_at, revision_number').eq('member_id', me).order('revision_number', { ascending: false }))) : Promise.resolve([] as Submission[]),
      loadContribution().catch(() => null as Contribution | null),
      soft(rows<OnbTemplate>(supabase.from('onboarding_templates').select('template_id, scope_type, scope_id').eq('status', 'published'))),
      soft(rows<OnbItem>(supabase.from('onboarding_template_items').select('template_id, item_id, title, required, sort_order').order('sort_order'))),
      soft(rows<{ template_id: string; item_id: string }>(supabase.from('onboarding_item_completions').select('template_id, item_id').eq('member_id', me))),
      soft(rows<OnbRun>(supabase.from('onboarding_runs').select('member_id, status, review_status').eq('member_id', me))),
      soft(rows<MyRsvp>(supabase.from('drive_rsvps').select('drive_id, member_id, status, confirmed_at').eq('member_id', me).eq('status', 'going')))
    ]);
    const mine = <T extends { member_id: string }>(list: T[]) => list.filter((x) => x.member_id === me);
    const going = mine(rsvps).filter((r) => r.status === 'going');
    const drives = going.length ? await soft(rows<MyDrive>(supabase.from('drives').select('drive_id, kind, title, starts_at, ends_at, status, department_id')
      .in('drive_id', going.map((r) => r.drive_id)).gte('ends_at', new Date().toISOString()))) : [];
    return { assignments: mine(assignments), submissions: mine(submissions), contribution, templates, items, done, run: mine(runs)[0] ?? null,
      rsvps: going, drives: drives.filter((d) => d.status === 'open' && going.some((r) => r.drive_id === d.drive_id) && Date.parse(d.ends_at) > Date.now()) };
  }, [me, seesWork]);

  const today = now.day;
  const a = data?.assignments ?? [];
  const open = a.filter((x) => OPEN.includes(x.status));
  const isLate = (x: Assignment) => !!x.due_date && x.status !== 'submitted' && daysFrom(today, x.due_date) < 0;
  const overdue = open.filter(isLate).sort((x, y) => x.due_date!.localeCompare(y.due_date!));
  const dueWeek = open.filter((x) => x.status !== 'submitted' && x.due_date && daysFrom(today, x.due_date) >= 0 && daysFrom(today, x.due_date) <= 7)
    .sort((x, y) => x.due_date!.localeCompare(y.due_date!));
  const waiting = open.filter((x) => x.status === 'submitted');
  const sentBack = open.filter((x) => x.status === 'changes_requested');
  const latestSub = (id: string) => data?.submissions.find((s) => s.assignment_id === id);

  // The first thing to do: late work first, then work sent back, then by due date.
  const rank = (x: Assignment) => (isLate(x) ? 0 : x.status === 'changes_requested' ? 1 : 2);
  const todo = open.filter((x) => x.status !== 'submitted')
    .sort((x, y) => rank(x) - rank(y) || (x.due_date ?? '9999').localeCompare(y.due_date ?? '9999') || x.assigned_at.localeCompare(y.assigned_at));
  const top = todo[0];

  // The agenda: tasks and drives in date order, grouped.
  const lines: Line[] = [
    ...todo.map((x): Line => ({ kind: 'task', key: x.assignment_id, date: x.due_date, late: isLate(x), x })),
    ...(data?.drives ?? []).map((d): Line => ({ kind: 'drive', key: d.drive_id, date: indiaDay(d.starts_at), late: false, d,
      confirmed: !!data?.rsvps.find((r) => r.drive_id === d.drive_id)?.confirmed_at }))
  ].sort((x, y) => (x.date ?? '9999').localeCompare(y.date ?? '9999'));
  const soon = (l: Line) => !l.late && ((l.date !== null && daysFrom(today, l.date) <= 14) || (l.kind === 'task' && l.x.status === 'changes_requested'));
  const groups = [
    { id: 'late', title: 'Overdue', lines: lines.filter((l) => l.late) },
    { id: 'soon', title: 'Next two weeks', lines: lines.filter(soon) },
    { id: 'later', title: 'Later', lines: lines.filter((l) => !l.late && !soon(l)) },
    { id: 'waiting', title: 'Waiting on others', lines: waiting.map((x): Line => ({ kind: 'task', key: x.assignment_id, date: x.due_date, late: false, x })) }
  ].filter((g) => g.lines.length > 0);

  // One sentence on what needs attention.
  const summary = !seesWork ? 'Your role has no assigned work. Your Inbox has what is addressed to you.'
    : open.length === 0 ? 'Nothing is assigned to you right now. New work from your head arrives in your Inbox.'
    : overdue.length || sentBack.length
      ? `You have ${[overdue.length && plural(overdue.length, 'overdue task', 'overdue tasks'), sentBack.length && plural(sentBack.length, 'change request', 'change requests')].filter(Boolean).join(' and ')}.${overdue.length ? '' : ' Everything else is on time.'}`
      : dueWeek.length ? `${plural(dueWeek.length, 'task is', 'tasks are')} due this week. Nothing is late.` : 'Nothing is late or due this week.';

  // This month against last month, from the member's own record (approved work only).
  const c = data?.contribution ?? null;
  const months = c?.months ?? [];
  const cur = months[months.length - 1], prev = months[months.length - 2];
  const lastMonth = prev?.month ?? today.slice(0, 7);
  const month = [
    { label: 'Tasks approved', now: cur?.tasks ?? 0, before: prev?.tasks ?? 0, text: (n: number) => String(n), gold: true },
    { label: 'Hours credited', now: Number(cur?.hours ?? 0), before: Number(prev?.hours ?? 0), text: hoursText, gold: false },
    { label: 'Drives attended', now: cur?.drives ?? 0, before: prev?.drives ?? 0, text: (n: number) => String(n), gold: false }
  ];

  // Credit by name: approved work with who approved it and their note, and milestones reached, newest first.
  const credit = [
    ...(c?.credits ?? []).map((w) => ({
      key: `w-${w.assignmentId}`, at: w.approvedAt, kind: 'work' as const, title: w.title, ref: w.ref,
      by: w.reviewer, note: w.note })),
    ...(c?.milestones ?? []).map((m) => ({
      key: `m-${m.level}`, at: m.reachedAt, kind: 'milestone' as const, title: `Milestone: ${m.title}`, ref: null, by: null, note: null }))
  ].sort((x, y) => y.at.localeCompare(x.at)).slice(0, 4);

  // The rare moment: a milestone reached in the last fortnight, until the member closes it.
  const [closedLevel, setClosedLevel] = useState<number | null>(null);
  const moment = c ? freshMilestone(me, c.milestones) : null;
  const showMoment = moment && moment.level !== closedLevel ? moment : null;

  // Onboarding stays on Home until HR has signed it off.
  const onb = (() => {
    if (!data || data.run?.review_status === 'approved' || data.run?.status === 'completed') return null;
    const mineT = data.templates.filter((t) => applies(t, profile)).map((t) => t.template_id);
    const required = data.items.filter((i) => i.required && mineT.includes(i.template_id));
    if (!required.length) return null;
    const doneKeys = new Set(data.done.map((d) => `${d.template_id}/${d.item_id}`));
    const left = required.filter((i) => !doneKeys.has(`${i.template_id}/${i.item_id}`));
    return { total: required.length, done: required.length - left.length, next: left[0]?.title ?? null };
  })();

  // One short line, whatever the number of departments: the primary one first, then a count.
  const primary = profile.member.primaryDepartmentId;
  const depts = [...profile.departments].sort((a, b) => Number(b === primary) - Number(a === primary));
  const deptLine = depts.length <= 2 ? depts.map((d) => departmentName(byId, d)).join(', ')
    : `${departmentName(byId, depts[0])} and ${depts.length - 1} other departments`;
  const ready = !!data;

  return (
    <div className="page page-wide home">
      <header className="home-band" aria-labelledby="welcome-heading">
        <div className="home-window" data-phase={phaseOf(now.hour)}>
          <HomeSky hour={now.hour} season={seasonOf(now.month)} />
          <span className="scene-note">{PHASE_LABEL[phaseOf(now.hour)]} · {SEASON_LABEL[seasonOf(now.month)]} in India</span>
          <div className="home-band-text">
          <p className="eyebrow">{longToday(today)}{deptLine ? ` · ${deptLine}` : ''}</p>
          <h1 id="welcome-heading">{greeting(now.hour)}, {firstName(profile.member.displayName)}</h1>
          <p className="home-summary">{ready ? summary : ' '}</p>
          </div>
        </div>
        <nav className="kpi-strip" aria-label="Your numbers">
          <Kpi to="/work" label="Overdue" n={overdue.length} ready={ready} alert={overdue.length > 0} />
          <Kpi to="/work" label="Due this week" n={dueWeek.length} ready={ready} />
          <Kpi to="/work" label="With reviewer" n={waiting.length} ready={ready} />
          <Kpi to="/inbox" label="Unread" n={unread} ready />
        </nav>
      </header>

      {showMoment && (
        <section className="milestone-moment" aria-labelledby="moment-heading">
          <span className="milestone-seal" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M12 3l2.6 5.6 6 .7-4.5 4.1 1.2 6L12 16.4 6.7 19.4l1.2-6L3.4 9.3l6-.7z" />
            </svg>
          </span>
          <div>
            <p className="milestone-eyebrow">Milestone {showMoment.level} reached</p>
            <h2 id="moment-heading">{showMoment.title}</h2>
            <p>{hoursText(showMoment.hours)} of approved volunteering. Thank you for every one of them. You can ask HR for the certificate from your record.</p>
          </div>
          <div className="milestone-actions">
            <Link className="btn btn-secondary btn-sm" to="/contribution">See your record</Link>
            <button type="button" className="btn btn-text btn-sm" onClick={() => { markMilestoneSeen(me, showMoment.level); setClosedLevel(showMoment.level); }}>Close</button>
          </div>
        </section>
      )}

      <div className="desk-grid">
        <section className="agenda" aria-labelledby="agenda-heading">
          <div className="card-header">
            <h2 id="agenda-heading">Your agenda</h2>
            {seesWork && <Link to="/work">All my work ({open.length})</Link>}
          </div>
          <p className="subtle">Everything assigned to you, in date order. Drives you said you’re going to are included.</p>
          {!ready ? <p className="subtle">Loading your agenda…</p>
            : groups.length === 0 ? (
              <div className="agenda-empty">
                <p className="muted empty-line">{summary}</p>
                <Link className="btn btn-primary" to={fallback.to}>{fallback.action}</Link>
              </div>
            ) : groups.map((g) => (
              <section key={g.id} className={`agenda-group is-${g.id}`} aria-labelledby={`agenda-${g.id}`}>
                <h3 id={`agenda-${g.id}`}>{g.title} <span className="agenda-n">{g.lines.length}</span></h3>
                <ul className="agenda-list">
                  {g.lines.map((l) => <AgendaItem key={l.key} l={l} today={today} first={l.kind === 'task' && l.x === top}
                    note={l.kind === 'task' && l.x.status === 'changes_requested' ? latestSub(l.x.assignment_id)?.review_note ?? null : null} />)}
                </ul>
              </section>
            ))}
        </section>

        <div className="desk-col">
          <section className="card" aria-labelledby="month-heading">
            <div className="card-header">
              <h2 id="month-heading">This month</h2>
              <span className="subtle">vs {monthName(lastMonth)}</span>
            </div>
            <dl className="month-rows">
              {month.map((m) => (
                <div key={m.label} className="month-row">
                  <dt>{m.label}</dt>
                  <dd><b>{ready ? m.text(m.now) : '–'}</b> <span className="subtle">{ready ? `was ${m.text(m.before)}` : ''}</span></dd>
                  <span className={`bar${m.gold ? ' gold' : ''}`} aria-hidden="true"><i style={{ width: `${Math.round(100 * m.now / Math.max(m.now, m.before, 1))}%` }} /></span>
                </div>
              ))}
            </dl>
            <Link to="/contribution">Your full record</Link>
          </section>

          <section className="card" aria-labelledby="credit-heading">
            <div className="card-header">
              <h2 id="credit-heading">Recently credited</h2>
              {credit.length > 0 && <Link to="/contribution">All of it</Link>}
            </div>
            {credit.length === 0 ? (
              <p className="muted empty-line">When a reviewer approves your work or you reach a volunteering milestone, it shows here.</p>
            ) : (
              <ul className="credit">
                {credit.map((c) => (
                  <li key={c.key}>
                    <span className="credit-seal" aria-hidden="true">
                      <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                        {c.kind === 'work' ? <path d="M5 12.5l4.2 4.2L19 7" /> : <path d="M12 3l2.6 5.6 6 .7-4.5 4.1 1.2 6L12 16.4 6.7 19.4l1.2-6L3.4 9.3l6-.7z" />}
                      </svg>
                    </span>
                    <p><strong>{c.title}</strong> <span className="subtle">{c.kind === 'work' ? `${c.ref} · approved${c.by ? ` by ${c.by}` : ''}` : 'reached'} {shortDate(c.at)}</span>
                      {c.note && <q>{c.note}</q>}</p>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {onb && (
            <section className="card" aria-labelledby="onb-heading">
              <div className="card-header">
                <h2 id="onb-heading">Onboarding</h2>
                <span className="subtle">{onb.done} of {onb.total}</span>
              </div>
              <span className="bar gold" aria-hidden="true"><i style={{ width: `${Math.round(100 * onb.done / onb.total)}%` }} /></span>
              <p className="subtle onb-next">{onb.next ? <>Next: {onb.next}. <Link to="/onboarding">Continue</Link></> : 'Waiting for HR to sign it off.'}</p>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}

function Kpi({ to, label, n, ready, alert }: { to: string; label: string; n: number; ready: boolean; alert?: boolean }) {
  return (
    <Link className={`kpi${alert ? ' is-alert' : ''}`} to={to}>
      <b>{ready ? n : '–'}</b>
      <span>{label}</span>
    </Link>
  );
}

function AgendaItem({ l, today, first, note }: { l: Line; today: string; first: boolean; note: string | null }) {
  const { byId } = useDepartments();
  const days = l.date ? daysFrom(today, l.date) : null;
  const dateBlock = (
    <span className={`due${l.late ? ' is-late' : days !== null && days <= 7 ? ' is-soon' : ''}`}>
      {l.date ? <><b>{+l.date.slice(8, 10)}</b><span>{shortDate(l.date).replace(/^\d+\s*/, '')}</span></> : <><b>–</b><span>No date</span></>}
    </span>
  );
  if (l.kind === 'drive') {
    const d = l.d;
    const confirmNow = !l.confirmed && Date.parse(d.starts_at) - Date.now() <= 48 * 3600e3;
    return (
      <li className="agenda-item">
        {dateBlock}
        <div className="agenda-text">
          <h4>{d.title}</h4>
          <div className="queue-meta">
            <span className="dept" style={{ '--c': departmentColour(byId, d.department_id) } as CSSProperties}>{departmentName(byId, d.department_id)}</span>
            <span className="subtle">{d.kind === 'event' ? 'Event' : 'Drive'} · {indiaClock(d.starts_at)} to {indiaClock(d.ends_at)}</span>
          </div>
        </div>
        <span className={`status-pill ${confirmNow ? 'st-changes' : 'st-doing'}`}>{confirmNow ? 'Confirm you’re coming' : l.confirmed ? 'Going, confirmed' : 'Going'}</span>
        <Link className="btn btn-secondary btn-sm" to="/drives" aria-label={`Details: ${d.title}`}>Details</Link>
      </li>
    );
  }
  const x = l.x;
  const st = STATE[x.status];
  return (
    <li className={`agenda-item${first ? ' is-first' : ''}`}>
      {dateBlock}
      <div className="agenda-text">
        <h4>{x.title}</h4>
        <div className="queue-meta">
          {x.ref && <span className="ref">{x.ref}</span>}
          <span className="dept" style={{ '--c': departmentColour(byId, x.department_id) } as CSSProperties}>{departmentName(byId, x.department_id)}</span>
          {x.priority === 'high' && <span className="agenda-flag">High priority</span>}
        </div>
        {note && <p className="queue-note">Reviewer: “{note}”</p>}
      </div>
      {l.late ? <span className="status-pill st-late">{plural(-days!, 'day', 'days')} late</span>
        : <span className={`status-pill st-${st.key}`}>{st.text}</span>}
      <Link className={`btn ${first ? 'btn-primary' : 'btn-secondary'} btn-sm`} to={`/work?task=${encodeURIComponent(x.assignment_id)}`}
        aria-label={`${VERB[x.status]}: ${x.title}`}>{VERB[x.status]}</Link>
    </li>
  );
}
