// Entry point: sign-in flow, navigation and view routing (#home, #work, ...).
import { configured, db, state, h, clear, rpc, select, setStatus, errorText } from './core.js';
import home from './views/home.js';
import work from './views/work.js';
import onboarding from './views/onboarding.js';
import volunteering from './views/volunteering.js';
import management from './views/management.js';
import members from './views/members.js';
import council from './views/council.js';

const VIEWS = [home, work, onboarding, volunteering, management, members, council];
const $ = (id) => document.getElementById(id);

function showOnly(id) {
  for (const v of ['view-unconfigured', 'view-signin', 'view-unprovisioned', 'view-app']) $(v).hidden = v !== id;
}

function visibleViews() { return VIEWS.filter((v) => !v.visible || v.visible()); }

function renderNav() {
  const nav = clear($('nav'));
  const current = currentViewId();
  for (const v of visibleViews()) {
    const badge = v.id === 'home' && state.profile.unreadNotifications
      ? h('span', { class: 'badge' }, state.profile.unreadNotifications) : null;
    nav.appendChild(h('a', { href: '#' + v.id, class: v.id === current ? 'active' : null,
      'aria-current': v.id === current ? 'page' : null }, v.title, badge));
  }
  nav.hidden = false;
}

function currentViewId() {
  const id = location.hash.replace('#', '');
  return visibleViews().some((v) => v.id === id) ? id : 'home';
}

// Re-reads the profile (capabilities can change) and re-renders the current view.
// Only the most recent call may paint: a slow earlier render must not overwrite a newer screen.
let renderSeq = 0;
export async function refresh() {
  const seq = ++renderSeq;
  const profile = await rpc('my_profile');
  if (seq !== renderSeq) return;
  if (!profile || !profile.ok) { showOnly('view-unprovisioned'); return; }
  state.profile = profile;
  renderNav();
  const view = visibleViews().find((v) => v.id === currentViewId());
  const root = $('view');
  if (!root.firstChild) root.appendChild(h('p', { class: 'muted' }, 'Loading…'));
  let content;
  try {
    content = [].concat(await view.render({ refresh }));
  } catch (err) {
    content = [h('p', { class: 'status error' }, errorText(err))];
  }
  if (seq !== renderSeq) return;
  clear(root).append(...content);
}
window.__kitabRefresh = refresh;

async function onSignedIn(session) {
  $('session').hidden = false;
  $('session-email').textContent = session.user.email || '';
  setStatus('Loading…');
  try {
    // First sign-in links the Google identity to a pending invitation; safe to repeat.
    const claim = await rpc('claim_invitation');
    if (claim && claim.ok === false && claim.code === 'NOT_PROVISIONED') { showOnly('view-unprovisioned'); setStatus(''); return; }
    const depts = await select(db.from('departments').select('department_id,division_id,name,status').order('sort_order').order('name'));
    state.departments = new Map(depts.map((d) => [d.department_id, d]));
    showOnly('view-app');
    await refresh();
    setStatus('');
  } catch (err) {
    setStatus(errorText(err), true);
  }
}

function onSignedOut() {
  state.profile = null;
  $('session').hidden = true;
  $('nav').hidden = true;
  setStatus('');
  showOnly('view-signin');
}

if (!configured) {
  showOnly('view-unconfigured');
} else {
  $('sign-in').addEventListener('click', async () => {
    const { error } = await db.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: window.location.origin + window.location.pathname },
    });
    if (error) setStatus(errorText(error), true);
  });
  $('sign-out').addEventListener('click', () => db.auth.signOut());
  window.addEventListener('hashchange', () => { if (state.profile) refresh().catch((e) => setStatus(errorText(e), true)); });

  let handledUser; // undefined until the first auth event, so a signed-out start is still handled
  db.auth.onAuthStateChange((_event, session) => {
    const userId = session ? session.user.id : null;
    if (userId === handledUser) return;
    handledUser = userId;
    // Deferred: Supabase recommends not awaiting other client calls inside this callback.
    setTimeout(() => (session ? onSignedIn(session) : onSignedOut()), 0);
  });
}
