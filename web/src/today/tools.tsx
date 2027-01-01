import { Link } from 'react-router-dom';
import type { ReactNode } from 'react';
import { supabase } from '../lib/supabase';
import { rows, rpc } from '../lib/data';
import { departmentName } from '../lib/useDepartments';
import { departmentColour } from '../lib/departmentColours';
import { STAGES as CITY_STAGES, type PlaceRow } from '../lib/places';
import { formatMetric, metricLabel } from '../lib/kpis';
import { AGES } from '../components/LibraryFields';
import type { DeptRequest } from '../pages/Requests';
import { tool, type Tool } from './registry';
import type { Who } from './who';
import { addDays, clock, daysTo, indiaDay, plural, say, whenIs } from './dates';

/* The tools on Today. To add one, write its entry and put it in TOOLS at the foot of this file. */

const list = <T,>(x: unknown): T[] => (Array.isArray(x) ? x as T[] : []);
const in_ = (w: Who, ...d: string[]) => !!w.dept && d.includes(w.dept);

/** A block: its title, one fact beside it, and the page it comes from. */
function Block({ id, title, note, to, children }: { id: string; title: string; note?: ReactNode; to: string; children: ReactNode }) {
  return (
    <section className="td-card" aria-labelledby={`td-${id}`} data-tool={id}>
      <div className="td-head"><h2 id={`td-${id}`}><Link to={to}>{title}</Link></h2>{note && <span>{note}</span>}</div>
      {children}
    </section>
  );
}
const Dot = ({ tone }: { tone: string }) => <i className={`td-dot is-${tone}`} aria-hidden="true" />;
const Tick = () => <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>;

// ---- The board: Content Writing (who is writing what), Graphic Design (where every piece is), and any department with no tool of its own ----

type Task = { assignment_id: string; member_id: string; department_id: string; title: string; status: string; due_date: string | null; updated_at: string };
type Board = { tasks: Task[]; names: Record<string, string>; team: boolean };
const TASK: Record<string, { word: string; tone: string }> = {
  assigned: { word: 'Not started', tone: 'todo' }, in_progress: { word: 'In progress', tone: 'doing' }, changes_requested: { word: 'Changes asked', tone: 'late' },
  submitted: { word: 'With a reviewer', tone: 'review' }, approved: { word: 'Done', tone: 'done' }
};
const COLUMNS = [{ title: 'Not started', of: ['assigned'] }, { title: 'In progress', of: ['in_progress', 'changes_requested'] }, { title: 'With a reviewer', of: ['submitted'] }, { title: 'Done lately', of: ['approved'] }];
const isLate = (t: Task) => !!t.due_date && daysTo(t.due_date) < 0 && ['assigned', 'in_progress', 'changes_requested'].includes(t.status);
const openTasks = (d: Board) => d.tasks.filter((t) => t.status !== 'approved');

const board = tool<Board>({
  key: 'board', page: '/workspace',
  for: (w) => !!w.dept && (w.kind === 'own' || w.kind === 'team' || w.level === 'director'),
  own: () => true, standIn: true,
  load: async (w) => {
    const team = w.kind !== 'own';
    const since = new Date(Date.now() - 21 * 864e5).toISOString();
    const q = supabase.from('work_assignments').select('assignment_id, member_id, department_id, title, status, due_date, updated_at').neq('status', 'cancelled')
      .eq(team ? 'department_id' : 'member_id', team ? w.dept! : w.me).order('due_date', { ascending: true, nullsFirst: false }).range(0, 299);
    const [tasks, people] = await Promise.all([rows<Task>(q), team ? rpc<{ member_id: string; display_name: string }[]>('department_roster', { p_department_id: w.dept }).catch(() => []) : Promise.resolve([])]);
    const kept = tasks.filter((t) => (team ? t.department_id === w.dept : t.member_id === w.me) && (t.status !== 'approved' || t.updated_at > since));
    return kept.length ? { tasks: kept, team, names: Object.fromEntries(list<{ member_id: string; display_name: string }>(people).map((p) => [p.member_id, p.display_name])) } : null;
  },
  numbers: (d) => {
    if (!d.team) return [];
    const open = openTasks(d); const late = open.filter(isLate).length; const review = open.filter((t) => t.status === 'submitted').length;
    return [{ n: open.length, label: 'tasks open', note: 'in the department' }, { n: late, label: 'late', note: late ? 'past their date' : 'nothing late', tone: late ? 'late' : 'ok' },
      { n: review, label: 'with a reviewer' }, { n: d.tasks.length - open.length, label: 'finished', note: 'in three weeks' }];
  },
  shortcut: (w) => (w.kind === 'own' ? null : { label: 'Open the board', to: '/workspace' }),
  View: ({ d, w }) => {
    if (d.team && w.dept === 'content_writing') {
      const people = [...new Set(openTasks(d).map((t) => t.member_id))].map((id) => ({ id, name: d.names[id] ?? 'Someone', tasks: openTasks(d).filter((t) => t.member_id === id) }))
        .sort((a, b) => Number(b.tasks.some(isLate)) - Number(a.tasks.some(isLate)) || b.tasks.length - a.tasks.length);
      if (!people.length) return null;
      return (
        <Block id="board" title="Who is writing what" note={plural(people.length, 'writer')} to="/workspace">
          <ul className="td-list">
            {people.slice(0, 7).map((p) => (
              <li key={p.id}><b>{p.name}</b><span className="td-what">{p.tasks[0].title}{p.tasks.length > 1 && <small>and {p.tasks.length - 1} more</small>}</span>
                <span className="td-state">{p.tasks.some(isLate) ? <><Dot tone="late" />Late</> : <><Dot tone={TASK[p.tasks[0].status]?.tone ?? 'todo'} />{TASK[p.tasks[0].status]?.word}</>}</span></li>
            ))}
          </ul>
        </Block>
      );
    }
    if (!d.team && w.dept === 'content_writing') {
      return (
        <Block id="board" title="Your pieces" note={plural(openTasks(d).length, 'open piece')} to="/work">
          <div className="td-sheets">
            {d.tasks.slice(0, 3).map((t) => {
              const lines = { assigned: 0, in_progress: 2, changes_requested: 3, submitted: 4, approved: 4 }[t.status] ?? 0;
              return <div key={t.assignment_id}><p aria-hidden="true">{[0, 1, 2, 3].map((i) => <i key={i} className={i < lines ? 'on' : ''} />)}</p><b>{t.title}</b><small>{isLate(t) ? whenIs(t.due_date!) : TASK[t.status]?.word}</small></div>;
            })}
          </div>
        </Block>
      );
    }
    return (
      <Block id="board" title={d.team ? 'Where every piece is' : 'Your pieces'} note={`${openTasks(d).length} open`} to={d.team ? '/workspace' : '/work'}>
        <div className="td-columns" tabIndex={0} role="group" aria-label="Work by stage">
          {COLUMNS.map((c) => {
            const here = d.tasks.filter((t) => c.of.includes(t.status));
            return (
              <div key={c.title}>
                <h3>{c.title} {here.length > 0 && here.length}</h3>
                {here.slice(0, 3).map((t) => (
                  <p key={t.assignment_id}><b>{t.title}</b><small className={isLate(t) ? 'is-late' : ''}>{[isLate(t) ? whenIs(t.due_date!) : t.status === 'changes_requested' ? 'Changes asked' : t.status !== 'approved' && t.due_date ? whenIs(t.due_date) : '', d.names[t.member_id]].filter(Boolean).join(' · ')}</small></p>
                ))}
                {here.length > 3 && <small>{here.length - 3} more</small>}
                {!here.length && <small>None</small>}
              </div>
            );
          })}
        </div>
      </Block>
    );
  }
});

