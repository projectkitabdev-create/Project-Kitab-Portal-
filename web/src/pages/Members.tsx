import { useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { useProfile, useSession } from '../lib/session';
import { formatDate, humanize, rows, rpc, useAction, useLoad } from '../lib/data';
import { Handover } from '../components/TaskTools';
import { loadTitles, rolesBesideTitles, titlesOf } from '../lib/titles';
import { describeRoles, eventLabel, formatDateTime, joinNames, TIER_LABELS, tierLabel } from '../lib/labels';
import { useCanHostJointOnboarding, useCanPostBanner, useCanSeeMembers, useHrDepartments } from '../lib/access';
import { BannerCard } from '../components/BannerCard';
import { departmentName, useDepartments, type Department } from '../lib/useDepartments';
import { DataTable, Field, Notice, PageHeader, Status } from '../components/Ui';
import { ErrorState } from '../components/States';
import { PageSkeleton } from '../components/Skeleton';
import { ActivityFlags } from '../components/ActivityFlags';
import { Drawer } from '../components/Drawer';
import { DeptPicker } from '../components/DeptPicker';
import { BulkInvite } from './BulkInvite';
import { MemberFiles } from './MemberFiles';
import { useCanSeeWorkFiles } from '../lib/memberFiles';
import { DEPARTMENT_ROLES, departmentRoleLabel } from '../lib/departmentRoles';

type Member = { member_id: string; display_name: string; email_lower: string; member_type: string; status: string; tier: string | null; primary_department_id: string | null };
type Invite = { invitation_id: string; member_id: string; email_lower: string; display_name: string; tier: string | null; department_ids: string[]; status: string; expires_at: string; is_founding: boolean;
  emails_paused: boolean; email_requested_at: string | null };
type InviteEmail = { invitation_id: string; kind: 'invite' | 'reminder'; sent_at: string | null; failed_at: string | null };

/** What the hourly invite emails (migration 7300) have done for one invitation, in a few words. */
function emailNote(i: Invite, log: InviteEmail[]): string {
  if (i.status !== 'invited') return '—';
  const mine = log.filter((e) => e.invitation_id === i.invitation_id);
  const sent = mine.filter((e) => e.sent_at).sort((a, b) => b.sent_at!.localeCompare(a.sent_at!));
  const reminders = sent.filter((e) => e.kind === 'reminder').length;
  const failed = mine.some((e) => e.failed_at && (!sent[0] || e.failed_at > sent[0].sent_at!));
  const parts: string[] = [];
  if (sent.length) parts.push(`Emailed ${formatDate(sent[sent.length - 1].sent_at)}`);
  if (reminders) parts.push(`${reminders === 1 ? '1 reminder' : `${reminders} reminders`}, last ${formatDate(sent[0].sent_at)}`);
  if (failed) parts.push('last send failed, retrying');
  if (i.emails_paused) parts.push('emails stopped');
  else if (i.email_requested_at && (!sent[0] || i.email_requested_at > sent[0].sent_at!)) parts.push('sending within the hour');
  else if (!sent.length) parts.push('first email within the hour');
  return parts.join(' · ');
}
type QuickCheckResult = { member_id: string; passed_at: string | null };
type RoleDef = { role_code: string; name: string; scope_kind: string };
type Audit = { created_at: string; module: string; event_type: string; actor_member_id: string | null; target_member_id: string | null; reason: string | null };

const TIERS = ['tier_1', 'tier_2', 'tier_3'];

export function MembersPage() {
  const canRead = useCanSeeMembers();
  const poster = useCanPostBanner();
  const workFiles = useCanSeeWorkFiles();
  const [params] = useSearchParams();
  // One person's profile, beside the list of people (lib/memberFiles.ts: nothing here is new access).
  if (canRead && params.get('person')) return <MemberFiles />;
  // Integrated Operations has no member records: it gets the people list with their work, leave and activity.
  if (!canRead && workFiles) return <MemberFiles below={poster ? <BannerCard /> : undefined} />;
  // Banner posters without access to member records see only the banner card (migration 7200).
  if (!canRead) {
    return (
      <div className="page box two-up">
        <PageHeader title="Members" lead="Put up an announcement for the whole portal." />
        {poster && <BannerCard />}
      </div>
    );
  }
  return <MembersRegister poster={poster} />;
}

function MembersRegister({ poster }: { poster: boolean }) {
  const profile = useProfile();
  const joint = useCanHostJointOnboarding();
  const { can } = useSession();
  const { byId } = useDepartments();
  const isCouncilReader = profile.roles.some((r) => ['executive_council', 'managing_trustee'].includes(r.roleCode)) && can('admin.members.read');
  const canAudit = can('hr.audit.read') || isCouncilReader;
  const councilVoter = profile.roles.some((r) => r.roleCode === 'executive_council') && can('admin.members.manage');
  // Department HR (migration 6600) sees only its own departments' members; RLS gives it no one else.
  const hrDepts = useHrDepartments();
  const orgReader = can('hr.members.read') || can('admin.members.read');
  const hrLead = profile.roles.some((r) => r.roleCode === 'hr_admin') && can('hr.members.manage');
  const { data, error, loading, reload } = useLoad(async () => {
    const [members, memberDepts, roles, invites, runs, audit, roleDefs, coverage, titles, inviteEmails, checks] = await Promise.all([
      rows<Member>(supabase.from('members').select('member_id, display_name, email_lower, member_type, status, tier, primary_department_id').order('display_name')),
      rows<{ member_id: string; department_id: string; department_role: string }>(supabase.from('member_departments').select('member_id, department_id, department_role')),
      rows<{ member_id: string; role_code: string; department_id: string | null }>(supabase.from('role_assignments').select('member_id, role_code, department_id').is('revoked_at', null)),
      !orgReader ? Promise.resolve([] as Invite[]) : rows<Invite>(supabase.from('member_invitations').select('invitation_id, member_id, email_lower, display_name, tier, department_ids, status, expires_at, is_founding, emails_paused, email_requested_at').order('created_at', { ascending: false }).range(0, 99)),
      can('hr.onboarding.read') || hrDepts.length > 0 ? rows<{ member_id: string; status: string; review_status: string; member_completed_at: string | null }>(
        supabase.from('onboarding_runs').select('member_id, status, review_status, member_completed_at')) : Promise.resolve([]),
      canAudit ? rows<Audit>(supabase.from('audit_log').select('created_at, module, event_type, actor_member_id, target_member_id, reason').order('created_at', { ascending: false }).range(0, 49)) : Promise.resolve([]),
      // The roles a Council voter can give while inviting (the same list as Council → New appointment).
      councilVoter ? rows<RoleDef>(supabase.from('role_definitions').select('role_code, name, scope_kind').eq('member_type', 'appointed_role').order('name')) : Promise.resolve([]),
      orgReader ? rpc<Coverage[]>('hr_coverage').then((c) => (Array.isArray(c) ? c : [])) : Promise.resolve([] as Coverage[]),
      loadTitles(),
      orgReader ? rows<InviteEmail>(supabase.from('invitation_emails').select('invitation_id, kind, sent_at, failed_at')) : Promise.resolve([] as InviteEmail[]),
      // The quick check after the induction (migration 20270202000100): passed or not, never the answers.
      can('hr.onboarding.read') || hrDepts.length > 0 ? rows<QuickCheckResult>(supabase.from('quick_check_results').select('member_id, passed_at')) : Promise.resolve([] as QuickCheckResult[])
    ]);
    return { members, memberDepts, roles, invites, runs, audit, roleDefs, coverage, titles, inviteEmails, checks };
  }, [canAudit, councilVoter, orgReader, hrDepts.join()]);
  const action = useAction(reload);
  const [editing, setEditing] = useState('');
  // From an accepted applicant (pages/Applicants.tsx): the invite form opens filled in.
  const { state: from } = useLocation() as { state: { invite?: InviteFrom } | null };
  const [inviting, setInviting] = useState(!!from?.invite);
  const [bulk, setBulk] = useState(false);

  if (error && !data) return <div className="page box two-up"><ErrorState message={error} onRetry={() => void reload()} /></div>;
  if (loading && !data) return <PageSkeleton label="Loading members" />;
  const d = data!;
  // Council titles (migration 6700) come first; they are names only.
  const rolesOf = (id: string) => [...titlesOf(id, d.titles), ...describeRoles(rolesBesideTitles(d.roles.filter((r) => r.member_id === id).map((r) => ({ roleCode: r.role_code, departmentId: r.department_id })), titlesOf(id, d.titles)),
    (x) => departmentName(byId, x))].join(' · ');
  const deptsOf = (id: string) => d.memberDepts.filter((x) => x.member_id === id).map((x) => x.department_id);
  const nameOf = (id: string | null) => (id && d.members.find((m) => m.member_id === id)?.display_name) || id || '—';
  const activeDepts = Object.values(byId).filter((x) => x.status === 'active');
  const canManage = can('hr.members.manage');
  const canTier = can('hr.tiers.manage');
  // Department roles (migration 9500): HR, the Executive Council and the Managing Trustee set them.
  const canRole = canManage || profile.roles.some((r) => ['executive_council', 'managing_trustee', 'hr_admin'].includes(r.roleCode));
  const roleIn = (id: string, dept: string) => d.memberDepts.find((x) => x.member_id === id && x.department_id === dept)?.department_role;
  const editMember = d.members.find((m) => m.member_id === editing);
  const closeDrawer = () => { setEditing(''); setInviting(false); setBulk(false); };
  const active = d.members.filter((m) => m.status === 'active').length;
  const away = d.members.filter((m) => m.status === 'inactive' || m.status === 'suspended').length;
  const openInvites = d.invites.filter((i) => i.status === 'invited');
  const pendingReviews = d.runs.filter((r) => r.review_status === 'pending_hr_or_department_review');
  const canReview = can('hr.onboarding.review') || hrDepts.length > 0;
  const hrDeptNames = joinNames(hrDepts.map((x) => departmentName(byId, x)).sort((a, b) => a.localeCompare(b)));
  const soon = Date.now() + 7 * 86400000;
  // What bulk invite checks each pasted email against. An invited member whose invitation has
  // lapsed counts as inactive, because the server sends it again (as "Invite a member" does).
  const openEmails = new Set(openInvites.filter((i) => new Date(i.expires_at).getTime() > Date.now()).map((i) => i.email_lower));
  const known = d.members.map((m) => ({ email: m.email_lower, status: m.status === 'invited' && !openEmails.has(m.email_lower) ? 'inactive' : m.status }));

  return (
    <div className="page box two-up">
      <PageHeader title="Members"
        lead={orgReader ? 'Invite members and keep their departments, status and tier up to date. Every change needs a reason and is audited.'
          : `You are HR for ${hrDeptNames}. These are their members: their records, inductions and activity. HR Leads make changes to records.`}
        action={canManage || joint ? (
          <div className="actions">
            {joint && <Link className="btn btn-secondary" to="/joint-onboarding">Start joint onboarding</Link>}
            {canManage && <button type="button" className="btn btn-secondary" onClick={() => setBulk(true)}>Invite several</button>}
            {canManage && <button type="button" className="btn btn-primary" onClick={() => setInviting(true)}>Invite a member</button>}
          </div>
        ) : undefined} />
      {!editing && !inviting && !bulk && <Notice notice={action.notice} />}
      <section className="stats" aria-label="Summary">
        <div className="stat">
          <span className="stat-label">Active members</span>
          <span className="stat-n">{active}</span>
          <span className="stat-hint">{d.members.length} on the registry</span>
        </div>
        <div className="stat">
          <span className="stat-label">Inactive or suspended</span>
          <span className="stat-n">{away}</span>
          <span className="stat-hint">{away ? 'Not taking part right now' : 'Everyone is active'}</span>
        </div>
        {orgReader && <div className="stat">
          <span className="stat-label">Open invitations</span>
          <span className="stat-n">{openInvites.length}</span>
          <span className="stat-hint">{openInvites.filter((i) => new Date(i.expires_at).getTime() < soon).length} expire within a week</span>
        </div>}
        <div className={`stat${canReview && pendingReviews.length ? ' is-alert' : ''}`}>
          <span className="stat-label">Inductions to review</span>
          <span className="stat-n">{pendingReviews.length}</span>
          <span className="stat-hint">{pendingReviews.length ? 'Finished, waiting for HR' : 'Nothing waiting'}</span>
        </div>
      </section>
      {poster && <BannerCard />}
      {canReview && <OnboardingReviews checks={d.checks} pending={pendingReviews} nameOf={nameOf} me={profile.member.memberId} action={action} />}
      {(editMember || inviting || bulk) && (
        <Drawer label={editMember ? `Edit ${editMember.display_name}` : bulk ? 'Invite several members' : 'Invite a member'} onClose={closeDrawer}>
          <button type="button" className="btn btn-secondary drawer-close" onClick={closeDrawer}>Close<span className="visually-hidden"> the form</span></button>
          <Notice notice={action.notice} />
          {editMember
            ? <EditMember key={editMember.member_id} m={editMember} depts={deptsOf(editMember.member_id)} activeDepts={activeDepts}
                canManage={canManage} canTier={canTier} canRole={canRole} people={d.members}
                roles={Object.fromEntries(deptsOf(editMember.member_id).map((x) => [x, roleIn(editMember.member_id, x) ?? 'volunteer']))} action={action} />
            : bulk ? <BulkInvite activeDepts={activeDepts} known={known} myEmail={profile.member.email} action={action} />
            : <InviteForm activeDepts={activeDepts} action={action} onDone={closeDrawer} roleDefs={d.roleDefs} from={from?.invite} />}
        </Drawer>
      )}

      <section className="card" aria-labelledby="registry-heading">
        <h2 id="registry-heading">Members ({d.members.length})</h2>
        <DataTable caption="Members" headers={['Name', 'Status', 'Type / tier', 'Departments', 'Roles', 'Onboarding', '']} empty="No members yet."
          rows={d.members.map((m) => [
            <>{m.status === 'invited' ? <strong>{m.display_name}</strong> : <Link className="mem-name" to={`/members?person=${encodeURIComponent(m.member_id)}`}>{m.display_name}</Link>}<br /><span className="muted">{m.email_lower}</span></>,
            <Status value={m.status} />,
            m.member_type === 'appointed_role' ? 'Appointed role' : (m.tier ? tierLabel(m.tier) : 'Regular member'),
            deptsOf(m.member_id).map((x) => `${departmentName(byId, x)} (${departmentRoleLabel(roleIn(m.member_id, x))})`).join(', ') || '—',
            rolesOf(m.member_id) || '—',
            humanize(d.runs.find((r) => r.member_id === m.member_id)?.status),
            m.member_id === profile.member.memberId ? '' : (
              <div className="actions">
                {(canManage || canTier || canRole) && m.status !== 'invited' && (
                  <button type="button" className="btn btn-text" onClick={() => setEditing(m.member_id)}>Edit<span className="visually-hidden">: {m.display_name}</span></button>)}
                {councilVoter && (m.status === 'active' || m.status === 'invited') && (
                  <Link className="btn btn-text" to={`/council?appoint=${encodeURIComponent(m.member_id)}`}>Give a role<span className="visually-hidden">: {m.display_name}</span></Link>)}
              </div>)
          ])} />
      </section>

      {can('hr.members.read') ? <ActivityFlags /> : hrDepts.map((x) => <ActivityFlags key={x} department={x} />)}

      {orgReader && <HrCoverage coverage={d.coverage} members={d.members} roles={d.roles} hrLead={hrLead} me={profile.member.memberId}
        activeDepts={activeDepts} action={action} />}

      {orgReader && <section className="card" aria-labelledby="invites-heading">
        <h2 id="invites-heading">Invitations</h2>
        <p className="subtle">Each new invitee gets an email from the admin Gmail within the hour, then up to three reminders until they sign in. Unclaimed invitations expire after 30 days. Cancelled or expired invitations can be reissued from “Invite a member”.{councilVoter ? ' Use “Give a role” to appoint someone before they sign in; the role is ready on their first sign-in.' : ''}</p>
        <DataTable caption="Invitations" headers={['Name', 'Email', 'Tier', 'Departments', 'Status', 'Expires', 'Emails', '']} empty="No invitations."
          rows={d.invites.map((i) => [<>{i.display_name + (i.is_founding ? ' (founding Council)' : '')}{i.status === 'invited' && rolesOf(i.member_id) ? <><br /><span className="muted">Role waiting: {rolesOf(i.member_id)}</span></> : null}</>,
            i.email_lower, i.tier ? tierLabel(i.tier) : '—',
            i.department_ids.map((x) => departmentName(byId, x)).join(', ') || '—', <Status value={i.status} />, formatDate(i.expires_at), emailNote(i, d.inviteEmails),
            i.status === 'invited' && !i.is_founding && (councilVoter || canManage) ? (
              <div className="actions">
                {councilVoter && <Link className="btn btn-text" to={`/council?appoint=${encodeURIComponent(i.member_id)}`}>Give a role<span className="visually-hidden">: {i.display_name}</span></Link>}
                {canManage && <button type="button" className="btn btn-text" disabled={action.busy}
                  onClick={() => void action.run(() => rpc('email_invite_again', { p_member_id: i.member_id }), `${i.display_name} will be emailed within the hour.`)}>Email again<span className="visually-hidden">: {i.display_name}</span></button>}
                {canManage && <button type="button" className="btn btn-text" disabled={action.busy}
                  onClick={() => void action.run(() => rpc('set_invite_emails_paused', { p_member_id: i.member_id, p_paused: !i.emails_paused }),
                    i.emails_paused ? `Emails to ${i.display_name} are back on.` : `No more emails will go to ${i.display_name}.`)}>{i.emails_paused ? 'Restart emails' : 'Stop emails'}<span className="visually-hidden">: {i.display_name}</span></button>}
                {canManage && <CancelInvite key={i.invitation_id} invite={i} action={action} />}
              </div>) : ''])} />
      </section>}

      {canAudit && (
        <section className="card" aria-labelledby="audit-heading">
          <h2 id="audit-heading">Recent audit trail</h2>
          <DataTable caption="Audit trail" headers={['When', 'Module', 'Event', 'By', 'Member', 'Reason']} empty="No audit entries."
            rows={d.audit.map((a) => [formatDateTime(a.created_at), humanize(a.module), eventLabel(a.event_type), nameOf(a.actor_member_id), nameOf(a.target_member_id), a.reason ?? ''])} />
        </section>
      )}
    </div>
  );
}

/**
 * Invite someone as a member at a tier or, for a Council voter, straight into a role. A role
 * goes to the Council for approval at the same time as the invitation; until it is approved
 * the person is a Tier 1 member. If the role request fails, the invitation still stands and
 * "Give a role" on their row tries again.
 */
type InviteFrom = { name: string; email: string; department: string };

function InviteForm({ activeDepts, action, onDone, roleDefs, from }: {
  activeDepts: Department[]; action: ReturnType<typeof useAction>; onDone: () => void; roleDefs: RoleDef[]; from?: InviteFrom;
}) {
  const [name, setName] = useState(from?.name ?? '');
  const [email, setEmail] = useState(from?.email ?? '');
  const [joinsAs, setJoinsAs] = useState<'member' | 'role'>('member');
  const [tier, setTier] = useState('tier_1');
  const [role, setRole] = useState('');
  const [depts, setDepts] = useState<string[]>(from ? [from.department] : []);
  const [primary, setPrimary] = useState('');
  const [reason, setReason] = useState(from ? 'Accepted after applying to join.' : '');
  const primaryValue = depts.includes(primary) ? primary : depts[0] ?? '';
  const withRole = joinsAs === 'role' && roleDefs.length > 0;
  const roleValue = role || roleDefs[0]?.role_code || '';
  const roleDef = roleDefs.find((r) => r.role_code === roleValue);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    let memberId = '';
    const ok = await action.run(async () => {
      const r = await rpc<{ memberId: string }>('admin_create_invitation', { p_display_name: name, p_email: email, p_tier: withRole ? 'tier_1' : tier,
        p_department_ids: depts, p_primary_department_id: primaryValue, p_reason: reason });
      memberId = r.memberId;
    }, 'Invitation created. They can now sign in with that Google account.');
    if (!ok) return;
    onDone();
    if (withRole && memberId) {
      await action.run(() => rpc('council_request_appointment', {
        p_action: 'appoint', p_target: memberId, p_role_code: roleValue,
        p_department_ids: roleDef?.scope_kind === 'department' ? depts : [], p_reason: reason, p_return_tier: null
      }), `Invitation created, and ${roleDef?.name ?? 'the role'} sent to the Council for approval. The role is ready on their first sign-in once approved.`);
    }
  }
  return (
    <>
      <h2>Invite a member</h2>
        {activeDepts.length === 0 ? <p className="muted">Create a department first.</p> : (
          <form className="form" onSubmit={(e) => void submit(e)}>
            <div className="form-row">
              <Field label="Full name"><input type="text" value={name} onChange={(e) => setName(e.target.value)} minLength={2} maxLength={100} required /></Field>
              <Field label="Google email"><input type="email" value={email} onChange={(e) => setEmail(e.target.value)} maxLength={180} required /></Field>
            </div>
            {roleDefs.length > 0 && (
              <fieldset className="checkbox-group">
                <legend className="field-label">Joins as</legend>
                <label className="check-row"><input type="radio" name="joins-as" checked={joinsAs === 'member'} onChange={() => setJoinsAs('member')} /><span>A member, at a tier</span></label>
                <label className="check-row"><input type="radio" name="joins-as" checked={joinsAs === 'role'} onChange={() => setJoinsAs('role')} /><span>A role, such as a department manager or director</span></label>
              </fieldset>
            )}
            {withRole ? (
              <Field label="Role" hint={roleDef?.scope_kind === 'department' ? 'They lead the departments you tick below.' : 'Goes to the Council for approval with the invitation.'}>
                <select value={roleValue} onChange={(e) => setRole(e.target.value)}>{roleDefs.map((r) => <option key={r.role_code} value={r.role_code}>{r.name}</option>)}</select>
              </Field>
            ) : (
              <Field label="Tier">
                <select value={tier} onChange={(e) => setTier(e.target.value)}>{TIERS.map((t) => <option key={t} value={t}>{TIER_LABELS[t]}</option>)}</select>
              </Field>
            )}
            <DeptPicker activeDepts={activeDepts} value={depts} onChange={setDepts} />
            {depts.length > 1 && (
              <Field label="Primary department">
                <select value={primaryValue} onChange={(e) => setPrimary(e.target.value)}>
                  {depts.map((x) => <option key={x} value={x}>{activeDepts.find((d) => d.department_id === x)?.name ?? x}</option>)}
                </select>
              </Field>
            )}
            <Field label="Reason" hint="10+ characters. Recorded in the audit trail.">
              <textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={2} minLength={10} maxLength={1000} required />
            </Field>
            <button type="submit" className="btn btn-primary" disabled={action.busy || depts.length === 0}>{withRole ? 'Invite and request the role' : 'Create invitation'}</button>
          </form>
        )}
    </>
  );
}

