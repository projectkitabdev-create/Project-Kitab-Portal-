import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { useProfile, useSession } from '../lib/session';
import { formatDate, humanize, rows, rpc, useAction, useLoad } from '../lib/data';
import { formatDateTime, roleLabel, TIER_LABELS } from '../lib/labels';
import { departmentName, useDepartments } from '../lib/useDepartments';
import { DataTable, Field, Notice, PageHeader, Reveal, Status } from '../components/Ui';
import { EmptyState, ErrorState, SkeletonList } from '../components/States';
import { Drawer } from '../components/Drawer';
import { CouncilTitles } from '../components/CouncilTitles';
import { useCanSeeCouncil, useCanVotePolicy, useCanVoteResolution } from '../lib/access';

type Policy = {
  version: number; appointment_approvals_required: number; council_appointment_approvals_required: number;
  decision_quorum_percent: number; decision_approval_percent: number; founder_signoff_major_decisions: boolean;
  founder_signoff_council_appointments: boolean; minimum_voting_days: number; approved_at: string; approved_by_member_id: string;
};
type Proposal = Omit<Policy, 'version' | 'approved_at' | 'approved_by_member_id'> & {
  proposal_id: string; status: string; requested_by_member_id: string; reason: string; created_at: string;
};
type Request = {
  request_id: string; action: string; target_member_id: string; role_code: string; department_ids: string[]; status: string;
  requested_by_member_id: string; reason: string; required_approvals: number; trustee_signoff_required: boolean;
  decision_note: string | null; created_at: string;
};
type Decision = {
  decision_id: string; title: string; summary: string; category: string; is_major: boolean; status: string;
  requested_by_member_id: string; created_at: string; quorum_percent: number; approval_percent: number;
  earliest_resolution_at: string; resolution_note: string | null; trustee_note: string | null;
};
type Vote = { decision_id: string; voter_member_id: string; vote: string; note: string };
type Action = ReturnType<typeof useAction>;

const CATEGORIES = ['strategic', 'organisational', 'policy', 'financial', 'partnership', 'major_campaign', 'other'];