// ---- Social Media: the next two weeks ----

type Post = { post_id: string; planned_on: string; title: string; status: string; is_mine: boolean; can_approve: boolean; slipped: boolean; design_status: string | null; design_not_needed: boolean; copy_status: string | null; copy_not_needed: boolean; shows_people: string; consent_confirmed: boolean };
const assetsIn = (p: Post) => (p.design_not_needed || p.design_status === 'delivered') && (p.copy_not_needed || p.copy_status === 'delivered');
const postState = (p: Post) => (p.status === 'published' ? { word: 'Out', tone: 'done' } : p.status === 'scheduled' ? { word: 'Ready', tone: 'done' } : p.status === 'approved' ? { word: 'Approved', tone: 'done' }
  : !assetsIn(p) ? { word: 'Needs work', tone: 'late' } : { word: 'Needs a yes', tone: 'review' });
const posts = tool<Post[]>({
  key: 'posts', page: '/calendar', for: (w) => in_(w, 'social_media_marketing'), own: () => true,
  load: async () => { const end = addDays(indiaDay(), 13); return list<Post>(await rpc('content_calendar')).filter((p) => p.status !== 'dropped' && (p.slipped || (p.planned_on >= indiaDay() && p.planned_on <= end))); },
  numbers: (d) => {
    const next = d.filter((p) => !p.slipped); const ready = next.filter((p) => postState(p).tone === 'done').length; const work = next.filter((p) => postState(p).word === 'Needs work').length;
    return [{ n: `${ready} of ${next.length}`, label: 'posts ready', note: 'next two weeks' }, { n: work, label: 'need copy or design', tone: work ? 'late' : 'ok', note: work ? 'design needs 5 working days' : 'all in' }];
  },
  alerts: (d, w) => [
    ...d.filter((p) => p.slipped).slice(0, 2).map((p) => ({ key: `p-${p.post_id}`, title: p.title, note: `Was planned for ${say(p.planned_on)}`, late: true, to: '/calendar?view=attention' })),
    ...(w.kind === 'own' ? [] : d.filter((p) => p.can_approve && !p.slipped && postState(p).tone === 'review').slice(0, 2).map((p) => ({ key: `p-${p.post_id}`, title: `Approve: ${p.title}`, note: `Goes out ${say(p.planned_on)}`, to: '/calendar' })))
  ],
  shortcut: () => ({ label: 'Plan a post', to: '/calendar' }),
  View: ({ d }) => (
    <Block id="posts" title="The next two weeks" note={`${plural(d.filter((p) => !p.slipped).length, 'post')}`} to="/calendar">
      <ol className="td-fort">
        {Array.from({ length: 14 }, (_, i) => addDays(indiaDay(), i)).map((day) => {
          const on = d.filter((p) => p.planned_on === day && !p.slipped); const p = on[0]; const s = p && postState(p);
          return <li key={day} className={p ? `is-${s!.tone}${p.is_mine ? ' is-mine' : ''}` : 'is-none'}><span>{say(day, { weekday: 'short', day: 'numeric' })}</span>
            {p ? <><b>{p.title}</b><small><Dot tone={s!.tone} />{on.length > 1 ? `${on.length} posts` : s!.word}</small></> : <small>Nothing</small>}</li>;
        })}
      </ol>
    </Block>
  )
});

