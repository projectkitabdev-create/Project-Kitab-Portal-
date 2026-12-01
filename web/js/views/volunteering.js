// Volunteering: own ledger and entries, plus the review queue for reviewers.
// (Submitting new hours waits for the credit rules to be ported — PARITY.md.)
import { db, h, card, muted, rpc, select, act, can, deptsWith, me, fmtDate, pill, label, deptName, field, table } from '../core.js';

function isReviewer() {
  return can('volunteer.hours.review.managers') || can('volunteer.hours.review.executive')
    || deptsWith('volunteer.hours.review.department').length > 0 || can('hr.volunteering.read');
}

export default {
  id: 'volunteering',
  title: 'Volunteering',
  visible: () => can('volunteer.hours.read.self') || isReviewer(),
  async render({ refresh }) {
    const [ledger, entries, milestones] = await Promise.all([
      select(db.from('volunteering_ledgers').select('*').eq('member_id', me())),
      select(db.from('volunteering_entries')
        .select('entry_id,member_id,department_id,activity_label,activity_date,calculated_hours,max_awarded_hours,approved_hours,status,review_route,late_band,review_due_at,output_description,evidence_url,requires_output,review_note')
        .order('submitted_at', { ascending: false }).range(0, 199)),
      select(db.from('volunteering_milestones').select('level,hours,title').order('level')),
    ]);
    const L = ledger[0];
    const mine = entries.filter((e) => e.member_id === me());
    const queue = entries.filter((e) => e.member_id !== me() && e.status === 'pending_review');

    const next = L ? milestones.find((m) => m.level > L.highest_milestone_level) : milestones[0];
    const summary = card('My volunteering',
      L ? h('dl', { class: 'profile' },
        h('dt', null, 'Verified hours'), h('dd', null, Number(L.total_approved_hours).toFixed(2)),
        h('dt', null, 'Live / legacy'), h('dd', null, Number(L.live_approved_hours).toFixed(2) + ' / ' + Number(L.legacy_credited_hours).toFixed(2)),
        h('dt', null, 'Entries'), h('dd', null, L.approved_entries + ' approved of ' + L.submitted_entries),
        h('dt', null, 'Milestone'), h('dd', null, L.highest_milestone_level ? 'Level ' + L.highest_milestone_level : 'None yet'),
        h('dt', null, 'Next'), h('dd', null, next ? next.title + ' at ' + next.hours + ' h' : 'All milestones reached'),
        h('dt', null, 'Programme'), h('dd', null, label(L.programme_status))) : muted('No ledger yet.'),
      muted('Submitting new hours opens once the volunteering credit rules are ported from the current portal.'));

    const myList = card('My entries', table(['Activity', 'Date', 'Hours', 'Status', 'Note'],
      mine.map((e) => [e.activity_label, fmtDate(e.activity_date), Number(e.approved_hours || e.calculated_hours).toFixed(2), pill(e.status), e.review_note || '']),
      'No entries yet.'));

    const reviewCard = isReviewer() ? card('Review queue (' + queue.length + ')', queue.length ? queue.map((e) => {
      const note = h('textarea', { rows: 2, maxlength: 1000, placeholder: 'Required for adjust or reject (10+ characters)' });
      const hours = h('input', { type: 'number', step: '0.25', min: '0.25', max: e.max_awarded_hours, placeholder: 'Hours' });
      const verified = h('input', { type: 'checkbox' });
      const decide = (decision) => act(() => rpc('review_volunteering_entry', {
        p_entry_id: e.entry_id, p_decision: decision, p_awarded_hours: decision === 'adjust' ? Number(hours.value) : null,
        p_note: note.value, p_output_verified: verified.checked }), 'Review recorded.', refresh);
      return h('article', { class: 'item' },
        h('div', { class: 'item-head' }, h('strong', null, e.activity_label), pill(e.late_band), pill(e.review_route)),
        h('p', null, e.output_description),
        h('p', { class: 'muted' }, e.member_id + ' · ' + deptName(e.department_id) + ' · ' + fmtDate(e.activity_date)
          + ' · calculated ' + e.calculated_hours + ' h (max ' + e.max_awarded_hours + ') · due ' + fmtDate(e.review_due_at)),
        e.evidence_url ? h('a', { href: e.evidence_url, target: '_blank', rel: 'noopener noreferrer' }, 'Evidence link') : null,
        h('div', { class: 'inline-form' },
          e.requires_output ? field('Output verified', verified) : null,
          field('Reviewer note', note), field('Adjusted hours (adjust only)', hours),
          h('div', { class: 'actions' },
            h('button', { type: 'button', onclick: () => decide('approve') }, 'Approve'),
            h('button', { type: 'button', class: 'secondary', onclick: () => decide('adjust') }, 'Adjust'),
            h('button', { type: 'button', class: 'danger', onclick: () => decide('reject') }, 'Reject'))));
    }) : muted('Nothing waiting for your review.')) : null;

    return [summary, myList, reviewCard].filter(Boolean);
  },
};