function EditMember({ m, depts, activeDepts, canManage, canTier, canRole, roles, people, action }: {
  m: Member; depts: string[]; activeDepts: Department[]; canManage: boolean; canTier: boolean;
  canRole: boolean; roles: Record<string, string>; people: { member_id: string; display_name: string }[];
  action: ReturnType<typeof useAction>;
}) {
  const [nextDepts, setNextDepts] = useState(depts);
  const [primary, setPrimary] = useState(m.primary_department_id ?? '');
  const [status, setStatus] = useState(m.status);
  const [tier, setTier] = useState(m.tier ?? 'tier_1');
  const [reason, setReason] = useState('');
  const regular = m.member_type === 'regular_member';
  const primaryValue = nextDepts.includes(primary) ? primary : nextDepts[0] ?? '';
  const save = (fn: string, params: Record<string, unknown>, text: string) =>
    void action.run(() => rpc(fn, { p_member_id: m.member_id, p_reason: reason, ...params }), text);

  return (
    <>
      <h2>Edit {m.display_name}</h2>
      <p className="subtle">{m.email_lower}</p>
      <Field label="Reason for the change" hint="10+ characters. Needed for department, status and tier changes.">
        <input type="text" value={reason} onChange={(e) => setReason(e.target.value)} minLength={10} maxLength={1000} />
      </Field>
      {canManage && (
        <div className="form">
          <h3>Departments</h3>
          <DeptPicker activeDepts={activeDepts} value={nextDepts} onChange={setNextDepts} />
          {nextDepts.length > 1 && (
            <Field label="Primary department">
              <select value={primaryValue} onChange={(e) => setPrimary(e.target.value)}>
                {nextDepts.map((x) => <option key={x} value={x}>{activeDepts.find((d) => d.department_id === x)?.name ?? x}</option>)}
              </select>
            </Field>
          )}
          <button type="button" className="btn btn-secondary" disabled={action.busy || nextDepts.length === 0}
            onClick={() => save('hr_update_member_departments', { p_department_ids: nextDepts, p_primary_department_id: primaryValue }, 'Departments updated.')}>
            Save departments</button>
        </div>
      )}
      {canRole && m.status === 'active' && depts.length > 0 && (
        <div className="form">
          <h3>Role in each department</h3>
          <p className="subtle">How they show on each department's board. Oversight keeps their access but hides them from the board. This gives no extra powers.</p>
          {depts.map((x) => (
            <Field key={x} label={activeDepts.find((dd) => dd.department_id === x)?.name ?? x}>
              <select value={roles[x] ?? 'volunteer'} disabled={action.busy}
                onChange={(e) => void action.run(() => rpc('set_department_role', { p_member_id: m.member_id, p_department_id: x, p_role: e.target.value }),
                  'Department role updated.')}>
                {DEPARTMENT_ROLES.map((r) => <option key={r.value} value={r.value}>{r.label} · {r.hint}</option>)}
              </select>
            </Field>
          ))}
        </div>
      )}
      {canManage && regular && (
        <div className="form">
          <h3>Status</h3>
          <Field label="Status">
            <select value={status} onChange={(e) => setStatus(e.target.value)}>
              {['active', 'inactive', 'suspended'].map((s) => <option key={s} value={s}>{humanize(s)}</option>)}
            </select>
          </Field>
          <button type="button" className="btn btn-secondary" disabled={action.busy} onClick={() => save('hr_set_member_status', { p_status: status }, 'Status updated.')}>Save status</button>
        </div>
      )}
      {canManage && regular && <Handover memberId={m.member_id} people={people} />}
      {canTier && regular && (
        <div className="form">
          <h3>Tier</h3>
          <Field label="Tier" hint="Tiers change one step at a time.">
            <select value={tier} onChange={(e) => setTier(e.target.value)}>{TIERS.map((t) => <option key={t} value={t}>{TIER_LABELS[t]}</option>)}</select>
          </Field>
          <button type="button" className="btn btn-secondary" disabled={action.busy} onClick={() => save('hr_change_member_tier', { p_tier: tier }, 'Tier updated.')}>Save tier</button>
        </div>
      )}
      {!regular && <p className="muted">Appointed members' roles and status change through the Executive Council.</p>}
    </>
  );
}

/** "Cancel invite" for an unclaimed invitation (old Administration Centre), with a reason. */
function CancelInvite({ invite, action }: { invite: Invite; action: ReturnType<typeof useAction> }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  if (!open) return <button type="button" className="btn btn-text" onClick={() => setOpen(true)}>Cancel invite<span className="visually-hidden">: {invite.display_name}</span></button>;
  return (
    <form className="form" onSubmit={(e) => { e.preventDefault(); void action.run(() => rpc('admin_cancel_member_invitation', { p_member_id: invite.member_id, p_reason: reason }),
      `Invitation for ${invite.display_name} cancelled. It can be reissued later.`); }}>
      <Field label="Reason (10+ characters)"><input type="text" value={reason} onChange={(e) => setReason(e.target.value)} minLength={10} maxLength={1000} required /></Field>
      <div className="actions">
        <button type="submit" className="btn btn-danger" disabled={action.busy}>Cancel invitation</button>
        <button type="button" className="btn btn-text" onClick={() => setOpen(false)}>Keep it</button>
      </div>
    </form>
  );
}

/** HR's onboarding review queue (HR.gs apiHRReviewOnboarding). */
function OnboardingReviews({ pending, nameOf, me, action, checks }: {
  checks: QuickCheckResult[];
  pending: { member_id: string; member_completed_at: string | null }[]; nameOf: (id: string | null) => string; me: string;
  action: ReturnType<typeof useAction>;
}) {
  return (
    <section className="card" aria-labelledby="onboarding-review-heading">
      <h2 id="onboarding-review-heading">Onboarding awaiting review ({pending.length})</h2>
      {pending.length === 0 ? <p className="muted">No completed inductions are waiting for review.</p> : (
        <ul className="item-list">{pending.map((r) => <OnboardingReviewItem key={r.member_id} check={checks.find((c) => c.member_id === r.member_id)} run={r} who={nameOf(r.member_id)} isMe={r.member_id === me} action={action} />)}</ul>
      )}
    </section>
  );
}

function OnboardingReviewItem({ run, who, isMe, action, check }: {
  check: QuickCheckResult | undefined;
  run: { member_id: string; member_completed_at: string | null }; who: string; isMe: boolean; action: ReturnType<typeof useAction>;
}) {
  const [note, setNote] = useState('');
  const go = (decision: 'approve' | 'request_changes') => void action.run(() => rpc('hr_review_onboarding', { p_member_id: run.member_id, p_decision: decision, p_note: note }),
    decision === 'approve' ? `${who}'s induction approved.` : `Changes requested from ${who}.`);
  return (
    <li className="item">
      <div className="item-head"><h3>{who}</h3><span className="muted">finished {formatDate(run.member_completed_at)}</span></div>
      <p className="muted">Quick check: {check?.passed_at ? `passed ${formatDate(check.passed_at)}` : check ? 'tried, not passed yet' : 'not taken yet'}</p>
      {isMe ? <p className="muted">Someone else must review your own induction.</p> : (
        <div className="form">
          <Field label="Note" hint="Required when requesting changes (10+ characters)."><textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} maxLength={1000} /></Field>
          <div className="actions">
            <button type="button" className="btn btn-primary" disabled={action.busy} onClick={() => go('approve')}>Approve<span className="visually-hidden">: {who}</span></button>
            <button type="button" className="btn btn-secondary" disabled={action.busy} onClick={() => go('request_changes')}>Request changes<span className="visually-hidden">: {who}</span></button>
          </div>
        </div>
      )}
    </li>
  );
}