export function CouncilPage() {
  const profile = useProfile();
  const { can } = useSession();
  const me = profile.member.memberId;
  const voter = profile.roles.some((r) => r.roleCode === 'executive_council') && can('admin.members.manage');
  const trustee = profile.roles.some((r) => r.roleCode === 'managing_trustee') && can('executive.major_decision.signoff');
  const council = useCanSeeCouncil();
  const policyVoter = useCanVotePolicy();
  const resVoter = useCanVoteResolution();
  const { data, error, loading, reload } = useLoad<Data>(async () => {
    const [policies, proposals, requests, approvals, decisions, votes, members, roleDefs] = await Promise.all([
      rows<Policy>(supabase.from('governance_policies').select('*').order('version', { ascending: false })),
      rows<Proposal>(supabase.from('governance_policy_proposals').select('*').order('created_at', { ascending: false }).range(0, 19)),
      rows<Request>(supabase.from('appointment_requests').select('*').order('created_at', { ascending: false }).range(0, 49)),
      rows<{ request_id: string; member_id: string }>(supabase.from('appointment_approvals').select('request_id, member_id')),
      rows<Decision>(supabase.from('council_decisions').select('*').order('created_at', { ascending: false }).range(0, 49)),
      rows<Vote>(supabase.from('council_votes').select('decision_id, voter_member_id, vote, note')),
      rows<{ member_id: string; display_name: string; status: string }>(supabase.from('members').select('member_id, display_name, status').order('display_name')),
      rows<{ role_code: string; name: string; scope_kind: string }>(supabase.from('role_definitions').select('role_code, name, scope_kind').eq('member_type', 'appointed_role').order('name'))
    ]);
    return { policies, proposals, requests, approvals, decisions, votes, members, roleDefs };
  }, []);
  const action = useAction(reload);
  // Members → "Give a role" links here with ?appoint=<member> to open the form for that person.
  const [params, setParams] = useSearchParams();
  const appointTarget = voter ? params.get('appoint') : null;
  const [form, setForm] = useState<'resolution' | 'appointment' | null>(appointTarget ? 'appointment' : null);
  const closeForm = () => { setForm(null); if (params.has('appoint')) setParams({}, { replace: true }); };

  if (error && !data) return <div className="page box"><ErrorState message={error} onRetry={() => void reload()} /></div>;
  if (loading && !data) return <div className="page box"><SkeletonList label="Loading the Council centre" /></div>;
  const d = data!;
  const nameOf = (id: string | null) => (id && d.members.find((m) => m.member_id === id)?.display_name) || id || '—';

  // Integrated Operations members come here only to vote on governance policy (migration 8300).
  if (!council) return (
    <div className="page box">
      <PageHeader eyebrow="The organisation" title="Council" lead="Governance policy. Every Council voter and Integrated Operations member votes on a change." />
      <Notice notice={action.notice} />
      <PolicySection d={d} me={me} voter={voter} policyVoter={policyVoter} action={action}
        nameOf={(id) => (id && d.members.find((m) => m.member_id === id)?.display_name) || 'a Council member'} />
    </div>
  );

  return (
    <div className="page box">
      <PageHeader eyebrow="The organisation" title="Council"
        lead="Governance policy, appointments and revocations, and Council resolutions. Every decision needs a written note and is audited."
        action={voter ? <button type="button" className="btn btn-primary" onClick={() => setForm('resolution')}>Raise a resolution</button> : undefined} />
      <Notice notice={action.notice} />
      {/* Prototype D: the votes on the left, policy and titles beside them on a laptop. */}
      <div className="council-cols">
        <div className="council-main">
          <ResolutionsSection d={d} me={me} voter={voter} resVoter={resVoter} trustee={trustee} nameOf={nameOf} action={action} />
          <AppointmentsSection d={d} me={me} voter={voter} trustee={trustee} nameOf={nameOf} action={action} onNew={() => setForm('appointment')} />
        </div>
        <div className="council-side">
          <PolicySection d={d} me={me} voter={voter} policyVoter={policyVoter} nameOf={nameOf} action={action} />
          <CouncilTitles canManage={profile.roles.some((r) => r.roleCode === 'executive_council' || r.roleCode === 'managing_trustee')} me={me} nameOf={nameOf} />
        </div>
      </div>
      {form && (
        <Drawer label={form === 'resolution' ? 'Raise a resolution' : 'New appointment or revocation'} onClose={closeForm}>
          <button type="button" className="btn btn-secondary drawer-close" onClick={closeForm}>Close<span className="visually-hidden"> the form</span></button>
          <Notice notice={action.notice} />
          {form === 'resolution' ? <RaiseResolution action={action} onDone={closeForm} /> : <RequestForm d={d} me={me} action={action} onDone={closeForm} initialTarget={appointTarget} />}
        </Drawer>
      )}
    </div>
  );
}

type Data = {
  policies: Policy[]; proposals: Proposal[]; requests: Request[]; approvals: { request_id: string; member_id: string }[];
  decisions: Decision[]; votes: Vote[]; members: { member_id: string; display_name: string; status: string }[];
  roleDefs: { role_code: string; name: string; scope_kind: string }[];
};
type SectionProps = { d: Data; me: string; voter: boolean; nameOf: (id: string | null) => string; action: Action };

type BoardRow = { memberId: string; name: string; vote: 'approve' | 'reject' | null; note: string | null; votedAt: string | null; me: boolean };