// ---- Curriculum: the module shelf ----

type Module = { assignmentId: string; title: string; departmentId: string; ageGroup: string; signedOffAt: string | null };
const modules = tool<Module[]>({
  key: 'modules', page: '/library', for: (w) => in_(w, 'curriculum_development'), own: () => true,
  load: async () => list<Module>(await rpc('work_library')).filter((m) => m.departmentId === 'curriculum_development'),
  numbers: (d) => {
    const counts = Object.entries(AGES).map(([k, label]) => ({ label, n: d.filter((m) => m.ageGroup === k).length })); const least = [...counts].sort((a, b) => a.n - b.n)[0];
    const recent = d.filter((m) => m.signedOffAt && Date.parse(m.signedOffAt) > Date.now() - 30 * 864e5).length;
    return [{ n: d.length, label: 'modules ready to use', note: recent ? `${recent} new this month` : undefined }, { n: least.n, label: `for ${least.label}`, note: 'the fewest', tone: least.n < 3 ? 'late' : undefined }];
  },
  shortcut: () => ({ label: 'Work library', to: '/library' }),
  View: ({ d }) => (
    <Block id="modules" title="The module shelf" note={`${d.length} ready to use`} to="/library">
      {Object.entries(AGES).map(([k, label]) => {
        const here = d.filter((m) => m.ageGroup === k);
        return <div key={k} className="td-shelf"><h3>{label}</h3><ul>{here.slice(0, 12).map((m, i) => <li key={m.assignmentId} className={`s${i % 5}`}><span>{m.title}</span></li>)}{here.length < 3 && <li className="td-room">{here.length ? 'Room for more.' : 'Nothing for this age yet.'}</li>}</ul></div>;
      })}
    </Block>
  )
});

// ---- Volunteer Management and the cities: the next drive ----

type Drive = { drive_id: string; department_id: string; kind: string; title: string; location: string; starts_at: string; ends_at: string; capacity: number | null; status: string; briefed_at: string | null; volunteers_called_at: string | null };
type Drives = { next: Drive; going: number; confirmed: number; brief: boolean; coming: number };
const drive = tool<Drives>({
  key: 'drive', page: '/drives', for: (w) => in_(w, 'volunteer_management', 'mumbai_team', 'bangalore_team'), own: (w) => w.dept === 'volunteer_management', col: 'side',
  load: async (w) => {
    const [all, counts] = await Promise.all([
      rows<Drive>(supabase.from('drives').select('drive_id, department_id, kind, title, location, starts_at, ends_at, capacity, status, briefed_at, volunteers_called_at').eq('status', 'open').gte('ends_at', new Date().toISOString()).order('starts_at').range(0, 49)),
      rpc<{ drive_id: string; going: number; confirmed: number }[]>('drive_going_counts').catch(() => [])
    ]);
    const mine = all.filter((x) => x.status === 'open' && Date.parse(x.ends_at) > Date.now() && (w.dept === 'volunteer_management' || x.department_id === w.dept));
    const next = mine[0]; if (!next) return null;
    const c = list<{ drive_id: string; going: number; confirmed: number }>(counts).find((x) => x.drive_id === next.drive_id);
    const brief = await rows<{ drive_id: string }>(supabase.from('drive_briefs').select('drive_id').eq('drive_id', next.drive_id)).catch(() => []);
    return { next, going: c?.going ?? 0, confirmed: c?.confirmed ?? 0, brief: brief.some((b) => b.drive_id === next.drive_id), coming: mine.length };
  },
  numbers: ({ next, going, confirmed, coming }) => [
    { n: next.capacity ? `${going} of ${next.capacity}` : going, label: 'signed up', note: daysTo(indiaDay(next.starts_at)) === 0 ? 'for today' : `for ${say(indiaDay(next.starts_at))}` },
    { n: confirmed, label: 'confirmed they’re coming' }, { n: coming, label: coming === 1 ? 'drive planned' : 'drives planned' }
  ],
  big: (d) => indiaDay(d.next.starts_at) === indiaDay(),
  shortcut: (w) => ({ label: w.kind === 'own' ? 'See drives' : 'Plan a drive', to: '/drives' }),
  View: ({ d: { next, going, confirmed, brief } }) => {
    const day = indiaDay(next.starts_at); const on = Date.parse(next.starts_at) <= Date.now();
    const steps = [{ t: 'Spread the word', ok: !!next.volunteers_called_at || going > 0, s: `${going} signed up` }, { t: 'Write the briefing', ok: brief, s: brief ? 'Written' : 'Not written' },
      { t: 'Brief the team', ok: !!next.briefed_at, s: next.briefed_at ? 'Done' : 'No briefing, no drive' }, { t: 'Run the drive', ok: false, s: on ? 'On now' : `${say(day, { weekday: 'short' })}, ${clock(next.starts_at)}` }];
    const now = steps.findIndex((s) => !s.ok); const seats = Math.min(next.capacity ?? 0, 30);
    return (
      <Block id="drive" title={next.title} note={whenIs(day)} to={`/drives?drive=${encodeURIComponent(next.drive_id)}`}>
        <p className="td-sub">{next.location}</p>
        <ol className="td-steps">{steps.map((s, i) => <li key={s.t} className={s.ok ? 'is-ok' : i === now ? 'is-now' : ''}><i aria-hidden="true">{s.ok && <Tick />}</i><b>{s.t}</b><small>{s.s}</small></li>)}</ol>
        <div className="td-seats"><p><b>{going}{next.capacity ? ` of ${next.capacity}` : ''}</b> signed up, {confirmed} confirmed</p>
          {seats > 0 && <div aria-hidden="true">{Array.from({ length: seats }, (_, i) => <i key={i} className={i < (going / next.capacity!) * seats ? 'on' : ''} />)}</div>}</div>
      </Block>
    );
  }
});

