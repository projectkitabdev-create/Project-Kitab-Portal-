import { useProfile } from '../lib/session';
import { ROLE_LABELS, TIER_LABELS } from '../lib/labels';
import { departmentName, useDepartments } from '../lib/useDepartments';

export function ProfilePage() {
  const profile = useProfile();
  const { byId } = useDepartments();
  const m = profile.member;
  const appointed = profile.roles.filter((r) => r.roleCode !== 'regular_member');

  return (
    <div className="page">
      <header className="page-header">
        <h1>{m.displayName}</h1>
        <p className="page-context">My profile</p>
        <p className="lead">This is how Project Kitab currently records your membership. Only HR can change these details.</p>
      </header>

      <section className="card" aria-labelledby="membership-heading">
        <h2 id="membership-heading">Membership</h2>
        <dl className="facts">
          <dt>Google account</dt><dd>{m.email}</dd>
          <dt>Member ID</dt><dd>{m.memberId}</dd>
          <dt>Membership type</dt><dd>{m.memberType === 'appointed_role' ? 'Appointed role' : 'Regular member'}</dd>
          {m.tier && (<><dt>Tier</dt><dd>{TIER_LABELS[m.tier] ?? m.tier}</dd></>)}
          <dt>Primary department</dt><dd>{departmentName(byId, m.primaryDepartmentId)}</dd>
          <dt>Departments</dt>
          <dd>{profile.departments.length ? profile.departments.map((d) => departmentName(byId, d)).join(', ') : 'None yet'}</dd>
        </dl>
      </section>

      <section className="card" aria-labelledby="roles-heading">
        <h2 id="roles-heading">Appointed roles</h2>
        {appointed.length === 0 ? (
          <p className="muted">You have no appointed roles. Appointments are made by the Executive Council.</p>
        ) : (
          <ul>
            {appointed.map((r) => (
              <li key={`${r.roleCode}-${r.departmentId ?? 'org'}`}>
                {ROLE_LABELS[r.roleCode] ?? r.roleCode}
                {r.departmentId ? ` · ${departmentName(byId, r.departmentId)}` : ' · organisation-wide'}
              </li>
            ))}
          </ul>
        )}
        <details>
          <summary>What can I do in the portal? ({new Set(profile.capabilities.map((c) => c.code)).size} permissions)</summary>
          <ul>
            {[...new Set(profile.capabilities.map((c) => c.code))].sort().map((c) => <li key={c}><code>{c}</code></li>)}
          </ul>
        </details>
      </section>
    </div>
  );
}
