// My Work: own assignments — start, submit (note and/or https evidence link), see review notes.
import { db, h, card, muted, rpc, select, act, can, me, fmtDate, pill, label, deptName, field } from '../core.js';

export default {
  id: 'work',
  title: 'My Work',
  visible: () => can('work.read.self'),
  async render({ refresh }) {
    const [assignments, submissions] = await Promise.all([
      select(db.from('work_assignments')
        .select('assignment_id,department_id,title,description,priority,status,due_date,assigned_at,cancel_reason')
        .eq('member_id', me()).order('assigned_at', { ascending: false })),
      select(db.from('work_submissions')
        .select('submission_id,assignment_id,revision_number,note,evidence_url,submitted_at,review_status,review_note')
        .eq('member_id', me()).order('revision_number', { ascending: false })),
    ]);
    if (!assignments.length) return card('My work', muted('No work assigned.'));

    const open = assignments.filter((a) => !['approved', 'cancelled'].includes(a.status));
    const closed = assignments.filter((a) => ['approved', 'cancelled'].includes(a.status));
    const item = (a) => {
      const subs = submissions.filter((s) => s.assignment_id === a.assignment_id);
      const latest = subs[0];
      const canStart = can('work.start.self') && ['assigned', 'changes_requested'].includes(a.status);
      const canSubmit = can('work.submit.self') && ['assigned', 'in_progress', 'changes_requested'].includes(a.status);
      const note = h('textarea', { rows: 3, maxlength: 1500, placeholder: 'What did you do?' });
      const url = h('input', { type: 'url', placeholder: 'https://…', maxlength: 500 });
      return h('article', { class: 'item' },
        h('div', { class: 'item-head' }, h('strong', null, a.title), pill(a.status), pill(a.priority)),
        h('p', null, a.description),
        h('p', { class: 'muted' }, deptName(a.department_id) + ' · due ' + fmtDate(a.due_date) + ' · assigned ' + fmtDate(a.assigned_at)),
        a.cancel_reason ? h('p', { class: 'muted' }, 'Cancelled: ' + a.cancel_reason) : null,
        latest && latest.review_note ? h('p', { class: 'note' }, 'Reviewer note (revision ' + latest.revision_number + '): ' + latest.review_note) : null,
        subs.length ? h('details', null, h('summary', null, subs.length + ' submission(s)'),
          h('ul', { class: 'list' }, subs.map((s) => h('li', null,
            'Revision ' + s.revision_number + ' · ' + fmtDate(s.submitted_at, true) + ' · ' + label(s.review_status),
            s.note ? h('p', null, s.note) : null,
            s.evidence_url ? h('a', { href: s.evidence_url, target: '_blank', rel: 'noopener noreferrer' }, 'Evidence link') : null)))) : null,
        h('div', { class: 'actions' },
          canStart ? h('button', { type: 'button', class: 'secondary',
            onclick: () => act(() => rpc('start_my_work', { p_assignment_id: a.assignment_id }), 'Marked as started.', refresh) }, 'Start') : null),
        canSubmit ? h('form', { class: 'inline-form', onsubmit: (e) => { e.preventDefault();
          act(() => rpc('submit_my_work', { p_assignment_id: a.assignment_id, p_note: note.value, p_evidence_url: url.value || null }),
            'Submitted for review.', refresh); } },
          field('Submission note', note), field('Evidence link (optional, https)', url),
          h('button', { type: 'submit' }, 'Submit for review')) : null);
    };
    return [
      card('Open work (' + open.length + ')', open.length ? open.map(item) : muted('Nothing open.')),
      closed.length ? card('Finished (' + closed.length + ')', h('details', null, h('summary', null, 'Show'), closed.map(item))) : null,
    ].filter(Boolean);
  },
};