function PolicySection({ d, voter, policyVoter, nameOf: baseName, action }: SectionProps & { policyVoter: boolean }) {
  const current = d.policies[0];
  const pending = d.proposals.find((p) => p.status === 'pending_approval');
  const [note, setNote] = useState('');
  const board = useLoad<BoardRow[]>(() => (pending ? rpc<BoardRow[]>('policy_vote_board', { p_proposal_id: pending.proposal_id }) : Promise.resolve([])),
    [pending?.proposal_id, action.busy], { cacheKey: false });
  const rowsNow = board.data ?? [];
  const voted = rowsNow.filter((r) => r.vote).length;
  const mine = rowsNow.find((r) => r.me);
  // Integrated Operations members cannot read the member list; the vote board carries the voters' names.
  const nameOf = (id: string | null) => rowsNow.find((r) => r.memberId === id)?.name ?? baseName(id);
  return (
    <section className="card" aria-labelledby="policy-heading">
      <h2 id="policy-heading">Governance policy</h2>
      {current ? (
        <dl className="facts">
          <dt>Version</dt><dd>{current.version} · approved {formatDate(current.approved_at)} by {nameOf(current.approved_by_member_id)}</dd>
          <dt>Appointment approvals</dt><dd>{current.appointment_approvals_required} (Council roles: {current.council_appointment_approvals_required}; 1 while the Council has fewer than 3 voters)</dd>
          <dt>Resolutions</dt><dd>Quorum {current.decision_quorum_percent}% · approval {current.decision_approval_percent}% · minimum {current.minimum_voting_days} day(s) of voting</dd>
          <dt>Trustee sign-off</dt><dd>Major decisions: {current.founder_signoff_major_decisions ? 'yes' : 'no'} · Council appointments: {current.founder_signoff_council_appointments ? 'yes' : 'no'}</dd>
        </dl>
      ) : (
        <p className="notice notice-info">No policy yet. Appointments and resolutions need one. A Council voter proposes it, then every Council voter, the Managing Trustee and every Integrated Operations member vote.</p>
      )}
      {pending && (
        <div className="item">
          <div className="item-head"><h3>Proposal by {nameOf(pending.requested_by_member_id)}</h3><Status value={pending.status} /></div>
          <p>{pending.reason}</p>
          <p className="muted">Approvals {pending.appointment_approvals_required} / Council {pending.council_appointment_approvals_required} · quorum {pending.decision_quorum_percent}% · approval {pending.decision_approval_percent}% · minimum days {pending.minimum_voting_days} · Trustee sign-off: major {pending.founder_signoff_major_decisions ? 'yes' : 'no'}, Council appointments {pending.founder_signoff_council_appointments ? 'yes' : 'no'}</p>
          <p className="muted">{voted} of {rowsNow.length} voted. It is decided once everyone has voted: more than half yes passes.</p>
          {rowsNow.length > 0 && <VoteSeats rows={rowsNow} />}
          {rowsNow.length > 0 && (
            <DataTable caption="Votes on this proposal" headers={['Voter', 'Vote', 'Note']} empty=""
              rows={rowsNow.map((r) => [r.name + (r.me ? ' (you)' : ''), r.vote === 'approve' ? 'Yes' : r.vote === 'reject' ? 'No' : 'Not yet', r.note ?? ''])} />
          )}
          {rowsNow.length > 0 && voted === rowsNow.length && (
            <button type="button" className="btn btn-secondary" disabled={action.busy}
              onClick={() => void action.run(() => rpc('settle_policy_proposal', { p_proposal_id: pending.proposal_id }), 'Proposal settled.')}>Settle the vote</button>
          )}
          {policyVoter && mine && !mine.vote ? (
            <Reveal label="Vote on the proposal"><div className="form">
              <Field label="Your reason" hint="10+ characters."><textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} /></Field>
              <div className="actions">
                <button type="button" className="btn btn-primary" disabled={action.busy}
                  onClick={() => void action.run(() => rpc('council_review_policy', { p_proposal_id: pending.proposal_id, p_decision: 'approve', p_note: note }), 'Your yes is recorded.')}>Vote yes</button>
                <button type="button" className="btn btn-danger" disabled={action.busy}
                  onClick={() => void action.run(() => rpc('council_review_policy', { p_proposal_id: pending.proposal_id, p_decision: 'reject', p_note: note }), 'Your no is recorded.')}>Vote no</button>
              </div>
            </div></Reveal>
          ) : <p className="muted">{mine?.vote ? 'You have voted.' : policyVoter ? '' : 'Only Council voters and Integrated Operations members vote on policy.'}</p>}
        </div>
      )}
      {voter && !pending && <ProposePolicy base={current} action={action} />}
      {d.policies.length > 1 && (
        <details><summary>Policy history</summary>
          <DataTable caption="Policy history" headers={['Version', 'Approved', 'By']} empty=""
            rows={d.policies.map((p) => [p.version, formatDate(p.approved_at), nameOf(p.approved_by_member_id)])} />
        </details>
      )}
    </section>
  );
}

