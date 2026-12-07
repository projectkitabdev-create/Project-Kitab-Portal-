// One-off owner script: brings tasks from the old Campaign Operations mastersheet (.xlsx) into
// the portal's work assignments. Only tasks, priorities, due dates, assignees, statuses and
// deliverable links are carried over.
//
//   node supabase/scripts/import_campaign_tasks.mjs --xlsx "<path to mastersheet.xlsx>"            (dry run)
//   node supabase/scripts/import_campaign_tasks.mjs --xlsx "<path to mastersheet.xlsx>" --apply    (writes)
//
// From the repository root, after `npx.cmd supabase link`. The repository never holds member data:
//  - names and emails are read from the spreadsheet on this machine only;
//  - a review sheet (old owner text -> matched member) is written NEXT TO THE SPREADSHEET, outside
//    the repository, for the owner to check;
//  - the SQL goes to a temp file that is deleted after it runs; output names members by ID only.
//
// Rules (owner decisions, 7 Dec 2026):
//  - Owners with no active portal account are skipped and listed in the review sheet.
//  - Tasks with more than one owner who has a portal account are held unless --multi is passed.
//    With --multi they become shared tasks (migration 4200): one copy per active owner, linked
//    by a shared reference, each with its own progress.
//  - Every task is assigned through the Campaigns department (owner, 7 Dec 2026); the old wing is
//    kept as text in the description.
//  - The assigner is a head of Campaigns other than the assignee: the old "Wing Director /
//    Accountable" when that person is one, otherwise the longest-serving one; an Executive Council
//    member only if Campaigns has no other head.
//  - Open tasks (to do, changes requested) send one portal notification; finished ones stay silent.
//  - Running it again skips tasks already imported (each carries its old task ID in its description).

import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import ExcelJS from 'exceljs';

const args = process.argv.slice(2);
const xlsx = args.includes('--xlsx') ? args[args.indexOf('--xlsx') + 1] : null;
const apply = args.includes('--apply');
const multi = args.includes('--multi');
if (!xlsx) { console.error('Usage: node supabase/scripts/import_campaign_tasks.mjs --xlsx "<mastersheet.xlsx>" [--apply]'); process.exit(1); }

// ---------------------------------------------------------------- read the sheet
const cellValue = (c) => {
  const v = c.value;
  if (v == null) return null;
  if (v instanceof Date) return v;
  if (typeof v === 'object') {
    if ('result' in v) return v.result ?? null;
    if ('richText' in v) return v.richText.map((t) => t.text).join('');
    if ('text' in v) return typeof v.text === 'string' ? v.text : v.text?.richText?.map((t) => t.text).join('') ?? null;
    if ('hyperlink' in v) return v.hyperlink;
  }
  return v;
};
function readSheet(wb, name, firstHeader) {
  const ws = wb.getWorksheet(name);
  if (!ws) throw new Error(`Sheet "${name}" not found.`);
  const rows = [];
  ws.eachRow((r) => { const a = []; r.eachCell({ includeEmpty: true }, (c, i) => { a[i - 1] = cellValue(c); }); rows.push(a); });
  const hi = rows.findIndex((r) => r[0] === firstHeader);
  if (hi < 0) throw new Error(`Sheet "${name}" has no "${firstHeader}" header.`);
  const header = rows[hi];
  return rows.slice(hi + 1)
    .map((r) => Object.fromEntries(header.map((h, i) => [h, r[i] ?? null]).filter(([h]) => h != null)))
    .filter((o) => Object.values(o).some((v) => v != null && v !== ''));
}

const wb = new ExcelJS.Workbook();
await wb.xlsx.readFile(xlsx);
const tasks = readSheet(wb, 'Task Register', 'Task ID').filter((t) => String(t['Task / Deliverable'] ?? '').trim());
const directory = readSheet(wb, 'Team Directory', 'Member Name');

// ---------------------------------------------------------------- match owner text to people
const norm = (s) => String(s ?? '').toLowerCase().replace(/[^a-z ]/g, ' ').replace(/\s+/g, ' ').trim();
const people = directory
  .map((d) => ({ name: String(d['Member Name'] ?? '').trim(), key: norm(d['Member Name']), email: String(d['Google Email'] ?? '').trim().toLowerCase() }))
  .filter((p) => p.key && p.email.includes('@'));
