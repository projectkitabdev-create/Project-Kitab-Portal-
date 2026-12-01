// Department Management: roster, assign work, review submissions, cancel work.
// Scope: departments where the member holds a department-scoped role, or every
// department for organisation-wide work capabilities.
import { db, state, h, card, muted, rpc, select, act, can, canInDept, deptsWith, me, fmtDate, pill, label, deptName,
  field, select_, table } from '../core.js';

function scopeDepts() {
  if (can('work.read.all') || can('work.assign.all')) return [...state.departments.keys()];
  return deptsWith('work.read.department');
}
let selectedDept = null;

export default {
  id: 'management',
  title: 'Management',
  visible: () => scopeDepts().length > 0,
  async render({ refresh }) {
    const depts = scopeDepts();
    if (!depts.includes(selectedDept)) selectedDept = depts[0];
    const d = selectedDept;
    const canAssign = canInDept('work.assign.department', d) || can('work.assign.all');
    const canReview = canInDept('work.review.department', d) || can('work.review.all');

    const [roster, assignments, pending] = await Promise.all([
      rpc('department_roster', { p_department_id: d }),
      select(db.from('work_assignments')
        .select('assignment_id,member_id,title,priority,status,due_date,assigned_at,submission_count')
        .eq('department_id', d).order('assigned_at', { ascending: false }).range(0, 199)),
      select(db.from('work_submissions')
        .select('submission_id,assignment_id,member_id,revision_number,note,evidence_url,submitted_at')
        .eq('department_id', d).eq('review_status', 'pending_review').order('submitted_at')),
    ]);
    const names = new Map((roster || []).map((r) => [r.member_id, r.display_name]));
    const who = (id) => names.get(id) || id;

    const picker = select_(depts.map((id) => [id, deptName(id)]), d, {
      onchange: (e) => { selectedDept = e.target.value; refresh(); } });
    const header = card('Department', field('Department', picker));

    const rosterCard = card('Roster (' + (roster || []).length + ')', table(['Name', 'Type', 'Tier', 'Can receive work'],
      (roster || []).map((r) => [r.display_name, label(r.member_type), r.tier ? label(r.tier) : '—', r.can_receive_work ? 'Yes' : 'No']),
      'No active members in this department.'));

    let assignForm = null;
    if (canAssign) {
      const eligible = (roster || []).filter((r) => r.can_receive_work && r.member_id !== me());
      const assignee = select_(eligible.map((r) => [r.member_id, r.display_name]), null, { required: true });
      const title = h('input', { type: 'text', minlength: 4, maxlength: 160, required: true });
      const desc = h('textarea', { rows: 3, minlength: 8, maxlength: 1200, required: true });
      const due = h('input', { type: 'date' });
      const priority = select_([['low', 'Low'], ['normal', 'Normal'], ['high', 'High'], ['urgent', 'Urgent']], 'normal');
      assignForm = card('Assign work', eligible.length ? h('form', { class: 'inline-form', onsubmit: (e) => { e.preventDefault();
        act(() => rpc('create_work_assignment', { p_department_id: d, p_assignee: assignee.value, p_title: title.value,
          p_description: desc.value, p_due_date: due.value || null, p_priority: priority.value }), 'Work assigned.', refresh); } },
        field('Member', assignee), field('Title', title), field('Description', desc),
        h('div', { class: 'row' }, field('Due date', due), field('Priority', priority)),
        h('button', { type: 'submit' }, 'Assign')) : muted('No members here can receive work yet.'));
    }

    const reviewCard = canReview ? card('Waiting for review (' + pending.length + ')', pending.length ? pending.map((s) => {
      const a = assignments.find((x) => x.assignment_id === s.assignment_id) || {};
      const note = h('textarea', { rows: 2, maxlength: 1000, placeholder: 'Required when requesting changes (5+ characters)' });
      const decide = (decision) => act(() => rpc('review_work_submission',
        { p_submission_id: s.submission_id, p_decision: decision, p_note: note.value }), 'Review recorded.', refresh);
      return h('article', { class: 'item' },
        h('div', { class: 'item-head' }, h('strong', null, a.title || s.assignment_id), h('span', { class: 'muted' }, 'revision ' + s.revision_number)),
        h('p', { class: 'muted' }, who(s.member_id) + ' · submitted ' + fmtDate(s.submitted_at, true)),
        s.note ? h('p', null, s.note) : null,
        s.evidence_url ? h('a', { href: s.evidence_url, target: '_blank', rel: 'noopener noreferrer' }, 'Evidence link') : null,
        s.member_id === me() ? muted('You cannot review your own work.') : h('div', { class: 'inline-form' }, field('Review note', note),
          h('div', { class: 'actions' },
            h('button', { type: 'button', onclick: () => decide('approve') }, 'Approve'),
            h('button', { type: 'button', class: 'secondary', onclick: () => decide('request_changes') }, 'Request changes'))));
    }) : muted('Nothing waiting.')) : null;

    const list = card('Assignments (' + assignments.length + ')', table(['Title', 'Member', 'Status', 'Priority', 'Due', ''],
      assignments.map((a) => [a.title, who(a.member_id), pill(a.status), label(a.priority), fmtDate(a.due_date),
        canAssign && !['approved', 'cancelled'].includes(a.status) ? h('button', { type: 'button', class: 'link', onclick: () => {
          const reason = window.prompt('Why cancel "' + a.title + '"? (10+ characters)');
          if (reason !== null) act(() => rpc('cancel_work_assignment', { p_assignment_id: a.assignment_id, p_reason: reason }), 'Cancelled.', refresh);
        } }, 'Cancel') : '']),
      'No assignments in this department.'));

    return [header, reviewCard, assignForm, list, rosterCard].filter(Boolean);
  },
};
