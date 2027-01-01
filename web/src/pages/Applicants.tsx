import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { formatDate, rpc, useAction, useLoad } from '../lib/data';
import { AGE_BANDS, longDate, slotTime, timesBetween, todayIst, type AgeBand } from '../lib/recruitment';
import { useProfile, useSession } from '../lib/session';
import { departmentName, useDepartments } from '../lib/useDepartments';
import { Drawer } from '../components/Drawer';
import { Field, Notice, PageHeader } from '../components/Ui';
import { EmptyState, ErrorState } from '../components/States';
import { PageSkeleton } from '../components/Skeleton';
import '../styles/hr-tools.css';
import '../styles/applicants.css';

type Stage = 'new' | 'shortlisted' | 'interview' | 'decision' | 'closed';
type Applicant = { applicationId: string; name: string; city: string; departmentId: string; under18: boolean; appliedAt: string; stage: Stage; outcome: 'accepted' | 'rejected' | null;
  interviewAt: string | null; interviewer: string | null; decideBy: string | null; scorecards: number; scoredByMe: boolean; joined: boolean; invited: boolean };
type Slot = { slotId: string; departmentId: string; memberId: string; name: string; startsAt: string; endsAt: string; link: string; applicationId: string | null };
type Round = { roundId: string; name: string; departmentIds: string[]; opensOn: string; closesOn: string; open: boolean; closedEarly: boolean; deleteOn: string; waitingForParent: number;
  interviewers: { memberId: string; name: string; departmentId: string }[]; slots: Slot[]; applications: Applicant[] };
type Board = { canManageRounds: boolean; departments: string[]; people: { memberId: string; name: string }[] | null; rounds: Round[] };
type Marks = { motivation: number; skills: number; communication: number; reliability: number };
type Score = Marks & { name: string; mine: boolean; recommend: 'yes' | 'maybe' | 'no'; note: string | null };
type Detail = { applicationId: string; access: 'manage' | 'interview'; name: string; city: string; ageBand: AgeBand; why: string; workLink: string | null; consent: string; othersHidden: boolean; scores: Score[];
  email?: string; emails?: { kind: string; sentAt: string | null; failed: boolean }[] };
type Act = ReturnType<typeof useAction>;

const COLUMNS: { stage: Stage; title: string; none: string }[] = [
  { stage: 'new', title: 'New', none: 'Nobody new' }, { stage: 'shortlisted', title: 'Shortlisted', none: 'Nobody choosing a time' }, { stage: 'interview', title: 'Interview', none: 'No interviews booked' },
  { stage: 'decision', title: 'Decision', none: 'Nobody waiting for an answer' }, { stage: 'closed', title: 'Closed', none: 'Nobody yet' }];
const MARKS: { key: keyof Marks; label: string }[] = [{ key: 'motivation', label: 'Motivation' }, { key: 'skills', label: 'Skills for this team' }, { key: 'communication', label: 'Communication' }, { key: 'reliability', label: 'Time and reliability' }];
const RECOMMEND = { yes: 'Yes', maybe: 'Maybe', no: 'No' } as const;
const EMAILS: Record<string, string> = { received: 'We have your application', parent: 'Asked their parent', parent_reminder: 'Reminded their parent', choose_time: 'Choose a time', choose_again: 'Choose another time', booked: 'Interview booked', rejected: 'Your answer' };
const late = (a: Applicant) => !!a.decideBy && new Date(a.decideBy).getTime() < Date.now();

