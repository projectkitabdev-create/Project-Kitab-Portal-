import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { formatDate, humanize, rows as tableRows, rpc, useAction, useLoad } from '../lib/data';
import { useCanAddPlaces, useIsPlacesBoard } from '../lib/access';
import { useProfile } from '../lib/session';
import { supabase } from '../lib/supabase';
import { DAYS, STAGES, driveTimes as when, hhmm, stageName, type Pin, type PlaceRow as Row } from '../lib/places';
import { Field, Notice, PageHeader, Status, ViewSwitch } from '../components/Ui';
import { EmptyState, ErrorState } from '../components/States';
import { PageBones, SkeletonList } from '../components/Skeleton';
import { Drawer } from '../components/Drawer';
import { PlacesOverview } from '../components/PlacesOverview';
import { SiteLocation } from '../components/SiteLocation';
import { PinPicker } from '../components/PinPicker';
import type { LatLng } from '../lib/places';

/**
 * Places (feature G, docs/departments/places-register.md): one map of where Project Kitab works,
 * state → city → sector → site, and one board for the cities it is opening. Every member sees
 * the map of active sites; the expansion board, paused places and checklists are for the
 * divisions that run it. The server decides who sees and changes what, and enforces every
 * stage and gate rule; this page shows what a stage still needs.
 */

const KINDS: Record<string, string> = { state: 'State', city: 'City', sector: 'Sector', site: 'Site' };
const CHECKS: Record<string, string> = {
  lead_candidate: 'A City Lead candidate',
  sites: 'At least 2 possible sites, each with a coordinator',
  anchor_partner: 'At least 1 anchor partner past first contact',
  volunteer_interest: 'A volunteer interest list of 1.5 times one drive’s need',
  language: 'The language of instruction',
  travel_safety: 'Travel and safety notes',
  costs: 'Any costs',
  city_lead: 'City Lead appointed',
  site_pocs: 'A POC on every site',
  agreement: 'The anchor partner’s agreement recorded (partner at Launch or later)',
  briefing_pack: 'Briefing pack and Volunteer Guidelines in the local language',
  curriculum: 'Curriculum confirms the modules',
  social: 'Social Media announcement ready, or not announcing',
  pilot_drives: '4 drives held at the city’s sites, with attendance',
  turnout: 'Turnout at least 60% of confirmed RSVPs',
  returned: 'At least 40% of first-time volunteers came back',
  coordinator_happy: 'The site coordinator is happy',
  no_safety_issue: 'No open safety issue at a site'
};
const CHECK_GROUPS: { key: 'scout' | 'setup' | 'pilot' | 'gate_b'; title: string; stage: number }[] = [
  { key: 'scout', title: 'Scout checklist (for Gate A)', stage: 1 },
  { key: 'setup', title: 'Set up checklist', stage: 2 },
  { key: 'gate_b', title: 'Pilot evidence (for Gate B)', stage: 3 }
];

type Check = { key: string; auto: boolean; done: boolean; value?: number | string | null; note?: string | null };
type Place = {
  place_id: string; kind: string; parent_id: string | null; name: string; stage: number | null; stage_entered_on: string | null;
  paused: boolean; paused_reason: string | null; lead_member_id: string | null; lead_name: string | null; group_link: string | null;
  area: string | null; poc_member_id: string | null; poc_name: string | null; drive_days: string[] | null; drive_from: string | null;
  drive_to: string | null; notes: string | null; language: string | null; status: string; status_reason: string | null;
  gate: string | null; gate_decision_id: string | null; gate_status: string | null; sustained_on: string | null; checkins_done: number;
  checkin_due: string | null; partner_id: string | null; partner_name: string | null;
  coordinator: { contact_id: string; name: string; phone: string | null; email: string | null } | null;
  city_id: string | null; can_edit: boolean; can_tick: boolean; can_set_lead: boolean; can_set_partner: boolean; launch_room: number;
};
type Detail = {
  place: Place; checklist: Record<'scout' | 'setup' | 'pilot' | 'gate_b', Check[]> | null;
  children: { place_id: string; kind: string; name: string; status: string; area: string | null }[];
  drives: { drive_id: string; title: string; starts_at: string; status: string; going: number; attended: number }[] | null;
  partners: { partner_id: string; name: string; stage: number; closed: boolean }[] | null;
  events: { kind: string; from_stage: number | null; to_stage: number | null; by: string; note: string | null; at: string }[] | null;
};
type Person = { member_id: string; display_name: string; can_be_poc: boolean };
type Action = ReturnType<typeof useAction>;
type View = 'map' | 'board' | 'standup' | 'paused';
type StandupRow = {
  place_id: string; name: string; state_name: string; stage: number; days_in_stage: number | null; lead_name: string | null; gate: string | null;
  blockers: string[]; next_kind: string | null; next_date: string | null; sites: number; active_partners: number;
};

const daysSince = (iso: string | null) => (iso ? Math.max(0, Math.round((Date.now() - new Date(`${iso}T00:00:00+05:30`).getTime()) / 86400000)) : null);

