import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useProfile } from '../lib/session';
import { groupDepartments, inGroup, PARTNER_CAPACITY_DEPARTMENTS, PARTNER_DIVISIONS } from '../lib/access';
import { rpc, useAction, useLoad } from '../lib/data';
import { codeOf } from '../lib/errors';
import { useDepartments } from '../lib/useDepartments';
import { Field, Notice, PageHeader } from '../components/Ui';
import { EmptyState, ErrorState } from '../components/States';
import { SkeletonList } from '../components/Skeleton';

/** Migration 5200: partner colleges and the Volunteer Management member who looks after each. */
type College = {
  partnerId: string; name: string; city: string; stage: number; ownerName: string | null;
  pocMemberId: string | null; pocName: string | null; isMine: boolean;
  nextStep: string | null; nextStepDue: string | null; lastContactOn: string | null;
  volunteersNeeded: number | null; preferredDays: string | null; drivesDone: number; nextDriveAt: string | null;
  contacts: { name: string; role: string | null; phone: string | null; email: string | null }[] | null;
};
type Candidate = { memberId: string; name: string };
type Action = ReturnType<typeof useAction>;

const STAGES = ['Identify', 'Research', 'First contact', 'Meeting', 'Proposal', 'Agreement', 'Launch', 'Active', 'Review'];
const date = (iso: string) => new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short' }).format(new Date(iso));

/** Who assigns POCs: Volunteer Management heads and partner heads (app.university_poc_lead). */
function useUniversityLead(): boolean {
  const profile = useProfile();
  const { byId } = useDepartments();
  return groupDepartments(profile, 'department_head').some((d) => PARTNER_CAPACITY_DEPARTMENTS.includes(d)
    || PARTNER_DIVISIONS.includes(byId[d]?.division_id ?? ''))
    || inGroup(profile, 'partner_head') || inGroup(profile, 'board');
}

/** University partners by city, with their POC. Each POC sees the colleges they look after. */
export function UniversityList() {
  const lead = useUniversityLead();
  const { data, error, loading, reload } = useLoad(() => rpc<College[]>('university_partners').catch((e) => {
    if (codeOf(e) === 'UNIVERSITY_POC_NOT_AUTHORISED') return null;
    throw e;
  }), []);
  const action = useAction(reload);
  const back = <Link className="btn btn-text" to="/drives">Back to all drives</Link>;

  if (error && data === null && !loading) return <div className="page box">{back}<ErrorState message={error} onRetry={() => void reload()} /></div>;
  if (!loading && data === null) {
    return (
      <div className="page box">{back}
        <EmptyState title="No colleges for you yet">When a Volunteer Management head makes you a college’s University POC, it shows here.</EmptyState>
      </div>
    );
  }
  const list = data ?? [];
  const cities = [...new Set(list.map((c) => c.city))];
  const without = list.filter((c) => !c.pocMemberId).length;

  return (
    <div className="page box">
      {back}
      <PageHeader title="University partners"
        lead="Partner colleges from the proposal stage, grouped by city, with the University POC who looks after each one. Contacts show once a college is launched." />
      <Notice notice={action.notice} />
      {loading && !data ? <SkeletonList label="Loading the colleges" /> : list.length === 0
        ? <EmptyState title="No partner colleges yet">Colleges appear here once the partner register moves them to the proposal stage.</EmptyState>
        : (
          <>
            <p className="muted">{list.length} {list.length === 1 ? 'college' : 'colleges'} in {cities.length} {cities.length === 1 ? 'city' : 'cities'}
              {lead && without > 0 && <> · <strong>{without} without a POC</strong></>}</p>
            {cities.map((city) => {
              const here = list.filter((c) => c.city === city);
              return (
                <section key={city} aria-labelledby={`city-${city}`}>
                  <h2 id={`city-${city}`}>{city}</h2>
                  <ul className="register university-list">{here.map((c) => <CollegeRow key={c.partnerId} c={c} lead={lead} action={action} />)}</ul>
                </section>
              );
            })}
          </>
        )}
    </div>
  );
}

