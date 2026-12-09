import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useProfile, useSession } from '../lib/session';
import { inGroup } from '../lib/access';
import { rpc, useAction, useLoad } from '../lib/data';
import { departmentName, useDepartments } from '../lib/useDepartments';
import { Field, Notice, PageHeader } from '../components/Ui';
import { EmptyState, ErrorState, SkeletonList } from '../components/States';

/** Migration 4900: new volunteers and their welcome. */
export type NewVolunteer = {
  memberId: string; name: string; departmentId: string | null; addedAt: string; signedIn: boolean;
  state: 'due' | 'late' | 'overdue' | 'welcomed';
  welcomedAt: string | null; welcomedBy: string | null; welcomedByName: string | null;
  how: 'call' | 'message' | 'in_person' | 'at_drive' | null; note: string | null;
};

const WELCOME_DEPARTMENT = 'volunteer_management';
const DAY = 24 * 3600e3;
const HOW: Record<NonNullable<NewVolunteer['how']>, string> = { call: 'a call', message: 'a message', in_person: 'in person', at_drive: 'at a drive' };
const date = (iso: string | number) => new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short' }).format(new Date(iso));

/** Volunteer Management members and heads, the board, and HR see the welcome list (owner, 9 Dec 2026). */
export function useWelcomeRights() {
  const profile = useProfile();
  const { can } = useSession();
  const lead = inGroup(profile, 'department_head', WELCOME_DEPARTMENT) || inGroup(profile, 'board') || can('hr.members.manage');
  const reader = lead || profile.departments.includes(WELCOME_DEPARTMENT) || can('hr.members.read');
  return { me: profile.member.memberId, reader, lead };
}

/** The line on the Drives page that points the VM team at the welcome list. */
export function WelcomeNudge() {
  const { data } = useLoad(() => rpc<NewVolunteer[]>('new_volunteers'), []);
  const waiting = (data ?? []).filter((v) => v.state !== 'welcomed');
  if (!waiting.length) return null;
  const overdue = waiting.filter((v) => v.state === 'overdue').length;
  return (
    <p className={`welcome-nudge${overdue ? ' is-alert' : ''}`}>
      <strong>{waiting.length} new {waiting.length === 1 ? 'volunteer' : 'volunteers'} to welcome</strong>
      {overdue > 0 && <>, {overdue} overdue</>}.{' '}
      <Link to="/drives?view=welcome">Open the welcome list</Link>
    </p>
  );
}

/** The VM team's list: welcome every new volunteer within 3 days of being added, never later than 5. */
export function WelcomeList() {
  const { reader } = useWelcomeRights();
  const { data, error, loading, reload } = useLoad(() => reader ? rpc<NewVolunteer[]>('new_volunteers') : Promise.resolve([] as NewVolunteer[]), [reader]);
  const action = useAction(reload);
  const back = <Link className="btn btn-text" to="/drives">Back to all drives</Link>;

  if (!reader) return <div className="page box">{back}<EmptyState title="Not for your role">The welcome list is for the Volunteer Management team, HR and the board.</EmptyState></div>;
  if (error && !data) return <div className="page box">{back}<ErrorState message={error} onRetry={() => void reload()} /></div>;
  const list = data ?? [];
  const waiting = list.filter((v) => v.state !== 'welcomed');
  const welcomed = list.filter((v) => v.state === 'welcomed').sort((x, y) => (y.welcomedAt ?? '').localeCompare(x.welcomedAt ?? ''));

  return (
    <div className="page box">
      {back}
      <PageHeader eyebrow="Volunteer Management" title="Welcome new volunteers"
        lead="Welcome each new volunteer within 3 days of being added, and never later than 5. A call or a message from a real person is what keeps them coming."
        action={<Link className="btn btn-secondary" to="/drives?view=journey">Volunteer journey</Link>} />
      <Notice notice={action.notice} />
      {loading && !data ? <SkeletonList label="Loading new volunteers" /> : (
        <>
          <section aria-labelledby="waiting-heading">
            <h2 id="waiting-heading">To welcome</h2>
            {waiting.length === 0
              ? <EmptyState title="Everyone has been welcomed">New volunteers appear here as soon as HR adds them.</EmptyState>
              : <ul className="register welcome-list">{waiting.map((v) => <WaitingRow key={v.memberId} v={v} action={action} />)}</ul>}
          </section>
          {welcomed.length > 0 && (
            <section aria-labelledby="welcomed-heading">
              <h2 id="welcomed-heading">Welcomed</h2>
              <ul className="register welcome-list">{welcomed.map((v) => <WelcomedRow key={v.memberId} v={v} action={action} />)}</ul>
            </section>
          )}
        </>
      )}
    </div>
  );
}

