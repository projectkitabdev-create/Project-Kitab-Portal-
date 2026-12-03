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
import { applies } from './Onboarding';

type Assignment = { assignment_id: string; member_id: string; department_id: string; title: string; status: string; due_date: string | null; assigned_at: string };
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
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: 'numeric', hourCycle: 'h23' }).formatToParts(now);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? 0);
  return { day, hour: get('hour') + get('minute') / 60 };
}
function useIndiaNow() {
  const [now, setNow] = useState(indiaNow);
  useEffect(() => { const id = window.setInterval(() => setNow(indiaNow()), 5 * 60 * 1000); return () => window.clearInterval(id); }, []);
  return now;
}
const greeting = (h: number) => (h < 5 ? 'Up late' : h < 12 ? 'Good morning' : h < 16.5 ? 'Good afternoon' : 'Good evening');

const dayNumber = (iso: string) => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) / 864e5;
const daysFrom = (today: string, iso: string) => dayNumber(iso.slice(0, 10)) - dayNumber(today);
const shortDate = (iso: string) => new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(iso.slice(0, 10) + 'T00:00:00Z'));
const longToday = (iso: string) => new Intl.DateTimeFormat('en-IN', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(iso + 'T00:00:00Z'));
const monthName = (ym: string) => new Intl.DateTimeFormat('en-IN', { month: 'long', timeZone: 'UTC' }).format(new Date(ym + '-01T00:00:00Z'));