// ---- PR and Outreach: partners by stage ----

type Partner = { partner_id: string; name: string; stage: number; closed: boolean; overdue: boolean; checkin_due: boolean; mou_ending: boolean; is_mine: boolean; next_step: string | null; next_step_due: string | null };
const PIPE = [{ t: 'Finding', of: [1, 2] }, { t: 'Talking', of: [3, 4] }, { t: 'Proposal', of: [5] }, { t: 'Agreeing', of: [6, 7] }, { t: 'Active', of: [8, 9] }];
const wants = (p: Partner) => p.overdue || p.checkin_due || p.mou_ending;
const partners = tool<Partner[]>({
  key: 'partners', page: '/partners', for: (w) => in_(w, 'pr_outreach'), own: () => true,
  load: async (w) => { const all = list<Partner>(await rpc('partner_board')).filter((p) => !p.closed); return w.kind === 'own' && all.some((p) => p.is_mine) ? all.filter((p) => p.is_mine) : all; },
  numbers: (d, w) => {
    const due = d.filter(wants).length;
    return [{ n: d.length, label: w.kind === 'own' && d.every((p) => p.is_mine) ? 'partners you look after' : 'open partners', note: `${d.filter((p) => p.stage >= 8).length} active` }, { n: due, label: due === 1 ? 'needs a follow-up' : 'need a follow-up', tone: due ? 'late' : 'ok', note: due ? 'log it the same day' : 'all up to date' }];
  },
  alerts: (d, w) => d.filter((p) => wants(p) && (w.kind !== 'own' || p.is_mine)).slice(0, 3).map((p) => ({ key: `n-${p.partner_id}`, late: p.overdue, to: '/partners',
    title: p.overdue && p.next_step ? `${p.name}: ${p.next_step}` : p.checkin_due ? `Check in with ${p.name}` : p.mou_ending ? `${p.name}: the agreement ends soon` : `Follow up with ${p.name}`, note: p.overdue && p.next_step_due ? whenIs(p.next_step_due) : 'This month' })),
  shortcut: () => ({ label: 'Log a contact', to: '/partners' }),
  View: ({ d, w }) => (
    <Block id="partners" title={w.kind === 'own' ? 'Your partners' : 'Every partner, by stage'} note={`${d.length} open`} to="/partners">
      <div className="td-columns is-pipe" tabIndex={0} role="group" aria-label="Partners by stage">
        {PIPE.map((c, i) => { const here = d.filter((p) => c.of.includes(p.stage)).sort((a, b) => Number(wants(b)) - Number(wants(a)));
          return <div key={c.t}><h3>{c.t}</h3><u aria-hidden="true" style={{ opacity: .35 + i * .16 }} />{here.slice(0, 4).map((p) => <p key={p.partner_id}><b>{p.name}</b>{wants(p) && <small className={p.overdue ? 'is-late' : ''}>{p.overdue ? 'Follow up' : p.checkin_due ? 'Check in' : 'Agreement ends'}</small>}</p>)}{here.length > 4 && <small>{here.length - 4} more</small>}{!here.length && <small>None</small>}</div>; })}
      </div>
    </Block>
  )
});

// ---- Campaigns: each team against the date ----

type Camp = { campaign_id: string; title: string; status: string; start_date: string | null; target_date: string };
type Part = { campaign_id: string; department_id: string | null; title: string; status: string; due_date: string | null };
type Road = { c: Camp; teams: { id: string; done: number; all: number; late: number }[]; parts: Part[] };
const campaign = tool<Road>({
  key: 'campaign', page: '/campaigns', for: (w) => in_(w, 'campaigns'), own: () => true,
  load: async () => {
    const live = (await rows<Camp>(supabase.from('campaigns').select('campaign_id, title, status, start_date, target_date').order('target_date').range(0, 49))).filter((c) => !['completed', 'cancelled', 'archived', 'draft'].includes(c.status));
    const c = live.find((x) => daysTo(x.target_date) >= 0) ?? live[0]; if (!c) return null;
    const [m, s] = await Promise.all(['campaign_milestones', 'campaign_workstreams'].map((t) => rows<Part>(supabase.from(t).select('campaign_id, department_id, title, status, due_date').eq('campaign_id', c.campaign_id))));
    const parts = [...m, ...s].filter((p) => p.campaign_id === c.campaign_id && p.status !== 'cancelled');
    const teams = [...new Set(parts.map((p) => p.department_id))].filter((x): x is string => !!x).map((id) => { const mine = parts.filter((p) => p.department_id === id);
      return { id, all: mine.length, done: mine.filter((p) => p.status === 'completed').length, late: mine.filter((p) => p.status !== 'completed' && !!p.due_date && daysTo(p.due_date) < 0).length }; });
    return { c, teams, parts };
  },
  numbers: ({ c, teams, parts }) => { const late = teams.filter((t) => t.late).length; const left = Math.max(0, daysTo(c.target_date));
    return [{ n: left, label: `${left === 1 ? 'day' : 'days'} to go`, note: c.title }, { n: `${teams.length - late} of ${teams.length}`, label: 'teams on time', tone: late ? 'late' : 'ok' }, { n: `${parts.filter((p) => p.status === 'completed').length} of ${parts.length}`, label: 'steps done' }]; },
  alerts: ({ parts }) => parts.filter((p) => p.status !== 'completed' && p.due_date && daysTo(p.due_date) < 0).slice(0, 3).map((p) => ({ key: `c-${p.title}`, title: p.title, note: whenIs(p.due_date!), late: true, to: '/campaigns' })),
  big: ({ c }) => daysTo(c.target_date) === 0,
  shortcut: () => ({ label: 'Open campaigns', to: '/campaigns' }),
  View: ({ d: { c, teams }, w }) => {
    const span = c.start_date ? daysTo(c.target_date) - daysTo(c.start_date) : 0; const should = span > 0 ? Math.min(100, Math.max(0, Math.round(-daysTo(c.start_date!) / span * 100))) : null;
    return (
      <Block id="campaign" title={`The road to ${c.title}`} note={daysTo(c.target_date) >= 0 ? `${plural(daysTo(c.target_date), 'day')} left` : whenIs(c.target_date)} to="/campaigns">
        {teams.length ? <ul className="td-road">{teams.map((t) => <li key={t.id} className={t.late ? 'is-late' : ''}><b>{departmentName(w.byId, t.id)}</b><span className="td-bar" aria-hidden="true"><i style={{ width: `${t.done / t.all * 100}%` }} />{should !== null && <u style={{ left: `${should}%` }} />}</span><span>{t.late ? `${t.late} late` : `${t.done} of ${t.all}`}</span></li>)}</ul> : <p className="td-sub">No team has a step in this campaign yet.</p>}
        {teams.length > 0 && should !== null && <p className="td-key"><i className="td-tick" aria-hidden="true" />Where each team should be today</p>}
      </Block>
    );
  }
});