/** People applying to join: rounds, interviews, scorecards and answers (api.recruitment). Nothing here is kept on the device. */
export function ApplicantsPage() {
  const { byId } = useDepartments();
  const me = useProfile().member.memberId;
  const { data, error, loading, reload } = useLoad(() => rpc<Board>('recruitment'), [], { cacheKey: false });
  const action = useAction(reload);
  const [roundId, setRoundId] = useState('');
  const [openId, setOpenId] = useState('');
  const [editing, setEditing] = useState<'' | 'new' | 'edit'>('');
  const [copied, setCopied] = useState(false);
  if (error && !data) return <div className="page box"><ErrorState message={error} onRetry={() => void reload()} /></div>;
  if (loading && !data) return <PageSkeleton label="Loading applicants" />;
  const d = data!;
  const round = d.rounds.find((r) => r.roundId === roundId) ?? d.rounds.find((r) => r.open) ?? d.rounds[0];
  const applicant = round?.applications.find((a) => a.applicationId === openId);
  const link = `${location.origin}/apply`;
  const mine = round?.interviewers.filter((i) => i.memberId === me).map((i) => i.departmentId) ?? [];
  const running = round && !round.closedEarly && round.closesOn >= todayIst();
  const copy = async () => { try { await navigator.clipboard.writeText(link); setCopied(true); window.setTimeout(() => setCopied(false), 2500); } catch { /* the link is on screen */ } };

  return (
    <div className="page box applicants">
      <PageHeader title="Applicants" lead="People applying to join, from their application to their answer."
        action={d.canManageRounds ? <button type="button" className="btn btn-primary" onClick={() => setEditing('new')}>Open a round</button> : undefined} />
      <Notice notice={action.notice} />
      {!round && <EmptyState title="No round yet">{d.canManageRounds ? 'Open a round to take applications. Nothing is public until you do.' : 'HR opens a round when Project Kitab is taking applications.'}</EmptyState>}
      {round && (
        <>
          <section className="card" aria-labelledby="round-heading">
            <div className="ap-round">
              <div>
                <h2 id="round-heading">{round.name}</h2>
                <p className="muted">{round.departmentIds.map((x) => departmentName(byId, x)).join(', ')}. {round.open ? `Open until ${longDate(round.closesOn)}.` : running ? `Opens ${longDate(round.opensOn)}.` : `Closed. People who don’t join are deleted on ${longDate(round.deleteOn)}.`}</p>
              </div>
              {d.rounds.length > 1 && <Field label="Round"><select value={round.roundId} onChange={(e) => { setRoundId(e.target.value); setOpenId(''); }}>{d.rounds.map((r) => <option key={r.roundId} value={r.roundId}>{r.name}{r.open ? ' (open)' : ''}</option>)}</select></Field>}
            </div>
            {round.open && <p>Share this link: <strong className="ap-link">{link}</strong></p>}
            {round.waitingForParent > 0 && <p className="muted">{round.waitingForParent} under 18 {round.waitingForParent === 1 ? 'is' : 'are'} waiting for a parent to agree. They show here once a parent says yes.</p>}
            <div className="actions">
              {round.open && <button type="button" className="btn btn-secondary" onClick={() => void copy()}>{copied ? 'Copied' : 'Copy the link'}</button>}
              {d.canManageRounds && running && <button type="button" className="btn btn-secondary" onClick={() => setEditing('edit')}>Change the round</button>}
            </div>
          </section>

          <div className="ap-board">
            {COLUMNS.map((c) => {
              const list = round.applications.filter((a) => a.stage === c.stage);
              return (
                <section key={c.stage} className="ap-col" aria-label={`${c.title}, ${list.length}`}>
                  <h2>{c.title} <span>{list.length}</span></h2>
                  {list.length === 0 ? <p className="muted">{c.none}</p> : (
                    <ul>{list.map((a) => (
                      <li key={a.applicationId}>
                        <button type="button" className={`ap-card${late(a) ? ' is-late' : ''}`} onClick={() => setOpenId(a.applicationId)}>
                          <strong>{a.name}</strong>
                          <span>{departmentName(byId, a.departmentId)}{a.under18 ? ', under 18' : ''}</span>
                          <span className="ap-next">{nextLine(a)}</span>
                        </button>
                      </li>))}</ul>
                  )}
                </section>
              );
            })}
          </div>

          <Times round={round} mine={mine} board={d} me={me} action={action} names={(x) => departmentName(byId, x)} />
        </>
      )}
      {editing && <RoundForm round={editing === 'edit' ? round : undefined} action={action} onDone={() => setEditing('')} />}
      {applicant && <ApplicantDrawer key={applicant.applicationId} a={applicant} action={action} department={departmentName(byId, applicant.departmentId)} onClose={() => setOpenId('')} />}
    </div>
  );
}

