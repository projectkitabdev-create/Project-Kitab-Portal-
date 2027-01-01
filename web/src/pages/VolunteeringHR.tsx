import { useState } from 'react';
import { supabase } from '../lib/supabase';
import { useProfile, useSession } from '../lib/session';
import { formatDate, humanize, rows, rpc, useAction, useLoad } from '../lib/data';
import { DataTable, Field, Notice, Status } from '../components/Ui';
import { SkeletonList } from '../components/Skeleton';
import type { Config, Entry } from './Volunteering';
import { DriveLink } from '../components/DriveLink';
import { CertificateMaker } from '../components/CertificateMaker';
import { CERTIFICATES_ON, kindOf } from '../lib/certificate';

type Claim = { member_id: string; estimated_hours: number; credited_hours_on_approval: number; explanation: string; evidence_url: string | null; status: string; submitted_at: string };
type Cert = { request_id: string; member_id: string; level: number; certificate_title: string; required_signatory: string; status: string; requested_at: string; dispatch_due_at: string; hours_at_request: number | null };
type LedgerRow = { member_id: string; member_name: string; programme_status: string; total_approved_hours: number; highest_milestone_level: number };
type Dept = { department_id: string; name: string; status: string; volunteer_rule_group: string | null };
type Group = { rule_group: string; label: string };
type Action = ReturnType<typeof useAction>;
type HRData = { claims: Claim[]; certs: Cert[]; ledgers: LedgerRow[]; depts: Dept[]; groups: Group[] };

/** HR's volunteering administration (the hrDashboard of the old Volunteering workspace). */
export function VolunteeringHRPanel({ config, entries, reloadPage }: { config: Config | null; entries: Entry[]; reloadPage: () => Promise<void> }) {
  const { can } = useSession();
  const manage = can('hr.volunteering.manage');
  const { data, loading, reload } = useLoad<HRData>(async () => {
    const [claims, certs, ledgers, depts, groups] = await Promise.all([
      rows<Claim>(supabase.from('volunteering_legacy_claims').select('member_id, estimated_hours, credited_hours_on_approval, explanation, evidence_url, status, submitted_at').order('submitted_at', { ascending: false })),
      rows<Cert>(supabase.from('volunteering_certificate_requests').select('request_id, member_id, level, certificate_title, required_signatory, status, requested_at, dispatch_due_at, hours_at_request').order('requested_at', { ascending: false }).range(0, 199)),
      rows<LedgerRow>(supabase.from('volunteering_ledgers').select('member_id, member_name, programme_status, total_approved_hours, highest_milestone_level').order('total_approved_hours', { ascending: false })),
      rows<Dept>(supabase.from('departments').select('department_id, name, status, volunteer_rule_group').order('name')),
      rows<Group>(supabase.from('volunteering_rule_groups').select('rule_group, label').order('sort_order'))
    ]);
    return { claims, certs, ledgers, depts, groups };
  }, []);
  const action = useAction(async () => { await reload(); await reloadPage(); });
  if (loading && !data) return <SkeletonList label="Loading HR volunteering" />;
  if (!data) return null;
  const name = (id: string) => data.ledgers.find((l) => l.member_id === id)?.member_name || id;
  const nowIso = new Date().toISOString();
  const pendingEntries = entries.filter((e) => e.status === 'pending_review');
  const openCerts = data.certs.filter((c) => ['requested', 'preparing'].includes(c.status));

  return (
    <section className="card highlight" aria-labelledby="hr-vol-heading">
      <h2 id="hr-vol-heading">HR: programme administration</h2>
      <Notice notice={action.notice} />
      <dl className="facts">
        <dt>Programme</dt><dd>{config ? `Launched ${formatDate(config.programme_launch_at)} · rules ${config.rule_version}` : 'Not launched'}</dd>
        <dt>Entries awaiting review</dt><dd>{pendingEntries.length} ({pendingEntries.filter((e) => e.review_due_at < nowIso).length} overdue)</dd>
        <dt>Certificates to send</dt><dd>{openCerts.length} ({openCerts.filter((c) => c.dispatch_due_at < nowIso).length} overdue)</dd>
        <dt>Legacy claims pending</dt><dd>{data.claims.filter((c) => c.status === 'pending_hr_review').length}</dd>
      </dl>

      {manage && !config && <Launch action={action} />}
      {manage && config && <LegacyWindow config={config} action={action} />}

      <h3>Legacy claims</h3>
      {data.claims.length === 0 ? <p className="muted">No legacy claims.</p> : (
        <ul className="item-list">{data.claims.map((c) => <ClaimItem key={c.member_id} c={c} who={name(c.member_id)} manage={manage} action={action} />)}</ul>
      )}

      <h3>Certificate requests</h3>
      {data.certs.length === 0 ? <p className="muted">No certificate requests.</p> : (
        <ul className="item-list">{data.certs.map((c) => <CertItem key={c.request_id} c={c} who={name(c.member_id)}
          hours={Number(c.hours_at_request ?? data.ledgers.find((l) => l.member_id === c.member_id)?.total_approved_hours ?? 0)} manage={manage} action={action} reload={reload} />)}</ul>
      )}

      <h3>Volunteer ledgers</h3>
      <DataTable caption="Volunteer ledgers" headers={['Member', 'Verified hours', 'Milestone', 'Programme']} empty="No volunteers yet."
        rows={data.ledgers.map((l) => [l.member_name || l.member_id, Number(l.total_approved_hours).toFixed(2), l.highest_milestone_level ? `Level ${l.highest_milestone_level}` : '—', <Status value={l.programme_status} />])} />

      {manage && <RuleGroups depts={data.depts} groups={data.groups} action={action} />}
      {manage && <RemoveVolunteer ledgers={data.ledgers} action={action} />}
    </section>
  );
}

