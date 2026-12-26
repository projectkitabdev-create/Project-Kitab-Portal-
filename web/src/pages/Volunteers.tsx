import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { formatDate, rpc, useAction, useLoad } from '../lib/data';
import { HEARD, daysUntil, type Consent, type VolunteerStatus } from '../lib/volunteer';
import { Field, Notice, PageHeader } from '../components/Ui';
import { EmptyState, ErrorState, SkeletonList } from '../components/States';
import { useCanSeeVolunteerOverview, useCanSeeVolunteers } from '../lib/access';
import { HoursReports, VolunteerOverview } from './VolunteerOverview';
import { KipoDesk } from './KipoDesk';
import { LearnDesk } from './LearnDesk';
import '../styles/submissions.css';

type Row = {
  volunteerId: string; name: string; city: string; area: string; heard: string; status: VolunteerStatus; under18: boolean;
  consent: Consent; consentDueOn: string | null; askedAt: string; decidedBy: string | null; decidedAt: string | null; reason: string | null;
  drives: number; hours: number; emailFailed: boolean;
};
type Directory = { access: 'manage' | 'read'; signupOpen: boolean; canSwitch: boolean; openReports: number | null; volunteers: Row[] };
type Contact = { email: string; phone: string | null; parentEmail?: string | null };
type Decision = 'approve' | 'decline' | 'pause' | 'resume';

const TABS: { key: VolunteerStatus; label: string; empty: string }[] = [
  { key: 'waiting', label: 'Waiting', empty: 'Nobody is waiting for an answer.' },
  { key: 'approved', label: 'Approved', empty: 'Nobody has been approved yet.' },
  { key: 'paused', label: 'Paused', empty: 'Nobody is paused.' },
  { key: 'declined', label: 'Declined', empty: 'Nobody has been declined.' }
];
const DONE: Record<Decision, string> = { approve: 'Approved.', decline: 'Declined.', pause: 'Paused.', resume: 'Back to approved.' };

function consentWords(r: Row): string {
  if (r.consent === 'agreed') return 'Under 18. A parent has agreed.';
  if (r.consent === 'refused') return 'Under 18. A parent said no, so drives are locked.';
  const email = r.emailFailed ? 'Our email to their parent could not be delivered. Ask them to check the address.' : r.consent === 'email_given' ? 'A parent’s email is in; no answer yet.' : 'No parent’s email yet.';
  if (!r.consentDueOn) return `Under 18. ${email}`;
  return `Under 18. ${email} ${daysUntil(r.consentDueOn) < 0 ? 'Drives are locked.' : `Drives lock after ${formatDate(r.consentDueOn)}.`}`;
}

/** On-field volunteers: how it is going, who asked to join, and hours to correct. Programs and
    Education heads see the overview only, and the two departments that write Learn see only that. */
export function VolunteersPage() {
  const list = useCanSeeVolunteers();
  const [params, setParams] = useSearchParams();
  const overview = useCanSeeVolunteerOverview();
  const kipo = params.get('view') === 'kipo';
  const learn = params.get('view') === 'learn';
  if (!overview) return (
    <div className="page box">
      <PageHeader eyebrow="On-field volunteers" title="Learn" lead="Teaching modules and pre-drive instructions for on-field volunteers." />
      <LearnDesk />
    </div>
  );
  if (!list) return (
    <div className="page box">
      <PageHeader eyebrow="On-field volunteers" title="Volunteers" lead="Drives, regions and feedback from on-field volunteers." />
      <div className="chips" role="group" aria-label="Show">
        <button type="button" className="chip" aria-pressed={!kipo && !learn} onClick={() => setParams({}, { replace: true })}>Overview</button>
        <button type="button" className="chip" aria-pressed={learn} onClick={() => setParams({ view: 'learn' }, { replace: true })}>Learn</button>
        <button type="button" className="chip" aria-pressed={kipo} onClick={() => setParams({ view: 'kipo' }, { replace: true })}>Kipo</button>
      </div>
      {kipo ? <KipoDesk /> : learn ? <LearnDesk /> : <VolunteerOverview />}
    </div>
  );
  return <VolunteerDesk view={params.get('view')} />;
}