function nextLine(a: Applicant): string {
  if (a.stage === 'new') return `Applied ${formatDate(a.appliedAt)}`;
  if (a.stage === 'shortlisted') return 'Choosing a time';
  if (a.stage === 'interview') return `${slotTime(a.interviewAt!)}, with ${a.interviewer}`;
  if (a.stage === 'decision') return `${late(a) ? 'Late. Answer was due' : 'Answer by'} ${formatDate(a.decideBy)}. ${a.scorecards} of 2 scorecards`;
  return a.outcome === 'rejected' ? 'Not this time' : a.joined ? 'Joined' : a.invited ? 'Invited' : 'Accepted, not invited yet';
}

function RoundForm({ round, action, onDone }: { round?: Round; action: Act; onDone: () => void }) {
  const { byId } = useDepartments();
  const [name, setName] = useState(round?.name ?? '');
  const [depts, setDepts] = useState<string[]>(round?.departmentIds ?? []);
  const [opens, setOpens] = useState(round?.opensOn ?? todayIst());
  const [closes, setCloses] = useState(round?.closesOn ?? '');
  const [sure, setSure] = useState(false);
  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (await action.run(() => rpc('recruitment_save_round', { p_round_id: round?.roundId ?? null, p_name: name, p_department_ids: depts, p_opens_on: opens, p_closes_on: closes }), round ? 'The round is changed.' : 'The round is saved.')) onDone();
  };
  return (
    <Drawer label={round ? 'Change the round' : 'Open a round'} onClose={onDone}>
      <button type="button" className="btn btn-secondary drawer-close" onClick={onDone}>Close<span className="visually-hidden"> the form</span></button>
      <h2>{round ? 'Change the round' : 'Open a round'}</h2>
      <Notice notice={action.notice} />
      {!round && <p className="muted">From the opening day, anyone with the link can apply until the closing day.</p>}
      <form className="form" onSubmit={(e) => void save(e)}>
        <Field label="Name" hint="Applicants see this."><input type="text" value={name} onChange={(e) => setName(e.target.value)} minLength={3} maxLength={80} required /></Field>
        <fieldset className="checkbox-group"><legend className="field-label">Teams taking people</legend>
          {Object.values(byId).filter((x) => x.status === 'active').map((x) => (
            <label key={x.department_id} className="check-row"><input type="checkbox" checked={depts.includes(x.department_id)} onChange={(e) => setDepts((p) => (e.target.checked ? [...p, x.department_id] : p.filter((y) => y !== x.department_id)))} /><span>{x.name}</span></label>))}
        </fieldset>
        <div className="form-row">
          <Field label="Opens"><input type="date" value={opens} onChange={(e) => setOpens(e.target.value)} required /></Field>
          <Field label="Closes" hint="The last day to apply."><input type="date" value={closes} min={opens > todayIst() ? opens : todayIst()} onChange={(e) => setCloses(e.target.value)} required /></Field>
        </div>
        <button type="submit" className="btn btn-primary" disabled={action.busy || depts.length === 0}>{round ? 'Save the round' : 'Save and open it'}</button>
      </form>
      {round && (sure ? (
        <div className="stack"><p>Nobody new can apply after this, and it can’t be opened again. People already in it carry on.</p>
          <div className="actions"><button type="button" className="btn btn-danger" disabled={action.busy} onClick={() => void action.run(() => rpc('recruitment_close_round', { p_round_id: round.roundId }), 'The round is closed.').then((ok) => ok && onDone())}>Yes, close it</button>
            <button type="button" className="btn btn-secondary" onClick={() => setSure(false)}>Keep it open</button></div></div>
      ) : <button type="button" className="btn btn-text" onClick={() => setSure(true)}>Close the round now</button>)}
    </Drawer>
  );
}

