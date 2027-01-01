import { useState, type ReactNode } from 'react';
import { supabase } from '../lib/supabase';
import { useProfile, useSession } from '../lib/session';
import { useIsVolunteeringReviewer } from '../lib/access';
import { formatDate, humanize, rows, rpc, useAction, useLoad } from '../lib/data';
import { formatDateTime } from '../lib/labels';
import { departmentName, useDepartments } from '../lib/useDepartments';
import { DataTable, Field, Notice, PageHeader, PageTabs, Status, useTab } from '../components/Ui';
import { ContributionPage } from './Contribution';
import { LeaderboardPage } from './Leaderboard';
import { EmptyState, ErrorState } from '../components/States';
import { PageSkeleton } from '../components/Skeleton';
import { VolunteeringHRPanel } from './VolunteeringHR';
import { Drawer } from '../components/Drawer';
import { DriveLink } from '../components/DriveLink';
import { CERTIFICATES_ON } from '../lib/certificate';

export type Config = {
  programme_launch_at: string; rule_version: string; legacy_window_open: boolean; legacy_window_start: string | null;
  legacy_window_end: string | null; legacy_window_notice: string; holiday_dates: string[];
};
type Ledger = {
  total_approved_hours: number; live_approved_hours: number; legacy_credited_hours: number; submitted_entries: number;
  approved_entries: number; highest_milestone_level: number; programme_status: string;
};
export type Entry = {
  entry_id: string; member_id: string; department_id: string; activity_label: string; activity_date: string;
  calculated_hours: number; max_awarded_hours: number; approved_hours: number; status: string; review_route: string;
  late_band: string; review_due_at: string; output_description: string; evidence_url: string | null;
  requires_output: boolean; review_note: string | null; submitted_at: string; pre_approval_reference: string | null;
};
type Milestone = { level: number; hours: number; title: string; signer: string; meaning: string };
type FieldDef = { name: string; label: string; type: 'number' | 'checkbox' | 'text'; min?: number; max?: number; step?: number; minLength?: number; maxLength?: number };
type Activity = {
  rule_group: string; activity_id: string; label: string; credit_text: string; fields: FieldDef[]; requires_output: boolean;
  requires_pre_approval: boolean; note: string; sort_order: number;
};
type MyDept = { department_id: string; name: string; rule_group: string | null };
type Claim = { estimated_hours: number; credited_hours_on_approval: number; status: string; submitted_at: string; review_note: string | null };
type Cert = { request_id: string; level: number; certificate_title: string; required_signatory: string; status: string; requested_at: string; dispatch_due_at: string; dispatched_at: string | null; signatory_name: string | null; hr_note: string | null };
type MilestoneEvent = { level: number; announcement_text: string; created_at: string; member_id: string };
type Action = ReturnType<typeof useAction>;

const ENTRY_COLUMNS = 'entry_id, member_id, department_id, activity_label, activity_date, calculated_hours, max_awarded_hours, approved_hours, status, review_route, late_band, review_due_at, output_description, evidence_url, requires_output, review_note, submitted_at, pre_approval_reference';
const hours = (n: number | null | undefined) => `${Number(n ?? 0).toFixed(2).replace(/\.?0+$/, '')} h`;

/** Hours (logging, milestones, certificates) and My record (it was My contribution until 12 Dec 2026). */
export function VolunteeringPage() {
  const { can } = useSession();
  const reviewer = useIsVolunteeringReviewer();
  const hours = can('volunteer.hours.read.self') || reviewer;
  const tabs = [...(hours ? [{ value: 'hours', label: 'Hours' }] : []), { value: 'record', label: 'My record' }, { value: 'board', label: 'Leaderboard' }];
  const switcher = <PageTabs tabs={tabs} />;
  const tab = useTab(tabs);
  if (tab === 'board') return <LeaderboardPage tabs={switcher} />;
  return tab === 'record' ? <ContributionPage tabs={switcher} /> : <Hours tabs={switcher} />;
}