function Launch({ action }: { action: Action }) {
  const [confirmed, setConfirmed] = useState(false);
  const [reason, setReason] = useState('');
  return (
    <form className="form" onSubmit={(e) => { e.preventDefault(); void action.run(() => rpc('admin_launch_volunteering_programme', { p_confirmed: confirmed, p_reason: reason }), 'Programme launched. Members can now log hours.'); }}>
      <h3>Launch the programme</h3>
      <p className="muted">Activities finished before the launch time can only be claimed through the legacy window.</p>
      <label className="check-row"><input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} /><span>The official volunteering programme is launching now</span></label>
      <Field label="Reason" hint="10+ characters."><input type="text" value={reason} onChange={(e) => setReason(e.target.value)} minLength={10} required /></Field>
      <button type="submit" className="btn btn-primary" disabled={action.busy || !confirmed}>Launch programme</button>
    </form>
  );
}

function LegacyWindow({ config, action }: { config: Config; action: Action }) {
  const [open, setOpen] = useState(config.legacy_window_open);
  const [start, setStart] = useState(config.legacy_window_start ?? '');
  const [end, setEnd] = useState(config.legacy_window_end ?? '');
  const [notice, setNotice] = useState(config.legacy_window_notice);
  const [holidays, setHolidays] = useState((config.holiday_dates ?? []).join(', '));
  const [reason, setReason] = useState('');
  return (
    <details>
      <summary>Legacy window and holidays</summary>
      <form className="form" onSubmit={(e) => { e.preventDefault(); void action.run(() => rpc('hr_set_volunteering_legacy_window', {
        p_open: open, p_start: start || null, p_end: end || null, p_notice: notice,
        p_holidays: holidays.split(/[\s,;]+/).filter((x) => /^\d{4}-\d{2}-\d{2}$/.test(x)), p_reason: reason }), 'Legacy window saved.'); }}>
        <label className="check-row"><input type="checkbox" checked={open} onChange={(e) => setOpen(e.target.checked)} /><span>Legacy window open</span></label>
        <div className="form-row">
          <Field label="Opens"><input type="date" value={start} onChange={(e) => setStart(e.target.value)} /></Field>
          <Field label="Closes"><input type="date" value={end} onChange={(e) => setEnd(e.target.value)} /></Field>
        </div>
        <Field label="Notice to members"><input type="text" value={notice} onChange={(e) => setNotice(e.target.value)} maxLength={300} /></Field>
        <Field label="Holidays (not working days)" hint="YYYY-MM-DD, separated by commas. Up to 50."><input type="text" value={holidays} onChange={(e) => setHolidays(e.target.value)} /></Field>
        <Field label="Reason" hint="10+ characters."><input type="text" value={reason} onChange={(e) => setReason(e.target.value)} minLength={10} required /></Field>
        <button type="submit" className="btn btn-primary" disabled={action.busy}>Save</button>
      </form>
    </details>
  );
}