// ---- Mumbai and Bangalore: the gate ----

type Check = { key: string; done: boolean };
type City = { place: PlaceRow; checks: Check[]; sites: number };
const CHECK: Record<string, string> = {
  volunteer_interest: 'Enough people interested', language: 'Language known', travel_safety: 'Travel and safety notes', costs: 'Costs known', city_lead: 'A city lead', site_pocs: 'A contact on every site', agreement: 'The partner’s agreement',
  briefing_pack: 'Briefing in the local language', curriculum: 'Modules confirmed', social: 'Announcement settled', pilot_drives: 'Four pilot drives', turnout: 'People turn up', returned: 'People come back', coordinator_happy: 'The coordinator is happy', no_safety_issue: 'No open safety issue'
};
const cityWord = (w: Who) => departmentName(w.byId, w.dept).replace(/ team$/i, '');
/** The register may use the city's other spelling. */
const CITY_NAMES: Record<string, RegExp> = { bangalore_team: /^(bangalore|bengaluru)/i, mumbai_team: /^mumbai/i };
const city = tool<City>({
  key: 'city', page: '/places', for: (w) => in_(w, 'mumbai_team', 'bangalore_team'), own: () => true,
  load: async (w) => {
    const all = list<PlaceRow>(await rpc('places_overview')); const place = all.find((p) => p.kind === 'city' && !!CITY_NAMES[w.dept!]?.test(p.name)); if (!place) return null;
    const got = await rpc<{ checklist: Record<string, Check[]> | null }>('place_detail', { p_place_id: place.place_id }).catch(() => null);
    const key = { 1: 'scout', 2: 'setup', 3: 'gate_b' }[place.stage ?? 0];
    return { place, checks: (key && got?.checklist?.[key]) || [], sites: all.filter((p) => p.kind === 'site' && p.parent_id === place.place_id && p.status === 'active').length };
  },
  numbers: ({ checks, sites, place }) => [...(checks.length ? [{ n: `${checks.filter((c) => c.done).length} of ${checks.length}`, label: 'gate checks passed' }] : []), { n: sites, label: sites === 1 ? 'site' : 'sites' },
    ...(place.stage_entered_on ? [{ n: Math.max(0, -daysTo(place.stage_entered_on)), label: `days at ${CITY_STAGES[place.stage ?? 0]}` }] : [])],
  shortcut: () => ({ label: 'Open places', to: '/places' }),
  View: ({ d: { place, checks }, w }) => (
    <Block id="city" title={`${cityWord(w)}: ${CITY_STAGES[place.stage ?? 0] ?? 'on the map'}`} note={place.paused ? 'Paused' : checks.length ? `${checks.filter((c) => !c.done).length} checks left` : undefined} to="/places">
      <ol className="td-track">{CITY_STAGES.slice(0, 5).map((s, i) => <li key={s} className={i < (place.stage ?? 0) ? 'is-ok' : i === place.stage ? 'is-now' : ''}>{s}</li>)}</ol>
      {checks.length > 0 && <ul className="td-checks">{checks.map((c) => <li key={c.key} className={c.done ? 'is-ok' : ''}><i aria-hidden="true">{c.done && <Tick />}</i><b>{CHECK[c.key] ?? c.key.replace(/_/g, ' ')}</b><span>{c.done ? 'Done' : 'To do'}</span></li>)}</ul>}
    </Block>
  )
});

// ---- HR: the people, never the work ----