/** Who interviews for which team, and the times they are free. */
function Times({ round, mine, board, me, action, names }: { round: Round; mine: string[]; board: Board; me: string; action: Act; names: (id: string) => string }) {
  const manages = round.departmentIds.filter((x) => board.departments.includes(x));
  const [dept, setDept] = useState('');
  const [person, setPerson] = useState('');
  const team = manages.includes(dept) ? dept : manages[0] ?? '';
  const free = round.slots.filter((s) => !s.applicationId);
  const waiting = manages.filter((x) => round.applications.some((a) => a.departmentId === x && a.stage === 'shortlisted') && !free.some((s) => s.departmentId === x));
  const nameOf = (s: Slot) => round.applications.find((a) => a.applicationId === s.applicationId)?.name;
  return (
    <section className="card" aria-labelledby="times-heading">
      <h2 id="times-heading">Interviewers and their times</h2>
      {waiting.length > 0 && <p className="notice notice-info">{waiting.map(names).join(' and ')} {waiting.length === 1 ? 'has' : 'have'} someone waiting to choose a time, and no free times. Their email goes out once an interviewer adds one.</p>}
      {round.interviewers.length === 0 ? <p className="muted">No interviewers yet.</p> : (
        <ul className="ap-people">{round.interviewers.map((i) => (
          <li key={`${i.memberId}${i.departmentId}`}><span><strong>{i.name}</strong> for {names(i.departmentId)}, {free.filter((s) => s.memberId === i.memberId && s.departmentId === i.departmentId).length} free</span>
            {manages.includes(i.departmentId) && <button type="button" className="btn btn-text" disabled={action.busy} onClick={() => void action.run(() => rpc('recruitment_set_interviewer', { p_round_id: round.roundId, p_department_id: i.departmentId, p_member_id: i.memberId, p_on: false }), `${i.name} is no longer an interviewer. Interviews already booked stay with them.`)}>Remove<span className="visually-hidden"> {i.name}</span></button>}
          </li>))}</ul>
      )}
      {manages.length > 0 && (
        <form className="form ap-add" onSubmit={(e) => { e.preventDefault(); void action.run(() => rpc('recruitment_set_interviewer', { p_round_id: round.roundId, p_department_id: team, p_member_id: person, p_on: true }), person === me ? 'You’re an interviewer. Add your times below.' : 'They’ve been asked to add their times.').then((ok) => ok && setPerson('')); }}>
          <div className="form-row">
            <Field label="Add an interviewer"><select value={person} onChange={(e) => setPerson(e.target.value)} required><option value="">Choose a member</option>{(board.people ?? []).map((p) => <option key={p.memberId} value={p.memberId}>{p.name}</option>)}</select></Field>
            <Field label="For"><select value={team} onChange={(e) => setDept(e.target.value)}>{manages.map((x) => <option key={x} value={x}>{names(x)}</option>)}</select></Field>
          </div>
          <button type="submit" className="btn btn-secondary" disabled={action.busy || !person}>Add them</button>
        </form>
      )}
      {mine.length > 0 && <AddTimes round={round} mine={mine} action={action} names={names} last={round.slots.find((s) => s.memberId === me)?.link ?? ''} />}
      {round.slots.length > 0 && (
        <>
          <h3 className="ap-times">Times</h3>
          <ul className="ap-people">{round.slots.map((s) => {
            const past = new Date(s.startsAt).getTime() < Date.now();
            return (
              <li key={s.slotId}><span><strong>{slotTime(s.startsAt)}</strong> {s.memberId === me ? 'you' : s.name}, {names(s.departmentId)}. {s.applicationId ? <>{nameOf(s) ?? 'Booked'}{!past && s.memberId === me && <> <a className="ap-call" href={s.link} target="_blank" rel="noreferrer">Open the call</a></>}</> : 'Free'}</span>
                {!past && <RemoveTime slot={s} who={nameOf(s)} action={action} />}</li>);
          })}</ul>
        </>
      )}
    </section>
  );
}

