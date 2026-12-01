// Shared plumbing for every screen: Supabase client, safe DOM builder, formatting,
// capability checks and the api.* call wrapper.
// Reads go through RLS (db.from); writes ONLY through api.* functions (rpc).
// All text reaches the page as text nodes, never as HTML.

const cfg = window.KITAB_CONFIG || {};
export const configured = !!(cfg.supabaseUrl && cfg.supabaseAnonKey && window.supabase);

export const db = configured
  ? window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey, {
      auth: { flowType: 'pkce', persistSession: true, detectSessionInUrl: true },
    })
  : null;

// ------------------------------------------------------------------ session state
export const state = { profile: null, departments: new Map() };

// ------------------------------------------------------------------ DOM builder
// h('button', { class: 'x', onclick: fn }, 'text', childNode, [moreChildren])
export function h(tag, attrs, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k === 'value') el.value = v;
    else if (v === true) el.setAttribute(k, '');
    else el.setAttribute(k, String(v));
  }
  append(el, children);
  return el;
}
function append(el, children) {
  for (const c of children) {
    if (c === null || c === undefined || c === false) continue;
    if (Array.isArray(c)) append(el, c);
    else el.appendChild(c instanceof Node ? c : document.createTextNode(String(c)));
  }
}
export function clear(el) { while (el.firstChild) el.removeChild(el.firstChild); return el; }

export function card(title, ...children) {
  return h('section', { class: 'card' }, title ? h('h2', null, title) : null, ...children);
}
export function muted(text) { return h('p', { class: 'muted' }, text); }

export function table(headers, rows, emptyText) {
  if (!rows.length) return muted(emptyText || 'Nothing to show.');
  return h('div', { class: 'table-wrap' },
    h('table', { class: 'table' },
      h('thead', null, h('tr', null, headers.map((x) => h('th', null, x)))),
      h('tbody', null, rows.map((r) => h('tr', null, r.map((cell) => h('td', null, cell)))))));
}

// ------------------------------------------------------------------ formatting
export function fmtDate(value, withTime) {
  if (!value) return '—';
  const d = new Date(value);
  if (isNaN(d)) return String(value);
  return withTime
    ? d.toLocaleString(undefined, { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
    : d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}
export function label(code) {
  if (code === null || code === undefined || code === '') return '—';
  const s = String(code).replace(/_/g, ' ');
  return s.charAt(0).toUpperCase() + s.slice(1);
}
export function pill(value) { return h('span', { class: 'pill pill-' + String(value || '').replace(/[^a-z_]/g, '') }, label(value)); }
export function deptName(id) { return (state.departments.get(id) || {}).name || id || '—'; }

// ------------------------------------------------------------------ status line
export function setStatus(text, isError) {
  const el = document.getElementById('status');
  el.textContent = text || '';
  el.classList.toggle('error', !!isError);
  if (text && !isError) setTimeout(() => { if (el.textContent === text) el.textContent = ''; }, 4000);
}

// api.* errors carry a stable code (e.g. WORK_STATUS_NOT_SUBMITTABLE) in error.message.
const FRIENDLY = {
  NOT_SIGNED_IN: 'Please sign in again.',
  NOT_PROVISIONED: 'This account has no Project Kitab invitation.',
  EXEC_POLICY_NOT_CONFIGURED: 'No governance policy exists yet. A first policy must be set before Council actions work.',
};
export function errorText(err) {
  const raw = String((err && (err.message || err.code)) || 'UNKNOWN_ERROR');
  const code = /^[A-Z0-9_]+$/.test(raw) ? raw : null;
  if (!code) return 'Something went wrong: ' + raw;
  return FRIENDLY[code] || (label(code.toLowerCase()) + ' (' + code + ')');
}

// ------------------------------------------------------------------ data access
export async function rpc(name, params) {
  const { data, error } = await db.schema('api').rpc(name, params || {});
  if (error) throw new Error(error.message || error.code);
  return data;
}
export async function select(query) {
  const { data, error } = await query;
  if (error) throw new Error(error.message || error.code);
  return data || [];
}

// Runs an action, shows success or the error, then re-renders the current view.
export async function act(fn, successText, after) {
  try {
    await fn();
    setStatus(successText || 'Saved.');
    if (after) await after();
  } catch (err) {
    setStatus(errorText(err), true);
  }
}

// ------------------------------------------------------------------ capabilities
// profile.capabilities = [{ code, departmentId }] — departmentId null means organisation-wide.
export function can(code) {
  const p = state.profile;
  return !!p && (p.capabilities || []).some((c) => c.code === code && !c.departmentId);
}
export function canInDept(code, departmentId) {
  const p = state.profile;
  return !!p && (p.capabilities || []).some((c) => c.code === code && c.departmentId === departmentId);
}
export function deptsWith(code) {
  const p = state.profile;
  return p ? [...new Set((p.capabilities || []).filter((c) => c.code === code && c.departmentId).map((c) => c.departmentId))] : [];
}
export function hasRole(role) {
  const p = state.profile;
  return !!p && (p.roles || []).some((r) => r.roleCode === role);
}
export function me() { return state.profile && state.profile.member.memberId; }

// ------------------------------------------------------------------ small form helpers
export function field(labelText, input, hint) {
  return h('label', { class: 'field' }, h('span', null, labelText), input, hint ? h('small', { class: 'muted' }, hint) : null);
}
export function select_(options, value, attrs) {
  return h('select', attrs || {}, options.map(([v, t]) => h('option', { value: v, selected: v === value }, t)));
}
export function multiSelect(options, values) {
  return h('select', { multiple: true, size: Math.min(6, Math.max(3, options.length)) },
    options.map(([v, t]) => h('option', { value: v, selected: (values || []).includes(v) }, t)));
}
export function selectedValues(sel) { return [...sel.selectedOptions].map((o) => o.value); }
export function deptOptions(onlyActive) {
  return [...state.departments.values()]
    .filter((d) => !onlyActive || d.status === 'active')
    .map((d) => [d.department_id, d.name]);
}