type Sub = { ref: string; who: string; departmentId: string | null; state: string; overdue?: boolean };
type Subs = { tasks: Sub[]; reports: Sub[]; induction: Sub[] };
const people = tool<Subs>({
  key: 'people', page: '/submissions', for: (w) => w.kind === 'people' || in_(w, 'human_resources'), own: () => true,
  load: async () => { const b = await rpc<Subs>('submissions_board'); return Array.isArray(b?.induction) ? { tasks: list(b.tasks), reports: list(b.reports), induction: b.induction } : null; },
  numbers: (d) => { const sign = d.induction.filter((i) => i.state === 'submitted').length; const miss = d.reports.filter((r) => r.state === 'missing').length;
    return [{ n: d.induction.length, label: 'people still joining', note: 'induction open' }, { n: sign, label: sign === 1 ? 'induction to sign off' : 'inductions to sign off', tone: sign ? undefined : 'ok' }, { n: miss, label: miss === 1 ? 'report missing' : 'reports missing', tone: miss ? 'late' : 'ok' }]; },
  shortcut: (w) => ({ label: w.level === 'hr' ? 'Members' : 'Send a reminder', to: w.level === 'hr' ? '/members' : '/submissions' }),
  View: ({ d, w }) => {
    const ids = [...new Set([...d.reports, ...d.induction, ...d.tasks].map((x) => x.departmentId))].filter((x): x is string => !!x).sort((a, b) => departmentName(w.byId, a).localeCompare(departmentName(w.byId, b)));
    if (w.level !== 'hr' && ids.length <= 1) {
      const open = d.induction.slice(0, 6); const word: Record<string, string> = { submitted: 'To sign off', changes_requested: 'Changes asked', in_progress: 'In progress', not_started: 'Not started' };
      return <Block id="people" title={`The people in ${departmentName(w.byId, ids[0] ?? w.dept)}`} note={`${d.induction.length} joining`} to="/submissions">
        {open.length ? <ul className="td-list is-two">{open.map((i) => <li key={i.ref}><b>{i.who}</b><span className="td-state"><Dot tone={i.state === 'submitted' ? 'review' : i.state === 'not_started' ? 'late' : 'doing'} />{word[i.state] ?? i.state}</span></li>)}</ul> : <p className="td-sub">Everyone has finished joining.</p>}</Block>;
    }
    return (
      <Block id="people" title="How each department is doing" to="/submissions">
        <table className="td-table"><thead><tr><th scope="col">Department</th><th scope="col">Joining</th><th scope="col">Late tasks</th><th scope="col">Report</th></tr></thead>
          <tbody>{ids.map((id) => { const late = d.tasks.filter((t) => t.departmentId === id && t.overdue).length; const r = d.reports.find((x) => x.departmentId === id);
            return <tr key={id}><th scope="row">{departmentName(w.byId, id)}</th><td>{d.induction.filter((i) => i.departmentId === id).length}</td><td className={late ? 'is-late' : ''}>{late}</td><td>{!r ? 'None due' : r.state === 'missing' ? <><Dot tone="late" />Missing</> : <><Dot tone="done" />In</>}</td></tr>; })}</tbody></table>
      </Block>
    );
  }
});

// ---- Integrated Operations: the ladder ----

type Issue = { issue_id: string; title: string; level: string; status: string; level_entered_at: string; raised_at: string };
const RUNGS = [{ k: 'board', t: 'The board', n: 'Only what it must decide' }, { k: 'io_director', t: 'IO Director', n: 'Settle within 48 hours' }, { k: 'operations', t: 'IO Manager', n: 'First answer within 24 hours' }, { k: 'department', t: 'Department heads', n: 'Most things end here' }];
const hoursLeft = (i: Issue) => Math.round((Date.parse(i.level_entered_at) + 48 * 3600e3 - Date.now()) / 3600e3);
const leftText = (i: Issue) => { const h = hoursLeft(i); return h < 0 ? 'overdue' : h >= 48 ? 'just in' : `${h} h left`; };
const issues = tool<Issue[]>({
  key: 'issues', page: '/issues', for: (w) => in_(w, 'integrated_operations') || w.kind === 'organisation', own: (w) => in_(w, 'integrated_operations'),
  load: async (w) => { const open = (await rows<Issue>(supabase.from('issues').select('issue_id, title, level, status, level_entered_at, raised_at').eq('status', 'open').order('raised_at').range(0, 99))).filter((i) => i.status === 'open'); return in_(w, 'integrated_operations') || open.length ? open : null; },
  numbers: (d) => { const late = d.filter((i) => hoursLeft(i) < 0).length; return [{ n: d.length, label: d.length === 1 ? 'issue open' : 'issues open' }, { n: late, label: 'past 48 hours', tone: late ? 'late' : 'ok' }]; },
  shortcut: (w) => (in_(w, 'integrated_operations') ? { label: 'Raise an issue', to: '/issues' } : null),
  View: ({ d, w }) => { const me = { io: 'operations', io_director: 'io_director', council: 'board', trustee: 'board' }[w.level as string];
    return <Block id="issues" title="Where each issue stands" note={`${d.length} open`} to="/issues"><ul className="td-ladder">{RUNGS.map((r) => { const here = d.filter((i) => i.level === r.k).sort((a, b) => hoursLeft(a) - hoursLeft(b));
      return <li key={r.k} className={r.k === me ? 'is-me' : ''}><div><b>{r.t}{r.k === me && <em>you</em>}</b><small>{r.n}</small></div><div>{here.slice(0, 3).map((i) => <p key={i.issue_id}>{i.title} <small className={hoursLeft(i) < 12 ? 'is-late' : ''}>{leftText(i)}</small></p>)}{here.length > 3 && <small>{here.length - 3} more</small>}{!here.length && <small>Nothing here</small>}</div></li>; })}</ul></Block>; }
});

// ---- The Council: open votes ----