type Coverage = { departmentId: string; name: string; hr: { memberId: string; name: string; since: string }[]; gapSince: string | null };

/**
 * HR coverage (migration 6600): every active department and its Department HR, so a gap shows
 * (HR Director KPI: every department has an HR member; a gap is filled within 2 weeks). The HR
 * Lead sets who is Department HR for which departments here, with a reason; the Council can also
 * appoint the role through its usual workflow.
 */
function HrCoverage({ coverage, members, roles, hrLead, me, activeDepts, action }: {
  coverage: Coverage[]; members: Member[]; roles: { member_id: string; role_code: string; department_id: string | null }[];
  hrLead: boolean; me: string; activeDepts: Department[]; action: ReturnType<typeof useAction>;
}) {
  const gaps = coverage.filter((c) => c.hr.length === 0).length;
  const overdue = (c: Coverage) => c.gapSince !== null && Date.now() - new Date(c.gapSince).getTime() > 14 * 86400000;
  return (
    <section className="card" aria-labelledby="hr-coverage-heading">
      <h2 id="hr-coverage-heading">HR coverage</h2>
      <p className="subtle">
        Each department’s Department HR looks after its members: records, leave, inductions and conduct notes.
        {gaps ? ` ${gaps} ${gaps === 1 ? 'department has' : 'departments have'} no Department HR yet.` : ' Every department is covered.'}
      </p>
      <DataTable caption="HR coverage" headers={['Department', 'Department HR']} empty="No active departments."
        rows={coverage.map((c) => [
          c.name,
          c.hr.length ? c.hr.map((h) => h.name).join(', ')
            : <span className={overdue(c) ? 'is-alert' : 'muted'}>{c.gapSince ? `None since ${formatDate(c.gapSince)}${overdue(c) ? ', over 2 weeks' : ''}` : 'None yet'}</span>
        ])} />
      {hrLead && <SetDepartmentHr members={members} roles={roles} me={me} activeDepts={activeDepts} action={action} />}
    </section>
  );
}