function ClaimItem({ c, who, manage, action }: { c: Claim; who: string; manage: boolean; action: Action }) {
  const me = useProfile().member.memberId;
  const [note, setNote] = useState('');
  const go = (decision: 'approve' | 'reject') => void action.run(() => rpc('hr_review_legacy_volunteering_claim', { p_member_id: c.member_id, p_decision: decision, p_note: note }),
    decision === 'approve' ? 'Legacy claim approved.' : 'Legacy claim rejected.');
  return (
    <li className="item">
      <div className="item-head"><h4>{who}</h4><Status value={c.status} /></div>
      <p>{c.explanation}</p>
      <p className="muted">Estimated {c.estimated_hours} h → {c.credited_hours_on_approval} h credited if approved · {formatDate(c.submitted_at)}</p>
      {c.evidence_url && <p><DriveLink url={c.evidence_url} label="Evidence link" /></p>}
      {manage && c.status === 'pending_hr_review' && c.member_id !== me && (
        <div className="form">
          <Field label="Note" hint="Required to reject (10+ characters)."><textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} /></Field>
          <div className="actions">
            <button type="button" className="btn btn-primary" disabled={action.busy} onClick={() => go('approve')}>Approve</button>
            <button type="button" className="btn btn-danger" disabled={action.busy} onClick={() => go('reject')}>Reject</button>
          </div>
        </div>
      )}
    </li>
  );
}

function CertItem({ c, who, hours, manage, action, reload }: { c: Cert; who: string; hours: number; manage: boolean; action: Action; reload: () => Promise<void> }) {
  const [status, setStatus] = useState('preparing');
  const [signer, setSigner] = useState('');
  const [method, setMethod] = useState('');
  const [note, setNote] = useState('');
  const [making, setMaking] = useState(false);
  const open = ['requested', 'preparing', 'dispatched'].includes(c.status);
  return (
    <li className="item">
      <div className="item-head"><h4>{who}: {c.certificate_title}</h4><Status value={c.status} /></div>
      <p className="muted">Level {c.level}{c.hours_at_request != null ? ` · ${Number(c.hours_at_request)} verified hours to write on it` : ''} · signed by {c.required_signatory} · requested {formatDate(c.requested_at)} · due {formatDate(c.dispatch_due_at)}</p>
      {manage && !CERTIFICATES_ON && ['requested', 'preparing'].includes(c.status) && <p className="notice notice-info">On hold until the registration number is ready to go on it. Don’t send it yet.</p>}
      {manage && CERTIFICATES_ON && ['requested', 'preparing'].includes(c.status) && hours > 0 && (
        <div className="actions"><button type="button" className="btn btn-secondary" onClick={() => setMaking(true)}>Make the {kindOf(c.certificate_title)}<span className="visually-hidden">: {who}, {c.certificate_title}</span></button></div>
      )}
      {making && <CertificateMaker request={c} who={who} hours={hours} onClose={() => setMaking(false)} onSaved={reload} />}
      {manage && open && (
        <details><summary>Update<span className="visually-hidden">: {who}, {c.certificate_title}</span></summary>
          <form className="form" onSubmit={(e) => { e.preventDefault(); void action.run(() => rpc('hr_update_volunteering_certificate', {
            p_request_id: c.request_id, p_status: status, p_signatory_name: signer, p_dispatch_method: method, p_note: note }), `Certificate marked ${humanize(status).toLowerCase()}.`); }}>
            <Field label="Status"><select value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="preparing">Preparing</option><option value="dispatched">Dispatched</option><option value="rejected">Rejected</option></select></Field>
            {status === 'dispatched' && (
              <div className="form-row">
                <Field label="Who actually signed it"><input type="text" value={signer} onChange={(e) => setSigner(e.target.value)} maxLength={160} required /></Field>
                <Field label="How it was sent"><input type="text" value={method} onChange={(e) => setMethod(e.target.value)} maxLength={80} required /></Field>
              </div>
            )}
            <Field label="Note" hint={status === 'rejected' ? '10+ characters.' : 'Optional.'}><input type="text" value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} /></Field>
            <button type="submit" className="btn btn-primary" disabled={action.busy}>Save</button>
          </form>
        </details>
      )}
    </li>
  );
}

