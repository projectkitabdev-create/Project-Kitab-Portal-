import { useEffect, useRef, useState, type ReactNode } from 'react';
import { formatDate, humanize, rpc, useAction, useLoad } from '../lib/data';
import { useProfile } from '../lib/session';
import { PARTNER_CAPACITY_DEPARTMENTS, groupDepartments, useCanAddPartners } from '../lib/access';
import { istToday } from '../lib/kpis';
import { departmentName, useDepartments } from '../lib/useDepartments';
import { Field, Notice, PageHeader, Status, ViewSwitch } from '../components/Ui';
import { EmptyState, ErrorState } from '../components/States';
import { PageBones, SkeletonList } from '../components/Skeleton';
import { Drawer } from '../components/Drawer';
import { DriveLink } from '../components/DriveLink';
import { CardScan, MessageMaker, PartnerFinder, VisitPlanner } from '../components/OutreachTools';
import { PinPicker } from '../components/PinPicker';
import type { Card, Found } from '../lib/outreach';
import { googleMapsUrl, type LatLng } from '../lib/places';

/**
 * Partners (feature D, docs/departments/partner-register.md): one record per partner, with one
 * owner, a stage, a next step with its date and a log of every contact. The server decides who
 * sees what (contacts are limited) and enforces every stage rule; this page shows what the next
 * stage still needs, so nobody has to guess.
 */

const STAGES = ['Identify', 'Research', 'First contact', 'Meeting', 'Proposal', 'Agreement', 'Launch', 'Active', 'Review'];
const KINDS: Record<string, string> = {
  school: 'School', ngo: 'NGO', college: 'College or university', company: 'Company', community: 'Community group',
  media: 'Media outlet', government: 'Government body', other: 'Other'
};
const CLOSE_REASONS: Record<string, string> = {
  not_interested: 'Not interested', no_capacity: 'No capacity', went_quiet: 'Went quiet', ended_by_us: 'Ended by us', ended_by_them: 'Ended by them'
};
const CONTACT_KINDS: Record<string, string> = { call: 'Call', meeting: 'Meeting', email: 'Email', visit: 'Visit', message: 'Message' };
const LAUNCH_ITEMS: { key: string; label: string; optional: boolean }[] = [
  { key: 'volunteers', label: 'Volunteer Management has the volunteers and dates', optional: false },
  { key: 'curriculum', label: 'Curriculum has the age groups and language', optional: false },
  { key: 'expansions', label: 'Expansions knows (a new city)', optional: true },
  { key: 'social', label: 'Social Media announcement, with the partner’s consent', optional: true }
];
/** What a stage move still needs, in the words of the spec (app.partner_stage_block). */
const NEEDS: Record<string, string> = {
  PARTNER_OWNER_REQUIRED: 'An owner.',
  PARTNER_CONTACT_REQUIRED: 'At least one logged contact.',
  PARTNER_CAPACITY_REQUIRED: 'Volunteer Management to confirm volunteers for 1.5 times the need.',
  PARTNER_AGREEMENT_REQUIRED: 'The agreement: a written confirmation link, or the signed MoU.',
  PARTNER_LAUNCH_INCOMPLETE: 'Every item on the launch checklist.'
};

type Row = {
  partner_id: string; name: string; kind: string; city: string; stage: number; closed: boolean; closed_reason: string | null;
  owner_member_id: string | null; owner_name: string | null; next_step: string | null; next_step_due: string | null;
  last_contact_on: string | null; last_checkin_on: string | null; volunteers_needed: number | null; capacity_volunteers: number | null;
  agreement_kind: string | null; mou_status: string | null; mou_ends_on: string | null; overdue: boolean; checkin_due: boolean;
  mou_ending: boolean; is_mine: boolean; can_edit: boolean; updated_at: string;
};
type Partner = Omit<Row, 'closed' | 'overdue' | 'checkin_due' | 'mou_ending' | 'is_mine'> & {
  why: string | null; closed_at: string | null; closed_note: string | null; age_groups: string | null; children_count: number | null;
  preferred_days: string | null; capacity_request_id: string | null; capacity_confirmed_at: string | null; capacity_confirmed_name: string | null;
  agreement_link: string | null; mou_decision_id: string | null; mou_signed_link: string | null; launch: Record<string, string>;
  can_see_contacts: boolean; next_block: string | null; lat?: number | null; lng?: number | null;
};
type Contact = { contact_id: string; name: string; role: string | null; phone: string | null; email: string | null; is_site_coordinator: boolean };
type Interaction = {
  interaction_id: string; kind: string; happened_on: string; by: string; summary: string; next_step: string | null;
  next_step_due: string | null; is_checkin: boolean; logged_late: boolean;
};
type Detail = {
  partner: Partner; contacts: Contact[] | null; interactions: Interaction[];
  events: { kind: string; from_stage: number | null; to_stage: number | null; by: string; note: string | null; at: string }[];
  requests: { request_id: string; kind: string; title: string; status: string; to_department_id: string; needed_by: string; owner_member_id: string | null }[];
  drives: { drive_id: string; title: string; starts_at: string; status: string }[];
  issues: { issue_id: string; title: string; status: string; level: string }[];
};
type Owner = { member_id: string; display_name: string };
type Action = ReturnType<typeof useAction>;
type View = 'pipeline' | 'attention' | 'mine' | 'closed';

const stageName = (n: number) => `${n} ${STAGES[n - 1] ?? ''}`;