function SetDepartmentHr({ members, roles, me, activeDepts, action }: {
  members: Member[]; roles: { member_id: string; role_code: string; department_id: string | null }[];
  me: string; activeDepts: Department[]; action: ReturnType<typeof useAction>;
}) {
  const [who, setWho] = useState('');
  const [depts, setDepts] = useState<string[]>([]);
  const [tier, setTier] = useState('tier_1');
  const [reason, setReason] = useState('');
  const choices = members.filter((m) => m.status === 'active' && m.member_id !== me);
  const current = (id: string) => roles.filter((r) => r.member_id === id && r.role_code === 'department_hr' && r.department_id).map((r) => r.department_id!);
  const otherAppointed = roles.some((r) => r.member_id === who && !['regular_member', 'department_hr'].includes(r.role_code));
  const ending = who !== '' && depts.length === 0;
  const pick = (id: string) => { setWho(id); setDepts(current(id)); };
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const ok = await action.run(() => rpc('hr_set_department_hr', {
      p_member_id: who, p_department_ids: depts, p_reason: reason, p_return_tier: ending && !otherAppointed ? tier : null
    }), ending ? 'Department HR ended.' : 'Department HR updated. They see their departments’ members from their next page load.');
    if (ok) { setWho(''); setDepts([]); setReason(''); }
  }
  return (
    <form className="form" onSubmit={(e) => void submit(e)}>
      <h3>Set Department HR</h3>
      <Field label="Member" hint="Their current Department HR departments are ticked below.">
        <select value={who} onChange={(e) => pick(e.target.value)} required>
          <option value="">Choose a member</option>
          {choices.map((m) => <option key={m.member_id} value={m.member_id}>{m.display_name}</option>)}
        </select>
      </Field>
      {who && (
        <>
          <DeptPicker activeDepts={activeDepts} value={depts} onChange={setDepts} legend="HR for"
            hint="Tick every department they look after. Untick all to end the role." />
          {ending && !otherAppointed && current(who).length > 0 && (
            <Field label="Tier they return to" hint="They hold no other appointed role.">
              <select value={tier} onChange={(e) => setTier(e.target.value)}>{TIERS.map((t) => <option key={t} value={t}>{TIER_LABELS[t]}</option>)}</select>
            </Field>
          )}
          <Field label="Reason" hint="10+ characters. Recorded in the audit trail.">
            <textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={2} minLength={10} maxLength={1000} required />
          </Field>
          <button type="submit" className="btn btn-primary" disabled={action.busy}>{ending ? 'End Department HR' : 'Save Department HR'}</button>
        </>
      )}
    </form>
  );
}
