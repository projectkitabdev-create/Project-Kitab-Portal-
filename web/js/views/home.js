// Home: profile summary and the notification inbox.
import { db, state, h, card, muted, rpc, select, act, fmtDate, label, deptName } from '../core.js';

export default {
  id: 'home',
  title: 'Home',
  async render({ refresh }) {
    const p = state.profile;
    const m = p.member;
    const notes = await select(db.from('notifications')
      .select('notification_id,title,body,is_read,created_at,priority')
      .order('created_at', { ascending: false }).range(0, 49));

    const profile = card('My profile', h('dl', { class: 'profile' },
      h('dt', null, 'Name'), h('dd', null, m.displayName),
      h('dt', null, 'Member ID'), h('dd', null, m.memberId),
      h('dt', null, 'Type / tier'), h('dd', null, [label(m.memberType), m.tier ? label(m.tier) : null].filter(Boolean).join(' / ')),
      h('dt', null, 'Departments'), h('dd', null, (p.departments || []).map(deptName).join(', ') || '—'),
      h('dt', null, 'Roles'), h('dd', null, (p.roles || [])
        .map((r) => label(r.roleCode) + (r.departmentId ? ' (' + deptName(r.departmentId) + ')' : '')).join(', ') || '—')));

    const unread = notes.filter((n) => !n.is_read).length;
    const inbox = card(null,
      h('div', { class: 'card-head' },
        h('h2', null, 'Notifications', unread ? h('span', { class: 'badge' }, unread + ' unread') : null),
        h('button', { type: 'button', class: 'secondary', disabled: !unread,
          onclick: () => act(() => rpc('mark_all_notifications_read'), 'All marked read.', refresh) }, 'Mark all read')),
      notes.length ? h('ul', { class: 'list' }, notes.map((n) => h('li', { class: n.is_read ? 'read' : 'unread' },
        h('strong', null, n.title),
        h('p', null, n.body),
        h('span', { class: 'muted' }, fmtDate(n.created_at, true)),
        n.is_read ? null : h('button', { type: 'button', class: 'link',
          onclick: () => act(() => rpc('mark_notification_read', { p_notification_id: n.notification_id }), 'Marked read.', refresh) },
          'Mark read')))) : muted('No notifications.'));

    // Keep in step with PARITY.md: modules waiting for the current portal's source.
    const pending = card('Not built yet',
      muted('These parts of the current portal are still being ported: submitting volunteering hours, '
        + 'Campaigns, HR onboarding review, organisation structure and onboarding templates, '
        + 'Integrated Operations, System Health and the Member Registry sheet.'));

    return [profile, inbox, pending];
  },
};
