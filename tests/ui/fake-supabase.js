// TEST-ONLY stand-in for supabase-js, used by the local smoke page (/__smoke/ on
// scripts/serve-web.mjs). Synthetic data; never deployed (it lives outside web/).
// Every api.* call is recorded in window.__rpcCalls so a test can check what a button sent.
(function () {
  const caps = (codes, dept) => codes.map((code) => ({ code, departmentId: dept || null }));
  const profile = {
    ok: true,
    member: { memberId: 'PK-ME', displayName: 'Synthetic Admin', email: 'admin@example.org',
      memberType: 'appointed_role', tier: null, primaryDepartmentId: 'dept_a' },
    departments: ['dept_a'],
    roles: [{ roleCode: 'regular_member' }, { roleCode: 'executive_council' }, { roleCode: 'department_manager', departmentId: 'dept_a' }],
    capabilities: [
      ...caps(['org.overview.read', 'department.workspace.read', 'onboarding.read.self', 'onboarding.complete.self', 'work.read.self',
        'work.start.self', 'work.submit.self', 'volunteer.hours.read.self', 'volunteer.hours.submit.self', 'admin.members.read',
        'admin.members.manage', 'hr.members.read', 'hr.members.manage', 'hr.tiers.manage', 'hr.onboarding.read', 'hr.audit.read',
        'hr.volunteering.read', 'work.read.all', 'work.assign.all', 'work.review.all', 'volunteer.hours.review.managers',
        'volunteer.hours.review.executive', 'campaigns.read.all']),
      ...caps(['work.read.department', 'work.assign.department', 'work.review.department', 'volunteer.hours.review.department'], 'dept_a'),
    ],
    unreadNotifications: 1,
  };
  const now = new Date().toISOString();
  const rows = {
    departments: [
      { department_id: 'dept_a', division_id: 'programmes', name: 'Department A', status: 'active' },
      { department_id: 'dept_b', division_id: 'programmes', name: 'Department B', status: 'active' }],
    notifications: [
      { notification_id: 'NTF-1', title: 'Welcome to Project Kitab', body: 'Open Onboarding to begin.', is_read: false, created_at: now, priority: 'normal' },
      { notification_id: 'NTF-2', title: 'Older note', body: 'Already read.', is_read: true, created_at: now, priority: 'normal' }],
    work_assignments: [
      { assignment_id: 'WA-1', member_id: 'PK-ME', department_id: 'dept_a', title: 'Draft the newsletter', description: 'Write the December newsletter.',
        priority: 'high', status: 'changes_requested', due_date: '2026-12-15', assigned_at: now, submission_count: 1 },
      { assignment_id: 'WA-2', member_id: 'PK-M1', department_id: 'dept_a', title: 'Count the books', description: 'Stock-take of the library shelf.',
        priority: 'normal', status: 'submitted', due_date: null, assigned_at: now, submission_count: 1 }],
    work_submissions: [
      { submission_id: 'S-1', assignment_id: 'WA-1', member_id: 'PK-ME', department_id: 'dept_a', revision_number: 1, note: 'First draft',
        evidence_url: 'https://example.org/draft', submitted_at: now, review_status: 'changes_requested', review_note: 'Add the dates.' },
      { submission_id: 'S-2', assignment_id: 'WA-2', member_id: 'PK-M1', department_id: 'dept_a', revision_number: 1, note: '240 books',
        evidence_url: null, submitted_at: now, review_status: 'pending_review', review_note: null }],
    onboarding_templates: [
      { template_id: 'org_core', scope_type: 'organisation', scope_id: 'all', title: 'Welcome to Project Kitab', description: 'Core induction.', version: 1, status: 'published' },
      { template_id: 'dept_b_tpl', scope_type: 'department', scope_id: 'dept_b', title: 'Department B induction', description: '', version: 1, status: 'published' }],
    onboarding_template_items: [
      { template_id: 'org_core', item_id: 'read_code', title: 'Read the code of conduct', description: 'Read and accept the code of conduct.', required: true, estimated_minutes: 10, sort_order: 1 },
      { template_id: 'org_core', item_id: 'meet_team', title: 'Meet your team', description: 'Join an introduction call.', required: true, estimated_minutes: 30, sort_order: 2 }],
    onboarding_item_completions: [{ template_id: 'org_core', item_id: 'read_code', completed_at: now }],
    onboarding_runs: [{ member_id: 'PK-ME', status: 'in_progress', review_status: 'not_requested', member_completed_at: null, reopen_reason: null, review_note: null }],
    volunteering_ledgers: [{ member_id: 'PK-ME', programme_status: 'active', live_approved_hours: 12.5, legacy_credited_hours: 0, total_approved_hours: 12.5,
      submitted_entries: 3, approved_entries: 2, highest_milestone_level: 1 }],
    volunteering_entries: [
      { entry_id: 'VH-1', member_id: 'PK-ME', department_id: 'dept_a', activity_label: 'Reading session', activity_date: '2026-11-20', calculated_hours: 2,
        max_awarded_hours: 2, approved_hours: 2, status: 'approved', review_route: 'department_manager', late_band: 'on_time', review_due_at: now,
        output_description: 'Ran a reading session.', requires_output: false, review_note: null },
      { entry_id: 'VH-2', member_id: 'PK-M1', department_id: 'dept_a', activity_label: 'Book drive', activity_date: '2026-11-28', calculated_hours: 3,
        max_awarded_hours: 3, approved_hours: 0, status: 'pending_review', review_route: 'department_manager', late_band: 'on_time', review_due_at: now,
        output_description: 'Collected donated books.', evidence_url: 'https://example.org/photos', requires_output: true, review_note: null }],
    volunteering_milestones: [{ level: 1, hours: 10, title: 'Level 1' }, { level: 2, hours: 25, title: 'Level 2' }],
    members: [
      { member_id: 'PK-ME', display_name: 'Synthetic Admin', email_lower: 'admin@example.org', member_type: 'appointed_role', status: 'active', tier: null, primary_department_id: 'dept_a' },
      { member_id: 'PK-M1', display_name: 'Synthetic Member', email_lower: 'm1@example.org', member_type: 'regular_member', status: 'active', tier: 'tier_1', primary_department_id: 'dept_a' },
      { member_id: 'PK-EC2', display_name: 'Synthetic Councillor', email_lower: 'ec2@example.org', member_type: 'appointed_role', status: 'active', tier: null, primary_department_id: 'dept_a' }],
    member_departments: [{ member_id: 'PK-ME', department_id: 'dept_a' }, { member_id: 'PK-M1', department_id: 'dept_a' }],
    role_assignments: [{ member_id: 'PK-ME', role_code: 'executive_council', department_id: null }, { member_id: 'PK-EC2', role_code: 'executive_council', department_id: null }],
    member_invitations: [{ invitation_id: 'INV-1', email_lower: 'new@example.org', display_name: 'New Person', tier: 'tier_1', department_ids: ['dept_a'], status: 'invited', expires_at: now, created_at: now }],
    audit_log: [{ created_at: now, module: 'administration', event_type: 'admin.member_invited', actor_member_id: 'PK-ME', target_member_id: 'PK-M1', reason: 'Synthetic' }],
    governance_policies: [],
    governance_policy_proposals: [{ proposal_id: 'EGP-1', status: 'pending_approval', requested_by_member_id: 'PK-EC2', reason: 'First policy for the draft.',
      appointment_approvals_required: 1, council_appointment_approvals_required: 2, decision_quorum_percent: 50, decision_approval_percent: 51,
      minimum_voting_days: 0, created_at: now }],
    appointment_requests: [{ request_id: 'EAP-1', action: 'appoint', target_member_id: 'PK-M1', role_code: 'department_manager', department_ids: ['dept_a'],
      status: 'pending_approval', requested_by_member_id: 'PK-EC2', reason: 'Runs the reading programme.', required_approvals: 1,
      trustee_signoff_required: false, created_at: now }],
    appointment_approvals: [],
    council_decisions: [{ decision_id: 'ECD-1', title: 'Adopt the draft portal', summary: 'Move the portal to the new build after testing.', category: 'organisational',
      is_major: false, status: 'open_for_vote', requested_by_member_id: 'PK-EC2', created_at: now, quorum_percent: 50, approval_percent: 51,
      earliest_resolution_at: now }],
    council_votes: [],
    role_definitions: [{ role_code: 'department_manager', name: 'Department Manager', scope_kind: 'department', member_type: 'appointed_role' },
      { role_code: 'hr_admin', name: 'Human Resources', scope_kind: 'organisation', member_type: 'appointed_role' }],
  };
  const rpcResults = {
    my_profile: () => profile,
    claim_invitation: () => ({ ok: true, linked: false, status: 'active' }),
    department_roster: () => [
      { member_id: 'PK-M1', display_name: 'Synthetic Member', member_type: 'regular_member', tier: 'tier_1', can_receive_work: true },
      { member_id: 'PK-ME', display_name: 'Synthetic Admin', member_type: 'appointed_role', tier: null, can_receive_work: true }],
  };
  window.__rpcCalls = [];
  function builder(table) {
    const b = { select: () => b, order: () => b, range: () => b, eq: () => b, is: () => b, in: () => b,
      then: (res, rej) => Promise.resolve({ data: rows[table] || [], error: null }).then(res, rej) };
    return b;
  }
  window.supabase = {
    createClient: () => ({
      auth: {
        onAuthStateChange: (cb) => { setTimeout(() => cb('SIGNED_IN', { user: { id: 'u-1', email: 'admin@example.org' } }), 0); return { data: {} }; },
        signOut: async () => ({}), signInWithOAuth: async () => ({}),
      },
      from: builder,
      schema: () => ({ rpc: async (name, params) => {
        window.__rpcCalls.push({ name, params });
        return { data: rpcResults[name] ? rpcResults[name](params) : { ok: true }, error: null };
      } }),
    }),
  };
})();
