import { useState } from 'react';
import { Link } from 'react-router-dom';
import { initials } from '../lib/labels';
import { rpc, useAction, useLoad } from '../lib/data';
import { departmentName, useDepartments } from '../lib/useDepartments';
import { Field, Notice, PageHeader } from '../components/Ui';
import { EmptyState, ErrorState } from '../components/States';
import { SkeletonList } from '../components/Skeleton';
import { WelcomeList, useWelcomeRights } from './Welcome';

/** Migration 5100: each volunteer's way from the welcome to bringing a friend. */
export type JourneyVolunteer = {
  memberId: string; name: string; departmentId: string | null; addedAt: string; signedIn: boolean; welcomedAt: string | null;
  drives: number; firstDriveAt: string | null; lastDriveAt: string | null;
  heardFrom: Source | null; broughtBy: string | null; broughtByName: string | null; friendsBrought: number;
  stage: Stage; nudge: string | null;
};
type Stage = 'added' | 'welcomed' | 'first_drive' | 'second_drive' | 'regular' | 'brought_friend';
type Source = 'friend' | 'social_media' | 'university' | 'event' | 'drive' | 'website' | 'other';
type Action = ReturnType<typeof useAction>;

const STAGES: { id: Stage; label: string; hint: string }[] = [
  { id: 'added', label: 'Added', hint: 'Not welcomed yet' },
  { id: 'welcomed', label: 'Welcomed', hint: 'No drive yet' },
  { id: 'first_drive', label: 'First drive', hint: '1 drive' },
  { id: 'second_drive', label: 'Second drive', hint: '2 or 3 drives' },
  { id: 'regular', label: 'Regular', hint: '4 or more drives' },
  { id: 'brought_friend', label: 'Brought a friend', hint: 'Someone they brought joined' }
];
const SOURCES: Record<Source, string> = {
  friend: 'A friend', social_media: 'Social media', university: 'Their university', event: 'An event',
  drive: 'Seeing a drive', website: 'The website', other: 'Something else'
};
const date = (iso: string) => new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short' }).format(new Date(iso));
const stageLabel = (s: Stage) => STAGES.find((x) => x.id === s)!.label;

/**
 * The volunteer journey: added, welcomed, first drive, second drive, regular, brought a friend.
 * The same people who see the welcome list see it (owner, 9 Dec 2026).
 */
/**
 * The volunteer pipeline (Drives, ?view=pipeline): the welcome list and the journey on one page.
 * They were two Drives views until the owner merged them on 12 Dec 2026.
 */
export function VolunteerPipeline() {
  const { reader } = useWelcomeRights();
  return (
    <div className="page box">
      <Link className="btn btn-text" to="/drives">Back to all drives</Link>
      <PageHeader title="Volunteer pipeline"
        lead="Every new volunteer, from the first welcome to bringing a friend. Welcome them first, then ask how they heard about us and nudge anyone who has stopped coming." />
      {reader ? <><WelcomeList /><JourneyList /></>
        : <EmptyState title="Not for your role">The volunteer pipeline is for the Volunteer Management team, HR and the board.</EmptyState>}
    </div>
  );
}

/** Stage two of the pipeline: everyone added since the welcome list started, by stage. */
function JourneyList() {
  const { data, error, loading, reload } = useLoad(() => rpc<JourneyVolunteer[]>('volunteer_journey'), []);
  const action = useAction(reload);
  const [stage, setStage] = useState<Stage | null>(null);
  const list = data ?? [];
  const nudges = list.filter((v) => v.nudge);
  const shown = list.filter((v) => !v.nudge && (!stage || v.stage === stage));

  return (
    <section className="volunteer-stage" aria-labelledby="journey-stage">
      <h2 id="journey-stage">2. The journey</h2>
      <p className="muted">Ask each volunteer how they heard about us, and nudge anyone who has stopped coming.</p>
      <Notice notice={action.notice} />
      {error && !data ? <ErrorState message={error} onRetry={() => void reload()} /> : loading && !data ? <SkeletonList label="Loading the journey" /> : (
        <>
          <section className="journey-stages" aria-label="Stages">
            {STAGES.map((s) => {
              const n = list.filter((v) => v.stage === s.id).length;
              return (
                <button key={s.id} type="button" className={`journey-stage${stage === s.id ? ' is-on' : ''}`} aria-pressed={stage === s.id}
                  onClick={() => setStage(stage === s.id ? null : s.id)}>
                  <span className="stat-label">{s.label}</span>
                  <span className="stat-n">{n}</span>
                  <span className="stat-hint">{s.hint}</span>
                </button>
              );
            })}
          </section>
          {nudges.length > 0 && (
            <div>
              <h3 id="nudge-heading">Needs a nudge</h3>
              <ul className="register journey-list">{nudges.map((v) => <JourneyRow key={v.memberId} v={v} action={action} />)}</ul>
            </div>
          )}
          <h3 id="journey-heading">{stage ? stageLabel(stage) : 'Everyone'}</h3>
          {list.length === 0
            ? <EmptyState title="Nobody on the journey yet">Volunteers appear here from the day HR adds them.</EmptyState>
            : shown.length === 0
              ? <p className="muted">Nobody else at this stage.</p>
              : <ul className="register journey-list">{shown.map((v) => <JourneyRow key={v.memberId} v={v} action={action} />)}</ul>}
        </>
      )}
    </section>
  );
}

