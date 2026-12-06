#!/usr/bin/env node
// Generates supabase/migrations/20261206004102_role_groups_and_rate_limits.sql (plan stream C).
//
// It reads every migration before 4102 in order, keeps the LATEST definition of each function
// (by name and argument types), and rewrites only the functions that need a change:
//   1. every hard-coded list of roles becomes a lookup in public.role_groups (migration 4100):
//        x.role_code in ('a', 'b')  ->  x.role_code = any (app.role_group_roles('group'))
//        array['a', 'b']            ->  app.role_group_roles('group')
//   2. every api.* function that writes gets `perform app.rate_limit(...)` (migration 4101) as
//      the first statement of its body.
// Nothing else in a function changes. Re-run it only before 4102 is applied anywhere; after
// that, 4102 is an applied migration and must not be edited (write a new one instead).
//
// Usage (from the repo root): node supabase/scripts/gen_role_groups.mjs [--check]
//   --check: print what would change, and fail if any role list is left unmapped.
import fs from 'node:fs';
import path from 'node:path';

const DIR = 'supabase/migrations';
const OUT = path.join(DIR, '20261206004102_role_groups_and_rate_limits.sql');
const CHECK = process.argv.includes('--check');

const ROLES = ['regular_member', 'department_manager', 'department_director', 'division_director', 'acting_manager', 'hr_admin',
  'integrated_operations', 'integrated_operations_director', 'campaigns_leadership', 'executive_council', 'managing_trustee'];

// Which group each hard-coded list becomes: by the sorted set of roles, then by function name
// where two groups share the same roles today (dashboard / practice_leader).
const key = (roles) => [...roles].sort().join(',');
const BY_SET = {
  [key(['department_director', 'division_director', 'department_manager', 'acting_manager'])]: 'department_head',
  [key(['executive_council', 'managing_trustee'])]: 'board',
  [key(['department_manager', 'department_director', 'division_director', 'acting_manager', 'integrated_operations',
    'integrated_operations_director', 'hr_admin', 'executive_council', 'managing_trustee'])]: 'leave_viewer',
  [key(['integrated_operations', 'integrated_operations_director', 'campaigns_leadership', 'hr_admin', 'executive_council',
    'managing_trustee'])]: 'joint_host',
  [key(['department_manager', 'department_director', 'division_director', 'acting_manager', 'integrated_operations',
    'campaigns_leadership', 'hr_admin', 'executive_council', 'managing_trustee'])]: 'onboarding_template_role',
  [key(['integrated_operations', 'executive_council'])]: 'council_reviewed_volunteering',
  [key(['integrated_operations', 'campaigns_leadership', 'executive_council'])]: 'no_show_protected',
  [key(['executive_council', 'managing_trustee', 'integrated_operations', 'integrated_operations_director'])]: 'digest_recipient',
};
const TEN = key(['department_manager', 'acting_manager', 'department_director', 'division_director', 'integrated_operations',
  'integrated_operations_director', 'campaigns_leadership', 'hr_admin', 'executive_council', 'managing_trustee']);
const BY_FUNCTION = { 'app.can_see_dashboard': { [TEN]: 'dashboard' }, 'app.load_practice_data': { [TEN]: 'practice_leader' } };

// Lists left as they are, with the reason (printed into the migration's header).
const KEEP = {
  'app.seed_role_allowed_capabilities': 'seeds role templates once (migration 1000); not a rule a new role joins',
  'api.set_onboarding_item': 'notification filter: the HR office and the Council by capability, not a group of ranks',
  'api.submit_legacy_volunteering_claim': 'notification filter: the HR office and the Council by capability, not a group of ranks',
};

// Rate limits (migration 4101). Every other api.* write gets api_write, 300 an hour.
const LIMITS = {
  'api.file_complaint': ['complaint', 5, '1 day'],
  'api.raise_issue': ['issue', 10, '1 day'],
  'api.send_department_request': ['request', 20, '1 day'],
  'api.request_leave': ['leave', 5, '1 day'],
  'api.submit_volunteering_entry': ['volunteering_entry', 30, '1 day'],
  'api.admin_create_invitation': ['invitation', 40, '1 day'],
  'api.set_card_photo': ['card_photo', 10, '1 day'],
  'api.joint_session_open': ['joint_session', 5, '1 day'],
  'api.set_card_style': ['card', 30, '1 hour'],
  'api.set_card_photo_visibility': ['card', 30, '1 hour'],
  'api.clear_card_photo': ['card', 30, '1 hour'],
};
const SAFETY_NET = ['api_write', 300, '1 hour'];
// Writes that are not limited: first sign-in has no member yet; the digest runs on a token;
// marking notifications read and the intro's stops are housekeeping of the
// member's own view, called often by the site itself.
const NO_LIMIT = {
  'api.claim_invitation': 'first sign-in: no member yet',
  'api.friday_digest_mail': 'runs on the digest token, not a member',
  'api.mark_notification_read': 'the site calls it as the member reads their inbox',
  'api.mark_all_notifications_read': 'the site calls it as the member reads their inbox',
  'api.intro_mark_stop': 'one call per stop of the guided intro',
};