const firstNameCount = new Map();
for (const key of new Set(people.map((p) => p.key))) { const f = key.split(' ')[0]; firstNameCount.set(f, (firstNameCount.get(f) ?? 0) + 1); }
function matchPeople(text) {
  const t = ` ${norm(text)} `;
  const hits = people.filter((p) => t.includes(` ${p.key} `)
    || (firstNameCount.get(p.key.split(' ')[0]) === 1 && p.key.split(' ')[0].length > 2 && t.includes(` ${p.key.split(' ')[0]} `)));
  const byName = new Map();
  for (const h of hits) byName.set(h.key, [...(byName.get(h.key) ?? []), h]);  // one person may have two emails
  return [...byName.values()].map((list) => ({ name: list[0].name, emails: [...new Set(list.map((x) => x.email))] }));
}

// ---------------------------------------------------------------- map fields
const priority = (s) => (/p1/i.test(s ?? '') ? 'high' : /p3/i.test(s ?? '') ? 'low' : 'normal');
const status = (s) => {
  const v = String(s ?? '').toLowerCase();
  if (/published|delivered|approved/.test(v)) return 'approved';
  if (/changes/.test(v)) return 'changes_requested';
  if (/cancel/.test(v)) return 'cancelled';
  return 'assigned';  // Backlog, Ready or blank
};
const isoDay = (d) => (d instanceof Date ? d.toISOString().slice(0, 10) : null);
const httpsLink = (s) => { const v = String(s ?? '').trim(); return /^https:\/\/\S+$/.test(v) ? v : null; };

const rows = tasks.map((t, i) => {
  const owners = matchPeople(t['Owner (Role / Name)']);
  const accountable = matchPeople(t['Wing Director / Accountable']);
  return {
    n: i + 1,
    oldId: String(t['Task ID']).trim(),
    campaign: String(t['Campaign / Workstream ID'] ?? '').trim(),
    title: String(t['Task / Deliverable']).trim().replace(/\s+/g, ' ').slice(0, 160),
    detail: String(t['Task Description'] ?? '').trim(),
    wing: String(t['Department / Wing'] ?? '').replace(/\s+/g, ' ').trim().slice(0, 80),
    priority: priority(t['Priority']),
    status: status(t['Status']),
    due: isoDay(t['Due Date']),
    link: httpsLink(t['Submission Link']),
    ownerText: String(t['Owner (Role / Name)'] ?? '').replace(/\s+/g, ' ').trim(),
    owners,
    accountable,
  };
});