function Hours({ tabs }: { tabs: ReactNode }) {
  const profile = useProfile();
  const { can } = useSession();
  const reviewer = useIsVolunteeringReviewer();
  const self = can('volunteer.hours.read.self');
  const canSubmit = self && can('volunteer.hours.submit.self');
  const { byId } = useDepartments();
  const me = profile.member.memberId;
  const { data, error, loading, reload } = useLoad(async () => {
    const [config, ledger, entries, milestones, events, activities, myDepts, claims, certs] = await Promise.all([
      rows<Config>(supabase.from('volunteering_config').select('*')),
      rows<Ledger>(supabase.from('volunteering_ledgers').select('*').eq('member_id', me)),
      rows<Entry>(supabase.from('volunteering_entries').select(ENTRY_COLUMNS).order('submitted_at', { ascending: false }).range(0, 299)),
      rows<Milestone>(supabase.from('volunteering_milestones').select('level, hours, title, signer, meaning').order('level')),
      rows<MilestoneEvent>(supabase.from('volunteering_milestone_events').select('level, announcement_text, created_at, member_id').order('created_at', { ascending: false }).range(0, 49)),
      rows<Activity>(supabase.from('volunteering_activities').select('rule_group, activity_id, label, credit_text, fields, requires_output, requires_pre_approval, note, sort_order').order('sort_order')),
      self ? rpc<MyDept[]>('my_volunteering_departments') : Promise.resolve([] as MyDept[]),
      self ? rows<Claim>(supabase.from('volunteering_legacy_claims').select('estimated_hours, credited_hours_on_approval, status, submitted_at, review_note').eq('member_id', me)) : Promise.resolve([] as Claim[]),
      self ? rows<Cert>(supabase.from('volunteering_certificate_requests').select('request_id, level, certificate_title, required_signatory, status, requested_at, dispatch_due_at, dispatched_at, signatory_name, hr_note').eq('member_id', me).order('requested_at', { ascending: false })) : Promise.resolve([] as Cert[])
    ]);
    return { config: config[0] ?? null, ledger: ledger[0] ?? null, entries, milestones, events, activities, myDepts: myDepts ?? [], claim: claims[0] ?? null, certs };
  }, [me, self]);
  const action = useAction(reload);
  const [logging, setLogging] = useState(() => new URLSearchParams(window.location.search).has('new'));

  if (error && !data) return <div className="page box two-up"><ErrorState message={error} onRetry={() => void reload()} /></div>;
  if (loading && !data) return <PageSkeleton label="Loading volunteering" />;
  const d = data!;
  const L = d.ledger;
  const removed = L?.programme_status === 'removed';
  const mine = d.entries.filter((e) => e.member_id === me);
  const queue = d.entries.filter((e) => e.member_id !== me && e.status === 'pending_review');
  const myEvents = d.events.filter((e) => e.member_id === me);
  const reached = new Set(myEvents.map((e) => e.level));
  const highest = Math.max(0, ...myEvents.map((e) => e.level));
  const today = new Date().toISOString().slice(0, 10);
  const myPending = mine.filter((e) => e.status === 'pending_review').length;
  const canLog = canSubmit && !!d.config && !removed;
  const next = d.milestones.find((m) => !reached.has(m.level));
  const windowOpen = !!d.config?.legacy_window_open && !!d.config.legacy_window_start && !!d.config.legacy_window_end
    && today >= d.config.legacy_window_start && today <= d.config.legacy_window_end;

  return (
    <div className="page box two-up">
      <PageHeader title="Volunteering"
        lead="Log your volunteering, see your verified hours and milestones, and request your certificates."
        action={canLog ? <button type="button" className="btn btn-primary" onClick={() => setLogging(true)}>Log volunteering</button> : undefined} />
      {tabs}
      {!logging && <Notice notice={action.notice} />}
      {logging && canLog && (
        <Drawer label="Log volunteering" onClose={() => setLogging(false)}>
          <button type="button" className="btn btn-secondary drawer-close" onClick={() => setLogging(false)}>Close<span className="visually-hidden"> the form</span></button>
          <Notice notice={action.notice} />
          <SubmitForm d={d} action={action} onDone={() => setLogging(false)} />
        </Drawer>
      )}
      {!d.config && <p className="notice notice-info">The programme hasn’t been launched yet. HR launches it from the panel below; submissions open after that.</p>}
      {removed && <p className="notice notice-error">You are no longer part of the Volunteering Hours Programme. Your portal membership is unchanged. Contact HR with any questions.</p>}

      {self && (
        <section className="stats" aria-label="Summary">
          <div className="stat">
            <span className="stat-label">Verified hours</span>
            <span className="stat-n">{hours(L?.total_approved_hours)}</span>
            <span className="stat-hint">Live {hours(L?.live_approved_hours)} · legacy {hours(L?.legacy_credited_hours)}</span>
          </div>
          <div className="stat">
            <span className="stat-label">Milestone</span>
            <span className="stat-n">{highest ? `Level ${highest}` : 'None yet'}</span>
            <span className="stat-hint">{next ? `Next: ${next.title} at ${next.hours} h` : 'Every level reached'}</span>
          </div>
          <div className="stat">
            <span className="stat-label">Entries approved</span>
            <span className="stat-n">{L?.approved_entries ?? 0}</span>
            <span className="stat-hint">of {L?.submitted_entries ?? 0} submitted</span>
          </div>
          {reviewer ? (
            <div className={`stat${queue.length ? ' is-alert' : ''}`}>
              <span className="stat-label">To review</span>
              <span className="stat-n">{queue.length}</span>
              <span className="stat-hint">{queue.length ? 'Entries waiting for you' : 'Nothing waiting'}</span>
            </div>
          ) : (
            <div className="stat">
              <span className="stat-label">Waiting for review</span>
              <span className="stat-n">{myPending}</span>
              <span className="stat-hint">Reviewers have 5 working days</span>
            </div>
          )}
        </section>
      )}

      {self && (
        <section className="card" aria-labelledby="mine-heading">
          <h2 id="mine-heading">My entries</h2>
          <DataTable caption="My volunteering entries" headers={['Activity', 'Department', 'Done', 'Hours', 'Status', 'Note']} empty="No entries yet."
            rows={mine.map((e) => [e.activity_label, departmentName(byId, e.department_id), formatDate(e.activity_date),
              e.status === 'pending_review' ? `${hours(e.calculated_hours)} claimed${e.max_awarded_hours < e.calculated_hours ? ` (max ${hours(e.max_awarded_hours)})` : ''}` : hours(e.approved_hours),
              <Status value={e.status} />, e.review_note ?? (e.status === 'pending_review' ? `Review due ${formatDate(e.review_due_at)}` : '')])} />
        </section>
      )}

      {self && (
        <section className="card" aria-labelledby="milestones-heading">
          <h2 id="milestones-heading">Milestones and certificates</h2>
          <p className="muted">Levels 1–3 count live and legacy hours; levels 4–5 need live hours. Milestones never expire.</p>
          <ul className="item-list">
            {d.milestones.map((m) => {
              const got = reached.has(m.level);
              return (
                <li key={m.level} className="item">
                  <div className="item-head"><h3>Level {m.level} · {m.title}</h3><span className="muted">{m.hours} h</span>{got && <Status value="completed" />}</div>
                  <p className="muted">{m.meaning} Signed by {m.signer}.</p>
                  {got && canSubmit && !removed && (
                    <div className="actions"><button type="button" className="btn btn-secondary" disabled={action.busy}
                      onClick={() => void action.run(() => rpc('request_volunteering_certificate', { p_level: m.level }), CERTIFICATES_ON ? `Requested your ${m.title}. HR has 7 working days to dispatch it.` : `Requested your ${m.title}. HR will send it once the new certificates are ready.`)}>
                      Request certificate<span className="visually-hidden">: level {m.level}</span></button></div>
                  )}
                </li>
              );
            })}
          </ul>
          {d.certs.length > 0 && (
            <DataTable caption="My certificate requests" headers={['Certificate', 'Requested', 'Status', 'Due / dispatched', 'Note']} empty=""
              rows={d.certs.map((c) => [c.certificate_title, formatDate(c.requested_at), <Status value={c.status} />,
                c.dispatched_at ? `Sent ${formatDate(c.dispatched_at)}${c.signatory_name ? ` · signed by ${c.signatory_name}` : ''}` : `Due ${formatDate(c.dispatch_due_at)}`, c.hr_note ?? ''])} />
          )}
        </section>
      )}

      {self && (d.claim || windowOpen) && <LegacyClaim claim={d.claim} config={d.config!} windowOpen={windowOpen} canSubmit={canSubmit && !removed} action={action} />}

      {reviewer && (
        <section className="card" aria-labelledby="queue-heading">
          <h2 id="queue-heading">Waiting for your review ({queue.length})</h2>
          {queue.length === 0 ? <EmptyState title="Nothing to review">Entries routed to you will appear here.</EmptyState> : (
            <ul className="item-list">
              {queue.map((e) => <ReviewItem key={e.entry_id} e={e} deptName={departmentName(byId, e.department_id)} action={action} />)}
            </ul>
          )}
        </section>
      )}

      {d.events.length > 0 && (
        <section className="card" aria-labelledby="events-heading">
          <h2 id="events-heading">Recent recognition</h2>
          <ul className="plain-list">{d.events.slice(0, 10).map((e, i) => <li key={i}>{e.announcement_text} <span className="muted">· {formatDate(e.created_at)}</span></li>)}</ul>
        </section>
      )}

      {can('hr.volunteering.read') && <VolunteeringHRPanel config={d.config} entries={d.entries} reloadPage={reload} />}
    </div>
  );
}