function VolunteerDesk({ view }: { view: string | null }) {
  const list = useLoad(() => rpc<Directory>('volunteer_directory'), [], { cacheKey: false });
  const action = useAction(() => list.reload());
  const [, setParams] = useSearchParams();
  const [switching, setSwitching] = useState(false);
  const tab = TABS.find((t) => t.key === view);
  const d = list.data;
  const shown = (d?.volunteers ?? []).filter((r) => r.status === tab?.key);
  const count = (k: VolunteerStatus) => (d?.volunteers ?? []).filter((r) => r.status === k).length;
  const decide = (r: Row, decision: Decision, reason?: string) =>
    action.run(() => rpc('volunteer_decide', { p_volunteer_id: r.volunteerId, p_decision: decision, p_reason: reason ?? null }), DONE[decision]);

  return (
    <div className="page box">
      <PageHeader eyebrow="On-field volunteers" title="Volunteers" lead="People who join drives without being members. Answer new requests within 3 days." />
      {d && (
        <div className="notice notice-info vol-switch">
          <p>{d.signupOpen ? 'Sign-up is open. Anyone with the link can ask to volunteer.' : 'Sign-up is switched off, so no new requests will arrive.'}</p>
          {d.canSwitch && (switching ? (
            <div className="actions">
              <button type="button" className="btn btn-primary" disabled={action.busy}
                onClick={() => void action.run(() => rpc('set_volunteer_signup', { p_open: !d.signupOpen }), d.signupOpen ? 'Sign-up is off.' : 'Sign-up is open.').then(() => setSwitching(false))}>
                {d.signupOpen ? 'Yes, switch it off' : 'Yes, open it to everyone'}
              </button>
              <button type="button" className="btn btn-secondary" onClick={() => setSwitching(false)}>Cancel</button>
            </div>
          ) : <button type="button" className="btn btn-secondary" onClick={() => setSwitching(true)}>{d.signupOpen ? 'Switch sign-up off' : 'Open sign-up'}</button>)}
        </div>
      )}
      <div className="chips" role="group" aria-label="Show">
        <button type="button" className="chip" aria-pressed={!tab && view !== 'hours' && view !== 'kipo' && view !== 'learn'} onClick={() => setParams({}, { replace: true })}>Overview</button>
        {TABS.map((t) => (
          <button key={t.key} type="button" className="chip" aria-pressed={t === tab} onClick={() => setParams({ view: t.key }, { replace: true })}>
            {t.label}{d ? ` (${count(t.key)})` : ''}
          </button>
        ))}
        {d?.access === 'manage' && <button type="button" className="chip" aria-pressed={view === 'hours'} onClick={() => setParams({ view: 'hours' }, { replace: true })}>Hours reports{d.openReports ? ` (${d.openReports})` : ''}</button>}
        <button type="button" className="chip" aria-pressed={view === 'learn'} onClick={() => setParams({ view: 'learn' }, { replace: true })}>Learn</button>
        <button type="button" className="chip" aria-pressed={view === 'kipo'} onClick={() => setParams({ view: 'kipo' }, { replace: true })}>Kipo</button>
      </div>
      <Notice notice={action.notice} />
      {view === 'kipo' ? <KipoDesk />
        : view === 'learn' ? <LearnDesk />
        : !tab && view !== 'hours' ? <VolunteerOverview />
        : list.error ? <ErrorState message={list.error} onRetry={() => void list.reload()} />
        : !d ? <SkeletonList label="Loading volunteers" />
        : !tab ? (d.access === 'manage' ? <HoursReports onAnswered={() => void list.reload()} /> : <VolunteerOverview />)
        : shown.length === 0 ? <EmptyState title="Nothing here">{tab.empty}</EmptyState>
        : (
          <ul className="sub-list">
            {shown.map((r) => <VolunteerRow key={r.volunteerId} r={r} manage={d.access === 'manage'} busy={action.busy} decide={decide} />)}
          </ul>
        )}
    </div>
  );
}