// ---------------------------------------------------------------- SQL
const payload = rows.map((r) => ({
  n: r.n, old_id: r.oldId, campaign: r.campaign, title: r.title, detail: r.detail, wing: r.wing,
  priority: r.priority, status: r.status, due: r.due, link: r.link,
  owners: r.owners.map((o) => o.emails), accountable: r.accountable.flatMap((a) => a.emails),
}));
const tag = `j${randomBytes(6).toString('hex')}`;
const sql = `-- Generated by import_campaign_tasks.mjs. Contains member emails: deleted after it runs.
begin;
create temp table import_result (n int, old_id text, member_id text, outcome text, assignment_id text);
do $do$
declare
  r jsonb; owner jsonb; v_member text; v_portal text[]; v_dept text; v_assigner text; v_template text; v_stage text;
  v_id text; v_desc text; v_marker text; v_status text; v_known int; v_shared text; v_multi boolean := ${multi ? 'true' : 'false'}; v_apply boolean := ${apply ? 'true' : 'false'};
begin
  for r in select * from jsonb_array_elements($${tag}$${JSON.stringify(payload)}$${tag}$::jsonb) loop
    -- Portal members among the owners (one entry per person; a person may have two emails).
    v_portal := array(
      select distinct on (o.ord) m.member_id
      from jsonb_array_elements(r -> 'owners') with ordinality o(emails, ord)
      join public.members m on m.email_lower in (select jsonb_array_elements_text(o.emails)) and m.status = 'active'
      order by o.ord, m.member_id);
    if coalesce(array_length(v_portal, 1), 0) = 0 then
      insert into import_result
      select (r->>'n')::int, r->>'old_id', m.member_id, 'skipped: invited, not signed in yet (run again later)', null
        from public.members m
       where m.status = 'invited' and m.email_lower in (select jsonb_array_elements_text(o) from jsonb_array_elements(r -> 'owners') o);
      if not found then
        insert into import_result values ((r->>'n')::int, r->>'old_id', null, 'skipped: no owner with a portal account', null);
      end if;
      continue;
    end if;
    -- Owners with any portal account (also inactive or invited) decide whether a task is shared,
    -- so a task is not handed to one owner just because another's account is not active.
    select count(distinct o.ord) into v_known
      from jsonb_array_elements(r -> 'owners') with ordinality o(emails, ord)
     where exists (select 1 from public.members m where m.email_lower in (select jsonb_array_elements_text(o.emails)));
    if (array_length(v_portal, 1) > 1 or v_known > 1) and not v_multi then
      insert into import_result
      select (r->>'n')::int, r->>'old_id', x,
             case when exists (select 1 from public.work_assignments
                                where member_id = x and position('[Campaign Operations ' || (r->>'old_id') || ']' in description) > 0)
                  then 'skipped: already imported' else 'held: several owners (waits for multiple assignees)' end, null
        from unnest(v_portal) x;
      continue;
    end if;
    v_marker := '[Campaign Operations ' || (r->>'old_id') || ']';
    -- A task with several owners becomes one shared task (each keeps their own progress); a rerun
    -- joins the copies already imported.
    v_shared := null;
    if array_length(v_portal, 1) > 1 then
      v_shared := coalesce((select shared_ref from public.work_assignments
                             where position(v_marker in description) > 0 and shared_ref is not null limit 1), app.new_id('WS-', 12));
    end if;
    foreach v_member in array v_portal loop
      if exists (select 1 from public.work_assignments where member_id = v_member and position(v_marker in description) > 0) then
        insert into import_result values ((r->>'n')::int, r->>'old_id', v_member, 'skipped: already imported', null);
        continue;
      end if;
      -- Every task goes through Campaigns; its heads review it.
      v_dept := 'campaigns';
      -- Assigner: a head of Campaigns other than the assignee (the accountable person first),
      -- else a Council member.
      v_assigner := coalesce(
        (select ra.member_id from public.role_assignments ra join public.members m on m.member_id = ra.member_id and m.status = 'active'
          join public.role_groups g on g.group_code = 'department_head' and g.role_code = ra.role_code
          where ra.revoked_at is null and ra.department_id = v_dept and ra.member_id <> v_member
          order by (m.email_lower in (select jsonb_array_elements_text(r -> 'accountable'))) desc, ra.granted_at limit 1),
        (select ra.member_id from public.role_assignments ra join public.members m on m.member_id = ra.member_id and m.status = 'active'
          where ra.revoked_at is null and ra.role_code = 'executive_council' and ra.member_id <> v_member order by ra.granted_at limit 1));
      if v_assigner is null then
        insert into import_result values ((r->>'n')::int, r->>'old_id', v_member, 'skipped: no one to stand as assigner', null);
        continue;
      end if;
      v_status := r->>'status';
      v_template := app.department_template(v_dept);
      select stage_id into v_stage from public.workflow_stages where template_id = v_template
       order by case when v_status = 'approved' then -sort_order else sort_order end limit 1;
      v_desc := left(nullif(r->>'detail', ''), 1000);
      v_desc := coalesce(v_desc || E'\\n\\n', '') || 'Brought over from Campaign Operations'
                || coalesce(', campaign ' || nullif(r->>'campaign', ''), '')
                || coalesce(', wing ' || nullif(r->>'wing', ''), '') || '. ' || v_marker;
      insert into public.work_assignments (member_id, department_id, title, description, priority, status, due_date,
                                           assigned_by_member_id, started_at, submission_count, cancelled_at,
                                           cancelled_by_member_id, cancel_reason, workflow_template_id, stage_id, details, shared_ref)
      values (v_member, v_dept, r->>'title', left(v_desc, 1200), r->>'priority', v_status, (r->>'due')::date,
              v_assigner,
              case when v_status in ('approved', 'changes_requested') then now() end,
              case when v_status in ('approved', 'changes_requested') then 1 else 0 end,
              case when v_status = 'cancelled' then now() end,
              case when v_status = 'cancelled' then v_assigner end,
              case when v_status = 'cancelled' then 'Cancelled in Campaign Operations.' end,
              v_template, v_stage, '{}'::jsonb, v_shared)
      returning assignment_id into v_id;
      if v_status in ('approved', 'changes_requested') then
        insert into public.work_submissions (assignment_id, member_id, department_id, revision_number, note, evidence_url,
                                             review_status, reviewed_by_member_id, reviewed_at)
        values (v_id, v_member, v_dept, 1, 'Submitted in Campaign Operations.', r->>'link',
                v_status, v_assigner, now());
      end if;
      perform app.audit('work', 'work.imported', v_member, v_id, v_dept, 'Imported from Campaign Operations',
                        jsonb_build_object('oldTaskId', r->>'old_id', 'assignedBy', v_assigner));
      if v_apply and v_status in ('assigned', 'changes_requested') then  -- a dry run never notifies
        perform app.notify(v_member, 'work', 'work.assignment_received', 'New work assigned',
                           'A task from Campaign Operations was added to your workspace.', 'work', v_id);
      end if;
      insert into import_result values ((r->>'n')::int, r->>'old_id', v_member, 'imported: ' || v_status || ' in ' || v_dept || ', assigned by ' || v_assigner, v_id);
    end loop;
  end loop;
end $do$;
${apply ? 'commit;' : '-- Dry run: no commit, so everything is rolled back when the connection closes.'}
select n, old_id, member_id, outcome, assignment_id from import_result order by n, member_id;
`;