function RemoveTime({ slot, who, action }: { slot: Slot; who?: string; action: Act }) {
  const [sure, setSure] = useState(false);
  const go = () => void action.run(() => rpc('recruitment_remove_time', { p_slot_id: slot.slotId }), who ? `${who} will be asked to choose another time.` : 'That time is removed.');
  if (!sure) return <button type="button" className="btn btn-text" disabled={action.busy} onClick={() => (slot.applicationId ? setSure(true) : go())}>{slot.applicationId ? 'Cancel it' : 'Remove'}<span className="visually-hidden">: {slotTime(slot.startsAt)}</span></button>;
  return <span className="actions"><button type="button" className="btn btn-danger" disabled={action.busy} onClick={go}>Yes, ask them to choose again</button><button type="button" className="btn btn-secondary" onClick={() => setSure(false)}>Keep it</button></span>;
}

function AddTimes({ round, mine, action, names, last }: { round: Round; mine: string[]; action: Act; names: (id: string) => string; last: string }) {
  const [dept, setDept] = useState(mine[0]);
  const [day, setDay] = useState('');
  const [from, setFrom] = useState('16:00');
  const [to, setTo] = useState('18:00');
  const [minutes, setMinutes] = useState(30);
  const [link, setLink] = useState(last);
  const starts = day ? timesBetween(day, from, to, minutes) : [];
  return (
    <form className="form ap-add" onSubmit={(e) => { e.preventDefault(); void action.run(() => rpc('recruitment_add_times', { p_round_id: round.roundId, p_department_id: dept, p_starts: starts, p_minutes: minutes, p_link: link }), `${starts.length} ${starts.length === 1 ? 'time' : 'times'} added.`).then((ok) => ok && setDay('')); }}>
      <h3>Add your free times</h3>
      <p className="muted">India time, at least 12 hours from now. Each applicant picks one.</p>
      {mine.length > 1 && <Field label="For"><select value={dept} onChange={(e) => setDept(e.target.value)}>{mine.map((x) => <option key={x} value={x}>{names(x)}</option>)}</select></Field>}
      <div className="form-row ap-when">
        <Field label="Day"><input type="date" value={day} min={todayIst()} onChange={(e) => setDay(e.target.value)} required /></Field>
        <Field label="From"><input type="time" value={from} onChange={(e) => setFrom(e.target.value)} required /></Field>
        <Field label="To"><input type="time" value={to} onChange={(e) => setTo(e.target.value)} required /></Field>
        <Field label="Each"><select value={minutes} onChange={(e) => setMinutes(Number(e.target.value))}>{[15, 20, 30, 45, 60].map((m) => <option key={m} value={m}>{m} minutes</option>)}</select></Field>
      </div>
      <Field label="Meeting link" hint="Make one in Google Meet and paste it. Only people booked with you see it."><input type="url" value={link} onChange={(e) => setLink(e.target.value)} pattern="https://.+" maxLength={1000} placeholder="https://meet.google.com/…" required /></Field>
      <button type="submit" className="btn btn-primary" disabled={action.busy || starts.length === 0 || starts.length > 40}>{starts.length ? `Add ${starts.length} ${starts.length === 1 ? 'time' : 'times'}` : 'Add times'}</button>
    </form>
  );
}

const kindNo = (a: { name: string }, team: string, met: boolean) => `Hi ${a.name.trim().split(/\s+/)[0]},

Thank you for applying to join our ${team} team${met ? ', and for taking the time to talk to us' : ''}. We read your application with care.

We can’t offer you a place this time. We had more good applications than places, and this is not a judgement of how much you care about children’s reading.

You are welcome to apply again when our next round opens, and to join us as a volunteer at our reading drives.

Thank you again, and we wish you well.

Project Kitab HR`;