export function PartnersPage() {
  const profile = useProfile();
  const [view, setView] = useState<View>('pipeline');
  const [adding, setAdding] = useState(false);
  const [tool, setTool] = useState<'' | 'find' | 'plan'>('');
  const [place, setPlace] = useState<Found | null>(null);
  const stopAdding = () => { setAdding(false); setPlace(null); };
  const [openId, setOpenId] = useState<string | null>(null);
  const board = useLoad(() => rpc<Row[]>('partner_board'), []);
  const action = useAction(async () => { await board.reload(); });
  const isCapacityHead = groupDepartments(profile, 'department_head').some((d) => PARTNER_CAPACITY_DEPARTMENTS.includes(d));
  const list = board.data ?? [];
  const open = list.filter((p) => !p.closed);
  const attention = open.filter((p) => p.overdue || p.checkin_due || p.mou_ending);
  const mine = list.filter((p) => p.is_mine && !p.closed);
  // Register members, heads and the board add partners; Volunteer Management heads and HR only read.
  const canAdd = useCanAddPartners();

  const views: { value: View; label: string }[] = [
    { value: 'pipeline', label: 'Pipeline' },
    { value: 'attention', label: `Needs attention${attention.length ? ` (${attention.length})` : ''}` },
    { value: 'mine', label: `Mine${mine.length ? ` (${mine.length})` : ''}` },
    { value: 'closed', label: 'Closed' }
  ];
  const shown = view === 'attention' ? attention : view === 'mine' ? mine : view === 'closed' ? list.filter((p) => p.closed) : open;

  return (
    <div className="page page-wide box partners">
      <PageHeader title="Partners"
        action={canAdd ? <button type="button" className="btn btn-primary" onClick={() => setAdding(true)}>Add a partner</button> : undefined}
        lead="Every school, NGO, college and company we work with: who owns it, where it stands, and the next step with its date." />
      {!adding && !openId && !tool && <Notice notice={action.notice} />}

      {adding && (
        <Drawer label="Add a partner" onClose={stopAdding}>
          <button type="button" className="btn btn-secondary drawer-close" onClick={stopAdding}>Close<span className="visually-hidden"> the form</span></button>
          <Notice notice={action.notice} />
          <AddPartner place={place} action={action} onDone={(id) => { stopAdding(); setOpenId(id); }} />
        </Drawer>
      )}
      {tool && !adding && (
        <Drawer label={tool === 'find' ? 'Find partners nearby' : 'Plan a day of visits'} onClose={() => setTool('')}>
          <button type="button" className="btn btn-secondary drawer-close" onClick={() => setTool('')}>Close<span className="visually-hidden"> this tool</span></button>
          {tool === 'find' ? <PartnerFinder known={list} onAdd={(f) => { setPlace(f); setTool(''); setAdding(true); }} /> : <VisitPlanner />}
        </Drawer>
      )}
      {openId && (
        <Drawer beside label="Partner" onClose={() => setOpenId(null)}>
          <button type="button" className="btn btn-secondary drawer-close" onClick={() => setOpenId(null)}>Close<span className="visually-hidden"> the partner</span></button>
          <PartnerRecord id={openId} isCapacityHead={isCapacityHead} onChanged={() => void board.reload()} />
        </Drawer>
      )}

      {board.error && !board.data ? <ErrorState message={board.error} onRetry={() => void board.reload()} />
        : board.loading && !board.data ? <PageBones label="Loading partners" />
        : (
          <>
            <section className="stats" aria-label="Summary">
              <Stat label="In the pipeline" n={open.filter((p) => p.stage < 8).length} hint="Stages 1 to 7" />
              <Stat label="Active" n={open.filter((p) => p.stage >= 8).length} hint="Running with us now" />
              <Stat label="Next step overdue" n={open.filter((p) => p.overdue).length} hint="Past its date" alert />
              <Stat label="Check-in due" n={open.filter((p) => p.checkin_due).length} hint="Active, no contact in 31 days" alert />
            </section>
            <div className="partner-tools">
              {canAdd && <button type="button" className="btn btn-secondary" onClick={() => setTool('find')}>Find partners nearby</button>}
              <button type="button" className="btn btn-secondary" onClick={() => setTool('plan')}>Plan visits</button>
            </div>
            <ViewSwitch label="Show" value={view} onChange={setView} options={views} />
            {shown.length === 0
              ? <EmptyState title={view === 'attention' ? 'Nothing needs attention' : view === 'closed' ? 'No closed partners' : 'No partners yet'}>
                  {view === 'attention' ? 'Overdue next steps, check-ins due and MoUs ending within 30 days show here.'
                    : view === 'mine' ? 'Partners you own show here.' : 'Add the first partner with the button above.'}
                </EmptyState>
              : view === 'pipeline'
                ? <div className="pipeline">
                    {STAGES.map((s, i) => {
                      const at = shown.filter((p) => p.stage === i + 1);
                      return (
                        <section key={s} className="pipeline-stage" aria-label={`Stage ${stageName(i + 1)}: ${at.length}`}>
                          <h2><span className="stage-n">{i + 1}</span>{s}<span className="subtle"> · {at.length}</span></h2>
                          {at.length > 0 && <ul className="partner-list">{at.map((p) => <PartnerRow key={p.partner_id} p={p} onOpen={setOpenId} />)}</ul>}
                        </section>
                      );
                    })}
                  </div>
                : <ul className="partner-list">{shown.map((p) => <PartnerRow key={p.partner_id} p={p} onOpen={setOpenId} showStage />)}</ul>}
          </>
        )}
    </div>
  );
}

function Stat({ label, n, hint, alert }: { label: string; n: number; hint: string; alert?: boolean }) {
  return (
    <div className={`stat${alert && n > 0 ? ' is-alert' : ''}`}>
      <span className="stat-label">{label}</span>
      <span className="stat-n">{n}</span>
      <span className="stat-hint">{hint}</span>
    </div>
  );
}

function PartnerRow({ p, onOpen, showStage }: { p: Row; onOpen: (id: string) => void; showStage?: boolean }) {
  return (
    <li>
      <button type="button" className={`partner-row${p.overdue || p.checkin_due ? ' is-due' : ''}`} onClick={() => onOpen(p.partner_id)}>
        <span className="partner-name">{p.name}</span>
        <span className="subtle">{KINDS[p.kind] ?? p.kind} · {p.city}{showStage ? ` · ${p.closed ? `Closed (${CLOSE_REASONS[p.closed_reason ?? ''] ?? ''})` : stageName(p.stage)}` : ''}</span>
        <span className="partner-owner">{p.owner_name ?? 'No owner yet'}{p.is_mine ? ' (you)' : ''}</span>
        {p.next_step && <span className="partner-next">{p.next_step} · {p.overdue ? <strong>overdue since {formatDate(p.next_step_due)}</strong> : `by ${formatDate(p.next_step_due)}`}</span>}
        <span className="partner-flags">
          {p.checkin_due && <span className="badge-soft is-alert">Check-in due</span>}
          {p.mou_ending && <span className="badge-soft is-alert">MoU ends {formatDate(p.mou_ends_on)}</span>}
          {p.mou_status === 'open_for_vote' && <span className="badge-soft">MoU with the Council</span>}
        </span>
      </button>
    </li>
  );
}