type PageData = { config: Config | null; activities: Activity[]; myDepts: MyDept[] };

function SubmitForm({ d, action, onDone }: { d: PageData; action: Action; onDone: () => void }) {
  const usable = d.myDepts.filter((x) => x.rule_group);
  const [deptId, setDeptId] = useState(usable[0]?.department_id ?? '');
  const dept = usable.find((x) => x.department_id === deptId) ?? usable[0];
  const acts = d.activities.filter((a) => a.rule_group === dept?.rule_group);
  const [activityId, setActivityId] = useState('');
  const activity = acts.find((a) => a.activity_id === activityId) ?? acts[0];
  const [values, setValues] = useState<Record<string, string | boolean>>({});
  const [completedAt, setCompletedAt] = useState('');
  const [output, setOutput] = useState('');
  const [url, setUrl] = useState('');
  const [pre, setPre] = useState('');
  const showPre = activity?.requires_pre_approval && !activity.fields.some((f) => f.name === 'preApprovalReference');
  const blocked = d.myDepts.filter((x) => !x.rule_group);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const payload: Record<string, unknown> = {};
    for (const f of activity.fields) {
      const v = values[f.name];
      if (f.type === 'checkbox') payload[f.name] = v === true;
      else if (f.type === 'number') { if (v !== undefined && v !== '') payload[f.name] = Number(v); }
      else if (v !== undefined) payload[f.name] = v;
    }
    const ok = await action.run(async () => {
      const r = await rpc<{ calculatedHours: number; lateBand: string; maxAwardedHours: number }>('submit_volunteering_entry', {
        p_department_id: dept.department_id, p_activity_id: activity.activity_id,
        p_activity_completed_at: completedAt ? new Date(completedAt).toISOString() : null, p_values: payload,
        p_output_description: output, p_evidence_url: url || null, p_pre_approval_reference: pre || null });
      return r;
    }, 'Submitted for review. Your reviewer has 5 working days.');
    if (ok) onDone();
  }

  if (usable.length === 0) {
    return (
      <>
        <h2 id="log-heading">Log volunteering</h2>
        <p className="muted">None of your departments has a published credit schedule yet. Contact HR before logging hours.</p>
      </>
    );
  }
  return (
    <>
      <h2 id="log-heading">Log volunteering</h2>
      <p className="muted">Log within 48 hours of finishing. Entries more than 7 days late can earn at most 80% of the credit.</p>
      <form className="form" onSubmit={(e) => void submit(e)}>
        <div className="form-row">
          <Field label="Department">
            <select value={dept.department_id} onChange={(e) => { setDeptId(e.target.value); setActivityId(''); setValues({}); }}>
              {usable.map((x) => <option key={x.department_id} value={x.department_id}>{x.name}</option>)}
            </select>
          </Field>
          <Field label="Activity">
            <select value={activity?.activity_id ?? ''} onChange={(e) => { setActivityId(e.target.value); setValues({}); }}>
              {acts.map((a) => <option key={a.activity_id} value={a.activity_id}>{a.label}</option>)}
            </select>
          </Field>
        </div>
        {activity && <p className="quote"><strong>Credit:</strong> {activity.credit_text}{activity.note ? ` · ${activity.note}` : ''}{activity.requires_output ? ' · A tangible output is required.' : ''}</p>}
        {activity?.fields.map((f) => f.type === 'checkbox' ? (
          <label key={f.name} className="check-row"><input type="checkbox" checked={values[f.name] === true}
            onChange={(e) => setValues({ ...values, [f.name]: e.target.checked })} /><span>{f.label}</span></label>
        ) : (
          <Field key={f.name} label={f.label}>
            <input type={f.type === 'number' ? 'number' : 'text'} min={f.min} max={f.max} step={f.step} minLength={f.minLength} maxLength={f.maxLength} required
              value={String(values[f.name] ?? '')} onChange={(e) => setValues({ ...values, [f.name]: e.target.value })} />
          </Field>
        ))}
        {showPre && <Field label="Manager-approved scope or reference" hint="Agreed before you started."><input type="text" value={pre} onChange={(e) => setPre(e.target.value)} maxLength={160} required /></Field>}
        <Field label="When did you finish?"><input type="datetime-local" value={completedAt} onChange={(e) => setCompletedAt(e.target.value)} required /></Field>
        <Field label="What did you produce or do?" hint="10+ characters. Your reviewer checks this."><textarea value={output} onChange={(e) => setOutput(e.target.value)} rows={3} minLength={10} maxLength={1200} required /></Field>
        <Field label="Evidence link (optional)" hint="Must start with https://"><input type="url" value={url} onChange={(e) => setUrl(e.target.value)} maxLength={600} /></Field>
        <button type="submit" className="btn btn-primary" disabled={action.busy || !activity}>Submit for review</button>
      </form>
      {blocked.length > 0 && <p className="muted">No credit schedule yet for: {blocked.map((x) => x.name).join(', ')}.</p>}
    </>
  );
}