type Decision = { decision_id: string; title: string; status: string; created_at: string; category: string };
type Votes = { open: Decision[]; votes: { decision_id: string; voter_member_id: string; vote: string }[] };
const votes = tool<Votes>({
  key: 'votes', page: '/council', for: (w) => w.kind === 'organisation', own: () => true,
  load: async () => { const [d, v] = await Promise.all([rows<Decision>(supabase.from('council_decisions').select('decision_id, title, status, created_at, category').in('status', ['open_for_vote', 'awaiting_trustee_signoff']).order('created_at').range(0, 19)), rows<Votes['votes'][number]>(supabase.from('council_votes').select('decision_id, voter_member_id, vote'))]);
    return { open: d.filter((x) => ['open_for_vote', 'awaiting_trustee_signoff'].includes(x.status)), votes: v }; },
  numbers: (d, w) => { const mine = d.open.filter((x) => x.status === 'open_for_vote' && !d.votes.some((v) => v.decision_id === x.decision_id && v.voter_member_id === w.me)).length; return [{ n: d.open.length, label: d.open.length === 1 ? 'decision open' : 'decisions open', note: mine ? `${mine} without your vote` : 'you have voted', tone: mine ? undefined : 'ok' }]; },
  alerts: (d, w) => d.open.filter((x) => (x.status === 'open_for_vote' ? !d.votes.some((v) => v.decision_id === x.decision_id && v.voter_member_id === w.me) : w.level === 'trustee')).slice(0, 3)
    .map((x) => ({ key: `v-${x.decision_id}`, title: x.status === 'open_for_vote' ? `Vote: ${x.title}` : `Sign off: ${x.title}`, note: `Open ${plural(Math.max(0, -daysTo(indiaDay(x.created_at))), 'day')}`, to: '/council' })),
  shortcut: () => ({ label: 'Propose a decision', to: '/council' }),
  View: ({ d, w }) => <Block id="votes" title="On the table" note={plural(d.open.length, 'decision')} to="/council">{d.open.length ? <ul className="td-list is-two">{d.open.slice(0, 5).map((x) => { const v = d.votes.filter((y) => y.decision_id === x.decision_id); const mine = v.some((y) => y.voter_member_id === w.me);
    return <li key={x.decision_id}><b>{x.title}<small>Open {plural(Math.max(0, -daysTo(indiaDay(x.created_at))), 'day')}</small></b><span className="td-state">{x.status === 'awaiting_trustee_signoff' ? <><Dot tone="review" />Waiting for sign-off</> : <><Dot tone={mine ? 'done' : 'late'} />{plural(v.length, 'vote')}{mine ? ', yours is in' : ', not yours yet'}</>}</span></li>; })}</ul> : <p className="td-sub">Nothing is waiting for a decision.</p>}</Block>
});

// ---- The organisation, or a division's departments side by side ----

type DeptRow = { departmentId: string; name: string; divisionId: string; members: number; openWork: number; overdue: number; awaitingReview: number; hoursLast30Days: number; upcomingDrives: number };
type Org = { people: { activeMembers: number; joinedLast30Days: number }; work: { overdue: number; approvedLast30Days: number }; volunteering: { hoursApprovedLast30Days: number }; drives: { upcomingCount: number }; departments: DeptRow[] };
const organisation = tool<Org>({
  key: 'organisation', page: '/dashboard', for: (w) => w.kind === 'organisation' || w.level === 'division' || w.level === 'hr', own: (w) => w.level === 'division',
  load: async () => { const s = await rpc<Org>('organisation_dashboard'); return Array.isArray(s?.departments) ? s : null; },
  numbers: (d, w) => { if (w.level === 'division') { const mine = d.departments.filter((x) => x.divisionId === w.divisionId); const sum = (k: 'members' | 'overdue' | 'awaitingReview' | 'hoursLast30Days') => mine.reduce((s, x) => s + Number(x[k]), 0);
      return [{ n: sum('members'), label: 'people', note: plural(mine.length, 'department') }, { n: sum('overdue'), label: 'tasks late', tone: sum('overdue') ? 'late' : 'ok' }, { n: sum('awaitingReview'), label: 'waiting for a review' }, { n: `${Math.round(sum('hoursLast30Days'))} h`, label: 'approved in 30 days' }]; }
    return [{ n: d.people.activeMembers, label: 'active members', note: d.people.joinedLast30Days ? `${d.people.joinedLast30Days} joined in 30 days` : undefined }, { n: `${Math.round(d.volunteering.hoursApprovedLast30Days)} h`, label: 'approved in 30 days' }, { n: d.work.overdue, label: 'tasks late', tone: d.work.overdue ? 'late' : 'ok' }]; },
  View: ({ d, w }) => { const mine = w.level === 'division'; const show = (mine ? d.departments.filter((x) => x.divisionId === w.divisionId) : [...d.departments].sort((a, b) => b.overdue - a.overdue).filter((x) => x.openWork > 0).slice(0, 6)); if (!show.length) return null;
    return <Block id="organisation" title={mine ? 'Your departments, side by side' : 'Where work is waiting'} to="/dashboard"><table className="td-table"><thead><tr><th scope="col">Department</th><th scope="col">Open</th><th scope="col">Late</th><th scope="col">To review</th></tr></thead><tbody>{show.map((x) => <tr key={x.departmentId}><th scope="row"><i className="td-dot" style={{ background: departmentColour(w.byId, x.departmentId) }} aria-hidden="true" />{x.name}</th><td>{x.openWork}</td><td className={x.overdue ? 'is-late' : ''}>{x.overdue}</td><td>{x.awaitingReview}</td></tr>)}</tbody></table></Block>; }
});

