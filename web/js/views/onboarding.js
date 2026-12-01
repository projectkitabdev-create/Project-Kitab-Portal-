// Onboarding: the member's induction checklist. Templates apply by scope
// (organisation, department, tier, role), mirroring app.member_onboarding_templates.
import { db, state, h, card, muted, rpc, select, act, can, me, fmtDate, label, deptName } from '../core.js';

function applies(t, p) {
  const m = p.member;
  switch (t.scope_type) {
    case 'organisation': return true;
    case 'department': return (p.departments || []).includes(t.scope_id);
    case 'tier': return m.memberType === 'regular_member' && m.tier === t.scope_id;
    case 'role': return t.scope_id !== 'regular_member' && (p.roles || []).some((r) => r.roleCode === t.scope_id);
    default: return false;
  }
}

function scopeText(t) {
  if (t.scope_type === 'department') return 'Department: ' + deptName(t.scope_id);
  if (t.scope_type === 'organisation') return 'Everyone';
  return label(t.scope_type) + ': ' + label(t.scope_id);
}

export default {
  id: 'onboarding',
  title: 'Onboarding',
  visible: () => can('onboarding.read.self'),
  async render({ refresh }) {
    const p = state.profile;
    const [templates, items, done, runs] = await Promise.all([
      select(db.from('onboarding_templates').select('template_id,scope_type,scope_id,title,description,version,status').eq('status', 'published')),
      select(db.from('onboarding_template_items').select('template_id,item_id,title,description,required,estimated_minutes,sort_order').order('sort_order')),
      select(db.from('onboarding_item_completions').select('template_id,item_id,completed_at').eq('member_id', me())),
      select(db.from('onboarding_runs').select('status,review_status,member_completed_at,reviewed_at,review_note,reopen_reason').eq('member_id', me())),
    ]);
    const mine = templates.filter((t) => applies(t, p));
    const run = runs[0];
    const doneKey = new Set(done.map((d) => d.template_id + '/' + d.item_id));
    const locked = run && (run.review_status === 'approved' || run.status === 'completed');
    const editable = can('onboarding.complete.self') && !locked;

    const required = items.filter((i) => i.required && mine.some((t) => t.template_id === i.template_id));
    const completed = required.filter((i) => doneKey.has(i.template_id + '/' + i.item_id)).length;

    const summary = card('My induction',
      // <progress> rather than an inline width: the CSP forbids inline style attributes.
      h('progress', { class: 'progress', max: Math.max(required.length, 1), value: completed, 'aria-label': 'Induction progress' }),
      h('p', null, completed + ' of ' + required.length + ' required steps done.'),
      run ? h('p', { class: 'muted' }, 'Status: ' + label(run.status) + ' · review: ' + label(run.review_status)
        + (run.member_completed_at ? ' · completed ' + fmtDate(run.member_completed_at) : '')) : null,
      run && run.reopen_reason ? h('p', { class: 'note' }, 'Reopened: ' + run.reopen_reason) : null,
      run && run.review_note ? h('p', { class: 'note' }, 'Reviewer note: ' + run.review_note) : null,
      !mine.length ? muted('No induction templates apply to you yet. Templates are published by administrators.') : null);

    const lists = mine.map((t) => card(t.title,
      h('p', { class: 'muted' }, scopeText(t) + ' · version ' + t.version),
      t.description ? h('p', null, t.description) : null,
      h('ul', { class: 'checklist' }, items.filter((i) => i.template_id === t.template_id).map((i) => {
        const checked = doneKey.has(t.template_id + '/' + i.item_id);
        const box = h('input', { type: 'checkbox', checked, disabled: !editable || !i.required,
          onchange: () => act(() => rpc('set_onboarding_item', { p_template_id: t.template_id, p_item_id: i.item_id, p_completed: box.checked }),
            box.checked ? 'Step completed.' : 'Step reopened.', refresh) });
        return h('li', null, h('label', null, box, h('span', null, h('strong', null, i.title),
          h('small', { class: 'muted' }, ' · ~' + i.estimated_minutes + ' min' + (i.required ? '' : ' · optional')),
          h('br'), i.description)));
      }))));
    return [summary, ...lists];
  },
};