function ApplicantDrawer({ a, action, department, onClose }: { a: Applicant; action: Act; department: string; onClose: () => void }) {
  const { can } = useSession();
  const { data, error, reload } = useLoad(() => rpc<Detail>('recruitment_application', { p_application_id: a.applicationId }), [a.applicationId], { cacheKey: false });
  const [rejecting, setRejecting] = useState(false);
  const [message, setMessage] = useState(() => kindNo(a, department, a.stage === 'decision'));
  const [done, setDone] = useState('');
  const decide = async (p_decision: string, says: string, p_message: string | null = null) => {
    if (await action.run(() => rpc('recruitment_decide', { p_application_id: a.applicationId, p_decision, p_message }), says)) { setRejecting(false); setDone(says); void reload(); }
  };
  const manage = data?.access === 'manage';
  return (
    <Drawer label={`Application from ${a.name}`} onClose={onClose} className="ap-drawer">
      <button type="button" className="btn btn-secondary drawer-close" onClick={onClose}>Close<span className="visually-hidden"> the application</span></button>
      <h2>{a.name}</h2>
      <p className="muted">{department}. {nextLine(a)}.</p>
      <Notice notice={action.notice} />
      {done && <p className="notice notice-info">{done}</p>}
      {error && <ErrorState message={error} onRetry={() => void reload()} />}
      {!data && !error && <p role="status">Loading the application…</p>}
      {data && (
        <>
          <dl className="ap-facts">
            <div><dt>City</dt><dd>{data.city}</dd></div><div><dt>Age</dt><dd>{AGE_BANDS[data.ageBand]}</dd></div>
            {data.email && <div><dt>Email</dt><dd><a href={`mailto:${data.email}`}>{data.email}</a></dd></div>}
            {data.workLink && <div><dt>Their work</dt><dd><a href={data.workLink} target="_blank" rel="noreferrer">{data.workLink}</a></dd></div>}
          </dl>
          {data.ageBand === 'under_18' && a.stage !== 'closed' && <p className="notice notice-info">Under 18, and a parent has agreed. Have a second Project Kitab adult on the interview call.</p>}
          <h3>Why they want to join</h3>
          <p className="ap-why">{data.why}</p>

          <h3>Scorecards</h3>
          {data.othersHidden && <p className="muted">Another scorecard is in. {manage ? 'You’ll see it once you’ve filled in yours, so you don’t sway each other.' : 'HR reads both.'}</p>}
          {data.scores.map((s) => (
            <div key={s.name + s.mine} className="ap-score"><strong>{s.mine ? 'You' : s.name}: {RECOMMEND[s.recommend]}</strong>
              <span>{MARKS.map((m) => `${m.label} ${s[m.key]}`).join(', ')}</span>{s.note && <p>{s.note}</p>}</div>))}
          {a.stage !== 'closed' && <Scorecard id={a.applicationId} mine={data.scores.find((s) => s.mine)} action={action} onSaved={() => void reload()} />}

          {manage && a.stage !== 'closed' && !rejecting && (
            <>
              <h3>What next?</h3>
              <div className="actions">
                {a.stage === 'new' && <button type="button" className="btn btn-primary" disabled={action.busy} onClick={() => void decide('shortlist', `${a.name} will be asked to choose an interview time.`)}>Shortlist for an interview</button>}
                {a.stage === 'decision' && <button type="button" className="btn btn-primary" disabled={action.busy || a.scorecards < 2} onClick={() => void decide('accept', `${a.name} is accepted. Invite them as a member next.`)}>Accept</button>}
                {a.stage === 'decision' && <button type="button" className="btn btn-secondary" disabled={action.busy} onClick={() => void decide('missed', `${a.name} will be asked to choose another time.`)}>They didn’t come</button>}
                <button type="button" className="btn btn-secondary" onClick={() => setRejecting(true)}>Say no, kindly</button>
              </div>
              {a.stage === 'decision' && a.scorecards < 2 && <p className="field-hint">Accepting needs two scorecards.</p>}
            </>
          )}
          {manage && rejecting && (
            <form className="form" onSubmit={(e) => { e.preventDefault(); void decide('reject', `${a.name} will get your message, usually within two hours.`, message); }}>
              <Field label="The email they get" hint="Read it through and change what you like. It can’t be unsent."><textarea rows={14} value={message} onChange={(e) => setMessage(e.target.value)} minLength={30} maxLength={1500} required /></Field>
              <div className="actions"><button type="submit" className="btn btn-primary" disabled={action.busy}>Send and close</button><button type="button" className="btn btn-secondary" onClick={() => setRejecting(false)}>Go back</button></div>
            </form>
          )}
          {manage && a.outcome === 'accepted' && !a.joined && !a.invited && (can('hr.members.manage')
            ? <Link className="btn btn-primary" to="/members" state={{ invite: { name: data.name, email: data.email, department: a.departmentId } }}>Invite them as a member</Link>
            : <p className="muted">The HR Lead has been asked to invite them.</p>)}
          {data.emails && data.emails.length > 0 && <><h3>Emails to them</h3><ul className="ap-emails">{data.emails.map((e, i) => <li key={i}>{EMAILS[e.kind] ?? e.kind}: {e.sentAt ? `sent ${formatDate(e.sentAt)}` : e.failed ? 'didn’t send, trying again' : 'waiting to go'}</li>)}</ul></>}
        </>
      )}
    </Drawer>
  );
}