// ------------------------------------------------------------------ parse --
const files = fs.readdirSync(DIR).filter((f) => f.endsWith('.sql') && f < '20261206004102').sort();
const latest = new Map();
for (const file of files) {
  const text = fs.readFileSync(path.join(DIR, file), 'utf8');
  const re = /create\s+(?:or\s+replace\s+)?function\s+([\w.]+)\s*\(/gi;
  let m;
  while ((m = re.exec(text))) {
    const start = m.index;
    let depth = 0, i = m.index + m[0].length - 1;
    for (; i < text.length; i++) { if (text[i] === '(') depth++; else if (text[i] === ')' && --depth === 0) break; }
    const params = text.slice(m.index + m[0].length, i);
    const tagM = /\$(\w*)\$/.exec(text.slice(i));
    const tag = tagM[0];
    const bodyStart = i + tagM.index + tag.length;
    const bodyEnd = text.indexOf(tag, bodyStart);
    const semi = text.indexOf(';', bodyEnd + tag.length);
    const types = params.replace(/--[^\n]*/g, '').split(',').map((p) => p.replace(/\bdefault\b[\s\S]*$/i, '').trim().split(/\s+/).slice(1).join(' ').toLowerCase()).join(', ');
    const name = m[1].toLowerCase();
    latest.set(`${name}(${types})`, { name, file, text: text.slice(start, semi + 1), header: text.slice(start, bodyStart), body: text.slice(bodyStart, bodyEnd), tag, tail: text.slice(bodyEnd, semi + 1) });
    re.lastIndex = semi + 1;
  }
}

// ---------------------------------------------------------------- rewrite --
const isRole = (s) => ROLES.includes(s);
const out = [];
const unmapped = [];
const limited = [];
const notes = [];
for (const [sig, fn] of [...latest].sort((a, b) => a[0].localeCompare(b[0]))) {
  let body = fn.body;
  const changes = [];
  const groupFor = (items) => BY_FUNCTION[fn.name]?.[key(items)] ?? BY_SET[key(items)];
  const swap = (whole, items, make) => {
    if (items.length < 2 || !items.some(isRole)) return whole;
    if (KEEP[fn.name]) return whole;
    const g = groupFor(items);
    if (!g) { unmapped.push(`${sig}: ${items.join(', ')}`); return whole; }
    changes.push(g);
    return make(g);
  };
  body = body.replace(/(\b[\w.]*role_code)\s+in\s*\(([^()]*)\)/gi, (whole, col, inner) =>
    swap(whole, (inner.match(/'[a-z_]+'/g) ?? []).map((s) => s.slice(1, -1)), (g) => `${col} = any (app.role_group_roles('${g}'))`));
  body = body.replace(/array\s*\[([^\]]*)\]/gi, (whole, inner) => {
    const items = (inner.match(/'[a-z_]+'/g) ?? []).map((s) => s.slice(1, -1));
    if (!/^\s*('[a-z_]+'\s*,?\s*)+$/.test(inner)) return whole; // only plain literal lists
    return swap(whole, items, (g) => `app.role_group_roles('${g}')`);
  });

  let limit = null;
  if (fn.name.startsWith('api.') && !NO_LIMIT[fn.name] && !/\b(stable|immutable)\b/i.test(fn.header)) {
    const writes = /\b(insert\s+into|update\s+(public|app)\.|delete\s+from)\b/i.test(fn.body);
    if (writes) {
      if (!/language\s+plpgsql/i.test(fn.header)) notes.push(`${sig}: writes but is not plpgsql, so not limited`);
      else {
        limit = LIMITS[fn.name] ?? SAFETY_NET;
        const b = /\bbegin\b/i.exec(body);
        body = body.slice(0, b.index + b[0].length) +
          `\n  perform app.rate_limit('${limit[0]}', ${limit[1]}, interval '${limit[2]}');  -- migration 4101` + body.slice(b.index + b[0].length);
        limited.push(`${fn.name} ${limit.join(' ')}`);
      }
    }
  }
  if (!changes.length && !limit) continue;
  const what = [changes.length ? `role groups: ${[...new Set(changes)].join(', ')}` : null, limit ? `rate limit: ${limit[0]}` : null].filter(Boolean).join('; ');
  out.push(`-- ${sig}, from ${fn.file} (${what})\n${fn.header}${body}${fn.tail}\n`);
}
for (const n of Object.keys({ ...LIMITS })) if (!limited.some((l) => l.startsWith(n + ' '))) unmapped.push(`${n}: has a rate limit but was not found as an api write`);

if (CHECK || unmapped.length) {
  console.log(limited.join('\n'));
  console.log('\nnotes:\n' + notes.join('\n'));
  if (unmapped.length) { console.error('\nUNMAPPED:\n' + unmapped.join('\n')); process.exit(1); }
  if (CHECK) process.exit(0);
}

const header = `-- =============================================================================
-- Migration 4102: role groups and rate limits applied to the functions (plan stream C).
-- GENERATED by supabase/scripts/gen_role_groups.mjs from the latest definition of each function
-- in the migrations before it. Do not edit by hand; see the script for the rules.
--   * Hard-coded role lists become app.role_group_roles('<group>') (groups: migration 4100).
--     Lists kept as they are:
${Object.entries(KEEP).map(([f, why]) => `--       ${f}: ${why}`).join('\n')}
--   * api.* writes call app.rate_limit (migration 4101) first. Not limited:
${Object.entries(NO_LIMIT).map(([f, why]) => `--       ${f}: ${why}`).join('\n')}
${notes.map((n) => `--       ${n}`).join('\n')}
-- Grants carry over (create or replace keeps them).
-- =============================================================================

`;
fs.writeFileSync(OUT, header + out.join('\n'));
console.log(`wrote ${OUT}: ${out.length} functions (${limited.length} rate-limited)`);