function RuleGroups({ depts, groups, action }: { depts: Dept[]; groups: Group[]; action: Action }) {
  const active = depts.filter((d) => d.status === 'active');
  const [dept, setDept] = useState(active[0]?.department_id ?? '');
  const [group, setGroup] = useState('');
  const [reason, setReason] = useState('');
  if (active.length === 0) return null;
  return (
    <details>
      <summary>Department credit schedules</summary>
      <p className="muted">Departments with a matching old-build ID use that schedule automatically. Set one explicitly to override it.</p>
      <DataTable caption="Department schedules" headers={['Department', 'Explicit schedule']} empty=""
        rows={active.map((d) => [d.name, d.volunteer_rule_group ? groups.find((g) => g.rule_group === d.volunteer_rule_group)?.label ?? d.volunteer_rule_group : 'Old-build mapping'])} />
      <form className="form" onSubmit={(e) => { e.preventDefault(); void action.run(() => rpc('admin_set_department_rule_group', { p_department_id: dept, p_rule_group: group || null, p_reason: reason }), 'Schedule saved.'); }}>
        <div className="form-row">
          <Field label="Department"><select value={dept} onChange={(e) => setDept(e.target.value)}>{active.map((d) => <option key={d.department_id} value={d.department_id}>{d.name}</option>)}</select></Field>
          <Field label="Schedule"><select value={group} onChange={(e) => setGroup(e.target.value)}>
            <option value="">Use the old-build mapping</option>{groups.map((g) => <option key={g.rule_group} value={g.rule_group}>{g.label}</option>)}</select></Field>
        </div>
        <Field label="Reason" hint="10+ characters."><input type="text" value={reason} onChange={(e) => setReason(e.target.value)} minLength={10} required /></Field>
        <button type="submit" className="btn btn-primary" disabled={action.busy}>Save schedule</button>
      </form>
    </details>
  );
}

function RemoveVolunteer({ ledgers, action }: { ledgers: LedgerRow[]; action: Action }) {
  const me = useProfile().member.memberId;
  const candidates = ledgers.filter((l) => l.programme_status !== 'removed' && l.member_id !== me);
  const [member, setMember] = useState('');
  const [reason, setReason] = useState('');
  if (candidates.length === 0) return null;
  return (
    <details>
      <summary>Remove a volunteer (fraud)</summary>
      <form className="form" onSubmit={(e) => { e.preventDefault(); void action.run(() => rpc('hr_remove_volunteer_from_programme', { p_member_id: member || candidates[0].member_id, p_reason: reason }),
        'Volunteer removed and certificate requests voided. Portal membership is unchanged.'); }}>
        <p className="muted">This removes the member from the programme and voids every certificate request. Their portal membership stays.</p>
        <Field label="Member"><select value={member || candidates[0].member_id} onChange={(e) => setMember(e.target.value)}>{candidates.map((l) => <option key={l.member_id} value={l.member_id}>{l.member_name}</option>)}</select></Field>
        <Field label="Reason" hint="20+ characters."><textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={2} minLength={20} required /></Field>
        <button type="submit" className="btn btn-danger" disabled={action.busy}>Remove from programme</button>
      </form>
    </details>
  );
}