function CollegeRow({ c, lead, action }: { c: College; lead: boolean; action: Action }) {
  const [open, setOpen] = useState(false);
  const drives = c.nextDriveAt ? `Next drive ${date(c.nextDriveAt)}` : c.drivesDone ? `${c.drivesDone} ${c.drivesDone === 1 ? 'drive' : 'drives'} done` : 'No drives yet';
  return (
    <li className={`register-row university-row${c.pocMemberId ? '' : ' is-unassigned'}`}>
      <div className="register-who">
        <span className="register-name">{c.name}</span>
        <span className="register-flags">
          <span>{c.stage} {STAGES[c.stage - 1]}</span>
          <span className={c.pocMemberId ? '' : 'university-missing'}>{c.isMine ? 'You look after it' : c.pocName ? `POC ${c.pocName}` : 'No POC yet'}</span>
          {c.ownerName && <span>Owner {c.ownerName}</span>}
        </span>
      </div>
      <p className="register-times">
        {drives}
        {c.volunteersNeeded ? <> · Needs {c.volunteersNeeded} volunteers</> : null}
        {c.preferredDays && <> · {c.preferredDays}</>}
        {c.lastContactOn && <> · Last contact {date(c.lastContactOn)}</>}
      </p>
      {c.nextStep && <p className="register-times">Next: {c.nextStep}{c.nextStepDue && `, by ${date(c.nextStepDue)}`}</p>}
      {c.contacts && c.contacts.length > 0 && (
        <ul className="university-contacts" aria-label={`Contacts at ${c.name}`}>
          {c.contacts.map((k, i) => (
            <li key={i}>
              <strong>{k.name}</strong>{k.role && <span className="subtle"> · {k.role}</span>}
              {k.phone && <> · <a href={`tel:${k.phone.replace(/[^0-9+]/g, '')}`}>{k.phone}</a></>}
              {k.email && <> · <a href={`mailto:${k.email}`}>{k.email}</a></>}
            </li>
          ))}
        </ul>
      )}
      {lead && (!open ? (
        <div className="actions">
          <button type="button" className="btn btn-secondary" aria-label={`${c.pocMemberId ? 'Change POC' : 'Choose a POC'}: ${c.name}`} onClick={() => setOpen(true)}>
            {c.pocMemberId ? 'Change POC' : 'Choose a POC'}
          </button>
        </div>
      ) : <PocForm c={c} action={action} onClose={() => setOpen(false)} />)}
    </li>
  );
}

function PocForm({ c, action, onClose }: { c: College; action: Action; onClose: () => void }) {
  const candidates = useLoad(() => rpc<Candidate[]>('university_poc_candidates'), [], { cacheKey: false });
  const [who, setWho] = useState(c.pocMemberId ?? '');
  return (
    <form className="register-edit" aria-label={`POC for ${c.name}`} onSubmit={(e) => {
      e.preventDefault();
      void action.run(() => rpc('set_university_poc', { p_partner_id: c.partnerId, p_member_id: who || null }),
        who ? `POC saved for ${c.name}.` : `POC cleared for ${c.name}.`).then((ok) => ok && onClose());
    }}>
      <Field label="University POC" hint="A Volunteer Management member. They are told, and see this college and, once it is launched, its contacts.">
        <select value={who} onChange={(e) => setWho(e.target.value)} disabled={!candidates.data}>
          <option value="">{candidates.data ? 'No POC' : 'Loading…'}</option>
          {(candidates.data ?? []).map((m) => <option key={m.memberId} value={m.memberId}>{m.name}</option>)}
        </select>
      </Field>
      <div className="actions">
        <button type="submit" className="btn btn-primary" disabled={action.busy || !candidates.data}>Save</button>
        <button type="button" className="btn btn-text" onClick={onClose}>Cancel</button>
      </div>
    </form>
  );
}