function VolunteerRow({ r, manage, busy, decide }: { r: Row; manage: boolean; busy: boolean; decide: (r: Row, d: Decision, reason?: string) => Promise<boolean> }) {
  const [asking, setAsking] = useState<'decline' | 'pause' | null>(null);
  const [reason, setReason] = useState('');
  const [contact, setContact] = useState<Contact | null>(null);
  const open = useAction();
  const waited = Math.floor((Date.now() - Date.parse(r.askedAt)) / 86_400_000);
  const late = r.status === 'waiting' && waited >= 3;
  return (
    <li className="card sub-row">
      <div className="sub-head">
        <div>
          <h2>{r.name}</h2>
          <p className="subtle">{r.area}, {r.city}. Heard through: {(HEARD[r.heard] ?? 'Something else').toLowerCase()}.</p>
          {r.under18 && <p>{consentWords(r)}</p>}
          {r.drives > 0 && <p className="subtle">{r.drives} {r.drives === 1 ? 'drive' : 'drives'}, {r.hours} {r.hours === 1 ? 'hour' : 'hours'}.</p>}
        </div>
        <span className={`sub-state${late ? ' is-late' : ''}`}>
          {r.status !== 'waiting' ? TABS.find((t) => t.key === r.status)!.label : waited < 1 ? 'Asked today' : `Waiting ${waited} ${waited === 1 ? 'day' : 'days'}`}
        </span>
      </div>
      {r.decidedAt && <p className="subtle">{r.decidedBy ?? 'The team'}, {formatDate(r.decidedAt)}{r.reason ? `: ${r.reason}` : ''}</p>}
      {contact && (
        <dl className="vol-contact">
          <div><dt>Email</dt><dd><a href={`mailto:${contact.email}`}>{contact.email}</a></dd></div>
          <div><dt>Phone</dt><dd>{contact.phone ? <a href={`tel:${contact.phone}`}>{contact.phone}</a> : 'Not asked for until a parent agrees'}</dd></div>
          {r.under18 && contact.parentEmail && <div><dt>Parent’s email</dt><dd><a href={`mailto:${contact.parentEmail}`}>{contact.parentEmail}</a></dd></div>}
        </dl>
      )}
      <Notice notice={open.notice} celebratesItself />
      {asking ? (
        <form onSubmit={(e) => { e.preventDefault(); void decide(r, asking, reason).then((ok) => { if (ok) { setAsking(null); setReason(''); } }); }}>
          <Field label={asking === 'decline' ? 'Why are you declining?' : 'Why are you pausing them?'} hint="Only the team sees this.">
            <textarea value={reason} onChange={(e) => setReason(e.target.value)} minLength={5} maxLength={500} rows={2} required autoFocus />
          </Field>
          <div className="actions">
            <button type="submit" className="btn btn-primary" disabled={busy}>{asking === 'decline' ? 'Decline' : 'Pause'}</button>
            <button type="button" className="btn btn-secondary" onClick={() => setAsking(null)}>Cancel</button>
          </div>
        </form>
      ) : (
        <div className="actions">
          {manage && r.consent !== 'refused' && (r.status === 'waiting' || r.status === 'declined') && <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void decide(r, 'approve')}>Approve</button>}
          {manage && r.consent !== 'refused' && r.status === 'paused' && <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void decide(r, 'resume')}>End the pause</button>}
          {manage && r.status === 'waiting' && <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => setAsking('decline')}>Decline</button>}
          {manage && r.status === 'approved' && <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => setAsking('pause')}>Pause</button>}
          {!contact && (
            <button type="button" className="btn btn-secondary" disabled={open.busy}
              onClick={() => void open.run(async () => setContact(await rpc<Contact>('volunteer_contact', { p_volunteer_id: r.volunteerId })), 'Contact details shown.')}>
              Show contact details
            </button>
          )}
        </div>
      )}
    </li>
  );
}
