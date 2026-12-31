import { useState } from 'react';
import { supabase } from '../lib/supabase';
import { useProfile, useSession } from '../lib/session';
import { formatDate, rows, rpc, useAction, useLoad } from '../lib/data';
import { plainWords } from '../lib/labels';
import { Field, Notice, Status } from '../components/Ui';
import { SkeletonList } from '../components/Skeleton';

type Role = { role_code: string; name: string; description: string; member_type: string; template_version: number };
type Cap = { capability_code: string; label: string; capability_group: string };
type Pair = { role_code: string; capability_code: string };
type Request = {
  request_id: string; role_code: string; base_template_version: number; proposed_capability_codes: string[]; proposed_name: string | null;
  proposed_description: string | null; status: string; requested_by_member_id: string; reason: string; review_note: string | null; created_at: string;
};
type Data = { roles: Role[]; caps: Cap[]; current: Pair[]; allowed: Pair[]; requests: Request[] };
type Action = ReturnType<typeof useAction>;

/**
 * Role permission templates (old Administration Centre "Access templates").
 * Decision D1: a role's template is the access of everyone holding it, so every change
 * is a request that a different Executive Council voter must approve.
 */
export function RoleTemplates() {
  const profile = useProfile();
  const { can } = useSession();
  const canRequest = can('hr.members.manage');
  const voter = profile.roles.some((r) => r.roleCode === 'executive_council') && can('admin.members.manage');
  const { data, loading, reload } = useLoad<Data>(async () => {
    const [roles, caps, current, allowed, requests] = await Promise.all([
      rows<Role>(supabase.from('role_definitions').select('role_code, name, description, member_type, template_version').order('name')),
      rows<Cap>(supabase.from('capabilities').select('capability_code, label, capability_group').order('capability_group').order('capability_code')),
      rows<Pair>(supabase.from('role_capabilities').select('role_code, capability_code')),
      rows<Pair>(supabase.from('role_allowed_capabilities').select('role_code, capability_code')),
      rows<Request>(supabase.from('role_template_change_requests').select('*').order('created_at', { ascending: false }).range(0, 29))
    ]);
    return { roles, caps, current, allowed, requests };
  }, []);
  const action = useAction(reload);
  if (loading && !data) return <SkeletonList label="Loading role templates" />;
  if (!data) return null;
  const roleName = (code: string) => data.roles.find((r) => r.role_code === code)?.name ?? plainWords(code);
  const capLabel = (code: string) => data.caps.find((c) => c.capability_code === code)?.label ?? plainWords(code);
  const mine = (code: string) => profile.roles.some((r) => r.roleCode === code) && code !== 'regular_member';

  return (
    <section className="card" aria-labelledby="templates-roles-heading">
      <h2 id="templates-roles-heading">Role permission templates</h2>
      <p className="muted">A role's template is the access of everyone who holds that role. Changes are requested here and only take effect when a different Executive Council member approves. The Executive Council template is locked.</p>
      <Notice notice={action.notice} />
      <ul className="item-list">
        {data.roles.map((r) => {
          const held = data.current.filter((p) => p.role_code === r.role_code).map((p) => p.capability_code);
          return (
            <li key={r.role_code} className="item">
              <div className="item-head"><h3>{r.name}</h3><span className="muted">version {r.template_version}</span>{r.role_code === 'executive_council' && <Status value="locked" />}</div>
              <p className="muted">{r.description}</p>
              <details><summary>{held.length} {held.length === 1 ? 'permission' : 'permissions'}<span className="visually-hidden">: {r.name}</span></summary>
                <ul className="plain-list">{held.sort().map((c) => <li key={c}>{capLabel(c)}</li>)}</ul>
              </details>
            </li>
          );
        })}
      </ul>

      {canRequest && <RequestForm data={data} mine={mine} action={action} />}

      <h3>Change requests</h3>
      {data.requests.length === 0 ? <p className="muted">No change requests yet.</p> : (
        <ul className="item-list">
          {data.requests.map((q) => {
            const before = data.current.filter((p) => p.role_code === q.role_code).map((p) => p.capability_code);
            const added = q.proposed_capability_codes.filter((c) => !before.includes(c));
            const removed = before.filter((c) => !q.proposed_capability_codes.includes(c));
            return (
              <li key={q.request_id} className="item">
                <div className="item-head"><h4>{roleName(q.role_code)}</h4><Status value={q.status} /></div>
                <p>{q.reason}</p>
                <p className="muted">Requested {formatDate(q.created_at)} by {q.requested_by_member_id} · against version {q.base_template_version}
                  {q.proposed_name ? ` · new name: ${q.proposed_name}` : ''}</p>
                {q.status === 'pending_approval' && (
                  <p className="muted">{added.length ? `Adds: ${added.map(capLabel).join('; ')}. ` : ''}{removed.length ? `Removes: ${removed.map(capLabel).join('; ')}.` : ''}
                    {!added.length && !removed.length ? 'No permission changes (name or description only).' : ''}</p>
                )}
                {q.review_note && <p className="quote"><strong>Council note:</strong> {q.review_note}</p>}
                {q.status === 'pending_approval' && voter && q.requested_by_member_id !== profile.member.memberId && !mine(q.role_code) && (
                  <Review id={q.request_id} action={action} />
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

function RequestForm({ data, mine, action }: { data: Data; mine: (code: string) => boolean; action: Action }) {
  const choices = data.roles.filter((r) => r.role_code !== 'executive_council' && !mine(r.role_code));
  const [roleCode, setRoleCode] = useState(choices[0]?.role_code ?? '');
  const role = choices.find((r) => r.role_code === roleCode) ?? choices[0];
  const allowed = data.allowed.filter((p) => p.role_code === role?.role_code).map((p) => p.capability_code);
  const [picked, setPicked] = useState<string[] | null>(null);
  const current = data.current.filter((p) => p.role_code === role?.role_code).map((p) => p.capability_code);
  const selected = picked ?? current;
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [reason, setReason] = useState('');
  if (!role) return null;
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const ok = await action.run(() => rpc('admin_request_role_template_change', { p_role_code: role.role_code, p_capability_codes: selected,
      p_name: name || null, p_description: description || null, p_reason: reason }), 'Change requested. A different Council member must approve it.');
    if (ok) { setPicked(null); setName(''); setDescription(''); setReason(''); }
  }
  return (
    <details>
      <summary>Request a template change</summary>
      <form className="form" onSubmit={(e) => void submit(e)}>
        <Field label="Role" hint="You cannot request changes to a role you hold.">
          <select value={role.role_code} onChange={(e) => { setRoleCode(e.target.value); setPicked(null); }}>
            {choices.map((r) => <option key={r.role_code} value={r.role_code}>{r.name}</option>)}
          </select>
        </Field>
        <fieldset className="checkbox-group">
          <legend className="field-label">Permissions this role may hold</legend>
          {allowed.sort().map((c) => (
            <label key={c} className="check-row"><input type="checkbox" checked={selected.includes(c)}
              onChange={(e) => setPicked(e.target.checked ? [...selected, c] : selected.filter((x) => x !== c))} />
              <span>{data.caps.find((k) => k.capability_code === c)?.label ?? plainWords(c)}</span></label>
          ))}
        </fieldset>
        <div className="form-row">
          <Field label="New name (optional)"><input type="text" value={name} onChange={(e) => setName(e.target.value)} minLength={3} maxLength={100} placeholder={role.name} /></Field>
          <Field label="New description (optional)"><input type="text" value={description} onChange={(e) => setDescription(e.target.value)} minLength={10} maxLength={500} /></Field>
        </div>
        <Field label="Reason" hint="10+ characters. Recorded in the audit trail."><textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={2} minLength={10} maxLength={1000} required /></Field>
        <button type="submit" className="btn btn-primary" disabled={action.busy}>Request change</button>
      </form>
    </details>
  );
}

function Review({ id, action }: { id: string; action: Action }) {
  const [note, setNote] = useState('');
  const go = (decision: 'approve' | 'reject') => void action.run(() => rpc('council_review_role_template_change', { p_request_id: id, p_decision: decision, p_note: note }),
    decision === 'approve' ? 'Template updated for everyone holding the role.' : 'Change request declined.');
  return (
    <div className="form">
      <Field label="Council note" hint="10+ characters."><textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} /></Field>
      <div className="actions">
        <button type="button" className="btn btn-primary" disabled={action.busy} onClick={() => go('approve')}>Approve</button>
        <button type="button" className="btn btn-danger" disabled={action.busy} onClick={() => go('reject')}>Reject</button>
      </div>
    </div>
  );
}