export function PlacesPage() {
  const board = useIsPlacesBoard();
  const canAdd = useCanAddPlaces();
  const [view, setView] = useState<View>('map');
  const [adding, setAdding] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const openPlace = (id: string, edit = false) => { setEditing(edit); setOpenId(id); };
  const list = useLoad(() => rpc<Row[]>('places_overview'), []);
  // Pins are a column of the site, so the row's own read rule decides who gets them.
  const pinned = useLoad(() => tableRows<Pin>(supabase.from('places').select('place_id,lat,lng').not('lat', 'is', null)), []);
  const counts = useLoad(() => (board ? rpc<{ place_id: string; active_partners: number }[]>('place_partner_counts') : Promise.resolve([])), [board]);
  const standingUp = view === 'standup';
  const standup = useLoad(() => (standingUp ? rpc<StandupRow[]>('expansion_standup') : Promise.resolve([])), [standingUp]);
  const reloadAll = async () => { await Promise.all([list.reload(), pinned.reload(), counts.reload(), standup.reload()]); };
  const action = useAction(reloadAll);
  const pins = new Map((pinned.data ?? []).map((p) => [p.place_id, p]));
  const partnerCounts = new Map((counts.data ?? []).map((c) => [c.place_id, c.active_partners]));
  const rows = list.data ?? [];
  const cities = rows.filter((r) => r.kind === 'city');
  const launching = cities.filter((c) => (c.stage ?? 0) < 4 && !c.paused && c.status === 'active');
  const paused = rows.filter((r) => r.paused || r.status !== 'active');
  const checkins = cities.filter((c) => c.checkin_due && c.checkin_due <= new Date().toISOString().slice(0, 10));
  // Anyone who may change some place may add (the form offers only the kinds and parents the server allows).

  const views: { value: View; label: string }[] = [
    { value: 'map', label: 'Map' },
    { value: 'board', label: `Expansion board${launching.length ? ` (${launching.length})` : ''}` },
    { value: 'standup', label: 'Weekly standup' },
    { value: 'paused', label: `Paused and closed${paused.length ? ` (${paused.length})` : ''}` }
  ];

  const addButton = canAdd ? <button type="button" className="btn btn-primary" onClick={() => setAdding(true)}>Add a place</button> : undefined;
  const switcher = board ? <ViewSwitch label="Show" value={view} onChange={setView} options={views} /> : null;
  // The map view is the whole page (design B): title, views and button float over the globe.
  const globe = (view === 'map' || !board) && !!list.data;
  const drawers = (
    <>

      {adding && (
        <Drawer label="Add a place" onClose={() => setAdding(false)}>
          <button type="button" className="btn btn-secondary drawer-close" onClick={() => setAdding(false)}>Close<span className="visually-hidden"> the form</span></button>
          <Notice notice={action.notice} />
          <AddPlace rows={rows} action={action} onDone={(id) => { setAdding(false); setOpenId(id); }} />
        </Drawer>
      )}
      {openId && (
        <Drawer beside label="Place" onClose={() => setOpenId(null)}>
          <button type="button" className="btn btn-secondary drawer-close" onClick={() => setOpenId(null)}>Close<span className="visually-hidden"> the place</span></button>
          <PlaceRecord key={openId} id={openId} startEdit={editing} rows={rows} pins={pins} onOpen={openPlace} onChanged={() => void reloadAll()} />
        </Drawer>
      )}
    </>
  );

  if (globe) {
    return (
      <div className="page page-wide box places places-globe">
        {drawers}
        <PlacesOverview rows={rows} pins={pins} partners={partnerCounts} board={board} onOpen={openPlace}
          head={<><h1>Places</h1>{!adding && !openId && <Notice notice={action.notice} />}{switcher}{addButton}</>} />
      </div>
    );
  }

  return (
    <div className="page page-wide box places">
      <PageHeader title="Places" action={addButton}
        lead={view === 'map' || !board ? undefined : board
          ? 'Where we run drives, who looks after each site, and the cities we are opening.'
          : 'Where we run drives: each site’s area, its drive days and its Project Kitab POC. Find one near you.'} />
      {!adding && !openId && <Notice notice={action.notice} />}
      {drawers}

      {list.error && !list.data ? <ErrorState message={list.error} onRetry={() => void list.reload()} />
        : list.loading && !list.data ? <PageBones label="Loading places" />
        : (
          <>
            {board && (
              <>
                <section className="stats" aria-label="Summary">
                  <Stat label="Active sites" n={rows.filter((r) => r.kind === 'site' && r.status === 'active').length} hint="Hosting drives" />
                  <Stat label="Running cities" n={cities.filter((c) => (c.stage ?? 0) >= 4 && !c.paused).length} hint="Sustain or Grow" />
                  <Stat label="Opening" n={launching.length} hint="Signal to Pilot" />
                  <Stat label="Check-in due" n={checkins.length} hint="3, 6 or 12 months after Sustain" alert />
                </section>
                {switcher}
              </>
            )}
            {view === 'board' ? <BoardView cities={launching} onOpen={setOpenId} />
              : view === 'standup'
                ? standup.error && !standup.data?.length ? <ErrorState message={standup.error} onRetry={() => void standup.reload()} />
                  : standup.loading && !standup.data?.length ? <SkeletonList label="Loading the standup" />
                  : <StandupView cities={standup.data ?? []} onOpen={setOpenId} />
              : paused.length === 0
                ? <EmptyState title="Nothing paused or closed">Paused cities and paused or closed sites show here, with their reasons.</EmptyState>
                : <ul className="place-list">{paused.map((r) => (
                    <li key={r.place_id}>
                      <button type="button" className="place-row" onClick={() => setOpenId(r.place_id)}>
                        <span className="place-name">{r.name}</span>
                        <span className="subtle">{KINDS[r.kind]} · {r.paused ? `paused at ${stageName(r.stage)}` : r.status}</span>
                        {r.paused_reason && <span className="subtle">{r.paused_reason}</span>}
                      </button>
                    </li>
                  ))}</ul>}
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

/** The expansion board: one column per stage, Signal to Pilot, with any gate with the Council. */
function BoardView({ cities, onOpen }: { cities: Row[]; onOpen: (id: string) => void }) {
  if (cities.length === 0) return <EmptyState title="No cities being opened">Add a city at Signal or Scout to start it on the board.</EmptyState>;
  return (
    <div className="pipeline">
      {[0, 1, 2, 3].map((n) => {
        const at = cities.filter((c) => c.stage === n);
        return (
          <section key={n} className="pipeline-stage" aria-label={`Stage ${stageName(n)}: ${at.length}`}>
            <h2><span className="stage-n">{n}</span>{STAGES[n]}<span className="subtle"> · {at.length}</span></h2>
            {at.length > 0 && (
              <ul className="place-list">
                {at.map((c) => {
                  const days = daysSince(c.stage_entered_on);
                  const late = (n === 1 || n === 2) && (days ?? 0) > 30;
                  return (
                    <li key={c.place_id}>
                      <button type="button" className={`place-row${late ? ' is-due' : ''}`} onClick={() => onOpen(c.place_id)}>
                        <span className="place-name">{c.name}</span>
                        <span className="subtle">{days === null ? '' : `${days} ${days === 1 ? 'day' : 'days'} in ${STAGES[n]}`}{late ? ' · past 30 days' : ''}</span>
                        <span className="subtle">{c.lead_name ? `Lead ${c.lead_name}` : 'No City Lead yet'} · {c.sites ?? 0} {c.sites === 1 ? 'site' : 'sites'}</span>
                        {c.gate && <span className="badge-soft">Gate {c.gate} with the Council</span>}
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        );
      })}
    </div>
  );
}

/** Blockers that aren't a checklist line. */
const BLOCKERS: Record<string, string> = {
  two_city_limit: 'Room under the two-city limit',
  sites_not_ready: 'A coordinator and a POC on every active site',
  checkin_overdue: 'The overdue check-in'
};
const NEXT: Record<string, string> = { council: 'Council vote from', drive: 'Next drive', checkin: 'Check-in due', deadline: '30-day target' };

/** The weekly 20-minute standup with PR and Volunteer Management: stage, blockers, next date. */
function StandupView({ cities, onOpen }: { cities: StandupRow[]; onOpen: (id: string) => void }) {
  if (cities.length === 0) return <EmptyState title="No active cities">Cities that aren’t paused show here with what is blocking them and their next date.</EmptyState>;
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  return (
    <ul className="place-list standup" aria-label="Active cities">
      {cities.map((c) => (
        <li key={c.place_id}>
          <article className="standup-city">
            <h2><button type="button" className="place-link" onClick={() => onOpen(c.place_id)}>{c.name}</button></h2>
            <p className="subtle">{c.state_name} · {stageName(c.stage)}{c.days_in_stage === null ? '' : ` · ${c.days_in_stage} ${c.days_in_stage === 1 ? 'day' : 'days'}`}</p>
            <p className="subtle">{c.lead_name ? `Lead ${c.lead_name}` : 'No City Lead yet'} · {c.sites} {c.sites === 1 ? 'site' : 'sites'} · {c.active_partners} active {c.active_partners === 1 ? 'partner' : 'partners'}</p>
            <p className="standup-next">
              {c.next_kind && c.next_date
                ? <><strong>{NEXT[c.next_kind]}</strong> {formatDate(c.next_date)}{c.next_kind !== 'council' && c.next_date < today ? <span className="badge-soft is-alert">Past due</span> : null}</>
                : 'No next date'}
            </p>
            {c.gate ? <p className="subtle">Gate {c.gate} is with the Council.</p>
              : c.blockers.length === 0 ? <p className="subtle">No blockers.</p>
              : (
                <>
                  <h3>Still needed</h3>
                  <ul className="standup-blockers">{c.blockers.map((b) => <li key={b}>{BLOCKERS[b] ?? CHECKS[b] ?? humanize(b)}</li>)}</ul>
                </>
              )}
          </article>
        </li>
      ))}
    </ul>
  );
}

function AddPlace({ rows, action, onDone }: { rows: Row[]; action: Action; onDone: (id: string) => void }) {
  const kinds = ['state', 'city', 'sector', 'site'];
  // Most places added are sites, once there is a city to put them in.
  const [kind, setKind] = useState(rows.some((r) => r.kind === 'city') ? 'site' : rows.some((r) => r.kind === 'state') ? 'city' : 'state');
  const [parent, setParent] = useState('');
  const [name, setName] = useState('');
  const [stage, setStage] = useState('0');
  const [area, setArea] = useState('');
  const [point, setPoint] = useState<LatLng | null>(null);
  const [poc, setPoc] = useState('');
  const [days, setDays] = useState<string[]>([]);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  // The place already added by an earlier try whose later step failed, so trying again finishes it.
  const [made, setMade] = useState({ key: '', id: '' });
  const people = useLoad(() => (kind === 'site' ? rpc<Person[]>('place_people') : Promise.resolve([])), [kind], { cacheKey: false });
  const parents = kind === 'city' ? rows.filter((r) => r.kind === 'state')
    : kind === 'sector' ? rows.filter((r) => r.kind === 'city' && r.status === 'active')
    : kind === 'site' ? rows.filter((r) => (r.kind === 'city' || r.kind === 'sector') && r.status === 'active') : [];
  const label = (r: Row) => {
    const up = rows.find((x) => x.place_id === r.parent_id);
    return up ? `${r.name}, ${up.name}` : r.name;
  };
  return (
    <form className="form" onSubmit={async (e) => {
      e.preventDefault();
      const key = JSON.stringify([kind, parent, name.trim()]);
      let id = made.key === key ? made.id : '';
      const ok = await action.run(async () => {
        if (!id) {
          const r = await rpc<{ placeId: string }>('add_place', {
            p_kind: kind, p_parent_id: kind === 'state' ? null : parent, p_name: name,
            p_stage: kind === 'city' ? Number(stage) : null, p_area: kind === 'site' ? area || null : null
          });
          id = r.placeId;
          setMade({ key, id });
        }
        if (kind === 'site' && point) await rpc('set_site_location', { p_site_id: id, p_lat: point[0], p_lng: point[1] });
        if (kind === 'site' && (poc || days.length || from)) {
          await rpc('update_site', { p_site_id: id, p_area: area || null, p_poc_member_id: poc || null,
            p_drive_days: DAYS.map(([v]) => v).filter((v) => days.includes(v)), p_drive_from: from || null, p_drive_to: to || null, p_notes: null, p_language: null });
        }
      }, `${KINDS[kind]} added.`);
      if (ok) onDone(id);
    }}>
      <h2>Add a place</h2>
      <Field label="What">
        <select value={kind} onChange={(e) => { setKind(e.target.value); setParent(''); }}>
          {kinds.map((k) => <option key={k} value={k}>{KINDS[k]}</option>)}
        </select>
      </Field>
      {kind !== 'state' && (
        <Field label={kind === 'city' ? 'State' : kind === 'sector' ? 'City' : 'City or sector'}>
          <select value={parent} onChange={(e) => setParent(e.target.value)} required>
            <option value="">Choose…</option>
            {parents.map((r) => <option key={r.place_id} value={r.place_id}>{kind === 'site' ? `${KINDS[r.kind]}: ` : ''}{label(r)}</option>)}
          </select>
        </Field>
      )}
      <Field label="Name"><input type="text" value={name} onChange={(e) => setName(e.target.value)} minLength={2} maxLength={120} required /></Field>
      {kind === 'city' && (
        <Field label="Where it starts" hint="Cities where we already work start at Sustain, with no gates to pass.">
          <select value={stage} onChange={(e) => setStage(e.target.value)}>
            <option value="0">0 Signal: someone has asked</option>
            <option value="1">1 Scout: we are looking into it</option>
            <option value="4">4 Sustain: we already run drives there</option>
          </select>
        </Field>
      )}
      {kind === 'site' && (
        <Field label="Area or landmark" hint="Optional. Never the address of a child’s home.">
          <input type="text" value={area} onChange={(e) => setArea(e.target.value)} maxLength={160} />
        </Field>
      )}
      {kind === 'site' && <PinPicker start={null} onChange={setPoint} />}
      {kind === 'site' && (
        <Field label="Project Kitab POC" hint="Optional. An active member of Volunteer Management or an Expansions team. A site needs one to host drives.">
          <select value={poc} onChange={(e) => setPoc(e.target.value)}>
            <option value="">Not set</option>
            {(people.data ?? []).filter((m) => m.can_be_poc).map((m) => <option key={m.member_id} value={m.member_id}>{m.display_name}</option>)}
          </select>
        </Field>
      )}
      {kind === 'site' && (
        <>
          <fieldset className="place-days">
            <legend>Drive days</legend>
            {DAYS.map(([v, l]) => <label key={v} className="check"><input type="checkbox" checked={days.includes(v)}
              onChange={() => setDays(days.includes(v) ? days.filter((x) => x !== v) : [...days, v])} /> {l}</label>)}
          </fieldset>
          <div className="form-row">
            <Field label="From"><input type="time" value={from} onChange={(e) => setFrom(e.target.value)} required={!!to} /></Field>
            <Field label="To"><input type="time" value={to} onChange={(e) => setTo(e.target.value)} required={!!from} /></Field>
          </div>
        </>
      )}
      <button type="submit" className="btn btn-primary" disabled={action.busy}>Add {KINDS[kind].toLowerCase()}</button>
    </form>
  );
}

function PlaceRecord({ id, startEdit, rows, pins, onOpen, onChanged }: { id: string; startEdit: boolean; rows: Row[]; pins: Map<string, Pin>; onOpen: (id: string) => void; onChanged: () => void }) {
  const me = useProfile().member.memberId;
  const detail = useLoad(() => rpc<Detail>('place_detail', { p_place_id: id }), [id], { cacheKey: false });
  const action = useAction(async () => { await detail.reload(); onChanged(); });
  if (detail.error && !detail.data) return <ErrorState message={detail.error} onRetry={() => void detail.reload()} />;
  if (!detail.data) return <SkeletonList label="Loading the place" />;
  const d = detail.data;
  const p = d.place;
  return (
    <article className="place-record" aria-labelledby="place-title">
      <header className="partner-head">
        <h2 id="place-title">{p.name}</h2>
        <p className="subtle">{KINDS[p.kind]}{p.status !== 'active' ? ` · ${p.status}` : ''}{p.status_reason ? `: ${p.status_reason}` : ''}</p>
        {p.kind === 'city' && p.stage !== null && (
          <ol className="stage-track" aria-label={`Stage ${stageName(p.stage)}${p.paused ? ', paused' : ''}`}>
            {STAGES.map((s, i) => (
              <li key={s} className={i < p.stage! ? 'is-past' : i === p.stage ? 'is-now' : ''} aria-current={i === p.stage ? 'step' : undefined}>
                <span className="visually-hidden">{i} </span><span className="stage-label">{s}</span>
              </li>
            ))}
          </ol>
        )}
        {p.paused && <p className="notice">Paused{p.paused_reason ? `: ${p.paused_reason}` : ''}</p>}
        {p.gate && <p className="notice">Gate {p.gate} is with the Council (<Status value={p.gate_status} />).</p>}
      </header>
      <Notice notice={action.notice} />

      {p.kind === 'site' && <SiteFacts p={p} />}
      {p.kind === 'site' && p.poc_member_id === me && p.status === 'active' && <p><Link to="/drives">Plan a drive here from the Drives page</Link></p>}
      {p.kind === 'site' && <SiteLocation siteId={p.place_id} name={p.name} pin={pins.get(p.place_id)}
        canPin={p.can_edit || p.poc_member_id === me} action={action} />}
      {p.kind === 'site' && p.can_edit && <EditSite p={p} action={action} startOpen={startEdit} />}
      {p.kind === 'site' && p.can_set_partner && <SitePartner p={p} action={action} />}
      {p.kind === 'city' && <CityStage p={p} checklist={d.checklist} action={action} />}
      {p.kind === 'city' && d.checklist && <Checklist p={p} checklist={d.checklist} action={action} />}
      {(p.kind === 'city' || p.kind === 'sector') && (p.lead_name || p.can_set_lead || p.group_link) && <Lead p={p} action={action} />}

      {d.children.length > 0 && (
        <Section title={p.kind === 'state' ? 'Cities' : 'Sectors and sites'} count={d.children.length}>
          <ul className="partner-links">
            {d.children.map((c) => (
              <li key={c.place_id}><button type="button" className="place-link" onClick={() => onOpen(c.place_id)}>{c.name}</button>
                <span className="subtle"> · {KINDS[c.kind]}{c.area ? ` · ${c.area}` : ''}{c.status !== 'active' ? ` · ${c.status}` : ''}</span></li>
            ))}
          </ul>
        </Section>
      )}
      {d.drives && (
        <Section title="Drives here" count={d.drives.length}>
          {d.drives.length === 0 ? <p className="muted">No drives have named this site yet. Pick it when you plan a drive.</p> : (
            <ul className="partner-links">
              {d.drives.map((r) => (
                <li key={r.drive_id}>{r.title} · {formatDate(r.starts_at)} <Status value={r.status} />
                  <span className="subtle"> · {r.going} going{r.status === 'completed' ? ` · ${r.attended} came` : ''}</span></li>
              ))}
            </ul>
          )}
        </Section>
      )}
      {d.partners && (
        <Section title="Partners in this city" count={d.partners.length}>
          {d.partners.length === 0 ? <p className="muted">No partner names this city yet. Link one from the Partners page or a site.</p> : (
            <ul className="partner-links">
              {d.partners.map((x) => <li key={x.partner_id}>{x.name} <span className="subtle">· stage {x.stage}{x.closed ? ' · closed' : ''}</span></li>)}
            </ul>
          )}
        </Section>
      )}
      {(p.can_edit && p.kind !== 'city') && <SiteStatus p={p} action={action} />}
      {p.can_edit && p.kind !== 'state' && <Move key={p.place_id + p.parent_id} p={p} rows={rows} action={action} />}
      {p.can_edit && <Rename p={p} action={action} />}
      {d.events && d.events.length > 0 && (
        <Section title="History" count={d.events.length}>
          <ul className="partner-log">
            {d.events.map((e, n) => (
              <li key={n}>
                <span className="subtle">{formatDate(e.at)} · {e.by}</span>
                <span>{e.kind === 'stage' ? `Stage ${stageName(e.from_stage)} to ${stageName(e.to_stage)}` : humanize(e.kind)}{e.note ? `: ${e.note}` : ''}</span>
              </li>
            ))}
          </ul>
        </Section>
      )}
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

function SiteFacts({ p }: { p: Place }) {
  return (
    <Section title="The site">
      <dl className="partner-facts">
        <dt>Area</dt><dd>{p.area ?? '—'}</dd>
        <dt>Drive days</dt><dd>{when(p) || '—'}</dd>
        <dt>Project Kitab POC</dt><dd>{p.poc_name ?? 'Not set'}</dd>
        <dt>Language</dt><dd>{p.language ?? '—'}</dd>
        {p.partner_name !== null && <><dt>Partner</dt><dd>{p.partner_name ?? 'Not linked'}</dd></>}
        {p.coordinator && <><dt>Site coordinator</dt><dd>{p.coordinator.name}{[p.coordinator.phone, p.coordinator.email].filter(Boolean).length ? ` · ${[p.coordinator.phone, p.coordinator.email].filter(Boolean).join(' · ')}` : ''}</dd></>}
      </dl>
      {p.notes && <p className="muted">{p.notes}</p>}
      {!p.poc_member_id && <p className="subtle">This site can host drives once it has a POC.</p>}
    </Section>
  );
}

function EditSite({ p, action, startOpen }: { p: Place; action: Action; startOpen: boolean }) {
  const [open, setOpen] = useState(startOpen);
  const [f, setF] = useState({ area: p.area ?? '', poc: p.poc_member_id ?? '', days: p.drive_days ?? [], from: hhmm(p.drive_from),
    to: hhmm(p.drive_to), notes: p.notes ?? '', language: p.language ?? '' });
  const people = useLoad(() => (open ? rpc<Person[]>('place_people') : Promise.resolve([])), [open], { cacheKey: false });
  const pocs = (people.data ?? []).filter((m) => m.can_be_poc);
  const toggle = (day: string) => setF({ ...f, days: f.days.includes(day) ? f.days.filter((x) => x !== day) : [...f.days, day] });
  if (!open) return <button type="button" className="btn btn-secondary" onClick={() => setOpen(true)}>Edit the site</button>;
  return (
    <Section title="Edit the site">
      <form className="form" onSubmit={async (e) => {
        e.preventDefault();
        const ok = await action.run(() => rpc('update_site', {
          p_site_id: p.place_id, p_area: f.area || null, p_poc_member_id: f.poc || null,
          p_drive_days: DAYS.map(([v]) => v).filter((v) => f.days.includes(v)), p_drive_from: f.from || null, p_drive_to: f.to || null,
          p_notes: f.notes || null, p_language: f.language || null
        }), 'Site saved.');
        if (ok) setOpen(false);
      }}>
        <Field label="Area or landmark" hint="Never the address of a child’s home."><input type="text" value={f.area} onChange={(e) => setF({ ...f, area: e.target.value })} maxLength={160} /></Field>
        <Field label="Project Kitab POC" hint="An active member of Volunteer Management or an Expansions team.">
          <select value={f.poc} onChange={(e) => setF({ ...f, poc: e.target.value })}>
            <option value="">Not set</option>
            {pocs.map((m) => <option key={m.member_id} value={m.member_id}>{m.display_name}</option>)}
            {f.poc && !pocs.some((m) => m.member_id === f.poc) && <option value={f.poc}>{p.poc_name ?? f.poc}</option>}
          </select>
        </Field>
        <fieldset className="place-days">
          <legend>Drive days</legend>
          {DAYS.map(([v, l]) => <label key={v} className="check"><input type="checkbox" checked={f.days.includes(v)} onChange={() => toggle(v)} /> {l}</label>)}
        </fieldset>
        <div className="form-row">
          <Field label="From"><input type="time" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} required={!!f.to} /></Field>
          <Field label="To"><input type="time" value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} required={!!f.from} /></Field>
          <Field label="Language of instruction"><input type="text" value={f.language} onChange={(e) => setF({ ...f, language: e.target.value })} maxLength={80} /></Field>
        </div>
        <Field label="Travel and safety notes"><textarea rows={3} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} maxLength={1000} /></Field>
        <div className="actions">
          <button type="submit" className="btn btn-secondary" disabled={action.busy}>Save site</button>
          <button type="button" className="btn btn-text" onClick={() => setOpen(false)}>Cancel</button>
        </div>
      </form>
    </Section>
  );
}

type PartnerOption = { partner_id: string; name: string; city: string; closed: boolean };
type PartnerContacts = { contacts: { contact_id: string; name: string; is_site_coordinator: boolean }[] | null };

function SitePartner({ p, action }: { p: Place; action: Action }) {
  const [open, setOpen] = useState(false);
  const [partner, setPartner] = useState(p.partner_id ?? '');
  const [contact, setContact] = useState(p.coordinator?.contact_id ?? '');
  const partners = useLoad(() => (open ? rpc<PartnerOption[]>('partner_board') : Promise.resolve([])), [open], { cacheKey: false });
  const contacts = useLoad(() => (open && partner ? rpc<PartnerContacts>('partner_detail', { p_partner_id: partner }) : Promise.resolve({ contacts: [] })),
    [open, partner], { cacheKey: false });
  const list = contacts.data?.contacts;
  if (!open) return <button type="button" className="btn btn-text" onClick={() => setOpen(true)}>{p.partner_id ? 'Change the partner or coordinator' : 'Link the partner and coordinator'}</button>;
  return (
    <Section title="Partner and site coordinator">
      <form className="form" onSubmit={async (e) => {
        e.preventDefault();
        if (await action.run(() => rpc('set_site_partner', { p_site_id: p.place_id, p_partner_id: partner || null, p_coordinator_contact_id: contact || null }),
          'Partner saved.')) setOpen(false);
      }}>
        <Field label="Partner">
          <select value={partner} onChange={(e) => { setPartner(e.target.value); setContact(''); }}>
            <option value="">None</option>
            {(partners.data ?? []).filter((x) => !x.closed).map((x) => <option key={x.partner_id} value={x.partner_id}>{x.name}, {x.city}</option>)}
          </select>
        </Field>
        {partner && (
          list === null
            ? <p className="muted">Only the partner’s owner or a head can see its contacts and pick the coordinator.</p>
            : <Field label="Site coordinator" hint="From the partner’s contacts. Add them on the Partners page first.">
                <select value={contact} onChange={(e) => setContact(e.target.value)}>
                  <option value="">Not set</option>
                  {(list ?? []).map((c) => <option key={c.contact_id} value={c.contact_id}>{c.name}{c.is_site_coordinator ? ' (site coordinator)' : ''}</option>)}
                </select>
              </Field>
        )}
        <div className="actions">
          <button type="submit" className="btn btn-secondary" disabled={action.busy}>Save</button>
          <button type="button" className="btn btn-text" onClick={() => setOpen(false)}>Cancel</button>
        </div>
      </form>
    </Section>
  );
}

function CityStage({ p, checklist, action }: { p: Place; checklist: Detail['checklist']; action: Action }) {
  const [mode, setMode] = useState<'' | 'back' | 'gate' | 'pause' | 'restart' | 'checkin'>('');
  const [note, setNote] = useState('');
  const [restartAt, setRestartAt] = useState('1');
  const stage = p.stage ?? 0;
  const done = () => { setMode(''); setNote(''); };
  const due = p.checkin_due && p.checkin_due <= shiftDays(new Date().toISOString().slice(0, 10), 14);
  if (!p.can_edit) {
    return p.stage !== null && p.stage >= 4
      ? <p className="muted">At {STAGES[stage]} since {formatDate(p.sustained_on)}. {p.checkins_done} of 3 check-ins logged.</p>
      : null;
  }
  const setupDone = checklist ? checklist.setup.every((c) => c.done) : false;
  const scoutDone = checklist ? checklist.scout.every((c) => c.done) : false;
  return (
    <Section title="Stage">
      {p.paused ? (
        <div className="actions"><button type="button" className="btn btn-secondary" onClick={() => setMode('restart')}>Restart the city</button></div>
      ) : (
        <>
          <div className="actions">
            {!p.gate && stage === 0 && <StageButton p={p} to={1} action={action} />}
            {!p.gate && stage === 2 && <StageButton p={p} to={3} action={action} disabled={!setupDone} />}
            {!p.gate && stage === 4 && <StageButton p={p} to={5} action={action} />}
            {!p.gate && (stage === 1 || stage === 3) && (
              <button type="button" className="btn btn-primary" onClick={() => setMode('gate')}
                disabled={stage === 1 && (!scoutDone || p.launch_room < 1)}>Send Gate {stage === 1 ? 'A' : 'B'} to the Council</button>
            )}
            {!p.gate && stage > 0 && <button type="button" className="btn btn-text" onClick={() => setMode('back')}>Move back a stage</button>}
            {stage < 4 && !p.gate && <button type="button" className="btn btn-text" onClick={() => setMode('pause')}>Pause</button>}
            {stage >= 4 && due && <button type="button" className="btn btn-secondary" onClick={() => setMode('checkin')}>Log the check-in</button>}
          </div>
          {stage === 2 && !setupDone && <p className="muted">To start the Pilot: finish the Set up checklist below.</p>}
          {stage === 1 && !scoutDone && <p className="muted">To send Gate A: finish the Scout checklist below.</p>}
          {stage === 1 && scoutDone && p.launch_room < 1 && <p className="muted">Two cities are already in Set up or Pilot. One must move on or pause before Gate A.</p>}
          {stage === 3 && <p className="muted">Gate B goes to the Council with the pilot evidence below, met or not.</p>}
          {stage >= 4 && <p className="muted">At {STAGES[stage]} since {formatDate(p.sustained_on)}. {p.checkins_done} of 3 check-ins logged{p.checkin_due ? `; next due ${formatDate(p.checkin_due)}` : ''}.</p>}
        </>
      )}
      {mode === 'back' && (
        <form className="form" onSubmit={async (e) => {
          e.preventDefault();
          if (await action.run(() => rpc('move_city_stage', { p_city_id: p.place_id, p_to_stage: stage - 1, p_note: note }), `Moved back to ${STAGES[stage - 1]}.`)) done();
        }}>
          <Field label="Why it is moving back"><input type="text" value={note} onChange={(e) => setNote(e.target.value)} minLength={4} maxLength={300} required /></Field>
          <button type="submit" className="btn btn-secondary" disabled={action.busy}>Move back to {STAGES[stage - 1]}</button>
        </form>
      )}
      {mode === 'gate' && (
        <form className="form" onSubmit={async (e) => {
          e.preventDefault();
          if (await action.run(() => rpc('send_city_gate', { p_city_id: p.place_id, p_summary: note }), 'Sent to the Council.')) done();
        }}>
          <Field label="For the Council: the case, in a few lines" hint="The checklist goes with it.">
            <textarea rows={4} value={note} onChange={(e) => setNote(e.target.value)} minLength={20} maxLength={2000} required />
          </Field>
          <button type="submit" className="btn btn-primary" disabled={action.busy}>Send to the Council</button>
        </form>
      )}
      {mode === 'pause' && (
        <form className="form" onSubmit={async (e) => {
          e.preventDefault();
          if (await action.run(() => rpc('pause_city', { p_city_id: p.place_id, p_reason: note }), 'City paused.')) done();
        }}>
          <Field label="Why pause it"><input type="text" value={note} onChange={(e) => setNote(e.target.value)} minLength={4} maxLength={300} required /></Field>
          <button type="submit" className="btn btn-secondary" disabled={action.busy}>Pause the city</button>
        </form>
      )}
      {mode === 'restart' && (
        <form className="form" onSubmit={async (e) => {
          e.preventDefault();
          if (await action.run(() => rpc('restart_city', { p_city_id: p.place_id, p_stage: Number(restartAt), p_note: note }), 'City restarted.')) done();
        }}>
          <Field label="Restart at">
            <select value={restartAt} onChange={(e) => setRestartAt(e.target.value)}>
              <option value="0">0 Signal</option>
              <option value="1">1 Scout</option>
            </select>
          </Field>
          <Field label="Why restart it"><input type="text" value={note} onChange={(e) => setNote(e.target.value)} minLength={4} maxLength={300} required /></Field>
          <button type="submit" className="btn btn-secondary" disabled={action.busy}>Restart</button>
        </form>
      )}
      {mode === 'checkin' && (
        <form className="form" onSubmit={async (e) => {
          e.preventDefault();
          if (await action.run(() => rpc('log_city_checkin', { p_city_id: p.place_id, p_note: note }), 'Check-in logged.')) done();
        }}>
          <Field label="How the city is doing"><textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} minLength={4} maxLength={500} required /></Field>
          <button type="submit" className="btn btn-secondary" disabled={action.busy}>Log check-in</button>
        </form>
      )}
    </Section>
  );
}

function StageButton({ p, to, action, disabled }: { p: Place; to: number; action: Action; disabled?: boolean }) {
  return (
    <button type="button" className="btn btn-primary" disabled={action.busy || disabled}
      onClick={() => void action.run(() => rpc('move_city_stage', { p_city_id: p.place_id, p_to_stage: to, p_note: null }), `Moved to ${STAGES[to]}.`)}>
      Move to {STAGES[to]}
    </button>
  );
}

function shiftDays(iso: string, n: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

function Checklist({ p, checklist, action }: { p: Place; checklist: NonNullable<Detail['checklist']>; action: Action }) {
  const stage = p.stage ?? 0;
  const groups = CHECK_GROUPS.filter((g) => stage >= 4 ? false : g.stage <= Math.max(stage, 1));
  if (groups.length === 0) return null;
  const tick = p.can_tick && !p.paused && stage < 4;
  return (
    <>
      {groups.map((g) => (
        <Section key={g.key} title={g.title}>
          <ul className="launch-list">
            {checklist[g.key].map((c) => (
              <li key={c.key} className={c.done ? 'is-done' : ''}>
                <span>{CHECKS[c.key] ?? humanize(c.key)}{checkValue(c)}{c.note ? <span className="subtle"> · {c.note}</span> : null}</span>
                {c.auto || !tick || g.stage !== stage ? <span className="subtle">{c.done ? 'Done' : 'Not yet'}{c.auto ? ' · from records' : ''}</span> : (
                  <select aria-label={CHECKS[c.key]} value={c.done ? (c.key === 'social' && c.value === 'not_announcing' ? 'not_announcing' : 'done') : ''} disabled={action.busy}
                    onChange={(e) => void action.run(() => rpc('tick_city_check', { p_city_id: p.place_id, p_item: c.key, p_value: e.target.value || null, p_note: c.note ?? null }), 'Checklist saved.')}>
                    <option value="">Not yet</option>
                    <option value="done">Done</option>
                    {c.key === 'social' && <option value="not_announcing">Not announcing</option>}
                  </select>
                )}
              </li>
            ))}
          </ul>
        </Section>
      ))}
    </>
  );
}

function checkValue(c: Check): string {
  if (c.value === null || c.value === undefined || c.key === 'social') return '';
  if (c.key === 'turnout' || c.key === 'returned') return ` (${c.value}%)`;
  if (c.key === 'no_safety_issue') return Number(c.value) > 0 ? ` (${c.value} open)` : '';
  return ` (${c.value})`;
}

function Lead({ p, action }: { p: Place; action: Action }) {
  const [open, setOpen] = useState(false);
  const [who, setWho] = useState(p.lead_member_id ?? '');
  const [link, setLink] = useState(p.group_link ?? '');
  const people = useLoad(() => (open ? rpc<Person[]>('place_people') : Promise.resolve([])), [open], { cacheKey: false });
  const title = p.kind === 'city' ? 'City Lead' : 'Sector Lead';
  return (
    <Section title={title}>
      <p>{p.lead_name ?? 'Not set'}{p.kind === 'sector' && p.group_link && <> · <a href={p.group_link} target="_blank" rel="noreferrer">volunteer group</a></>}</p>
      {p.can_set_lead && !open && <button type="button" className="btn btn-text" onClick={() => setOpen(true)}>Set the {title}</button>}
      {p.can_set_lead && open && (
        <form className="form" onSubmit={async (e) => {
          e.preventDefault();
          if (await action.run(() => rpc('set_place_lead', { p_place_id: p.place_id, p_member_id: who || null, p_group_link: p.kind === 'sector' ? link || null : null }),
            `${title} saved.`)) setOpen(false);
        }}>
          <Field label={title}>
            <select value={who} onChange={(e) => setWho(e.target.value)}>
              <option value="">Not set</option>
              {(people.data ?? []).map((m) => <option key={m.member_id} value={m.member_id}>{m.display_name}</option>)}
            </select>
          </Field>
          {p.kind === 'sector' && (
            <Field label="Volunteer group link" hint="Optional. The sector’s one volunteer group."><input type="url" value={link} onChange={(e) => setLink(e.target.value)} /></Field>
          )}
          <div className="actions">
            <button type="submit" className="btn btn-secondary" disabled={action.busy}>Save</button>
            <button type="button" className="btn btn-text" onClick={() => setOpen(false)}>Cancel</button>
          </div>
        </form>
      )}
    </Section>
  );
}

function SiteStatus({ p, action }: { p: Place; action: Action }) {
  const [to, setTo] = useState('');
  const [reason, setReason] = useState('');
  if (p.kind !== 'site') return null;
  const options = ['active', 'paused', 'closed'].filter((s) => s !== p.status);
  return (
    <Section title="Status">
      <form className="form form-row" onSubmit={async (e) => {
        e.preventDefault();
        if (await action.run(() => rpc('set_site_status', { p_site_id: p.place_id, p_status: to, p_reason: to === 'active' ? null : reason }), 'Status saved.')) {
          setTo(''); setReason('');
        }
      }}>
        <Field label="Change to">
          <select value={to} onChange={(e) => setTo(e.target.value)} required>
            <option value="">Choose…</option>
            {options.map((s) => <option key={s} value={s}>{s === 'active' ? 'Active' : s === 'paused' ? 'Paused' : 'Closed'}</option>)}
          </select>
        </Field>
        {to && to !== 'active' && <Field label="Why"><input type="text" value={reason} onChange={(e) => setReason(e.target.value)} minLength={4} maxLength={300} required /></Field>}
        <button type="submit" className="btn btn-secondary" disabled={action.busy || !to}>Save</button>
      </form>
    </Section>
  );
}

function Move({ p, rows, action }: { p: Place; rows: Row[]; action: Action }) {
  const [open, setOpen] = useState(false);
  const [to, setTo] = useState(p.parent_id ?? '');
  const word = p.kind === 'city' ? 'state' : p.kind === 'sector' ? 'city' : 'city or sector';
  const label = (r: Row) => {
    const up = rows.find((x) => x.place_id === r.parent_id);
    return up ? `${r.name}, ${up.name}` : r.name;
  };
  const choices = rows.filter((r) => r.status === 'active' && (p.kind === 'city' ? r.kind === 'state'
    : p.kind === 'sector' ? r.kind === 'city' : r.kind === 'city' || r.kind === 'sector'));
  if (!open) return <button type="button" className="btn btn-text" onClick={() => setOpen(true)}>Change {word}</button>;
  return (
    <form className="form" onSubmit={async (e) => {
      e.preventDefault();
      if (await action.run(() => rpc('move_place', { p_place_id: p.place_id, p_parent_id: to }), 'Moved.')) setOpen(false);
    }}>
      <Field label={`New ${word}`}>
        <select value={to} onChange={(e) => setTo(e.target.value)} required>
          {choices.map((r) => <option key={r.place_id} value={r.place_id}>{label(r)}</option>)}
        </select>
      </Field>
      <div className="actions">
        <button type="submit" className="btn btn-secondary" disabled={action.busy || to === p.parent_id}>Move</button>
        <button type="button" className="btn btn-text" onClick={() => setOpen(false)}>Cancel</button>
      </div>
    </form>
  );
}

function Rename({ p, action }: { p: Place; action: Action }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(p.name);
  if (!open) return <button type="button" className="btn btn-text" onClick={() => setOpen(true)}>Rename</button>;
  return (
    <form className="form form-row" onSubmit={async (e) => {
      e.preventDefault();
      if (await action.run(() => rpc('rename_place', { p_place_id: p.place_id, p_name: name }), 'Renamed.')) setOpen(false);
    }}>
      <Field label="Name"><input type="text" value={name} onChange={(e) => setName(e.target.value)} minLength={2} maxLength={120} required /></Field>
      <button type="submit" className="btn btn-secondary" disabled={action.busy}>Save</button>
      <button type="button" className="btn btn-text" onClick={() => setOpen(false)}>Cancel</button>
    </form>
  );
}