/**
 * Home: "My desk". The greeting and today's date with the one next action (the page's only gold
 * button); four counts that each open their list; Up next, the four tasks to do first, each with its
 * own action; this month against last month; the credit the member has earned; and onboarding until
 * it is done. Every read is the member's own rows through RLS; a read they cannot make shows empty.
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
    const [assignments, submissions, contribution, templates, items, done, runs] = await Promise.all([
      seesWork ? soft(rows<Assignment>(supabase.from('work_assignments').select('assignment_id, member_id, department_id, title, status, due_date, assigned_at').eq('member_id', me))) : Promise.resolve([] as Assignment[]),
      seesWork ? soft(rows<Submission>(supabase.from('work_submissions').select('assignment_id, member_id, review_status, review_note, submitted_at, reviewed_at, revision_number').eq('member_id', me).order('revision_number', { ascending: false }))) : Promise.resolve([] as Submission[]),
      loadContribution().catch(() => null as Contribution | null),
      soft(rows<OnbTemplate>(supabase.from('onboarding_templates').select('template_id, scope_type, scope_id').eq('status', 'published'))),
      soft(rows<OnbItem>(supabase.from('onboarding_template_items').select('template_id, item_id, title, required, sort_order').order('sort_order'))),
      soft(rows<{ template_id: string; item_id: string }>(supabase.from('onboarding_item_completions').select('template_id, item_id').eq('member_id', me))),
      soft(rows<OnbRun>(supabase.from('onboarding_runs').select('member_id, status, review_status').eq('member_id', me)))
    ]);
    const mine = <T extends { member_id: string }>(list: T[]) => list.filter((x) => x.member_id === me);
    return { assignments: mine(assignments), submissions: mine(submissions), contribution, templates, items, done, run: mine(runs)[0] ?? null };
  }, [me, seesWork]);

  const today = now.day;
  const a = data?.assignments ?? [];
  const open = a.filter((x) => OPEN.includes(x.status));
  const isLate = (x: Assignment) => !!x.due_date && x.status !== 'submitted' && daysFrom(today, x.due_date) < 0;
  const overdue = open.filter(isLate).sort((x, y) => x.due_date!.localeCompare(y.due_date!));
  const dueWeek = open.filter((x) => x.status !== 'submitted' && x.due_date && daysFrom(today, x.due_date) >= 0 && daysFrom(today, x.due_date) <= 7)
    .sort((x, y) => x.due_date!.localeCompare(y.due_date!));
  const waiting = open.filter((x) => x.status === 'submitted');
  const latestSub = (id: string) => data?.submissions.find((s) => s.assignment_id === id);

  // Up next: late work first, then work sent back, then by due date; work with a reviewer last.
  const rank = (x: Assignment) => (isLate(x) ? 0 : x.status === 'changes_requested' ? 1 : x.status === 'submitted' ? 3 : 2);
  const queue = [...open].sort((x, y) => rank(x) - rank(y) || (x.due_date ?? '9999').localeCompare(y.due_date ?? '9999') || x.assigned_at.localeCompare(y.assigned_at));
  const top = queue.find((x) => x.status !== 'submitted');
  const primary = top ? { to: `/work?task=${encodeURIComponent(top.assignment_id)}`, label: `${VERB[top.status]} ${top.title}` } : { to: fallback.to, label: fallback.action };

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

  const deptLine = profile.departments.map((d) => departmentName(byId, d)).join(', ');
  const ready = !!data;

  return (
    <div className="page page-wide home">
      <header className="page-header page-header-action hello">
        <div>
          <h1 id="welcome-heading">{greeting(now.hour)}, {firstName(profile.member.displayName)}</h1>
          <p className="page-context">{longToday(today)}{deptLine ? ` · ${deptLine}` : ''}</p>
        </div>
        <Link className="btn btn-primary hello-action" to={primary.to}>{primary.label}</Link>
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

      <section className="stats" aria-label="Your numbers">
        <Stat to="/work" label="Due this week" n={dueWeek.length} ready={ready}
          hint={dueWeek[0] ? `Next: ${shortDate(dueWeek[0].due_date!)}` : 'Nothing due'} />
        <Stat to="/work" label="Overdue" n={overdue.length} ready={ready} alert={overdue.length > 0}
          hint={overdue[0] ? `${overdue[0].title}, ${-daysFrom(today, overdue[0].due_date!)} d` : 'All on time'} />
        <Stat to="/work" label="Waiting on review" n={waiting.length} ready={ready}
          hint={waiting.length ? `Sent ${shortDate(latestSub(waiting[0].assignment_id)?.submitted_at ?? waiting[0].assigned_at)}` : 'Nothing waiting'} />
        <Stat to="/inbox" label="Unread updates" n={unread} ready
          hint={unread ? 'In your Inbox' : 'All read'} />
      </section>

      <div className="desk-grid">
        <div className="desk-col">
          <section className="card" aria-labelledby="next-heading">
            <div className="card-header">
              <h2 id="next-heading">Up next</h2>
              {seesWork && <Link to="/work">All my work ({open.length})</Link>}
            </div>
            {!ready ? <p className="subtle">Loading your work…</p>
              : queue.length === 0 ? (
                <p className="muted empty-line">{seesWork ? 'Nothing is assigned to you right now. New work from your head arrives in your Inbox.' : 'Your role has no assigned work. Your Inbox has what is addressed to you.'}</p>
              ) : (
                <ul className="queue">
                  {queue.slice(0, 4).map((x) => {
                    const late = isLate(x);
                    const days = x.due_date ? daysFrom(today, x.due_date) : null;
                    const st = STATE[x.status];
                    const note = x.status === 'changes_requested' ? latestSub(x.assignment_id)?.review_note : null;
                    return (
                      <li key={x.assignment_id}>
                        <span className={`due${late ? ' is-late' : days !== null && days <= 7 ? ' is-soon' : ''}`}>
                          {x.due_date ? <><b>{+x.due_date.slice(8, 10)}</b><span>{shortDate(x.due_date).replace(/^\d+\s*/, '')}</span></> : <><b>–</b><span>No date</span></>}
                        </span>
                        <div className="queue-text">
                          <h3>{x.title}</h3>
                          <div className="queue-meta">
                            {late ? <span className="status-pill st-late">Overdue {-days!} {-days! === 1 ? 'day' : 'days'}</span>
                              : <span className={`status-pill st-${st.key}`}>{st.text}</span>}
                            <span className="dept" style={{ '--c': departmentColour(byId, x.department_id) } as CSSProperties}>{departmentName(byId, x.department_id)}</span>
                          </div>
                          {note && <p className="queue-note">Reviewer: “{note}”</p>}
                        </div>
                        <Link className="btn btn-secondary btn-sm" to={`/work?task=${encodeURIComponent(x.assignment_id)}`}
                          aria-label={`${VERB[x.status]}: ${x.title}`}>{VERB[x.status]}</Link>
                      </li>
                    );
                  })}
                </ul>
              )}
          </section>
        </div>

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

function Stat({ to, label, n, hint, ready, alert }: { to: string; label: string; n: number; hint: string; ready: boolean; alert?: boolean }) {
  return (
    <Link className={`stat${alert ? ' is-alert' : ''}`} to={to}>
      <span className="stat-label">{label}</span>
      <span className="stat-n">{ready ? n : '–'}</span>
      <span className="stat-hint">{ready ? hint : ' '}</span>
    </Link>
  );
}