function LegacyClaim({ claim, config, windowOpen, canSubmit, action }: { claim: Claim | null; config: Config; windowOpen: boolean; canSubmit: boolean; action: Action }) {
  const [estimate, setEstimate] = useState('');
  const [explanation, setExplanation] = useState('');
  const [url, setUrl] = useState('');
  return (
    <section className="card" aria-labelledby="legacy-heading">
      <h2 id="legacy-heading">Hours from before the portal (legacy)</h2>
      {claim ? (
        <>
          <p>You estimated {hours(claim.estimated_hours)}; if approved, {hours(claim.credited_hours_on_approval)} count (75%, at most 60 h; levels 1–3 only).</p>
          <p><Status value={claim.status} /> <span className="muted">submitted {formatDate(claim.submitted_at)}</span></p>
          {claim.review_note && <p className="quote"><strong>HR note:</strong> {claim.review_note}</p>}
        </>
      ) : windowOpen && canSubmit ? (
        <form className="form" onSubmit={(e) => { e.preventDefault(); void action.run(() => rpc('submit_legacy_volunteering_claim',
          { p_estimated_hours: Number(estimate), p_explanation: explanation, p_evidence_url: url || null }), 'Legacy claim sent to HR.'); }}>
          <p className="muted">{config.legacy_window_notice} Window: {formatDate(config.legacy_window_start)} to {formatDate(config.legacy_window_end)}. One claim per member.</p>
          <Field label="Estimated hours"><input type="number" min={0.5} max={10000} step={0.5} value={estimate} onChange={(e) => setEstimate(e.target.value)} required /></Field>
          <Field label="What did you do?" hint="20+ characters."><textarea value={explanation} onChange={(e) => setExplanation(e.target.value)} rows={3} minLength={20} maxLength={1200} required /></Field>
          <Field label="Evidence link (optional)" hint="Must start with https://"><input type="url" value={url} onChange={(e) => setUrl(e.target.value)} maxLength={600} /></Field>
          <button type="submit" className="btn btn-primary" disabled={action.busy}>Submit legacy claim</button>
        </form>
      ) : <p className="muted">The legacy window is closed.</p>}
    </section>
  );
}