function Scorecard({ id, mine, action, onSaved }: { id: string; mine?: Score; action: Act; onSaved: () => void }) {
  const [open, setOpen] = useState(false);
  const [f, setF] = useState<Partial<Marks> & { recommend?: string; note: string }>(() => (mine ? { ...mine, note: mine.note ?? '' } : { note: '' }));
  if (!open) return <button type="button" className="btn btn-secondary" onClick={() => setOpen(true)}>{mine ? 'Change your scorecard' : 'Fill in your scorecard'}</button>;
  return (
    <form className="ap-scorecard" onSubmit={(e) => { e.preventDefault(); void action.run(() => rpc('recruitment_score', { p_application_id: id, p_motivation: f.motivation, p_skills: f.skills, p_communication: f.communication, p_reliability: f.reliability, p_recommend: f.recommend, p_note: f.note }), 'Your scorecard is saved.').then((ok) => { if (ok) { setOpen(false); onSaved(); } }); }}>
      <p className="muted">1 is weak, 5 is strong.</p>
      {MARKS.map((m) => (
        <fieldset key={m.key} className="choices"><legend>{m.label}</legend><div className="pulse-scale">
          {[1, 2, 3, 4, 5].map((n) => <label key={n}><input type="radio" name={m.key} required checked={f[m.key] === n} onChange={() => setF((p) => ({ ...p, [m.key]: n }))} /><span>{n}</span></label>)}
        </div></fieldset>))}
      <fieldset className="choices"><legend>Should they join?</legend><div className="pulse-scale ap-three">
        {Object.entries(RECOMMEND).map(([k, v]) => <label key={k}><input type="radio" name="recommend" required checked={f.recommend === k} onChange={() => setF((p) => ({ ...p, recommend: k }))} /><span>{v}</span></label>)}
      </div></fieldset>
      <Field label="Note" hint="Facts about their application or interview. They can ask to see what we keep about them."><textarea rows={3} value={f.note} onChange={(e) => setF((p) => ({ ...p, note: e.target.value }))} maxLength={1000} /></Field>
      <div className="actions"><button type="submit" className="btn btn-primary" disabled={action.busy}>Save my scorecard</button><button type="button" className="btn btn-secondary" onClick={() => setOpen(false)}>Cancel</button></div>
    </form>
  );
}