function ProposePolicy({ base, action }: { base?: Policy; action: Action }) {
  const [v, setV] = useState({
    appointmentApprovalsRequired: base?.appointment_approvals_required ?? 1,
    councilAppointmentApprovalsRequired: base?.council_appointment_approvals_required ?? 2,
    decisionQuorumPercent: base?.decision_quorum_percent ?? 50,
    decisionApprovalPercent: base?.decision_approval_percent ?? 51,
    minimumVotingDays: base?.minimum_voting_days ?? 0,
    founderSignoffMajorDecisions: base?.founder_signoff_major_decisions ?? false,
    founderSignoffCouncilAppointments: base?.founder_signoff_council_appointments ?? false
  });
  const [reason, setReason] = useState('');
  const num = (key: keyof typeof v, label: string, min: number, max: number) => (
    <Field label={label}><input type="number" min={min} max={max} value={Number(v[key])} required
      onChange={(e) => setV({ ...v, [key]: Number(e.target.value) })} /></Field>
  );
  const flag = (key: keyof typeof v, label: string) => (
    <label className="check-row"><input type="checkbox" checked={Boolean(v[key])} onChange={(e) => setV({ ...v, [key]: e.target.checked })} /><span>{label}</span></label>
  );
  return (
    <details>
      <summary>{base ? 'Propose a policy change' : 'Propose the first policy'}</summary>
      <form className="form" onSubmit={(e) => { e.preventDefault(); void action.run(() => rpc('council_propose_policy', { p_policy: v, p_reason: reason }), 'Proposal submitted for review.'); }}>
        <div className="form-row">
          {num('appointmentApprovalsRequired', 'Approvals for appointments', 1, 10)}
          {num('councilAppointmentApprovalsRequired', 'Approvals for Council appointments', 2, 10)}
        </div>
        <div className="form-row">
          {num('decisionQuorumPercent', 'Quorum %', 1, 100)}
          {num('decisionApprovalPercent', 'Approval %', 51, 100)}
          {num('minimumVotingDays', 'Minimum voting days', 0, 30)}
        </div>
        {flag('founderSignoffMajorDecisions', 'Trustee sign-off on major decisions')}
        {flag('founderSignoffCouncilAppointments', 'Trustee sign-off on Council appointments')}
        <Field label="Reason" hint="10+ characters."><textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={2} minLength={10} required /></Field>
        <button type="submit" className="btn btn-primary" disabled={action.busy}>Submit proposal</button>
      </form>
    </details>
  );
}