// ---- Directors: is it getting better? ----

type Month = { department_id: string; period: string; numbers: Record<string, number | null> };
const TREND = ['tasks_approved', 'hours_approved', 'members_active'];
function Line({ code, months }: { code: string; months: Month[] }) {
  const v = months.map((m) => Number(m.numbers?.[code] ?? 0)); const top = Math.max(1, ...v) * 1.15; const W = 240, H = 64;
  const pt = v.map((n, i) => [v.length === 1 ? W : i * W / (v.length - 1), H - n / top * H] as const); const end = pt.at(-1)!;
  return <figure><figcaption>{metricLabel(code)}</figcaption><p><b>{formatMetric(code, v.at(-1)!)}</b><small>was {formatMetric(code, v[0])} in {say(months[0].period, { month: 'short' })}</small></p>
    <svg viewBox={`-4 -4 ${W + 10} ${H + 8}`} aria-hidden="true"><path className="base" d={`M0 ${H}H${W}`} /><path className="line" d={'M' + pt.map((p) => p.join(' ')).join('L')} /><circle cx={end[0]} cy={end[1]} r="4" /></svg></figure>;
}
const trend = tool<Month[]>({
  key: 'trend', page: '/reports', for: (w) => w.level === 'director' || w.level === 'io_director',
  load: async (w) => { const m = list<Month>(await rpc('monthly_reports_list', { p_period: null })).filter((r) => r.department_id === w.dept).sort((a, b) => a.period.localeCompare(b.period)).slice(-6); return m.length >= 2 ? m : null; },
  View: ({ d }) => <Block id="trend" title="Is it getting better?" note="From your monthly reports" to="/reports?view=trends"><div className="td-trend">{TREND.map((c) => <Line key={c} code={c} months={d} />)}</div></Block>
});

// ---- Everyone: work between departments ----

const handoffs = tool<DeptRequest[]>({
  key: 'handoffs', page: '/requests', col: 'side', for: (w) => w.level !== 'tier_1' && w.kind !== 'people',
  load: async (w) => { const open = list<DeptRequest>(await rpc('my_department_requests')).filter((r) => ['sent', 'accepted', 'returned'].includes(r.status) && (w.kind === 'organisation' || w.depts.includes(r.from_department_id) || w.depts.includes(r.to_department_id))).sort((a, b) => a.needed_by.localeCompare(b.needed_by)); return open.length ? open : null; },
  View: ({ d, w }) => <Block id="handoffs" title="Between departments" note={d.length > 4 ? `${d.length} open` : undefined} to="/requests"><ul className="td-hand">{d.slice(0, 4).map((r) => { const incoming = w.depts.includes(r.to_department_id); const late = daysTo(r.needed_by) < 0;
    return <li key={r.request_id}><i className={incoming ? 'is-in' : ''} aria-hidden="true"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12h13M13 6l6 6-6 6" /></svg></i><div><b>{r.title}</b><small>{incoming ? `From ${departmentName(w.byId, r.from_department_id)}` : `To ${departmentName(w.byId, r.to_department_id)}`}</small></div><span className={late ? 'is-late' : ''}>{r.status === 'sent' ? 'No answer yet' : r.status === 'returned' ? 'Sent back' : whenIs(r.needed_by)}</span></li>; })}</ul></Block>
});

/** How each department works, in one breath, after docs/departments. Shown to Tier 1. */
const RULES: Record<string, string[]> = {
  content_writing: ['Every claim needs a source.', 'Copy is final before it goes to Design.', 'Late? Say so before the day, not after.'],
  graphic_design: ['Copy is final before you start.', 'If you can’t read it on a phone, it isn’t done.', 'No child’s face without consent.'],
  social_media_marketing: ['Every photo needs consent first.', 'Design needs five working days.', 'A school or partner writes in? Pass it to PR the same day.'],
  curriculum_development: ['Write for one age group.', 'It must work with almost nothing.', 'Use AI for research only.'],
  volunteer_management: ['No briefing, no drive.', 'Write it up the same day.', 'Can’t come? Say so early.'],
  pr_outreach: ['If it isn’t logged, it didn’t happen.', 'Log it the same day.', 'No dates until volunteers are confirmed.'],
  campaigns: ['Every job has one owner.', 'Blocked? Say so the same day.', 'Ask before you put up a poster.'],
  mumbai_team: ['Same plan, new place.', 'No briefing, no drive.', 'Local people lead.'],
  bangalore_team: ['Visit before you promise.', 'Two sites and one partner, then the gate.', 'Write it down the same day.'],
  human_resources: ['You remind. Managers approve.', 'A welfare concern goes up at once.', 'What people tell you stays with you.']
};
const howWeWork = tool<string[]>({
  key: 'how', page: '/messages', col: 'side', for: (w) => w.level === 'tier_1' && !!w.dept && !!RULES[w.dept],
  load: (w) => Promise.resolve(RULES[w.dept!]),
  View: ({ d, w }) => <section className="td-card" aria-labelledby="td-how" data-tool="how"><div className="td-head"><h2 id="td-how">How we work</h2></div><ul className="td-rules">{d.map((r) => <li key={r}>{r}</li>)}</ul><Link className="btn btn-secondary td-ask" to={`/messages?c=${encodeURIComponent(`dep:${w.dept}`)}`}>Stuck? Ask your team</Link></section>
});

export const TOOLS: Tool[] = [posts, modules, partners, campaign, city, people, drive, votes, issues, organisation, board, trend, handoffs, howWeWork];
