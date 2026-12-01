// Members (HR / Administration): registry, invitations, department membership,
// status and tier changes, onboarding progress and the audit trail.
import { db, h, card, muted, rpc, select, act, can, hasRole, me, fmtDate, pill, label, deptName, field, select_,
  multiSelect, selectedValues, deptOptions, table } from '../core.js';

let openMember = null;

export default {
  id: 'members',
  title: 'Members',
  visible: () => can('hr.members.read') || can('admin.members.read'),
  async render({ refresh }) {
    const canManage = can('hr.members.manage');
    const canTier = can('hr.tiers.manage');
    const canAudit = can('hr.audit.read') || ((hasRole('executive_council') || hasRole('managing_trustee')) && can('admin.members.read'));
    const [members, memberDepts, roles, invites, runs, audit] = await Promise.all([
      select(db.from('members').select('member_id,display_name,email_lower,member_type,status,tier,primary_department_id,linked_at,created_at').order('display_name')),
      select(db.from('member_departments').select('member_id,department_id')),
      select(db.from('role_assignments').select('member_id,role_code,department_id').is('revoked_at', null)),
      select(db.from('member_invitations').select('invitation_id,email_lower,display_name,tier,department_ids,status,expires_at,created_at').order('created_at', { ascending: false }).range(0, 99)),
      can('hr.onboarding.read') ? select(db.from('onboarding_runs').select('member_id,status,review_status,member_completed_at')) : Promise.resolve([]),
      canAudit ? select(db.from('audit_log').select('created_at,module,event_type,actor_member_id,target_member_id,reason').order('created_at', { ascending: false }).range(0, 49)) : Promise.resolve([]),
    ]);
    const deptsOf = (id) => memberDepts.filter((x) => x.member_id === id).map((x) => x.department_id);
    const rolesOf = (id) => roles.filter((x) => x.member_id === id);
    const runOf = (id) => runs.find((r) => r.member_id === id);
    const nameOf = (id) => (members.find((m) => m.member_id === id) || {}).display_name || id || '—';

    // ---------------------------------------------------------------- invite
    let inviteCard = null;
    if (canManage) {
      const name = h('input', { type: 'text', minlength: 2, maxlength: 100, required: true });
      const email = h('input', { type: 'email', maxlength: 180, required: true });
      const tier = select_([['tier_1', 'Tier 1'], ['tier_2', 'Tier 2'], ['tier_3', 'Tier 3']], 'tier_1');
      const depts = multiSelect(deptOptions(true), []);
      const primary = select_(deptOptions(true), null);
      const reason = h('textarea', { rows: 2, minlength: 10, maxlength: 1000, required: true });
      inviteCard = card('Invite a member', deptOptions(true).length ? h('form', { class: 'inline-form', onsubmit: (e) => { e.preventDefault();
        act(() => rpc('admin_create_invitation', { p_display_name: name.value, p_email: email.value, p_tier: tier.value,
          p_department_ids: selectedValues(depts), p_primary_department_id: primary.value, p_reason: reason.value }),
        'Invitation created. They can now sign in with that Google account.', refresh); } },
        h('div', { class: 'row' }, field('Display name', name), field('Google email', email)),
        h('div', { class: 'row' }, field('Tier', tier), field('Primary department', primary)),
        field('Departments', depts, 'Hold Ctrl (or Cmd) to choose several; must include the primary.'),
        field('Reason', reason),
        h('button', { type: 'submit' }, 'Create invitation')) : muted('Create a department first.'));
    }

    // ---------------------------------------------------------------- registry
    const registry = card('Members (' + members.length + ')', table(['Name', 'Status', 'Type / tier', 'Departments', 'Roles', 'Onboarding', ''],
      members.map((m) => [
        h('span', null, m.display_name, h('br'), h('small', { class: 'muted' }, m.email_lower)),
        pill(m.status), label(m.member_type) + (m.tier ? ' / ' + label(m.tier) : ''),
        deptsOf(m.member_id).map(deptName).join(', ') || '—',
        rolesOf(m.member_id).map((r) => label(r.role_code) + (r.department_id ? ' (' + deptName(r.department_id) + ')' : '')).join(', ') || '—',
        runOf(m.member_id) ? label(runOf(m.member_id).status) : '—',
        (canManage || canTier) && m.member_id !== me() && m.status !== 'invited'
          ? h('button', { type: 'button', class: 'link', onclick: () => { openMember = openMember === m.member_id ? null : m.member_id; refresh(); } },
              openMember === m.member_id ? 'Close' : 'Edit') : '',
      ])));

    // ---------------------------------------------------------------- edit one member
    let editCard = null;
    const m = members.find((x) => x.member_id === openMember);
    if (m) {
      const reason = () => window.prompt('Reason for this change (10+ characters)');
      const depts = multiSelect(deptOptions(true), deptsOf(m.member_id));
      const primary = select_(deptOptions(true), m.primary_department_id);
      const status = select_([['active', 'Active'], ['inactive', 'Inactive'], ['suspended', 'Suspended']], m.status);
      const tier = select_([['tier_1', 'Tier 1'], ['tier_2', 'Tier 2'], ['tier_3', 'Tier 3']], m.tier);
      editCard = card('Edit ' + m.display_name,
        canManage ? h('div', { class: 'inline-form' }, h('h3', null, 'Departments'),
          h('div', { class: 'row' }, field('Departments', depts), field('Primary', primary)),
          h('button', { type: 'button', onclick: () => { const r = reason(); if (r !== null) act(() => rpc('hr_update_member_departments',
            { p_member_id: m.member_id, p_department_ids: selectedValues(depts), p_primary_department_id: primary.value, p_reason: r }),
            'Departments updated.', refresh); } }, 'Save departments')) : null,
        canManage && m.member_type === 'regular_member' ? h('div', { class: 'inline-form' }, h('h3', null, 'Status'), field('Status', status),
          h('button', { type: 'button', onclick: () => { const r = reason(); if (r !== null) act(() => rpc('hr_set_member_status',
            { p_member_id: m.member_id, p_status: status.value, p_reason: r }), 'Status updated.', refresh); } }, 'Save status')) : null,
        canTier && m.member_type === 'regular_member' ? h('div', { class: 'inline-form' }, h('h3', null, 'Tier'), field('Tier', tier, 'One step at a time.'),
          h('button', { type: 'button', onclick: () => { const r = reason(); if (r !== null) act(() => rpc('hr_change_member_tier',
            { p_member_id: m.member_id, p_tier: tier.value, p_reason: r }), 'Tier updated.', refresh); } }, 'Save tier')) : null,
        m.member_type !== 'regular_member' ? muted('Appointed members change status and roles through the Executive Council.') : null);
    }

    const inviteList = card('Invitations', table(['Name', 'Email', 'Tier', 'Departments', 'Status', 'Expires'],
      invites.map((i) => [i.display_name, i.email_lower, label(i.tier), i.department_ids.map(deptName).join(', '), pill(i.status), fmtDate(i.expires_at)]),
      'No invitations.'));

    const auditCard = canAudit ? card('Recent audit trail', table(['When', 'Module', 'Event', 'By', 'Member', 'Reason'],
      audit.map((a) => [fmtDate(a.created_at, true), label(a.module), a.event_type, nameOf(a.actor_member_id), nameOf(a.target_member_id), a.reason || '']),
      'No audit entries.')) : null;

    return [editCard, inviteCard, registry, inviteList, auditCard].filter(Boolean);
  },
};