function AppointmentsSection({ d, me, voter, trustee, nameOf, action, onNew }: SectionProps & { trustee: boolean; onNew: () => void }) {
  const { byId } = useDepartments();
  return (
    <section className="card" aria-labelledby="appt-heading">
      <div className="card-header">
        <h2 id="appt-heading">Appointments and revocations{pendingCount(d) ? ` (${pendingCount(d)} pending)` : ''}</h2>
        {voter && <button type="button" className="btn btn-secondary btn-sm" onClick={onNew}>New request</button>}
      </div>
      {d.requests.length === 0 ? <EmptyState title="No requests yet">Appointment and revocation requests will appear here.</EmptyState> : (
        <ul className="item-list">
          {d.requests.map((r) => {
            const approvals = d.approvals.filter((a) => a.request_id === r.request_id);
            const involved = [r.requested_by_member_id, r.target_member_id].includes(me);
            const canReview = r.status === 'pending_approval' && voter && !involved && !approvals.some((a) => a.member_id === me);
            const canSign = r.status === 'awaiting_trustee_signoff' && trustee && !involved;
            return (
              <li key={r.request_id} className="item">
                <div className="item-head"><h3>{r.action === 'revoke' ? 'Remove' : 'Appoint'} {roleLabel(r.role_code)}: {nameOf(r.target_member_id)}</h3><Status value={r.status} /></div>
                <p>{r.reason}</p>
                <p className="muted">Requested by {nameOf(r.requested_by_member_id)} · {formatDate(r.created_at)} · approvals {approvals.length} of {r.required_approvals} (policy)
                  {r.trustee_signoff_required ? ' · Trustee sign-off required' : ''}
                  {r.department_ids.length ? ` · ${r.department_ids.map((x) => departmentName(byId, x)).join(', ')}` : ''}</p>
                {r.decision_note && <p className="quote"><strong>Decision note:</strong> {r.decision_note}</p>}
                {(canReview || canSign) && <Reveal label={canSign ? 'Sign off or decline' : 'Review'} primary>
                  <ReviewRequest id={r.request_id} fn={canSign ? 'trustee_decide_appointment' : 'council_review_appointment'}
                    approveLabel={canSign ? 'Sign off' : 'Approve'} action={action} /></Reveal>}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

function ReviewRequest({ id, fn, approveLabel, action }: { id: string; fn: string; approveLabel: string; action: Action }) {
  const [note, setNote] = useState('');
  const go = (decision: 'approve' | 'reject') => void action.run(() => rpc(fn, { p_request_id: id, p_decision: decision, p_note: note }), 'Decision recorded.');
  return (
    <div className="form">
      <Field label="Note" hint="10+ characters."><textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} /></Field>
      <div className="actions">
        <button type="button" className="btn btn-primary" disabled={action.busy} onClick={() => go('approve')}>{approveLabel}</button>
        <button type="button" className="btn btn-danger" disabled={action.busy} onClick={() => go('reject')}>{approveLabel === 'Sign off' ? 'Decline' : 'Reject'}</button>
      </div>
    </div>
  );
}

function RequestForm({ d, me, action, onDone, initialTarget }: { d: Data; me: string; action: Action; onDone: () => void; initialTarget?: string | null }) {
  const { byId } = useDepartments();
  // Invited members can be appointed before they first sign in; the role is waiting for them.
  const targets = d.members.filter((m) => (m.status === 'active' || m.status === 'invited') && m.member_id !== me);
  const [act, setAct] = useState('appoint');
  const [target, setTarget] = useState(initialTarget && targets.some((m) => m.member_id === initialTarget) ? initialTarget : '');
  const [role, setRole] = useState('');
  const [depts, setDepts] = useState<string[]>([]);
  const [returnTier, setReturnTier] = useState('');
  const [reason, setReason] = useState('');
  const roleValue = role || d.roleDefs[0]?.role_code || '';
  const deptScoped = d.roleDefs.find((r) => r.role_code === roleValue)?.scope_kind === 'department';
  return (
    <>
      <h2>New appointment or revocation</h2>
      <p className="muted">Council voters other than you and the member review it, under the current policy. You can appoint someone you invited before they sign in: the role is ready for them on their first sign-in.</p>
      {targets.length === 0 ? <p className="muted">There are no other members yet.</p> : (
        <form className="form" onSubmit={(e) => { e.preventDefault(); void action.run(() => rpc('council_request_appointment', {
          p_action: act, p_target: target || targets[0].member_id, p_role_code: roleValue, p_department_ids: deptScoped ? depts : [],
          p_reason: reason, p_return_tier: returnTier || null }), 'Request submitted for Council review.').then((ok) => { if (ok) onDone(); }); }}>
          <div className="form-row">
            <Field label="Action"><select value={act} onChange={(e) => setAct(e.target.value)}><option value="appoint">Appoint to a role</option><option value="revoke">Remove a role</option></select></Field>
            <Field label="Member"><select value={target || targets[0].member_id} onChange={(e) => setTarget(e.target.value)}>
              {targets.map((m) => <option key={m.member_id} value={m.member_id}>{m.display_name}{m.status === 'invited' ? ' (invited, not signed in yet)' : ''}</option>)}</select></Field>
            <Field label="Role"><select value={roleValue} onChange={(e) => setRole(e.target.value)}>
              {d.roleDefs.map((r) => <option key={r.role_code} value={r.role_code}>{r.name}</option>)}</select></Field>
          </div>
          {deptScoped && (
            <fieldset className="checkbox-group"><legend className="field-label">Departments{act === 'revoke' ? ' (leave empty to end all)' : ''}</legend>
              {Object.values(byId).filter((x) => x.status === 'active').map((x) => (
                <label key={x.department_id} className="check-row"><input type="checkbox" checked={depts.includes(x.department_id)}
                  onChange={(e) => setDepts(e.target.checked ? [...depts, x.department_id] : depts.filter((y) => y !== x.department_id))} /><span>{x.name}</span></label>
              ))}
            </fieldset>
          )}
          {act === 'revoke' && (
            <Field label="Tier to return to" hint="Needed when this is the member's last appointed role.">
              <select value={returnTier} onChange={(e) => setReturnTier(e.target.value)}><option value="">Not needed</option>
                {Object.entries(TIER_LABELS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
            </Field>
          )}
          <Field label="Reason" hint="10+ characters."><textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={2} minLength={10} required /></Field>
          <button type="submit" className="btn btn-primary" disabled={action.busy}>Submit request</button>
        </form>
      )}
    </>
  );
}

function ResolutionsSection({ d, me, voter, resVoter, trustee, nameOf, action }: SectionProps & { resVoter: boolean; trustee: boolean }) {
  return (
    <section className="card" aria-labelledby="res-heading">
      <h2 id="res-heading">Resolutions</h2>
      <SectionCount d={d} me={me} voter={resVoter} />
      {d.decisions.length === 0 ? <EmptyState title="No resolutions yet">Resolutions raised by Council members appear here for voting.</EmptyState> : (
        <ul className="item-list">
          {d.decisions.map((x) => <Resolution key={x.decision_id} x={x} votes={d.votes.filter((v) => v.decision_id === x.decision_id)} me={me} voter={voter} resVoter={resVoter} trustee={trustee} nameOf={nameOf} action={action} />)}
        </ul>
      )}
    </section>
  );
}

function RaiseResolution({ action, onDone }: { action: Action; onDone: () => void }) {
  const [title, setTitle] = useState('');
  const [summary, setSummary] = useState('');
  const [category, setCategory] = useState('organisational');
  const [major, setMajor] = useState(false);
  return (
    <>
      <h2>Raise a resolution</h2>
      <p className="muted">It opens for voting at once, under the quorum and approval rules of the current policy.</p>
      <form className="form" onSubmit={(e) => { e.preventDefault(); void action.run(() => rpc('council_create_decision',
        { p_title: title, p_summary: summary, p_category: category, p_is_major: major }), 'Resolution opened for voting.').then((ok) => { if (ok) onDone(); }); }}>
        <Field label="Title"><input type="text" value={title} onChange={(e) => setTitle(e.target.value)} minLength={5} maxLength={180} required /></Field>
        <Field label="Summary" hint="20+ characters."><textarea value={summary} onChange={(e) => setSummary(e.target.value)} rows={3} minLength={20} maxLength={3000} required /></Field>
        <Field label="Category"><select value={category} onChange={(e) => setCategory(e.target.value)}>{CATEGORIES.map((c) => <option key={c} value={c}>{humanize(c)}</option>)}</select></Field>
        <label className="check-row"><input type="checkbox" checked={major} onChange={(e) => setMajor(e.target.checked)} /><span>Major decision</span></label>
        <button type="submit" className="btn btn-primary" disabled={action.busy}>Open for voting</button>
      </form>
    </>
  );
}

function Resolution({ x, votes, me, voter, resVoter, trustee, nameOf, action }: { x: Decision; votes: Vote[]; me: string; voter: boolean; resVoter: boolean; trustee: boolean; nameOf: (id: string | null) => string; action: Action }) {
  const [note, setNote] = useState('');
  const [resolution, setResolution] = useState('');
  const open = x.status === 'open_for_vote';
  const mine = votes.find((v) => v.voter_member_id === me);
  const count = (k: string) => votes.filter((v) => v.vote === k).length;
  const [yes, no, abstain] = [count('approve'), count('reject'), count('abstain')];
  const total = Math.max(votes.length, 1);
  return (
    <li className="item res-tin">
      <p className="res-kicker"><span>{humanize(x.category)}</span> · {open ? `can close from ${formatDateTime(x.earliest_resolution_at)}` : formatDate(x.created_at)}</p>
      <div className="item-head"><h3>{x.title}</h3><Status value={x.status} />{x.is_major && <span className="status-pill tone-warn">Major</span>}</div>
      <p className="res-by">Raised by {nameOf(x.requested_by_member_id)} · {formatDate(x.created_at)} · {votes.length} voted</p>
      <p>{x.summary}</p>
      <div className="res-bar" aria-hidden="true">
        <i className="is-yes" style={{ width: `${(yes / total) * 100}%` }} /><i className="is-no" style={{ width: `${(no / total) * 100}%` }} /><i className="is-abs" style={{ width: `${(abstain / total) * 100}%` }} />
      </div>
      <p className="res-legend"><span className="is-yes"><b>{yes}</b> for</span><span className="is-no"><b>{no}</b> against</span><span className="is-abs"><b>{abstain}</b> abstain</span>
        <span className="res-rule">quorum {x.quorum_percent}%, approval {x.approval_percent}%</span></p>
      {x.resolution_note && <p className="quote"><strong>Resolution:</strong> {x.resolution_note}</p>}
      {x.trustee_note && <p className="quote"><strong>Trustee:</strong> {x.trustee_note}</p>}
      {x.status === 'awaiting_trustee_signoff' && trustee && x.requested_by_member_id !== me && (
        <Reveal label="Sign off or decline" primary><TrusteeDecision id={x.decision_id} action={action} /></Reveal>
      )}
      {votes.length > 0 && (
        <details><summary>Votes ({votes.length})</summary>
          <ul className="plain-list">{votes.map((v) => <li key={v.voter_member_id}>{nameOf(v.voter_member_id)}: {humanize(v.vote)} — {v.note}</li>)}</ul>
        </details>
      )}
      {open && resVoter && !mine && (
        <Reveal label="Vote" primary><div className="form">
          <Field label="Reason for your vote" hint="10+ characters."><textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} /></Field>
          <div className="actions">
            {(['approve', 'reject', 'abstain'] as const).map((vote) => (
              <button key={vote} type="button" className={`btn ${vote === 'approve' ? 'btn-primary' : 'btn-secondary'}`} disabled={action.busy}
                onClick={() => void action.run(() => rpc('council_vote', { p_decision_id: x.decision_id, p_vote: vote, p_note: note }), 'Vote recorded.')}>
                {humanize(vote)}</button>
            ))}
          </div>
        </div></Reveal>
      )}
      {open && voter && (
        <details><summary>Close voting and record the result</summary>
          <div className="form">
            <Field label="Resolution note" hint="10+ characters."><textarea value={resolution} onChange={(e) => setResolution(e.target.value)} rows={2} /></Field>
            <button type="button" className="btn btn-secondary" disabled={action.busy}
              onClick={() => void action.run(() => rpc('council_resolve_decision', { p_decision_id: x.decision_id, p_note: resolution }), 'Result recorded.')}>Record result</button>
          </div>
        </details>
      )}
    </li>
  );
}

/** Managing Trustee's final sign-off on a major decision (or decline). */
function TrusteeDecision({ id, action }: { id: string; action: Action }) {
  const [note, setNote] = useState('');
  const go = (decision: 'approve' | 'reject') => void action.run(() => rpc('trustee_decide_decision', { p_decision_id: id, p_decision: decision, p_note: note }),
    decision === 'approve' ? 'Decision signed off.' : 'Decision declined.');
  return (
    <div className="form">
      <Field label="Trustee sign-off note" hint="10+ characters."><textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} /></Field>
      <div className="actions">
        <button type="button" className="btn btn-primary" disabled={action.busy} onClick={() => go('approve')}>Sign off</button>
        <button type="button" className="btn btn-danger" disabled={action.busy} onClick={() => go('reject')}>Decline</button>
      </div>
    </div>
  );
}

const pendingCount = (d: Data) => d.requests.filter((r) => r.status === 'pending_approval').length;

/** What the old KPI row said about resolutions, now one line under the section's heading. */
function SectionCount({ d, me, voter }: { d: Data; me: string; voter: boolean }) {
  const open = d.decisions.filter((x) => x.status === 'open_for_vote');
  const myTurn = voter ? open.filter((x) => !d.votes.some((v) => v.decision_id === x.decision_id && v.voter_member_id === me)).length : 0;
  const signoff = d.requests.filter((r) => r.status === 'awaiting_trustee_signoff').length + d.decisions.filter((x) => x.status === 'awaiting_trustee_signoff').length;
  const parts = [
    open.length ? `${open.length} open for voting${myTurn ? `, ${myTurn} waiting for your vote` : ''}` : 'None open for voting',
    signoff ? `${signoff} waiting for the Managing Trustee` : ''
  ].filter(Boolean);
  return <p className="muted">{parts.join(' · ')}.</p>;
}

/** The voters as seats: a gold ring for yes, red for no, an empty seat for not yet. The table below carries the same facts in words. */
function VoteSeats({ rows: list }: { rows: BoardRow[] }) {
  const yes = list.filter((r) => r.vote === 'approve').length, no = list.filter((r) => r.vote === 'reject').length;
  const initials = (n: string) => n.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase()).join('');
  return (
    <div className="vote-seats" aria-hidden="true">
      <div className="vote-bar"><i className="v-yes" style={{ flexGrow: yes }} /><i className="v-no" style={{ flexGrow: no }} /><i className="v-wait" style={{ flexGrow: list.length - yes - no }} /></div>
      <ul>{list.map((r) => (
        <li key={r.memberId} className={r.vote === 'approve' ? 'is-yes' : r.vote === 'reject' ? 'is-no' : undefined}>
          <span className="seat-av">{initials(r.name)}</span><small>{r.me ? 'You' : r.name.split(/\s+/)[0]}</small>
        </li>
      ))}</ul>
    </div>
  );
}