function AddPartner({ place, action, onDone }: { place: Found | null; action: Action; onDone: (id: string) => void }) {
  const [name, setName] = useState(place?.name ?? '');
  const [kind, setKind] = useState(place?.kind ?? 'school');
  const [city, setCity] = useState(place?.city ?? '');
  const [person, setPerson] = useState<Card | null>(null);
  // Kept when a later step fails, so pressing the button again never adds the partner twice.
  const added = useRef('');
  const [why, setWhy] = useState('');
  const [owner, setOwner] = useState('');
  const [confirmNew, setConfirmNew] = useState(false);
  const [checked, setChecked] = useState(place ? `${place.name.trim().toLowerCase()}|${place.city.trim().toLowerCase()}` : '');
  const owners = useLoad(() => rpc<Owner[]>('partner_owners'), []);
  const key = `${name.trim().toLowerCase()}|${city.trim().toLowerCase()}`;
  const dupes = useLoad(async () => (name.trim().length >= 3 && city.trim().length >= 2
    ? rpc<{ partner_id: string; name: string; city: string; stage: number; closed: boolean; owner_name: string | null }[]>(
        'partner_duplicates', { p_name: name, p_city: city })
    : []), [checked], { cacheKey: false });
  const found = checked === key ? dupes.data ?? [] : [];
  return (
    <form className="form" onSubmit={async (e) => {
      e.preventDefault();
      let id = '';
      const ok = await action.run(async () => {
        added.current ||= (await rpc<{ partnerId: string }>('add_partner', {
          p_name: name, p_kind: kind, p_city: city, p_why: why || null, p_owner_member_id: owner || null, p_confirm_new: confirmNew
        })).partnerId;
        id = added.current;
        if (person?.name) await rpc('save_partner_contact', { p_partner_id: id, p_contact_id: null, p_name: person.name, p_role: person.role || null,
          p_phone: person.phone || null, p_email: person.email || null, p_is_site_coordinator: false });
        if (place) await rpc('set_partner_pin', { p_partner_id: id, p_lat: place.at[0], p_lng: place.at[1] });
      }, 'Partner added.');
      if (ok) onDone(id);
      else setChecked(key);
    }}>
      <h2>Add a partner</h2>
      <p className="muted">Partners already in the register with a similar name in the same city are shown first.</p>
      {place ? <p className="subtle">From the map. Its pin is saved with it.</p>
        : <CardScan onRead={(c) => { setPerson(c); if (c.org) { setName(c.org); setConfirmNew(false); setChecked(`${c.org.trim().toLowerCase()}|${city.trim().toLowerCase()}`); } }} />}
      <Field label="Name"><input type="text" value={name} onChange={(e) => { setName(e.target.value); setConfirmNew(false); }}
        onBlur={() => setChecked(key)} minLength={2} maxLength={160} required /></Field>
      <div className="form-row">
        <Field label="Kind">
          <select value={kind} onChange={(e) => setKind(e.target.value)}>
            {Object.entries(KINDS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
        </Field>
        <Field label="City"><input type="text" value={city} onChange={(e) => { setCity(e.target.value); setConfirmNew(false); }}
          onBlur={() => setChecked(key)} minLength={2} maxLength={80} required /></Field>
      </div>
      {found.length > 0 && (
        <div className="dupe-check" role="region" aria-label="Possible duplicates">
          <p><strong>Already in the register:</strong></p>
          <ul>{found.map((d) => <li key={d.partner_id}>{d.name}, {d.city} · {d.closed ? 'closed' : stageName(d.stage)} · {d.owner_name ?? 'no owner'}</li>)}</ul>
          <label className="check"><input type="checkbox" checked={confirmNew} onChange={(e) => setConfirmNew(e.target.checked)} /> This is a different partner</label>
        </div>
      )}
      {person && (
        <fieldset className="field card-person">
          <legend className="field-label">The person on the card</legend>
          <ContactFields value={person} onChange={(c) => setPerson({ ...person, ...c })} optional />
          <button type="button" className="btn btn-text" onClick={() => setPerson(null)}>Don’t save a person</button>
        </fieldset>
      )}
      <Field label="Why this partner" hint="Optional. One or two lines for whoever picks it up.">
        <textarea value={why} onChange={(e) => setWhy(e.target.value)} rows={2} maxLength={500} />
      </Field>
      {(owners.data ?? []).length > 1 && (
        <Field label="Owner" hint="Leave as you to own it yourself. Only a head can name someone else.">
          <select value={owner} onChange={(e) => setOwner(e.target.value)}>
            <option value="">Me</option>
            {(owners.data ?? []).map((o) => <option key={o.member_id} value={o.member_id}>{o.display_name}</option>)}
          </select>
        </Field>
      )}
      <button type="submit" className="btn btn-primary" disabled={action.busy || (found.length > 0 && !confirmNew)}>Add partner</button>
    </form>
  );
}

type Person = { name: string; role: string | null; phone: string | null; email: string | null };
function ContactFields({ value, onChange, optional }: { value: Person; onChange: (c: { name: string; role: string; phone: string; email: string }) => void; optional?: boolean }) {
  const now = { name: value.name, role: value.role ?? '', phone: value.phone ?? '', email: value.email ?? '' };
  return (
    <>
      <div className="form-row">
        <Field label={optional ? 'Their name' : 'Name'}><input type="text" value={now.name} onChange={(e) => onChange({ ...now, name: e.target.value })} minLength={2} maxLength={120} required /></Field>
        <Field label="Role"><input type="text" value={now.role} onChange={(e) => onChange({ ...now, role: e.target.value })} maxLength={120} /></Field>
      </div>
      <div className="form-row">
        <Field label="Phone"><input type="tel" inputMode="tel" value={now.phone} onChange={(e) => onChange({ ...now, phone: e.target.value })} maxLength={20} /></Field>
        <Field label="Email"><input type="email" value={now.email} onChange={(e) => onChange({ ...now, email: e.target.value })} maxLength={200} /></Field>
      </div>
    </>
  );
}

function PartnerRecord({ id, isCapacityHead, onChanged }: { id: string; isCapacityHead: boolean; onChanged: () => void }) {
  const profile = useProfile();
  const { byId } = useDepartments();
  const detail = useLoad(() => rpc<Detail>('partner_detail', { p_partner_id: id }), [id], { cacheKey: false });
  const action = useAction(async () => { await detail.reload(); onChanged(); });
  const [draft, setDraft] = useState<LogDraft>({ n: 0, kind: 'call', summary: '' });
  if (detail.error && !detail.data) return <ErrorState message={detail.error} onRetry={() => void detail.reload()} />;
  if (!detail.data) return <SkeletonList label="Loading the partner" />;
  const d = detail.data;
  const p = d.partner;
  const closed = !!p.closed_at;
  const edit = p.can_edit;
  const me = profile.member.memberId;
  const capacityRequests = d.requests.filter((r) => r.kind === 'volunteers' && PARTNER_CAPACITY_DEPARTMENTS.includes(r.to_department_id)
    && (r.status === 'accepted' || r.status === 'delivered'));
  const canConfirm = !closed && p.stage >= 5 && (p.volunteers_needed ?? 0) > 0
    && capacityRequests.some((r) => isCapacityHead || r.owner_member_id === me);

  return (
    <article className="partner-record" aria-labelledby="partner-title">
      <header className="partner-head">
        <h2 id="partner-title">{p.name}</h2>
        <p className="subtle">{KINDS[p.kind] ?? p.kind} · {p.city} · owner {p.owner_name ?? 'not set'}</p>
        <ol className="stage-track" aria-label={`Stage ${stageName(p.stage)}${closed ? ', closed' : ''}`}>
          {STAGES.map((s, i) => (
            <li key={s} className={i + 1 < p.stage ? 'is-past' : i + 1 === p.stage ? 'is-now' : ''} aria-current={i + 1 === p.stage ? 'step' : undefined}>
              <span className="visually-hidden">{i + 1} </span><span className="stage-label">{s}</span>
            </li>
          ))}
        </ol>
        {closed && <p className="notice">Closed: {CLOSE_REASONS[p.closed_reason ?? ''] ?? p.closed_reason}{p.closed_note ? `. ${p.closed_note}` : ''}</p>}
        {!closed && p.next_step && <p><strong>Next step:</strong> {p.next_step}, by {formatDate(p.next_step_due)}</p>}
        {!closed && p.stage < 9 && <p className="muted">To move to {stageName(p.stage + 1)}: {p.next_block ? NEEDS[p.next_block] ?? humanize(p.next_block) : 'nothing more is needed.'}</p>}
        {p.why && <p className="muted">{p.why}</p>}
      </header>
      <Notice notice={action.notice} />

      {edit && !closed && <StageMove p={p} action={action} />}
      {edit && !closed && d.contacts !== null && (
        <Section title="Write a message">
          <MessageMaker partner={p.name} me={profile.member.displayName} contacts={d.contacts} onSent={(kind, summary) => setDraft({ n: draft.n + 1, kind, summary })} />
        </Section>
      )}
      {edit && !closed && <LogContact key={draft.n} p={p} action={action} draft={draft} />}

      <Section title="Log" count={d.interactions.length}>
        {d.interactions.length === 0 ? <p className="muted">No contact logged yet.</p> : (
          <ul className="partner-log">
            {d.interactions.map((i) => (
              <li key={i.interaction_id}>
                <span className="subtle">{formatDate(i.happened_on)} · {CONTACT_KINDS[i.kind]} · {i.by}{i.is_checkin ? ' · check-in' : ''}{i.logged_late ? ' · logged late' : ''}</span>
                <span>{i.summary}</span>
                {i.next_step && <span className="subtle">Next: {i.next_step}, by {formatDate(i.next_step_due)}</span>}
              </li>
            ))}
          </ul>
        )}
      </Section>

      {d.contacts !== null && <Contacts p={p} contacts={d.contacts} edit={edit} action={action} />}
      <Together p={p} edit={edit && !closed} action={action} />

      {p.stage >= 5 && (
        <Section title="Volunteer capacity">
          {(p.volunteers_needed ?? 0) === 0 ? <p className="muted">No volunteers needed, so no capacity check.</p>
            : p.capacity_confirmed_at
              ? <p>Confirmed: {p.capacity_volunteers} volunteers for {p.volunteers_needed} needed, by {p.capacity_confirmed_name} on {formatDate(p.capacity_confirmed_at)}.</p>
              : <p className="muted">Needs {Math.ceil(1.5 * (p.volunteers_needed ?? 0))} volunteers confirmed by Volunteer Management (1.5 times {p.volunteers_needed}). Send a volunteers request that names this partner.</p>}
          {canConfirm && !p.capacity_confirmed_at && <ConfirmCapacity p={p} requests={capacityRequests} action={action} />}
        </Section>
      )}

      {p.stage >= 6 && <Agreement p={p} edit={edit && !closed} action={action} />}
      {p.stage === 7 && <Launch p={p} edit={edit && !closed} action={action} />}

      <Section title="Linked work" count={d.requests.length + d.drives.length + d.issues.length}>
        <ul className="partner-links">
          {d.requests.map((r) => <li key={r.request_id}>Request {r.request_id}: {r.title} · {departmentName(byId, r.to_department_id)} <Status value={r.status} /></li>)}
          {d.drives.map((r) => <li key={r.drive_id}>Drive: {r.title} · {formatDate(r.starts_at)} <Status value={r.status} /></li>)}
          {d.issues.map((r) => <li key={r.issue_id}>Issue {r.issue_id}: {r.title} <Status value={r.status} /></li>)}
        </ul>
        {!closed && <LinkWork partnerId={p.partner_id} action={action} />}
      </Section>

      {edit && <OwnerAndClose p={p} closed={closed} action={action} />}

      <Section title="History" count={d.events.length}>
        <ul className="partner-log">
          {d.events.map((e, n) => (
            <li key={n}>
              <span className="subtle">{formatDate(e.at)} · {e.by}</span>
              <span>{e.kind === 'stage' ? `Stage ${e.from_stage} to ${e.to_stage}` : humanize(e.kind)}{e.note ? `: ${e.note}` : ''}</span>
            </li>
          ))}
        </ul>
      </Section>
    </article>
  );
}

function Section({ title, count, children }: { title: string; count?: number; children: ReactNode }) {
  return (
    <section className="partner-section" aria-label={title}>
      <h3>{title}{count !== undefined && <span className="subtle"> · {count}</span>}</h3>
      {children}
    </section>
  );
}

function StageMove({ p, action }: { p: Partner; action: Action }) {
  const [note, setNote] = useState('');
  const [back, setBack] = useState(false);
  const [due, setDue] = useState(p.next_step_due ?? '');
  const [step, setStep] = useState(p.next_step ?? '');
  return (
    <Section title="Stage and next step">
      <div className="actions">
        {p.stage < 9 && <button type="button" className="btn btn-secondary" disabled={action.busy || !!p.next_block}
          onClick={() => void action.run(() => rpc('move_partner_stage', { p_partner_id: p.partner_id, p_to_stage: p.stage + 1, p_note: null }),
            `Moved to ${stageName(p.stage + 1)}.`)}>Move to {STAGES[p.stage]}</button>}
        {p.stage > 1 && <button type="button" className="btn btn-text" onClick={() => setBack(!back)}>Move back a stage</button>}
      </div>
      {back && (
        <form className="form" onSubmit={async (e) => {
          e.preventDefault();
          if (await action.run(() => rpc('move_partner_stage', { p_partner_id: p.partner_id, p_to_stage: p.stage - 1, p_note: note }),
            `Moved back to ${stageName(p.stage - 1)}.`)) { setBack(false); setNote(''); }
        }}>
          <Field label="Why it is moving back"><input type="text" value={note} onChange={(e) => setNote(e.target.value)} minLength={4} maxLength={300} required /></Field>
          <button type="submit" className="btn btn-secondary" disabled={action.busy}>Move back to {STAGES[p.stage - 2]}</button>
        </form>
      )}
      <form className="form form-row" onSubmit={(e) => {
        e.preventDefault();
        void action.run(() => rpc('set_partner_next_step', { p_partner_id: p.partner_id, p_next_step: step, p_due: due }), 'Next step saved.');
      }}>
        <Field label="Next step"><input type="text" value={step} onChange={(e) => setStep(e.target.value)} minLength={4} maxLength={200} required /></Field>
        <Field label="By"><input type="date" value={due} min={istToday()} onChange={(e) => setDue(e.target.value)} required /></Field>
        <button type="submit" className="btn btn-secondary" disabled={action.busy}>Save next step</button>
      </form>
    </Section>
  );
}

/** What the message maker fills in; n counts up, so each one starts a fresh form. */
type LogDraft = { n: number; kind: string; summary: string };
function LogContact({ p, action, draft }: { p: Partner; action: Action; draft: LogDraft }) {
  const today = istToday();
  const [kind, setKind] = useState(draft.kind);
  const [on, setOn] = useState(today);
  const [summary, setSummary] = useState(draft.summary);
  const line = useRef<HTMLInputElement>(null);
  useEffect(() => { if (draft.n) line.current?.focus(); }, [draft.n]);
  const [step, setStep] = useState('');
  const [due, setDue] = useState('');
  const needsStep = kind === 'meeting' || (p.stage < 8 && !p.next_step);
  return (
    <Section title={p.stage >= 8 ? 'Log a contact or check-in' : 'Log a contact'}>
      <form className="form" onSubmit={async (e) => {
        e.preventDefault();
        const ok = await action.run(() => rpc('log_partner_interaction', {
          p_partner_id: p.partner_id, p_kind: kind, p_happened_on: on, p_summary: summary, p_next_step: step || null, p_next_step_due: due || null
        }), 'Contact logged.');
        if (ok) { setSummary(''); setStep(''); setDue(''); setOn(today); }
      }}>
        <div className="form-row">
          <Field label="What">
            <select value={kind} onChange={(e) => setKind(e.target.value)}>
              {Object.entries(CONTACT_KINDS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select>
          </Field>
          <Field label="When" hint={on < shiftDays(today, -1) ? 'Older than yesterday: it will show as logged late.' : undefined}>
            <input type="date" value={on} max={today} onChange={(e) => setOn(e.target.value)} required />
          </Field>
        </div>
        <Field label="What happened, in one line"><input ref={line} type="text" value={summary} onChange={(e) => setSummary(e.target.value)} minLength={4} maxLength={500} required /></Field>
        <div className="form-row">
          <Field label={needsStep ? 'Next step' : 'Next step (optional)'} hint={kind === 'meeting' ? 'Due within 3 working days of the meeting.' : undefined}>
            <input type="text" value={step} onChange={(e) => setStep(e.target.value)} minLength={4} maxLength={200} required={needsStep || !!due} />
          </Field>
          <Field label="By"><input type="date" value={due} min={on} onChange={(e) => setDue(e.target.value)} required={needsStep || !!step} /></Field>
        </div>
        <button type="submit" className="btn btn-primary" disabled={action.busy}>Log it</button>
      </form>
    </Section>
  );
}

function shiftDays(iso: string, n: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

function Contacts({ p, contacts, edit, action }: { p: Partner; contacts: Contact[]; edit: boolean; action: Action }) {
  const [form, setForm] = useState<Contact | null>(null);
  const blank: Contact = { contact_id: '', name: '', role: '', phone: '', email: '', is_site_coordinator: false };
  return (
    <Section title="Contacts at the partner" count={contacts.length}>
      <p className="subtle">Outside people’s details: seen only by the owner, the heads, Volunteer Management heads from Launch, HR and the board.</p>
      <ul className="partner-contacts">
        {contacts.map((c) => (
          <li key={c.contact_id}>
            <span><strong>{c.name}</strong>{c.role ? `, ${c.role}` : ''}{c.is_site_coordinator ? ' · site coordinator' : ''}</span>
            <span className="subtle">{[c.phone, c.email].filter(Boolean).join(' · ') || 'No phone or email'}</span>
            {edit && (
              <span className="actions">
                <button type="button" className="btn btn-text" onClick={() => setForm(c)}>Edit</button>
                <button type="button" className="btn btn-text" disabled={action.busy}
                  onClick={() => void action.run(() => rpc('remove_partner_contact', { p_contact_id: c.contact_id }), 'Contact removed.')}>Remove</button>
              </span>
            )}
          </li>
        ))}
      </ul>
      {edit && !form && <button type="button" className="btn btn-secondary" onClick={() => setForm(blank)}>Add a contact</button>}
      {edit && form && (
        <form className="form" onSubmit={async (e) => {
          e.preventDefault();
          const ok = await action.run(() => rpc('save_partner_contact', {
            p_partner_id: p.partner_id, p_contact_id: form.contact_id || null, p_name: form.name, p_role: form.role || null,
            p_phone: form.phone || null, p_email: form.email || null, p_is_site_coordinator: form.is_site_coordinator
          }), 'Contact saved.');
          if (ok) setForm(null);
        }}>
          {!form.contact_id && <CardScan onRead={(c) => setForm({ ...form, name: c.name, role: c.role, phone: c.phone, email: c.email })} />}
          <ContactFields value={form} onChange={(c) => setForm({ ...form, ...c })} />
          <label className="check"><input type="checkbox" checked={form.is_site_coordinator} onChange={(e) => setForm({ ...form, is_site_coordinator: e.target.checked })} /> Site coordinator</label>
          <div className="actions">
            <button type="submit" className="btn btn-secondary" disabled={action.busy}>Save contact</button>
            <button type="button" className="btn btn-text" onClick={() => setForm(null)}>Cancel</button>
          </div>
        </form>
      )}
    </Section>
  );
}

function Together({ p, edit, action }: { p: Partner; edit: boolean; action: Action }) {
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ name: p.name, kind: p.kind, city: p.city, why: p.why ?? '', age: p.age_groups ?? '',
    children: p.children_count?.toString() ?? '', volunteers: p.volunteers_needed?.toString() ?? '', days: p.preferred_days ?? '' });
  const num = (v: string) => (v === '' ? null : Number(v));
  return (
    <Section title="What we do together">
      <dl className="partner-facts">
        <dt>Age groups</dt><dd>{p.age_groups ?? '—'}</dd>
        <dt>Children</dt><dd>{p.children_count ?? '—'}</dd>
        <dt>Volunteers needed</dt><dd>{p.volunteers_needed ?? '—'}</dd>
        <dt>Preferred days</dt><dd>{p.preferred_days ?? '—'}</dd>
      </dl>
      <p className="subtle">Numbers only. Never a child’s name or details.</p>
      {edit && !open && <button type="button" className="btn btn-text" onClick={() => setOpen(true)}>Edit the record</button>}
      {edit && !open && <MapCity partnerId={p.partner_id} action={action} />}
      {!open && <PartnerPin p={p} edit={edit} action={action} />}
      {edit && open && (
        <form className="form" onSubmit={async (e) => {
          e.preventDefault();
          const ok = await action.run(() => rpc('update_partner', {
            p_partner_id: p.partner_id, p_name: f.name, p_kind: f.kind, p_city: f.city, p_why: f.why || null, p_age_groups: f.age || null,
            p_children_count: num(f.children), p_volunteers_needed: num(f.volunteers), p_preferred_days: f.days || null
          }), 'Partner saved.');
          if (ok) setOpen(false);
        }}>
          <div className="form-row">
            <Field label="Name"><input type="text" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} minLength={2} maxLength={160} required /></Field>
            <Field label="Kind">
              <select value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}>
                {Object.entries(KINDS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
              </select>
            </Field>
            <Field label="City"><input type="text" value={f.city} onChange={(e) => setF({ ...f, city: e.target.value })} minLength={2} maxLength={80} required /></Field>
          </div>
          <Field label="Why this partner"><textarea rows={2} value={f.why} onChange={(e) => setF({ ...f, why: e.target.value })} maxLength={500} /></Field>
          <div className="form-row">
            <Field label="Age groups"><input type="text" value={f.age} onChange={(e) => setF({ ...f, age: e.target.value })} maxLength={120} /></Field>
            <Field label="Children"><input type="number" inputMode="numeric" min={0} value={f.children} onChange={(e) => setF({ ...f, children: e.target.value })} /></Field>
            <Field label="Volunteers needed" hint="Raising it above what was confirmed undoes the capacity check.">
              <input type="number" inputMode="numeric" min={0} value={f.volunteers} onChange={(e) => setF({ ...f, volunteers: e.target.value })} />
            </Field>
            <Field label="Preferred days"><input type="text" value={f.days} onChange={(e) => setF({ ...f, days: e.target.value })} maxLength={120} /></Field>
          </div>
          <div className="actions">
            <button type="submit" className="btn btn-secondary" disabled={action.busy}>Save</button>
            <button type="button" className="btn btn-text" onClick={() => setOpen(false)}>Cancel</button>
          </div>
        </form>
      )}
    </Section>
  );
}

/** Links the partner's free-text city to a city on the places map (feature G, api.link_place). */
function MapCity({ partnerId, action }: { partnerId: string; action: Action }) {
  const [open, setOpen] = useState(false);
  const [city, setCity] = useState('');
  const places = useLoad(() => (open ? rpc<{ place_id: string; kind: string; parent_id: string | null; name: string; status: string }[]>('places_overview')
    : Promise.resolve([])), [open], { cacheKey: false });
  const all = places.data ?? [];
  const cities = all.filter((c) => c.kind === 'city' && c.status === 'active');
  const state = (id: string | null) => all.find((s) => s.place_id === id)?.name;
  if (!open) return <button type="button" className="btn btn-text" onClick={() => setOpen(true)}>Link to a city on the map</button>;
  return (
    <form className="form form-row" onSubmit={async (e) => {
      e.preventDefault();
      if (await action.run(() => rpc('link_place', { p_kind: 'partner', p_ref_id: partnerId, p_place_id: city }), 'Linked to the city.')) setOpen(false);
    }}>
      <Field label="City on the map" hint="Its sites and the city’s checklist then count this partner.">
        <select value={city} onChange={(e) => setCity(e.target.value)} required>
          <option value="">Choose…</option>
          {cities.map((c) => <option key={c.place_id} value={c.place_id}>{c.name}{state(c.parent_id) ? `, ${state(c.parent_id)}` : ''}</option>)}
        </select>
      </Field>
      <button type="submit" className="btn btn-secondary" disabled={action.busy || !city}>Link</button>
      <button type="button" className="btn btn-text" onClick={() => setOpen(false)}>Cancel</button>
    </form>
  );
}

/** Where the partner is, for directions and the visit planner. */
function PartnerPin({ p, edit, action }: { p: Partner; edit: boolean; action: Action }) {
  const at: LatLng | null = p.lat != null && p.lng != null ? [p.lat, p.lng] : null;
  const [open, setOpen] = useState(false);
  const [point, setPoint] = useState<LatLng | null>(at);
  const save = async (to: LatLng | null) => {
    if (await action.run(() => rpc('set_partner_pin', { p_partner_id: p.partner_id, p_lat: to?.[0] ?? null, p_lng: to?.[1] ?? null }), to ? 'Map pin saved.' : 'Map pin removed.')) setOpen(false);
  };
  return (
    <>
      <div className="actions">
        {at && <a className="btn btn-text" href={googleMapsUrl(at[0], at[1])} target="_blank" rel="noopener noreferrer">Open in Google Maps</a>}
        {edit && !open && <button type="button" className="btn btn-text" onClick={() => setOpen(true)}>{at ? 'Move the map pin' : 'Add a map pin'}</button>}
        {edit && !open && at && <button type="button" className="btn btn-text" disabled={action.busy} onClick={() => void save(null)}>Remove the pin</button>}
      </div>
      {edit && open && (
        <form className="form" onSubmit={(e) => { e.preventDefault(); void save(point); }}>
          <PinPicker start={at} onChange={setPoint} intro="Mark the partner’s building." />
          <div className="actions">
            <button type="submit" className="btn btn-secondary" disabled={action.busy || !point}>Save the pin</button>
            <button type="button" className="btn btn-text" onClick={() => setOpen(false)}>Cancel</button>
          </div>
        </form>
      )}
    </>
  );
}

function ConfirmCapacity({ p, requests, action }: { p: Partner; requests: Detail['requests']; action: Action }) {
  const [req, setReq] = useState(requests[0]?.request_id ?? '');
  const min = Math.ceil(1.5 * (p.volunteers_needed ?? 0));
  const [n, setN] = useState(String(min));
  return (
    <form className="form form-row" onSubmit={(e) => {
      e.preventDefault();
      void action.run(() => rpc('confirm_partner_capacity', { p_partner_id: p.partner_id, p_request_id: req, p_volunteers: Number(n) }), 'Capacity confirmed.');
    }}>
      <Field label="Volunteers request">
        <select value={req} onChange={(e) => setReq(e.target.value)} required>
          {requests.map((r) => <option key={r.request_id} value={r.request_id}>{r.request_id}: {r.title}</option>)}
        </select>
      </Field>
      <Field label="Volunteers you can staff" hint={`At least ${min}.`}>
        <input type="number" inputMode="numeric" min={min} value={n} onChange={(e) => setN(e.target.value)} required />
      </Field>
      <button type="submit" className="btn btn-secondary" disabled={action.busy}>Confirm capacity</button>
    </form>
  );
}

function Agreement({ p, edit, action }: { p: Partner; edit: boolean; action: Action }) {
  const [mode, setMode] = useState<'written' | 'mou' | ''>('');
  const [link, setLink] = useState('');
  const [summary, setSummary] = useState('');
  const [ends, setEnds] = useState('');
  const mouOpen = p.mou_status === 'open_for_vote' || p.mou_status === 'awaiting_trustee_signoff';
  return (
    <Section title="Agreement">
      {p.agreement_kind === 'written' && p.agreement_link && <p>Written confirmation: <DriveLink url={p.agreement_link} label="open the link" /></p>}
      {p.agreement_kind === 'mou' && (
        <p>MoU {p.agreement_link && <DriveLink url={p.agreement_link} label="draft" />}: <Status value={p.mou_status} />
          {p.mou_signed_link && <> · <DriveLink url={p.mou_signed_link} label="signed copy" />{p.mou_ends_on ? `, runs until ${formatDate(p.mou_ends_on)}` : ''}</>}
        </p>
      )}
      {!p.agreement_kind && <p className="muted">Not recorded yet.</p>}
      {edit && p.stage === 6 && !mouOpen && p.mou_status !== 'approved' && (
        <>
          <ViewSwitch label="Kind of agreement" value={mode || 'written'} onChange={setMode}
            options={[{ value: 'written', label: 'Written confirmation' }, { value: 'mou', label: 'MoU for the board' }]} />
          <form className="form" onSubmit={async (e) => {
            e.preventDefault();
            const ok = (mode || 'written') === 'written'
              ? await action.run(() => rpc('record_partner_agreement', { p_partner_id: p.partner_id, p_link: link }), 'Agreement recorded.')
              : await action.run(() => rpc('send_partner_mou', { p_partner_id: p.partner_id, p_draft_link: link, p_summary: summary }),
                  'MoU sent to the Council.');
            if (ok) { setLink(''); setSummary(''); }
          }}>
            <Field label={(mode || 'written') === 'written' ? 'Link to the written confirmation' : 'Link to the draft MoU'} hint="Kept in the shared drive; paste its https:// link.">
              <input type="url" value={link} onChange={(e) => setLink(e.target.value)} required />
            </Field>
            {mode === 'mou' && (
              <Field label="For the Council: what the MoU commits us to">
                <textarea rows={3} value={summary} onChange={(e) => setSummary(e.target.value)} minLength={20} maxLength={2500} required />
              </Field>
            )}
            <button type="submit" className="btn btn-secondary" disabled={action.busy}>{mode === 'mou' ? 'Send to the Council' : 'Record agreement'}</button>
          </form>
        </>
      )}
      {edit && p.mou_status === 'approved' && !p.mou_signed_link && (
        <form className="form form-row" onSubmit={(e) => {
          e.preventDefault();
          void action.run(() => rpc('record_partner_mou_signed', { p_partner_id: p.partner_id, p_signed_link: link, p_ends_on: ends || null }), 'Signed MoU recorded.');
        }}>
          <Field label="Link to the signed copy"><input type="url" value={link} onChange={(e) => setLink(e.target.value)} required /></Field>
          <Field label="Runs until" hint="Optional. You are reminded 30 days before."><input type="date" value={ends} min={istToday()} onChange={(e) => setEnds(e.target.value)} /></Field>
          <button type="submit" className="btn btn-secondary" disabled={action.busy}>Record signed MoU</button>
        </form>
      )}
    </Section>
  );
}

function Launch({ p, edit, action }: { p: Partner; edit: boolean; action: Action }) {
  return (
    <Section title="Launch checklist">
      <ul className="launch-list">
        {LAUNCH_ITEMS.map((item) => {
          const v = p.launch[item.key];
          return (
            <li key={item.key}>
              <span>{item.label}</span>
              {edit ? (
                <select aria-label={item.label} value={v ?? ''} disabled={action.busy}
                  onChange={(e) => void action.run(() => rpc('set_partner_launch', { p_partner_id: p.partner_id, p_item: item.key, p_value: e.target.value || null }), 'Checklist saved.')}>
                  <option value="">Not yet</option>
                  <option value="done">Done</option>
                  {item.optional && <option value="not_needed">{item.key === 'social' ? 'Not announcing' : 'Not needed'}</option>}
                </select>
              ) : <span className="subtle">{v === 'done' ? 'Done' : v === 'not_needed' ? 'Not needed' : 'Not yet'}</span>}
            </li>
          );
        })}
      </ul>
    </Section>
  );
}

function LinkWork({ partnerId, action }: { partnerId: string; action: Action }) {
  const [open, setOpen] = useState(false);
  const [pick, setPick] = useState('');
  const linkable = useLoad(() => (open ? rpc<{ kind: string; ref_id: string; title: string; partner_id: string | null; detail: string }[]>('partner_linkable') : Promise.resolve([])),
    [open], { cacheKey: false });
  const choices = (linkable.data ?? []).filter((l) => l.partner_id !== partnerId);
  if (!open) return <button type="button" className="btn btn-text" onClick={() => setOpen(true)}>Link a request or drive</button>;
  return (
    <form className="form form-row" onSubmit={async (e) => {
      e.preventDefault();
      const [kind, ref] = pick.split('|');
      if (await action.run(() => rpc('link_partner', { p_kind: kind, p_ref_id: ref, p_partner_id: partnerId }), 'Linked.')) { setOpen(false); setPick(''); }
    }}>
      <Field label="Request or drive" hint="Yours, or your departments’. Issues are linked from the Issues page.">
        <select value={pick} onChange={(e) => setPick(e.target.value)} required>
          <option value="">Choose…</option>
          {choices.map((l) => <option key={`${l.kind}|${l.ref_id}`} value={`${l.kind}|${l.ref_id}`}>{l.kind === 'request' ? 'Request' : 'Drive'}: {l.title} ({l.detail}){l.partner_id ? ' · linked elsewhere' : ''}</option>)}
        </select>
      </Field>
      <button type="submit" className="btn btn-secondary" disabled={action.busy || !pick}>Link</button>
      <button type="button" className="btn btn-text" onClick={() => setOpen(false)}>Cancel</button>
    </form>
  );
}

function OwnerAndClose({ p, closed, action }: { p: Partner; closed: boolean; action: Action }) {
  const [mode, setMode] = useState<'' | 'handover' | 'close' | 'reopen'>('');
  const [who, setWho] = useState('');
  const [note, setNote] = useState('');
  const [reason, setReason] = useState('');
  const owners = useLoad(() => (mode === 'handover' ? rpc<Owner[]>('partner_owners') : Promise.resolve([])), [mode], { cacheKey: false });
  const done = () => { setMode(''); setNote(''); setWho(''); setReason(''); };
  return (
    <Section title="Owner and status">
      <div className="actions">
        {!closed && <button type="button" className="btn btn-text" onClick={() => setMode('handover')}>Hand over</button>}
        {!closed && <button type="button" className="btn btn-text" onClick={() => setMode('close')}>Close the partnership</button>}
        {closed && <button type="button" className="btn btn-text" onClick={() => setMode('reopen')}>Reopen</button>}
      </div>
      {mode === 'handover' && (
        <form className="form" onSubmit={async (e) => {
          e.preventDefault();
          if (await action.run(() => rpc('hand_over_partner', { p_partner_id: p.partner_id, p_new_owner_member_id: who, p_note: note }), 'Handed over.')) done();
        }}>
          <Field label="New owner">
            <select value={who} onChange={(e) => setWho(e.target.value)} required>
              <option value="">Choose…</option>
              {(owners.data ?? []).filter((o) => o.member_id !== p.owner_member_id).map((o) => <option key={o.member_id} value={o.member_id}>{o.display_name}</option>)}
            </select>
          </Field>
          <Field label="Note for the new owner"><input type="text" value={note} onChange={(e) => setNote(e.target.value)} minLength={4} maxLength={300} required /></Field>
          <button type="submit" className="btn btn-secondary" disabled={action.busy}>Hand over</button>
        </form>
      )}
      {mode === 'close' && (
        <form className="form" onSubmit={async (e) => {
          e.preventDefault();
          if (await action.run(() => rpc('close_partner', { p_partner_id: p.partner_id, p_reason: reason, p_note: note || null }), 'Partner closed.')) done();
        }}>
          <Field label="Why">
            <select value={reason} onChange={(e) => setReason(e.target.value)} required>
              <option value="">Choose…</option>
              {Object.entries(CLOSE_REASONS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select>
          </Field>
          <Field label="Note (optional)"><input type="text" value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} /></Field>
          <button type="submit" className="btn btn-secondary" disabled={action.busy}>Close partner</button>
        </form>
      )}
      {mode === 'reopen' && (
        <form className="form" onSubmit={async (e) => {
          e.preventDefault();
          if (await action.run(() => rpc('reopen_partner', { p_partner_id: p.partner_id, p_note: note }), 'Partner reopened.')) done();
        }}>
          <Field label="Why reopen it"><input type="text" value={note} onChange={(e) => setNote(e.target.value)} minLength={4} maxLength={300} required /></Field>
          <button type="submit" className="btn btn-secondary" disabled={action.busy}>Reopen at {stageName(p.stage)}</button>
        </form>
      )}
    </Section>
  );
}
