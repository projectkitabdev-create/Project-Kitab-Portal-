import { useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { formatDate, humanize, rpc, useAction, useLoad } from '../lib/data';
import { openChat } from '../lib/chatDock';
import { departmentColour } from '../lib/departmentColours';
import { departmentRoleLabel } from '../lib/departmentRoles';
import { describeRoles, eventLabel, joinNames, tierLabel } from '../lib/labels';
import { isLate, istDay, lastMonths, loadFile, loadPeople, useFileAccess, type FileAccess, type MemberFile, type People, type Person } from '../lib/memberFiles';
import { useMemberPhotos } from '../lib/memberPhotos';
import { rolesBesideTitles, titlesOf } from '../lib/titles';
import { departmentName, useDepartments, type Department } from '../lib/useDepartments';
import { MemberAvatar } from '../components/MemberAvatar';
import { NavIcon } from '../components/NavIcon';
import { ErrorState, SkeletonList } from '../components/States';
import { Notice, PageHeader, Reveal, ViewSwitch } from '../components/Ui';
import { SectionTabs } from '../lib/sections';
import '../styles/member-files.css';

type Departments = Record<string, Department>;
type Action = ReturnType<typeof useAction>;
type Need = { hint: string; title: string; text: string; button: (action: Action) => ReactNode };
type Tab = 'overview' | 'work' | 'drives' | 'history' | 'private';

const WIDE = '(min-width: 1000px)';
const useWide = () => useSyncExternalStore((cb) => { const m = window.matchMedia(WIDE); m.addEventListener('change', cb); return () => m.removeEventListener('change', cb); }, () => window.matchMedia(WIDE).matches);
const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const first = (p: Person) => p.name.split(' ')[0];
const span = (from: string, to: string) => (from === to ? formatDate(from) : `${formatDate(from)} to ${formatDate(to)}`);
/** The same words as the Conduct notes page. */
const NOTE_STATUS: Record<string, string> = { noted: 'Reminder', awaiting_hr: 'With HR', upheld: 'Upheld', upheld_no_action: 'Upheld, no further action', not_upheld: 'Not upheld' };
const DAY: Record<string, string> = { mon: 'Monday', tue: 'Tuesday', wed: 'Wednesday', thu: 'Thursday', fri: 'Friday', sat: 'Saturday', sun: 'Sunday' };

function titleOf(p: Person, d: People, byId: Departments): string {
  const titles = titlesOf(p.id, d.titles);
  const roles = [...titles, ...describeRoles(rolesBesideTitles(p.roles, titles), (x) => departmentName(byId, x))];
  if (roles.length) return roles.join(' · ');
  const home = p.departments[0];
  return home ? `${departmentRoleLabel(home.role)}, ${departmentName(byId, home.id)}` : 'Member';
}

const loadLine = (open: { status: string; due_date: string | null }[]) => {
  const late = open.filter(isLate).length;
  return open.length ? `${count(open.length, 'open task')}${late ? `, ${late} late` : ''}` : 'No open tasks';
};

/** What is waiting on this viewer about this person, most pressing first. Nobody is asked to act on themselves. */
function needsOf(p: Person, d: People, a: FileAccess): Need[] {
  if (p.id === a.me) return [];
  const out: Need[] = [];
  const go = (to: string, label: string, plain = false) => <Link className={`btn ${plain ? 'mf-line' : 'mf-navy'}`} to={to}>{label}</Link>;
  if (d.appointments.some((x) => x.target_member_id === p.id)) {
    out.push({ hint: 'Appointment to vote on', title: `An appointment for ${first(p)} is waiting`, text: 'It needs a Council vote. You have not voted yet.', button: () => go('/council', 'Read it in Council') });
  }
  const complaint = d.complaints.find((c) => c.against_member_id === p.id && c.status !== 'closed');
  if (complaint) {
    out.push({ hint: 'Complaint open', title: `Complaint ${complaint.ref} is open`, text: `Filed ${formatDate(complaint.filed_at)}. ${complaint.status === 'open' ? 'No one has started on it yet.' : 'It is being reviewed.'}`, button: () => go('/complaints', 'Open Complaints') });
  }
  const note = d.conduct.find((n) => n.memberId === p.id && n.canDecide);
  if (note) out.push({ hint: 'Conduct note to decide', title: `Decide the note from ${note.driveTitle}`, text: `Recorded ${formatDate(note.recordedAt)}.`, button: () => go('/conduct', 'Open Conduct notes') });
  const leave = d.leaves.find((l) => l.member_id === p.id && l.can_decide);
  if (leave) {
    const away = d.leaves.filter((l) => l.member_id !== p.id && l.department_id && l.department_id === leave.department_id && l.status === 'approved' && l.starts_on <= leave.ends_on && l.ends_on >= leave.starts_on);
    out.push({
      hint: 'Leave to decide', title: `Decide ${first(p)}’s leave`,
      text: `${span(leave.starts_on, leave.ends_on)}. “${leave.reason}” ${away.length ? `${joinNames([...new Set(away.map((l) => l.member_name))])} ${away.length === 1 ? 'is' : 'are'} away then too.` : 'No one else in the department is away then.'}`,
      button: (action) => <>
        <button type="button" className="btn mf-navy" disabled={action.busy} onClick={() => void action.run(() => rpc('decide_leave', { p_leave_id: leave.leave_id, p_decision: 'approved', p_note: null }), `${leave.ref} approved. ${first(p)} has been told.`)}>Approve</button>
        {go('/leaves', 'Decline in Leave', true)}
      </>
    });
  }
  const run = a.signsOff && d.runs.find((r) => r.member_id === p.id);
  if (run) {
    out.push({
      hint: 'Onboarding to sign off', title: `Sign off ${first(p)}’s onboarding`, text: `Finished ${formatDate(run.member_completed_at)}.`,
      button: (action) => <>
        <button type="button" className="btn mf-navy" disabled={action.busy} onClick={() => void action.run(() => rpc('hr_review_onboarding', { p_member_id: p.id, p_decision: 'approve', p_note: '' }), `${first(p)}’s onboarding is signed off.`)}>Sign off</button>
        {go('/members', 'Ask for changes', true)}
      </>
    });
  }
  const flag = d.flags.find((f) => f.member_id === p.id && f.inactive);
  if (flag && (a.hrLead || a.hrDepartments.length > 0)) {
    out.push({ hint: `Check-in due ${formatDate(flag.check_in_due)}`, title: `Check in with ${first(p)}`, text: `Nothing recorded since ${formatDate(flag.last_activity_at)}. HR checks in by ${formatDate(flag.check_in_due)}.`, button: (action) => <MessageButton p={p} action={action} className="btn mf-navy" /> });
  }
  return out;
}

function MessageButton({ p, action, className = 'btn btn-secondary' }: { p: Person; action: Action; className?: string }) {
  return (
    <button type="button" className={className} disabled={action.busy} onClick={() => void action.run(async () => {
      const { channelId } = await rpc<{ channelId: string }>('start_direct_chat', { p_member: p.id });
      openChat({ channelId });
    }, `Your chat with ${first(p)} is open.`)}><NavIcon name="messages" />Message {first(p)}</button>
  );
}

/**
 * The member profile: one person's record beside the list of people. HR, the Council and Integrated
 * Operations each see only what they could already read elsewhere (lib/memberFiles.ts).
 */
export function MemberFiles({ below }: { below?: ReactNode }) {
  const a = useFileAccess();
  const { byId, loading: naming } = useDepartments();
  const active = Object.values(byId).filter((x) => x.status === 'active').map((x) => x.department_id).sort();
  const wide = useWide();
  const [params] = useSearchParams();
  const asked = params.get('person');
  // Never kept on the device: leave reasons, conduct notes and complaints are in here.
  const { data, error, reload } = useLoad(async () => (naming ? null : loadPeople(a, active)), [naming, a.me, active.join()], { cacheKey: false });
  const action = useAction(reload);
  const [q, setQ] = useState('');
  const [show, setShow] = useState<'all' | 'needs'>('all');
  const photos = useMemberPhotos(useMemo(() => (data?.people ?? []).map((p) => p.id), [data]));

  if (error && !data) return <div className="page box"><ErrorState message={error} onRetry={() => void reload()} /></div>;
  if (!data) return <div className="page box"><PageHeader title="Members" /><SkeletonList label="Loading members" /></div>;

  const people = data.people.map((p) => ({ p, needs: needsOf(p, data, a), title: titleOf(p, data, byId), open: data.open.filter((t) => t.member_id === p.id) }))
    .sort((x, y) => Number(y.needs.length > 0) - Number(x.needs.length > 0) || Number(x.p.status !== 'active') - Number(y.p.status !== 'active') || x.p.name.localeCompare(y.p.name));
  const waiting = people.filter((x) => x.needs.length);
  const text = q.trim().toLowerCase();
  const listed = (show === 'needs' ? waiting : people).filter((x) => !text || `${x.p.name} ${x.title} ${x.p.departments.map((d) => departmentName(byId, d.id)).join(' ')}`.toLowerCase().includes(text));
  const one = people.find((x) => x.p.id === asked) ?? (wide && !asked ? people[0] : undefined);
  const missing = asked && !one;

  const list = (
    <aside className="mf-side" aria-label="People">
      {one ? <h2>Members</h2> : <PageHeader title="Members" lead={a.records ? undefined : 'Everyone on a department board: their work, leave and activity.'} />}
      <input type="search" className="mf-find" aria-label="Find a member" placeholder="Name, role or department" value={q} onChange={(e) => setQ(e.target.value)} />
      {(waiting.length > 0 || show === 'needs') && <ViewSwitch label="Which members" value={show} onChange={setShow} options={[{ value: 'all', label: 'Everyone' }, { value: 'needs', label: `Needs you (${waiting.length})` }]} />}
      {below && <Reveal label="Portal banner">{below}</Reveal>}
      {listed.length === 0 ? <p className="muted">{show === 'needs' ? 'Nobody is waiting on you.' : 'No one matches. Try a name, a role or a department.'}</p> : (
        <ul className="mf-people">{listed.map(({ p, needs, title, open }) => (
          <li key={p.id}><Link to={`/members?person=${encodeURIComponent(p.id)}`} aria-current={one?.p.id === p.id ? 'true' : undefined}>
            <MemberAvatar memberId={p.id} name={p.name} photo={photos[p.id]} size={40} />
            <span><strong>{p.name}</strong><small className={needs.length ? 'is-need' : undefined}>{needs[0]?.hint ?? (p.id === a.me ? 'You' : p.status !== 'active' ? humanize(p.status) : a.records ? title : loadLine(open))}</small></span>
          </Link></li>))}
        </ul>
      )}
    </aside>
  );
  if (missing) return <div className="page box"><PageHeader title="Member not found" lead="This person is not in the departments you look after, or has no record here." /><Link className="btn btn-secondary" to="/members">Back to Members</Link></div>;
  return (
    <div className="page box mf">
      {(wide || !one) && list}
      {one && <Profile key={one.p.id} p={one.p} title={one.title} needs={one.needs} d={data} a={a} byId={byId} photo={photos[one.p.id]} action={action} />}
    </div>
  );
}

function Profile({ p, title, needs, d, a, byId, photo, action }: {
  p: Person; title: string; needs: Need[]; d: People; a: FileAccess; byId: Departments; photo?: string; action: Action;
}) {
  const { data: f, error, reload } = useLoad(() => loadFile(a, p), [p.id], { cacheKey: false });
  const [params, setParams] = useSearchParams();
  const own = p.id === a.me;
  const flag = d.flags.find((x) => x.member_id === p.id);
  const tabs: { value: Tab; label: string }[] = [
    { value: 'overview', label: 'Overview' },
    ...(a.work ? [{ value: 'work' as const, label: 'Work' }] : []),
    ...(a.drives ? [{ value: 'drives' as const, label: 'Drives' }] : []),
    ...(a.audit ? [{ value: 'history' as const, label: 'History' }] : []),
    ...((a.conduct || a.complaints || a.leave) && !own ? [{ value: 'private' as const, label: a.conduct ? 'Private' : 'Leave' }] : [])
  ];
  const tab = tabs.find((t) => t.value === params.get('tab'))?.value ?? 'overview';
  const choose = (v: Tab) => { const next = new URLSearchParams(params); next.set('person', p.id); if (v === 'overview') next.delete('tab'); else next.set('tab', v); setParams(next, { replace: true }); };
  // A person opened from the list starts at the top, with the reader on their name.
  useEffect(() => { window.scrollTo(0, 0); }, []);

  return (
    <section className="mf-main" aria-label={p.name}>
      <Link className="mf-back" to="/members">{a.records ? 'Members page' : 'Everyone'}</Link>
      <div className="mf-who">
        <MemberAvatar memberId={p.id} name={p.name} photo={photo} size={64} />
        {/* The person's own tabs follow; the section's tabs beside the name would be a second row of them. */}
        <SectionTabs.Provider value={null}><PageHeader title={p.name} lead={`${title}${p.status !== 'active' ? `. ${humanize(p.status)}` : flag?.inactive ? `. Last active ${formatDate(flag.last_activity_at)}` : ''}`}
          action={own || p.status !== 'active' ? undefined : <MessageButton p={p} action={action} />} /></SectionTabs.Provider>
      </div>
      <Notice notice={action.notice} />
      <ViewSwitch label={`Show for ${p.name}`} value={tab} options={tabs} onChange={choose} />
      {error && !f ? <ErrorState message={error} onRetry={() => void reload()} /> : !f ? <SkeletonList label={`Loading ${p.name}`} /> : (
        tab === 'work' ? <Work f={f} p={p} /> : tab === 'drives' ? <Drives f={f} p={p} /> : tab === 'history' ? <History f={f} />
          : tab === 'private' ? <Private p={p} d={d} a={a} />
          : <div className="mf-two">
              <div className="mf-stack"><Lead p={p} needs={needs} f={f} own={own} action={action} /><Months f={f} /></div>
              <About p={p} d={d} f={f} byId={byId} own={own} a={a} />
            </div>
      )}
    </section>
  );
}

function Lead({ p, needs, f, own, action }: { p: Person; needs: Need[]; f: MemberFile; own: boolean; action: Action }) {
  if (needs.length) {
    return (
      <>
        <section className="lid lid--gold mf-lead"><h2>{needs[0].title}</h2><p>{needs[0].text}</p><div className="mf-acts">{needs[0].button(action)}</div></section>
        {needs.length > 1 && <section className="card"><h2>Also waiting</h2><ul className="mf-rows">{needs.slice(1).map((n) => <li key={n.title}><strong>{n.title}</strong></li>)}</ul></section>}
      </>
    );
  }
  const open = (f.tasks ?? []).filter((t) => t.status !== 'approved');
  const late = open.filter(isLate).length;
  const oldest = open.filter(isLate).sort((x, y) => x.due_date!.localeCompare(y.due_date!))[0];
  const [head, text] = own ? ['This is your own record', 'Anything raised about you does not show here.']
    : p.status !== 'active' ? [`${first(p)} is ${p.status}`, 'They cannot use the portal until HR makes them active again.']
    : !f.tasks ? [`Nothing is waiting for ${first(p)}`, 'No leave, onboarding or conduct note needs you.']
    : late ? [`${first(p)} is behind on ${count(late, 'task')}`, `“${oldest.title}” was due ${formatDate(oldest.due_date)}. ${count(open.length, 'open task')} in all.`]
    : open.length < 4 ? [`${first(p)} has room for work`, `${loadLine(open)}${open.length ? ', none late' : ''}.`]
    : [`${first(p)} is on time`, `${loadLine(open)}, none late.`];
  return <section className="card mf-lead"><h2>{head}</h2><p className="subtle">{text}</p></section>;
}

function Months({ f }: { f: MemberFile }) {
  const months = lastMonths();
  const inMonth = (at: string | null, m: string) => !!at && istDay(at).startsWith(m);
  const line = months.map((m) => {
    const done = [...new Set((f.sent ?? []).filter((s) => inMonth(s.reviewed_at, m)).map((s) => s.assignment_id))];
    const dated = done.filter((id) => f.tasks?.find((t) => t.assignment_id === id)?.due_date);
    const onTime = dated.filter((id) => (f.sent ?? []).some((s) => s.assignment_id === id && istDay(s.submitted_at) <= f.tasks!.find((t) => t.assignment_id === id)!.due_date!));
    const kpis = (f.kpis ?? []).filter((k) => k.period.startsWith(m));
    return { m, done: done.length, dated: dated.length, onTime: onTime.length, hours: (f.entries ?? []).filter((e) => inMonth(e.reviewed_at, m)).reduce((s, e) => s + Number(e.approved_hours), 0), met: kpis.filter((k) => k.mark === 'met').length, kpis: kpis.length };
  });
  if (!f.sent && !f.entries) return null;
  if (!line.some((x) => x.done || x.hours || x.kpis)) return <section className="card"><h2>Last six months</h2><p className="muted">Nothing finished or approved yet.</p></section>;
  return (
    <section className="card">
      <h2 id="mf-months">Last six months</h2>
      <table className="mf-months" aria-labelledby="mf-months">
        <thead><tr><th scope="col">Month</th>{f.sent && <><th scope="col">Finished</th><th scope="col">On time</th></>}{f.entries && <th scope="col">Hours</th>}{f.kpis && <th scope="col">KPIs met</th>}</tr></thead>
        <tbody>{line.map((x) => (
          <tr key={x.m}><th scope="row">{new Date(`${x.m}-15T00:00:00Z`).toLocaleDateString('en-IN', { month: 'long' })}</th>
            {f.sent && <><td>{x.done}</td><td>{x.dated ? `${x.onTime} of ${x.dated}` : '–'}</td></>}
            {f.entries && <td>{Math.round(x.hours * 100) / 100}</td>}
            {f.kpis && <td>{x.kpis ? `${x.met} of ${x.kpis}` : '–'}</td>}</tr>))}
        </tbody>
      </table>
      {f.sent && <p className="subtle">On time counts only finished tasks that had a due date.</p>}
    </section>
  );
}

function About({ p, d, f, byId, own, a }: { p: Person; d: People; f: MemberFile; byId: Departments; own: boolean; a: FileAccess }) {
  const nameOf = (id: string) => d.people.find((x) => x.id === id)?.name;
  const contacts = d.people.filter((x) => x.id !== p.id && x.roles.some((r) => r.roleCode === 'department_hr' && p.departments.some((dep) => dep.id === r.departmentId))).map((x) => x.name);
  const flag = d.flags.find((x) => x.member_id === p.id);
  const today = istDay();
  const away = own ? undefined : d.leaves.filter((l) => l.member_id === p.id && (l.status === 'approved' || l.status === 'pending') && l.ends_on >= today).sort((x, y) => x.starts_on.localeCompare(y.starts_on))[0];
  const supervisor = f.intern && nameOf(f.intern.supervisor_member_id);
  return (
    <section className="card mf-about">
      <h2>About</h2>
      <dl>
        <dt>Departments</dt>
        <dd>{p.departments.length === 0 ? 'None' : p.departments.map((x) => <span key={x.id} className="mf-dept"><i style={{ background: departmentColour(byId, x.id) }} aria-hidden="true" />{departmentName(byId, x.id)}<small>{departmentRoleLabel(x.role)}</small></span>)}</dd>
        {!p.appointed && p.tier && <><dt>Tier</dt><dd>{tierLabel(p.tier)}</dd></>}
        {away && <><dt>Away</dt><dd>{span(away.starts_on, away.ends_on)}{away.status === 'pending' ? ', waiting for HR' : ''}</dd></>}
        {f.intern && <><dt>Internship</dt><dd>{span(f.intern.started_on, f.intern.planned_end_on)}{supervisor ? `. ${supervisor} supervises.` : ''}</dd></>}
        {a.records && <><dt>Department HR</dt><dd>{contacts.length ? joinNames(contacts) : 'No one yet'}</dd></>}
        {f.skills && <><dt>Free days</dt><dd>{f.skills.days.length ? joinNames(f.skills.days.map((x) => DAY[x] ?? x)) : 'Not filled in'}</dd><dt>Skills</dt><dd>{f.skills.skills || 'Not filled in'}</dd></>}
        {flag && flag.no_shows > 0 && <><dt>Missed drives</dt><dd>{flag.no_shows}{flag.on_no_show_list ? ', on the no-show list' : ''}</dd></>}
      </dl>
    </section>
  );
}

const STATE: Record<string, string> = { submitted: 'With the reviewer', changes_requested: 'Changes asked for' };
function Work({ f, p }: { f: MemberFile; p: Person }) {
  const open = (f.tasks ?? []).filter((t) => t.status !== 'approved').sort((x, y) => (x.due_date ?? '9').localeCompare(y.due_date ?? '9'));
  const when = new Map((f.sent ?? []).map((s) => [s.assignment_id, s.reviewed_at!]));
  const done = (f.tasks ?? []).filter((t) => when.has(t.assignment_id)).sort((x, y) => when.get(y.assignment_id)!.localeCompare(when.get(x.assignment_id)!)).slice(0, 12);
  return (
    <div className="mf-pair">
      <section className="card"><h2>Open work ({open.length})</h2>
        {open.length === 0 ? <p className="muted">{first(p)} has no open tasks.</p> : <ul className="mf-rows">{open.map((t) => (
          <li key={t.assignment_id}><span><strong>{t.title}</strong><small>{t.ref}</small></span><small className={isLate(t) ? 'is-late' : undefined}>{STATE[t.status] ?? (t.due_date ? `${isLate(t) ? 'Late, due' : 'Due'} ${formatDate(t.due_date)}` : 'No due date')}</small></li>))}</ul>}
      </section>
      <section className="card"><h2>Finished lately</h2>
        {done.length === 0 ? <p className="muted">Nothing finished in the last six months.</p> : <ul className="mf-rows">{done.map((t) => <li key={t.assignment_id}><strong>{t.title}</strong><small>{formatDate(when.get(t.assignment_id))}</small></li>)}</ul>}
      </section>
    </div>
  );
}

function Drives({ f, p }: { f: MemberFile; p: Person }) {
  const list = f.drives ?? [];
  const known = list.filter((x) => x.outcome);
  const came = known.filter((x) => x.outcome === 'attended').length;
  return (
    <section className="card"><h2>{known.length ? `Came to ${came} of ${count(known.length, 'drive')}` : 'Drives'}</h2>
      {list.length === 0 ? <p className="muted">{first(p)} has not signed up for a drive yet.</p> : <ul className="mf-rows">{list.slice(0, 20).map((x) => (
        <li key={x.drive_id}><span><strong>{x.title}</strong><small>{formatDate(x.starts_at)}</small></span><small className={x.outcome === 'no_show' ? 'is-late' : undefined}>{x.outcome === 'attended' ? 'Came' : x.outcome === 'no_show' ? 'Did not come' : Date.parse(x.starts_at) > Date.now() ? 'Signed up' : 'Not recorded'}</small></li>))}</ul>}
    </section>
  );
}

function History({ f }: { f: MemberFile }) {
  const list = f.events ?? [];
  return (
    <section className="card"><h2>History</h2>
      {list.length === 0 ? <p className="muted">Nothing recorded yet.</p> : <ul className="mf-rows">{list.map((e, i) => <li key={i}><span>{eventLabel(e.event_type)}</span><small>{formatDate(e.created_at)}</small></li>)}</ul>}
    </section>
  );
}

function Private({ p, d, a }: { p: Person; d: People; a: FileAccess }) {
  const leaves = d.leaves.filter((l) => l.member_id === p.id);
  const notes = d.conduct.filter((n) => n.memberId === p.id);
  const complaints = d.complaints.filter((c) => c.against_member_id === p.id);
  const part = (title: string, empty: string, items: { key: string; text: ReactNode; meta: string }[]) => (
    <section className="card"><h2>{title}</h2>{items.length === 0 ? <p className="muted">{empty}</p> : <ul className="mf-notes">{items.map((x) => <li key={x.key}><p>{x.text}</p><small>{x.meta}</small></li>)}</ul>}</section>
  );
  return (
    <>
      <p className="subtle">Keep what you read here private.</p>
      <div className="mf-pair">
        {a.leave && part('Leave', 'No leave asked for.', leaves.map((l) => ({ key: l.leave_id, text: l.reason, meta: `${span(l.starts_on, l.ends_on)}. ${humanize(l.kind)}. ${humanize(l.status)}` })))}
        {a.conduct && part('Conduct notes', 'No conduct notes.', notes.map((n) => ({ key: n.noteId, text: n.whatHappened, meta: `${n.driveTitle}, ${formatDate(n.recordedAt)}. ${NOTE_STATUS[n.status] ?? humanize(n.status)}` })))}
        {/* The Council handles only complaints about an HR Lead, so for anyone else it says so rather than "none". */}
        {a.complaints && (a.hrLead || p.roles.some((r) => r.roleCode === 'hr_admin')
          ? part('Complaints', 'No complaints.', complaints.map((c) => ({ key: c.complaint_id, text: c.title, meta: `${c.ref}, ${formatDate(c.filed_at)}. ${humanize(c.status)}` })))
          : part('Complaints', 'HR handles complaints about members. The Council sees only those about an HR Lead.', []))}
      </div>
    </>
  );
}
