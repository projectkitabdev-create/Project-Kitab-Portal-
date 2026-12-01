// Executive Council Centre: governance policy, appointments and revocations
// (with Trustee sign-off), and Council resolutions with voting.
import { db, h, card, muted, rpc, select, act, can, hasRole, me, fmtDate, pill, label, deptName, field, select_,
  multiSelect, selectedValues, deptOptions, table } from '../core.js';

const canRead = () => (hasRole('executive_council') || hasRole('managing_trustee')) && can('admin.members.read');
const isVoter = () => hasRole('executive_council') && can('admin.members.manage');
const isTrustee = () => hasRole('managing_trustee') && can('executive.major_decision.signoff');
const note = (ph) => h('textarea', { rows: 2, minlength: 10, maxlength: 1000, placeholder: ph || 'Note (10+ characters)' });

export default {
  id: 'council',
  title: 'Council',
  visible: canRead,
  async render({ refresh }) {
    const [policies, proposals, requests, approvals, decisions, votes, members, roleDefs] = await Promise.all([
      select(db.from('governance_policies').select('*').order('version', { ascending: false })),
      select(db.from('governance_policy_proposals').select('*').order('created_at', { ascending: false }).range(0, 19)),
      select(db.from('appointment_requests').select('*').order('created_at', { ascending: false }).range(0, 49)),
      select(db.from('appointment_approvals').select('request_id,member_id,note,approved_at')),
      select(db.from('council_decisions').select('*').order('created_at', { ascending: false }).range(0, 49)),
      select(db.from('council_votes').select('decision_id,voter_member_id,vote,note,created_at')),
      select(db.from('members').select('member_id,display_name,status,member_type').order('display_name')),
      select(db.from('role_definitions').select('role_code,name,scope_kind,member_type').eq('member_type', 'appointed_role').order('name')),
    ]);
    const nameOf = (id) => (members.find((m) => m.member_id === id) || {}).display_name || id;
    const current = policies[0];
    const voter = isVoter();

    // ---------------------------------------------------------------- policy
    const policyFields = (base) => {
      const n = (v, min, max) => h('input', { type: 'number', min, max, value: v, required: true });
      const f = {
        appointmentApprovalsRequired: n(base ? base.appointment_approvals_required : 1, 1, 10),
        councilAppointmentApprovalsRequired: n(base ? base.council_appointment_approvals_required : 2, 2, 10),
        decisionQuorumPercent: n(base ? base.decision_quorum_percent : 50, 1, 100),
        decisionApprovalPercent: n(base ? base.decision_approval_percent : 51, 51, 100),
        minimumVotingDays: n(base ? base.minimum_voting_days : 0, 0, 30),
        founderSignoffMajorDecisions: h('input', { type: 'checkbox', checked: !!(base && base.founder_signoff_major_decisions) }),
        founderSignoffCouncilAppointments: h('input', { type: 'checkbox', checked: !!(base && base.founder_signoff_council_appointments) }),
      };
      const value = () => Object.fromEntries(Object.entries(f).map(([k, el]) => [k, el.type === 'checkbox' ? el.checked : Number(el.value)]));
      return { f, value };
    };
    const pending = proposals.find((p) => p.status === 'pending_approval');
    let proposeForm = null;
    if (voter && !pending) {
      const { f, value } = policyFields(current);
      const reason = note('Why change the policy?');
      proposeForm = h('details', null, h('summary', null, current ? 'Propose a policy change' : 'Propose the first policy'),
        h('form', { class: 'inline-form', onsubmit: (e) => { e.preventDefault();
          act(() => rpc('council_propose_policy', { p_policy: value(), p_reason: reason.value }), 'Proposal submitted.', refresh); } },
          h('div', { class: 'row' }, field('Approvals for appointments', f.appointmentApprovalsRequired),
            field('Approvals for Council appointments', f.councilAppointmentApprovalsRequired)),
          h('div', { class: 'row' }, field('Quorum %', f.decisionQuorumPercent), field('Approval %', f.decisionApprovalPercent),
            field('Minimum voting days', f.minimumVotingDays)),
          field('Trustee sign-off on major decisions', f.founderSignoffMajorDecisions),
          field('Trustee sign-off on Council appointments', f.founderSignoffCouncilAppointments),
          field('Reason', reason), h('button', { type: 'submit' }, 'Submit proposal')));
    }
    const reviewNote = note();
    const policyCard = card('Governance policy',
      current ? h('dl', { class: 'profile' },
        h('dt', null, 'Version'), h('dd', null, current.version + ' · approved ' + fmtDate(current.approved_at)),
        h('dt', null, 'Appointment approvals'), h('dd', null, current.appointment_approvals_required + ' (Council roles: ' + current.council_appointment_approvals_required + ')'),
        h('dt', null, 'Resolutions'), h('dd', null, 'quorum ' + current.decision_quorum_percent + '%, approval ' + current.decision_approval_percent + '%, minimum ' + current.minimum_voting_days + ' day(s)'),
        h('dt', null, 'Trustee sign-off'), h('dd', null, 'major decisions: ' + (current.founder_signoff_major_decisions ? 'yes' : 'no')
          + ' · Council appointments: ' + (current.founder_signoff_council_appointments ? 'yes' : 'no')))
        : h('p', { class: 'note' }, 'No policy yet. Council appointments and resolutions need one. One Council voter proposes it; a different voter approves it (decision D5).'),
      pending ? h('article', { class: 'item' },
        h('div', { class: 'item-head' }, h('strong', null, 'Pending proposal by ' + nameOf(pending.requested_by_member_id)), pill(pending.status)),
        h('p', null, pending.reason),
        h('p', { class: 'muted' }, 'Approvals ' + pending.appointment_approvals_required + '/' + pending.council_appointment_approvals_required
          + ' · quorum ' + pending.decision_quorum_percent + '% · approval ' + pending.decision_approval_percent + '% · min days ' + pending.minimum_voting_days),
        voter && pending.requested_by_member_id !== me() ? h('div', { class: 'inline-form' }, field('Review note', reviewNote),
          h('div', { class: 'actions' },
            h('button', { type: 'button', onclick: () => act(() => rpc('council_review_policy', { p_proposal_id: pending.proposal_id, p_decision: 'approve', p_note: reviewNote.value }), 'Policy approved.', refresh) }, 'Approve'),
            h('button', { type: 'button', class: 'danger', onclick: () => act(() => rpc('council_review_policy', { p_proposal_id: pending.proposal_id, p_decision: 'reject', p_note: reviewNote.value }), 'Proposal rejected.', refresh) }, 'Reject')))
          : muted(voter ? 'Another Council voter must review your proposal.' : 'Only Council voters review proposals.')) : null,
      proposeForm);

    // ---------------------------------------------------------------- appointments
    let requestForm = null;
    if (voter) {
      const action = select_([['appoint', 'Appoint'], ['revoke', 'Revoke']], 'appoint');
      const target = select_(members.filter((m) => m.status === 'active' && m.member_id !== me()).map((m) => [m.member_id, m.display_name]), null);
      const role = select_(roleDefs.map((r) => [r.role_code, r.name + (r.scope_kind === 'department' ? ' (department)' : '')]), null);
      const depts = multiSelect(deptOptions(true), []);
      const returnTier = select_([['', '—'], ['tier_1', 'Tier 1'], ['tier_2', 'Tier 2'], ['tier_3', 'Tier 3']], '');
      const reason = note('Reason for the request');
      requestForm = h('details', null, h('summary', null, 'New appointment or revocation'),
        h('form', { class: 'inline-form', onsubmit: (e) => { e.preventDefault();
          act(() => rpc('council_request_appointment', { p_action: action.value, p_target: target.value, p_role_code: role.value,
            p_department_ids: selectedValues(depts), p_reason: reason.value, p_return_tier: returnTier.value || null }), 'Request submitted for Council review.', refresh); } },
          h('div', { class: 'row' }, field('Action', action), field('Member', target), field('Role', role)),
          field('Departments', depts, 'Needed for department roles. For a revocation, leave empty to end all departments.'),
          field('Tier to return to', returnTier, 'Needed when revoking someone\'s last appointed role.'),
          field('Reason', reason), h('button', { type: 'submit' }, 'Submit request')));
    }
    const apptCard = card('Appointments and revocations', requestForm, requests.length ? requests.map((r) => {
      const ok = approvals.filter((a) => a.request_id === r.request_id);
      const n = note();
      const involved = [r.requested_by_member_id, r.target_member_id].includes(me());
      const review = (rpcName, decision) => act(() => rpc(rpcName, { p_request_id: r.request_id, p_decision: decision, p_note: n.value }), 'Decision recorded.', refresh);
      let controls = null;
      if (r.status === 'pending_approval' && voter && !involved && !ok.some((a) => a.member_id === me())) {
        controls = h('div', { class: 'inline-form' }, field('Review note', n), h('div', { class: 'actions' },
          h('button', { type: 'button', onclick: () => review('council_review_appointment', 'approve') }, 'Approve'),
          h('button', { type: 'button', class: 'danger', onclick: () => review('council_review_appointment', 'reject') }, 'Reject')));
      } else if (r.status === 'awaiting_trustee_signoff' && isTrustee() && !involved) {
        controls = h('div', { class: 'inline-form' }, field('Sign-off note', n), h('div', { class: 'actions' },
          h('button', { type: 'button', onclick: () => review('trustee_decide_appointment', 'approve') }, 'Sign off'),
          h('button', { type: 'button', class: 'danger', onclick: () => review('trustee_decide_appointment', 'reject') }, 'Decline')));
      }
      return h('article', { class: 'item' },
        h('div', { class: 'item-head' }, h('strong', null, label(r.action) + ' ' + label(r.role_code) + ': ' + nameOf(r.target_member_id)), pill(r.status)),
        h('p', null, r.reason),
        h('p', { class: 'muted' }, 'Requested by ' + nameOf(r.requested_by_member_id) + ' · ' + fmtDate(r.created_at)
          + ' · approvals ' + ok.length + '/' + r.required_approvals + (r.trustee_signoff_required ? ' · Trustee sign-off required' : '')
          + (r.department_ids.length ? ' · ' + r.department_ids.map(deptName).join(', ') : '')),
        r.decision_note ? h('p', { class: 'note' }, 'Decision note: ' + r.decision_note) : null,
        controls);
    }) : muted('No requests yet.'));

    // ---------------------------------------------------------------- resolutions
    let decisionForm = null;
    if (voter) {
      const title = h('input', { type: 'text', minlength: 5, maxlength: 180, required: true });
      const summary = h('textarea', { rows: 3, minlength: 20, maxlength: 3000, required: true });
      const category = select_(['strategic', 'organisational', 'policy', 'financial', 'partnership', 'major_campaign', 'other'].map((c) => [c, label(c)]), 'organisational');
      const major = h('input', { type: 'checkbox' });
      decisionForm = h('details', null, h('summary', null, 'Raise a resolution'),
        h('form', { class: 'inline-form', onsubmit: (e) => { e.preventDefault();
          act(() => rpc('council_create_decision', { p_title: title.value, p_summary: summary.value, p_category: category.value, p_is_major: major.checked }),
            'Resolution opened for voting.', refresh); } },
          field('Title', title), field('Summary', summary),
          h('div', { class: 'row' }, field('Category', category), field('Major decision', major)),
          h('button', { type: 'submit' }, 'Open for voting')));
    }
    const decisionsCard = card('Resolutions', decisionForm, decisions.length ? decisions.map((d) => {
      const vs = votes.filter((v) => v.decision_id === d.decision_id);
      const mine = vs.find((v) => v.voter_member_id === me());
      const n = note('Reason for your vote');
      const rn = note('Resolution note');
      const tally = ['approve', 'reject', 'abstain'].map((k) => label(k) + ' ' + vs.filter((v) => v.vote === k).length).join(' · ');
      const open = d.status === 'open_for_vote';
      return h('article', { class: 'item' },
        h('div', { class: 'item-head' }, h('strong', null, d.title), pill(d.status), d.is_major ? pill('major') : null),
        h('p', null, d.summary),
        h('p', { class: 'muted' }, label(d.category) + ' · raised by ' + nameOf(d.requested_by_member_id) + ' · ' + fmtDate(d.created_at)
          + ' · ' + tally + ' · quorum ' + d.quorum_percent + '%, approval ' + d.approval_percent + '%'
          + (open ? ' · can close from ' + fmtDate(d.earliest_resolution_at, true) : '')),
        d.resolution_note ? h('p', { class: 'note' }, 'Resolution: ' + d.resolution_note) : null,
        vs.length ? h('details', null, h('summary', null, 'Votes'), h('ul', { class: 'list' },
          vs.map((v) => h('li', null, nameOf(v.voter_member_id) + ': ' + label(v.vote) + ' — ' + v.note)))) : null,
        open && voter && !mine ? h('div', { class: 'inline-form' }, field('Vote note', n), h('div', { class: 'actions' },
          ['approve', 'reject', 'abstain'].map((v) => h('button', { type: 'button', class: v === 'approve' ? null : 'secondary',
            onclick: () => act(() => rpc('council_vote', { p_decision_id: d.decision_id, p_vote: v, p_note: n.value }), 'Vote recorded.', refresh) }, label(v))))) : null,
        open && voter ? h('details', null, h('summary', null, 'Close voting and record the result'),
          h('div', { class: 'inline-form' }, field('Resolution note', rn),
            h('button', { type: 'button', class: 'secondary', onclick: () => act(() => rpc('council_resolve_decision',
              { p_decision_id: d.decision_id, p_note: rn.value }), 'Resolution recorded.', refresh) }, 'Record result'))) : null);
    }) : muted('No resolutions yet.'));

    const history = policies.length > 1 ? card('Policy history', table(['Version', 'Approved', 'By'],
      policies.map((p) => [p.version, fmtDate(p.approved_at), nameOf(p.approved_by_member_id)]))) : null;

    return [policyCard, apptCard, decisionsCard, history].filter(Boolean);
  },
};