function ReviewItem({ e, deptName, action }: { e: Entry; deptName: string; action: Action }) {
  const [note, setNote] = useState('');
  const [award, setAward] = useState('');
  const [verified, setVerified] = useState(false);
  const decide = (decision: 'approve' | 'adjust' | 'reject') => void action.run(() => rpc('review_volunteering_entry', {
    p_entry_id: e.entry_id, p_decision: decision, p_awarded_hours: decision === 'adjust' ? Number(award) : null,
    p_note: note, p_output_verified: verified
  }), `Entry ${decision === 'approve' ? 'approved' : decision === 'adjust' ? 'adjusted' : 'rejected'}.`);
  return (
    <li className="item">
      <div className="item-head"><h3>{e.activity_label}</h3><Status value={e.late_band} /><span className="muted">{humanize(e.review_route)}</span></div>
      <p>{e.output_description}</p>
      <p className="muted">{e.member_id} · {deptName} · done {formatDate(e.activity_date)} · submitted {formatDateTime(e.submitted_at)} · calculated {hours(e.calculated_hours)}
        {e.max_awarded_hours < e.calculated_hours ? ` (late: at most ${hours(e.max_awarded_hours)})` : ''} · review by {formatDate(e.review_due_at)}
        {e.pre_approval_reference ? ` · scope: ${e.pre_approval_reference}` : ''}</p>
      {e.evidence_url && <p><DriveLink url={e.evidence_url} label="Evidence link" /></p>}
      <div className="form">
        {e.requires_output && (
          <label className="check-row"><input type="checkbox" checked={verified} onChange={(ev) => setVerified(ev.target.checked)} /> <span>I verified the output</span></label>
        )}
        <Field label="Reviewer note" hint="Required to adjust or reject (10+ characters).">
          <textarea value={note} onChange={(ev) => setNote(ev.target.value)} rows={2} maxLength={1000} />
        </Field>
        <Field label="Adjusted hours" hint="Only for Adjust: less than the calculated hours.">
          <input type="number" step="0.25" min="0.25" max={e.max_awarded_hours} value={award} onChange={(ev) => setAward(ev.target.value)} />
        </Field>
        <div className="actions">
          <button type="button" className="btn btn-primary" disabled={action.busy} onClick={() => decide('approve')}>Approve</button>
          <button type="button" className="btn btn-secondary" disabled={action.busy || !award} onClick={() => decide('adjust')}>Adjust</button>
          <button type="button" className="btn btn-danger" disabled={action.busy} onClick={() => decide('reject')}>Reject</button>
        </div>
      </div>
    </li>
  );
}