type Action = ReturnType<typeof useAction>;

function Who({ v }: { v: NewVolunteer }) {
  const { byId } = useDepartments();
  return (
    <div className="register-who">
      <span className="register-name">{v.name}</span>
      <span className="register-flags">
        {v.departmentId && <span>{departmentName(byId, v.departmentId)}</span>}
        <span>Added {date(v.addedAt)}</span>
        {!v.signedIn && <span>Hasn’t signed in yet</span>}
      </span>
    </div>
  );
}

function WaitingRow({ v, action }: { v: NewVolunteer; action: Action }) {
  const { me } = useWelcomeRights();
  const [open, setOpen] = useState(false);
  const [how, setHow] = useState<NonNullable<NewVolunteer['how']>>('call');
  const [note, setNote] = useState('');
  const due = new Date(v.addedAt).getTime() + 3 * DAY;
  const last = new Date(v.addedAt).getTime() + 5 * DAY;
  const when = v.state === 'due' ? `Welcome by ${date(due)}`
    : v.state === 'late' ? `Late: was due ${date(due)}, no later than ${date(last)}`
    : `Overdue since ${date(last)}`;

  return (
    <li className={`register-row welcome-row is-${v.state}`}>
      <Who v={v} />
      <p className="register-times"><strong>{when}</strong></p>
      {v.memberId !== me && !open && (
        <div className="actions">
          <button type="button" className="btn btn-primary" aria-label={`Record welcome: ${v.name}`} onClick={() => setOpen(true)}>Record welcome</button>
        </div>
      )}
      {open && (
        <form className="register-edit" aria-label={`Welcome ${v.name}`} onSubmit={(e) => {
          e.preventDefault();
          void action.run(() => rpc('record_volunteer_welcome', { p_member_id: v.memberId, p_how: how, p_note: note }), `${v.name} is welcomed.`)
            .then((ok) => ok && setOpen(false));
        }}>
          <Field label="How">
            <select value={how} onChange={(e) => setHow(e.target.value as typeof how)}>
              <option value="call">Call</option>
              <option value="message">Message</option>
              <option value="in_person">In person</option>
              <option value="at_drive">At a drive</option>
            </select>
          </Field>
          <Field label="Note (optional)">
            <input type="text" value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} placeholder="Coming to Saturday’s drive" />
          </Field>
          <div className="actions">
            <button type="submit" className="btn btn-primary" disabled={action.busy}>Save welcome</button>
            <button type="button" className="btn btn-text" onClick={() => setOpen(false)}>Cancel</button>
          </div>
        </form>
      )}
    </li>
  );
}

function WelcomedRow({ v, action }: { v: NewVolunteer; action: Action }) {
  const { me, lead } = useWelcomeRights();
  const canUndo = lead || v.welcomedBy === me;
  return (
    <li className="register-row welcome-row is-welcomed">
      <Who v={v} />
      <p className="register-times">
        Welcomed by {v.welcomedBy === me ? 'you' : v.welcomedByName} on {date(v.welcomedAt!)}, {HOW[v.how!]}
        {v.note && <> · {v.note}</>}
      </p>
      {canUndo && (
        <div className="actions">
          <button type="button" className="btn btn-text" disabled={action.busy} aria-label={`Undo: welcome for ${v.name}`}
            onClick={() => void action.run(() => rpc('clear_volunteer_welcome', { p_member_id: v.memberId }), `Welcome for ${v.name} undone.`)}>
            Undo
          </button>
        </div>
      )}
    </li>
  );
}