const sqlFile = join(tmpdir(), `kitab-import-${process.pid}.sql`);
writeFileSync(sqlFile, sql, { mode: 0o600 });
let out;
try {
  out = execFileSync(process.platform === 'win32' ? 'npx.cmd' : 'npx',
    ['supabase', 'db', 'query', '--linked', '--yes', '-o', 'json', '-f', process.platform === 'win32' ? `"${sqlFile}"` : sqlFile],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'], shell: process.platform === 'win32', maxBuffer: 1 << 24 });
} finally {
  rmSync(sqlFile, { force: true });
}
const parsed = JSON.parse(out.slice(out.indexOf('{')));
const result = parsed.rows ?? [];

// ---------------------------------------------------------------- report
const csv = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
const reviewPath = join(dirname(xlsx), 'kitab-task-import-review.csv');
const lines = [['Row', 'Old task ID', 'Title', 'Old owner text', 'Matched people', 'Portal member ID', 'Outcome'].map(csv).join(',')];
for (const r of rows) {
  const res = result.filter((x) => x.n === r.n);
  const matched = r.owners.map((o) => o.name).join('; ') || '(no one matched)';
  if (!res.length) lines.push([r.n, r.oldId, r.title, r.ownerText, matched, '', 'not processed'].map(csv).join(','));
  for (const x of res) lines.push([r.n, r.oldId, r.title, r.ownerText, matched, x.member_id ?? '', x.outcome].map(csv).join(','));
  const unmatched = r.owners.filter((o) => !res.some((x) => x.member_id));
  if (unmatched.length && res.some((x) => x.member_id)) { /* partial matches are visible in the people column */ }
}
writeFileSync(reviewPath, `${lines.join('\r\n')}\r\n`);

const count = (re) => result.filter((x) => re.test(x.outcome)).length;
for (const x of result) console.log(`#${String(x.n).padStart(2)} ${x.old_id.padEnd(12)} ${String(x.member_id ?? '-').padEnd(18)} ${x.outcome}`);
console.log(`\n${apply ? 'APPLIED' : 'DRY RUN (nothing saved)'}: ${count(/^imported/)} imported, ${count(/^held/)} held for multiple assignees, `
  + `${count(/^skipped/)} skipped. Review sheet (has names, stays on this machine): ${reviewPath}`);