function JourneyRow({ v, action }: { v: JourneyVolunteer; action: Action }) {
  const { byId } = useDepartments();
  const [open, setOpen] = useState(false);
  const drives = v.drives === 0 ? 'No drives yet' : `${v.drives} ${v.drives === 1 ? 'drive' : 'drives'}, last on ${date(v.lastDriveAt!)}`;
  const source = v.heardFrom
    ? `Heard through ${SOURCES[v.heardFrom].toLowerCase()}${v.broughtByName ? `: ${v.broughtByName}` : ''}`
    : null;

  return (
    <li className={`register-row journey-row${v.nudge ? ' is-nudge' : ''}`}>
      <div className="register-who has-avatar" data-initials={initials(v.name)}>
        <span className="register-name">{v.name}</span>
        <span className="register-flags">
          <span className={`journey-badge is-${v.stage}`}>{stageLabel(v.stage)}</span>
          {v.departmentId && <span>{departmentName(byId, v.departmentId)}</span>}
          <span>Added {date(v.addedAt)}</span>
          {!v.signedIn && <span>Hasn’t signed in yet</span>}
        </span>
      </div>
      {v.nudge && <p className="journey-nudge">{v.nudge}</p>}
      <p className="register-times">
        {drives}
        {v.friendsBrought > 0 && <> · Brought {v.friendsBrought === 1 ? 'a friend' : `${v.friendsBrought} friends`}</>}
        {' · '}{source ?? 'How they heard: not asked yet'}
      </p>
      {!open ? (
        <div className="actions">
          <button type="button" className="btn btn-secondary" aria-label={`${v.heardFrom ? 'Change how they heard' : 'Record how they heard'}: ${v.name}`} onClick={() => setOpen(true)}>
            {v.heardFrom ? 'Change how they heard' : 'Record how they heard'}
          </button>
        </div>
      ) : <SourceForm v={v} action={action} onClose={() => setOpen(false)} />}
    </li>
  );
}

function SourceForm({ v, action, onClose }: { v: JourneyVolunteer; action: Action; onClose: () => void }) {
  const [from, setFrom] = useState<Source>(v.heardFrom ?? 'friend');
  const [by, setBy] = useState(v.broughtBy ?? '');
  return (
    <form className="register-edit" aria-label={`Source for ${v.name}`} onSubmit={(e) => {
      e.preventDefault();
      void action.run(() => rpc('record_volunteer_source', { p_member_id: v.memberId, p_heard_from: from, p_brought_by: from === 'friend' && by.trim() ? by.trim() : null }),
        `Saved how ${v.name} heard about us.`).then((ok) => ok && onClose());
    }}>
      <Field label="How they heard">
        <select value={from} onChange={(e) => setFrom(e.target.value as Source)}>
          {(Object.keys(SOURCES) as Source[]).map((s) => <option key={s} value={s}>{SOURCES[s]}</option>)}
        </select>
      </Field>
      {from === 'friend' && (
        <Field label="Friend’s Member ID (optional)" hint="It’s on their ID card and starts with PK-.">
          <input type="text" value={by} onChange={(e) => setBy(e.target.value)} autoCapitalize="characters" autoCorrect="off" spellCheck={false} maxLength={40} />
        </Field>
      )}
      <div className="actions">
        <button type="submit" className="btn btn-primary" disabled={action.busy}>Save</button>
        <button type="button" className="btn btn-text" onClick={onClose}>Cancel</button>
      </div>
    </form>
  );
}
