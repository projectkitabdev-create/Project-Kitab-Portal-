// Automated UI/accessibility check against a FAKE Supabase backend (synthetic data only).
// Run with `npm run check:ui` (builds with .env.uicheck, then runs this script).
// Requires Playwright with Chromium. One-time on a laptop:
//   npm i -D playwright  and then  npx playwright install chromium
// Fails (exit 1) on: text < 12px, WCAG AA contrast failures, buttons/nav targets < 44px,
// horizontal overflow, missing skip link, JavaScript errors, or a serious or critical axe-core
// (WCAG 2.2 A/AA) violation. UI_AXE=all also lists moderate and minor ones without failing.
import { createServer } from 'node:http';
import { volunteerScenarios } from './ui-check-volunteer.mjs';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { extname, join, resolve } from 'node:path';
import { createRequire } from 'node:module';
import { gzipSync } from 'node:zlib';
import { GUIDE_INIT, makeKit } from './guide-kit.mjs';
import { defineClips } from './guide-clips.mjs';

const require = createRequire(import.meta.url);
let chromium;
try { ({ chromium } = require('playwright')); } catch {
  console.error('Playwright is not installed. Run: npm i -D playwright && npx playwright install chromium');
  process.exit(2);
}

// axe-core runs inside each page after its interaction, so drawers and menus are audited open.
const AXE = await readFile(require.resolve('axe-core/axe.min.js'), 'utf8');

const DIST = resolve('dist-uicheck');
const CERTIFICATES_ON = /CERTIFICATES_ON: boolean = true/.test(await readFile('src/lib/certificate.ts', 'utf8'));
const OUT = resolve('ui-check-output');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.webp': 'image/webp', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };

// --- static server with SPA fallback --------------------------------------
const server = createServer(async (req, res) => {
  const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  const file = join(DIST, path);
  try {
    const body = await readFile(extname(file) ? file : join(DIST, 'index.html'));
    const type = TYPES[extname(file)] ?? 'text/html';
    // Compressed like the live site (Cloudflare sends brotli), so the slow-phone timings are fair.
    if (/gzip/.test(req.headers['accept-encoding'] ?? '') && /javascript|css|html|json|svg/.test(type)) {
      res.writeHead(200, { 'content-type': type, 'content-encoding': 'gzip' }).end(gzipSync(body));
    } else res.writeHead(200, { 'content-type': type }).end(body);
  } catch { res.writeHead(200, { 'content-type': 'text/html' }).end(await readFile(join(DIST, 'index.html'))); }
});
// UI_PORT lets two checkouts run their checks at the same time.
const PORT = Number(process.env.UI_PORT) || 4319;
await new Promise((r) => server.listen(PORT, '127.0.0.1', r));
const BASE = `http://127.0.0.1:${PORT}`;

// --- synthetic backend ----------------------------------------------------
const PROFILE = {
  ok: true,
  member: { memberId: 'PK-MBR-SYNTH01', displayName: 'Synthetic Council Member', email: 'founder@example.org',
            memberType: 'appointed_role', tier: null, primaryDepartmentId: 'content_writing' },
  departments: ['content_writing', 'pr'],
  roles: [{ roleCode: 'regular_member', departmentId: null }, { roleCode: 'executive_council', departmentId: null }],
  capabilities: [
    ...['work.read.self', 'work.start.self', 'work.submit.self', 'onboarding.read.self', 'onboarding.complete.self',
        'volunteer.hours.read.self', 'hr.members.read', 'hr.members.manage', 'hr.tiers.manage', 'hr.onboarding.read', 'hr.audit.read',
        'admin.members.read', 'admin.members.manage', 'work.read.all', 'work.assign.all', 'work.review.all',
        'volunteer.hours.review.managers', 'volunteer.hours.review.executive', 'volunteer.hours.submit.self',
        'hr.volunteering.read', 'hr.volunteering.manage', 'operations.read.all', 'operations.analytics.read', 'hr.onboarding.review', 'campaigns.read.all', 'campaigns.manage'].map((code) => ({ code, departmentId: null }))
  ],
  unreadNotifications: 2
};
// The shell's personas (DESIGN.md, Navigation): the same synthetic member holding one role each.
const SELF = ['work.read.self', 'work.start.self', 'work.submit.self', 'onboarding.read.self', 'volunteer.hours.read.self', 'volunteer.hours.submit.self'];
const asPersona = (roleCode, extra = [], memberType = 'regular_member', departmentId = null) => ({
  ...PROFILE,
  member: { ...PROFILE.member, displayName: 'Synthetic Member', memberType, tier: memberType === 'regular_member' ? 'member' : null },
  roles: [{ roleCode: 'regular_member', departmentId: null }, ...(roleCode ? [{ roleCode, departmentId }] : [])],
  capabilities: [...SELF.map((code) => ({ code, departmentId: null })), ...extra],
  unreadNotifications: 2
});
/** Today for each department, role and tier (docs/TAILORED-TODAY.md). Every record is made up. */
function todayScenarios() {
  const D = (n) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(Date.now() + n * 864e5));
  const DEPTS = { content_writing: 'Content Writing', graphic_design: 'Graphic Design', social_media_marketing: 'Social Media Marketing', curriculum_development: 'Curriculum Development', volunteer_management: 'Volunteer Management',
    pr_outreach: 'PR and Outreach', campaigns: 'Campaigns Department', mumbai_team: 'Mumbai Team', bangalore_team: 'Bangalore Team', human_resources: 'Human Resources', integrated_operations: 'Integrated Operations', executive_council: 'Executive Council' };
  const DIV = { content_writing: 'multimedia', graphic_design: 'multimedia', social_media_marketing: 'multimedia', curriculum_development: 'programs_education', volunteer_management: 'programs_education', mumbai_team: 'expansions', bangalore_team: 'expansions', pr_outreach: 'pr_outreach' };
  const departments = Object.entries(DEPTS).map(([department_id, name]) => ({ department_id, name, division_id: DIV[department_id] ?? department_id, status: 'active' }));
  const who = (dept, role, tier, caps = []) => ({ ...PROFILE, member: { ...PROFILE.member, displayName: 'Synthetic Member', memberType: role ? 'appointed_role' : 'regular_member', tier: role ? null : tier, primaryDepartmentId: dept },
    departments: dept ? [dept] : [], roles: [{ roleCode: 'regular_member', departmentId: null }, ...(role ? [{ roleCode: role, departmentId: ['executive_council', 'managing_trustee', 'hr_admin', 'integrated_operations', 'integrated_operations_director', 'campaigns_leadership'].includes(role) ? null : dept }] : [])],
    capabilities: [...SELF, ...caps].map((code) => ({ code, departmentId: /department/.test(code) ? dept : null })) });
  const HEAD = ['work.read.department', 'work.assign.department'];
  const ORG = ['operations.read.all', 'operations.analytics.read', 'work.read.all', 'campaigns.read.all', 'campaigns.manage'];
  const COUNCIL = [...ORG, 'admin.members.read', 'admin.members.manage'];
  const task = (i, dept, status, due, member = 'PK-MBR-SYNTH0' + (1 + i % 4)) => ({ assignment_id: 'TD-' + i, ref: 'TSK-08' + i, member_id: member, department_id: dept, title: ['Winter drive story', 'Three captions for the book drive', 'Education map, part 3', 'Reading aloud, a long synthetic title that wraps', 'Volunteer spotlight', 'Poster for Sunday', 'Partner thank-you'][i % 7], status, priority: 'normal', due_date: due === null ? null : D(due), assigned_at: ISO(90), updated_at: ISO(30) });
  const team = (dept) => [task(0, dept, 'assigned', 4), task(1, dept, 'in_progress', -2), task(2, dept, 'submitted', 1), task(3, dept, 'in_progress', 3), task(4, dept, 'changes_requested', 2), task(5, dept, 'approved', -3), task(6, dept, 'assigned', 9)];
  const mine = (dept) => [task(0, dept, 'assigned', 3, 'PK-MBR-SYNTH01'), task(1, dept, 'submitted', 1, 'PK-MBR-SYNTH01'), task(2, dept, 'in_progress', 6, 'PK-MBR-SYNTH01'), task(5, dept, 'approved', -4, 'PK-MBR-SYNTH01')];
  const folders = (dept) => [{ department_id: dept, position: 1, title: 'Synthetic plans', link: 'https://drive.google.com/drive/folders/synthetic-a' }, { department_id: dept, position: 2, title: 'Photos with consent', link: 'https://drive.google.com/drive/folders/synthetic-b' }];
  const request = (i, from, to, status, due, title) => ({ request_id: 'RQ-T' + i, from_department_id: from, to_department_id: to, kind: 'copy', title, brief: 'Synthetic', needed_by: D(due), link_url: null, status, requested_by_member_id: 'PK-MBR-SYNTH02', requester_name: 'Synthetic', sent_at: ISO(20), reply_due_at: ISO(-5), replied_at: null, owner_member_id: null, owner_name: null, return_reason: null, delivered_at: null, delivery_note: null, delivery_url: null });
  const post = (i, n, title, status, more = {}) => ({ post_id: 'PT-' + i, planned_on: D(n), platform: 'instagram', pillar: 'impact', goal: 'inform', title, notes: null, shows_people: 'none', status, owner_member_id: 'PK-MBR-SYNTH01', owner_name: 'Synthetic', is_mine: i === 2, can_edit: true, copy_not_needed: true, design_not_needed: true, copy_status: null, design_status: null, consent_confirmed: false, slipped: false, results_due: false, can_approve: true, sends: [], pictures: [], ...more });
  const posts = [post(1, 0, 'Winter recap', 'scheduled'), post(2, 3, 'Story hour Reel', 'planned'), post(3, 5, 'Education map 3', 'planned', { design_not_needed: false, design_status: 'accepted' }), post(4, 9, 'Partner thanks', 'approved'), post(5, -2, 'Quote card', 'planned', { slipped: true })];
  const modules = ['Story stones', 'Counting', 'Animal sounds', 'Paper boats', 'Market maths', 'Build a bridge'].map((title, i) => ({ assignmentId: 'MD-' + i, ref: 'TSK-07' + i, title, description: '', departmentId: 'curriculum_development', department: 'Curriculum Development', doneBy: 'Synthetic', signedOffBy: null, signedOffAt: ISO(100), note: null, link: null, kind: 'lesson_plan', ageGroup: i < 3 ? '5-7' : i < 5 ? '8-10' : '11-14', tags: [], canEdit: false }));
  const drive = (id, dept, hours, title) => ({ drive_id: id, department_id: dept, kind: 'drive', title, location: 'Synthetic community library', starts_at: ISO(-hours), ends_at: ISO(-hours - 2), capacity: 12, status: 'open', briefed_at: null, volunteers_called_at: ISO(40), details: '', poc_member_id: 'PK-MBR-SYNTH02', photo_url: null, closed_at: null, cancel_reason: null, reminders_sent_at: null });
  const partner = (i, name, stage, more = {}) => ({ partner_id: 'PN-' + i, name, kind: 'school', city: 'Synthetic', stage, closed: false, closed_reason: null, owner_member_id: 'PK-MBR-SYNTH01', owner_name: 'Synthetic', next_step: 'Call back', next_step_due: D(-1), overdue: false, checkin_due: false, mou_ending: false, is_mine: i < 4, can_edit: true, ...more });
  const partners = [partner(1, 'Blue Kite Club', 1), partner(2, 'Greenfield School', 4, { overdue: true }), partner(3, 'Sunrise School', 8, { checkin_due: true }), partner(4, 'Maple College', 5), partner(5, 'Open Door NGO', 8), partner(6, 'Seaside School', 6)];
  const place = (id, kind, parent, name, stage) => ({ place_id: id, kind, parent_id: parent, name, stage, stage_entered_on: stage === null ? null : D(-20), paused: false, paused_reason: null, lead_name: null, area: null, poc_member_id: null, poc_name: null, drive_days: null, drive_from: null, drive_to: null, status: 'active', gate: null, gate_status: null, checkin_due: null, partner_name: null, can_edit: false, sites: 1, next_drive: null });
  const places = [place('PL-S', 'state', null, 'Synthetic State', null), place('PL-M', 'city', 'PL-S', 'Mumbai', 3), place('PL-B', 'city', 'PL-S', 'Bengaluru', 1), place('PL-M1', 'site', 'PL-M', 'Synthetic Harbour Library', null)];
  const gate = ['pilot_drives', 'turnout', 'returned', 'coordinator_happy', 'no_safety_issue'].map((key, i) => ({ key, auto: true, done: i % 2 === 1 }));
  const issue = (i, level, hours, title) => ({ issue_id: 'IS-' + i, ref: 'ISS-00' + i, department_id: 'campaigns', category: 'operations', title, details: '', level, status: 'open', raised_by_member_id: 'PK-MBR-SYNTH02', raised_at: ISO(hours), went_direct_to_board: false, level_entered_at: ISO(hours), first_response_at: null, board_tag: null, settled_at: null, outcome: null });
  const subs = { period: D(-30), tasks: ['content_writing', 'graphic_design'].map((departmentId, i) => ({ ref: 'S' + i, who: 'Synthetic', departmentId, state: 'assigned', overdue: !i, remindedAt: null, canRemind: false })), internships: [],
    reports: Object.keys(DEPTS).slice(0, 9).map((departmentId, i) => ({ ref: departmentId, who: DEPTS[departmentId], departmentId, state: i % 4 === 3 ? 'missing' : 'sent', remindedAt: null, canRemind: false })),
    induction: [1, 2, 3].map((i) => ({ ref: 'I' + i, who: 'Synthetic Joiner ' + i, departmentId: 'graphic_design', state: ['submitted', 'in_progress', 'not_started'][i - 1], remindedAt: null, canRemind: false })) };
  const months = [-5, -4, -3, -2, -1].map((n, i) => { const d = new Date(Date.UTC(2026, 11 + n + 1, 1)); return { report_id: 'MR' + i, department_id: 'graphic_design', period: d.toISOString().slice(0, 10), numbers: { tasks_approved: 8 + i * 3, hours_approved: 20 + i * 4, members_active: 5 + i } }; });
  const row = (departmentId, i) => ({ departmentId, name: DEPTS[departmentId], divisionId: DIV[departmentId] ?? departmentId, divisionName: '', mine: false, members: 6 + i, openWork: 4 + i, overdue: i % 3, awaitingReview: i, hoursLast30Days: 10 + i, upcomingDrives: 0, requestsWaiting: 0, awayToday: 0 });
  const board = { ...RPCS_ORG(), departments: Object.keys(DEPTS).map(row) };
  const votes = [{ decision_id: 'V1', title: 'Agreement with the synthetic college', summary: '', category: 'partnership', is_major: false, status: 'open_for_vote', requested_by_member_id: 'PK-MBR-SYNTH02', created_at: ISO(100), quorum_percent: 50, approval_percent: 50, earliest_resolution_at: ISO(0), resolution_note: null, trustee_note: null }];
  // [name, department, role, tier, capabilities, tables, rpcs, text the page must show, text it must not]
  const cases = [
    ['cw-t1', 'content_writing', null, 'tier_1', [], { work_assignments: mine('content_writing') }, {}, ['Your pieces', 'How we work', 'Every claim needs a source', 'Tier 1'], ['Who is writing what', 'Change folders']],
    ['cw-manager', 'content_writing', 'department_manager', null, HEAD, { work_assignments: team('content_writing') }, { my_needs: [{ key: 'reviews', count: 3, oldestAt: ISO(60) }], my_department_requests: [request(1, 'social_media_marketing', 'content_writing', 'sent', 2, 'Captions for the week'), request(2, 'content_writing', 'graphic_design', 'accepted', 4, 'Carousel art')] }, ['Who is writing what', 'Between departments', '3 submissions to review', 'Change folders'], ['How we work']],
    ['gd-t3', 'graphic_design', null, 'tier_3', [], { work_assignments: mine('graphic_design') }, {}, ['Your pieces', 'With a reviewer'], ['How we work']],
    ['gd-director', 'graphic_design', 'department_director', null, HEAD, { work_assignments: team('graphic_design') }, { monthly_reports_list: months }, ['Where every piece is', 'Is it getting better?', 'Director, Graphic Design'], []],
    ['gd-hr', 'graphic_design', 'department_hr', null, ['hr.department.members'], {}, { submissions_board: { ...subs, tasks: [], reports: [subs.reports[1]] } }, ['The people in Graphic Design', 'Synthetic Joiner 1', 'Department HR'], ['Where every piece is', 'Change folders']],
    ['smm-manager', 'social_media_marketing', 'department_manager', null, HEAD, {}, { content_calendar: posts }, ['The next two weeks', 'Story hour Reel', 'Approve: Story hour Reel', 'posts ready'], []],
    ['cd-t2', 'curriculum_development', null, 'tier_2', [], { work_assignments: mine('curriculum_development') }, { work_library: modules }, ['The module shelf', 'Story stones', 'Room for more'], []],
    ['vm-manager', 'volunteer_management', 'department_manager', null, HEAD, { drives: [drive('DV-1', 'volunteer_management', 50, 'Reading circle at the library')] }, { drive_going_counts: [{ drive_id: 'DV-1', going: 9, confirmed: 6 }] }, ['Reading circle at the library', '9 of 12', 'No briefing, no drive'], []],
    ['vm-driveday', 'volunteer_management', 'acting_manager', null, HEAD, { drives: [drive('DV-1', 'volunteer_management', 0.02, 'Reading circle at the library')] }, { drive_going_counts: [{ drive_id: 'DV-1', going: 9, confirmed: 6 }] }, ['Acting Manager', 'Reading circle at the library'], []],
    ['pr-t2', 'pr_outreach', null, 'tier_2', [], { work_assignments: [] }, { partner_board: partners }, ['Your partners', 'Greenfield School', 'Follow up'], ['Open Door NGO']],
    ['cmp-lead', 'campaigns', 'campaigns_leadership', null, ORG, { campaigns: [{ campaign_id: 'C1', ref: 'CMP-001', title: 'Synthetic Volfest', summary: '', status: 'active', stage: 'delivery', start_date: D(-40), target_date: D(22), updated_at: ISO(5) }],
      campaign_milestones: [['graphic_design', 'completed', -5], ['graphic_design', 'planned', 5], ['volunteer_management', 'in_progress', -4], ['pr_outreach', 'completed', -9]].map(([department_id, status, n], i) => ({ milestone_id: 'M' + i, campaign_id: 'C1', department_id, title: 'Synthetic step ' + i, description: '', status, due_date: D(n) })), campaign_workstreams: [] }, {}, ['The road to Synthetic Volfest', 'Where each team should be today', 'days to go'], []],
    ['mum-manager', 'mumbai_team', 'department_manager', null, HEAD, { drives: [] }, { places_overview: places, place_detail: { checklist: { scout: [], setup: [], pilot: [], gate_b: gate } } }, ['Mumbai: Pilot', 'Four pilot drives', '2 of 5'], []],
    ['blr-t1', 'bangalore_team', null, 'tier_1', [], { drives: [], work_assignments: [] }, { places_overview: places, place_detail: { checklist: { scout: gate, setup: [], pilot: [], gate_b: [] } } }, ['Bangalore: Scout', 'Visit before you promise'], []],
    ['mum-nocity', 'mumbai_team', 'department_manager', null, HEAD, { drives: [], work_assignments: team('mumbai_team') }, { places_overview: places.filter((p) => p.name !== 'Mumbai') }, ['Where every piece is', 'Partner thank-you'], ['Mumbai: Pilot']],
    ['hr-lead', 'human_resources', 'hr_admin', null, ['hr.members.read', 'hr.members.manage'], {}, { submissions_board: subs, organisation_dashboard: board }, ['How each department is doing', 'Missing', 'HR Lead'], []],
    ['io-director', 'integrated_operations', 'integrated_operations_director', null, ORG, { issues: [issue(1, 'io_director', 39, 'Two teams need the same people'), issue(2, 'operations', 60, 'Venue papers missing'), issue(3, 'department', 3, 'Short for Sunday')] }, {}, ['Where each issue stands', 'IO Director', 'overdue'], []],
    ['division', 'graphic_design', 'division_director', null, HEAD, {}, { organisation_dashboard: board }, ['Your departments, side by side', 'Content Writing', 'Division Director'], ['Mumbai Team']],
    ['council', 'executive_council', 'executive_council', null, COUNCIL, { council_decisions: votes, council_votes: [], issues: [] }, { organisation_dashboard: board }, ['On the table', 'not yours yet', 'Vote: Agreement with the synthetic college', 'Where work is waiting'], []],
    ['trustee', 'executive_council', 'managing_trustee', null, [...COUNCIL, 'executive.major_decision.signoff'], { council_decisions: [], council_votes: [], issues: [issue(1, 'board', 10, 'Synthetic agreement')] }, { organisation_dashboard: board }, ['Managing Trustee', 'Nothing is waiting for a decision', 'Synthetic agreement'], []]
  ];
  return cases.map(([name, dept, role, tier, caps, tables, rpcs, has, not]) => ({ name: 'today-' + name, path: '/', session: true, wait: 1400, profile: who(dept, role, tier, caps),
    tables: { departments, work_assignments: [], work_submissions: [], drive_rsvps: [], onboarding_template_items: [], department_folders: folders(dept), ...tables },
    rpcs: { my_needs: [], my_department_requests: [], ...rpcs }, act: async (page, problems) => {
      const text = (await page.locator('main').innerText()).replace(/\s+/g, ' ');
      for (const s of has) if (!text.includes(s)) problems.push('Today does not show "' + s + '"');
      for (const s of not) if (text.includes(s)) problems.push('Today should not show "' + s + '"');
      if (!text.includes('Synthetic plans')) problems.push('the department’s folder is missing');
      if ((await page.locator('.home .btn-primary').count()) !== 1) problems.push('Today does not have exactly one primary button');
      const bad = await page.evaluate(() => { const out = []; for (const e of document.querySelectorAll('.today *')) { const r = e.getBoundingClientRect(); if (!r.width) continue; const s = getComputedStyle(e);
        if ([...e.childNodes].some((n) => n.nodeType === 3 && n.data.trim()) && parseFloat(s.fontSize) < 14 && !e.closest('svg') && !e.closest('.visually-hidden')) out.push('small text: ' + e.textContent.slice(0, 30));
        if (e.scrollWidth > e.clientWidth + 2 && ['visible', 'clip', 'hidden'].includes(s.overflowX) && s.display !== 'inline' && !e.closest('.visually-hidden, svg, .box-moment') && !e.querySelector(':scope > .btn-text, :scope > * > .btn-text')) out.push('cut off: ' + (e.className || e.tagName) + ' ' + e.textContent.slice(0, 30)); }
        if (document.documentElement.scrollWidth > innerWidth + 1) out.push('the page scrolls sideways'); return [...new Set(out)].slice(0, 5); });
      problems.push(...bad);
      if (name === 'vm-driveday' && !(await page.evaluate(() => document.querySelector('[data-tool=drive]').getBoundingClientRect().top < document.querySelector('.td-numbers').getBoundingClientRect().top))) problems.push('on drive day the drive does not come before the numbers');
      if (name === 'cw-manager') {
        await page.getByRole('button', { name: 'Change folders' }).click(); await page.getByLabel('Name').nth(2).fill('Synthetic third'); await page.getByLabel('Google Drive link').nth(2).fill('https://drive.google.com/drive/folders/synthetic-c');
        await page.getByRole('button', { name: 'Save folders' }).click(); await page.waitForTimeout(400);
        const call = (page.rpcCalls ?? []).find((c) => c.name === 'save_department_folders');
        if (!call || call.body?.p_department_id !== 'content_writing' || call.body?.p_folders?.length !== 3) problems.push('saving folders did not send the three folders');
      }
      if (name === 'cw-t1') { const first = await page.locator('.box-focus h2').innerText(); await page.getByRole('button', { name: 'Do this later' }).click(); if ((await page.locator('.box-focus h2').innerText()) === first) problems.push('Do this later kept the same task on top'); }
    } }));
}
const RPCS_ORG = () => RPCS.organisation_dashboard;
/** Made-up records for the member profile. */
function memberFileScenarios() {
  const V = 'PK-MBR-SYNTH02', month = new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 7);
  const person = (n, name, more) => ({ member_id: 'PK-MBR-SYNTH' + n, display_name: name, email_lower: 's' + n + '@example.org', member_type: 'regular_member', status: 'active', tier: 'tier_1', primary_department_id: 'content_writing', ...more });
  const leave = (more) => ({ leave_id: 'LV-F1', ref: 'LVE-0091', member_id: V, member_name: 'Synthetic Member', department_id: 'content_writing', kind: 'exams', starts_on: '2099-01-08', ends_on: '2099-01-12',
    reason: 'Synthetic exams, five papers.', status: 'pending', requested_at: ISO(20), decided_at: null, decided_by_name: null, decision_note: null, mine: false, can_decide: true, ...more });
  const tables = {
    members: [person('01', 'Synthetic Council Member', { member_type: 'appointed_role', tier: null }), person('02', 'Synthetic Member'),
      person('40', 'Synthetic Venkataraghavan-Subramaniam Kumaraswamy'), person('41', 'Synthetic HR Lead', { member_type: 'appointed_role', tier: null }), person('42', 'Synthetic Left Member', { status: 'inactive' }), person('09', 'New Volunteer', { status: 'invited', tier: null })],
    member_departments: ['01', '02', '40', '41', '42'].map((n) => ({ member_id: 'PK-MBR-SYNTH' + n, department_id: 'content_writing', department_role: n === '02' ? 'co_lead' : 'volunteer' })),
    role_assignments: [{ member_id: 'PK-MBR-SYNTH01', role_code: 'executive_council', department_id: null }, { member_id: 'PK-MBR-SYNTH41', role_code: 'hr_admin', department_id: null }],
    onboarding_runs: [{ member_id: 'PK-MBR-SYNTH40', review_status: 'pending_hr_or_department_review', member_completed_at: ISO(20) }],
    complaints: [{ complaint_id: 'CP-1', ref: 'CPL-0091', title: 'Synthetic late replies', status: 'open', filed_at: ISO(90), outcome: null, against_member_id: 'PK-MBR-SYNTH41', filed_by_member_id: V }],
    appointment_requests: [], appointment_approvals: [], internships: [],
    member_kpi_items: [{ member_id: V, period: month + '-01', mark: 'met' }, { member_id: V, period: month + '-01', mark: null }],
    volunteering_entries: [{ member_id: V, status: 'approved', approved_hours: 2.5, reviewed_at: ISO(0.1) }],
    work_submissions: [{ assignment_id: 'WF-2', member_id: V, submitted_at: ISO(1), reviewed_at: ISO(0.1), review_status: 'approved' }],
    work_assignments: [{ assignment_id: 'WF-1', ref: 'TSK-0901', member_id: V, title: 'Synthetic call list', status: 'in_progress', due_date: '2026-01-02', updated_at: ISO(9) },
      { assignment_id: 'WF-2', ref: 'TSK-0902', member_id: V, title: 'Synthetic finished script', status: 'approved', due_date: '2099-01-01', updated_at: ISO(0.1) }],
    drive_rsvps: [{ drive_id: 'DRV-4', member_id: V, status: 'going', outcome: 'no_show' }]
  };
  const rpcs = { leaves: [leave()], member_activity_flags: [], conduct_notes: [conductNote({ memberId: V, status: 'upheld', canDecide: false })], department_skills: [{ member_id: V, skills: 'Reading aloud', days: ['sat'] }],
    decide_leave: { ok: true }, start_direct_chat: { channelId: 'CH-SYN' } };
  const asked = (page) => page.evaluate(() => performance.getEntriesByType('resource').map((r) => r.name.match(/rest\/v1\/(?:rpc\/)?([a-z_]+)/)?.[1]).filter(Boolean));
  const tab = (page, name) => page.getByRole('group', { name: /^Show for/ }).getByRole('button', { name, exact: true }).click().then(() => page.waitForTimeout(250));
  const main = async (page) => (await page.locator('.mf-main').textContent()) ?? '';
  const without = ['member_kpi_items', 'complaints', 'conduct_notes', 'members', 'audit_log', 'volunteering_entries', 'drive_rsvps', 'department_skills', 'onboarding_runs', 'role_assignments'];
  return [
    { name: 'member-file', path: '/members?person=' + V, session: true, wait: 1500, tables, rpcs, profile: { ...PROFILE, roles: [{ roleCode: 'regular_member', departmentId: null }, { roleCode: 'hr_admin', departmentId: null }] }, act: async (page, problems) => {
      const text = await main(page);
      for (const want of ['Decide Synthetic’s leave', 'Synthetic exams, five papers.', '1 of 1', '2.5', '1 of 2', 'Co-lead', 'Reading aloud', 'Saturday']) if (!text.includes(want)) problems.push('the overview lacks "' + want + '"');
      await page.getByRole('button', { name: 'Approve', exact: true }).click(); await page.waitForTimeout(500);
      const sent = (page.rpcCalls ?? []).find((c) => c.name === 'decide_leave')?.body;
      if (sent?.p_leave_id !== 'LV-F1' || sent?.p_decision !== 'approved') problems.push('approving sent ' + JSON.stringify(sent));
      await tab(page, 'Work'); if (!/Synthetic call list[^]*Late, due/.test(await main(page))) problems.push('late work is not marked');
      await tab(page, 'Drives'); if (!(await main(page)).includes('Came to 0 of 1 drive')) problems.push('the missed drive is not counted');
      await tab(page, 'History'); if (!(await main(page)).includes('Member invited')) problems.push('the history is empty');
      await tab(page, 'Private'); if (!(await main(page)).includes('Kept making remarks')) problems.push('HR cannot read the conduct note');
      if (await page.evaluate(() => JSON.stringify({ ...localStorage }).includes('five papers'))) problems.push('a leave reason was kept on the device');
    } },
    { name: 'member-file-council', path: '/members?person=PK-MBR-SYNTH41', session: true, wait: 1500, tables, rpcs: { ...rpcs, leaves: [leave({ can_decide: false })] }, act: async (page, problems) => {
      if (!(await main(page)).includes('Complaint CPL-0091 is open')) problems.push('the Council does not see the complaint about an HR Lead');
      await page.goto(BASE + '/members?person=' + V + '&tab=private'); await page.waitForTimeout(1500);
      const text = await main(page);
      if (!text.includes('The Council sees only those about an HR Lead')) problems.push('it does not say who handles complaints');
      if ((await asked(page)).includes('member_kpi_items')) problems.push('the Council asked for monthly KPIs');
      await page.goto(BASE + '/members'); await page.getByRole('link', { name: 'Synthetic Member', exact: true }).click(); await page.waitForTimeout(900);
      if (!(await page.getByRole('heading', { level: 1, name: 'Synthetic Member' }).count())) problems.push('a name on Members does not open the profile');
    } },
    { name: 'member-file-io', path: '/members', session: true, wait: 1500, tables, rpcs: { ...rpcs, leaves: [leave({ can_decide: false })], member_activity_flags: [{ member_id: V, last_activity_at: ISO(24 * 50), inactive: true, check_in_due: ISO(-24), no_shows: 0, on_no_show_list: false }] },
      profile: { ...PERSONAS.operations, member: { ...PERSONAS.operations.member, memberId: 'PK-MBR-SYNTH90' }, capabilities: [...PERSONAS.operations.capabilities, { code: 'work.read.all', departmentId: null }] }, act: async (page, problems) => {
        await page.getByRole('link', { name: /^Synthetic Member/ }).click(); await page.waitForTimeout(900);
        if (!(await main(page)).includes('Synthetic is behind on 1 task')) problems.push('it does not say the person is behind');
        const names = await page.getByRole('group', { name: /^Show for/ }).getByRole('button').allInnerTexts();
        if (names.join() !== 'Overview,Work,Leave') problems.push('Integrated Operations has the tabs ' + names.join());
        const extra = (await asked(page)).filter((x) => without.includes(x));
        if (extra.length) problems.push('Integrated Operations asked for ' + extra.join());
      } },
    { name: 'member-file-department-hr', path: '/members?person=PK-MBR-SYNTH40', session: true, wait: 1500, tables, rpcs: { ...rpcs, leaves: [] },
      profile: asPersona('department_hr', [{ code: 'hr.department.members', departmentId: 'content_writing' }], 'appointed_role', 'content_writing'), act: async (page, problems) => {
        if (!(await main(page)).includes('onboarding')) problems.push('onboarding to sign off is not first');
        const extra = (await asked(page)).filter((x) => ['complaints', 'member_kpi_items', 'work_submissions', 'audit_log', 'drive_rsvps'].includes(x));
        if (extra.length) problems.push('Department HR asked for ' + extra.join());
      } }
  ];
}
/** Made-up blogs for the Blog page. */
function blogScenarios() {
  const base = { blogId: 'BLG-SYNTH1', stage: 'draft', rev: 3, live: false, slugFixed: false, words: 12, nameShown: 'none', byline: 'Project Kitab', writer: 'Synthetic Writer', mine: true,
    title: 'Why a football match can teach maths', summary: 'What a synthetic Saturday on the pitch showed us about counting, turns and fair play.', slug: 'why-a-football-match-can-teach-maths',
    coverPath: 'BLG-SYNTH1/00000000-0000-0000-0000-00000000000a.webp', coverAlt: 'A synthetic orange square', showsPeople: 'none',
    sources: [{ url: 'https://example.org/play', title: 'A synthetic study' }], ownExperience: false, showSources: true,
    body: [{ t: 'p', c: [{ x: 'It starts with a whistle. ' }, { x: 'Everybody counts to eleven.', b: true }] }, { t: 'h', c: [{ x: 'Counting without a worksheet' }] },
      { t: 'p', c: [{ x: 'Read ' }, { x: 'the synthetic study', a: 'https://example.org/play' }, { x: ' for the numbers.' }] },
      { t: 'ul', c: [{ x: 'Two teams' }] }, { t: 'ul', c: [{ x: 'One ball' }] }, { t: 'q', c: [{ x: 'I did not know I was doing maths.' }] }],
    updatedAt: '2026-12-27T10:00:00Z', publishAt: null, publishedAt: null, lastNote: null, lastNoteBy: null, consentAt: null, consentBy: null, consentNote: null,
    canEdit: true, canSend: true, canTakeBack: false, canPublish: false, canCorrect: false, canTakeDown: false, canDrop: true,
    history: [{ event: 'started', at: '2026-12-26T10:00:00Z', by: 'Synthetic Writer', note: null }] };
  const row = (n, more) => ({ blogId: 'BLG-ROW' + n, stage: 'draft', live: false, title: 'Synthetic blog number ' + n, summary: '', cover: null, words: 640, writer: 'Synthetic Writer', mine: false,
    updatedAt: '2026-12-27T10:00:00Z', sentAt: null, publishAt: null, publishedAt: null, corrected: false, sentBack: false, canDecide: false, ...more });
  const said = (page, name) => (page.rpcCalls ?? []).filter((c) => c.name === name).map((c) => c.body);
  return [
    { name: 'blog', path: '/blog', session: true, wait: 1500, profile: PERSONAS.head, rpcs: { blog_desk: { canWrite: true, isHead: true, blogs: [
      row(1, { stage: 'review', canDecide: true, cover: base.coverPath }), row(2, { mine: true, sentBack: true, title: 'A very long synthetic title that keeps going so that it wraps on a phone and still reads well next to its status' }),
      row(3, { stage: 'scheduled', publishAt: '2027-01-04T04:30:00Z' }), row(4, { stage: 'published', live: true, publishedAt: '2026-12-20T04:30:00Z', cover: base.coverPath }), row(5, { stage: 'taken_down' })] },
      blog_start: { ok: true, blogId: 'BLG-SYNTH1' }, blog_open: base }, act: async (page, problems) => {
      const waiting = await page.getByRole('region', { name: 'Waiting for you' }).textContent();
      if (!waiting.includes('Synthetic blog number 1') || !waiting.includes('In review')) problems.push('the blog to decide is not first: ' + waiting);
      await page.getByRole('button', { name: 'Write a blog' }).click();
      await page.getByLabel('What is it called?').fill('Synthetic new blog');
      await page.getByRole('button', { name: 'Start writing' }).click();
      await page.getByRole('textbox', { name: 'The blog', exact: true }).waitFor({ timeout: 5000 }).catch(() => problems.push('starting a blog does not open it'));
      if (said(page, 'blog_start')[0]?.p_title !== 'Synthetic new blog') problems.push('starting sent ' + JSON.stringify(said(page, 'blog_start')));
      await page.getByRole('button', { name: 'All blogs' }).click();
      await page.getByRole('region', { name: 'Published' }).waitFor({ timeout: 5000 }).catch(() => problems.push('All blogs does not go back'));
    } },
    { name: 'blog-write', path: '/blog?blog=BLG-SYNTH1', session: true, wait: 1500, profile: PERSONAS.head, rpcs: { blog_open: base, blog_save: { ok: true, rev: 4, words: 20 }, blog_send: { ok: true, unused: [] } },
      act: async (page, problems) => {
        await page.route('**/storage/v1/object/blog-photos/**', (r) => { (page.photos ??= []).push(r.request().postDataBuffer()?.toString('latin1') ?? ''); return r.fulfill({ status: 200, contentType: 'application/json', body: '{"Key":"x"}' }); });
        const area = page.getByRole('textbox', { name: 'The blog', exact: true });
        await page.screenshot({ path: join(OUT, 'blog-write-start-' + page.viewportSize().width + '.png'), fullPage: true });
        await area.click(); await page.keyboard.press('Control+End'); await page.keyboard.press('Enter');
        await page.keyboard.type('Typed at the end.');
        // What Google Docs puts on the clipboard, with a script and a photo added.
        await area.evaluate((el) => {
          const d = new DataTransfer();
          d.setData('text/html', '<meta charset="utf-8"><b style="font-weight:normal;" id="docs-internal-guid-1"><h2 dir="ltr"><span style="font-weight:700">Pasted heading</span></h2><p dir="ltr"><span style="font-weight:400">Plain and </span><span style="font-weight:700">bold</span><span style="font-weight:400"> with </span><a href="https://www.google.com/url?q=https://example.org/real&sa=D"><span>a link</span></a><a href="javascript:alert(1)">bad</a></p><ol><li><p><span>First</span></p></li><li><p><span>Second</span></p></li></ol><img src="https://example.org/x.png" onerror="window.hacked=1"><script>window.hacked=1</scr' + 'ipt></b>');
          el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true }));
        });
        await page.getByText('Photos don’t come along when you paste').waitFor({ timeout: 3000 }).catch(() => problems.push('nothing says that pasted photos are left out'));
        await page.getByLabel('Photo for the text').setInputFiles({ name: 'a.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64') });
        await page.getByLabel('Describe photo 1').fill('A synthetic pixel', { timeout: 5000 }).catch(() => problems.push('the added photo cannot be described'));
        await page.getByText('Saved', { exact: true }).waitFor({ timeout: 8000 }).catch(() => problems.push('it never says Saved'));
        const last = said(page, 'blog_save').at(-1)?.p_content;
        const body = JSON.stringify(last?.body ?? []);
        for (const want of ['{"t":"h","c":[{"x":"Pasted heading"}]}', '{"x":"bold","b":true}', '{"x":"a link","a":"https://example.org/real"}', '{"t":"ol","c":[{"x":"First"}]}', '{"t":"ol","c":[{"x":"Second"}]}', '{"t":"p","c":[{"x":"Typed at the end."}]}', '{"t":"q","c":[{"x":"I did not know I was doing maths."}]}', '"alt":"A synthetic pixel"', 'Everybody counts to eleven.'])
          if (!body.includes(want)) problems.push('the saved text lost ' + want + ' in ' + body);
        if (/script|javascript|example\.org\/x\.png/.test(body) || await page.evaluate(() => window.hacked)) problems.push('pasted code got through: ' + body);
        if (!/RIFF[^]{4}WEBP/.test((page.photos ?? [])[0] ?? '')) problems.push('the photo was not uploaded as a small WebP');
        await page.screenshot({ path: join(OUT, 'blog-write-full-' + page.viewportSize().width + '.png'), fullPage: true });
        await page.getByRole('group', { name: 'Show' }).getByRole('button', { name: 'Preview' }).click();
        const paper = (await page.getByRole('article').textContent()) ?? '';
        if (!paper.includes('Pasted heading') || !paper.includes('A synthetic study')) problems.push('the preview is not what was written');
        await page.screenshot({ path: join(OUT, 'blog-preview-' + page.viewportSize().width + '.png'), fullPage: true });
        await page.getByRole('button', { name: 'Send for review' }).click();
        await page.getByRole('checkbox', { name: /wrote this myself/ }).check();
        await page.getByRole('dialog').getByRole('button', { name: 'Send for review' }).click();
        await page.waitForTimeout(400);
        const sent = said(page, 'blog_send')[0] ?? {};
        if (sent.p_rev !== 4 || sent.p_wrote_it !== true) problems.push('sending sent ' + JSON.stringify(sent));
      } },
    { name: 'blog-publish', path: '/blog?blog=BLG-SYNTH1', session: true, wait: 1500, profile: PERSONAS.head, rpcs: {
      blog_open: { ...base, stage: 'review', mine: false, showsPeople: 'children', canSend: false, canDrop: false, canTakeBack: true, canPublish: true }, blog_publish: { ok: true } }, act: async (page, problems) => {
        await page.getByRole('button', { name: 'Publish', exact: true }).click();
        const sheet = page.getByRole('dialog');
        await sheet.getByRole('button', { name: 'Publish now' }).click();
        if (said(page, 'blog_publish').length) problems.push('a blog that shows children went out without the permission');
        await sheet.getByRole('checkbox', { name: /parent or guardian/ }).check();
        await sheet.getByLabel('Where the permission is kept').fill('Synthetic folder');
        await sheet.getByRole('radio', { name: 'At a set time' }).check();
        await sheet.getByLabel('Date and time').fill('2027-03-01T10:00');
        await page.screenshot({ path: join(OUT, 'blog-publish-form-' + page.viewportSize().width + '.png') });
        await sheet.getByRole('button', { name: 'Schedule it' }).click();
        await page.waitForTimeout(400);
        const p = said(page, 'blog_publish')[0] ?? {};
        if (p.p_at !== '2027-03-01T04:30:00.000Z' || p.p_people_agreed !== true || p.p_consent_note !== 'Synthetic folder' || p.p_rev !== 3) problems.push('publishing sent ' + JSON.stringify(p));
      } }
  ];
}

const PERSONAS = {
  volunteer: asPersona(null),
  head: asPersona('department_manager', [{ code: 'work.read.department', departmentId: 'content_writing' }, { code: 'work.assign.department', departmentId: 'content_writing' }], 'appointed_role', 'content_writing'),
  operations: asPersona('integrated_operations', ['operations.read.all', 'operations.analytics.read'].map((code) => ({ code, departmentId: null })), 'appointed_role')
};

// Role groups (migration 4100): the same rows as public.role_groups. my_profile returns the groups the
// scenario's roles give, as the real api.my_profile does.
const ROLE_GROUPS = {
  department_head: ['department_director', 'division_director', 'department_manager', 'acting_manager'],
  board: ['executive_council', 'managing_trustee'],
  issue_handler: ['department_director', 'division_director', 'department_manager', 'acting_manager', 'integrated_operations',
    'integrated_operations_director', 'executive_council', 'managing_trustee', 'hr_admin'],
  leave_viewer: ['department_manager', 'department_director', 'division_director', 'acting_manager', 'integrated_operations',
    'integrated_operations_director', 'hr_admin', 'executive_council', 'managing_trustee'],
  dashboard: ['department_manager', 'acting_manager', 'department_director', 'division_director', 'integrated_operations',
    'integrated_operations_director', 'campaigns_leadership', 'hr_admin', 'executive_council', 'managing_trustee'],
  practice_leader: ['department_director', 'division_director', 'department_manager', 'acting_manager', 'hr_admin', 'integrated_operations',
    'integrated_operations_director', 'campaigns_leadership', 'executive_council', 'managing_trustee'],
  joint_host: ['integrated_operations', 'integrated_operations_director', 'campaigns_leadership', 'hr_admin', 'executive_council', 'managing_trustee'],
  workflow_designer: ['department_director', 'division_director', 'department_manager', 'acting_manager', 'integrated_operations',
    'executive_council', 'managing_trustee', 'hr_admin'],
  onboarding_template_role: ['department_manager', 'department_director', 'division_director', 'acting_manager', 'integrated_operations',
    'campaigns_leadership', 'hr_admin', 'executive_council', 'managing_trustee'],
  council_reviewed_volunteering: ['integrated_operations', 'executive_council'],
  no_show_protected: ['integrated_operations', 'campaigns_leadership', 'executive_council'],
  digest_recipient: ['executive_council', 'managing_trustee', 'integrated_operations', 'integrated_operations_director'],
  // Feature F (migration 4300).
  kpi_holder: ['department_manager', 'acting_manager', 'department_director', 'division_director', 'hr_admin', 'integrated_operations',
    'integrated_operations_director', 'campaigns_leadership', 'executive_council', 'managing_trustee'],
  kpi_reviewed_by_head: ['hr_admin'],
  kpi_reviewed_by_io_director: ['integrated_operations'],
  kpi_io_director: ['integrated_operations_director'],
  kpi_reviewed_by_director: ['department_manager', 'acting_manager'],
  kpi_director: ['department_director', 'division_director'],
  kpi_report_reader: ['hr_admin', 'executive_council', 'managing_trustee'],
  // Feature D (migration 4400).
  partner_register: ['integrated_operations', 'integrated_operations_director'],
  partner_head: ['integrated_operations_director'],
  partner_reader: ['hr_admin', 'executive_council', 'managing_trustee'],
  // Feature G (migration 4500).
  places_member: ['integrated_operations', 'integrated_operations_director'],
  places_head: ['integrated_operations_director'],
  places_reader: ['hr_admin', 'executive_council', 'managing_trustee'],
  banner_poster: ['integrated_operations', 'integrated_operations_director', 'department_director', 'division_director', 'executive_council', 'managing_trustee'],
  // Fundraising (migration 20261231000100).
  fundraising_lead: ['executive_council', 'managing_trustee'],
  fundraising_desk: ['integrated_operations', 'integrated_operations_director', 'campaigns_leadership', 'hr_admin'],
  // Google links (migration 8700).
  meet_link_setter: ['department_director', 'division_director'],
  meet_link_setter_all: ['integrated_operations', 'integrated_operations_director', 'executive_council', 'managing_trustee']
};
const groupsFor = (roles) => Object.entries(ROLE_GROUPS).flatMap(([group, codes]) =>
  [...new Set(roles.filter((r) => codes.includes(r.roleCode)).map((r) => r.departmentId))].map((departmentId) => ({ group, departmentId })));
const DEPARTMENTS = [
  { department_id: 'content_writing', name: 'Content Writing', division_id: 'multimedia', status: 'active' },
  { department_id: 'pr', name: 'PR and Outreach', division_id: 'outreach', status: 'active' }
];
const NOW = Date.now();
// Work fixtures were written on 15 Dec 2026; shift their due dates by the days since, so 'today' and 'N days late' hold on any day.
const SHIFT = (iso) => new Date(Date.parse(iso) + Math.round((Date.parse(new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(NOW))) - Date.parse('2026-12-15')) / 86_400_000) * 86_400_000).toISOString().slice(0, 10);
const NOTIFICATIONS = [
  { notification_id: 'NTF-1', module: 'administration', title: 'Welcome to Project Kitab', body: 'Your Google account is now linked. Open Onboarding to begin your induction.', action_view: 'onboarding', priority: 'normal', is_read: false, created_at: new Date(NOW - 3600e3).toISOString() },
  { notification_id: 'NTF-2', module: 'executive', title: 'New Council resolution for voting', body: 'A resolution is open for Council review and voting.', action_view: 'executive', priority: 'high', is_read: false, created_at: new Date(NOW - 7200e3).toISOString() },
  { notification_id: 'NTF-3', module: 'hr', title: 'Your department assignment changed', body: 'HR updated your department assignment.', action_view: 'profile', priority: 'normal', is_read: true, created_at: new Date(NOW - 86400e3).toISOString() }
];

// Synthetic rows for the workspace screens (keyed by table or rpc name).
const ISO = (h) => new Date(NOW - h * 3600e3).toISOString();
const DAY_ = (d) => ISO(24 * d).slice(0, 10);
const internReport = { period_from: DAY_(70), period_to: DAY_(35), hours: 18.5, drives: 4, reliability: 'strong', reliability_note: 'Always on time',
  quality: 'meets', quality_note: 'Good reading sessions', communication: 'meets', communication_note: 'Clear updates', teamwork: 'outstanding',
  teamwork_note: 'Kind to every child', went_well: 'Ran the reading corner well every Saturday.', work_on: 'Plan drives a week earlier.',
  outcome: 'completed', sent_at: ISO(24 * 30), reopened_at: null, reopen_reason: null, writtenByName: 'Synthetic Supervisor' };
const internship = (o) => ({ departmentId: 'volunteer_management', university: 'Synthetic College of Arts', partnerId: 'PTR-SYN1',
  startedOn: DAY_(40), plannedEndOn: DAY_(-20), dueOn: DAY_(10), status: 'open', closedReason: null, supervisorMemberId: 'PK-MBR-SYNTH01',
  supervisorName: 'Synthetic Supervisor', repeatOf: null, due: true, overdue: true, isMine: false, isSupervisor: true, canWrite: true, canManage: true,
  outcome: null, reported: false, numbers: { hours: 12, drives: 3 }, report: null, ...o });
const conductNote = (o) => ({ driveId: 'DRV-SYN1', driveTitle: 'Synthetic story hour', driveStartsAt: ISO(5), memberId: 'PK-MBR-SYNTH61',
  name: 'Synthetic Volunteer A', category: 'harassment', severity: 'serious', whatHappened: 'Kept making remarks after being asked to stop.',
  askedToLeave: true, holdsCertificates: true, status: 'awaiting_hr', recordedByName: 'Synthetic POC', recordedAt: ISO(3), decideBy: DAY_(-7),
  reply: 'I did not mean it that way and have apologised.', repliedAt: ISO(2), decidedByName: null, decidedAt: null, decisionNote: null, canDecide: true, ...o });
const TABLES = {
  department_meetings: [],
  // Council titles (migration 6700): names only. The signed-in Council member holds one.
  council_titles: [
    { title_code: 'chief_executive_officer', name: 'Chief Executive Officer', description: '', status: 'active' },
    { title_code: 'general_secretary', name: 'General Secretary', description: '', status: 'active' },
    { title_code: 'strategy_director', name: 'Strategy Director', description: '', status: 'active' }],
  member_council_titles: [{ title_code: 'general_secretary', member_id: 'PK-MBR-SYNTH01', assigned_at: ISO(24 * 10) }],
  department_request_events: [
    { request_id: 'REQ-2', kind: 'sent', note: null, created_at: ISO(50) },
    { request_id: 'REQ-2', kind: 'returned', note: 'Say which city and which age group the school should serve.', created_at: ISO(40) }],
  issues: [
    { issue_id: 'ISS-1', department_id: 'content_writing', category: 'money', title: 'Printing invoice above the limit', details: 'The printer billed twice the quote for the reading cards.', level: 'board', status: 'open', raised_by_member_id: 'PK-MBR-SYNTH02', raised_at: ISO(5), went_direct_to_board: true, level_entered_at: ISO(5), first_response_at: null, board_tag: null, settled_at: null, outcome: null },
    { issue_id: 'ISS-2', department_id: 'pr', category: 'operations', title: 'Sector B drive keeps slipping', details: 'The Sector B drive moved three weeks running.', level: 'department', status: 'open', raised_by_member_id: 'PK-MBR-SYNTH03', raised_at: ISO(60), went_direct_to_board: false, level_entered_at: ISO(60), first_response_at: null, board_tag: null, settled_at: null, outcome: null },
    { issue_id: 'ISS-3', department_id: 'pr', category: 'people', title: 'Two leads disagree about roles', details: 'Two sector leads disagree about who briefs volunteers.', level: 'operations', status: 'settled', raised_by_member_id: 'PK-MBR-SYNTH03', raised_at: ISO(90), went_direct_to_board: false, level_entered_at: ISO(70), first_response_at: ISO(80), board_tag: null, settled_at: ISO(20), outcome: 'Agreed that the POC briefs and the lead runs the register.' }],
  issue_events: [
    { issue_id: 'ISS-3', kind: 'raised', actor_member_id: 'PK-MBR-SYNTH03', from_level: null, to_level: 'department', note: 'Two leads disagree about roles', created_at: ISO(90) },
    { issue_id: 'ISS-3', kind: 'escalated', actor_member_id: 'PK-MBR-SYNTH03', from_level: 'department', to_level: 'operations', note: 'Split the roles: POC briefs, lead runs the register.', created_at: ISO(70) },
    { issue_id: 'ISS-3', kind: 'settled', actor_member_id: 'PK-MBR-SYNTH04', from_level: 'operations', to_level: null, note: 'Agreed that the POC briefs and the lead runs the register.', created_at: ISO(20) }],
  drives: [
    { drive_id: 'DRV-1', department_id: 'pr', kind: 'drive', title: 'Reading circle at the community library', location: 'Community library, Connaught Place', starts_at: ISO(-30), ends_at: ISO(-32), details: 'Bring the picture-book kit. Report to the front desk.', capacity: 12, poc_member_id: 'PK-MBR-SYNTH02', status: 'open', briefed_at: null, reminders_sent_at: null, photo_url: null, closed_at: null, cancel_reason: null },
    { drive_id: 'DRV-2', department_id: 'content_writing', kind: 'event', title: 'Volfest helpers', location: 'SRM campus, main hall', starts_at: ISO(-144), ends_at: ISO(-150), details: '', capacity: 20, poc_member_id: 'PK-MBR-SYNTH02', status: 'open', briefed_at: null, reminders_sent_at: null, photo_url: null, closed_at: null, cancel_reason: null },
    { drive_id: 'DRV-3', department_id: 'pr', kind: 'drive', title: 'Story hour at the shelter', location: 'Night shelter, Ghaziabad', starts_at: ISO(4), ends_at: ISO(2), details: '', capacity: null, poc_member_id: 'PK-MBR-SYNTH01', status: 'open', briefed_at: ISO(30), reminders_sent_at: ISO(40), photo_url: null, closed_at: null, cancel_reason: null },
    { drive_id: 'DRV-4', department_id: 'pr', kind: 'drive', title: 'Maths games at the school', location: 'Government school, sector 12', starts_at: ISO(52), ends_at: ISO(50), details: '', capacity: 15, poc_member_id: 'PK-MBR-SYNTH02', status: 'completed', briefed_at: ISO(80), reminders_sent_at: null, photo_url: 'https://drive.example.org/folder/maths-games', closed_at: ISO(48), cancel_reason: null },
    // Migration 6500: an event ten days away, called but not locked, created only twelve days before it starts.
    { drive_id: 'DRV-5', department_id: 'pr', kind: 'event', title: 'Volfest at the auditorium', location: 'City auditorium', starts_at: ISO(-240), ends_at: ISO(-246), details: '', capacity: 40, poc_member_id: 'PK-MBR-SYNTH01', status: 'open', briefed_at: null, reminders_sent_at: null, photo_url: null, closed_at: null, cancel_reason: null, volunteers_called_at: ISO(40), list_locked_at: null, created_at: ISO(48) }],
  drive_rsvps: [
    { drive_id: 'DRV-1', member_id: 'PK-MBR-SYNTH01', status: 'going', confirmed_at: null, late_notice_at: null, cancelled_late: false, outcome: null },
    { drive_id: 'DRV-3', member_id: 'PK-MBR-SYNTH01', status: 'going', confirmed_at: ISO(20), late_notice_at: null, cancelled_late: false, outcome: null },
    { drive_id: 'DRV-4', member_id: 'PK-MBR-SYNTH01', status: 'going', confirmed_at: ISO(70), late_notice_at: null, cancelled_late: false, outcome: 'attended' }],
  drive_attendance: [
    { drive_id: 'DRV-3', member_id: 'PK-MBR-SYNTH01', arrived_at: ISO(4.1), left_at: ISO(2), hours: null, outcome: null },
    { drive_id: 'DRV-4', member_id: 'PK-MBR-SYNTH01', arrived_at: ISO(52), left_at: ISO(50.4), hours: 1.5, outcome: 'counted' }],
  drive_shifts: [
    { shift_id: 'SHF-1', drive_id: 'DRV-3', role: 'Story reader', starts_at: ISO(4), ends_at: ISO(3), places: 2, notes: 'Bring two picture books.' },
    { shift_id: 'SHF-3', drive_id: 'DRV-1', role: 'Welcome desk', starts_at: ISO(-30), ends_at: ISO(-31), places: 2, notes: 'Report to the front desk.' }],
  drive_shift_members: [
    { shift_id: 'SHF-1', drive_id: 'DRV-3', member_id: 'PK-MBR-SYNTH01', backup: false },
    { shift_id: 'SHF-1', drive_id: 'DRV-3', member_id: 'PK-MBR-SYNTH05', backup: true },
    { shift_id: 'SHF-3', drive_id: 'DRV-1', member_id: 'PK-MBR-SYNTH01', backup: false }],
  drive_briefs: [],
  drive_feedback: [{ drive_id: 'DRV-3', member_id: 'PK-MBR-SYNTH02', rating: 4, went_well: 'The children asked for a second story.', improve: 'Start ten minutes earlier.', submitted_at: ISO(1) }],
  work_assignments: [
    { assignment_id: 'WA-1', member_id: 'PK-MBR-SYNTH01', department_id: 'content_writing', title: 'Draft the December newsletter', description: 'Write and proofread the December member newsletter.', priority: 'high', status: 'changes_requested', due_date: SHIFT('2026-12-15'), assigned_at: ISO(48), cancel_reason: null, updated_at: ISO(20), workflow_template_id: 'content_piece', stage_id: 'draft', details: { format: 'Website blog', publish_date: '2026-12-20' } },
    { assignment_id: 'WA-2', member_id: 'PK-MBR-SYNTH02', department_id: 'content_writing', title: 'Library stock-take', description: 'Count the books on the donated shelf.', priority: 'normal', status: 'submitted', due_date: null, assigned_at: ISO(30), cancel_reason: null, updated_at: ISO(5), workflow_template_id: 'content_piece', stage_id: 'self_edit', details: { format: 'Caption' } },
    { assignment_id: 'WA-3', member_id: 'PK-MBR-SYNTH01', department_id: 'pr', title: 'Write three captions for the book drive', description: 'Short captions for the book drive posts.', priority: 'normal', status: 'assigned', due_date: SHIFT('2026-12-20'), assigned_at: ISO(20), cancel_reason: null, updated_at: ISO(20), workflow_template_id: 'general', stage_id: 'plan', details: {} },
    { assignment_id: 'WA-4', member_id: 'PK-MBR-SYNTH01', department_id: 'content_writing', title: 'Proofread the volunteer handbook', description: 'Check spelling and tone in chapters 1 to 3.', priority: 'normal', status: 'in_progress', due_date: SHIFT('2026-11-28'), assigned_at: ISO(40), cancel_reason: null, updated_at: ISO(10), workflow_template_id: 'content_piece', stage_id: 'research', details: { format: 'LinkedIn article' } },
    { assignment_id: 'WA-5', member_id: 'PK-MBR-SYNTH01', department_id: 'pr', title: 'Thank-you note to partner school', description: 'A short thank-you note.', priority: 'normal', status: 'approved', due_date: null, assigned_at: ISO(200), cancel_reason: null, updated_at: ISO(100), workflow_template_id: 'general', stage_id: 'check', details: {} }],
  workflow_templates: [
    { template_id: 'general', name: 'General', description: 'Plan it, do it, check it, then send it for review.', submit_note: '', fields: [], sort_order: 0 },
    { template_id: 'curriculum_module', name: 'Curriculum module', description: 'Child-centred, practical modules for one age group, usable with minimal resources.', submit_note: 'No AI-written content: AI may be used only for reference or research.',
      fields: [{ name: 'topic', label: 'Topic', type: 'text', required: true }, { name: 'age_group', label: 'Target age group', type: 'text', required: true, hint: 'For example: 6 to 8 years' }], sort_order: 1 },
    { template_id: 'content_piece', name: 'Content piece', description: 'Researched, original writing for one platform, in the Project Kitab voice.', submit_note: 'AI may help you outline, never write the piece. Put your sources in the note.',
      fields: [{ name: 'format', label: 'Format', type: 'select', required: true, options: ['LinkedIn article', 'Carousel copy', 'Website blog', 'Caption', 'Other'] }, { name: 'publish_date', label: 'Target publish date', type: 'date' }], sort_order: 2 }],
  workflow_stages: [
    { template_id: 'general', stage_id: 'plan', label: 'Plan', hint: 'Work out what done looks like.', sort_order: 1 },
    { template_id: 'general', stage_id: 'do', label: 'Do the work', hint: '', sort_order: 2 },
    { template_id: 'general', stage_id: 'check', label: 'Check it', hint: 'Read it through before you send it.', sort_order: 3 },
    { template_id: 'curriculum_module', stage_id: 'research', label: 'Research', hint: 'Understand the topic and the age group.', sort_order: 1 },
    { template_id: 'curriculum_module', stage_id: 'create', label: 'Create the module', hint: 'Activities that work with minimal resources.', sort_order: 2 },
    { template_id: 'curriculum_module', stage_id: 'practical_check', label: 'Practical check', hint: 'Could a volunteer run this tomorrow?', sort_order: 3 },
    { template_id: 'content_piece', stage_id: 'brainstorm', label: 'Brainstorm', hint: 'Find the angle and the hook.', sort_order: 1 },
    { template_id: 'content_piece', stage_id: 'research', label: 'Research', hint: 'Credible sources for every claim.', sort_order: 2 },
    { template_id: 'content_piece', stage_id: 'draft', label: 'Draft', hint: '', sort_order: 3 },
    { template_id: 'content_piece', stage_id: 'self_edit', label: 'Self-edit', hint: 'Accuracy, readability, voice.', sort_order: 4 }],
  department_workflows: [{ department_id: 'content_writing', template_id: 'content_piece' }],
  work_submissions: [
    { submission_id: 'S-1', assignment_id: 'WA-1', member_id: 'PK-MBR-SYNTH01', department_id: 'content_writing', revision_number: 1, note: 'First draft attached.', evidence_url: 'https://example.org/draft', submitted_at: ISO(20), review_status: 'changes_requested', review_note: 'Please add the event dates.' },
    { submission_id: 'S-2', assignment_id: 'WA-2', member_id: 'PK-MBR-SYNTH02', department_id: 'content_writing', revision_number: 1, note: '240 books counted.', evidence_url: null, submitted_at: ISO(5), review_status: 'pending_review', review_note: null },
    { submission_id: 'S-3', assignment_id: 'WA-5', member_id: 'PK-MBR-SYNTH01', department_id: 'pr', revision_number: 1, note: 'Note attached.', evidence_url: null, submitted_at: ISO(110), reviewed_at: ISO(100), review_status: 'approved', review_note: 'Warm and on time. Sending it as written.' }],
  onboarding_templates: [{ template_id: 'org_core', scope_type: 'organisation', scope_id: 'project_kitab', title: 'Welcome to Project Kitab', description: 'The induction every member completes.', version: 1, status: 'published' },
    { template_id: 'cw_intro', scope_type: 'department', scope_id: 'content_writing', title: 'Content Writing basics', description: 'How the department plans, writes and reviews.', version: 2, status: 'published' }],
  onboarding_template_items: [
    { template_id: 'org_core', item_id: 'code_of_conduct', title: 'Read the code of conduct', description: 'Read and accept the code of conduct.', required: true, estimated_minutes: 10, sort_order: 1 },
    { template_id: 'org_core', item_id: 'meet_team', title: 'Meet your team', description: 'Join an introduction call with your department.', required: true, estimated_minutes: 30, sort_order: 2 },
    { template_id: 'cw_intro', item_id: 'style_guide', title: 'Read the style guide', description: 'Tone, spelling and formats used in every piece.', required: true, estimated_minutes: 15, sort_order: 1 },
    { template_id: 'cw_intro', item_id: 'past_issues', title: 'Browse past newsletters', description: 'Optional: see what earlier issues looked like.', required: false, estimated_minutes: 10, sort_order: 2 }],
  onboarding_item_completions: [{ template_id: 'org_core', item_id: 'code_of_conduct', completed_at: ISO(30) }],
  quick_check_results: [],
  onboarding_runs: [{ member_id: 'PK-MBR-SYNTH01', status: 'in_progress', review_status: 'not_requested', member_completed_at: null, review_note: null, reopen_reason: null },
    { member_id: 'PK-MBR-SYNTH02', status: 'member_completed_pending_review', review_status: 'pending_hr_or_department_review', member_completed_at: ISO(20), review_note: null, reopen_reason: null }],
  volunteering_ledgers: [{ member_id: 'PK-MBR-SYNTH01', member_name: 'Synthetic Council Member', total_approved_hours: 12.5, live_approved_hours: 12.5, legacy_credited_hours: 0, submitted_entries: 3, approved_entries: 2, highest_milestone_level: 1, programme_status: 'active' }],
  volunteering_entries: [
    { entry_id: 'VH-1', member_id: 'PK-MBR-SYNTH01', department_id: 'content_writing', activity_label: 'Reading session', activity_date: '2026-11-20', calculated_hours: 2, max_awarded_hours: 2, approved_hours: 2, status: 'approved', review_route: 'department_manager', late_band: 'on_time', review_due_at: ISO(1), output_description: 'Ran a reading session.', evidence_url: null, requires_output: false, review_note: null },
    { entry_id: 'VH-2', member_id: 'PK-MBR-SYNTH02', department_id: 'content_writing', activity_label: 'Book drive', activity_date: '2026-11-28', calculated_hours: 3, max_awarded_hours: 3, approved_hours: 0, status: 'pending_review', review_route: 'integrated_operations', late_band: 'on_time', review_due_at: ISO(-48), output_description: 'Collected 80 donated books.', evidence_url: 'https://example.org/photos', requires_output: true, review_note: null }],
  volunteering_milestones: [{ level: 1, hours: 10, title: 'Certificate of Participation', signer: 'Department Director', meaning: 'Certifies the volunteer’s contribution, with their exact verified hours.' }, { level: 2, hours: 20, title: 'Letter of Recommendation', signer: 'Managing Trustee', meaning: 'A personalised letter with exact verified hours.' }],
  members: [
    { member_id: 'PK-MBR-SYNTH01', display_name: 'Synthetic Council Member', email_lower: 'founder@example.org', member_type: 'appointed_role', status: 'active', tier: null, primary_department_id: 'content_writing' },
    { member_id: 'PK-MBR-SYNTH02', display_name: 'Synthetic Member', email_lower: 'member@example.org', member_type: 'regular_member', status: 'active', tier: 'tier_1', primary_department_id: 'content_writing' },
    { member_id: 'PK-MBR-SYNTH09', display_name: 'New Volunteer', email_lower: 'new@example.org', member_type: 'regular_member', status: 'invited', tier: null, primary_department_id: null }],
  member_departments: [{ member_id: 'PK-MBR-SYNTH01', department_id: 'content_writing', department_role: 'oversight' }, { member_id: 'PK-MBR-SYNTH02', department_id: 'content_writing', department_role: 'volunteer' }],
  role_assignments: [{ member_id: 'PK-MBR-SYNTH01', role_code: 'executive_council', department_id: null }],
  member_invitations: [{ invitation_id: 'INV-1', member_id: 'PK-MBR-SYNTH09', email_lower: 'new@example.org', display_name: 'New Volunteer', tier: 'tier_1', department_ids: ['pr'], status: 'invited', expires_at: ISO(-720), is_founding: false, emails_paused: false, email_requested_at: null }],
  invitation_emails: [{ invitation_id: 'INV-1', kind: 'invite', sent_at: ISO(48), failed_at: null }],
  audit_log: [{ created_at: ISO(2), module: 'administration', event_type: 'admin.member_invited', actor_member_id: 'PK-MBR-SYNTH01', target_member_id: 'PK-MBR-SYNTH02', reason: 'Synthetic recruitment' }],
  divisions: [
    { division_id: 'multimedia', name: 'Multimedia', grouping_type: 'division', status: 'active', sort_order: 1 },
    { division_id: 'outreach', name: 'Outreach', grouping_type: 'separate_division', status: 'active', sort_order: 2 }],
  volunteering_config: [{ programme_launch_at: ISO(720), rule_version: 'PK-VOLUNTEERING-2025-v1', legacy_window_open: true,
    legacy_window_start: '2026-11-01', legacy_window_end: '2099-12-31', legacy_window_notice: 'Submit pre-portal hours this month.', holiday_dates: ['2026-12-25'] }],
  volunteering_rule_groups: [{ rule_group: 'content_writing', label: 'Content Writing (Multimedia)' }, { rule_group: 'pr', label: 'PR and Outreach' }],
  volunteering_activities: [
    { rule_group: 'content_writing', activity_id: 'content_blog_500_1000', label: 'Blog or article (500 to 1,000 words)', credit_text: '2 hours',
      fields: [{ name: 'wordCount', label: 'Final word count', type: 'number', min: 500, max: 1000, step: 1 }], requires_output: true, requires_pre_approval: false, note: '', sort_order: 1 },
    { rule_group: 'content_writing', activity_id: 'content_script_copy', label: 'Script or campaign copy', credit_text: '1 to 3 hours; agreed before starting',
      fields: [{ name: 'preApprovedHours', label: 'Hours agreed with manager', type: 'number', min: 1, max: 3, step: 0.5 }], requires_output: true, requires_pre_approval: true, note: '', sort_order: 2 }],
  volunteering_milestone_events: [{ level: 1, member_id: 'PK-MBR-SYNTH01', created_at: ISO(24), announcement_text: 'Project Kitab recognises Synthetic Council Member for reaching Level 1 (Certificate of Participation) in the Volunteering Hours Programme.' }],
  volunteering_legacy_claims: [{ member_id: 'PK-MBR-SYNTH02', estimated_hours: 30, credited_hours_on_approval: 22.5, explanation: 'Weekend reading sessions in 2024 before the portal existed.', evidence_url: null, status: 'pending_hr_review', submitted_at: ISO(5), review_note: null }],
  volunteering_certificate_requests: [{ request_id: 'VCR-1', member_id: 'PK-MBR-SYNTH02', level: 1, certificate_title: 'Certificate of Participation', required_signatory: 'Department Director', status: 'requested', requested_at: ISO(30), dispatch_due_at: ISO(-120), dispatched_at: null, signatory_name: null, hr_note: null }],
  campaigns: [{ campaign_id: 'cmp_1', title: 'Reading Month 2027', summary: 'A month of community reading events.', status: 'active', stage: 'execution', start_date: '2027-01-01', target_date: '2027-01-31', updated_at: ISO(2) }],
  campaign_departments: [{ campaign_id: 'cmp_1', department_id: 'content_writing' }, { campaign_id: 'cmp_1', department_id: 'pr' }],
  campaign_milestones: [{ milestone_id: 'cms_1', campaign_id: 'cmp_1', department_id: null, title: 'Launch event', description: 'Opening day.', status: 'in_progress', due_date: '2027-01-05' },
    { milestone_id: 'cms_2', campaign_id: 'cmp_1', department_id: 'content_writing', title: 'Blog series live', description: '', status: 'pending', due_date: '2026-11-20' }],
  campaign_workstreams: [{ workstream_id: 'cws_1', campaign_id: 'cmp_1', department_id: 'pr', title: 'Press outreach', description: '', status: 'blocked', due_date: '2026-12-18' }],
  campaign_activity: [{ campaign_id: 'cmp_1', event_type: 'workstream.status_changed', summary: 'Department deliverable status changed: Press outreach → blocked', actor_member_id: 'PK-MBR-SYNTH01', created_at: ISO(2) }],
  campaign_status_transitions: [{ from_status: 'active', to_status: 'on_hold' }, { from_status: 'active', to_status: 'completed' }, { from_status: 'active', to_status: 'cancelled' }],
  governance_policies: [],
  governance_policy_proposals: [{ proposal_id: 'EGP-1', status: 'pending_approval', requested_by_member_id: 'PK-MBR-SYNTH03', reason: 'First governance policy for the draft build.', appointment_approvals_required: 1, council_appointment_approvals_required: 2, decision_quorum_percent: 50, decision_approval_percent: 51, minimum_voting_days: 0, founder_signoff_major_decisions: false, founder_signoff_council_appointments: false, created_at: ISO(3) }],
  appointment_requests: [{ request_id: 'EAP-1', action: 'appoint', target_member_id: 'PK-MBR-SYNTH02', role_code: 'department_manager', department_ids: ['content_writing'], status: 'pending_approval', requested_by_member_id: 'PK-MBR-SYNTH03', reason: 'Leads the reading programme.', required_approvals: 1, trustee_signoff_required: false, decision_note: null, created_at: ISO(6) }],
  appointment_approvals: [],
  council_decisions: [{ decision_id: 'ECD-1', title: 'Adopt the new portal after testing', summary: 'Move members to the new portal once every module passes testing.', category: 'organisational', is_major: false, status: 'open_for_vote', requested_by_member_id: 'PK-MBR-SYNTH03', created_at: ISO(4), quorum_percent: 50, approval_percent: 51, earliest_resolution_at: ISO(4), resolution_note: null }],
  council_votes: [],
  department_folders: [],
  role_definitions: [
    { role_code: 'department_manager', name: 'Department Manager', scope_kind: 'department', description: 'Appointed, department-scoped assignment and review access.', member_type: 'appointed_role', template_version: 1 },
    { role_code: 'hr_admin', name: 'Human Resources', scope_kind: 'organisation', description: 'Organisation-wide member administration and HR oversight.', member_type: 'appointed_role', template_version: 2 },
    { role_code: 'executive_council', name: 'Executive Council', scope_kind: 'organisation', description: 'Highest organisational authority.', member_type: 'appointed_role', template_version: 1 }],
  capabilities: [
    { capability_code: 'work.read.department', label: 'View work in appointed department scope', capability_group: 'Department leadership' },
    { capability_code: 'work.assign.department', label: 'Assign work in appointed department scope', capability_group: 'Department leadership' },
    { capability_code: 'work.review.department', label: 'Review work in appointed department scope', capability_group: 'Department leadership' }],
  role_capabilities: [
    { role_code: 'department_manager', capability_code: 'work.read.department' }, { role_code: 'department_manager', capability_code: 'work.assign.department' },
    { role_code: 'department_manager', capability_code: 'work.review.department' }],
  role_allowed_capabilities: [
    { role_code: 'department_manager', capability_code: 'work.read.department' }, { role_code: 'department_manager', capability_code: 'work.assign.department' },
    { role_code: 'department_manager', capability_code: 'work.review.department' }],
  role_template_change_requests: [{ request_id: 'ACR-1', role_code: 'department_manager', base_template_version: 1,
    proposed_capability_codes: ['work.read.department', 'work.review.department'], proposed_name: null, proposed_description: null,
    status: 'pending_approval', requested_by_member_id: 'PK-MBR-SYNTH03', reason: 'Separate assigning from reviewing.', review_note: null, created_at: ISO(3) }],
  // The portal intro (migration 3400): finished, so every other screen opens straight into the portal.
  portal_intro: [{ stops_done: ['welcome', 'home', 'finish'], completed_at: ISO(48) }]
};
// Meet the team (migration 9100): a synthetic team of three seats, one open, and one past holder.
const TEAM = (over = {}) => ({ version: 3, seenVersion: 3, toured: true, canManage: false, mine: { ask: 'Planning a drive day', about: null },
  seats: [
    { seatId: 'TS-1', group: 'council', title: 'Chair', position: 1, open: false, memberId: 'PK-MBR-SYNTH01', name: 'Synthetic Chair', photoPath: 'PK-MBR-SYNTH01/a.jpg', ask: 'Planning a drive day', about: 'Reads a book a week.', since: ISO(24 * 300) },
    { seatId: 'TS-2', group: 'operations', title: 'Operations lead', position: 1, open: false, memberId: 'PK-MBR-SYNTH12', name: 'Synthetic Organiser', photoPath: null, ask: null, about: null, since: ISO(24) },
    { seatId: 'TS-5', group: 'campaigns', title: 'Campaigns lead', position: 1, open: false, memberId: 'PK-MBR-SYNTH14', name: 'Synthetic Campaigner', photoPath: null, ask: 'Running a book drive', about: null, since: ISO(72) },
    { seatId: 'TS-3', group: 'leads', title: 'Social Media lead', position: 1, open: false, memberId: 'PK-MBR-SYNTH13', name: 'Synthetic Newcomer', photoPath: null, ask: 'Reels', about: null, since: ISO(48) },
    { seatId: 'TS-4', group: 'leads', title: 'Design lead', position: 2, open: true, memberId: null, name: null, photoPath: null, ask: null, about: null, since: ISO(48) }],
  past: [{ pastId: 'TP-1', memberId: 'PK-MBR-SYNTH19', name: 'Synthetic Former Lead', group: 'operations', title: 'Operations lead', since: ISO(24 * 400), until: ISO(24), photoPath: null }],
  changes: [], ...over });
// The organisation calendar: made-up things around today.
const CALDAY = (n) => new Date(NOW + 5.5 * 3600e3 + n * 86400e3).toISOString().slice(0, 10);
const CAL = (type, id, title, n, o = {}) => ({ type, id, title, day: CALDAY(n), until: CALDAY(o.to ?? n), startsAt: o.at ? `${CALDAY(n)}T${o.at}:00+05:30` : null,
  endsAt: o.at ? `${CALDAY(n)}T23:58:00+05:30` : null, place: o.place ?? null, url: o.url ?? null, mine: !!o.mine, ...o.x });
const ORG_CALENDAR = { canManage: false, items: [
  CAL('date', 'DAT-1', 'Winter book collection', -3, { to: 4, x: { kind: 'campaign', note: 'Every department collects books for the February drives.' } }),
  CAL('meeting', 'MTG-1', 'Content Writing weekly', 0, { at: '23:30', mine: true, url: 'https://meet.google.com/abc-defg-hij' }),
  CAL('work', 'WA-3', 'Write three captions for the book drive', 0, { mine: true, x: { status: 'assigned' } }),
  CAL('drive', 'DRV-1', 'Reading circle at the community library', 1, { at: '16:00', place: 'Community library, Connaught Place', mine: true, x: { kind: 'drive', status: 'open', placesLeft: 5 } }),
  CAL('chat', 'MSG-CAL', 'Poster review with design', 2, { at: '18:00', x: { channelId: 'CH-1' } }),
  CAL('drive', 'DRV-2', 'Volfest helpers', 6, { at: '10:00', place: 'SRM campus, main hall', x: { kind: 'event', status: 'open', placesLeft: 12 } }),
  CAL('leave', 'LV-1', 'You are on leave', 8, { to: 10, mine: true }),
  CAL('meeting', 'MTG-2', 'All department heads', 8, { at: '19:00', mine: true }),
  CAL('post', 'POST-1', 'Carousel: five books for first readers', 8),
  CAL('work', 'WA-1', 'Draft the December newsletter', 8, { mine: true, x: { status: 'changes_requested' } }),
  CAL('date', 'DAT-2', 'Volunteer hours close for the month', 9, { x: { kind: 'deadline', note: '' } }),
  CAL('drive', 'DRV-5', 'Volfest at the auditorium', 10, { at: '11:00', place: 'City auditorium', x: { kind: 'event', status: 'open', placesLeft: 0 } })
].sort((a, b) => a.day.localeCompare(b.day)) };
const RPCS = {
  org_calendar: ORG_CALENDAR,
  volunteer_coming_soon: false,
  // HR coverage (migration 6600): one department covered, one with a gap.
  hr_coverage: [
    { departmentId: 'content_writing', name: 'Content Writing', hr: [{ memberId: 'PK-MBR-SYNTH02', name: 'Sample Person', since: ISO(24 * 30) }], gapSince: null },
    { departmentId: 'pr', name: 'PR and Outreach', hr: [], gapSince: ISO(24 * 20) }
  ],
  // The organisation dashboard (migration 3400): counts only.
  organisation_dashboard: { generatedAt: new Date(NOW).toISOString(),
    people: { activeMembers: 42, joinedLast30Days: 5, openInvitations: 3, byTier: { tier_1: 20, tier_2: 12, appointed: 10 },
      onboarding: { notStarted: 4, inProgress: 6, awaitingReview: 2, completed: 30 }, awayToday: 2, introFinished: 37 },
    work: { open: 31, awaitingReview: 6, changesRequested: 2, overdue: 3, dueThisWeek: 9, urgent: 4, approvedLast30Days: 18 },
    volunteering: { hoursApprovedLast30Days: 118.5, hoursApprovedThisYear: 1260, entriesAwaitingReview: 7, reviewsOverdue: 1 },
    drives: { upcomingCount: 2, next: [
      { driveId: 'DRV-0012', title: 'Reading circle at the community library', departmentId: 'pr', location: 'Sector B library', startsAt: ISO(-50), capacity: 20, going: 12 }] },
    requests: { open: 4, awaitingReply: 2, replyOverdue: 1, deliveredLast30Days: 6 },
    issues: { open: 2, byLevel: { department: 1, operations: 1 }, settledLast30Days: 1 },
    campaigns: { byStatus: { active: 1, planning: 1 }, live: [{ campaignId: 'CMP-0004', title: 'Reading Month 2027', status: 'active', stage: 'production', targetDate: '2027-01-31' }] },
    departments: [
      { departmentId: 'content_writing', name: 'Content Writing', divisionId: 'multimedia', divisionName: 'Multimedia', mine: true, members: 9, openWork: 11, overdue: 2, awaitingReview: 3, hoursLast30Days: 22, upcomingDrives: 0, requestsWaiting: 1, awayToday: 1 },
      { departmentId: 'pr', name: 'PR and Outreach', divisionId: 'outreach', divisionName: 'Outreach', mine: true, members: 7, openWork: 6, overdue: 1, awaitingReview: 1, hoursLast30Days: 31.5, upcomingDrives: 2, requestsWaiting: 2, awayToday: 0 }] },
  admin_create_invitation: { ok: true, memberId: 'PK-MBR-SYNTH10', invitationId: 'INV-10', reissued: false },
  admin_bulk_create_invitations: { ok: true, invited: 1, reissued: 0, skipped: 1, results: [{ row: 1, status: 'invited', memberId: 'PK-MBR-SYNTH11' }, { row: 2, status: 'skipped', code: 'RATE_LIMITED' }] },
  intro_mark_stop: { stopsDone: ['welcome'], completedAt: null },
  mark_app_installed: { ok: true },
  post_banner: { ok: true, bannerId: 'BNR-SYN1' }, take_down_banner: { ok: true },
  email_invite_again: { ok: true }, set_invite_emails_paused: { ok: true, paused: true },
  intro_complete: { stopsDone: ['welcome'], completedAt: new Date(NOW).toISOString() },
  workflow_proposals: { canApproveHr: true, canApproveIo: false, proposeFor: [{ id: 'content_writing', name: 'Content Writing' }],
    proposals: [
      { proposal_id: 'WFP-1', department_id: 'pr', departmentName: 'PR and Outreach', name: 'School outreach', description: 'Contacting a school from the first call to a confirmed visit.', submit_note: 'Attach the principal’s written yes.',
        stages: [{ label: 'Research', hint: 'Find the right contact' }, { label: 'First call', hint: '' }, { label: 'Visit booked', hint: '' }],
        fields: [{ name: 'f1', label: 'School', type: 'text', required: true }, { name: 'f2', label: 'Age group', type: 'select', required: false, options: ['6 to 8', '9 to 12'] }],
        use_when_approved: true, status: 'pending', proposerName: 'Synthetic Outreach Lead', proposed_at: ISO(20), mine: false, canEdit: false,
        hr_approved_by: null, hrApproverName: null, hr_approved_at: null, hr_note: null, io_approved_by: 'PK-MBR-SYNTH05', ioApproverName: 'Synthetic IO', io_approved_at: ISO(4), io_note: null,
        return_reason: null, returned_by_side: null, template_id: null, decided_at: null,
        events: [{ kind: 'proposed', at: ISO(20), note: null, by: 'Synthetic Outreach Lead' }, { kind: 'io_approved', at: ISO(4), note: null, by: 'Synthetic IO' }] },
      { proposal_id: 'WFP-2', department_id: 'content_writing', departmentName: 'Content Writing', name: 'Newsletter issue', description: 'One monthly newsletter from outline to final proof.', submit_note: '',
        stages: [{ label: 'Outline', hint: '' }, { label: 'Draft', hint: '' }],
        fields: [], use_when_approved: false, status: 'returned', proposerName: 'Synthetic Council Member', proposed_at: ISO(48), mine: true, canEdit: true,
        hr_approved_by: null, hrApproverName: null, hr_approved_at: null, hr_note: null, io_approved_by: null, ioApproverName: null, io_approved_at: null, io_note: null,
        return_reason: 'Add a proofreading stage before it goes out.', returned_by_side: 'io', template_id: null, decided_at: null,
        events: [{ kind: 'proposed', at: ISO(48), note: null, by: 'Synthetic Council Member' }, { kind: 'returned', at: ISO(30), note: 'Add a proofreading stage before it goes out.', by: 'Synthetic IO' }] }] },
  my_department_requests: [
    { request_id: 'REQ-1', from_department_id: 'pr', to_department_id: 'content_writing', kind: 'copy', title: 'Press release for the library launch', brief: 'Edit and fact-check the draft in the folder. 400 words, two quotes.', needed_by: ISO(-24 * 6).slice(0, 10), link_url: 'https://example.org/folder', status: 'sent', requested_by_member_id: 'PK-MBR-SYNTH03', requester_name: 'Synthetic Outreach Lead', sent_at: ISO(3), reply_due_at: ISO(-20), replied_at: null, owner_member_id: null, owner_name: null, return_reason: null, delivered_at: null, delivery_note: null, delivery_url: null },
    { request_id: 'REQ-2', from_department_id: 'content_writing', to_department_id: 'pr', kind: 'partner_intro', title: 'Introduction to a school librarian', brief: 'We want to interview a school librarian for the blog series.', needed_by: ISO(-24 * 12).slice(0, 10), link_url: null, status: 'returned', requested_by_member_id: 'PK-MBR-SYNTH01', requester_name: 'Synthetic Council Member', sent_at: ISO(50), reply_due_at: ISO(30), replied_at: ISO(40), owner_member_id: null, owner_name: null, return_reason: 'Say which city and which age group the school should serve.', delivered_at: null, delivery_note: null, delivery_url: null },
    { request_id: 'REQ-3', from_department_id: 'pr', to_department_id: 'content_writing', kind: 'copy', title: 'Captions for the drive photos', brief: 'Five captions, one line each, for the Saturday drive photos.', needed_by: ISO(24 * 3).slice(0, 10), link_url: null, status: 'delivered', requested_by_member_id: 'PK-MBR-SYNTH03', requester_name: 'Synthetic Outreach Lead', sent_at: ISO(24 * 9), reply_due_at: ISO(24 * 8), replied_at: ISO(24 * 9 - 2), owner_member_id: 'PK-MBR-SYNTH02', owner_name: 'Synthetic Member', return_reason: null, delivered_at: ISO(24 * 4), delivery_note: 'Five captions in the doc, checked for names and consent.', delivery_url: 'https://example.org/captions' }],
  request_owner_options: [{ member_id: 'PK-MBR-SYNTH01', display_name: 'Synthetic Council Member' }, { member_id: 'PK-MBR-SYNTH02', display_name: 'Synthetic Member' }],
  issue_digest: { weekStart: ISO(168), weekEnd: ISO(0), raised: 3, respondedIn24h: 2, unauthorised: 1,
    decisionsNeeded: [{ issueId: 'ISS-1', title: 'Printing invoice above the limit', departmentId: 'content_writing', category: 'money' }],
    settled: [{ issueId: 'ISS-3', title: 'Two leads disagree about roles', departmentId: 'pr', level: 'operations', outcome: 'Agreed that the POC briefs.' }],
    open: [{ issueId: 'ISS-2', title: 'Sector B drive keeps slipping', departmentId: 'pr', level: 'department', overdue: true }] },
  member_activity_flags: [
    { member_id: 'PK-MBR-SYNTH07', display_name: 'Synthetic Quiet Volunteer', primary_department_id: 'pr', member_type: 'regular_member', last_activity_at: ISO(24 * 60), inactive: true, inactive_since: ISO(24 * 18), check_in_due: ISO(24 * 4), no_shows: 0, on_no_show_list: false, suggested_for_list: false, listed_at: null, list_reason: null, can_change_list: true },
    { member_id: 'PK-MBR-SYNTH09', display_name: 'Synthetic Quiet Leader', primary_department_id: 'pr', member_type: 'appointed_role', last_activity_at: ISO(24 * 50), inactive: true, inactive_since: ISO(24 * 8), check_in_due: ISO(-24 * 6), no_shows: 0, on_no_show_list: false, suggested_for_list: false, listed_at: null, list_reason: null, can_change_list: true },
    { member_id: 'PK-MBR-SYNTH08', display_name: 'Synthetic Absent Volunteer', primary_department_id: 'content_writing', member_type: 'regular_member', last_activity_at: ISO(24 * 7), inactive: false, inactive_since: null, check_in_due: null, no_shows: 4, on_no_show_list: true, suggested_for_list: false, listed_at: ISO(24 * 3), list_reason: 'Missed four drives without telling the POC.', can_change_list: true },
    { member_id: 'PK-MBR-SYNTH10', display_name: 'Synthetic Unsure Volunteer', primary_department_id: 'content_writing', member_type: 'regular_member', last_activity_at: ISO(24 * 9), inactive: false, inactive_since: null, check_in_due: null, no_shows: 3, on_no_show_list: false, suggested_for_list: true, listed_at: null, list_reason: null, can_change_list: true },
    { member_id: 'PK-MBR-SYNTH11', display_name: 'Synthetic Council Absentee', primary_department_id: 'content_writing', member_type: 'appointed_role', last_activity_at: ISO(24 * 9), inactive: false, inactive_since: null, check_in_due: null, no_shows: 3, on_no_show_list: false, suggested_for_list: true, listed_at: null, list_reason: null, can_change_list: false }],
  internships: [
    internship({ internshipId: 'INT-SYN1', memberId: 'PK-MBR-SYNTH51', name: 'Synthetic Intern' }),
    internship({ internshipId: 'INT-SYN2', memberId: 'PK-MBR-SYNTH52', name: 'Synthetic Past Intern', startedOn: DAY_(70), dueOn: DAY_(40),
      status: 'reported', due: false, overdue: false, canWrite: false, outcome: 'completed', reported: true, report: internReport })],
  internship_options: { members: [{ memberId: 'PK-MBR-SYNTH53', name: 'Synthetic New Intern' }], supervisors: [{ memberId: 'PK-MBR-SYNTH01', name: 'Synthetic Supervisor' }],
    colleges: [{ partnerId: 'PTR-SYN1', name: 'Synthetic College of Arts', city: 'Delhi' }] },
  open_internship: { ok: true, internshipId: 'INT-SYN3' },
  send_internship_report: { ok: true, hours: 12, drives: 3 },
  change_internship_supervisor: { ok: true }, close_internship: { ok: true }, reopen_internship_report: { ok: true },
  conduct_notes: [
    conductNote({ noteId: 'CDN-SYN1' }),
    conductNote({ noteId: 'CDN-SYN2', memberId: 'PK-MBR-SYNTH62', name: 'Synthetic Volunteer B', category: 'abusive_language', severity: 'reminder',
      whatHappened: 'Used rough words with another volunteer.', askedToLeave: false, holdsCertificates: false, status: 'noted', decideBy: null, reply: null, canDecide: false })
  ],
  my_conduct_notes: [],
  conduct_options: [{ driveId: 'DRV-SYN1', title: 'Synthetic story hour', startsAt: ISO(5),
    people: [{ memberId: 'PK-MBR-SYNTH61', name: 'Synthetic Volunteer A' }, { memberId: 'PK-MBR-SYNTH62', name: 'Synthetic Volunteer B' }] }],
  record_conduct_note: { ok: true, noteId: 'CDN-SYN3', severity: 'serious', holdsCertificates: false },
  decide_conduct_note: { ok: true }, reply_to_conduct_note: { ok: true },
  // Migration 6000: messaging, phase 1.
  my_channels: [
    { channelId: 'announce', kind: 'announce', label: 'Announcements', state: 'open', reason: 'Everyone in Project Kitab.', canPost: false, notify: 'all', unread: 1, mentions: 0,
      last: { author: 'Synthetic HR Lead', mine: false, text: 'The volunteer handbook is updated.', at: ISO(5) } },
    { channelId: 'dep:DEP-SYN1', kind: 'department', label: 'Synthetic Outreach', state: 'open', reason: 'You are in Synthetic Outreach.', canPost: true, notify: 'mentions', unread: 2, mentions: 1,
      last: { author: 'Synthetic Volunteer A', mine: false, text: 'Can someone bring the banner on Saturday?', at: ISO(1) } },
    { channelId: 'drv:DRV-SYN1', kind: 'drive', label: 'Synthetic story hour', state: 'open', reason: 'You are going to this drive.', canPost: true, notify: 'all', unread: 0, mentions: 0, last: null },
    { channelId: 'cmp:CMP-SYN1', kind: 'campaign', label: 'A very long synthetic campaign name that keeps going past the edge', state: 'read_only', reason: 'Your department works on this campaign.', canPost: false, notify: 'mentions', unread: 0, mentions: 0,
      last: { author: 'Synthetic Volunteer B', mine: true, text: 'Thanks, all.', at: ISO(200) } }
  ],
  channel_messages: { channelId: 'dep:DEP-SYN1', label: 'Synthetic Outreach', state: 'open', canPost: true, canPin: true, reason: 'You are in Synthetic Outreach.', notify: 'mentions', lastReadAt: ISO(3),
    pins: [{ messageId: 'MSG-SYN1', author: 'Synthetic Head', at: ISO(30), text: 'Posters are ready for the weekend.', pinnedBy: 'Synthetic Head', pinnedAt: ISO(20) }],
    messages: [
      { messageId: 'MSG-SYN1', authorId: 'PK-MBR-SYNTH03', author: 'Synthetic Head', badge: 'Head', mine: true, text: 'Posters are ready for the weekend.', hidden: false, mentionsMe: false, mentions: [], edited: false, at: ISO(30), canEdit: true, pinned: true, replies: 2, lastReplyAt: ISO(10), reactions: [{ emoji: '👍', count: 3, mine: true }, { emoji: '🎉', count: 1, mine: false }] },
      { messageId: 'MSG-SYN2', authorId: 'PK-MBR-SYNTH61', author: 'Synthetic Volunteer A', badge: 'Tier 1', mine: false, text: 'Can someone bring the banner on Saturday? @Synthetic Head', hidden: false, mentionsMe: true, mentions: ['PK-MBR-SYNTH03'], edited: false, at: ISO(2), canEdit: false, pinned: false, replies: 0, lastReplyAt: null, reactions: [] },
      { messageId: 'MSG-SYN3', authorId: 'PK-MBR-SYNTH62', author: 'Synthetic Volunteer B', badge: 'Tier 1', mine: false, text: null, hidden: true, mentionsMe: false, mentions: [], edited: false, at: ISO(1), canEdit: false, pinned: false, replies: 0, lastReplyAt: null, reactions: [] }
    ] },
  // Migration 20270128000100: private chats and groups.
  chat_directory: { anyDepartment: false,
    people: [{ memberId: 'PK-MBR-SYNTH61', name: 'Synthetic Volunteer A', badge: 'Tier 1', departments: ['pr'], blocked: false },
      { memberId: 'PK-MBR-SYNTH62', name: 'Synthetic Volunteer B', badge: 'Tier 1', departments: ['content_writing'], blocked: false }],
    departments: [{ departmentId: 'pr', name: 'Public Relations', mine: true }, { departmentId: 'content_writing', name: 'Content Writing', mine: false }] },
  start_direct_chat: { ok: true, channelId: 'dm:SYN1' }, create_group: { ok: true, channelId: 'chat:SYN1' }, channel_decisions: [], task_contact: null,
  chat_details: { kind: 'direct', title: null, scope: 'everyone', closed: false, admin: false, canLeave: false, departments: [], people: [] },
  channel_people: [
    { memberId: 'PK-MBR-SYNTH03', name: 'Synthetic Head', badge: 'Head' },
    { memberId: 'PK-MBR-SYNTH61', name: 'Synthetic Volunteer A', badge: 'Tier 1' },
    { memberId: 'PK-MBR-SYNTH62', name: 'Synthetic Volunteer B', badge: 'Tier 1' }
  ],
  // Migration 8300: everyone who votes on a governance policy change, and how.
  policy_vote_board: [
    { memberId: 'PK-MBR-SYNTH03', name: 'Synthetic Head', vote: 'approve', note: 'Proposed it.', votedAt: ISO(3), me: false },
    { memberId: 'PK-MBR-SYNTH01', name: 'Synthetic Council', vote: null, note: null, votedAt: null, me: true },
    { memberId: 'PK-MBR-SYNTH05', name: 'Synthetic Operations', vote: null, note: null, votedAt: null, me: false }
  ],
  send_message: { ok: true, messageId: 'MSG-SYN4' }, mark_channel_read: { ok: true }, set_channel_notify: { ok: true },
  // Migration 6100: messaging, phase 2.
  thread_messages: { channelId: 'dep:DEP-SYN1', label: 'Synthetic Outreach', canPost: true,
    parent: { messageId: 'MSG-SYN1', authorId: 'PK-MBR-SYNTH03', author: 'Synthetic Head', badge: 'Head', mine: true, text: 'Posters are ready for the weekend.', hidden: false, mentionsMe: false, mentions: [], edited: false, at: ISO(30), canEdit: true, pinned: true, replies: 2, lastReplyAt: ISO(10), reactions: [] },
    replies: [
      { messageId: 'MSG-SYN5', authorId: 'PK-MBR-SYNTH61', author: 'Synthetic Volunteer A', badge: 'Tier 1', mine: false, text: 'I can put them up on Friday.', hidden: false, mentionsMe: false, mentions: [], edited: true, at: ISO(12), canEdit: false, pinned: false, replies: 0, lastReplyAt: null, reactions: [] },
      { messageId: 'MSG-SYN6', authorId: 'PK-MBR-SYNTH62', author: 'Synthetic Volunteer B', badge: 'Tier 1', mine: false, text: 'Thank you!', hidden: false, mentionsMe: false, mentions: [], edited: false, at: ISO(10), canEdit: false, pinned: false, replies: 0, lastReplyAt: null, reactions: [], reactions: [{ emoji: '❤️', count: 1, mine: false }] }
    ] },
  messages_unread: { unread: 3, mentions: 1 },
  // Migrations 8600 to 8640: announcements, hiding, audits, pictures and the yearly log.
  pending_announcements: [],
  storage_usage: { limitBytes: 1073741824, buckets: [{ bucket: 'message-files', files: 12, bytes: 2400000 }, { bucket: 'member-photos', files: 30, bytes: 5100000 }] },
  retention_status: { oldestAt: ISO(24 * 400), due: 3, total: 40, pendingFiles: [], lastPurge: null },
  // Migration 6200: what waits on the member (the rail's Needs you, and Today).
  my_needs: [{ key: 'reviews', count: 5, oldestAt: ISO(72) }, { key: 'leave', count: 1, oldestAt: ISO(20) }, { key: 'drives', count: 2, oldestAt: ISO(-30) }],
  // Migration 6300: drive feedback reminders.
  remind_drive_feedback: { ok: true, reminded: 1 },
  call_event_volunteers: { ok: true, told: 12 },
  set_event_list_locked: { ok: true, locked: true },
  promote_event_standby: { ok: true },
  toggle_reaction: { ok: true, on: true }, pin_message: { ok: true }, unpin_message: { ok: true },
  edit_message: { ok: true, changed: true }, mark_channel_unread: { ok: true },
  new_volunteers: [
    { memberId: 'PK-MBR-SYNTH21', name: 'Synthetic Overdue Volunteer', departmentId: 'pr', addedAt: ISO(24 * 6), signedIn: true, state: 'overdue', welcomedAt: null, welcomedBy: null, welcomedByName: null, how: null, note: null },
    { memberId: 'PK-MBR-SYNTH22', name: 'Synthetic New Volunteer', departmentId: 'content_writing', addedAt: ISO(20), signedIn: false, state: 'due', welcomedAt: null, welcomedBy: null, welcomedByName: null, how: null, note: null },
    { memberId: 'PK-MBR-SYNTH23', name: 'Synthetic Welcomed Volunteer', departmentId: 'pr', addedAt: ISO(24 * 2), signedIn: true, state: 'welcomed', welcomedAt: ISO(24), welcomedBy: 'PK-MBR-SYNTH02', welcomedByName: 'Synthetic Member', how: 'call', note: 'Coming on Saturday.' }],
  drive_sites: [
    { place_id: 'PLC-3', name: 'Synthetic Park Library', area: 'Near the synthetic market', city: 'Synthetic Old Town', ready: true, in_launch: false, poc_member_id: 'PK-MBR-SYNTH07', poc_name: 'Synthetic Manager' },
    { place_id: 'PLC-7', name: 'Synthetic Unready Hall', area: null, city: 'Synthetic Old Town', ready: false, in_launch: false, poc_member_id: null, poc_name: null }],
  drive_going_counts: [{ drive_id: 'DRV-1', going: 7, confirmed: 2 }, { drive_id: 'DRV-2', going: 20, confirmed: 0 }, { drive_id: 'DRV-3', going: 3, confirmed: 3 }, { drive_id: 'DRV-4', going: 9, confirmed: 9 }],
  drive_register: [
    { member_id: 'PK-MBR-SYNTH01', display_name: 'Synthetic Council Member', rsvp_status: 'going', confirmed_at: ISO(20), late_notice_at: null, cancelled_late: false, arrived_at: ISO(4.1), left_at: ISO(2), hours: null, attendance_outcome: null, rsvp_outcome: null, past_no_shows: 0, on_no_show_list: true },
    { member_id: 'PK-MBR-SYNTH02', display_name: 'Synthetic Member', rsvp_status: 'going', confirmed_at: ISO(20), late_notice_at: ISO(4.2), cancelled_late: false, arrived_at: ISO(3.6), left_at: null, hours: null, attendance_outcome: null, rsvp_outcome: null, past_no_shows: 0, on_no_show_list: false },
    { member_id: 'PK-MBR-SYNTH05', display_name: 'Synthetic Volunteer', rsvp_status: 'going', confirmed_at: null, late_notice_at: null, cancelled_late: false, arrived_at: null, left_at: null, hours: null, attendance_outcome: null, rsvp_outcome: null, past_no_shows: 1, on_no_show_list: false },
    { member_id: 'PK-MBR-SYNTH07', display_name: 'Synthetic Reader', rsvp_status: 'going', confirmed_at: ISO(20), late_notice_at: null, cancelled_late: false, arrived_at: ISO(4), left_at: ISO(2), hours: null, attendance_outcome: null, rsvp_outcome: null, past_no_shows: 1, on_no_show_list: false },
    { member_id: 'PK-MBR-SYNTH06', display_name: 'Synthetic Helper', rsvp_status: 'cancelled', confirmed_at: null, late_notice_at: null, cancelled_late: true, arrived_at: null, left_at: null, hours: null, attendance_outcome: null, rsvp_outcome: null, past_no_shows: 0, on_no_show_list: false }],
  integrated_operations_snapshot: { ok: true, windowDays: 30, serverTime: new Date(NOW).toISOString(),
    dataNote: 'This snapshot includes every work assignment. Member identities, private task descriptions and HR records are not exposed here.',
    summary: { activeItems: 6, awaitingReview: 3, overdue: 1, highPriority: 2, completedInWindow: 1, onTimeCompleted: 1, totalTracked: 7, deliveryRate: 14, departmentsWithWork: 2, unassignedDepartment: 1 },
    departments: [
      { id: 'content_writing', name: 'Content Writing', divisionName: 'Multimedia', activeItems: 4, assigned: 0, inProgress: 1, awaitingReview: 3, changesRequested: 0, overdue: 1, highPriority: 1, completedInWindow: 1, onTimeCompleted: 1, totalTracked: 5, deliveryRate: 20 },
      { id: 'pr', name: 'PR and Outreach', divisionName: 'Outreach', activeItems: 1, assigned: 1, inProgress: 0, awaitingReview: 0, changesRequested: 0, overdue: 0, highPriority: 1, completedInWindow: 0, onTimeCompleted: 0, totalTracked: 1, deliveryRate: 0 }],
    signals: [
      { severity: 'attention', title: 'Overdue work needs attention', description: '1 open work item(s) are past their recorded deadline. Review department capacity and dependencies.' },
      { severity: 'attention', title: 'Submission review queue', description: 'Content Writing has 3 submissions waiting for review.' },
      { severity: 'info', title: 'Workload concentration', description: 'Content Writing currently holds 67% of tracked open work. Check whether cross-department support is appropriate.' }] },
  recruitment: { canManageRounds: true, departments: ['content_writing', 'pr'], people: [{ memberId: 'PK-MBR-SYNTH01', name: 'Synthetic Council Member' }, { memberId: 'PK-MBR-SYNTH02', name: 'Synthetic Member' }], rounds: [
    { roundId: 'RND-1', name: 'Synthetic spring round', departmentIds: ['content_writing', 'pr'], opensOn: ISO(240).slice(0, 10), closesOn: ISO(-240).slice(0, 10), open: true, closedEarly: false, deleteOn: ISO(-24 * 190).slice(0, 10), waitingForParent: 2,
      interviewers: [{ memberId: 'PK-MBR-SYNTH01', name: 'Synthetic Council Member', departmentId: 'content_writing' }],
      slots: [{ slotId: 'SLT-1', departmentId: 'content_writing', memberId: 'PK-MBR-SYNTH01', name: 'Synthetic Council Member', startsAt: ISO(-48), endsAt: ISO(-48.5), link: 'https://meet.google.com/synthetic', applicationId: 'APP-3' },
        { slotId: 'SLT-2', departmentId: 'content_writing', memberId: 'PK-MBR-SYNTH01', name: 'Synthetic Council Member', startsAt: ISO(-50), endsAt: ISO(-50.5), link: 'https://meet.google.com/synthetic', applicationId: null }],
      applications: [['APP-1', 'Synthetic Applicant With A Long Name', 'new', 'pr'], ['APP-2', 'Synthetic Chooser', 'shortlisted', 'pr'], ['APP-3', 'Synthetic Booked', 'interview', 'content_writing'], ['APP-4', 'Synthetic Late', 'decision', 'content_writing'], ['APP-5', 'Synthetic Accepted', 'closed', 'pr']].map(([applicationId, name, stage, departmentId], i) => ({
        applicationId, name, stage, departmentId, city: 'Synthetic City', under18: i === 2, appliedAt: ISO(200 - i), outcome: stage === 'closed' ? 'accepted' : null, decidedAt: null, interviewAt: i === 2 ? ISO(-48) : i === 3 ? ISO(170) : null,
        interviewer: i === 2 || i === 3 ? 'Synthetic Council Member' : null, decideBy: i === 3 ? ISO(50) : null, scorecards: i === 3 ? 2 : 0, scoredByMe: false, joined: false, invited: false })) }] },
  recruitment_application: { applicationId: 'APP-4', access: 'manage', name: 'Synthetic Late', city: 'Synthetic City', ageBand: '18_24', why: 'I want every child to have a book. I have written for my school paper for two years.', workLink: 'https://example.org/synthetic-work', consent: 'not_needed', othersHidden: true, scores: [], email: 'synthetic.applicant.long.address@example.org',
    emails: [{ kind: 'received', sentAt: ISO(190), failed: false }, { kind: 'booked', sentAt: null, failed: true }] },
  recruitment_score: { ok: true }, recruitment_decide: { ok: true }, recruitment_add_times: { ok: true, added: 4 }, recruitment_set_interviewer: { ok: true }, recruitment_remove_time: { ok: true }, recruitment_save_round: { ok: true, roundId: 'RND-2' },
  recruitment_open: { name: 'Synthetic spring round', closesOn: ISO(-240).slice(0, 10), departments: [{ id: 'content_writing', name: 'Content Writing' }, { id: 'pr', name: 'PR and Outreach' }] },
  my_application: { email: 'synthetic.applicant@example.org', isMember: false, canApply: true, application: null },
  quick_check: { passedAt: null, questions: [
    { position: 1, question: 'You took a lovely photo of a child reading at a drive. Where may you post it?', options: ['On my own Instagram', 'Nowhere personal. Photos stay in the shared folder'] },
    { position: 2, question: 'How soon should you log volunteering?', options: ['Any time in the year', 'Within 48 hours of finishing'] }] },
  answer_quick_check: { ok: true, right: 1, total: 2, passedAt: null, results: [
    { position: 1, right: true, why: 'Never post children on personal social media.' }, { position: 2, right: false, why: 'Log within 48 hours of finishing.' }] },
  pulse: { open: null, canRead: true, canStart: true, nextFrom: null, rounds: [
    { roundId: 'PLS-2', openedAt: ISO(24 * 40), closedAt: ISO(24 * 33), answers: 31, overall: { enjoy: 4.2, load: 3.1, support: 3.9 }, departments: [
      { departmentId: 'content_writing', answers: 12, enjoy: 4.4, load: 3.6, support: 4.1 }, { departmentId: 'pr', answers: 19, enjoy: 4.1, load: 2.8, support: 3.8 }] },
    { roundId: 'PLS-1', openedAt: ISO(24 * 80), closedAt: ISO(24 * 73), answers: 8, overall: null, departments: [{ departmentId: 'pr', answers: 6, enjoy: 3.9, load: 3.3, support: 3.5 }] }] },
  my_volunteering_departments: [{ department_id: 'content_writing', name: 'Content Writing', rule_group: 'content_writing' }, { department_id: 'pr', name: 'PR and Outreach', rule_group: null }],
  department_roster: [
    { member_id: 'PK-MBR-SYNTH02', display_name: 'Synthetic Member', member_type: 'regular_member', tier: 'tier_1', can_receive_work: true, department_role: 'lead' },
    { member_id: 'PK-MBR-SYNTH01', display_name: 'Synthetic Council Member', member_type: 'appointed_role', tier: null, can_receive_work: true, department_role: 'volunteer' },
    { member_id: 'PK-MBR-SYNTH05', display_name: 'Volunteer A', member_type: 'regular_member', tier: 'tier_1', can_receive_work: true, department_role: 'volunteer' }]
};

// Phase 3 references (decision R4): the mock rows carry them, as the real tables do.
TABLES.work_assignments.forEach((a, i) => {
  a.ref = `TSK-${String(140 + i).padStart(4, '0')}`; a.ref_no = 140 + i;
  a.members = { display_name: a.member_id === 'PK-MBR-SYNTH01' ? 'Synthetic Council Member' : 'Synthetic Member' };
});
TABLES.issues.forEach((x, i) => { x.ref = `ISS-${String(7 + i).padStart(4, '0')}`; });
TABLES.campaigns.forEach((x, i) => { x.ref = `CMP-${String(4 + i).padStart(4, '0')}`; x.created_at = ISO(400); });
TABLES.department_requests = RPCS.my_department_requests.map((r, i) => ({ ...r, ref: `REQ-${String(31 + i).padStart(4, '0')}` }));
RPCS.record_history = {
  ref: 'TSK-0140', kind: 'task', id: 'WA-1', title: 'Draft the December newsletter', status: 'changes_requested', mine: true,
  events: [
    { at: ISO(20), event: 'work.changes_requested', actor: 'Synthetic Member', note: 'Add the drive dates and one photo credit.', details: {} },
    { at: ISO(26), event: 'work.submitted', actor: 'Synthetic Council Member', note: null, details: {} },
    { at: ISO(30), event: 'work.stage_moved', actor: 'Synthetic Council Member', note: null, details: { from: 'Research', to: 'Draft' } },
    { at: ISO(48), event: 'work.assigned', actor: 'Synthetic Member', note: null, details: {} }]
};

// Phase 7 (decision R6): leave and complaints. Dates are relative to the real today, so the
// "coming up" and "can withdraw" rules hold whenever the check runs.
const DAY = (n) => new Date(Date.now() + n * 86_400_000).toLocaleDateString('en-CA');
RPCS.leaves = [
  { leave_id: 'LV-1', ref: 'LVE-0012', member_id: 'PK-MBR-SYNTH02', member_name: 'Synthetic Member', department_id: 'content_writing', kind: 'exams',
    starts_on: DAY(4), ends_on: DAY(6), reason: 'Board exams this week; back on Monday.', status: 'pending', requested_at: ISO(20),
    decided_at: null, decided_by_name: null, decision_note: null, mine: false, can_decide: true },
  { leave_id: 'LV-2', ref: 'LVE-0011', member_id: 'PK-MBR-SYNTH03', member_name: 'Synthetic Designer', department_id: 'pr', kind: 'family',
    starts_on: DAY(1), ends_on: DAY(2), reason: 'Family wedding out of town.', status: 'approved', requested_at: ISO(90),
    decided_at: ISO(70), decided_by_name: 'Synthetic HR', decision_note: null, mine: false, can_decide: false },
  { leave_id: 'LV-3', ref: 'LVE-0010', member_id: 'PK-MBR-SYNTH01', member_name: 'Synthetic Council Member', department_id: 'content_writing', kind: 'personal',
    starts_on: DAY(10), ends_on: DAY(10), reason: 'Moving house that day.', status: 'approved', requested_at: ISO(120),
    decided_at: ISO(100), decided_by_name: 'Synthetic HR', decision_note: 'Enjoy the new place.', mine: true, can_decide: false }
];
TABLES.leaves = RPCS.leaves.map((l) => ({ ...l, ref_no: Number(l.ref.slice(4)), members: { display_name: l.member_name } }));
RPCS.complaint_people = [{ member_id: 'PK-MBR-SYNTH02', display_name: 'Synthetic Member' }, { member_id: 'PK-MBR-SYNTH03', display_name: 'Synthetic Designer' }];
RPCS.complaints = {
  handles: true,
  handled: [
    { complaintId: 'CP-1', ref: 'CPL-0004', category: 'conduct', title: 'Rude remarks in review', details: 'The draft was mocked in the group chat twice this week.',
      status: 'open', filedAt: ISO(30), closedAt: null, outcome: null, filedBy: 'Synthetic Member', against: 'Synthetic Designer', againstHr: false,
      events: [{ at: ISO(30), kind: 'filed', actor: 'Synthetic Member', note: null }] },
    { complaintId: 'CP-2', ref: 'CPL-0003', category: 'misuse', title: 'Personal number shared', details: 'A phone number was posted in a public group without asking.',
      status: 'in_review', filedAt: ISO(80), closedAt: null, outcome: null, filedBy: 'Synthetic Designer', against: 'Synthetic HR', againstHr: true,
      events: [{ at: ISO(60), kind: 'note', actor: 'Synthetic Council Member', note: 'Asked for the screenshot.' }, { at: ISO(70), kind: 'review_started', actor: 'Synthetic Council Member', note: null }, { at: ISO(80), kind: 'filed', actor: 'Synthetic Designer', note: null }] }
  ],
  filed: [{ complaintId: 'CP-0', ref: 'CPL-0001', category: 'safety', title: 'Loose shelf at the drive', status: 'closed', filedAt: ISO(400), closedAt: ISO(300),
    outcome: 'The shelf was fixed and checked before the next drive.' }]
};
// My contribution (Phase 5): the member's own record. Month sums match the totals.
const monthsBack = (back) => { const d = new Date(NOW); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() - back); return d.toISOString().slice(0, 7); };
const MONTH_FIGURES = { 0: [3, 4, 1], 1: [2, 6.5, 2], 4: [2, 2, 0] };
RPCS.my_contribution = {
  totals: { tasks: 7, hours: 12.5, drives: 3, milestones: 1, certificates: 0 },
  months: Array.from({ length: 12 }, (_, i) => { const [tasks, hours, drives] = MONTH_FIGURES[11 - i] ?? [0, 0, 0]; return { month: monthsBack(11 - i), tasks, hours, drives }; }),
  milestones: [{ level: 1, title: 'Certificate of Participation', hours: 10, reachedAt: ISO(24) }],
  nextMilestone: { level: 2, title: 'Letter of Recommendation', hours: 20 },
  certificates: [{ level: 1, title: 'Certificate of Participation', status: 'requested', requestedAt: ISO(20), dispatchedAt: null }],
  credits: [
    { ref: 'TSK-0142', assignmentId: 'WA-3', title: 'Monsoon reading list', departmentId: 'content_writing', approvedAt: ISO(5), reviewer: 'Synthetic Manager', note: 'Thank you, the age bands are spot on.' },
    { ref: 'TSK-0139', assignmentId: 'WA-9', title: 'Drive poster copy', departmentId: 'pr', approvedAt: ISO(24 * 9), reviewer: 'Synthetic Outreach Lead', note: null },
    { ref: 'TSK-0138', assignmentId: 'WA-5', title: 'Thank-you note to partner school', departmentId: 'pr', approvedAt: ISO(100), reviewer: 'Synthetic Outreach Lead', note: 'Warm and on time. Sending it as written.' }]
};

// Joint onboarding (migration 3500): no lobby waiting by default, so every other screen opens the portal.
const JOINT = (over = {}) => ({ sessionId: 'JNT-SYNTH12345', status: 'open', startsAt: null, serverNow: new Date(NOW).toISOString(), isHost: true,
  host: { memberId: 'PK-MBR-SYNTH01', name: 'Synthetic Founder' },
  people: [{ memberId: 'PK-MBR-SYNTH21', name: 'Asha Synthetic', department: 'Content Writing', you: false },
    { memberId: 'PK-MBR-SYNTH22', name: 'Ravi Synthetic', department: null, you: false }], ...over });
RPCS.joint_session_current = null;
RPCS.joint_session_open = JOINT();
RPCS.joint_session_state = JOINT();
RPCS.joint_session_start = JOINT({ status: 'started', startsAt: new Date(NOW + 4000).toISOString() });
RPCS.joint_session_join = JOINT({ isHost: false, people: [...JOINT().people, { memberId: 'PK-MBR-SYNTH23', name: 'Meera Synthetic', department: 'PR and Outreach', you: true }] });
TABLES.joint_sessions = [];

// Member card (migration 3100): the member's own card settings, and a scanned card's check.
RPCS.my_card = { style: 'sun_halo', photoPath: null, photoVisibility: 'only_me', memberSince: ISO(24 * 420) };
RPCS.verify_member = { memberId: 'PK-MBR-SYNTH02', displayName: 'Synthetic Member', status: 'active', current: true,
  memberType: 'regular_member', tier: 'tier_2', memberSince: ISO(24 * 300), departments: ['content_writing'], photoPath: null };

// Push notifications (migrations 4000-4001): this device's subscription and the test push.
RPCS.save_push_subscription = { ok: true, devices: 1 };
RPCS.remove_push_subscription = { ok: true, removed: 1 };
RPCS.send_test_push = { ok: true };
// Migration 5200: University POCs.
const college = (o) => ({ stage: 8, ownerName: 'Synthetic PR Owner', pocMemberId: null, pocName: null, isMine: false, nextStep: null, nextStepDue: null,
  lastContactOn: null, volunteersNeeded: null, preferredDays: null, drivesDone: 0, nextDriveAt: null, contacts: null, ...o });
RPCS.university_partners = [
  college({ partnerId: 'PTR-SYN1', name: 'Synthetic College of Arts', city: 'Delhi', pocMemberId: 'PK-MBR-SYNTH41', pocName: 'Synthetic University POC',
    drivesDone: 3, nextDriveAt: ISO(-24 * 5), volunteersNeeded: 12, preferredDays: 'Saturdays', lastContactOn: ISO(24 * 9),
    contacts: [{ name: 'Synthetic Coordinator', role: 'Placement cell', phone: '+91 00000 00000', email: 'coordinator@example.org' }] }),
  college({ partnerId: 'PTR-SYN2', name: 'Synthetic Institute of Technology', city: 'Pune', stage: 5, nextStep: 'Send the proposal', nextStepDue: '2026-12-15' })];
RPCS.university_poc_candidates = [{ memberId: 'PK-MBR-SYNTH41', name: 'Synthetic University POC' }, { memberId: 'PK-MBR-SYNTH42', name: 'Synthetic Second POC' }];
RPCS.set_university_poc = { ok: true, pocName: 'Synthetic Second POC' };
// Migration 5100: the volunteer journey.
const journeyRow = (o) => ({ departmentId: 'pr', signedIn: true, welcomedAt: null, drives: 0, firstDriveAt: null, lastDriveAt: null,
  heardFrom: null, broughtBy: null, broughtByName: null, friendsBrought: 0, nudge: null, ...o });
RPCS.volunteer_journey = [
  journeyRow({ memberId: 'PK-MBR-SYNTH31', name: 'Synthetic Quiet Volunteer', addedAt: ISO(24 * 25), welcomedAt: ISO(24 * 20), stage: 'welcomed', nudge: 'No drive yet, 2 weeks after the welcome' }),
  journeyRow({ memberId: 'PK-MBR-SYNTH32', name: 'Synthetic First Timer', addedAt: ISO(24 * 50), welcomedAt: ISO(24 * 48), drives: 1, firstDriveAt: ISO(24 * 10), lastDriveAt: ISO(24 * 10), stage: 'first_drive' }),
  journeyRow({ memberId: 'PK-MBR-SYNTH33', name: 'Synthetic Regular', addedAt: ISO(24 * 90), welcomedAt: ISO(24 * 88), drives: 5, firstDriveAt: ISO(24 * 80), lastDriveAt: ISO(24 * 6), stage: 'regular', heardFrom: 'university' }),
  journeyRow({ memberId: 'PK-MBR-SYNTH34', name: 'Synthetic Brand New', addedAt: ISO(20), signedIn: false, stage: 'added' })];
TABLES.push_subscriptions = [];
const KIPO_ENTRY = (over) => ({ id: 'K1', replacesId: null, status: 'draft', question: 'What should I bring to a drive?', also: 'kya lana hai', answer: 'Bring a synthetic bottle.', answerHi: 'एक बोतल लाएँ।', source: 'Synthetic guide', sourceUrl: null, starter: true, reviewOn: '2027-06-01', writtenBy: null, mine: false, approvedBy: null, helpful: 0, unhelpful: 0, state: null, ...over });
const LEARN_AT = '2026-12-20T05:30:00.123456+00:00';
const LEARN_DESK = (access) => {
  const v = (id, over = {}) => ({ versionId: 'LV-' + id, itemId: 'LI-' + id, kind: 'module', title: 'Synthetic module', topic: 'Reading', ageGroup: '5-7', goal: 'Each child reads one synthetic line.', bring: 'Two picture books', driveUrl: 'https://drive.google.com/file/d/synthetic', hindi: null,
    steps: [['Show', 5], ['Try', 10], ['Apply', 10], ['Share', 5]].map(([name, minutes]) => ({ name, minutes, text: 'Synthetic step text.' })), ...over });
  const open = (id, over) => ({ ...v(id, over), status: 'submitted', writtenAt: LEARN_AT, writtenBy: 'Synthetic Writer', mine: false, note: '', ownWords: true, ...over });
  const item = (id, over) => ({ itemId: 'LI-' + id, kind: 'module', retired: false, live: null, open: null, drives: 0, readers: 0, worked: { yes: 0, partly: 0, no: 0 }, hard: [], ...over });
  return { modules: access, instructions: access, items: [
    item('A', { open: open('A', { title: 'Synthetic waiting for approval' }) }),
    item('B', { live: { ...v('B', { title: 'Synthetic in use', ageGroup: null, hindi: { title: 'पढ़ना', goal: 'हर बच्चा पढ़े।', bring: '', steps: ['एक', 'दो', 'तीन', 'चार'] } }), writtenBy: 'Synthetic Writer', approvedBy: 'Synthetic Head', approvedAt: LEARN_AT }, drives: 3, readers: 1, worked: { yes: 4, partly: 1, no: 0 }, hard: ['Synthetic hard part, written by a volunteer.'] }),
    item('C', { open: open('C', { title: 'Synthetic sent back', status: 'returned', note: 'Synthetic note', mine: true }) }), item('D', { open: open('D', { title: 'Synthetic own', mine: true }) })
  ] };
};
const KIPO_DESK = (access) => ({ access, entries: [KIPO_ENTRY({}), KIPO_ENTRY({ id: 'K2', question: 'What if I can’t come?', writtenBy: 'Synthetic Writer' }), KIPO_ENTRY({ id: 'K3', question: 'How long is a drive?', writtenBy: 'Synthetic Me', mine: true }),
  KIPO_ENTRY({ id: 'K4', status: 'approved', question: 'How do I get a certificate?', also: 'certificate kab milega', answer: 'After 10 synthetic hours.', writtenBy: 'Synthetic Writer', approvedBy: 'Synthetic Head', helpful: 4, unhelpful: 1, state: 'due' })],
  questions: [{ id: 'Q1', question: 'Is there parking at the synthetic school?', askedOn: '2026-12-20' }], contacts: [{ id: 'C1', city: null, name: 'Emergency services', detail: 'Day or night', phone: '112', backup: false }, { id: 'C2', city: 'Pune', name: 'Synthetic Contact', detail: '', phone: '9000000001', backup: true }] });
const VOL_OVERVIEW = { access: 'manage', approved: 214, asking: 6, consentOpen: 3, active: 88, hours: 412.25, held: 19, coming: 2,
  regions: [{ region: 'Pune', held: 12, coming: 1, volunteers: 60 }, { region: 'Synthetic Thiruvananthapuram Rural', held: 7, coming: 1, volunteers: 28 }],
  next: [{ driveId: 'DRV-1', title: 'Reading circle with a rather long synthetic title', region: 'Pune', startsAt: ISO(-30), volunteers: 30, taken: 37, capacity: 40, waitlist: 0 }, { driveId: 'DRV-2', title: 'Maths games', region: 'Pune', startsAt: ISO(-60), volunteers: 12, taken: 12, capacity: null, waitlist: 0 }],
  rating: 4.4, ratings: 31, feedback: [{ title: 'Reading circle', on: ISO(80), rating: 4, wentWell: 'Great drive lead.', improve: 'We needed more books.' }] };
// No portal banner unless a scenario puts one up (portal-banner).
TABLES.portal_banners = [];
// The synthetic member has opened the portal from the Home Screen, so phone scenarios open
// straight into the portal; phone-setup-install empties this.
TABLES.app_installs = [{ member_id: 'PK-MBR-SYNTH01' }];

function fakeJwt() {
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  return `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: '00000000-0000-0000-0000-000000000001', exp: Math.floor(NOW / 1000) + 3600, role: 'authenticated' })}.sig`;
}
const SESSION = {
  access_token: fakeJwt(), refresh_token: 'synthetic', token_type: 'bearer', expires_in: 3600,
  expires_at: Math.floor(NOW / 1000) + 3600,
  user: { id: '00000000-0000-0000-0000-000000000001', email: 'founder@example.org', aud: 'authenticated', role: 'authenticated', app_metadata: { provider: 'google' }, user_metadata: {} }
};

// Runs in the page after SESSION is stored: its hourly pass has run out.
const EXPIRE = () => {
  const k = 'sb-uicheckmock-auth-token', s = JSON.parse(localStorage.getItem(k) ?? 'null');
  if (s) localStorage.setItem(k, JSON.stringify({ ...s, expires_at: Math.floor(Date.now() / 1000) - 60 }));
};

// roles: extra role rows for one scenario (e.g. a department head), on top of the Council member's.
// refuse: { rpcName: 'CODE' } makes those calls fail as the server would (e.g. RATE_LIMITED, migration 4101).
// A fake Supabase Realtime socket (Phoenix protocol, serializer 2.0.0: [join_ref, ref, topic, event, payload]).
// Every channel join is accepted with ids for its postgres_changes filters, and page.realtimeInsert(table, row)
// sends an INSERT to every channel listening to that table, as Realtime would after RLS.
async function fakeRealtime(page) {
  const joined = new Map();   // topic -> { joinRef, bindings: [{ id, event, schema, table, filter }] }
  let socket = null; let nextId = 1000;
  await page.routeWebSocket(/uicheckmock\.supabase\.co\/realtime\//, (ws) => {
    socket = ws;
    ws.onMessage((raw) => {
      let msg; try { msg = JSON.parse(String(raw)); } catch { return; }
      const [joinRef, ref, topic, event, payload] = msg;
      const reply = (response = {}) => ws.send(JSON.stringify([joinRef, ref, topic, 'phx_reply', { status: 'ok', response }]));
      if (event === 'phx_join') {
        const bindings = (payload?.config?.postgres_changes ?? []).map((b) => ({ ...b, id: nextId++ }));
        joined.set(topic, { joinRef, bindings });
        return reply({ postgres_changes: bindings });
      }
      if (event === 'phx_leave') joined.delete(topic);
      if (ref) reply();
    });
  });
  page.realtimeInsert = (table, record) => {
    for (const [topic, { joinRef, bindings }] of joined) {
      const ids = bindings.filter((b) => b.table === table && (b.event === '*' || b.event === 'INSERT')).map((b) => b.id);
      if (!ids.length || !socket) continue;
      socket.send(JSON.stringify([joinRef, null, topic, 'postgres_changes', { ids, data: {
        type: 'INSERT', schema: 'public', table, commit_timestamp: new Date().toISOString(), errors: null,
        columns: Object.keys(record).map((name) => ({ name, type: 'text' })), record } }]));
    }
  };
}

async function mockBackend(page, { member = true, empty = [], roles = [], departments = [], tables = {}, rpcs = {}, stall = [], refuse = {}, profile = PROFILE } = {}) {
  // The map's tiles: an empty vector world, so no scenario leaves the machine. UI_REAL_TILES=1
  // fetches the real ones, for screenshots to look at.
  // A made-up forecast: a storm at latitude 18.52, a calm day anywhere else.
  await page.route('https://api.open-meteo.com/**', (r) => { const q = new URL(r.request().url()).searchParams; (page.weatherAsked ??= []).push(q);
    return r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ hourly: q.get('latitude') === '18.52'
      ? { time: ['a', 'b', 'c'], temperature_2m: [33, 35, 36], apparent_temperature: [38, 42.4, 41], precipitation: [0, 9, 7.2], precipitation_probability: [20, 80, null], weather_code: [3, 95, 61] }
      : { time: ['a', 'b'], temperature_2m: [21, 24.4], apparent_temperature: [20, 24], precipitation: [0, 0], precipitation_probability: [5, 0], weather_code: [0, 0] } }) }); });
  if (!process.env.UI_REAL_TILES) await page.route('https://tiles.openfreemap.org/**', (route) => {
    const headers = { 'access-control-allow-origin': '*' };
    if (route.request().url().endsWith('/planet')) {
      return route.fulfill({ status: 200, contentType: 'application/json', headers,
        body: JSON.stringify({ tilejson: '3.0.0', tiles: ['https://tiles.openfreemap.org/planet/t/{z}/{x}/{y}.pbf'], minzoom: 0, maxzoom: 14 }) });
    }
    if (route.request().url().includes('/planet/t/')) page.tileRequests = (page.tileRequests ?? 0) + 1;
    return route.fulfill({ status: 200, contentType: 'application/x-protobuf', headers, body: '' });
  });
  await page.route('https://uicheckmock.supabase.co/**', async (route) => {
    const url = new URL(route.request().url());
    // A stalled call never answers, so the screen stays on its loading state.
    if (stall.some((n) => url.pathname.endsWith(`/rpc/${n}`))) return;
    // page.holdData: answers wait until it is cleared, so a page can be seen loading and then loaded.
    while (page.holdData) await new Promise((r) => setTimeout(r, 40));
    // page.mockOffline: the network is gone, as on a train (the offline scenarios set it).
    if (page.mockOffline) return route.abort('internetdisconnected');
    const json = (body, headers = {}) => route.fulfill({ status: 200, contentType: 'application/json', headers, body: JSON.stringify(body) });
    if (url.pathname.endsWith('/auth/v1/token')) {
      return page.refuseRefresh
        ? route.fulfill({ status: 400, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ code: 'refresh_token_not_found', message: 'Invalid Refresh Token' }) })
        : json({ ...SESSION, refresh_token: 'renewed' });
    }
    if (url.pathname.endsWith('/rpc/claim_invitation')) page.memberChecks = (page.memberChecks ?? 0) + 1;
    if (url.pathname.endsWith('/rpc/claim_invitation')) return json({ ok: true, linked: false });
    if (url.pathname.endsWith('/rpc/my_profile')) return json(member ? { ...profile, roles: [...profile.roles, ...roles], groups: groupsFor([...profile.roles, ...roles]), departments: [...profile.departments, ...departments] } : { ok: false, code: 'NOT_PROVISIONED' });
    if (url.pathname.endsWith('/rest/v1/role_groups')) {
      const g = (url.searchParams.get('group_code') ?? '').replace(/^eq\./, '');
      return json((ROLE_GROUPS[g] ?? []).slice().sort().map((role_code) => ({ group_code: g, role_code })));
    }
    if (url.pathname.endsWith('/rpc/mark_notification_read')) return json({ ok: true, updated: 1 });
    if (url.pathname.endsWith('/rpc/mark_all_notifications_read')) return json({ ok: true, updated: 2 });
    if (url.pathname.endsWith('/rest/v1/departments')) return json(tables.departments ?? DEPARTMENTS);
    if (url.pathname.endsWith('/rest/v1/notifications')) {
      if (route.request().method() === 'HEAD') return route.fulfill({ status: 200, headers: { 'content-range': '*/2' } });
      return json(NOTIFICATIONS, { 'content-range': `0-${NOTIFICATIONS.length - 1}/*` });
    }
    // Storage: a signed link for the card photo, then the photo itself (a synthetic square).
    if (url.pathname.startsWith('/storage/v1/object/sign/')) {
      if (route.request().method() === 'POST') {
        // Many at once (Messages avatars) or one (the card photo).
        const paths = route.request().postDataJSON()?.paths;
        if (Array.isArray(paths)) return json(paths.map((p) => ({ path: p, error: null, signedURL: '/object/sign/member-photos/' + p + '?token=synthetic' })));
        return json({ signedURL: url.pathname.replace('/storage/v1', '') + '?token=synthetic' });
      }
      return route.fulfill({ status: 200, contentType: 'image/svg+xml',
        body: '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" fill="#c46a3a"/></svg>' });
    }
    const rpcName = (url.pathname.match(/\/rpc\/([a-z_]+)$/) || [])[1];
    if (rpcName) {
      (page.rpcCalls ??= []).push({ name: rpcName, body: route.request().postDataJSON() });
      if (refuse[rpcName]) return route.fulfill({ status: 400, contentType: 'application/json',
        body: JSON.stringify({ code: 'P0001', message: refuse[rpcName], details: null, hint: null }) });
      const answer = rpcName in rpcs ? rpcs[rpcName] : rpcName in RPCS ? RPCS[rpcName] : { ok: true };
      // A function answer depends on the call (message_alert answers per message).
      return json(typeof answer === 'function' ? answer(route.request().postDataJSON()) : answer);
    }
    const table = (url.pathname.match(/\/rest\/v1\/([a-z_]+)$/) || [])[1];
    if (table && empty.includes(table)) return json([], { 'content-range': '*/0' });
    if (table && tables[table]) return json(tables[table], { 'content-range': '0-' + (tables[table].length - 1) + '/*' });
    if (table && TABLES[table]) return json(TABLES[table], { 'content-range': '0-' + (TABLES[table].length - 1) + '/*' });
    return json({});
  });
}

// --- measurements (run inside the page) -----------------------------------
const measure = () => {
  const parse = (c) => { const m = c.match(/rgba?\(([^)]+)\)/); if (!m) return null; const p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number); return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 }; };
  const lum = (c) => { const f = (x) => { x /= 255; return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4); }; return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b); };
  const bgOf = (el) => { const layers = []; let e = el; while (e) { const cs = getComputedStyle(e); const c = parse(cs.backgroundColor); if (cs.backgroundImage && cs.backgroundImage.includes('gradient')) { const g = cs.backgroundImage.match(/rgba?\([^)]+\)/); if (g) { const top = parse(g[0]); layers.push(top); if (top.a >= 1) break; } } if (c && c.a > 0) { layers.push(c); if (c.a >= 1) break; } e = e.parentElement; } let base = { r: 7, g: 23, b: 33 }; for (let i = layers.length - 1; i >= 0; i--) { const l = layers[i]; base = { r: l.r * l.a + base.r * (1 - l.a), g: l.g * l.a + base.g * (1 - l.a), b: l.b * l.a + base.b * (1 - l.a) }; } return base; };
  const hidden = (el) => el.closest('.visually-hidden') || el.closest('[aria-hidden="true"]');
  const textEls = [...document.querySelectorAll('body *')].filter((e) => !hidden(e) && e.getBoundingClientRect().width > 0 && [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim().length > 0));
  const problems = [];
  let minFont = 99;
  textEls.forEach((e) => {
    const cs = getComputedStyle(e); const size = parseFloat(cs.fontSize); minFont = Math.min(minFont, size);
    const label = e.textContent.trim().slice(0, 40);
    // The member portal keeps text at 14px or more (docs/CLEARER-PAGES.md); sign-in, the volunteer app and the donation page keep 12px.
    const least = document.querySelector('.shell') && !e.closest('svg, .msg-tile, .tabbar, .id-card, .member-card, .intro, [class^="pi-"]') ? 14 : 12;
    if (size < least) problems.push(`text ${size}px: "${label}"`);
    const fg = parse(cs.color); const bg = bgOf(e);
    const f = { r: fg.r * fg.a + bg.r * (1 - fg.a), g: fg.g * fg.a + bg.g * (1 - fg.a), b: fg.b * fg.a + bg.b * (1 - fg.a) };
    const ratio = (Math.max(lum(f), lum(bg)) + 0.05) / (Math.min(lum(f), lum(bg)) + 0.05);
    const large = size >= 24 || (size >= 18.66 && parseInt(cs.fontWeight, 10) >= 700);
    if (ratio < (large ? 3 : 4.5)) problems.push(`contrast ${ratio.toFixed(2)}: "${label}"`);
  });
  // Targets: 40px controls on a laptop (mouse), 44px on touch widths (DESIGN.md).
  const minTarget = window.innerWidth >= 900 ? 39.5 : 43.5;
  document.querySelectorAll('.btn, .nav-link, .tab').forEach((e) => {
    const r = e.getBoundingClientRect(); if (r.width > 0 && r.height < minTarget) problems.push(`target ${Math.round(r.height)}px: "${e.textContent.trim().slice(0, 30)}"`);
  });
  if (document.documentElement.scrollWidth > window.innerWidth + 1) problems.push('horizontal overflow');
  return { problems, textCount: textEls.length, minFont };
};

// Hands in tasks from Home and checks the coin, focus and words after each. The scenarios leave out
// drives: their dates are relative to now, so a drive tile would sort between the fixed-date tasks.
// Phone: two tiles from the well (the tray sits below them). Laptop: the gold lid twice (the tray
// is beside it), then a low tile whose hand-in leaves the tray out of sight, so the slip plays.
async function homeHandIn(page, problems, calm) {
  const phone = page.viewportSize().width < 600;
  const press = (loc) => (phone ? loc.tap({ timeout: 6000 }) : loc.click({ timeout: 6000 }));
  // Count what the coin puts on screen: the flying coin, the ghost of the source, the stand-in disc; and the slip.
  await page.evaluate(() => {
    window.__fx = { coin: 0, ghost: 0, disc: 0, slip: 0, said: 0 };
    // Each announcement adds a node to Home's live region.
    new MutationObserver((list) => list.forEach((m) => { window.__fx.said += m.addedNodes.length; }))
      .observe(document.querySelector('.home > [role="status"]'), { childList: true });
    new MutationObserver((list) => list.forEach((m) => m.addedNodes.forEach((n) => {
      if (!(n instanceof HTMLElement)) return;
      if (n.querySelector?.('.coin-token')) window.__fx.coin += 1;
      if (n.classList.contains('coin-ghost') && (n.classList.contains('tile') || n.classList.contains('box-focus'))) window.__fx.ghost += 1;
      if (n.classList.contains('coin-ghost') && n.querySelector('.disc')) window.__fx.disc += 1;
      if (n.classList.contains('fx-toast') || n.querySelector?.('.fx-slip')) window.__fx.slip += 1;
    }))).observe(document.body, { childList: true, subtree: true });
  });
  const fx = () => page.evaluate(() => ({ ...window.__fx, drops: window.__drops }));
  const handIn = async (from, title, next) => {
    if (from === 'lid') await page.evaluate(() => window.scrollTo(0, 0));
    await press(page.locator(from === 'lid' ? '.box-focus .btn-primary' : `.box-rest [data-flip="${from}"] a.tile`));
    const drawer = page.locator('dialog.task-drawer[open]');
    await drawer.locator('textarea').fill('A synthetic note on what was done.');
    if (!((await drawer.locator('h1').textContent()) ?? '').includes(title)) problems.push(`the drawer does not show "${title}"`);
    const said = await page.evaluate(() => window.__fx.said);
    await press(drawer.getByRole('button', { name: 'Submit for review' }));
    await page.waitForFunction(([t, n]) => window.__fx.said > n && document.querySelector('.home > [role="status"]')?.textContent?.includes(`Handed in: ${t}`), [title, said], { timeout: 6000 })
      .catch(() => problems.push(`the live region did not say "Handed in: ${title}"`));
    if (await page.locator('dialog.task-drawer[open]').count()) problems.push('the drawer is still open after the hand-in');
    const focused = await page.evaluate(() => { const a = document.activeElement;
      return a?.closest('[data-flip]')?.getAttribute('data-flip') ?? (a?.closest('.box-focus') && a.classList.contains('btn-primary') ? 'lid' : a?.className ?? ''); });
    if (focused !== next) problems.push(`after handing in "${title}", focus is on "${focused}", not ${next}`);
    if (await page.locator('.coin-ghost').count()) problems.push('the coin left its stand-ins behind');
    return fx();
  };
  const TITLE = { lid: 'Proofread the volunteer handbook', 'WA-1': 'Draft the December newsletter', 'WA-3': 'Write three captions for the book drive' };
  const [one, two] = phone ? ['WA-1', 'WA-3'] : ['lid', 'lid'];
  const first = await handIn(one, TITLE[one], phone ? 'WA-3' : 'lid');
  if (calm) {
    if (first.coin || first.ghost || first.drops) problems.push(`reduced motion still moved or sounded (${JSON.stringify(first)})`);
    if (!first.disc) problems.push('under reduced motion the disc did not fade in');
  } else {
    if (first.coin !== 1 || first.ghost !== 1) problems.push(`the coin did not fly once from where it was handed in (${JSON.stringify(first)})`);
    if (first.drops < 1) problems.push('the first coin made no sound');
  }
  if (first.slip) problems.push('the stamped slip played as well as the coin');
  // Every coin sits in the middle of its socket.
  const off = await page.evaluate(() => [...document.querySelectorAll('.home .socket > .disc')].map((d) => { const a = d.getBoundingClientRect(), b = d.parentElement.getBoundingClientRect();
    return Math.max(Math.abs(a.left + a.right - b.left - b.right), Math.abs(a.top + a.bottom - b.top - b.bottom)) / 2; }).filter((n) => n > 0.3));
  if (off.length) problems.push(`a coin is ${off[0]}px off the middle of its socket`);
  // A second hand-in within 8 seconds: it still lands, but quietly.
  // On a phone the list's socket may be scrolled away; the coin then lands on the My work tab.
  if (phone) await page.evaluate(() => { document.querySelector('.td-dish').style.display = 'none'; });
  const second = await handIn(two, TITLE[two], phone ? 'WA-1' : 'lid');
  if (!calm && second.coin !== 2) problems.push('the second coin did not fly');
  if (second.disc < first.disc + 1) problems.push('the second coin did not land in the tray');
  if (second.drops !== first.drops) problems.push('the second coin within 8 seconds made a sound');
  if (second.slip) problems.push('the stamped slip played on the second hand-in');
  let ids = phone ? 'WA-1,WA-3' : 'WA-4,WA-4';
  if (!phone) {
    // A low tile on a laptop: with the tray scrolled out of sight, the slip plays and no coin flies.
    // The tray sits beside the list, so move it away to stand for a window too short to show it.
    await page.evaluate(() => { document.body.style.paddingBottom = '100vh'; document.querySelector('.td-dish').style.display = 'none'; Object.assign(document.querySelector('.box-tray').style, { position: 'relative', top: '-4000px' }); document.querySelector('.box-rest [data-flip="WA-1"]')?.scrollIntoView({ block: 'start' }); });
    const third = await handIn('WA-1', TITLE['WA-1'], 'WA-3');
    if (third.coin !== second.coin || third.disc !== second.disc) problems.push('a coin played with the tray out of sight');
    if (!calm && third.slip < 1) problems.push('the slip did not play with the tray out of sight');
    ids += ',WA-1';
  }
  const sent = (page.rpcCalls ?? []).filter((c) => c.name === 'submit_my_work').map((c) => c.body?.p_assignment_id).join(',');
  if (sent !== ids) problems.push(`submit_my_work was called for "${sent}", expected "${ids}"`);
}

// The shell for one persona (Draft C, 9 Dec 2026). Laptop: All pages, the four links everyone has,
// Needs you from api.my_needs, then the persona's pins (minus pages already in Needs you); pinning a
// page in All pages adds it to the rail; the menu under your name keeps Sign out, Escape closes it and
// returns focus, and it stays open for axe. Phone: the floating tab bar, with All pages as a sheet.
async function shellNav(page, problems, pinned, tag) {
  if (page.viewportSize().width < 700) {
    const tabs = (await page.locator('.tabbar :is(a, button).tab').allTextContents()).map((t) => t.replace(/\d+|,|unread|waiting for you/g, '').trim());
    if (tabs.join('|') !== 'Today|My work|Messages|All pages') problems.push(`the tab bar reads ${tabs.join(', ')}`);
    if (!((await page.locator('.tabbar :is(a, button).tab[aria-current="page"]').textContent()) ?? '').trim().startsWith('Today')) problems.push('Today is not the current tab');
    if (!(await page.locator('.tabbar :is(a, button).tab[aria-current="page"] .badge').count())) problems.push('Today does not carry the Needs you count');
    const bar = await page.locator('.tabbar').boundingBox();
    const vw = page.viewportSize();
    if (!bar || bar.x < 9 || vw.width - (bar.x + bar.width) < 9 || vw.height - (bar.y + bar.height) < 9) problems.push('the tab bar does not float 10px off the edges');
    const pad = await page.evaluate(() => parseFloat(getComputedStyle(document.querySelector('.shell-body')).paddingBottom));
    if (bar && pad < bar.height + 10) problems.push(`the page is padded ${pad}px, so the tab bar covers the last tile`);
    if (!((await page.locator('.box-rest').textContent()) ?? '').includes('5 submissions to review')) problems.push('Today does not list what needs you');
    await page.locator('.tabbar button.tab').click(); await page.waitForTimeout(400);
    const sheet = page.locator('dialog.launcher[open]');
    if (!(await sheet.count())) { problems.push('All pages did not open'); return; }
    // A touch screen must not get the keyboard just for opening the sheet (owner, 12 Dec 2026).
    if (await page.evaluate(() => document.activeElement?.matches('.finder-field input'))) problems.push('opening All pages on a phone focuses the search box, which opens the keyboard ');
    if (!((await sheet.textContent()) ?? '').includes('Sign out')) problems.push('All pages has no Sign out on a phone');
    if (await page.locator('.sidebar').isVisible()) problems.push('the rail shows on a phone');
    // Closed again before axe: the modal backdrop dims Today behind it, which axe reads as low contrast.
    await page.keyboard.press('Escape'); await page.waitForTimeout(300);
    return;
  }
  if (!(await page.locator('.sidebar').isVisible())) problems.push('the rail does not show');
  if (await page.locator('header.topbar').isVisible()) problems.push('the phone top bar shows on a laptop');
  if (await page.locator('.tabbar').isVisible()) problems.push('the tab bar shows on a laptop');
  const labels = async (sel) => (await page.locator(sel).allTextContents()).map((t) => t.trim());
  const core = await labels('.rail-nav .glide-row:not(.glide-on) > ul:first-child .nav-label');
  if (core.join('|') !== 'Today|My work|Messages|Inbox') problems.push(`the rail reads ${core.join(', ')}`);
  const needs = await labels('a.need-link .nav-label');
  if (needs.join('|') !== 'Reviews|Leave|Drives') problems.push(`Needs you reads ${needs.join(', ')}`);
  const pins = await labels('[aria-labelledby="rail-pinned"] .nav-label');
  if (pins.join('|') !== pinned.join('|')) problems.push(`Pinned reads ${pins.join(', ')}, expected ${pinned.join(', ')}`);
  if (((await page.locator('.rail-link[aria-current="page"] .nav-label').textContent()) ?? '').trim() !== 'Today') problems.push('Today is not the current rail link');
  // All pages: Ctrl K opens it grouped; pinning Manual adds it to the rail.
  await page.keyboard.press('Control+k'); await page.waitForTimeout(150);
  const finder = page.getByRole('dialog', { name: /All pages/ });
  if (!(await finder.isVisible())) { problems.push('Ctrl K did not open All pages'); return; }
  if (!(await finder.locator('.finder-group').count())) problems.push('All pages is not grouped');
  await finder.getByRole('button', { name: 'Pin Manual to the rail' }).click(); await page.waitForTimeout(100);
  await page.keyboard.press('Escape'); await page.waitForTimeout(150);
  if (!(await labels('[aria-labelledby="rail-pinned"] .nav-label')).includes('Manual')) problems.push('pinning Manual did not add it to the rail');
  await page.screenshot({ path: join(OUT, `nav-${tag}-rail.png`) });
  const you = page.getByRole('button', { name: /^Your menu: / });
  await you.click(); await page.waitForTimeout(200);
  if (!((await page.locator('#menu-you').textContent()) ?? '').includes('Sign out')) problems.push('your menu has no Sign out');
  await page.keyboard.press('Escape'); await page.waitForTimeout(150);
  if (await page.locator('#menu-you').count()) problems.push('Escape did not close your menu');
  if (!(await you.evaluate((e) => e === document.activeElement))) problems.push('focus did not return to your menu button');
  await you.click(); await page.locator('#menu-you .menu-link', { hasText: 'My profile' }).click(); await page.waitForTimeout(500);
  if (!page.url().endsWith('/profile')) problems.push(`the menu link went to ${page.url()}`);
  if (!(await page.locator('.rail-foot .menu-button.is-current').count())) problems.push('your menu is not marked while on My profile');
  await you.click(); await page.waitForTimeout(200);   // left open, so axe checks the open menu
}

// Signed out: the landing (prototype A). Sign-in is one press away at the top the whole time, the
// tin's lid comes off with scroll, and the dot field draws behind it. Under reduced motion the lid
// fades instead of sliding and nothing keeps animating.
// The Lid off arrival after a Google sign-in (components/Arrival.tsx). The init script plants the
// flag signIn() leaves behind and records when the overlay appears and leaves, and what it showed.
function arrivalInit(age, skipAfter) {
  // A string, so Playwright runs it as written with the two values baked in.
  return `(() => {
    sessionStorage.setItem('pk-arrive', String(Date.now() - ${age}));
    window.__ar = { seen: false };
    new MutationObserver(() => {
      const el = document.querySelector('.ar');
      // A loading panel between sign-in and the arrival is the gap the hold (.ar-hold) closes.
      if (!window.__ar.seen && document.querySelector('.center-screen')) window.__arPanel = true;
      if (el && !window.__ar.seen) {
        window.__ar = { seen: true, t0: performance.now(), name: el.querySelector('.ar-sticker b')?.textContent ?? null, cells: el.querySelectorAll('.ar-cell').length };
        if (${skipAfter} >= 0) setTimeout(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: ' ' })), ${skipAfter});
      }
      if (el && el.classList.contains('is-calm')) window.__ar.calm = true;
      if (!el && window.__ar.seen && window.__ar.ms == null) window.__ar.ms = Math.round(performance.now() - window.__ar.t0);
    }).observe(document, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
  })();`;
}
async function arrivalCheck(page, problems, mode) {
  // On a slow machine the page can still be starting, with neither on screen yet. Never playing still fails below.
  if (mode !== 'stale') await page.waitForFunction(() => window.__ar?.seen, null, { timeout: 8000 }).catch(() => {});
  // The placeholder (.ar-pre) holds the ground while the arrival's code loads.
  await page.waitForFunction(() => !document.querySelector('.ar, .ar-pre'), null, { timeout: 8000 }).catch(() => problems.push('the arrival never left the screen'));
  const ar = await page.evaluate(() => window.__ar);
  const flagLeft = await page.evaluate(() => sessionStorage.getItem('pk-arrive'));
  if (flagLeft !== null) problems.push('the arrival flag was not cleared after use');
  if (mode !== 'stale' && await page.evaluate(() => window.__arPanel === true)) problems.push('a loading panel showed between sign-in and the arrival');
  if (mode === 'stale') { if (ar.seen) problems.push('the arrival played for a sign-in older than ten minutes'); return; }
  if (!ar.seen) { problems.push('the arrival did not play after sign-in'); return; }
  if (ar.name !== 'Synthetic') problems.push(`the arrival sticker shows "${ar.name}" instead of the member's first name`);
  if (mode === 'calm') {
    if (!ar.calm) problems.push('reduced motion still plays the tin');
    if (ar.ms > 800) problems.push(`the reduced-motion arrival took ${ar.ms} ms`);
  } else {
    if (ar.cells !== 4) problems.push(`the tray shows ${ar.cells} compartments, not 4`);
    if (mode === 'skip' && ar.ms > 900) problems.push(`a key press did not skip the arrival (${ar.ms} ms)`);
    if (mode === 'play' && (ar.ms < 1500 || ar.ms > 3500)) problems.push(`the arrival took ${ar.ms} ms, expected about 1.9 s`);
  }
  if (!(await page.locator('#welcome-heading').isVisible())) problems.push('Today is not showing after the arrival');
}

async function signInLanding(page, problems, calm) {
  if (!(await page.locator('.lp').count())) return problems.push('the signed-out landing did not show');
  if (await page.locator('.center-screen--sky, .scene').count()) problems.push('the old sky still shows');
  const top = page.locator('.lp-top').getByRole('button', { name: 'Sign in with Google' });
  if (!(await top.isVisible())) problems.push('the sign-in button is not visible in the top bar');
  if ((await page.getByRole('button', { name: 'Sign in with Google' }).count()) !== 2) problems.push('expected sign-in at the top and at the end');
  if (!(((await page.locator('h1').first().textContent()) ?? '').includes('in one box'))) problems.push('the landing headline is missing');
  if (!(await page.locator('canvas.lp-field').count())) problems.push('the dot field canvas is missing');
  if ((await page.locator('.lp-cell').first().getAttribute('tabindex')) !== '-1') problems.push('compartments take focus before the lid is off');
  // Scroll the hero to where the lid is off: the compartments become reachable, the top bar stays.
  await page.evaluate(() => { const h = document.querySelector('.lp-hero'); window.scrollTo(0, h.offsetTop + (h.offsetHeight - innerHeight) * 0.78); });
  await page.waitForTimeout(calm ? 500 : 300);
  if ((await page.locator('.lp-cell').first().getAttribute('tabindex')) !== '0') problems.push('compartments stay unreachable once the lid is off');
  const lid = await page.locator('.lp-lid').evaluate((e) => Number(getComputedStyle(e).opacity));
  if (lid > 0.05) problems.push(`the lid is still showing (opacity ${lid}) once scrolled open`);
  if (!(await top.isVisible())) problems.push('the top sign-in button scrolled away');
  if (calm) {
    const moving = await page.evaluate(() => document.getAnimations().filter((x) => x.playState === 'running' && x.effect?.target?.closest?.('.lp')).length);
    if (moving) problems.push(`${moving} animation(s) still run on the landing under reduced motion`);
  }
  await page.evaluate(() => window.scrollTo(0, 0)); await page.waitForTimeout(200);
}

// The loading screen: its title, three coins in the tray, moving (or only fading under reduced motion).
async function boxLoader(page, problems, calm) {
  const status = page.locator('.center-screen [role="status"]');
  if (((await status.locator('h1').textContent()) ?? '').trim() !== 'Connecting your workspace') problems.push('the loading title is missing');
  if ((await status.locator('.box-loader .bl-socket i').count()) !== 3) problems.push('the tray does not hold three coins');
  if (await page.locator('.spinner').count()) problems.push('the old spinner still shows');
  const names = await page.evaluate(() => [...new Set(document.getAnimations().filter((a) => a.effect?.target?.closest?.('.box-loader')).map((a) => a.animationName))]);
  const want = calm ? 'bl-fade' : 'bl-coin';
  if (names.length !== 1 || names[0] !== want) problems.push(`the coins run ${JSON.stringify(names)}, expected ${want}`);
}

// --- scenarios --------------------------------------------------------------
// Fundraising: synthetic donors, as the api.* functions return them.
const FR_MEMBER = { ...PROFILE, member: { ...PROFILE.member, memberType: 'regular_member', tier: 'tier_3' }, roles: [{ roleCode: 'regular_member', departmentId: null }], departments: ['pr_outreach'], capabilities: [] };
const FUNDRAISING = (level) => {
  const row = (o) => ({ kind: 'person', city: 'Pune', source: 'event', name_private: false, can_open: true, owner_member_id: 'PK-MBR-SYNTH01', owner_name: 'Synthetic Council Member',
    is_mine: true, next_step: null, next_step_due: null, overdue: false, last_contact_on: null, created_at: ISO(200), ...o });
  const asha = row({ donor_id: 'DNR-1', name: 'Synthetic Asha', next_step: 'Send the leaflet', next_step_due: DAY_(2), overdue: true, last_contact_on: DAY_(9) });
  return {
    fundraising_me: { level, canAdd: true, manages: level === 'lead' ? ['fundraising', 'pr_outreach'] : [], live: false },
    donor_board: [asha, row({ donor_id: 'DNR-2', name: 'Private donor', can_open: false, name_private: true, city: null, source: null, is_mine: false, owner_name: 'Synthetic Manager', owner_member_id: 'PK-MBR-SYNTH07' }),
      row({ donor_id: 'DNR-3', name: 'Synthetic Books Company With Quite A Long Registered Name Limited', kind: 'organisation', owner_member_id: null, owner_name: null, is_mine: false })],
    donor_detail: { donor: { ...asha, partner_id: null, partner_name: null, can_edit: true, can_reveal: true, can_lead: level === 'lead' }, has: { email: true, phone: true, address: false },
      updates: { agreed: true, how: 'in_person', at: ISO(300) }, merged: [{ donor_id: 'DNR-8', name: 'Synthetic A. Asha' }],
      interactions: [{ interaction_id: 'DNI-1', kind: 'call', happened_on: DAY_(9), summary: 'Asked about the library corner', by: 'Synthetic Manager' }],
      enquiries: [], events: [{ kind: 'added', note: null, by: 'Synthetic Council Member', at: ISO(400) }], opened: level === 'lead' ? [{ by: 'Synthetic Manager', at: ISO(50) }] : null },
    donor_contact: { email: 'asha@example.org', phone: '+91 00000 00011', address: null, others: [] },
    donor_duplicates: [{ donor_id: 'DNR-1', name: 'Synthetic Asha', city: 'Pune', owner_name: 'Synthetic Council Member', matched: 'name' }],
    donor_owners: [{ member_id: 'PK-MBR-SYNTH01', display_name: 'Synthetic Council Member' }, { member_id: 'PK-MBR-SYNTH07', display_name: 'Synthetic Manager' }],
    donor_enquiry_board: [{ enquiry_id: 'ENQ-1', topic: 'books', name: 'Synthetic Visitor', message: 'I have a box of picture books in good condition. Where can I bring them?', has_email: true, has_phone: false,
      owner_member_id: null, owner_name: null, is_mine: false, can_reveal: true, due_on: DAY_(1), overdue: true, status: 'open', outcome: null, donor_id: null, created_at: ISO(90) }],
    fundraising_people: [{ member_id: 'PK-MBR-SYNTH01', display_name: 'Synthetic Council Member', reason: 'lead', department_id: null, added_by: null, can_remove: false },
      { member_id: 'PK-MBR-SYNTH07', display_name: 'Synthetic Manager', reason: 'named', department_id: 'pr_outreach', added_by: 'Synthetic Council Member', can_remove: level === 'lead' }],
    money_board: {
      me: { officer: level === 'lead', hasCode: true, canRecord: level === 'lead', canName: level === 'lead', canPropose: level === 'lead', canApprove: level === 'lead', amounts: level === 'lead' ? 'exact' : 'band' },
      totals: { confirmed: 150000, waiting: 1, unmatched: 1 },
      gifts: [{ gift_id: 'GFT-1', donor_id: 'DNR-1', donor: 'Synthetic Asha', amount: '₹1500', received_on: DAY_(2), method: 'bank', purpose: 'library', status: 'waiting', reason: null, recorded_by: 'Synthetic Manager', decided_by: null, can_confirm: level === 'lead', receipt: null },
        { gift_id: 'GFT-2', donor_id: 'DNR-1', donor: 'Synthetic Asha', amount: '₹500', received_on: DAY_(8), method: 'cash', purpose: 'books', status: 'confirmed', reason: null, recorded_by: 'Synthetic Manager', decided_by: 'Synthetic Council Member', can_confirm: false,
          receipt: { number: 'PRACTICE-0001', wording: 'PRACTICE RECEIPT. No money was received.', cancelled: false } }],
      pledges: [{ pledge_id: 'PLG-1', donor_id: 'DNR-1', donor: 'Synthetic Asha', amount: '₹700', purpose: 'books', created_at: ISO(30) }],
      entries: [{ entry_id: 'BNK-1', happened_on: DAY_(1), amount: '₹700', reference: '0000ABCD1234', note: 'PLG-1', status: 'unmatched', suggested: 'PLG-1' }],
      details: [{ detail_id: 'PAY-1', upi_id: 'trust@example', payee_name: 'Practice Trust', account_number: '000012345', ifsc: 'ABCD0123456', status: 'proposed', proposed_by: 'Synthetic Manager', decided_by: null, can_decide: level === 'lead' }],
      officers: [{ member_id: 'PK-MBR-SYNTH07', name: 'Synthetic Manager' }], candidates: level === 'lead' ? [{ member_id: 'PK-MBR-SYNTH08', name: 'Synthetic Volunteer' }] : [] },
    load_bank_entries: { ok: true, added: 1, alreadyThere: 0 }, match_bank_entry: { ok: true }, confirm_gift: { ok: true }, record_pledge: { ok: true },
    fundraising_candidates: [{ member_id: 'PK-MBR-SYNTH08', display_name: 'Synthetic Volunteer' }],
    log_donor_interaction: { ok: true }, add_donor: { ok: true, donorId: 'DNR-1' }, assign_donor_enquiry: { ok: true }, add_fundraising_person: { ok: true }, partner_board: []
  };
};
// One task in three parts; WA-1 (the signed-in member's own) is the second.
const SPLIT_SAMPLE = { splitRef: 'SP-SYN1', title: 'Annual magazine', description: 'One magazine for our supporters, made by three people.', due: SHIFT('2026-12-20'), state: 'open', parts: [
  { assignmentId: 'WA-901', part: 1, title: 'Write the articles', memberId: 'PK-MBR-SYNTH61', who: 'Synthetic Volunteer A', status: 'approved', due: SHIFT('2026-12-10') },
  { assignmentId: 'WA-1', part: 2, title: 'Draft the December newsletter pages', memberId: 'PK-MBR-SYNTH01', who: 'Synthetic Council Member', status: 'changes_requested', due: SHIFT('2026-12-12') },
  { assignmentId: 'WA-903', part: 3, title: 'Design the cover and the page layouts', memberId: 'PK-MBR-SYNTH62', who: 'Synthetic Volunteer B', status: 'submitted', due: null }] };

const scenarios = [
  // Signed out: the landing, in full motion and under reduced motion.
  { name: 'sign-in', path: '/', session: false, act: (page, problems) => signInLanding(page, problems, false) },
  { name: 'sign-in-calm', path: '/', session: false, calm: true, act: (page, problems) => signInLanding(page, problems, true) },
  // The loading screen while the membership check is still out: the coin tray plays under its title.
  // Moving between pages (owner, 31 Dec 2026): the bar of related pages never moves or vanishes, each
  // page's loading shape has its real title in its real place, and a page seen before opens at once.
  // Glide: the marker of each bar can be dragged and flicked, a quick tap after a drag still counts, and the
  // marker always rests on the page that is open. The copy it is made of is hidden from screen readers.
  { name: 'glide', path: '/work', session: true, roles: ['managing_trustee'], wait: 900, act: async (page, problems) => {
    let shot = 0;
    const wide = page.viewportSize().width >= 1100, phone = page.viewportSize().width < 700, at = () => new URL(page.url()).pathname;
    const mid = async (l) => { await l.scrollIntoViewIfNeeded(); const b = await l.boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2]; };
    const drag = async (from, to) => { const a = await mid(from), b = await mid(to); await page.mouse.move(...a); await page.mouse.down(); for (let i = 1; i <= 12; i++) { await page.mouse.move(a[0] + (b[0] - a[0]) * i / 12, a[1] + (b[1] - a[1]) * i / 12); await page.waitForTimeout(14); if (i === 5 && process.env.UI_GLIDE_SHOTS) await page.screenshot({ path: `${process.env.UI_GLIDE_SHOTS}-${page.viewportSize().width}-${++shot}.png` }); } await page.waitForTimeout(110); await page.mouse.up(); };
    const rests = async (sel, label) => { await page.waitForTimeout(900); const r = await page.evaluate((s) => {
      const nav = document.querySelector(s), on = nav.querySelector('.glide-on'), b = on.getBoundingClientRect(), m = on.style.clipPath.match(/inset\((.*?) round/)?.[1].split(' ').map(parseFloat);
      const cur = nav.querySelector(':is(a, button)[aria-current="page"]'); if (!m || !cur) return null; const c = cur.getBoundingClientRect(); const [t, rr = t, bb = t, l = rr] = m;
      return { dx: Math.abs((b.left + l + b.right - rr) / 2 - (c.left + c.right) / 2), dy: Math.abs((b.top + t + b.bottom - bb) / 2 - (c.top + c.bottom) / 2), o: +on.style.opacity }; }, sel);
      if (!r || r.dx > 2 || r.dy > 2 || r.o < 1) problems.push(`${label}: the marker does not rest on the open page (${JSON.stringify(r)})`); };
    const want = async (path, label) => { await page.waitForTimeout(250); if (at() !== path) problems.push(`${label} opened ${at()}, expected ${path}`); };
    if (await page.locator('.glide-over:not([inert]), .glide-over a, .glide-over button, .glide-over [id]').count()) problems.push('the marker copy can be reached by keyboard or screen reader');
    if (!phone) {
      const rail = (t) => page.locator('.rail-nav a', { hasText: t }).first();
      await rests('.rail-nav', 'the menu');
      await drag(rail('My work'), rail('Messages')); await want('/messages', 'dragging the menu marker to Messages'); await rests('.rail-nav', 'the menu after a drag');
      await rail('My work').click(); await want('/work', 'a tap in the menu'); await rests('.rail-nav', 'the menu after a tap');
    }
    if (wide) {
      const tab = (t) => page.locator('.section-tabs a', { hasText: t }).first();
      if (await page.evaluate(() => { const n = document.querySelector('.section-tabs'); return n.scrollWidth > n.clientWidth + 1; })) problems.push('the bar of related pages is cut off');
      await drag(tab('My work'), tab('Work library')); await want('/library', 'dragging the bar to Work library');
      await tab('Board').click(); await want('/workspace', 'a quick tap after a drag'); await rests('.section-tabs', 'the bar');
      await tab('Requests').focus(); await page.keyboard.press('Enter'); await want('/requests', 'Enter on a tab'); await rests('.section-tabs', 'the bar after Enter');
      await drag(tab('Requests'), tab('Requests')); await want('/requests', 'picking the marker up and putting it back');
      await page.evaluate(() => { history.pushState({}, '', '/members'); dispatchEvent(new PopStateEvent('popstate')); }); await page.waitForTimeout(900);
      const cut = await page.evaluate(() => { const n = document.querySelector('.section-tabs'), b = n.getBoundingClientRect(), l = [...n.querySelectorAll('a')].at(-1).getBoundingClientRect(); return { n: n.querySelectorAll('a').length, over: Math.round(l.right - b.right) }; });
      if (cut.over > 0) problems.push(`the last of ${cut.n} related pages sticks ${cut.over}px out of the bar`);
      await rests('.section-tabs', 'the longest bar');
    }
    if (phone) {
      const tab = (i) => page.locator('.tabbar :is(a, button).tab').nth(i);
      await rests('.tabbar', 'the tab bar');
      await drag(tab(1), tab(2)); await want('/messages', 'dragging the tab bar to Messages'); await rests('.tabbar', 'the tab bar after a drag');
      await tab(0).click(); await want('/', 'a quick tap after a drag'); await rests('.tabbar', 'the tab bar after a tap');
      await drag(tab(0), tab(3)); await page.waitForTimeout(500);
      if (!(await page.locator('dialog.launcher[open]').count())) problems.push('dragging to All pages did not open it');
      await page.keyboard.press('Escape'); await rests('.tabbar', 'the tab bar after closing All pages');
    }
  } },
  { name: 'steady-pages', path: '/', session: true, roles: ['managing_trustee'], wait: 1500, act: async (page, problems) => {
    const shots = process.env.UI_STEADY_SHOTS, wide = page.viewportSize().width >= 1100, w = page.viewportSize().width;
    const go = (to) => page.evaluate((x) => { history.pushState({}, '', x); dispatchEvent(new PopStateEvent('popstate')); }, to);
    const look = () => page.evaluate(() => {
      const box = (el) => { const b = el?.getBoundingClientRect(); return b && b.width ? { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width) } : null; };
      const h1 = document.querySelector('.main h1:not(.visually-hidden)'), head = h1?.closest('.page-header');
      const next = document.querySelector('.sk-body > *') ?? [...(head?.parentElement?.children ?? [])].find((el) => el !== head && !el.matches('dialog, .visually-hidden') && el.getBoundingClientRect().height > 12);
      return { bar: box(document.querySelector('.section-tabs')), on: document.querySelector('.section-tabs [aria-current="page"], .section-tabs .is-current')?.textContent.trim() ?? null,
        h1: h1?.textContent.trim() ?? null, at: box(h1), next: box(next), sk: document.querySelectorAll('.main .sk').length, skTitle: !!document.querySelector('.sk-title'), scrollX: document.documentElement.scrollWidth > innerWidth };
    });
    const pages = ['/', '/work', '/workspace', '/submissions', '/library', '/requests', '/campaigns', '/messages', '/schedule', '/meetings', '/drives', '/places', '/volunteering', '/volunteers', '/conduct',
      '/members', '/team', '/leaves', '/onboarding', '/kpis', '/internships', '/applicants', '/pulse', '/partners', '/fundraising', '/calendar', '/insights', '/press', '/blog', '/dashboard', '/council', '/reports', '/issues',
      '/workflows', '/records', '/administration', '/profile', '/handbook', '/complaints', '/manual', '/inbox'];
    let bar = null;
    await page.goto(new URL('/focus', page.url()).href); await page.waitForTimeout(1200);
    for (const to of pages) {
      page.holdData = true;
      await go(to); await page.waitForTimeout(500);
      const wait = await look();
      if (shots) await page.screenshot({ path: join(shots, (to.slice(1) || 'home') + '-' + w + '-a.png') });
      page.holdData = false;
      await page.waitForFunction(() => !document.querySelector('.main .sk'), null, { timeout: 5000 }).catch(() => problems.push(to + ': still loading after its data came'));
      await page.waitForTimeout(250);
      const done = await look();
      if (shots) await page.screenshot({ path: join(shots, (to.slice(1) || 'home') + '-' + w + '-b.png') });
      if (process.env.UI_STEADY_LOG) console.log(to, JSON.stringify(wait), JSON.stringify(done));
      if (wide && to !== '/inbox' && to !== '/') for (const [when, s] of [['loading', wait], ['loaded', done]]) {
        if (!s.bar) { problems.push(`${to}: no bar of related pages while ${when}`); continue; }
        bar ??= s.bar;
        if (s.bar.x !== bar.x || s.bar.y !== bar.y) problems.push(`${to}: the bar moved to ${s.bar.x},${s.bar.y} from ${bar.x},${bar.y} (${when})`);
        if (!s.on) problems.push(`${to}: the bar marks no page (${when})`);
      }
      if (wait.sk && wait.h1 && done.h1 && wait.h1 !== done.h1) problems.push(`${to}: titled "${wait.h1}" while loading, then "${done.h1}"`);
      if (wait.sk && wait.at && done.at && Math.abs(wait.at.y - done.at.y) > 1) problems.push(`${to}: the title moved ${done.at.y - wait.at.y}px when the page loaded`);
      if (wait.scrollX) problems.push(`${to}: the loading shape is wider than the screen`);
    }
    page.holdData = true;
    for (const to of ['/members', '/work', '/leaves']) {
      await go(to); await page.waitForTimeout(350);
      const s = await look();
      if (s.sk) problems.push(`${to}: opened a second time, it shows a loading shape again`);
    }
    page.holdData = false; await page.waitForTimeout(300);
  } },
  { name: 'loading', path: '/', session: true, stall: ['my_profile'], act: (page, problems) => boxLoader(page, problems, false) },
  { name: 'loading-calm', path: '/', session: true, stall: ['my_profile'], calm: true, act: (page, problems) => boxLoader(page, problems, true) },
  { name: 'not-member', path: '/', session: true, member: false },
  // A volunteer who opens the members' address is sent to their own.
  { name: 'volunteer-elsewhere', path: '/', session: true, member: false, rpcs: { my_volunteer: { ok: true, signupOpen: true, consentDays: 7, volunteer: null } }, act: async (page, problems) => {
    if (await page.getByRole('link', { name: 'Open the volunteer page' }).getAttribute('href') !== 'https://volunteer.projectkitab.org') problems.push('no link to the volunteer page');
  } },
  // Programs and Education heads get the numbers, never the list of people.
  { name: 'volunteers-totals', path: '/volunteers?view=waiting', session: true, wait: 1200, profile: PERSONAS.head,
    tables: { departments: [{ department_id: 'content_writing', name: 'Content Writing', division_id: 'programs_education', status: 'active' }] },
    rpcs: { volunteer_overview: { ...VOL_OVERVIEW, access: 'totals' } }, act: async (page, problems) => {
      await page.getByText('Who is going on drives').waitFor({ timeout: 4000 }).catch(() => problems.push('no overview'));
      if ((page.rpcCalls ?? []).some((c) => c.name === 'volunteer_directory')) problems.push('the list of people was asked for');
  } },
  { name: 'volunteers-learn', path: '/volunteers?view=learn', session: true, wait: 1200, rpcs: { volunteer_directory: { access: 'manage', signupOpen: false, canSwitch: true, openReports: 0, volunteers: [] }, learn_desk: LEARN_DESK('approve'), learn_decide: { ok: true }, learn_retire: { ok: true }, learn_save: { ok: true } },
    act: async (page, problems) => {
      const b = (n) => page.getByRole('button', { name: n, exact: true });
      const calls = (n) => (page.rpcCalls ?? []).filter((c) => c.name === n).map((c) => c.body);
      if (await b('Approve').count() !== 1) problems.push('only the module somebody else wrote can be approved');
      await page.screenshot({ path: join(OUT, `volunteers-learn-list-${page.viewportSize().width}.png`), fullPage: true });
      await b('Send back').click(); await page.getByLabel('What needs to change?').fill('Synthetic reason'); await b('Send it back').click(); await page.waitForTimeout(400);
      if (calls('learn_decide')[0]?.p_decision !== 'return' || calls('learn_decide')[0]?.p_note !== 'Synthetic reason') problems.push('sent back ' + JSON.stringify(calls('learn_decide')));
      await b('Approve').click(); await page.waitForTimeout(400);
      if (calls('learn_decide')[1]?.p_version_id !== 'LV-A' || calls('learn_decide')[1]?.p_written_at !== LEARN_AT) problems.push('approve sent ' + JSON.stringify(calls('learn_decide')[1]));
      await b('Stop using it').click(); await b('Yes, stop using it').click(); await page.waitForTimeout(400);
      if (calls('learn_retire')[0]?.p_retired !== true) problems.push('retire was not sent');
      await b('Write a module').click(); const f = page.getByRole('form', { name: 'Module' });
      if (!(await b('Send for approval').isDisabled())) problems.push('it can be sent without the confirmation');
      await f.getByLabel('Title', { exact: true }).fill('Synthetic module'); await f.getByLabel('Topic').fill('Reading'); await f.getByLabel('Goal').fill('Children read one line.');
      for (const t of await f.getByLabel('What to do').all()) await t.fill('Synthetic step.');
      await f.getByLabel('Google Drive link', { exact: false }).fill('https://example.org/x'); await f.getByLabel('Our team wrote this', { exact: false }).check(); await b('Send for approval').click(); await page.waitForTimeout(300);
      if (calls('learn_save').length) problems.push('a link outside Google Drive was sent');
      await f.getByLabel('Google Drive link', { exact: false }).fill('https://drive.google.com/file/d/x'); await b('Send for approval').click(); await page.waitForTimeout(400);
      const c = calls('learn_save')[0];
      if (c?.p_submit !== true || c.p_kind !== 'module' || c.p_content.steps.length !== 4 || c.p_content.hindi !== null) problems.push('saved ' + JSON.stringify(c));
      await b('Instructions').click(); await b('Write instructions').click(); await b('Add a step').click(); await page.getByLabel('Add it in Hindi too').check();
    } },
  // Curriculum Development members who head nothing: Learn only, and never the volunteers.
  { name: 'volunteers-learn-writer', path: '/volunteers', session: true, wait: 1200, profile: { ...PERSONAS.volunteer, departments: ['curriculum_development'] }, rpcs: { learn_desk: { ...LEARN_DESK('write'), instructions: null } }, act: async (page, problems) => {
    await page.getByRole('button', { name: 'Write a module' }).waitFor({ timeout: 4000 }).catch(() => problems.push('a writer cannot write'));
    if (await page.getByRole('button', { name: /^(Approve|Send back|Stop using it|Overview|Waiting)/ }).count()) problems.push('a writer gets more than writing');
    if ((page.rpcCalls ?? []).some((c) => /volunteer_directory|volunteer_overview/.test(c.name))) problems.push('volunteer data was asked for');
  } },
  { name: 'drive-desk-module', path: '/drives?drive=DRV-1', session: true, wait: 1500, rpcs: { drive_learn: { canChoose: true, module: LEARN_DESK('see').items[1].live, choices: [{ itemId: 'LI-B', title: 'Synthetic in use', topic: 'Reading', ageGroup: null }, { itemId: 'LI-C', title: 'Synthetic counting with a rather long title', topic: 'Numbers', ageGroup: '8-10' }], readers: [{ name: 'Synthetic Volunteer', read: false }, { name: 'Synthetic Reader', read: true }] }, set_drive_module: { ok: true } }, act: async (page, problems) => {
    await page.getByText('1 of 2 people have read it').click(); await page.getByText('Not yet', { exact: true }).waitFor({ timeout: 3000 }).catch(() => problems.push('who has read it is not shown'));
    await page.getByLabel('Change the module').selectOption('LI-C'); await page.getByRole('button', { name: 'Use this module' }).click(); await page.waitForTimeout(400);
    const c = (page.rpcCalls ?? []).find((x) => x.name === 'set_drive_module')?.body;
    if (c?.p_item_id !== 'LI-C' || c.p_drive_id !== 'DRV-1') problems.push('module sent ' + JSON.stringify(c));
    await page.locator('.drive-step', { hasText: 'Brief everyone' }).screenshot({ path: join(OUT, `drive-desk-module-step-${page.viewportSize().width}.png`) });
  } },
  { name: 'volunteers-kipo', path: '/volunteers?view=kipo', session: true, wait: 1200, rpcs: { volunteer_directory: { access: 'manage', signupOpen: false, canSwitch: true, openReports: 0, volunteers: [] }, kipo_desk: KIPO_DESK('manage'), kipo_save_entry: { ok: true, id: 'K1' }, kipo_decide_entry: { ok: true }, kipo_save_contact: { ok: true }, kipo_close_question: { ok: true } },
    act: async (page, problems) => {
      const b = (n) => page.getByRole('button', { name: n, exact: true });
      const calls = (n) => (page.rpcCalls ?? []).filter((c) => c.name === n).map((c) => c.body);
      if (await b('Approve').count() !== 1) problems.push('only the draft somebody else checked can be approved');
      await b('Approve').click(); await page.waitForTimeout(500);
      if (JSON.stringify(calls('kipo_decide_entry')) !== '[{"p_entry_id":"K2","p_decision":"approve"}]') problems.push('approve sent ' + JSON.stringify(calls('kipo_decide_entry')));
      await page.getByLabel('Try a question').fill('certificate kab milega'); await b('Ask Kipo').click();
      await page.getByRole('status').getByText('After 10 synthetic hours.').waitFor({ timeout: 3000 }).catch(() => problems.push('trying a question shows no answer'));
      await b('Check and save').click(); await page.getByLabel('Answer', { exact: false }).first().waitFor(); await b('Save for approval').click(); await page.waitForTimeout(500);
      if (calls('kipo_save_entry')[0]?.p_entry_id !== 'K1') problems.push('save sent ' + JSON.stringify(calls('kipo_save_entry')));
      await b('Questions sent in (1)').click(); await page.getByText('Is there parking', { exact: false }).waitFor({ timeout: 3000 });
      await b('Who to call (2)').click(); await b('Add a contact').click();
      await page.getByLabel('Name').fill('Synthetic Person'); await page.getByLabel('Phone number').fill('90000 00003'); await b('Save contact').click(); await page.waitForTimeout(500);
      if (calls('kipo_save_contact')[0]?.p_name !== 'Synthetic Person') problems.push('contact sent ' + JSON.stringify(calls('kipo_save_contact')));
    } },
  { name: 'volunteers-kipo-totals', path: '/volunteers?view=kipo', session: true, wait: 1200, profile: PERSONAS.head, tables: { departments: [{ department_id: 'content_writing', name: 'Content Writing', division_id: 'programs_education', status: 'active' }] }, rpcs: { kipo_desk: { ...KIPO_DESK('totals'), questions: null, contacts: null } },
    act: async (page, problems) => { if (await page.getByRole('button', { name: /^(Approve|Delete|Who to call|Questions sent)/ }).count()) problems.push('Programs and Education heads get more than writing drafts'); if (!(await page.getByRole('button', { name: 'Write an answer' }).count())) problems.push('they cannot write a draft'); } },
  { name: 'volunteers-overview', path: '/volunteers', session: true, wait: 1200, rpcs: { volunteer_directory: { access: 'manage', signupOpen: false, canSwitch: true, openReports: 1, volunteers: [] }, volunteer_overview: VOL_OVERVIEW, set_volunteer_signup: { ok: true } }, act: async (page, problems) => {
    for (const t of ['214', '37 of 40', '12, no limit', '4.4 out of 5', 'Pune']) if (!(await page.getByText(t).count())) problems.push(`"${t}" is not shown`);
    await page.getByRole('button', { name: 'Open sign-up' }).click();
    if ((page.rpcCalls ?? []).some((c) => c.name === 'set_volunteer_signup')) problems.push('sign-up opened without asking');
    await page.getByRole('button', { name: 'Yes, open it to everyone' }).click(); await page.waitForTimeout(400);
    if ((page.rpcCalls ?? []).filter((c) => c.name === 'set_volunteer_signup').pop()?.body.p_open !== true) problems.push('sign-up was not opened');
  } },
  { name: 'volunteers-hours', path: '/volunteers?view=hours', session: true, wait: 1200, rpcs: { volunteer_directory: { access: 'manage', signupOpen: true, canSwitch: true, openReports: 1, volunteers: [] }, answer_hours_report: { ok: true }, volunteer_hours_reports: [
    { reportId: 'VHR-SYN1', name: 'Synthetic Volunteer With A Rather Long Name', title: 'Reading circle', startsAt: ISO(50), endsAt: ISO(48), arrivedAt: null, leftAt: null, message: 'I was there from the start and helped the second group.', hoursBefore: 0, status: 'open', hoursAfter: null, reply: null, askedAt: ISO(20), decidedBy: null },
    { reportId: 'VHR-SYN2', name: 'Synthetic Adult', title: 'Maths games', startsAt: ISO(150), endsAt: ISO(148), arrivedAt: ISO(150), leftAt: ISO(149), message: 'I stayed until the end.', hoursBefore: 1, status: 'changed', hoursAfter: 2, reply: 'Your lead confirmed it.', askedAt: ISO(100), decidedBy: 'Synthetic Head' }] }, act: async (page, problems) => {
    await page.getByRole('button', { name: 'Correct the hours' }).click();
    if (await page.getByLabel('Correct hours').inputValue() !== '2') problems.push('the drive length is not offered');
    await page.getByLabel('Correct hours').fill('1.75');
    await page.screenshot({ path: join(OUT, 'volunteers-hours-form-' + page.viewportSize().width + '.png') });
    await page.getByRole('button', { name: 'Save the hours' }).click(); await page.waitForTimeout(400);
    const b = (page.rpcCalls ?? []).filter((c) => c.name === 'answer_hours_report').pop()?.body;
    if (b?.p_hours !== 1.75 || b?.p_report_id !== 'VHR-SYN1') problems.push('the answer sent ' + JSON.stringify(b));
  } },
  { name: 'volunteers', path: '/volunteers?view=waiting', session: true, wait: 1200, rpcs: {
    volunteer_directory: { access: 'manage', signupOpen: false, canSwitch: true, openReports: 0, volunteers: [
      { volunteerId: 'VOL-SYN1', name: 'Synthetic Volunteer With A Rather Long Name', city: 'Pune', area: 'Kothrud', heard: 'friend', status: 'waiting', under18: true, consent: 'needed', consentDueOn: null, askedAt: ISO(100), decidedBy: null, decidedAt: null, reason: null },
      { volunteerId: 'VOL-SYN2', name: 'Synthetic Adult', city: 'Pune', area: 'Aundh', heard: 'social', status: 'waiting', under18: false, consent: 'not_needed', consentDueOn: null, askedAt: ISO(1), decidedBy: null, decidedAt: null, reason: null }] },
    volunteer_contact: { email: 'synthetic.volunteer.long.address@example.org', phone: null, parentEmail: 'parent@example.org' }, volunteer_decide: { ok: true } }, act: async (page, problems) => {
    if (!(await page.getByText('Waiting 4 days').count())) problems.push('the wait is not shown');
    await page.getByRole('button', { name: 'Show contact details' }).first().click();
    await page.getByText('parent@example.org', { exact: true }).waitFor({ timeout: 4000 });
    await page.getByRole('button', { name: 'Decline', exact: true }).first().click();
    await page.getByLabel('Why are you declining?').fill('Synthetic reason');
    await page.screenshot({ path: join(OUT, 'volunteers-decline-' + page.viewportSize().width + '.png') });
    await page.getByRole('button', { name: 'Cancel' }).click();
    await page.getByRole('button', { name: 'Approve', exact: true }).first().click(); await page.waitForTimeout(400);
    const call = (page.rpcCalls ?? []).filter((c) => c.name === 'volunteer_decide').pop();
    if (call?.body.p_volunteer_id !== 'VOL-SYN1' || call?.body.p_decision !== 'approve') problems.push('approve sent ' + JSON.stringify(call?.body));
    await page.evaluate(() => scrollTo(0, 0)); await page.waitForTimeout(200);   // the sticky header may otherwise stop half over a chip
  } },
  { name: 'arrival', path: '/', session: true, wait: 200, init: arrivalInit(1000, -1), act: (page, problems) => arrivalCheck(page, problems, 'play') },
  { name: 'arrival-skip', path: '/', session: true, wait: 200, init: arrivalInit(1000, 300), act: (page, problems) => arrivalCheck(page, problems, 'skip') },
  { name: 'arrival-calm', path: '/', session: true, wait: 200, calm: true, init: arrivalInit(1000, -1), act: (page, problems) => arrivalCheck(page, problems, 'calm') },
  { name: 'arrival-stale', path: '/', session: true, wait: 200, init: arrivalInit(11 * 60 * 1000, -1), act: (page, problems) => arrivalCheck(page, problems, 'stale') },
  // Guide videos (UI_VIDEO=guides UI_WIDTHS=1440 UI_ONLY=guide-1-member). Made-up data only.
  { name: 'guide-1-member', path: '/', session: true, wait: 1500, profile: asPersona(null), beats: 11, guide: async (page, g) => {
    const rail = (href) => page.locator(`.sidebar a[href="${href}"]`).first();
    await g.chapter('The Project Kitab portal', 'Part 1 · Everyone');
    await g.beat();
    await g.say('Home. Your day, at a glance.', 1500);
    await g.beat();
    await g.spot(page.locator('.box-focus'), 700);
    await g.say('Do this first.', 1300);
    await g.beat();
    await g.unspot();
    await g.spot(page.locator('.box-rest'), 600);
    await g.say('Then this, in order.', 1500);
    await g.unspot(100);
    await g.beat();
    await g.hush();
    await g.chapter('Your pages', 'Always on the left', 1000);
    await g.beat();
    await g.spot(page.locator('.rail-nav'), 600);
    await g.say('Everything lives here.', 1300);
    await g.unspot(100);
    await g.beat();
    await g.say('My work: your tasks.', 900);
    await g.press(rail('/work'), { sound: 'select', page: true, after: 900 });
    await g.beat();
    await g.say('Messages: your teams.', 900);
    await g.press(rail('/messages'), { sound: 'select', page: true, after: 900 });
    await g.beat();
    await g.say('Inbox: what you must know.', 900);
    await g.press(rail('/inbox'), { sound: 'select', page: true, after: 900 });
    await g.beat();
    await g.hush(100);
    await g.press(rail('/'), { sound: 'select', page: true, after: 500 });
    await g.success();
    await g.chapter('Ready.', 'Next: your role', 1200);
    await g.beat();
  } },
  // Home, "The Geometry Box" (comp D): the head and date coin, the one thing on the gold lid with the
  // page's only primary button, the bento areas, the week tray's sockets, the well, and a day filter.
  ...todayScenarios(),
  // A block that cannot draw its data leaves only itself out.
  { name: 'today-bad-block', path: '/', session: true, wait: 1400, rpcs: { organisation_dashboard: { departments: [{ openWork: 1 }, null] } }, tables: { council_decisions: [{ decision_id: 'V9', title: 'Synthetic', status: 'open_for_vote', created_at: 'not a date' }], council_votes: [] }, act: async (page, problems) => {
    if (await page.locator('[data-tool=votes]').count()) problems.push('the broken block is still shown');
    if (!(await page.locator('.box-focus').count()) || !(await page.locator('.td-folders').count())) problems.push('one broken block took the rest of Today with it');
  } },
  { name: 'home', path: '/', session: true, wait: 1200, act: async (page, problems) => {
    const summary = ((await page.locator('.home-summary > span').last().textContent()) ?? '').trim();
    if (summary !== 'One thing is late. The rest can wait until it’s done.') problems.push(`the summary reads "${summary}"`);
    if (!/^(Morning|Afternoon|Evening|Up late), Synthetic\.$/.test(((await page.locator('main h1').textContent()) ?? '').trim())) problems.push('the title does not greet the member by name');
    if (await page.locator('.counts, .sticker').count()) problems.push('the count boxes are still on Today');
    const focus = page.locator('.box-focus');
    const lid = (await focus.textContent()) ?? '';
    if (!lid.includes('TSK-0143') || !lid.includes('late')) problems.push('the gold lid does not hold the overdue task with its reference');
    if ((await focus.locator('.btn-primary').count()) !== 1) problems.push('the one thing to do does not carry the primary button');
    if ((await page.locator('.home .btn-primary').count()) !== 1) problems.push('Home has more than one primary button');
    // The bento: four areas side by side on a laptop; one column on a phone, in the order focus, days, rest, tray.
    const areas = await page.evaluate(() => ['.box-focus', '.box-days', '.box-rest', '.box-tray'].map((q) => { const r = document.querySelector(q).getBoundingClientRect(); return { q, x: Math.round(r.left), y: Math.round(r.top) }; }));
    if (page.viewportSize().width >= 700) {
      if (new Set(areas.map((a) => a.x)).size < 2) problems.push('the bento is not side by side');
    } else {
      const order = [...areas].sort((a, b) => a.y - b.y).map((a) => a.q).join(' ');
      if (order !== '.box-focus .box-rest .box-days .box-tray' || new Set(areas.map((a) => a.x)).size !== 1) problems.push(`the phone column reads ${order}`);
    }
    // The tray: five sockets, none clipped.
    const sockets = await page.evaluate(() => { const t = document.querySelector('.box-tray .sockets').getBoundingClientRect();
      return [...document.querySelectorAll('.box-tray .socket')].map((s) => { const r = s.getBoundingClientRect(); return r.width >= 24 && r.left >= t.left - 0.5 && r.right <= t.right + 0.5; }); });
    if (sockets.length < 5 || sockets.some((ok) => !ok)) problems.push(`the tray shows ${sockets.filter(Boolean).length} whole sockets of ${sockets.length}`);
    // The well: the drive, the sent-back task with the reviewer's note, onboarding as a Due now tile.
    const well = (await page.locator('.box-rest').textContent()) ?? '';
    if (!well.includes('Reading circle at the community library') || !well.includes('Confirm you’re coming')) problems.push('the drive is missing from the well');
    if (!well.includes('Changes requested')) problems.push('the sent-back task does not say so');
    if (!well.includes('5 submissions to review')) problems.push('what needs you is missing from the list');
    if (!well.includes('Onboarding')) problems.push('onboarding is not in the list until HR signs it off');
    if (/This month|Recently credited|Your agenda/.test((await page.locator('main').textContent()) ?? '')) problems.push('the old desk is still on Home');
    // Pressing a day shows only that day in the well; Show everything brings the rest back.
    // Press the drive's day. The fixture's task dates are fixed while the drive is relative to now,
    // so which pressable day comes first changes with the date; look for the drive's day instead.
    const days = page.locator('.box-days button.dimple--has');
    if (!(await days.count())) { problems.push('no day with something due can be pressed'); return; }
    let dimple = days.first(); let one = '';
    for (let i = 0; i < await days.count(); i++) {
      await days.nth(i).click();
      one = (await page.locator('.box-rest').textContent()) ?? '';
      if (one.includes('Reading circle at the community library')) { dimple = days.nth(i); break; }
    }
    if (!one.includes('Reading circle at the community library') || one.includes('Write three captions')) problems.push('pressing a day did not show only that day');
    if ((await dimple.getAttribute('aria-pressed')) !== 'true') problems.push('the pressed day does not say it is pressed');
    await page.getByRole('button', { name: 'Show everything' }).click();
    if (!((await page.locator('.box-rest').textContent()) ?? '').includes('Write three captions')) problems.push('Show everything did not bring the rest back');
  } },
  // Home with nothing assigned: the gold lid says so and still carries the one primary button.
  { name: 'home-empty', path: '/', session: true, wait: 1200, profile: asPersona(null), rpcs: { my_needs: [] }, empty: ['work_assignments', 'work_submissions', 'drive_rsvps', 'onboarding_template_items'], act: async (page, problems) => {
    if (!((await page.locator('.box-focus').textContent()) ?? '').includes('Nothing in your box.')) problems.push('the empty gold lid does not say the box is empty');
    if ((await page.locator('.home .btn-primary').count()) !== 1) problems.push('the empty Home does not have exactly one primary button');
    if ((await page.locator('.box-tray .socket').count()) !== 5 || (await page.locator('.box-tray .disc').count()) !== 0) problems.push('the empty tray is not five empty sockets');
    const wide = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
    if (wide) problems.push('the empty Home scrolls sideways');
  } },
  // Home at its worst: very long titles and unbroken words, many things due on one day, a full tray.
  { name: 'home-worst', path: '/', session: true, wait: 1200, tables: {
    work_assignments: Array.from({ length: 9 }, (_, i) => ({ assignment_id: `WX-${i}`, ref: `TSK-09${i}0`, member_id: 'PK-MBR-SYNTH01', department_id: i % 2 ? 'pr' : 'content_writing',
      title: i === 0 ? 'Supercalifragilisticexpialidocious-community-library-reading-programme-volunteer-handbook-revision' : `A very long synthetic task title that keeps going to see how the tile wraps its words, number ${i}`,
      status: i === 0 ? 'changes_requested' : i < 7 ? 'assigned' : 'submitted', priority: i === 1 ? 'high' : 'normal',
      due_date: new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(Date.now() + (i < 5 ? 2 : 20) * 864e5)), assigned_at: ISO(40 + i) })),
    work_submissions: Array.from({ length: 9 }, (_, i) => ({ assignment_id: `WX-${i}`, member_id: 'PK-MBR-SYNTH01', revision_number: 1, submitted_at: ISO(5 + i),
      review_status: i === 0 ? 'changes_requested' : 'pending_review', review_note: i === 0 ? 'A reviewer note that is long enough to need three lines on a phone, with an unbroken-word-like-this-one-that-never-ends.' : null }))
  }, act: async (page, problems) => {
    const wide = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
    if (wide) problems.push('the worst case scrolls sideways');
    const spill = await page.evaluate(() => [...document.querySelectorAll('.box-focus, .box-rest .tile, .box-tray, .box-days')].filter((e) => e.scrollWidth > e.clientWidth + 1).length);
    if (spill) problems.push(`${spill} parts of the box overflow their edges`);
    if (!((await page.locator('.box-tray').textContent()) ?? '').includes('more')) problems.push('a full tray does not say how many more');
  } },
  // Handing work in from Home (step 3): a tile opens the task in the drawer; Submit closes it, focus
  // moves to the next tile, the coin flies into the tray with the drop sound, and the live region
  // says "Handed in: …" with no slip. A second hand-in within 8 seconds still works, silently.
  { name: 'home-handin', path: '/', session: true, wait: 1200, tables: { drive_rsvps: [] }, init: () => {
    window.__drops = 0;   // the drop sound announces itself (lib/sound.ts)
    document.addEventListener('kitab-sound', (e) => { if (e.detail === 'drop') window.__drops += 1; });
  }, act: async (page, problems) => homeHandIn(page, problems, false) },
  // The same under reduced motion: no flight, no ghost and no sound; the disc only fades in.
  { name: 'home-handin-calm', path: '/', session: true, wait: 1200, tables: { drive_rsvps: [] }, init: () => {
    window.__drops = 0;
    document.addEventListener('kitab-sound', (e) => { if (e.detail === 'drop') window.__drops += 1; });
  }, act: async (page, problems) => { await page.emulateMedia({ reducedMotion: 'reduce' }); await homeHandIn(page, problems, true); } },
  // Navigation, Draft C: All pages, four links, Needs you and pins on laptops; on phones the floating
  // tab bar (Today, My work, Messages, All pages). The argument is the persona's pins left after Needs you.
  { name: 'nav', path: '/', session: true, act: (page, problems) => shellNav(page, problems, ['Council', 'Dashboard'], 'council') },
  { name: 'nav-volunteer', path: '/', session: true, profile: PERSONAS.volunteer, act: (page, problems) => shellNav(page, problems, [], 'volunteer') },
  { name: 'nav-head', path: '/', session: true, profile: PERSONAS.head, act: (page, problems) => shellNav(page, problems, [], 'head') },
  { name: 'nav-operations', path: '/', session: true, profile: PERSONAS.operations, act: (page, problems) => shellNav(page, problems, ['Dashboard', 'Requests'], 'operations') },
  { name: 'inbox', path: '/inbox', session: true },
  { name: 'status-menu', path: '/', session: true,
    rpcs: { member_profile_card: { memberId: 'PK-MBR-SYNTH01', name: 'Synthetic Member', mine: true, badge: 'Tier 2', departments: [], cardStyle: 'sun_halo', memberSince: ISO(4000), status: 'At the library', online: true, lastSeen: null } },
    act: async (page, problems) => {
      if (page.viewportSize().width < 900) return;   // phones reach it on Profile
      await page.getByRole('button', { name: /^Your menu/ }).click();
      await page.getByRole('button', { name: 'Set your status' }).click(); await page.waitForTimeout(600);
      const box = page.getByRole('dialog', { name: 'Your status' }).getByLabel('Your status');
      if ((await box.inputValue().catch(() => '')) !== 'At the library') problems.push('the status box did not open with the current status');
      await page.screenshot({ path: join(OUT, 'status-menu-open.png') });
    } },
  { name: 'profile', path: '/profile', session: true,
    rpcs: { member_profile_card: { memberId: 'PK-MBR-SYNTH01', name: 'Synthetic Member', mine: true, badge: 'Tier 2', departments: [], cardStyle: 'sun_halo', memberSince: ISO(4000), status: 'At the library', online: true, lastSeen: null } } },
  // Calendar link (migration 8700): off until the member makes one; then the link, Copy, Google's
  // subscribe page and a way to replace it after sharing it by mistake.
  { name: 'profile-calendar-off', path: '/profile', session: true, wait: 1200, rpcs: { my_calendar_feed: { ok: true, on: false } }, act: async (page, problems) => {
    const card = page.getByRole('region', { name: 'Your calendar' });
    if (!(await card.count())) { problems.push('the Your calendar card is missing'); return; }
    await card.getByRole('button', { name: 'Make my calendar link' }).click({ timeout: 8000 });
    await page.waitForTimeout(400);
    if (!(page.rpcCalls ?? []).some((c) => c.name === 'reset_calendar_feed')) problems.push('Make my calendar link did not ask for a link');
  } },
  { name: 'profile-calendar-on', path: '/profile', session: true, wait: 1200,
    rpcs: { my_calendar_feed: { ok: true, on: true, token: 'pkcal_' + 'ab12'.repeat(16), createdAt: ISO(48), lastUsedAt: ISO(3) } },
    act: async (page, problems) => {
      const card = page.getByRole('region', { name: 'Your calendar' });
      const link = await card.getByRole('textbox').inputValue().catch(() => '');
      if (!link.startsWith('https://uicheckmock.supabase.co/functions/v1/calendar-feed?token=pkcal_ab12')) problems.push(`the calendar link is wrong: ${link}`);
      const sub = await card.getByRole('link', { name: /^Add to Google Calendar/ }).getAttribute('href').catch(() => '');
      if (!sub?.startsWith('https://calendar.google.com/calendar/render?cid=webcal%3A%2F%2Fuicheckmock.supabase.co')) problems.push(`the subscribe link is wrong: ${sub}`);
      if (!(await card.getByRole('button', { name: 'Copy link' }).count())) problems.push('there is no Copy link button');
      await card.getByRole('button', { name: 'Shared it by mistake? Make a new link' }).click({ timeout: 8000 });
      await card.getByRole('group', { name: 'Make a new link' }).getByRole('button', { name: 'Make a new link' }).click({ timeout: 8000 });
      await page.waitForTimeout(400);
      if (!(page.rpcCalls ?? []).some((c) => c.name === 'reset_calendar_feed')) problems.push('Make a new link did not replace the link');
    } },
  // Haptics: the Vibration card shows only on touch devices; turning it on buzzes once (success pattern).
  { name: 'profile-vibration', path: '/profile', session: true, wait: 1200,
    init: () => { window.__buzz = []; Object.defineProperty(navigator, 'vibrate', { configurable: true, value: (p) => { window.__buzz.push(p); return true; } }); },
    act: async (page, problems) => {
      const phoneWidth = (page.viewportSize()?.width ?? 1440) < 600;
      if (!phoneWidth && await page.evaluate(() => matchMedia('(pointer: coarse)').matches)) return;   // a tablet may buzz
      const card = page.getByRole('region', { name: 'Vibration' });
      if (!phoneWidth) { if (await card.count()) problems.push('the Vibration card shows on a desktop'); return; }
      if (!(await card.count())) { problems.push('the Vibration card is missing on a phone'); return; }
      await card.getByRole('checkbox').check();
      const buzz = await page.evaluate(() => window.__buzz);
      if (JSON.stringify(buzz) !== JSON.stringify([[12, 60, 18]])) problems.push(`turning vibration on buzzed ${JSON.stringify(buzz)}`);
      if (await page.evaluate(() => localStorage.getItem('pk-vibration')) !== 'on') problems.push('the setting was not saved on this device');
    } },
  // Member card: opens over the page, turns over, closes with Escape; the design switch saves.
  { name: 'profile-card', path: '/profile', session: true, act: async (page, problems) => {
    await page.getByRole('button', { name: /^Open your member card/ }).click(); await page.waitForTimeout(700);
    if (!(await page.locator('dialog.idc-dialog[open]').count())) problems.push('the member card did not open');
    await page.getByRole('button', { name: 'Show back' }).click(); await page.waitForTimeout(700);
    if (!(await page.getByRole('button', { name: 'Show front' }).count())) problems.push('the card did not turn over');
    if (!(await page.locator('.idc-big .L-qr path').count())) problems.push('the back has no verification code');
    await page.keyboard.press('Escape'); await page.waitForTimeout(800);
    if (await page.locator('dialog.idc-dialog[open]').count()) problems.push('Escape did not close the card');
    await page.getByRole('button', { name: 'Torn sheet' }).click(); await page.waitForTimeout(300);
    if (!(await page.locator('.idc .mc-torn').count())) problems.push('the Torn sheet design did not show');
    if (!(page.rpcCalls ?? []).some((c) => c.name === 'set_card_style' && c.body?.p_style === 'torn_sheet')) problems.push('the design choice was not saved');
  } },
  // A member in seven departments, some with long names: the card front must still fit its face,
  // on both designs, with nothing cut off or overlapping the footer.
  { name: 'profile-card-many', path: '/profile', session: true, wait: 1000,
    departments: ['library_partnerships', 'community_engagement', 'design', 'events_and_drives', 'finance'],
    tables: { departments: [...DEPARTMENTS,
      { department_id: 'library_partnerships', name: 'Library Partnerships and School Outreach', division_id: 'outreach', status: 'active' },
      { department_id: 'community_engagement', name: 'Community Engagement', division_id: 'outreach', status: 'active' },
      { department_id: 'design', name: 'Design', division_id: 'multimedia', status: 'active' },
      { department_id: 'events_and_drives', name: 'Events and Drives', division_id: 'outreach', status: 'active' },
      { department_id: 'finance', name: 'Finance', division_id: 'operations', status: 'active' }] },
    act: async (page, problems) => {
    const fits = async (where) => {
      const bad = await page.evaluate((sel) => {
        const face = document.querySelector(sel); if (!face) return 'no card face';
        const f = face.getBoundingClientRect();
        const out = [...face.querySelectorAll('.L-name, .L-role, .L-depts, .L-foot, .L-tagline')].filter((el) => {
          const r = el.getBoundingClientRect(); return r.height > 0 && (r.bottom > f.bottom + 1 || r.top < f.top - 1);
        }).map((el) => el.className);
        const depts = face.querySelector('.L-depts')?.getBoundingClientRect(); const foot = face.querySelector('.L-foot')?.getBoundingClientRect();
        if (depts && foot && depts.bottom > foot.top + 1) out.push('departments run into the footer');
        return out.join(', ');
      }, where);
      if (bad) problems.push(`${where}: ${bad}`);
    };
    await fits('.idc .idc-front');
    await page.getByRole('button', { name: /^Open your member card/ }).click(); await page.waitForTimeout(800);
    await fits('.idc-big .idc-front');
    await page.screenshot({ path: join(OUT, `profile-card-many-sun-${page.viewportSize().width}.png`) });
    await page.keyboard.press('Escape'); await page.waitForTimeout(800);
    await page.getByRole('button', { name: 'Torn sheet' }).click(); await page.waitForTimeout(300);
    await fits('.idc .idc-front');
    await page.getByRole('button', { name: /^Open your member card/ }).click(); await page.waitForTimeout(800);
    await fits('.idc-big .idc-front');
    await page.screenshot({ path: join(OUT, `profile-card-many-torn-${page.viewportSize().width}.png`) });
    const front = (await page.locator('.idc-big .idc-front .L-depts').textContent()) ?? '';
    if (!front.startsWith('Content Writing') || !front.includes('+6 more')) problems.push(`the front's departments read "${front}"`);
    await page.getByRole('button', { name: 'Show back' }).click(); await page.waitForTimeout(800);
    await page.screenshot({ path: join(OUT, `profile-card-many-back-${page.viewportSize().width}.png`) });
    await page.keyboard.press('Escape'); await page.waitForTimeout(800);
  } },
  // Share to a story: a 1080x1920 image of the card front, with no member ID and no verification code.
  { name: 'profile-share', path: '/profile', session: true, act: async (page, problems) => {
    await page.getByRole('button', { name: 'Share to a story' }).click();
    const img = page.locator('dialog.share-dialog[open] .share-preview img');
    await img.waitFor({ timeout: 8000 }).catch(() => problems.push('the story image was not made'));
    if (!(await img.count())) return;
    const size = await img.evaluate((el) => [el.naturalWidth, el.naturalHeight]);
    if (size[0] !== 1080 || size[1] !== 1920) problems.push(`the story image is ${size.join('x')}, expected 1080x1920`);
    const dialogText = await page.locator('dialog.share-dialog').innerText();
    if (/PK-MBR-/.test(dialogText)) problems.push('the share dialog shows the member ID');
    if (!(await page.getByRole('link', { name: 'Save image' }).count())) problems.push('there is no Save image fallback');
    // Keep the image itself, so it can be looked at.
    const data = await img.evaluate(async (el) => { const b = await (await fetch(el.src)).blob(); return Array.from(new Uint8Array(await b.arrayBuffer())); });
    await writeFile(join(OUT, `story-image-${page.viewportSize().width}${SHOT_SUFFIX}.png`), Buffer.from(data));
    await page.keyboard.press('Escape'); await page.waitForTimeout(300);
    if (await page.locator('dialog.share-dialog[open]').count()) problems.push('Escape did not close the share dialog');
    // The Torn sheet design makes its own story image.
    await page.getByRole('button', { name: 'Torn sheet' }).click(); await page.waitForTimeout(300);
    await page.getByRole('button', { name: 'Share to a story' }).click();
    await img.waitFor({ timeout: 8000 }).catch(() => problems.push('the Torn sheet story image was not made'));
    const torn = await img.evaluate(async (el) => { const b = await (await fetch(el.src)).blob(); return Array.from(new Uint8Array(await b.arrayBuffer())); });
    await writeFile(join(OUT, `story-image-torn-${page.viewportSize().width}${SHOT_SUFFIX}.png`), Buffer.from(torn));
  } },
  { name: 'verify', path: '/verify/PK-MBR-SYNTH02', session: true },
  { name: 'work', path: '/work', session: true },
  // Department workspace: lanes follow the department's own stages; a leader assigns with the
  // workflow's fields and changes the workflow; another department shows its own stages.
  { name: 'workspace', path: '/workspace', session: true },
  // Department meeting link (migration 8700): the Council (or a Director, IO) adds it on the board;
  // a member of the department sees Join and when it is, and cannot change it.
  { name: 'workspace-meeting-set', path: '/workspace?dept=content_writing', session: true, wait: 1500, act: async (page, problems) => {
    const strip = page.getByRole('region', { name: 'Department meeting' });
    if (!(await strip.count())) { problems.push('the board has no meeting strip for someone who may set it'); return; }
    await strip.getByRole('button', { name: 'Add the meeting link' }).click({ timeout: 8000 });
    const form = strip.getByRole('form', { name: 'Meeting link' });
    await form.getByLabel('Google Meet link').fill('https://meet.google.com/abc-defg-hij');
    await form.getByLabel(/When it happens/).fill('Mondays, 7 pm');
    await form.getByRole('button', { name: 'Save the link' }).click({ timeout: 8000 });
    await page.waitForTimeout(400);
    const sent = (page.rpcCalls ?? []).filter((c) => c.name === 'set_department_meet_link').pop()?.body;
    if (sent?.p_department_id !== 'content_writing' || sent.p_meet_url !== 'https://meet.google.com/abc-defg-hij' || sent.p_schedule !== 'Mondays, 7 pm')
      problems.push(`Save the link sent ${JSON.stringify(sent)}`);
  } },
  { name: 'workspace-meeting-join', path: '/workspace?dept=content_writing', session: true, wait: 1500, profile: PERSONAS.volunteer,
    tables: { department_meetings: [{ meet_url: 'https://meet.google.com/abc-defg-hij', schedule: 'Mondays, 7 pm' }] },
    act: async (page, problems) => {
      const strip = page.getByRole('region', { name: 'Department meeting' });
      if (!((await strip.textContent().catch(() => '')) ?? '').includes('Mondays, 7 pm')) problems.push('the board does not say when the meeting is');
      if ((await strip.getByRole('link', { name: /^Join Google Meet/ }).getAttribute('href').catch(() => null)) !== 'https://meet.google.com/abc-defg-hij') problems.push('there is no Join Google Meet link');
      if (await strip.getByRole('button', { name: /Change the link|Add the meeting link/ }).count()) problems.push('a member who may not set the link can change it');
    } },
  // Migration 8400: an organisation lead opens any department's board from a picker.
  { name: 'workspace-org-lead', path: '/workspace', session: true, wait: 1200, profile: { ...PROFILE, roles: [{ roleCode: 'regular_member', departmentId: null }], capabilities: PROFILE.capabilities.filter((c) => !/^(hr|admin)\./.test(c.code)) },
    roles: [{ roleCode: 'integrated_operations', departmentId: null }],
    tables: { departments: [...DEPARTMENTS, ...['Design', 'Curriculum', 'Expansions', 'Finance', 'Research', 'Social Media', 'Volunteers', 'Partnerships'].map((n, i) => ({ department_id: 'synth_' + i, name: n, division_id: 'outreach', status: 'active' }))] },
    act: async (page, problems) => {
    const pick = page.getByLabel('Department', { exact: true });
    if (!(await pick.count())) { problems.push('an org lead has no department picker'); return; }
    if ((await pick.locator('option').count()) !== 10) problems.push('the picker does not list every department');
    await pick.selectOption('synth_3'); await page.waitForTimeout(400);
    if (!((await page.locator('h1').textContent()) ?? '').includes('Finance')) problems.push('choosing a department did not open its board');
  } },
  { name: 'workspace-actions', path: '/workspace', session: true, act: async (page, problems) => {
    const phone = page.viewportSize().width < 600;
    const press = async (loc, step) => {
      try { if (phone) await loc.tap({ timeout: 8000 }); else await loc.click({ timeout: 8000 }); }
      catch (e) {
        await page.screenshot({ path: join(OUT, `workspace-failed-${page.viewportSize().width}.png`) });
        throw new Error(`${step}: ${e.message.split('\n').filter((l) => /intercepts|Timeout/.test(l)).slice(0, 2).join(' | ')}`);
      }
      await page.waitForTimeout(400);
    };
    const lanes = () => page.locator('.lane-head h3').evaluateAll((hs) => hs.map((h) => h.firstChild.textContent.trim()));
    const laneOf = (title) => page.locator('.lane').filter({ has: page.locator('.bcard-title', { hasText: title }) }).locator('.lane-head h3').first().evaluate((h) => h.firstChild.textContent.trim()).catch(() => 'missing');
    const want = ['Brainstorm', 'Research', 'Draft', 'Self-edit', 'With reviewer'];
    if (!(await page.getByRole('heading', { level: 1, name: 'Content Writing', exact: true }).count())) problems.push('the page title does not name the department');
    if (!(await page.getByRole('region', { name: /Recently finished/ }).count())) problems.push('no Recently finished strip');
    if (await page.getByLabel('Description').count()) problems.push('the assign form sits on the board instead of in a dialog');
    if ((await lanes()).join('|') !== want.join('|')) problems.push(`Content Writing lanes are ${(await lanes()).join(', ')}`);
    if ((await laneOf('Proofread the volunteer handbook')) !== 'Research') problems.push('the Research task is not in the Research lane');
    if ((await laneOf('Draft the December newsletter')) !== 'Draft') problems.push('the Draft task is not in the Draft lane');
    if ((await laneOf('Library stock-take')) !== 'With reviewer') problems.push('the submitted task is not with the reviewer');
    if (!(await page.locator('.bcard', { hasText: 'Library stock-take' }).textContent()).includes('Synthetic Member')) problems.push('the leader board does not say whose task it is');
    if (!(await page.locator('.bcard', { hasText: 'Draft the December newsletter' }).textContent()).includes('Changes requested')) problems.push('changes requested is not flagged on the card');
    if ((await page.locator('a.bcard', { hasText: 'Draft the December newsletter' }).getAttribute('href')) !== '/work?task=WA-1') problems.push('your own card does not open the task');
    if (await page.locator('a.bcard', { hasText: 'Library stock-take' }).count()) problems.push('another member\'s card links to a task page');
    if (!phone) {
      const tops = await page.locator('.lane').evaluateAll((ls) => ls.map((l) => Math.round(l.getBoundingClientRect().top)));
      if (tops[0] !== tops[1]) problems.push('lanes are not side by side on a wide screen');
      const clipped = await page.locator('.lane').evaluateAll((ls) => ls.some((l) => l.getBoundingClientRect().right > document.querySelector('.board').getBoundingClientRect().right + 1));
      // On a tablet or an open folding phone the board slides sideways instead.
      if (clipped && page.viewportSize().width >= 1100) problems.push('a lane is cut off at the edge of the board');
    }
    // Assign with the workflow's fields: Format is required, the empty publish date is left out.
    await press(page.getByRole('button', { name: 'Assign a task' }), 'open assign');
    if (!(await page.locator('dialog.task-drawer[open]').count())) problems.push('Assign a task did not open a dialog');
    // One member ticked: a normal task (several would make it a shared task).
    await page.locator('dialog.task-drawer[open] fieldset.checkbox-group input[type=checkbox]').first().check();
    await page.getByLabel('Title').fill('Carousel on reading habits');
    await page.getByLabel('Description').fill('Six slides on daily reading habits for children.');
    await page.getByLabel('Format').selectOption('Carousel copy');
    await press(page.getByRole('button', { name: 'Assign', exact: true }), 'assign');
    const assign = (page.rpcCalls ?? []).find((c) => c.name === 'assign_department_task');
    if (!assign) problems.push('Assign did not call assign_department_task');
    else if (JSON.stringify(assign.body.p_details) !== '{"format":"Carousel copy"}' || assign.body.p_department_id !== 'content_writing')
      problems.push(`assign sent ${JSON.stringify(assign.body)}`);
    await page.waitForTimeout(300);
    if (await page.locator('dialog.task-drawer[open]').count()) problems.push('the assign dialog stayed open after assigning');
    // A repeating to-do list (migration 8500): each line is an item; weekly from a first due date.
    await press(page.getByRole('button', { name: 'Assign a task' }), 'open assign again');
    const form = page.locator('dialog.task-drawer[open]');
    await form.getByLabel(/^To-do list/).check();
    await form.locator('fieldset.checkbox-group input[type=checkbox]').first().check();
    await form.getByLabel('List name').fill('Stall set-up');
    await form.getByLabel('Items').fill('Book the table\n\nPrint the posters\nPack the books  ');
    if (await form.getByLabel('Format').count()) problems.push('a to-do list still asks for the workflow fields');
    await form.getByLabel('Repeats').selectOption('weekly');
    await form.getByLabel('First due date').fill('2027-01-04');
    await press(form.getByRole('button', { name: 'Start repeating', exact: true }), 'start repeating');
    const series = (page.rpcCalls ?? []).find((c) => c.name === 'create_task_series');
    if (!series) problems.push('Start repeating did not call create_task_series');
    else if (series.body.p_task_type !== 'todo' || series.body.p_frequency !== 'weekly' || series.body.p_first_due !== '2027-01-04'
      || JSON.stringify(series.body.p_items) !== '["Book the table","Print the posters","Pack the books"]' || series.body.p_ends_on !== null)
      problems.push(`create_task_series sent ${JSON.stringify(series.body)}`);
    await page.waitForTimeout(300);
    // Choose another workflow: the preview follows the choice, then it is saved.
    await press(page.getByRole('button', { name: 'Workflow settings' }), 'settings tab');
    if (await page.locator('.lane').count()) problems.push('the board still shows on the settings tab');
    await page.locator('.card', { hasText: 'Department workflow' }).locator('select').selectOption('curriculum_module');
    const preview = await page.locator('.wf-preview-stages').textContent();
    if (!preview.includes('Create the module') || !preview.includes('With reviewer')) problems.push(`workflow preview shows "${preview}"`);
    await press(page.getByRole('button', { name: 'Use this workflow' }), 'use workflow');
    const set = (page.rpcCalls ?? []).find((c) => c.name === 'set_department_workflow');
    if (!set || set.body.p_template_id !== 'curriculum_module' || set.body.p_department_id !== 'content_writing') problems.push('Use this workflow did not save the choice');
    // PR has no workflow chosen: General's stages, and its own tasks only.
    await press(page.getByRole('button', { name: 'PR and Outreach' }), 'switch department');
    if (!(await lanes()).join('|').startsWith('Plan|Do the work|Check it')) problems.push(`PR lanes are ${(await lanes()).join(', ')}`);
    if ((await laneOf('Write three captions for the book drive')) !== 'Plan') problems.push('the PR task is not in Plan');
    if (await page.locator('.bcard', { hasText: 'Proofread the volunteer handbook' }).count()) problems.push('a Content Writing task shows on the PR board');
    await page.screenshot({ path: join(OUT, `workspace-pr-${page.viewportSize().width}.png`) });
  } },
  // A task in parts: the Board shows each part's progress, and the form sends one person per part.
  { name: 'task-parts', path: '/workspace', session: true, wait: 1200,
    rpcs: { department_split_tasks: [SPLIT_SAMPLE], assign_split_task: { ok: true }, cancel_split_task: { ok: true } },
    act: async (page, problems) => {
      const w = page.viewportSize().width;
      const last = (n) => (page.rpcCalls ?? []).filter((c) => c.name === n).pop()?.body;
      const card = page.getByRole('region', { name: 'Tasks in parts' });
      if (!(await card.getByText('1 of 3 parts approved. The task is complete when all 3 are.').count())) problems.push('the Board does not show the progress of a task in parts');
      await card.scrollIntoViewIfNeeded(); await page.screenshot({ path: join(OUT, 'task-parts-board-' + w + '.png') });
      await card.getByRole('button', { name: /^Cancel the whole task/ }).click();
      await card.getByLabel('Reason (10+ characters)').fill('No longer needed this month');
      await card.getByRole('button', { name: 'Cancel all open parts' }).click(); await page.waitForTimeout(400);
      if (last('cancel_split_task')?.p_split_ref !== 'SP-SYN1') problems.push('cancel sent ' + JSON.stringify(last('cancel_split_task')));
      await page.getByRole('button', { name: 'Assign a task' }).click(); await page.waitForTimeout(400);
      const form = page.locator('dialog.task-drawer[open]');
      await form.getByLabel(/^One task in parts/).check();
      if (await form.getByLabel('Repeats').count()) problems.push('a task in parts offers to repeat');
      await form.getByLabel('Title', { exact: true }).fill('Annual magazine');
      await form.getByLabel('Description', { exact: true }).fill('One magazine made by three people.');
      await form.getByLabel('Format').selectOption('Carousel copy');
      const one = form.getByRole('group', { name: 'Part 1' }), two = form.getByRole('group', { name: 'Part 2' });
      await one.getByLabel('What this part is').fill('Write the articles');
      await one.getByLabel('Who does it').selectOption({ index: 1 });
      const taken = await one.getByLabel('Who does it').inputValue();
      if (await two.locator('option[value="' + taken + '"]').count()) problems.push('a person with a part is offered for another part');
      await two.getByLabel('What this part is').fill('Design the pages');
      await two.getByLabel('Who does it').selectOption({ index: 1 });
      await two.getByLabel('Hours (optional)').fill('2.5');
      await one.scrollIntoViewIfNeeded(); await page.screenshot({ path: join(OUT, 'task-parts-form-' + w + '.png') });
      await form.getByRole('button', { name: 'Assign 2 parts' }).click(); await page.waitForTimeout(500);
      const sent = last('assign_split_task');
      if (sent?.p_title !== 'Annual magazine' || sent?.p_parts?.length !== 2 || sent.p_parts[0].assignee !== taken || sent.p_parts[1].hours !== 2.5 || 'hours' in sent.p_parts[0] || 'key' in sent.p_parts[0])
        problems.push('the form sent ' + JSON.stringify(sent));
      if (await form.count()) problems.push('the form stayed open after assigning');
    } },
  { name: 'task-part-open', path: '/work?task=WA-1', session: true, wait: 1200, rpcs: { split_task: SPLIT_SAMPLE },
    tables: { work_assignments: TABLES.work_assignments.map((a) => (a.assignment_id === 'WA-1' ? { ...a, split_ref: 'SP-SYN1' } : a)) },
    act: async (page, problems) => {
      const whole = page.getByRole('region', { name: 'The whole task' });
      if (!(await whole.getByText('Part 2 of 3 of “Annual magazine”').count())) problems.push('the part does not name the whole task');
      if (!(await whole.getByText(/Synthetic Volunteer A · Approved/).count())) problems.push('the other parts are missing');
      await whole.scrollIntoViewIfNeeded(); await page.screenshot({ path: join(OUT, 'task-parts-mine-' + page.viewportSize().width + '.png') });
    } },
  // A task's stages: details, the department's rule, Next / Back moves, Start on a new task.
  { name: 'work-stages', path: '/work?task=WA-4', session: true, act: async (page, problems) => {
    const phone = page.viewportSize().width < 600;
    const press = async (loc) => { if (phone) await loc.tap({ timeout: 8000 }); else await loc.click({ timeout: 8000 }); await page.waitForTimeout(400); };
    const steps = await page.locator('.stage-list .stage-label').evaluateAll((ls) => ls.map((l) => l.firstChild.textContent));
    if (steps.join('|') !== 'Brainstorm|Research|Draft|Self-edit') problems.push(`stages read ${steps.join(', ')}`);
    if ((await page.locator('.stage[aria-current="step"] .stage-label').evaluate((l) => l.firstChild.textContent)) !== 'Research') problems.push('the current stage is not marked');
    if ((await page.locator('.stage.is-done').count()) !== 1) problems.push('the earlier stage is not marked done');
    if (!(await page.locator('.task-details').textContent()).includes('LinkedIn article')) problems.push('the task\'s fields are not shown');
    if (!(await page.locator('.task-rule').textContent()).includes('never write the piece')) problems.push('the department\'s submission rule is missing');
    if (!(await page.locator('.task-hero-meta').textContent()).includes('Research')) problems.push('the task header does not show its stage');
    await press(page.getByRole('button', { name: /Next: Draft/ }));
    const move = (page.rpcCalls ?? []).filter((c) => c.name === 'move_my_work_stage').pop();
    if (!move || move.body.p_stage_id !== 'draft' || move.body.p_assignment_id !== 'WA-4') problems.push('Next did not move the task to Draft');
    await press(page.getByRole('button', { name: /Back to Brainstorm/ }));
    if ((page.rpcCalls ?? []).filter((c) => c.name === 'move_my_work_stage').pop()?.body.p_stage_id !== 'brainstorm') problems.push('Back did not move the task back');
    await page.screenshot({ path: join(OUT, `work-stages-${page.viewportSize().width}.png`) });
    await page.goto(page.url().replace('WA-4', 'WA-3'));
    await page.waitForSelector('.stage-list');
    await press(page.getByRole('button', { name: 'Start: Plan' }));
    if ((page.rpcCalls ?? []).filter((c) => c.name === 'move_my_work_stage').pop()?.body.p_stage_id !== 'plan') problems.push('Start did not start the first stage');
    if (await page.getByRole('button', { name: 'Start this task' }).count()) problems.push('the old Start button shows on a task with stages');
  } },
  // Focus: opened from a task; mood and length choices; the timer runs, audio really starts,
  // the session ends with "Session complete"; the sounds setting is remembered.
  { name: 'focus', path: '/focus?task=WA-1', session: true,
    init: () => {
      const Real = window.AudioContext;
      window.__ctxs = [];
      window.AudioContext = class extends Real { constructor(...a) { super(...a); window.__ctxs.push(this); } };
    },
    act: async (page, problems) => {
      const phone = page.viewportSize().width < 600;
      const press = async (loc) => { if (phone) await loc.tap({ timeout: 8000 }); else await loc.click({ timeout: 8000 }); await page.waitForTimeout(300); };
      const time = () => page.locator('.dial-time').textContent();
      if (!(await page.locator('.focus-task').textContent()).includes('Draft the December newsletter')) problems.push('Focus does not name the task it was opened from');
      await press(page.getByRole('button', { name: 'Monsoon' }));
      if ((await page.getByRole('button', { name: 'Monsoon' }).getAttribute('aria-pressed')) !== 'true') problems.push('choosing Monsoon did not stick');
      await press(page.getByRole('button', { name: 'Test: 3 s' }));
      if ((await time()) !== '00:03') problems.push(`the dial shows ${await time()} for a 3-second session`);
      await press(page.locator('#focus-play'));
      await page.waitForTimeout(1300);
      if ((await time()) === '00:03') problems.push('the timer did not count down after Start');
      if ((await page.locator('#focus-play').getAttribute('aria-label')) !== 'Pause the session and music') problems.push('the play button did not turn into Pause');
      if (!(await page.evaluate(() => window.__ctxs.some((c) => c.state === 'running')))) problems.push('the music did not start (no running audio context)');
      await page.screenshot({ path: join(OUT, `focus-running-${page.viewportSize().width}.png`) });
      await page.waitForTimeout(2600);
      if (!(await page.getByRole('heading', { name: 'Session complete' }).count())) problems.push('the session did not end with "Session complete"');
      const focused = await page.evaluate(() => document.activeElement?.textContent?.trim());
      if (focused !== 'Back to the task') problems.push(`after the session, focus is on "${focused}", expected "Back to the task"`);
      await page.screenshot({ path: join(OUT, `focus-done-${page.viewportSize().width}.png`) });
      await press(page.getByRole('button', { name: 'Another session' }));
      if ((await time()) !== '00:03') problems.push('"Another session" did not reset the timer');
      await press(page.locator('.focus-toggle input'));
      if ((await page.evaluate(() => localStorage.getItem('pk-sounds'))) !== 'on') problems.push('the sounds setting was not saved');
    } },
  // The task wheel: keyboard turns it, the centred card takes its department colour, Enter/Open
  // opens the task page, Back returns to the wheel, the filter and list view work by tap.
  { name: 'work-wheel', path: '/work', session: true, act: async (page, problems) => {
    const phone = page.viewportSize().width < 600;
    const press = async (loc, step) => {
      try { if (phone) await loc.tap({ timeout: 8000 }); else await loc.click({ timeout: 8000 }); }
      catch (e) {
        await page.screenshot({ path: join(OUT, `work-wheel-failed-${page.viewportSize().width}.png`) });
        throw new Error(`${step}: ${e.message.split('\n').filter((l) => /intercepts|Timeout/.test(l)).slice(0, 2).join(' | ')}`);
      }
      await page.waitForTimeout(500);
    };
    const centred = () => page.locator('.wcard.is-centered .wcard-title').textContent();
    const options = await page.getByRole('option').count();
    if (options !== 4) problems.push(`wheel shows ${options} tasks, expected the 4 open ones`);
    // Late work comes first (audit, 12 Dec 2026): the overdue proofread, then changes requested.
    if ((await centred()) !== 'Proofread the volunteer handbook') problems.push(`wheel starts on "${await centred()}", expected the overdue task`);
    await page.locator('.wheel').focus();
    await page.keyboard.press('ArrowDown'); await page.waitForTimeout(700);
    const second = await centred();
    if (second === 'Proofread the volunteer handbook') problems.push('ArrowDown did not turn the wheel');
    const lit = await page.evaluate(() => {
      const on = document.querySelector('.wcard.is-centered'); const off = document.querySelector('.wcard:not(.is-centered)');
      return !!on && !!off && getComputedStyle(on).backgroundColor !== getComputedStyle(off).backgroundColor;
    });
    if (!lit) problems.push('the centred card is not lit in its department colour');
    if (!(await page.locator('.wheel-now strong').textContent()).includes(second ?? '')) problems.push('the "now" bar does not follow the wheel');
    await page.keyboard.press('Enter'); await page.waitForTimeout(500);
    if (!page.url().includes('?task=')) problems.push('Enter did not open the task');
    if ((await page.locator('.task-hero h1').textContent()) !== second) problems.push('the opened task is not the centred one');
    problems.push(...(await page.evaluate(measure)).problems.map((p) => `task page: ${p}`));
    await page.screenshot({ path: join(OUT, `work-task-${page.viewportSize().width}.png`), fullPage: true });
    // Two panes (820px and up, laptops, tablets, open folding phones): the task sits on the page beside
    // the wheel, and follows it. Narrower: its own page.
    if (page.viewportSize().width >= 820) {
      if (await page.locator('dialog.task-drawer[open]').count()) problems.push('the task opened in a drawer on a laptop');
      if (!(await page.evaluate(() => document.activeElement?.matches('.work-task .task-hero h1')))) problems.push('Enter did not move to the task beside the wheel');
      await page.locator('.work-task textarea').first().fill('A note I have not sent');
      await page.locator('.wheel').focus(); await page.keyboard.press('ArrowUp'); await page.waitForTimeout(700);
      if (page.url().includes('?task=')) problems.push('turning the wheel kept the old task in the address');
      if ((await page.locator('.task-hero h1').textContent()) !== (await centred())) problems.push('the task beside the wheel does not follow it');
      if (await page.locator('.wheel').evaluate((w) => document.activeElement !== w)) problems.push('turning the wheel lost the keyboard focus');
      await page.keyboard.press('ArrowDown'); await page.waitForTimeout(700);
      if ((await page.locator('.work-task textarea').first().inputValue()) !== 'A note I have not sent') problems.push('the unsent note was lost when the wheel turned');
      return;
    }
    if (await page.locator('dialog.task-drawer[open]').count()) problems.push('the task opened in a drawer on a phone');
    await press(page.getByRole('link', { name: /All tasks/ }), 'All tasks link');
    if (page.url().includes('?task=')) problems.push('closing the task did not return to the wheel');
    if ((await centred()) !== second) {
      const state = await page.evaluate(() => { const w = document.querySelector('.wheel'); return { top: w?.scrollTop, active: w?.getAttribute('aria-activedescendant'), url: location.href }; });
      problems.push(`the wheel did not keep its place after coming back (centred "${await centred()}", expected "${second}", ${JSON.stringify(state)})`);
    }
    const wide = await page.evaluate(() => {
      const vw = document.documentElement.clientWidth;
      const out = [...document.querySelectorAll('body *')].filter((e) => e.getBoundingClientRect().right > vw + 1)
        .map((e) => `${e.tagName.toLowerCase()}.${[...e.classList].join('.')}:${Math.round(e.getBoundingClientRect().right)}`);
      return { vw, sw: document.documentElement.scrollWidth, sx: window.scrollX, out: out.slice(0, 6) };
    });
    if (wide.sw > wide.vw + 1 || wide.sx) problems.push(`sideways overflow after returning: ${JSON.stringify(wide)}`);
    await press(page.getByRole('button', { name: /^Open/ }), 'Open button');
    if (!page.url().includes('?task=')) problems.push('the Open button did not open the task');
    await page.goBack(); await page.waitForTimeout(500);
    await press(page.getByRole('button', { name: 'PR and Outreach' }), 'department filter');
    if ((await page.getByRole('option').count()) !== 1) problems.push('the department filter did not narrow the wheel');
    await press(page.getByRole('button', { name: 'All', exact: true }), 'All filter');
    await press(page.getByRole('button', { name: 'List' }), 'List view');
    if ((await page.locator('.task-row').count()) !== 4) problems.push('list view does not show the 4 open tasks');
    await page.screenshot({ path: join(OUT, `work-list-${page.viewportSize().width}.png`), fullPage: true });
    await press(page.locator('.task-row').first(), 'list row');
    if (!page.url().includes('?task=WA-1')) problems.push('tapping a list row did not open that task');
    await page.goBack(); await page.waitForTimeout(400);
    await press(page.getByRole('button', { name: 'Wheel' }), 'Wheel view');
  } },
  // Drives: say you're going, confirm, pull out, send feedback, plan a drive.
  { name: 'drives', path: '/drives', session: true, wait: 1500 },
  { name: 'drives-weather', path: '/drives', session: true, wait: 1500, tables: { drives: TABLES.drives.map((d) => (d.drive_id === 'DRV-3' ? d : { ...d, lat: d.drive_id === 'DRV-2' ? 28.823456 : 18.523456, lng: 73.856789 })) },
    act: async (page, problems) => {
      const asked = page.weatherAsked ?? [];
      await page.getByRole('link', { name: /^Run this drive.*Reading circle/ }).click();
      // The list shows forecasts too, so wait for the drive's own page before reading one.
      await page.getByRole('link', { name: 'Back to all drives' }).waitFor({ timeout: 10000 });
      const wx = page.getByRole('group', { name: 'Weather during the drive' });
      await wx.waitFor({ timeout: 5000 }).catch(() => problems.push('no forecast on the drive desk'));
      const desk = (await wx.textContent().catch(() => '')) ?? '';
      for (const t of ['Thunderstorm possible', 'Heavy rain likely', 'Very hot', 'keep the books covered', '33 to 36°C, feels like 42°C, 80% chance of rain, about 16.2 mm']) if (!desk.includes(t)) problems.push('the desk does not say ' + t);
      await page.screenshot({ path: join(OUT, `drive-weather-desk-${page.viewportSize().width}.png`) });
      await page.getByRole('link', { name: 'Back to all drives' }).click();
      const calm = page.locator('article', { hasText: 'Volfest helpers' }).getByRole('group', { name: 'Weather during the drive' });
      await calm.waitFor({ timeout: 5000 }).catch(() => problems.push('no forecast on a calm card'));
      const text = (await calm.textContent().catch(() => '')) ?? '';
      if (!text.includes('21 to 24°C, dry') || /likely|hot/i.test(text)) problems.push('the calm card says ' + text);
      await wx.nth(1).waitFor({ timeout: 5000 }).catch(() => {});
      if (await wx.count() !== 2) problems.push(`${await wx.count()} cards show a forecast, not 2: one drive has no pin and one is ten days away`);
      const links = await page.getByRole('link', { name: 'Weather data by Open-Meteo.com' }).count();
      if (links !== 2) problems.push('the weather credit is missing');
      if (asked.some((q) => !/^\d+\.\d\d$/.test(q.get('latitude')) || !/^\d+\.\d\d$/.test(q.get('longitude')))) problems.push('the exact pin was sent');
      if (asked.some((q) => !/^\d{4}-\d\d-\d\dT\d\d:00$/.test(q.get('start_hour')) || q.get('end_hour') <= q.get('start_hour'))) problems.push('the hours asked for are wrong');
      if (asked.length !== 2) problems.push(`asked ${asked.length} times, not once for each drive`);
    } },
  // Feature B: as Content Writing's manager, accept an incoming request; fix and resend a returned one.
  { name: 'requests', path: '/requests', session: true, wait: 1500, roles: [{ roleCode: 'department_manager', departmentId: 'content_writing' }], act: async (page, problems) => {
    const incoming = (await page.getByRole('region', { name: /For your department/ }).textContent().catch(() => '')) ?? '';
    if (!incoming.includes('Press release for the library launch') || !incoming.includes('Reply due in')) problems.push('the incoming request is wrong');
    const outgoing = (await page.getByRole('region', { name: /Sent by your department/ }).textContent().catch(() => '')) ?? '';
    if (!outgoing.includes('Say which city and which age group')) problems.push('the returned request does not say what was missing');
    const closed = (await page.getByRole('region', { name: /Delivered or withdrawn/ }).textContent().catch(() => '')) ?? '';
    if (!closed.includes('Captions for the drive photos') || !closed.includes('Open the files')) problems.push('the delivered request is wrong');
    await page.getByRole('button', { name: 'Accept' }).click();
    await page.getByLabel('Owner').selectOption('PK-MBR-SYNTH02');
    await page.getByRole('button', { name: 'Accept' }).click();
    await page.getByText('Request accepted.').first().waitFor({ state: 'attached', timeout: 3000 }).catch(() => problems.push('no confirmation after accepting'));
    const accept = (page.rpcCalls ?? []).find((c) => c.name === 'accept_department_request');
    if (accept?.body.p_request_id !== 'REQ-1' || accept?.body.p_owner_member_id !== 'PK-MBR-SYNTH02') problems.push(`accepting sent ${JSON.stringify(accept?.body)}`);
    await page.getByRole('button', { name: 'Fix and send again' }).click();
    await page.getByLabel('Brief (20+ characters)').fill('A school librarian in Delhi whose school serves ages 8 to 12, for the blog.');
    await page.getByRole('button', { name: 'Send again' }).click();
    const resend = (page.rpcCalls ?? []).find((c) => c.name === 'resend_department_request');
    if (resend?.body.p_request_id !== 'REQ-2' || !String(resend?.body.p_brief).includes('Delhi')) problems.push(`resending sent ${JSON.stringify(resend?.body)}`);
  } },
  // Getting started: the tour follows the pages this person can open, with practice tips.
  { name: 'guide', path: '/guide', session: true, wait: 1200, departments: ['practice_writing', 'practice_design'], act: async (page, problems) => {
    const text = (await page.locator('main').textContent().catch(() => '')) ?? '';
    if (!text.includes('Try it in the practice area')) problems.push('the practice note is missing');
    if (!text.includes('Executive Council and Managing Trustees') || !text.includes('Tag “a sponsor offered')) problems.push('the board part is missing');
    if (text.includes('Workflow approvals')) problems.push('approval steps shown to someone who is not HR or IO');
  } },
  // Portal manual: opens on your own roles, searches every task, and shows every role on request.
  { name: 'manual', path: '/manual?view=manual', session: true, wait: 1200, act: async (page, problems) => {
    const main = page.locator('main');
    const text = (await main.textContent().catch(() => '')) ?? '';
    if (!text.includes('Portal manual') || !text.includes('Contents')) problems.push('the manual or its contents is missing');
    if (!text.includes('Executive Council and Managing Trustees')) problems.push('the board part is missing for a council member');
    await page.getByLabel('Search the manual').fill('15 minutes');
    await page.waitForTimeout(200);
    const found = (await main.textContent().catch(() => '')) ?? '';
    if (!found.includes('On the day: arrive on time') || found.includes('Ask for leave')) problems.push('search does not narrow to the 15-minute rule');
    await page.getByLabel('Search the manual').fill('');
  } },
  { name: 'manual-volunteer', path: '/manual?view=manual', session: true, wait: 1200, profile: PERSONAS.volunteer, act: async (page, problems) => {
    const main = page.locator('main');
    const text = (await main.textContent().catch(() => '')) ?? '';
    if (!text.includes('Go on a drive') || !text.includes('Ask for leave')) problems.push('the member tasks are missing');
    if (text.includes('Invite several people at once')) problems.push('HR tasks shown to a volunteer before Every role');
    await page.getByRole('button', { name: 'Every role' }).click();
    await page.waitForTimeout(200);
    const all = (await main.textContent().catch(() => '')) ?? '';
    if (!all.includes('Invite several people at once') || !all.includes('Big events: the event timeline')) problems.push('Every role does not show the other roles');
  } },
  // Workflow builder: as HR, approve a proposal; as the board, design a new workflow.
  { name: 'workflows', path: '/workflows', session: true, wait: 1500, roles: [{ roleCode: 'hr_admin', departmentId: null }], act: async (page, problems) => {
    const pending = (await page.getByRole('region', { name: /Waiting for approval/ }).textContent().catch(() => '')) ?? '';
    if (!pending.includes('School outreach') || !pending.includes('approved by Synthetic IO') || !pending.includes('Human Resources: waiting')) problems.push('the pending proposal is wrong');
    const back = (await page.getByRole('region', { name: /Sent back/ }).textContent().catch(() => '')) ?? '';
    if (!back.includes('Add a proofreading stage')) problems.push('the returned proposal does not say why');
    await page.getByRole('button', { name: 'Approve' }).click();
    await page.getByLabel('Policy note (optional)').fill('Outreach policy section 2 updated.');
    await page.getByRole('button', { name: 'Approve' }).click();
    await page.getByText('Approved for Human Resources.').first().waitFor({ state: 'attached', timeout: 3000 }).catch(() => problems.push('no confirmation after approving'));
    const approve = (page.rpcCalls ?? []).find((c) => c.name === 'approve_workflow');
    if (approve?.body.p_proposal_id !== 'WFP-1' || approve?.body.p_side !== 'hr') problems.push(`approving sent ${JSON.stringify(approve?.body)}`);
    await page.getByRole('button', { name: 'Design a workflow' }).click();
    await page.getByLabel(/^Name/).fill('Blog post');
    await page.getByLabel('What it’s for').fill('Researched articles for the website blog.');
    await page.getByLabel('Stage 1', { exact: true }).fill('Research');
    await page.getByLabel('Stage 2', { exact: true }).fill('Draft');
    await page.getByRole('button', { name: 'Add a detail' }).click();
    await page.getByLabel('Detail 1', { exact: true }).fill('Audience');
    await page.getByLabel('Kind').selectOption('select');
    await page.getByLabel('Choices').fill('Children\nParents');
    await page.getByRole('button', { name: 'Send for approval' }).click();
    const propose = (page.rpcCalls ?? []).find((c) => c.name === 'propose_workflow');
    const b = propose?.body ?? {};
    if (b.p_department_id !== 'content_writing' || b.p_stages?.[1]?.label !== 'Draft' || b.p_fields?.[0]?.options?.[1] !== 'Parents') problems.push(`proposing sent ${JSON.stringify(b)}`);
  } },
  // Feature F: the Council member's own KPI, a manager's KPIs to mark, a department report to review,
  // and a standing KPI HR proposed waiting for the Council.
  { name: 'reports', path: '/reports', session: true, wait: 1500, rpcs: {
    city_pipeline_summary: [{ place_id: 'PLC-5', name: 'Synthetic Pilot Town', state_name: 'Synthetic State', stage_start: 2, stage_end: 3, paused: false,
      moves: 1, sites_added: 2, drives_held: 3, volunteers: 14 }],
    kpi_board: [
      { item_id: 'KPI-1', member_id: 'PK-MBR-SYNTH01', display_name: 'Synthetic Council Member', role_code: 'executive_council', department_id: null,
        kpi_id: 'KPD-1', title: 'Board issues answered quickly', target: 'Most board issues answered within a day', kind: 'counted',
        metric_code: 'issues_first_response_24h_pct', comparator: '>=', threshold: 80, live_value: 92.5, suggested: 'met',
        holder_done_at: null, holder_link: null, holder_note: null, mark: null, mark_reason: null, marked_at: null, fix_text: null,
        fix_due: null, fix_assignment_id: null, is_mine: true, can_mark: false, locked: false },
      { item_id: 'KPI-2', member_id: 'PK-MBR-SYNTH07', display_name: 'Synthetic Manager', role_code: 'department_manager', department_id: 'content_writing',
        kpi_id: 'KPD-2', title: 'Reviews within 48 hours', target: 'Nine in ten submissions reviewed within 48 hours', kind: 'counted',
        metric_code: 'reviews_48h_pct', comparator: '>=', threshold: 90, live_value: 61, suggested: 'missed',
        holder_done_at: null, holder_link: null, holder_note: 'Two reviewers were away.', mark: null, mark_reason: null, marked_at: null,
        fix_text: null, fix_due: null, fix_assignment_id: null, is_mine: false, can_mark: true, locked: true },
      { item_id: 'KPI-3', member_id: 'PK-MBR-SYNTH07', display_name: 'Synthetic Manager', role_code: 'department_manager', department_id: 'content_writing',
        kpi_id: null, title: 'Style guide refreshed', target: 'Publish the new style guide', kind: 'checked', metric_code: null,
        comparator: null, threshold: null, live_value: null, suggested: null, holder_done_at: '2026-12-03T10:00:00Z',
        holder_link: 'https://example.org/style', holder_note: null, mark: 'met', mark_reason: 'Published on time.', marked_at: '2026-12-04T10:00:00Z',
        fix_text: null, fix_due: null, fix_assignment_id: null, is_mine: false, can_mark: false, locked: true }
    ],
    kpi_reviewees: [{ member_id: 'PK-MBR-SYNTH07', display_name: 'Synthetic Manager', role_code: 'department_manager', department_id: 'content_writing' }],
    // One month for the Reports list; three months (one missing) for Trends, which asks for every month.
    monthly_reports_list: (b) => [{
      report_id: 'MR-1', department_id: 'content_writing', period: '2026-12-01', author_member_id: 'PK-MBR-SYNTH07', author_name: 'Synthetic Manager',
      author_role: 'department_manager', numbers: { tasks_assigned: 14, tasks_approved: 11, tasks_overdue: 2, reviews_48h_pct: 61, hours_approved: 42.5 },
      kpis: [{ itemId: 'KPI-3', title: 'Style guide refreshed', kind: 'checked', value: null, done: true, note: null }],
      issues_line: 'One reviewer short until mid-month.', focus: 'Clear the review backlog.', due_on: '2027-01-04', sent_at: '2027-01-02T09:00:00Z',
      reviewed_at: null, reviewer_name: null, review_note: null, is_mine: false, can_review: true
    }, ...(b?.p_period === null ? [['2026-10-01', 9, 48], ['2026-08-01', 6, 75]].map(([period, assigned, pct], i) => ({
      report_id: 'MR-OLD' + i, department_id: 'content_writing', period, author_member_id: 'PK-MBR-SYNTH07', author_name: 'Synthetic Manager',
      author_role: 'department_manager', numbers: { tasks_assigned: assigned, reviews_48h_pct: pct }, kpis: [], issues_line: 'Steady.', focus: 'Keep going.',
      due_on: period, sent_at: period + 'T09:00:00Z', reviewed_at: period + 'T10:00:00Z', reviewer_name: 'Synthetic Director', review_note: 'Fine.',
      is_mine: false, can_review: false })) : [])]
  }, tables: {
    kpi_definitions: [{ kpi_id: 'KPD-9', holder_role: 'department_manager', department_id: null, title: 'Tasks have deadlines',
      target: 'Every task carries a deadline', kind: 'counted', metric_code: 'tasks_with_deadline_pct', comparator: '>=', threshold: 95,
      status: 'proposed', proposed_by_member_id: 'PK-MBR-SYNTH02', proposed_at: '2026-12-01T09:00:00Z', decision_note: null }]
  }, act: async (page, problems) => {
    const mine = (await page.getByRole('region', { name: /Your KPIs for/ }).textContent().catch(() => '')) ?? '';
    if (!mine.includes('Board issues answered quickly') || !mine.includes('92.5%') || !mine.includes('Met')) problems.push(`own KPI wrong: ${mine.slice(0, 120)}`);
    if (mine.includes('Reviews within 48 hours')) problems.push('someone else’s KPI shown under My KPIs');
    await page.getByRole('button', { name: /^To review/ }).click();
    const card = (await page.getByRole('region', { name: /Synthetic Manager/ }).textContent().catch(() => '')) ?? '';
    if (!card.includes('61%') || !card.includes('Two reviewers were away') || !card.includes('Published on time.')) problems.push(`review card wrong: ${card.slice(0, 160)}`);
    await page.getByRole('button', { name: 'Mark Met or Missed' }).click();
    await page.getByLabel('One-line reason').fill('Reviews slipped while two reviewers were away.');
    await page.getByLabel('The fix').fill('Add a second reviewer for the backlog.');
    await page.getByRole('button', { name: 'Save the mark' }).click();
    await page.getByText('Marked Missed; the fix is now a task.').first().waitFor({ state: 'attached', timeout: 3000 }).catch(() => problems.push('no confirmation after marking'));
    const mark = (page.rpcCalls ?? []).find((c) => c.name === 'mark_kpi')?.body ?? {};
    if (mark.p_item_id !== 'KPI-2' || mark.p_mark !== 'missed' || mark.p_fix_owner !== 'PK-MBR-SYNTH07' || !mark.p_fix_due) problems.push(`marking sent ${JSON.stringify(mark)}`);
    await page.getByRole('group', { name: 'Section' }).getByRole('button', { name: 'Reports' }).click();
    const table = page.getByRole('region', { name: 'City pipeline', exact: true });
    await table.getByText('Synthetic Pilot Town').first().waitFor({ timeout: 8000 }).catch(() => {});   // the section shows before its rows
    const pipeline = (await table.textContent({ timeout: 6000 }).catch(() => '')) ?? '';
    for (const t of ['Synthetic Pilot Town', 'Set up', 'Pilot', '14']) if (!pipeline.includes(t)) problems.push(`the city pipeline does not show ${t}`);
    const report = (await page.getByRole('region', { name: /report,/ }).textContent().catch(() => '')) ?? '';
    if (!report.includes('One reviewer short') || !report.includes('Clear the review backlog') || !report.includes('on time')) problems.push(`report wrong: ${report.slice(0, 160)}`);
    await page.getByLabel('Review note').fill('Backlog plan agreed.');
    await page.getByRole('button', { name: 'Send review' }).click();
    const review = (page.rpcCalls ?? []).find((c) => c.name === 'review_monthly_report')?.body ?? {};
    if (review.p_report_id !== 'MR-1' || review.p_note !== 'Backlog plan agreed.') problems.push(`review sent ${JSON.stringify(review)}`);
    // Save as PDF prints only this report (the dialog itself cannot open here, so print is stubbed).
    await page.evaluate(() => { window.print = () => { window.__printed = document.documentElement.hasAttribute('data-print-report') && document.querySelectorAll('.report-card.is-printing').length === 1 ? document.title : 'wrong'; }; });
    await page.getByRole('button', { name: 'Save as PDF' }).first().click();
    const printed = await page.evaluate(() => window.__printed);
    if (!/report, December 2026/.test(printed ?? '')) problems.push('Save as PDF did not print just the report: ' + printed);
    // Trends: a chart per headline number across the months, a gap where no report was sent.
    await page.getByRole('group', { name: 'Section' }).getByRole('button', { name: 'Trends' }).click();
    await page.locator('figure.trend').first().waitFor({ timeout: 5000 }).catch(() => {});
    if ((await page.locator('figure.trend').count()) !== 8) problems.push('Trends does not chart the 8 headline numbers');
    const tasks = page.locator('figure.trend', { hasText: 'Tasks assigned' });
    if (!((await tasks.locator('.trend-value').textContent()) ?? '').includes('14')) problems.push('the Tasks assigned chart does not lead with the latest month');
    if ((await tasks.locator('.trend-dot').count()) !== 3) problems.push('the Tasks assigned chart does not have a point per sent month');
    await page.screenshot({ path: join(OUT, `report-trends-${page.viewportSize().width}.png`), fullPage: false });
    await page.getByRole('group', { name: 'Show as' }).getByRole('button', { name: 'Table' }).click();
    const grid = (await page.getByRole('region', { name: /numbers by month/ }).textContent().catch(() => '')) ?? '';
    if (!grid.includes('not sent') || !grid.includes('August 2026')) problems.push('the Trends table does not show every month: ' + grid.slice(0, 120));
    await page.getByRole('button', { name: 'Standing KPIs' }).click();
    await page.getByRole('button', { name: 'Approve' }).click();
    const decide = (page.rpcCalls ?? []).find((c) => c.name === 'decide_kpi')?.body ?? {};
    if (decide.p_kpi_id !== 'KPD-9' || decide.p_approve !== true) problems.push(`approving sent ${JSON.stringify(decide)}`);
  } },
  // Feature D: the pipeline, what needs attention, a partner's record with what its next stage needs,
  // logging a contact, and adding a partner past the duplicate check.
  // Press releases (migration 9200): the stage track, passing an edited release to the Council, the
  // approved one's Mark distributed, and the coverage log with its tone in words.
  { name: 'press', path: '/press', session: true, wait: 1500, rpcs: {
    press_board: { canWrite: true, canEdit: true, canApprove: true, releases: [
      { releaseId: 'PRS-1', title: 'Synthetic library opens', summary: 'A synthetic summary of the opening.', draftLink: 'https://example.org/draft1',
        partnerId: null, partnerName: null, status: 'editing', authorId: 'PK-MBR-SYNTH07', authorName: 'Synthetic Manager', editorName: null,
        editedAt: null, approverName: null, decidedAt: null, lastNote: null, lastNoteBy: null, distributedOn: null, distributedNote: null,
        updatedAt: '2026-12-10T10:00:00Z', canSteer: false, canEdit: true, canDecide: false },
      { releaseId: 'PRS-2', title: 'Synthetic reading week', summary: 'A second synthetic summary.', draftLink: 'https://example.org/draft2',
        partnerId: null, partnerName: 'Synthetic Valley School', status: 'approved', authorId: 'PK-MBR-SYNTH01', authorName: 'Synthetic Council Member',
        editorName: 'Synthetic Editor', editedAt: '2026-12-08T10:00:00Z', approverName: 'Synthetic Trustee', decidedAt: '2026-12-09T10:00:00Z',
        lastNote: null, lastNoteBy: null, distributedOn: null, distributedNote: null, updatedAt: '2026-12-09T10:00:00Z',
        canSteer: true, canEdit: false, canDecide: false }],
    coverage: [{ coverageId: 'COV-1', outlet: 'Synthetic Daily', publishedOn: '2026-12-05', link: 'https://example.org/story', tone: 'negative',
      releaseId: null, releaseTitle: null, partnerName: null, note: null, loggedByName: 'Synthetic Manager', canRemove: false }] }
  }, act: async (page, problems) => {
    const first = page.getByRole('article', { name: 'Synthetic library opens' });
    const now = (await first.locator('[aria-current="step"]').textContent().catch(() => '')) ?? '';
    if (now !== 'Content Writing') problems.push('the stage track does not mark Content Writing as the current step: ' + now);
    await first.getByRole('button', { name: 'Pass to the Council' }).click();
    const pass = (page.rpcCalls ?? []).find((c) => c.name === 'edit_press_release')?.body ?? {};
    if (pass.p_release_id !== 'PRS-1' || pass.p_pass !== true) problems.push('passing to the Council sent ' + JSON.stringify(pass));
    if (!(await page.getByRole('article', { name: 'Synthetic reading week' }).getByRole('button', { name: 'Mark distributed' }).isVisible())) problems.push('an approved release has no Mark distributed');
    await page.screenshot({ path: join(OUT, `press-releases-${page.viewportSize().width}.png`), fullPage: true });
    await page.getByRole('group', { name: 'Show' }).getByRole('button', { name: 'Coverage log' }).click();
    const log = (await page.getByRole('list', { name: 'Coverage log' }).textContent().catch(() => '')) ?? '';
    if (!log.includes('Synthetic Daily') || !log.includes('Negative')) problems.push('the coverage log does not show the outlet and its tone: ' + log.slice(0, 120));
  } },
  // Website blogs (migration 20270125000100): writing with a paste from Google Docs, a photo, saving as
  // it is typed and sending; a head publishing one that shows children; and the list.
  ...blogScenarios(),
  // KPIs for ordinary members (migration 9300): a head marks and sets; a member adds a line of context.
  { name: 'member-kpis', path: '/kpis', session: true, wait: 1500, profile: PERSONAS.head, rpcs: {
    member_kpi_board: { period: '2026-12-01', eligible: false, canTemplates: false, markOpens: '2026-01-01', mine: [], totals: null,
      departments: [{ departmentId: 'content_writing', name: 'Content Writing', canSet: true,
        templates: [
          { templateId: 'MKT-1', title: 'Finish tasks', target: 'Three or more tasks approved', kind: 'counted', metricCode: 'tasks_finished', comparator: '>=', threshold: 3 },
          { templateId: 'MKT-2', title: 'Join a drive', target: 'Attend one drive', kind: 'counted', metricCode: 'drives_attended', comparator: '>=', threshold: 1 },
          { templateId: 'MKT-3', title: 'Style guide read', target: 'Read the new style guide', kind: 'checked', metricCode: null, comparator: null, threshold: null },
          { templateId: 'MKT-4', title: 'Nothing overdue', target: 'No task past its date', kind: 'counted', metricCode: 'tasks_overdue', comparator: '<=', threshold: 0 }],
        members: [
          { memberId: 'PK-MBR-SYNTH21', name: 'Synthetic Writer', items: [
            { itemId: 'MKI-1', templateId: 'MKT-1', title: 'Finish tasks', target: 'Three or more tasks approved', kind: 'counted', metricCode: 'tasks_finished',
              comparator: '>=', threshold: 3, note: 'Two pieces waited on the editor.', mark: null, markedAt: null, value: 2 },
            { itemId: 'MKI-2', templateId: 'MKT-2', title: 'Join a drive', target: 'Attend one drive', kind: 'counted', metricCode: 'drives_attended',
              comparator: '>=', threshold: 1, note: null, mark: 'met', markedAt: '2026-12-28T10:00:00Z', value: 1 },
            { itemId: 'MKI-3', templateId: 'MKT-3', title: 'Style guide read', target: 'Read the new style guide', kind: 'checked', metricCode: null,
              comparator: null, threshold: null, note: null, mark: null, markedAt: null, value: null }] },
          { memberId: 'PK-MBR-SYNTH22', name: 'Synthetic Newcomer', items: [] }] }] }
  }, act: async (page, problems) => {
    await page.getByRole('group', { name: 'Mark Finish tasks' }).getByRole('button', { name: 'Missed' }).click();
    const mark = (page.rpcCalls ?? []).find((c) => c.name === 'mark_member_kpi')?.body ?? {};
    if (mark.p_item_id !== 'MKI-1' || mark.p_mark !== 'missed') problems.push('marking sent ' + JSON.stringify(mark));
    await page.screenshot({ path: join(OUT, `member-kpis-head-${page.viewportSize().width}.png`), fullPage: true });
    await page.getByRole('button', { name: 'Set KPIs' }).click();
    const sheet = page.getByRole('dialog');
    for (const name of ['Finish tasks', 'Join a drive', 'Style guide read']) await sheet.getByRole('checkbox', { name: new RegExp(name) }).check();
    await sheet.getByRole('button', { name: 'Save KPIs' }).click();
    const set = (page.rpcCalls ?? []).find((c) => c.name === 'set_member_kpis')?.body ?? {};
    if (set.p_member_id !== 'PK-MBR-SYNTH22' || (set.p_template_ids ?? []).length !== 3) problems.push('setting KPIs sent ' + JSON.stringify(set));
  } },
  { name: 'member-kpis-mine', path: '/kpis', session: true, wait: 1500, profile: PERSONAS.volunteer, rpcs: {
    member_kpi_board: { period: '2026-12-01', eligible: true, canTemplates: false, markOpens: '2026-12-25', departments: [], totals: null, mine: [
      { itemId: 'MKI-1', templateId: 'MKT-1', title: 'Finish tasks', target: 'Three or more tasks approved', kind: 'counted', metricCode: 'tasks_finished',
        comparator: '>=', threshold: 3, note: null, mark: null, markedAt: null, value: 2, departmentId: 'content_writing' },
      { itemId: 'MKI-2', templateId: 'MKT-2', title: 'Join a drive', target: 'Attend one drive', kind: 'counted', metricCode: 'drives_attended',
        comparator: '>=', threshold: 1, note: null, mark: 'met', markedAt: '2026-12-28T10:00:00Z', value: 1, departmentId: 'content_writing' },
      { itemId: 'MKI-3', templateId: 'MKT-3', title: 'Style guide read', target: 'Read the new style guide', kind: 'checked', metricCode: null,
        comparator: null, threshold: null, note: null, mark: null, markedAt: null, value: null, departmentId: 'content_writing' }] }
  }, act: async (page, problems) => {
    if (await page.getByRole('group', { name: 'Section' }).count()) problems.push('a member sees sections beyond their own KPIs');
    const tile = page.locator('.kpi-tile').filter({ hasText: 'Finish tasks' });
    await tile.getByRole('textbox').fill('Two pieces waited on the editor.');
    await tile.getByRole('button', { name: 'Save' }).click();
    const saved = () => (page.rpcCalls ?? []).find((c) => c.name === 'note_member_kpi')?.body;
    for (let i = 0; i < 30 && !saved(); i++) await page.waitForTimeout(100);   // the save leaves a moment after the click
    const note = saved() ?? {};
    if (note.p_item_id !== 'MKI-1' || !note.p_note) problems.push('the note sent ' + JSON.stringify(note));
    if (await page.locator('.kpi-tile').filter({ hasText: 'Join a drive' }).getByRole('textbox').count()) problems.push('a marked KPI still takes a note');
    await page.screenshot({ path: join(OUT, `member-kpis-mine-${page.viewportSize().width}.png`), fullPage: true });
  } },
  { name: 'partners', path: '/partners', session: true, wait: 1500, rpcs: {
    partner_board: [
      { partner_id: 'PTR-1', name: 'Synthetic Valley School', kind: 'school', city: 'Pune', stage: 5, closed: false, closed_reason: null,
        owner_member_id: 'PK-MBR-SYNTH01', owner_name: 'Synthetic Council Member', next_step: 'Send the revised proposal', next_step_due: '2026-12-01',
        last_contact_on: '2026-11-28', last_checkin_on: null, volunteers_needed: 10, capacity_volunteers: null, agreement_kind: null,
        mou_status: null, mou_ends_on: null, overdue: true, checkin_due: false, mou_ending: false, is_mine: true, can_edit: true,
        updated_at: '2026-11-28T10:00:00Z' },
      { partner_id: 'PTR-2', name: 'Synthetic Learning Trust', kind: 'ngo', city: 'Mumbai', stage: 8, closed: false, closed_reason: null,
        owner_member_id: 'PK-MBR-SYNTH07', owner_name: 'Synthetic Manager', next_step: null, next_step_due: null, last_contact_on: '2026-10-20',
        last_checkin_on: '2026-10-20', volunteers_needed: 6, capacity_volunteers: 9, agreement_kind: 'mou', mou_status: 'approved',
        mou_ends_on: '2026-12-30', overdue: false, checkin_due: true, mou_ending: true, is_mine: false, can_edit: true, updated_at: '2026-10-20T10:00:00Z' },
      { partner_id: 'PTR-3', name: 'Synthetic Old College', kind: 'college', city: 'Pune', stage: 3, closed: true, closed_reason: 'went_quiet',
        owner_member_id: 'PK-MBR-SYNTH07', owner_name: 'Synthetic Manager', next_step: null, next_step_due: null, last_contact_on: null,
        last_checkin_on: null, volunteers_needed: null, capacity_volunteers: null, agreement_kind: null, mou_status: null, mou_ends_on: null,
        overdue: false, checkin_due: false, mou_ending: false, is_mine: false, can_edit: true, updated_at: '2026-09-01T10:00:00Z' }
    ],
    partner_detail: {
      partner: { partner_id: 'PTR-1', name: 'Synthetic Valley School', kind: 'school', city: 'Pune', why: 'Near our Pune volunteers.', stage: 5,
        closed_at: null, closed_reason: null, closed_note: null, owner_member_id: 'PK-MBR-SYNTH01', owner_name: 'Synthetic Council Member',
        next_step: 'Send the revised proposal', next_step_due: '2026-12-01', age_groups: '8 to 12', children_count: 120, volunteers_needed: 10,
        preferred_days: 'Saturdays', capacity_request_id: null, capacity_volunteers: null, capacity_confirmed_at: null, capacity_confirmed_name: null,
        agreement_kind: null, agreement_link: null, mou_decision_id: null, mou_signed_link: null, mou_ends_on: null, mou_status: null, launch: {},
        last_contact_on: '2026-11-28', last_checkin_on: null, updated_at: '2026-11-28T10:00:00Z', can_edit: true, can_see_contacts: true,
        next_block: 'PARTNER_CAPACITY_REQUIRED' },
      contacts: [{ contact_id: 'PTC-1', name: 'Synthetic Head Teacher', role: 'Principal', phone: '+91 90000 00000', email: 'head@example.org', is_site_coordinator: true }],
      interactions: [{ interaction_id: 'PTI-1', kind: 'meeting', happened_on: '2026-11-28', by: 'Synthetic Council Member', summary: 'Met the head teacher',
        next_step: 'Send the revised proposal', next_step_due: '2026-12-01', is_checkin: false, logged_late: false }],
      events: [{ kind: 'stage', from_stage: 4, to_stage: 5, by: 'Synthetic Council Member', note: null, at: '2026-11-28T10:00:00Z' }],
      requests: [], drives: [], issues: []
    },
    partner_owners: [{ member_id: 'PK-MBR-SYNTH01', display_name: 'Synthetic Council Member' }, { member_id: 'PK-MBR-SYNTH07', display_name: 'Synthetic Manager' }],
    partner_duplicates: [{ partner_id: 'PTR-1', name: 'Synthetic Valley School', city: 'Pune', stage: 5, closed: false, owner_name: 'Synthetic Council Member' }],
    add_partner: { ok: true, partnerId: 'PTR-9' }
  }, act: async (page, problems) => {
    if (!(await page.locator('.stat.is-alert').count())) problems.push('the overdue next step is not flagged in the summary');
    const stage5 = (await page.getByRole('region', { name: /^Stage 5 Proposal/ }).textContent().catch(() => '')) ?? '';
    if (!stage5.includes('Synthetic Valley School') || !stage5.includes('overdue')) problems.push(`stage 5 column wrong: ${stage5.slice(0, 120)}`);
    if ((await page.getByText('Synthetic Old College').count()) > 0) problems.push('a closed partner shows in the pipeline');
    await page.getByRole('button', { name: /^Needs attention/ }).click();
    const attention = (await page.locator('.partner-list').textContent()) ?? '';
    if (!attention.includes('Synthetic Valley School') || !attention.includes('Check-in due') || !attention.includes('MoU ends')) problems.push(`attention list wrong: ${attention.slice(0, 160)}`);
    await page.getByRole('button', { name: /Synthetic Valley School/ }).click();
    const dialog = page.getByRole('dialog');
    await dialog.waitFor({ timeout: 3000 }).catch(() => problems.push('the partner did not open'));
    await dialog.getByText('Synthetic Head Teacher').first().waitFor({ timeout: 8000 }).catch(() => {});
    const record = (await dialog.textContent()) ?? '';
    if (!record.includes('Volunteer Management to confirm volunteers') || !record.includes('Synthetic Head Teacher')) problems.push(`record wrong: ${record.slice(0, 200)}`);
    if (!(await dialog.getByRole('button', { name: 'Move to Agreement' }).isDisabled())) problems.push('the stage can be moved before capacity is confirmed');
    await dialog.getByLabel('What happened, in one line').fill('Called to confirm the new timetable');
    await dialog.getByRole('button', { name: 'Log it' }).click();
    await page.waitForTimeout(300);
    const log = (page.rpcCalls ?? []).find((c) => c.name === 'log_partner_interaction')?.body ?? {};
    if (log.p_partner_id !== 'PTR-1' || log.p_kind !== 'call' || !/^\d{4}-\d{2}-\d{2}$/.test(log.p_happened_on ?? '')) problems.push(`logging sent ${JSON.stringify(log)}`);
    await dialog.getByRole('button', { name: /Close/ }).first().click();
    await page.getByRole('button', { name: 'Add a partner' }).click();
    const form = page.getByRole('dialog');
    await form.getByRole('textbox', { name: 'Name', exact: true }).fill('Synthetic Valley School');
    await form.getByRole('textbox', { name: 'City', exact: true }).fill('Pune');
    await form.getByLabel('Why this partner').click();
    await form.getByRole('region', { name: 'Possible duplicates' }).waitFor({ timeout: 3000 }).catch(() => problems.push('the duplicate check did not show'));
    if (!(await form.getByRole('button', { name: 'Add partner' }).isDisabled())) problems.push('a possible duplicate can be added without confirming');
    await form.getByLabel('This is a different partner').check();
    await form.getByRole('button', { name: 'Add partner' }).click();
    await page.waitForTimeout(300);
    const add = (page.rpcCalls ?? []).find((c) => c.name === 'add_partner')?.body ?? {};
    if (add.p_name !== 'Synthetic Valley School' || add.p_city !== 'Pune' || add.p_confirm_new !== true || add.p_kind !== 'school') problems.push(`adding sent ${JSON.stringify(add)}`);
  } },
  // Outreach tools on Partners: the message maker, the map search, the visit planner and the card reader.
  { name: 'partner-message', path: '/partners', session: true, wait: 1500, like: 'partners', act: async (page, problems) => {
    await page.getByRole('button', { name: /Synthetic Valley School/ }).first().click();
    const box = page.getByRole('dialog').getByRole('region', { name: 'Write a message' });
    await box.waitFor({ timeout: 8000 });
    const href = await box.getByRole('link', { name: 'Open in WhatsApp' }).getAttribute('href');
    if (!href?.startsWith('https://wa.me/919000000000?text=Hello%20Synthetic%20Head%20Teacher')) problems.push('the WhatsApp link is ' + href);
    await box.getByLabel('Message').selectOption('meeting');
    if (await box.getByRole('link', { name: 'Open in WhatsApp' }).count()) problems.push('a message with its [brackets] left in can be sent');
    await box.getByLabel('Message').selectOption('nudge');
    await box.scrollIntoViewIfNeeded();
    await page.screenshot({ path: join(OUT, `partner-message-maker-${page.viewportSize().width}.png`) });
    await box.getByRole('button', { name: /^Sent on WhatsApp/ }).click();
    const log = page.getByRole('dialog').getByRole('region', { name: /^Log a contact/ });
    if (await log.locator('select').first().inputValue({ timeout: 4000 }) !== 'message' || !/gentle reminder/.test(await log.getByLabel('What happened, in one line').inputValue())) problems.push('the log was not filled in from the message');
  } },
  { name: 'partner-finder', path: '/partners', session: true, wait: 1500, like: 'partners', act: async (page, problems) => {
    let asked = '';
    await page.route('https://overpass-api.de/**', (r) => { asked = new URLSearchParams(r.request().postData() ?? '').get('data') ?? '';
      return r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ elements: [
        { type: 'way', id: 2, center: { lat: 18.54, lon: 73.85 }, tags: { amenity: 'school', name: 'Synthetic Far School' } },
        { type: 'node', id: 1, lat: 18.531, lon: 73.841, tags: { amenity: 'school', name: 'Synthetic Near School', 'addr:city': 'Pune' } },
        { type: 'node', id: 3, lat: 18.55, lon: 73.86, tags: { amenity: 'school', name: 'Synthetic Valley School' } }] }) }); });
    await page.getByRole('button', { name: 'Find partners nearby' }).click();
    const d = page.getByRole('dialog');
    await d.getByLabel('Latitude').fill('18.53'); await d.getByLabel('Longitude').fill('73.84');
    await d.getByRole('button', { name: 'Search', exact: true }).click();
    await d.getByText('3 found, nearest first.').waitFor({ timeout: 5000 }).catch(() => problems.push('the search showed nothing'));
    if (!asked.includes('(around:2000,18.53000,73.84000)') || !asked.includes('school')) problems.push('the map was asked ' + asked);
    const first = (await d.locator('.nearby-row').first().textContent()) ?? '';
    if (!first.includes('Synthetic Near School')) problems.push('the nearest is not first: ' + first);
    if (!(await d.getByText('Same name in the register, Pune').count())) problems.push('a partner already in the register is not marked');
    await d.locator('.nearby-row').first().scrollIntoViewIfNeeded();
    await page.screenshot({ path: join(OUT, `partner-finder-results-${page.viewportSize().width}.png`) });
    await d.locator('.nearby-row').first().getByRole('button', { name: /^Add as partner/ }).click({ timeout: 5000 });
    const form = page.getByRole('dialog', { name: 'Add a partner' });
    if (await form.getByRole('textbox', { name: 'Name', exact: true }).inputValue() !== 'Synthetic Near School') problems.push('the form is not filled in from the map');
    await form.getByLabel('This is a different partner').check({ timeout: 4000 }).catch(() => {});
    await form.getByRole('button', { name: 'Add partner' }).click();
    await page.waitForTimeout(400);
    const pin = (page.rpcCalls ?? []).find((c) => c.name === 'set_partner_pin')?.body;
    if (pin?.p_partner_id !== 'PTR-9' || pin?.p_lat !== 18.531) problems.push('the pin sent was ' + JSON.stringify(pin));
  } },
  { name: 'visit-planner', path: '/partners', session: true, wait: 1500, like: 'partners', rpcs: { partner_pins: [
    { partner_id: 'PTR-A', name: 'Synthetic West', city: 'Pune', lat: 18.5, lng: 73.7, is_mine: true }, { partner_id: 'PTR-B', name: 'Synthetic East', city: 'Pune', lat: 18.5, lng: 73.9, is_mine: false },
    { partner_id: 'PTR-C', name: 'Synthetic Middle', city: 'Pune', lat: 18.5, lng: 73.8, is_mine: false }] }, act: async (page, problems) => {
    await page.getByRole('button', { name: 'Plan visits' }).click();
    const d = page.getByRole('dialog');
    for (const n of ['West', 'East', 'Middle']) await d.getByLabel(new RegExp('Synthetic ' + n)).check();
    const order = (await d.getByRole('region', { name: 'Best order' }).getByRole('listitem').allTextContents()).map((t) => t.match(/West|East|Middle/)?.[0]);
    if (order[1] !== 'Middle') problems.push('the order is ' + order.join());
    const href = decodeURIComponent(await d.getByRole('link', { name: 'Open the route in Google Maps' }).getAttribute('href'));
    if (!href.includes('waypoints=18.5,73.8')) problems.push('the route link is ' + href);
  } },
  { name: 'card-scan', path: '/partners', session: true, wait: 1500, like: 'partners', act: async (page, problems) => {
    // The live rule for the reader's worker, which the preview server does not send.
    const rule = (await readFile('public/_headers', 'utf8')).match(/\/ocr\/\*[\s\S]*?\n  Content-Security-Policy: (.*)/)?.[1].trim();
    if (!rule) problems.push('the card reader has no rule in _headers');
    await page.route('**/ocr/*.js', async (r) => r.fulfill({ status: 200, contentType: 'text/javascript', headers: { 'content-security-policy': rule ?? '' }, body: await readFile(join(DIST, new URL(r.request().url()).pathname)) }));
    await page.getByRole('button', { name: 'Add a partner' }).click();
    const d = page.getByRole('dialog');
    const png = await page.evaluate(() => { const c = document.createElement('canvas'); c.width = 1000; c.height = 560; const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, 1000, 560); x.fillStyle = '#111';
      [['Meera Testwala', 52], ['Principal', 34], ['Sunrise Public School', 42], ['+91 98765 43210', 34], ['meera@example.org', 34]].forEach(([t, s], i) => { x.font = s + 'px Arial'; x.fillText(t, 70, 110 + i * 88); }); return c.toDataURL('image/png').split(',')[1]; });
    await d.locator('input[type=file]').setInputFiles({ name: 'card.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
    await d.getByText('Filled in from the card').waitFor({ timeout: 60000 }).catch(async () => problems.push('the card was not read: ' + await d.locator('.card-scan').textContent()));
    const got = [await d.getByRole('textbox', { name: 'Name', exact: true }).inputValue(), ...await Promise.all(['Their name', 'Role', 'Phone', 'Email'].map((l) => d.getByLabel(l, { exact: true }).inputValue({ timeout: 2000 }).catch(() => '')))];
    if (got.join('|') !== 'Sunrise Public School|Meera Testwala|Principal|+91 98765 43210|meera@example.org') problems.push('the card was read as ' + got.join('|'));
  } },
  // Fundraising: follow-ups, contact details hidden until asked for, a private donor, logging, adding past
  // the duplicate check, answering an enquiry, and who has access. Practice mode shows its notice.
  // The public donation page: its preview in the portal's address, then the public side on a give.* address.
  { name: 'give-preview', path: '/give-preview', session: true, wait: 1500, rpcs: { give_settings: { state: 'closed', legalName: 'Synthetic Trust', deskLive: false, canChange: false } }, act: async (page, problems) => {
    const wide = () => page.evaluate(() => document.documentElement.scrollWidth > innerWidth);
    if (!(await page.getByText('Preview. Nothing is sent or saved.').count())) problems.push('the preview did not open');
    await page.getByRole('button', { name: 'Contribute ₹500' }).click();
    await page.getByLabel('Your name').fill('Sample Donor'); await page.getByLabel(/Email or phone/).fill('donor@example.org');
    if (await page.getByRole('button', { name: 'Continue' }).isEnabled()) problems.push('continued without the confirmations');
    await page.getByLabel('I am an Indian citizen').check(); await page.getByLabel('I am 18 or older').check();
    await page.getByRole('button', { name: 'Continue' }).click();
    if (await wide()) problems.push('the pay step scrolls sideways');
    await page.getByRole('button', { name: 'I have paid' }).click();
    await page.waitForTimeout(2600);
    if (!(await page.getByText('Your bookplate is ready.').count())) problems.push('no thank-you screen');
    await page.screenshot({ path: join(OUT, `give-preview-${page.viewportSize().width}.png`) });
  } },
  { name: 'give-public', path: '/give-preview', session: false, wait: 800, rpcs: {}, act: async (page, problems) => {
    const sent = []; let state = { state: 'closed' };
    await page.route('https://uicheckmock.supabase.co/rest/v1/rpc/give_public', (r) => r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(state) }));
    await page.route('https://uicheckmock.supabase.co/functions/v1/give', (r) => { if (r.request().method() === 'POST') sent.push(r.request().postDataJSON());
      return r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }, body: '{"reference":"ENQ-SYNTH1"}' }); });
    await page.route('https://challenges.cloudflare.com/**', (r) => r.fulfill({ status: 200, contentType: 'text/javascript', body: 'window.turnstile={render:(el,o)=>{setTimeout(()=>o.callback("tok"),50);return "w"},reset(){}}' }));
    const home = `http://give.localhost:${PORT}/`;
    await page.goto(home);
    await page.getByText('We’re not open yet.').waitFor({ timeout: 5000 }).catch(() => problems.push('the closed page did not show'));
    if (await page.getByRole('button', { name: /Contribute|Contact/ }).count()) problems.push('the closed page offers something to press');
    state = { state: 'contact', legalName: 'Synthetic Trust', address: 'Synthetic Road', contactEmail: 'give@example.org', botSiteKey: 'key' };
    await page.goto(home);
    await page.getByRole('button', { name: 'Contact us' }).click();
    await page.getByRole('button', { name: 'Send' }).click();
    if (!(await page.getByText('Enter your name.').count()) || sent.length) problems.push('an empty form was sent');
    await page.getByLabel('Your name').fill('Synthetic Visitor'); await page.getByLabel('Email or phone').fill('visitor@example.org'); await page.getByLabel('Message').fill('I have books to give');
    await page.waitForTimeout(400);
    await page.getByRole('button', { name: 'Send' }).click();
    await page.getByText('ENQ-SYNTH1').waitFor({ timeout: 5000 }).catch(() => problems.push('no reference after sending'));
    if (sent[0]?.token !== 'tok' || sent[0]?.name !== 'Synthetic Visitor') problems.push(`sent ${JSON.stringify(sent[0])}`);
    if (await page.getByText('Contribute', { exact: false }).count()) problems.push('contributing is offered before it is built');
    await page.screenshot({ path: join(OUT, `give-public-${page.viewportSize().width}.png`) });
  } },
  { name: 'fundraising', path: '/fundraising', session: true, wait: 1500, rpcs: FUNDRAISING('lead'), act: async (page, problems) => {
    const sent = (name) => (page.rpcCalls ?? []).filter((c) => c.name === name).at(-1)?.body ?? {};
    if (!(await page.getByText('Practice only.').count())) problems.push('the practice notice is missing');
    if (!(await page.locator('.stat.is-alert').count())) problems.push('nothing overdue is flagged');
    await page.getByRole('button', { name: /^Donors/ }).click();
    if (await page.getByRole('button', { name: /Private donor/ }).count()) problems.push('a private donor can be opened');
    await page.getByRole('button', { name: /Synthetic Asha/ }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByText('Asked about the library corner').waitFor({ timeout: 5000 }).catch(() => problems.push('the donor did not open'));
    if ((await dialog.textContent()).includes('asha@example.org')) problems.push('contact details show before they are asked for');
    if ((page.rpcCalls ?? []).some((c) => c.name === 'donor_contact')) problems.push('contact details were opened without a click');
    await dialog.getByRole('button', { name: 'Show contact details' }).click();
    await dialog.getByRole('link', { name: 'asha@example.org' }).waitFor({ timeout: 3000 }).catch(() => problems.push('contact details did not open'));
    await dialog.getByLabel('What happened, in one line').fill('Called to say thank you');
    await dialog.getByRole('button', { name: 'Log it' }).click();
    await page.waitForTimeout(300);
    const log = sent('log_donor_interaction');
    if (log.p_donor_id !== 'DNR-1' || log.p_kind !== 'call' || log.p_next_step !== null) problems.push(`logging sent ${JSON.stringify(log)}`);
    await page.screenshot({ path: join(OUT, `fundraising-record-${page.viewportSize().width}.png`) });
    await dialog.getByRole('button', { name: /Close/ }).first().click();
    await page.getByRole('button', { name: 'Add a donor' }).click();
    const form = page.getByRole('dialog');
    await form.getByRole('textbox', { name: 'Name', exact: true }).fill('Synthetic Asha');
    await form.getByRole('textbox', { name: 'City', exact: true }).click();
    await form.getByRole('region', { name: 'Possible duplicates' }).waitFor({ timeout: 3000 }).catch(() => problems.push('the duplicate check did not show'));
    if (!(await form.getByRole('button', { name: 'Add donor' }).isDisabled())) problems.push('a possible duplicate can be added without confirming');
    await form.getByLabel('This is a different donor').check();
    await page.screenshot({ path: join(OUT, `fundraising-add-${page.viewportSize().width}.png`) });
    await form.getByRole('button', { name: 'Add donor' }).click();
    await page.waitForTimeout(400);
    if (sent('add_donor').p_confirm_new !== true || sent('add_donor').p_kind !== 'person') problems.push(`adding sent ${JSON.stringify(sent('add_donor'))}`);
    await page.getByRole('dialog').getByRole('button', { name: /Close/ }).first().click();
    await page.getByRole('button', { name: /^Enquiries/ }).click();
    await page.getByRole('button', { name: 'I’ll answer this' }).click();
    await page.waitForTimeout(300);
    if (sent('assign_donor_enquiry').p_enquiry_id !== 'ENQ-1') problems.push(`taking an enquiry sent ${JSON.stringify(sent('assign_donor_enquiry'))}`);
    await page.screenshot({ path: join(OUT, `fundraising-enquiries-${page.viewportSize().width}.png`), fullPage: true });
    await page.getByRole('button', { name: 'Money', exact: true }).click();
    await page.getByText('Rehearsal only. No real money.').waitFor({ timeout: 4000 }).catch(() => problems.push('the money tab did not open'));
    await page.getByRole('button', { name: 'Confirm the money arrived' }).click();
    await page.waitForTimeout(300);
    if (sent('confirm_gift').p_gift_id !== 'GFT-1') problems.push(`confirming sent ${JSON.stringify(sent('confirm_gift'))}`);
    await page.getByRole('button', { name: 'Load statement lines' }).click();
    await page.getByLabel('Or paste the lines').fill('date,amount,reference,note\n05/12/2026,700,0000ABCD9999,"PLG-1, books"');
    await page.getByRole('button', { name: 'Load 1 lines' }).click();
    await page.waitForTimeout(300);
    const row = sent('load_bank_entries').p_rows?.[0] ?? {};
    if (row.happened_on !== '2026-12-05' || row.amount_paise !== 70000 || row.note !== 'PLG-1, books') problems.push(`statement read as ${JSON.stringify(row)}`);
    await page.getByRole('button', { name: 'Match to this donor' }).click();
    await page.waitForTimeout(300);
    if (sent('match_bank_entry').p_donor_id !== 'DNR-1' || sent('match_bank_entry').p_pledge_id !== 'PLG-1') problems.push(`matching sent ${JSON.stringify(sent('match_bank_entry'))}`);
    await page.screenshot({ path: join(OUT, `fundraising-money-${page.viewportSize().width}.png`), fullPage: true });
    await page.getByRole('button', { name: 'Who has access' }).click();
    await page.getByText('Added by name: looks after donors').waitFor({ timeout: 3000 }).catch(() => problems.push('the people list did not open'));
    await page.getByLabel('Add someone from PR and Outreach').selectOption('PK-MBR-SYNTH08');
    await page.getByRole('button', { name: 'Give access in PR and Outreach' }).click();
    await page.waitForTimeout(300);
    if (sent('add_fundraising_person').p_member_id !== 'PK-MBR-SYNTH08') problems.push(`giving access sent ${JSON.stringify(sent('add_fundraising_person'))}`);
  } },
  // Someone added by name has no role: the menu learns it from the server.
  { name: 'fundraising-named', path: '/fundraising', session: true, wait: 1500, profile: FR_MEMBER, rpcs: FUNDRAISING('team'), act: async (page, problems) => {
    if (!(await page.getByRole('heading', { name: 'Fundraising', level: 1 }).count())) problems.push('a person added by name cannot open Fundraising');
    await page.getByRole('button', { name: 'Who has access' }).click();
    // Contrast is measured next: let the tab highlight finish sliding first.
    await page.waitForTimeout(600);
    if (await page.getByRole('button', { name: /^Give access/ }).count()) problems.push('a person added by name can give access');
    await page.waitForTimeout(500);  // the tab colours are still changing right after the click
  } },
  // An ordinary PR member: no menu entry and no page.
  { name: 'fundraising-closed', path: '/fundraising', session: true, wait: 1500, profile: FR_MEMBER, rpcs: { ...FUNDRAISING('team'), fundraising_me: { level: null } }, act: async (page, problems) => {
    if (await page.getByRole('heading', { name: 'Fundraising', level: 1 }).count()) problems.push('an ordinary member can open Fundraising');
    if (await page.locator('a[href="/fundraising"]').count()) problems.push('Fundraising shows in an ordinary member’s menu');
    if ((page.rpcCalls ?? []).some((c) => c.name === 'donor_board')) problems.push('donors were asked for');
  } },
  // Feature H: the two-week plan, a post showing children waiting for the Lead's consent check, an
  // approved post blocked by consent, results due, planning a post and locking the fortnight.
  { name: 'calendar', path: '/calendar', session: true, wait: 1500, rpcs: (() => {
    const day = (n) => new Date(NOW + 5.5 * 3600e3 + n * 86400e3).toISOString().slice(0, 10);
    const base = { notes: null, owner_member_id: 'PK-MBR-SYNTH01', owner_name: 'Synthetic Council Member', is_mine: true, can_edit: true,
      copy_request_id: null, copy_status: null, copy_needed_by: null, copy_not_needed: false, design_request_id: null, design_status: null,
      design_needed_by: null, design_not_needed: false, consent_confirmed: false, consent_note: null, consent_link: null, consent_by_name: null,
      post_url: null, published_at: null, dropped_reason: null, reach: null, saves: null, shares: null, profile_visits: null, form_clicks: null,
      results_note: null, results_recorded_at: null, week_locked: false, slipped: false, results_due: false,
      can_approve: true, team: 'social_media_marketing', campaign_id: null, campaign_title: null, caption: null, send_time: null, sends: [], pictures: [] };
    const send = { id: 'SND-1', accountId: 'SOC-1', name: 'Synthetic Instagram', service: 'instagram', status: 'queued', dueAt: ISO(-48), url: null, problem: null };
    return {
      content_calendar: [
        { ...base, post_id: 'CAL-4', planned_on: day(4), platform: 'instagram', pillar: 'campaigns', goal: 'announce', title: 'Synthetic campaign launch', shows_people: 'none',
          status: 'scheduled', copy_not_needed: true, design_not_needed: true, team: 'campaigns', campaign_id: 'cmp_1', campaign_title: 'Synthetic winter drive',
          caption: 'Books for everyone.\n\nJoin us this winter.', send_time: '10:00', sends: [send, { ...send, id: 'SND-2', accountId: 'SOC-2', name: 'Synthetic LinkedIn', service: 'linkedin' }] },
        { ...base, post_id: 'CAL-5', planned_on: day(1), platform: 'instagram', pillar: 'impact', goal: 'thank', title: 'Synthetic thank you', shows_people: 'none',
          status: 'scheduled', copy_not_needed: true, design_not_needed: true, caption: 'Thank you.', send_time: '09:00',
          sends: [{ ...send, id: 'SND-3', status: 'unsure', problem: 'The portal lost contact while sending. Look at the account before trying again.' }] },
        { ...base, post_id: 'CAL-1', planned_on: day(2), platform: 'instagram', pillar: 'impact', goal: 'recruit', title: 'Synthetic drive recap',
          shows_people: 'children', status: 'planned', copy_request_id: 'REQ-71', copy_status: 'delivered', copy_needed_by: day(1),
          design_request_id: 'REQ-72', design_status: 'accepted', design_needed_by: day(1) },
        { ...base, post_id: 'CAL-2', planned_on: day(3), platform: 'linkedin', pillar: 'join', goal: 'recruit', title: 'Synthetic volunteer spotlight',
          shows_people: 'adults', status: 'approved', copy_not_needed: true, design_not_needed: true, owner_name: 'Synthetic Manager',
          owner_member_id: 'PK-MBR-SYNTH07', is_mine: false },
        { ...base, post_id: 'CAL-3', planned_on: day(-10), platform: 'instagram', pillar: 'learn', goal: 'inform', title: 'Synthetic education map',
          shows_people: 'none', status: 'published', copy_not_needed: true, design_not_needed: true, post_url: 'https://example.org/p/3',
          published_at: ISO(240), results_due: true }
      ],
      content_calendar_context: { ok: true, canPlan: true, canLead: true, today: day(0), lockedWeeks: [], campaignsOnly: false, canConnect: true,
        campaigns: [{ id: 'cmp_1', title: 'Synthetic winter drive' }], connection: { askedAt: null, checkedAt: ISO(5), problem: null },
        accounts: [{ id: 'SOC-1', name: 'Synthetic Instagram', service: 'instagram', on: true, disconnected: false },
                   { id: 'SOC-2', name: 'Synthetic LinkedIn', service: 'linkedin', on: false, disconnected: false }],
        owners: [{ member_id: 'PK-MBR-SYNTH01', display_name: 'Synthetic Council Member' }, { member_id: 'PK-MBR-SYNTH07', display_name: 'Synthetic Manager' }],
        linkable: [{ request_id: 'REQ-77', kind: 'copy', team: 'social_media_marketing', title: 'Copy: synthetic caption', status: 'sent', needed_by: day(4) }] },
      plan_content_post: { ok: true, postId: 'CAL-9' }, content_stats: { ok: true, posts: [
        { sendId: 'SND-8', postId: 'CAL-3', title: 'Synthetic education map', pillar: 'learn', accountId: 'SOC-1', account: 'Synthetic Instagram', service: 'instagram', sentAt: ISO(240),
          url: 'https://example.org/p/3', readAt: ISO(20), stats: { reach: 1240, reactions: 86, comments: 9, shares: 12, saves: 31, engagementRate: 11.13 } },
        { sendId: 'SND-9', postId: 'CAL-OLD', title: 'Synthetic volunteers wanted', pillar: 'join', accountId: 'SOC-2', account: 'Synthetic LinkedIn', service: 'linkedin', sentAt: ISO(400),
          url: 'https://example.org/l/9', readAt: ISO(20), stats: { reach: 2310, impressions: 3400, reactions: 40, comments: 3, shares: 5, clicks: 77, engagementRate: 3.7 } },
        { sendId: 'SND-10', postId: 'CAL-NEW', title: 'Synthetic fresh post', pillar: 'join', accountId: 'SOC-2', account: 'Synthetic LinkedIn', service: 'linkedin', sentAt: ISO(3),
          url: null, readAt: null, stats: {} }] },
      content_links: { ok: true, open: { volunteer: false, apply: true }, links: [
        { code: 'ab12cd3', postId: 'CAL-4', title: 'Synthetic campaign launch', platform: 'instagram', goesTo: 'volunteer', visits: 1240, signups: 1 },
        { code: 'instagram', postId: null, title: 'Instagram profile', platform: null, goesTo: 'volunteer', visits: 0, signups: 0 }] },
      make_content_link: { ok: true, code: 'ef45gh6' }, save_content_details: { ok: true }, retry_content_send: { ok: true }, switch_social_account: { ok: true }
    };
  })(), act: async (page, problems) => {
    if (!(await page.locator('.stat.is-alert').count())) problems.push('consent to confirm is not flagged in the summary');
    if ((await page.locator('.cal-day').count()) !== 14) problems.push('the plan does not show fourteen days');
    const days = (await page.getByRole('list', { name: 'The next two weeks' }).textContent()) ?? '';
    if (!days.includes('Synthetic drive recap') || !days.includes('Synthetic volunteer spotlight') || days.includes('Synthetic education map')) problems.push(`the two weeks are wrong: ${days.slice(0, 160)}`);
    await page.getByRole('button', { name: /^Needs attention/ }).click();
    const attention = (await page.locator('.partner-list').textContent()) ?? '';
    if (!attention.includes('Results due') || !attention.includes('Synthetic volunteer spotlight')) problems.push(`attention list wrong: ${attention.slice(0, 160)}`);
    await page.getByRole('button', { name: /Synthetic volunteer spotlight/ }).click();
    let dialog = page.getByRole('dialog');
    await dialog.waitFor({ timeout: 3000 }).catch(() => problems.push('the approved post did not open'));
    if (!(await dialog.getByRole('button', { name: 'Mark as scheduled' }).isDisabled())) problems.push('a post showing people can be scheduled without consent');
    await dialog.getByRole('button', { name: /Close/ }).first().click();
    await page.getByRole('button', { name: 'Next two weeks' }).click();
    await page.getByRole('button', { name: /Synthetic drive recap/ }).click();
    dialog = page.getByRole('dialog');
    await dialog.waitFor({ timeout: 3000 }).catch(() => problems.push('the planned post did not open'));
    const record = (await dialog.textContent()) ?? '';
    if (!record.includes('Design from Graphic Design') || !record.includes('confirmed by the SMM Lead')) problems.push(`record wrong: ${record.slice(0, 200)}`);
    if (!(await dialog.getByRole('button', { name: 'Approve' }).isDisabled())) problems.push('the post can be approved before design is delivered');
    await dialog.getByLabel('Where the consent is kept').fill('Guardian forms in the synthetic drive folder');
    if (!(await dialog.getByRole('button', { name: 'Confirm consent' }).isDisabled())) problems.push('child consent can be confirmed without the details check');
    await dialog.getByLabel(/No child’s name/).check();
    await dialog.getByRole('button', { name: 'Confirm consent' }).click();
    await page.waitForTimeout(300);
    const consent = (page.rpcCalls ?? []).find((c) => c.name === 'confirm_content_consent')?.body ?? {};
    if (consent.p_post_id !== 'CAL-1' || consent.p_no_child_details !== true) problems.push(`consent sent ${JSON.stringify(consent)}`);
    await dialog.getByRole('button', { name: /Close/ }).first().click();
    await page.getByRole('button', { name: 'Plan a post' }).click();
    const form = page.getByRole('dialog');
    await form.getByRole('textbox', { name: 'Title' }).fill('Synthetic bring a friend');
    if (!(await form.getByRole('button', { name: 'Plan the post' }).isDisabled())) problems.push('a post can be planned without saying who it shows');
    await form.getByLabel('Adults only').check();
    await form.getByRole('button', { name: 'Plan the post' }).click();
    await page.waitForTimeout(300);
    const plan = (page.rpcCalls ?? []).find((c) => c.name === 'plan_content_post')?.body ?? {};
    if (plan.p_title !== 'Synthetic bring a friend' || plan.p_shows_people !== 'adults' || !/^\d{4}-\d{2}-\d{2}$/.test(plan.p_planned_on ?? '')) problems.push(`planning sent ${JSON.stringify(plan)}`);
    await page.getByRole('dialog').getByRole('button', { name: /Close/ }).first().click().catch(() => {});
    await page.getByRole('button', { name: /^Lock the weeks of/ }).click();
    await page.waitForTimeout(300);
    const lock = (page.rpcCalls ?? []).find((c) => c.name === 'lock_content_weeks')?.body ?? {};
    if (!/^\d{4}-\d{2}-\d{2}$/.test(lock.p_week_start ?? '') || new Date(`${lock.p_week_start}T00:00:00Z`).getUTCDay() !== 1) problems.push(`locking sent ${JSON.stringify(lock)}`);
  } },
  // Feature G: the map of running cities, the expansion board, a Scout city's checklist that blocks
  // Gate A, a Pilot city's evidence for Gate B, and adding a place.
  { name: 'places', path: '/places', session: true, wait: 1500, rpcs: {
    places_overview: [
      { place_id: 'PLC-1', kind: 'state', parent_id: null, name: 'Synthetic State', stage: null, stage_entered_on: null, paused: false, paused_reason: null, lead_name: null, area: null, poc_member_id: null, poc_name: null, drive_days: null, drive_from: null, drive_to: null, status: 'active', gate: null, gate_status: null, checkin_due: null, partner_name: null, can_edit: true, sites: null, next_drive: null },
      { place_id: 'PLC-2', kind: 'city', parent_id: 'PLC-1', name: 'Synthetic Old Town', stage: 4, stage_entered_on: ISO(24 * 120).slice(0, 10), paused: false, paused_reason: null, lead_name: 'Synthetic Manager', area: null, poc_member_id: null, poc_name: null, drive_days: null, drive_from: null, drive_to: null, status: 'active', gate: null, gate_status: null, checkin_due: ISO(24 * 10).slice(0, 10), partner_name: null, can_edit: true, sites: 1, next_drive: null },
      { place_id: 'PLC-3', kind: 'site', parent_id: 'PLC-2', name: 'Synthetic Park Library', stage: null, stage_entered_on: null, paused: false, paused_reason: null, lead_name: null, area: 'Near the synthetic market', poc_member_id: 'PK-MBR-SYNTH07', poc_name: 'Synthetic Manager', drive_days: ['sat', 'sun'], drive_from: '10:00:00', drive_to: '12:00:00', status: 'active', gate: null, gate_status: null, checkin_due: null, partner_name: 'Synthetic Valley School', can_edit: true, sites: null, next_drive: ISO(-24 * 3) },
      { place_id: 'PLC-4', kind: 'city', parent_id: 'PLC-1', name: 'Synthetic Scout Town', stage: 1, stage_entered_on: ISO(24 * 40).slice(0, 10), paused: false, paused_reason: null, lead_name: null, area: null, poc_member_id: null, poc_name: null, drive_days: null, drive_from: null, drive_to: null, status: 'active', gate: null, gate_status: null, checkin_due: null, partner_name: null, can_edit: true, sites: 0, next_drive: null },
      { place_id: 'PLC-5', kind: 'city', parent_id: 'PLC-1', name: 'Synthetic Pilot Town', stage: 3, stage_entered_on: ISO(24 * 12).slice(0, 10), paused: false, paused_reason: null, lead_name: 'Synthetic Manager', area: null, poc_member_id: null, poc_name: null, drive_days: null, drive_from: null, drive_to: null, status: 'active', gate: null, gate_status: null, checkin_due: null, partner_name: null, can_edit: true, sites: 2, next_drive: null },
      { place_id: 'PLC-6', kind: 'city', parent_id: 'PLC-1', name: 'Synthetic Quiet Town', stage: 2, stage_entered_on: ISO(24 * 5).slice(0, 10), paused: true, paused_reason: 'Volunteers are stretched this term', lead_name: null, area: null, poc_member_id: null, poc_name: null, drive_days: null, drive_from: null, drive_to: null, status: 'active', gate: null, gate_status: null, checkin_due: null, partner_name: null, can_edit: true, sites: 0, next_drive: null }],
    place_detail: {
      place: { place_id: 'PLC-4', kind: 'city', parent_id: 'PLC-1', name: 'Synthetic Scout Town', stage: 1, stage_entered_on: ISO(24 * 40).slice(0, 10), paused: false, paused_reason: null, lead_member_id: null, lead_name: null, group_link: null, area: null, poc_member_id: null, poc_name: null, drive_days: null, drive_from: null, drive_to: null, notes: null, language: null, status: 'active', status_reason: null, gate: null, gate_decision_id: null, gate_status: null, sustained_on: null, checkins_done: 0, checkin_due: null, partner_id: null, partner_name: null, coordinator: null, city_id: 'PLC-4', can_edit: true, can_tick: true, can_set_lead: true, can_set_partner: false, launch_room: 1 },
      checklist: {
        scout: [{ key: 'lead_candidate', auto: false, done: true, note: null }, { key: 'sites', auto: true, done: false, value: 1 }, { key: 'anchor_partner', auto: true, done: true, value: 1 },
          { key: 'volunteer_interest', auto: false, done: false, note: null }, { key: 'language', auto: false, done: true, note: 'Marathi and Hindi' }, { key: 'travel_safety', auto: false, done: false, note: null }, { key: 'costs', auto: false, done: false, note: null }],
        setup: [{ key: 'city_lead', auto: true, done: false }], pilot: [{ key: 'pilot_drives', auto: true, done: false, value: 0 }],
        gate_b: [{ key: 'pilot_drives', auto: true, done: false, value: 0 }] },
      children: [], drives: null, partners: [{ partner_id: 'PTR-1', name: 'Synthetic Valley School', stage: 3, closed: false }],
      events: [{ kind: 'stage', from_stage: 0, to_stage: 1, by: 'Synthetic Council Member', note: null, at: ISO(24 * 40) }]
    },
    add_place: { ok: true, placeId: 'PLC-9' },
    place_people: [{ member_id: 'PK-MBR-SYNTH07', display_name: 'Synthetic Manager', can_be_poc: true }],
    update_site: { ok: true },
    place_partner_counts: [{ place_id: 'PLC-2', active_partners: 2 }],
    expansion_standup: [
      { place_id: 'PLC-4', name: 'Synthetic Scout Town', state_name: 'Synthetic State', stage: 1, days_in_stage: 40, lead_name: null, gate: null,
        blockers: ['sites', 'travel_safety', 'two_city_limit'], next_kind: 'deadline', next_date: ISO(24 * 10).slice(0, 10), sites: 0, active_partners: 0 },
      { place_id: 'PLC-2', name: 'Synthetic Old Town', state_name: 'Synthetic State', stage: 4, days_in_stage: 120, lead_name: 'Synthetic Manager', gate: null,
        blockers: [], next_kind: 'drive', next_date: ISO(-24 * 3).slice(0, 10), sites: 1, active_partners: 2 }]
  }, tables: { places: [{ place_id: 'PLC-3', lat: 19.076, lng: 72.8777 }] }, act: async (page, problems) => {
    const coin = page.getByRole('button', { name: 'Synthetic Old Town: 1 site' });
    await coin.waitFor({ timeout: 15000 }).catch(() => problems.push('no city coin on the globe'));
    if (!(await page.locator('.maplibregl-ctrl-attrib').textContent().catch(() => ''))?.includes('OpenStreetMap')) problems.push('the OpenStreetMap credit is missing');
    await page.waitForTimeout(process.env.UI_REAL_TILES ? 7000 : 1200);
    await page.screenshot({ path: join(OUT, `places-globe-${page.viewportSize().width}${SHOT_SUFFIX}.png`) });
    // The same moves on both: drag spins the globe (mouse or finger), wheel or pinch zooms it.
    const where = async () => { await page.waitForTimeout(900); const b = await coin.boundingBox(); return b ? [b.x, b.y] : [-1, -1]; };
    const moved = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]) > 12;
    const globe = await page.getByRole('region', { name: 'Globe with our places' }).boundingBox();
    const [cx, cy] = [globe.x + globe.width / 2, globe.y + globe.height * 0.55];
    const start = await where();
    await page.mouse.move(cx, cy); await page.mouse.down(); await page.mouse.move(cx + 70, cy + 20, { steps: 8 }); await page.mouse.up();
    const dragged = await where();
    if (!moved(start, dragged)) problems.push('a mouse drag does not spin the globe');
    const cdp = await page.context().newCDPSession(page);
    const fingers = async (from, to) => {
      const points = (list) => list.map(([x, y], id) => ({ x, y, id }));
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: points(from) });
      for (let i = 1; i <= 8; i++) {
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: points(from.map(([x, y], f) => [x + (to[f][0] - x) * i / 8, y + (to[f][1] - y) * i / 8])) });
        await page.waitForTimeout(16);
      }
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    };
    await fingers([[cx, cy]], [[cx - 70, cy - 20]]);
    const swiped = await where();
    if (!moved(dragged, swiped)) problems.push('a finger drag does not spin the globe');
    await fingers([[cx - 30, cy], [cx + 30, cy]], [[cx - 110, cy], [cx + 110, cy]]);
    const pinched = await where();
    if (!moved(swiped, pinched)) problems.push('a pinch does not zoom the globe');
    await page.getByRole('button', { name: 'Show the whole globe' }).click();
    const home = await where();
    if (moved(start, home)) problems.push('"Show the whole globe" does not go back');
    await page.mouse.move(cx, cy); await page.mouse.wheel(0, -600);
    if (!moved(home, await where())) problems.push('the wheel does not zoom the globe');
    await page.getByRole('button', { name: 'Show the whole globe' }).click();
    await page.waitForTimeout(1500);
    if (!process.env.UI_REAL_TILES && !page.tileRequests) problems.push('no map tiles were asked for');
    const card = page.getByRole('region', { name: 'Summary of the chosen area' });
    await page.getByRole('list', { name: 'States and cities' }).getByRole('button', { name: /Synthetic Old Town/ }).click();
    const city = (await card.textContent()) ?? '';
    for (const t of ['4 Sustain', 'Active partners2', 'Synthetic Manager', 'Check-in due', 'Synthetic Park Library', 'Sat, Sun · 10:00 to 12:00']) if (!city.includes(t)) problems.push(`the city card does not show ${t}: ${city}`);
    await card.getByRole('button', { name: /Synthetic Park Library/ }).click();
    const search = await card.getByRole('link', { name: /^Open in Google Maps/ }).getAttribute('href', { timeout: 4000 }).catch(() => null);
    if (search !== 'https://www.google.com/maps/search/?api=1&query=19.076,72.8777') problems.push(`the site links to ${search}`);
    const way = await card.getByRole('link', { name: 'Directions to Synthetic Park Library' }).getAttribute('href').catch(() => null);
    if (way !== 'https://www.google.com/maps/dir/?api=1&destination=19.076,72.8777') problems.push(`directions link to ${way}`);
    await page.locator('.pm-pin.is-on').waitFor({ timeout: 8000 }).catch(() => problems.push('the chosen site has no pin'));
    await page.waitForTimeout(2500);   // the flight in, then the street tiles
    await page.screenshot({ path: join(OUT, `places-map-${page.viewportSize().width}${SHOT_SUFFIX}.png`) });
    await page.keyboard.press('Escape');
    if (await card.count()) problems.push('Escape does not close the card');
    await page.getByRole('button', { name: 'Weekly standup' }).click();
    const standup = page.getByRole('list', { name: 'Active cities' });
    await standup.waitFor({ timeout: 8000 }).catch(() => problems.push('the standup did not open'));
    const talk = (await standup.textContent().catch(() => '')) ?? '';
    for (const t of ['30-day target', 'Past due', 'At least 2 possible sites', 'Room under the two-city limit', 'Next drive', 'No blockers']) {
      if (!talk.includes(t)) problems.push(`the standup does not show ${t}`);
    }
    await page.screenshot({ path: join(OUT, `places-standup-${page.viewportSize().width}${SHOT_SUFFIX}.png`), fullPage: true });
    await page.getByRole('button', { name: /^Expansion board/ }).click();
    const scout = (await page.getByRole('region', { name: /^Stage 1 Scout/ }).textContent().catch(() => '')) ?? '';
    if (!scout.includes('Synthetic Scout Town') || !scout.includes('past 30 days')) problems.push(`scout column wrong: ${scout.slice(0, 160)}`);
    if ((await page.locator('.pipeline').getByText('Synthetic Quiet Town').count()) > 0) problems.push('a paused city shows on the board');
    await page.getByRole('button', { name: /Synthetic Scout Town/ }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByText('Scout checklist').first().waitFor({ timeout: 8000 }).catch(() => problems.push('the city did not open'));
    const record = (await dialog.textContent()) ?? '';
    if (!record.includes('To send Gate A: finish the Scout checklist') || !record.includes('Marathi and Hindi')) problems.push(`record wrong: ${record.slice(0, 200)}`);
    if (!(await dialog.getByRole('button', { name: 'Send Gate A to the Council' }).isDisabled())) problems.push('Gate A can be sent with the checklist open');
    await dialog.getByLabel('Travel and safety notes').selectOption('done');
    await page.waitForTimeout(300);
    const tick = (page.rpcCalls ?? []).find((c) => c.name === 'tick_city_check')?.body ?? {};
    if (tick.p_city_id !== 'PLC-4' || tick.p_item !== 'travel_safety' || tick.p_value !== 'done') problems.push(`ticking sent ${JSON.stringify(tick)}`);
    await dialog.getByRole('button', { name: /Close/ }).first().click();
    await page.getByRole('button', { name: 'Add a place' }).click();
    const form = page.getByRole('dialog');
    await form.getByRole('combobox', { name: 'What' }).selectOption('city');
    await form.getByRole('combobox', { name: 'State' }).selectOption('PLC-1');
    await form.getByRole('textbox', { name: 'Name', exact: true }).fill('Synthetic New Town');
    await form.getByRole('button', { name: 'Add city' }).click();
    await page.waitForTimeout(300);
    const add = (page.rpcCalls ?? []).find((c) => c.name === 'add_place')?.body ?? {};
    if (add.p_kind !== 'city' || add.p_parent_id !== 'PLC-1' || add.p_name !== 'Synthetic New Town' || add.p_stage !== 0) problems.push(`adding sent ${JSON.stringify(add)}`);
    await page.getByRole('dialog').getByRole('button', { name: /Close/ }).first().click();
    await page.getByRole('button', { name: 'Add a place' }).click();
    const siteForm = page.getByRole('dialog');
    await siteForm.getByRole('combobox', { name: 'What' }).selectOption('site');
    await siteForm.getByRole('combobox', { name: 'City or sector' }).selectOption('PLC-2');
    await siteForm.getByRole('textbox', { name: 'Name', exact: true }).fill('Synthetic New Site');
    await siteForm.getByRole('combobox', { name: /Project Kitab POC/ }).selectOption('PK-MBR-SYNTH07');
    await siteForm.getByRole('group', { name: 'Drive days' }).getByRole('checkbox', { name: /^Sat/ }).check();
    await siteForm.getByRole('button', { name: 'Add site' }).click();
    await page.waitForTimeout(300);
    const site = (page.rpcCalls ?? []).find((c) => c.name === 'update_site')?.body ?? {};
    if (site.p_site_id !== 'PLC-9' || site.p_poc_member_id !== 'PK-MBR-SYNTH07' || String(site.p_drive_days) !== 'sat') problems.push(`setting the POC sent ${JSON.stringify(site)}`);
  } },
  { name: 'places-pin', path: '/places', session: true, wait: 1500, tables: { places: [] }, rpcs: {
    place_partner_counts: [],
    places_overview: [
      { place_id: 'PLC-1', kind: 'state', parent_id: null, name: 'Synthetic State', stage: null, paused: false, status: 'active', can_edit: true },
      { place_id: 'PLC-2', kind: 'city', parent_id: 'PLC-1', name: 'Synthetic Old Town', stage: 4, paused: false, status: 'active', can_edit: true, sites: 1 },
      { place_id: 'PLC-3', kind: 'site', parent_id: 'PLC-2', name: 'Synthetic Park Library', paused: false, status: 'active', can_edit: true, drive_days: ['sat'] }],
    place_detail: {
      place: { place_id: 'PLC-3', kind: 'site', parent_id: 'PLC-2', name: 'Synthetic Park Library', status: 'active', area: 'Near the synthetic market', drive_days: ['sat'],
        poc_member_id: 'PK-MBR-SYNTH07', poc_name: 'Synthetic Manager', partner_id: null, partner_name: null, coordinator: null, can_edit: true, can_set_partner: false },
      checklist: null, children: [], drives: [], partners: null, events: []
    }
  }, act: async (page, problems) => {
    await page.context().grantPermissions(['geolocation']);
    await page.context().setGeolocation({ latitude: 18.5204, longitude: 73.8567, accuracy: 12 });
    await page.getByRole('list', { name: 'States and cities' }).getByRole('button', { name: /Synthetic Old Town/ }).click();
    const card = page.getByRole('region', { name: 'Summary of the chosen area' });
    await card.getByRole('button', { name: /Synthetic Park Library/ }).click();
    if (!(await card.getByText('Not pinned on the map yet').count())) problems.push('the card does not say the site is unpinned');
    if (!(await card.getByRole('button', { name: 'Edit POC and drive days' }).count())) problems.push('the card has no way to edit the POC and drive days');
    await card.getByRole('button', { name: 'Open the site' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('button', { name: 'Pin on the map' }).click();
    const save = dialog.getByRole('button', { name: 'Save pin' });
    if (!(await save.isDisabled())) problems.push('an empty pin can be saved');
    await dialog.getByLabel('Latitude').fill('51.5');
    await dialog.getByLabel('Longitude').fill('-0.12');
    if (!(await save.isDisabled()) || !(await dialog.getByText('That point is outside India').count())) problems.push('a point outside India is accepted');
    await dialog.getByRole('button', { name: 'Use my location' }).click();
    await dialog.getByText('Accurate to about 12 m').waitFor({ timeout: 6000 }).catch(() => problems.push('the location was not read'));
    if ((await dialog.getByLabel('Latitude').inputValue()) !== '18.520400') problems.push('the location did not fill the latitude');
    // Tapping the map moves the pin.
    const map = dialog.getByRole('region', { name: 'Map: tap to place the pin' });
    await page.waitForTimeout(500);
    await map.click({ position: { x: 60, y: 60 } });
    const tapped = await dialog.getByLabel('Latitude').inputValue();
    if (tapped === '18.520400') problems.push('tapping the map did not move the pin');
    if (!(await dialog.getByRole('button', { name: 'Zoom in' }).count())) problems.push('the small map has no zoom button');
    await page.waitForTimeout(process.env.UI_REAL_TILES ? 4000 : 0);
    await page.screenshot({ path: join(OUT, `places-pinning-${page.viewportSize().width}${SHOT_SUFFIX}.png`) });
    await save.click();
    await page.waitForTimeout(300);
    const sent = (page.rpcCalls ?? []).find((c) => c.name === 'set_site_location')?.body ?? {};
    if (sent.p_site_id !== 'PLC-3' || sent.p_lat !== Number(tapped) || !(sent.p_lng > 68)) problems.push(`saving sent ${JSON.stringify(sent)}`);
  } },
  // Feature E: the ladder, a board issue to tag, an overdue issue elsewhere, a settled one and the digest.
  { name: 'issues', path: '/issues', session: true, wait: 1500, act: async (page, problems) => {
    const ladder = (await page.getByRole('region', { name: 'Open issues at each level of the ladder' }).textContent()) ?? '';
    if (!/Department head\s*1/.test(ladder) || !/IO Manager\s*0/.test(ladder) || !/IO Director\s*0/.test(ladder) || !/The board\s*1/.test(ladder)) problems.push(`ladder counts wrong: ${ladder}`);
    if (!(await page.locator('.stat.is-alert').count())) problems.push('the level with an issue past 48 hours is not flagged');
    const mine = (await page.getByRole('region', { name: /With you/ }).textContent().catch(() => '')) ?? '';
    if (!mine.includes('Printing invoice above the limit') || mine.includes('Sector B')) problems.push('"With you" should hold only the board issue');
    const elsewhere = (await page.getByRole('region', { name: /Elsewhere on the ladder/ }).textContent().catch(() => '')) ?? '';
    if (!elsewhere.includes('Sector B drive keeps slipping') || !elsewhere.includes('overdue')) problems.push('the overdue issue elsewhere is wrong');
    const sectorB = page.getByRole('article', { name: 'Sector B drive keeps slipping' });
    if (await sectorB.getByRole('button').filter({ hasNotText: 'open the history' }).count()) problems.push('buttons on an issue at another level');
    // Its reference opens the full history in a drawer.
    await sectorB.locator('.ref-button').click();
    await page.getByRole('dialog').waitFor({ timeout: 3000 }).catch(() => problems.push('the reference did not open the history'));
    await page.waitForTimeout(300);
    if (!(page.rpcCalls ?? []).some((c) => c.name === 'record_history' && /^ISS-/.test(c.body.p_ref))) problems.push('the history was not asked for by reference');
    // Laptops: related pages sit beside the title, and a record opens beside a page that stays usable.
    const laptop = page.viewportSize().width >= 1100;
    if (await page.getByRole('navigation', { name: 'Related pages' }).isVisible().catch(() => false) !== laptop) problems.push(laptop ? 'no related pages beside the title' : 'the related pages show on a small screen');
    if ((await page.evaluate(() => !!document.querySelector('dialog:modal'))) === laptop) problems.push(laptop ? 'the record covers the page on a laptop' : 'the record is not a modal drawer on a small screen');
    if (laptop) {
      const clash = await page.evaluate(() => { const d = document.querySelector('dialog.is-beside').getBoundingClientRect(); return Math.max(...[...document.querySelectorAll('main .card, main article')].filter((c) => !c.closest('dialog')).map((c) => c.getBoundingClientRect().right)) > d.left; });
      if (clash) problems.push('the record covers part of the page');
      await page.keyboard.press('Escape');
      if (await page.getByRole('dialog').count()) problems.push('Escape did not close the record beside the page');
      await sectorB.locator('.ref-button').click();
      await page.getByRole('dialog').waitFor({ timeout: 3000 }).catch(() => problems.push('the record did not open again'));
      await page.getByRole('button', { name: 'Close the record' }).click();
      if (await page.getByRole('dialog').count()) problems.push('Close did not close the record beside the page');
      await sectorB.locator('.ref-button').click();
    }
    await page.getByRole('dialog').getByRole('button', { name: /Close/ }).click();
    const digest = (await page.getByRole('region', { name: 'Friday digest' }).textContent().catch(() => '')) ?? '';
    if (!digest.includes('1 unauthorised escalation') || !digest.includes('Decisions needed (1)')) problems.push('the digest is wrong');
    // The board tags the money issue as not board business, with a cause.
    await page.getByRole('button', { name: 'Not board business' }).click();
    await page.getByLabel(/Why it isn/).fill('Invoices are the department’s to settle.');
    await page.getByRole('button', { name: 'Send back to the IO Manager' }).click();
    await page.getByText('Sent back to the ladder.').first().waitFor({ state: 'attached', timeout: 3000 }).catch(() => problems.push('no confirmation after tagging'));
    const tag = (page.rpcCalls ?? []).find((c) => c.name === 'tag_board_issue');
    if (tag?.body.p_issue_id !== 'ISS-1' || tag?.body.p_tag !== 'unauthorised') problems.push(`tagging sent ${JSON.stringify(tag?.body)}`);
    // Raise one: the board may log any kind at board level.
    await page.getByRole('button', { name: 'Raise an issue' }).click();
    await page.getByLabel('Title (5 to 120 characters)').fill('Call about drive timings');
    await page.getByLabel('What happened (10+ characters)').fill('A head called about drive timings.');
    if (!(await page.getByText('Log it at board level').count())) problems.push('the board cannot log at board level');
    await page.getByRole('button', { name: 'Raise it' }).click();
    const raise = (page.rpcCalls ?? []).find((c) => c.name === 'raise_issue');
    if (raise?.body.p_category !== 'operations' || raise?.body.p_to_board !== false || !raise?.body.p_department_id) problems.push(`raising sent ${JSON.stringify(raise?.body)}`);
  } },
  // A drive's own pin, from a pasted Google Maps link.
  { name: 'drive-pin', path: '/drives?drive=DRV-3', session: true, wait: 1500, act: async (page, problems) => {
    const box = page.getByRole('region', { name: 'Location on the map' });
    await box.getByRole('button', { name: 'Add the location on the map' }).click();
    const link = box.getByLabel('Google Maps link');
    await link.fill('https://maps.app.goo.gl/abc');
    if (!(await box.getByText('That is a short link').count())) problems.push('a short link gets no advice');
    await link.fill('https://www.google.com/maps/place/Library/@18.5,73.8,15z/data=!3m1!4b1!3d18.5204!4d73.8567');
    if ((await box.getByLabel('Latitude').inputValue()) !== '18.520400') problems.push('the link did not place the pin');
    await page.waitForTimeout(600);
    await page.screenshot({ path: join(OUT, `drive-pin-${page.viewportSize().width}.png`) });
    await box.getByRole('button', { name: 'Save location' }).click(); await page.waitForTimeout(400);
    const sent = (page.rpcCalls ?? []).find((c) => c.name === 'set_drive_location')?.body ?? {};
    if (sent.p_lat !== 18.5204 || sent.p_lng !== 73.8567) problems.push(`saving sent ${JSON.stringify(sent)}`);
  } },
  // A drive's photo: added on DRV-1, already there on DRV-2. The browser is made to act like Safari, which cannot make a WebP.
  { name: 'drive-cover', path: '/drives', session: true, wait: 1500,
    tables: { drives: TABLES.drives.map((d) => ({ ...d, cover_path: d.drive_id === 'DRV-2' ? `${d.drive_id}/a.webp` : null })) },
    rpcs: { can_set_drive_cover: true, set_drive_cover: { ok: true, previousPath: null } }, act: async (page, problems) => {
      const sent = [];
      await page.route('**/storage/v1/object/drive-covers/**', (r) => { sent.push({ type: r.request().headers()['content-type'], body: r.request().postDataBuffer() }); return r.fulfill({ status: 200, contentType: 'application/json', body: '{"Key":"x"}' }); });
      const shown = await page.locator('.drv .dcover').evaluateAll((l) => l.filter((i) => i.complete && i.naturalWidth).length);
      if (shown !== 1) problems.push('the drive photo does not show');
      if (await page.getByRole('button', { name: /^Remove photo/ }).count() !== 1) problems.push('Remove photo is not only on the drive that has one');
      await page.evaluate(() => {
        const real = HTMLCanvasElement.prototype.toBlob;
        HTMLCanvasElement.prototype.toBlob = function (done, type, q) { return real.call(this, done, type === 'image/webp' ? 'image/png' : type, q); };
      });
      await page.locator('article.drv', { has: page.locator('h3', { hasText: 'Reading circle' }) }).locator('input[type=file]').setInputFiles('public/brand/drive-share.jpg');
      await page.getByText('Photo saved.').first().waitFor({ timeout: 20000 }).catch(async () => problems.push(`the photo was not saved: ${(await page.locator('.notice').allInnerTexts()).join(' | ')}`));
      const call = (page.rpcCalls ?? []).filter((c) => c.name === 'set_drive_cover').pop()?.body;
      if (!/^DRV-1\/[0-9a-f-]{36}\.webp$/.test(call?.p_path ?? '')) problems.push(`wrong path saved: ${call?.p_path}`);
      const file = sent[0]?.body;
      const at = file?.indexOf('WEBP') ?? -1;
      if (at < 8 || file.subarray(at - 8, at - 4).toString() !== 'RIFF') problems.push('the upload is not a real WebP');
      else if (file.length > 170 * 1024) problems.push(`the upload is ${file.length} bytes`);
      await page.waitForTimeout(400);
    } },
  { name: 'drives-actions', path: '/drives', session: true, wait: 1500, act: async (page, problems) => {
    const phone = page.viewportSize().width < 600;
    const press = async (loc, step) => {
      try { if (phone) await loc.tap({ timeout: 8000 }); else await loc.click({ timeout: 8000 }); }
      catch (e) { throw new Error(`${step}: ${e.message.split('\n').filter((l) => /intercepts|Timeout/.test(l)).slice(0, 2).join(' | ')}`); }
      await page.waitForTimeout(400);
    };
    const lastCall = (name) => (page.rpcCalls ?? []).filter((c) => c.name === name).pop();
    const card = (title) => page.locator('article.drv, article.drow', { has: page.locator('h3', { hasText: title }) });
    const upcoming = await page.locator('#upcoming-heading ~ ul .drv h3').allTextContents();
    if (upcoming.join('|') !== 'Reading circle at the community library|Volfest helpers|Volfest at the auditorium') problems.push(`Coming up lists ${upcoming.join(', ')}`);
    const earlier = await page.locator('#earlier-heading ~ ul .drow h3').allTextContents();
    if (earlier.join('|') !== 'Story hour at the shelter|Maths games at the school') problems.push(`Earlier lists ${earlier.join(', ')}`);
    if (!(await card('Volfest helpers').textContent()).includes('20 of 20 places taken')) problems.push('the event does not show it is full');
    if (!(await card('Volfest helpers').getByRole('button', { name: 'Join the waitlist' }).count())) problems.push('a full event offers no waitlist');
    if (!(await card('Story hour at the shelter').getByRole('link', { name: /Run this drive/ }).count())) problems.push('the POC has no link to run the drive');
    if (!(await card('Reading circle').textContent()).includes('Your shift: Welcome desk')) problems.push('the volunteer does not see their shift');
    await press(card('Reading circle').getByRole('button', { name: 'Still coming' }), 'still coming');
    if (lastCall('confirm_drive')?.body.p_drive_id !== 'DRV-1') problems.push('Still coming did not confirm DRV-1');
    await press(card('Reading circle').getByRole('button', { name: 'Can’t come' }), 'cant come');
    if (!(await card('Reading circle').textContent()).includes('join again later')) problems.push('pulling out 30 hours before should not warn about late notice');
    await press(card('Reading circle').getByRole('button', { name: 'Yes, I can’t come' }), 'confirm pull out');
    const pulled = lastCall('rsvp_drive');
    if (!pulled || pulled.body.p_going !== false || pulled.body.p_drive_id !== 'DRV-1') problems.push('pulling out did not call rsvp_drive(false)');
    // Feedback on the finished drive.
    const maths = card('Maths games');
    if (!(await maths.textContent()).includes('1.5 hours added')) problems.push('the finished drive does not show the hours added');
    // The form is folded behind one button (page-weight pass, 12 Dec 2026).
    if (await maths.getByLabel('What went well').count()) problems.push('the feedback form is open before Give feedback');
    await press(maths.getByRole('button', { name: 'Give feedback' }), 'give feedback');
    await press(maths.locator('.rating-option', { hasText: '4' }), 'rating');
    await maths.getByLabel('What went well').fill('The number-line game worked well.');
    await press(maths.getByRole('button', { name: 'Send feedback' }), 'send feedback');
    const fb = lastCall('submit_drive_feedback');
    if (!fb || fb.body.p_rating !== 4 || fb.body.p_drive_id !== 'DRV-4') problems.push(`feedback sent ${JSON.stringify(fb?.body)}`);
    // Plan a drive.
    await press(page.getByRole('button', { name: 'Plan a drive' }), 'plan');
    const form = page.getByRole('dialog', { name: 'Plan a drive' });
    await form.getByLabel('Title').fill('Book drive at the market');
    // A drive's location comes from the Places page: nothing is typed, and an unready site can't be chosen.
    if (await form.locator('input[list="drive-spots"]').count()) problems.push('a drive still takes a typed location');
    const at = form.getByRole('combobox', { name: 'Location' });
    if (!(await at.locator('option[value="PLC-7"]').isDisabled())) problems.push('a location without a POC can be chosen');
    await at.selectOption('PLC-3');
    await page.screenshot({ path: join(OUT, `drives-plan-${page.viewportSize().width}.png`) });
    await form.getByLabel('Date').fill('2027-01-10');
    await form.getByRole('spinbutton', { name: 'Places' }).fill('10');
    await press(form.getByRole('button', { name: 'Plan it' }), 'plan it');
    const made = lastCall('create_drive');
    if (!made || made.body.p_title !== 'Book drive at the market' || made.body.p_capacity !== 10 || made.body.p_kind !== 'drive' || !made.body.p_department_id
      || made.body.p_site_id !== 'PLC-3' || made.body.p_location !== '' || made.body.p_poc_member_id !== 'PK-MBR-SYNTH07')
      problems.push(`plan sent ${JSON.stringify(made?.body)}`);
    await page.waitForTimeout(300);
    if (await page.getByRole('dialog', { name: 'Plan a drive' }).count()) problems.push('the plan drawer stayed open after planning');
    if (await page.getByRole('region', { name: 'Summary' }).count()) problems.push('Drives still has the summary tiles');
    await page.screenshot({ path: join(OUT, `drives-actions-${page.viewportSize().width}.png`), fullPage: true });
  } },
  // The POC's desk: the steps, the register, leaving times, photo link.
  { name: 'drive-desk', path: '/drives?drive=DRV-3', session: true, wait: 1500, act: async (page, problems) => {
    const phone = page.viewportSize().width < 600;
    const press = async (loc, step) => {
      try { if (phone) await loc.tap({ timeout: 8000 }); else await loc.click({ timeout: 8000 }); }
      catch (e) { throw new Error(`${step}: ${e.message.split('\n').filter((l) => /intercepts|Timeout|waiting for/.test(l)).slice(0, 3).join(' | ')}`); }
      await page.waitForTimeout(400);
    };
    const lastCall = (name) => (page.rpcCalls ?? []).filter((c) => c.name === name).pop();
    if ((await page.locator('.drive-step').count()) !== 8) problems.push('the desk does not show the eight steps');
    const shiftStep = await page.locator('.drive-step', { hasText: 'Roles and shifts' }).textContent();
    if (!shiftStep.includes('Story reader') || !shiftStep.includes('1 of 2 places filled') || !shiftStep.includes('Synthetic Volunteer · backup')) problems.push('the shifts are not shown on the desk');
    if (await page.getByRole('button', { name: 'Add a shift' }).count()) problems.push('shifts can be added after the drive has ended');
    if (!(await page.locator('.drive-step.is-done', { hasText: 'Brief everyone' }).count())) problems.push('the briefing step is not marked done');
    if (!(await page.getByRole('button', { name: 'Close and add hours' }).isDisabled())) problems.push('closing is allowed while someone has no leaving time');
    if (!(await page.locator('.drive-step', { hasText: 'Close the drive' }).textContent()).includes('1 person still needs a leaving time')) problems.push('the desk does not say who still needs a leaving time');
    const register = await page.locator('.drive-step', { hasText: 'Run it' }).textContent();
    if (!register.includes('Missed 1 before')) problems.push('the no-show count is not on the register');
    if (!register.includes('On the no-show list')) problems.push('the manual no-show listing is not on the register');
    if (!register.includes('Said running late')) problems.push('the late notice is not on the register');
    if (!(await page.locator('.drive-step', { hasText: 'Run it' }).textContent()).includes('Synthetic Helper (under 24 hours’ notice)')) problems.push('the late cancellation is not listed');
    await press(page.getByRole('button', { name: 'Left: Synthetic Member' }), 'left');
    const left = lastCall('record_drive_attendance');
    if (!left || left.body.p_member_id !== 'PK-MBR-SYNTH02' || !left.body.p_left_at || !left.body.p_arrived_at) problems.push(`Left sent ${JSON.stringify(left?.body)}`);
    await press(page.getByRole('button', { name: 'Arrived: Synthetic Volunteer' }), 'arrived');
    const arrived = lastCall('record_drive_attendance');
    if (arrived?.body.p_member_id !== 'PK-MBR-SYNTH05' || arrived.body.p_left_at !== null) problems.push('Arrived did not record an arrival only');
    const fbText = (await page.locator('.drive-feedback-summary').textContent()) ?? '';
    if (!fbText.includes('4.0 out of 5') || !fbText.includes('1 of the 3 who came (33% replied)')) problems.push(`the feedback summary reads ${fbText.slice(0, 120)}`);
    if (!fbText.includes('Not replied yet: Synthetic Reader.')) problems.push('the summary does not list who has not replied (without yourself)');
    if ((await page.locator('.rating-bars li').count()) !== 5) problems.push('the ratings are not shown as five bars');
    await press(page.getByRole('button', { name: 'Remind the 1 person who hasn’t replied' }), 'remind');
    if (lastCall('remind_drive_feedback')?.body.p_drive_id !== 'DRV-3') problems.push('the feedback reminder was not sent');
    await page.getByLabel('Photo folder link', { exact: false }).fill('https://drive.example.org/folder/story-hour');
    await press(page.getByRole('button', { name: 'Save link' }), 'save link');
    if (lastCall('set_drive_photo_link')?.body.p_url !== 'https://drive.example.org/folder/story-hour') problems.push('the photo link was not saved');
    await page.screenshot({ path: join(OUT, `drive-desk-${page.viewportSize().width}.png`), fullPage: true });
  } },
  { name: 'drive-desk-volunteers', path: '/drives?drive=DRV-3', session: true, wait: 1500, rpcs: {
    drive_volunteers: [
      { member_id: 'VOL-SYN1', display_name: 'Synthetic Volunteer With A Rather Long Name', rsvp_status: 'going', standby: false, confirmed_at: ISO(20), late_notice_at: ISO(4.2), late_minutes: 20, cancelled_late: false, arrived_at: null, left_at: null, hours: null, attendance_outcome: null, rsvp_outcome: null, past_no_shows: 0, on_no_show_list: false, volunteer: true, under18: true, consent_in: false, feedback: null },
      { member_id: 'VOL-SYN2', display_name: 'Synthetic Adult', rsvp_status: 'going', standby: false, confirmed_at: null, late_notice_at: null, late_minutes: null, cancelled_late: false, arrived_at: ISO(4), left_at: null, hours: null, attendance_outcome: null, rsvp_outcome: null, past_no_shows: 0, on_no_show_list: false, volunteer: true, under18: false, consent_in: true, feedback: { rating: 5, went_well: 'Synthetic', improve: '', submitted_at: ISO(1) } }],
    drive_volunteer_phone: { phone: null }, record_volunteer_attendance: { ok: true } }, act: async (page, problems) => {
    const lastCall = (name) => (page.rpcCalls ?? []).filter((c) => c.name === name).pop();
    const run = page.locator('.drive-step', { hasText: 'Run it' });
    const text = await run.textContent();
    if (!text.includes('Under 18, consent not in yet') || !text.includes('about 20 minutes')) problems.push('the register does not show consent or how late');
    await page.getByRole('button', { name: /^Show phone number ?: Synthetic Volunteer With/ }).click();
    await run.getByText('No phone number.', { exact: false }).waitFor({ timeout: 4000 }).catch(() => problems.push('a missing phone number is not explained'));
    await run.screenshot({ path: join(OUT, 'drive-desk-volunteers-register-' + page.viewportSize().width + '.png') });
    await page.getByRole('button', { name: 'Arrived: Synthetic Volunteer With' }).click(); await page.waitForTimeout(400);
    const c = lastCall('record_volunteer_attendance');
    if (c?.body.p_volunteer_id !== 'VOL-SYN1' || !c.body.p_arrived_at || lastCall('record_drive_attendance')) problems.push('Arrived sent ' + JSON.stringify(c?.body));
  } },
  { name: 'drive-desk-needs-location', path: '/drives?drive=DRV-1', session: true, wait: 1500, rpcs: { drive_volunteers: [], link_place: { ok: true } }, act: async (page, problems) => {
    const step = page.locator('.drive-step', { hasText: 'Open it to volunteers' });
    if (await step.getByRole('button', { name: 'Open to volunteers' }).count()) problems.push('a drive with a typed address can open to volunteers');
    await step.getByRole('combobox', { name: 'Location' }).selectOption('PLC-3');
    await step.screenshot({ path: join(OUT, 'drive-desk-needs-location-step-' + page.viewportSize().width + '.png') });
    await step.getByRole('button', { name: 'Use this location' }).click(); await page.waitForTimeout(400);
    const c = (page.rpcCalls ?? []).filter((x) => x.name === 'link_place').pop();
    if (c?.body.p_kind !== 'drive' || c.body.p_ref_id !== 'DRV-1' || c.body.p_place_id !== 'PLC-3') problems.push('linking sent ' + JSON.stringify(c?.body));
  } },
  // A location's POC with no department to run: their own location only, already chosen.
  { name: 'drives-site-poc', path: '/drives', session: true, wait: 1500,
    profile: { ...PROFILE, roles: PROFILE.roles.filter((r) => r.roleCode === 'regular_member'), capabilities: PROFILE.capabilities.filter((c) => /self$/.test(c.code)) },
    rpcs: { drive_sites: [
      { place_id: 'PLC-3', name: 'Synthetic Park Library', area: 'Near the synthetic market', city: 'Synthetic Old Town', ready: true, in_launch: false, poc_member_id: 'PK-MBR-SYNTH01', poc_name: 'Synthetic Member' },
      { place_id: 'PLC-8', name: 'Synthetic Other Hall', area: null, city: 'Synthetic Old Town', ready: true, in_launch: false, poc_member_id: 'PK-MBR-SYNTH07', poc_name: 'Synthetic Manager' }] }, act: async (page, problems) => {
    await page.getByRole('button', { name: 'Plan a drive' }).click();
    const form = page.getByRole('dialog', { name: 'Plan a drive' });
    const at = form.getByRole('combobox', { name: 'Location' });
    if ((await at.inputValue()) !== 'PLC-3') problems.push('their one location is not already chosen');
    if (await at.locator('option[value="PLC-8"]').count()) problems.push('another POC’s location is offered');
    if (await form.getByLabel('Type').count() || await form.getByLabel('Department').count()) problems.push('a POC is asked for a type or department');
    await form.getByLabel('Title').fill('Saturday stories');
    await form.getByLabel('Date').fill('2027-01-10');
    await page.screenshot({ path: join(OUT, `drives-site-poc-form-${page.viewportSize().width}.png`) });
    await form.getByRole('button', { name: 'Plan it' }).click(); await page.waitForTimeout(400);
    const made = (page.rpcCalls ?? []).filter((c) => c.name === 'create_drive').pop();
    if (made?.body.p_site_id !== 'PLC-3' || made.body.p_poc_member_id !== 'PK-MBR-SYNTH01') problems.push(`plan sent ${JSON.stringify(made?.body)}`);
  } },
  { name: 'drive-desk-open-volunteers', path: '/drives?drive=DRV-1', session: true, wait: 1500, tables: { drives: TABLES.drives.map((d) => ({ ...d, site_id: 'PLC-3' })) }, rpcs: { drive_volunteers: [], set_drive_volunteers: { ok: true } }, act: async (page, problems) => {
    const step = page.locator('.drive-step', { hasText: 'Open it to volunteers' });
    await step.getByLabel('Area volunteers see').fill('Aundh, Pune');
    await step.screenshot({ path: join(OUT, 'drive-desk-open-volunteers-step-' + page.viewportSize().width + '.png') });
    await step.getByRole('button', { name: 'Open to volunteers' }).click(); await page.waitForTimeout(400);
    const c = (page.rpcCalls ?? []).filter((x) => x.name === 'set_drive_volunteers').pop();
    if (c?.body.p_open !== true || c.body.p_area !== 'Aundh, Pune') problems.push('opening sent ' + JSON.stringify(c?.body));
  } },
  { name: 'drive-desk-share', path: '/drives?drive=DRV-1', session: true, wait: 1500, tables: { drives: TABLES.drives.map((d) => ({ ...d, site_id: 'PLC-3', volunteers_welcome: true, volunteer_area: 'Aundh, Pune' })) }, rpcs: { drive_volunteers: [] }, act: async (page, problems) => {
    const box = page.locator('.share-drive');
    const wa = decodeURIComponent(await box.getByRole('link', { name: 'Share on WhatsApp' }).getAttribute('href') ?? '');
    if (!wa.startsWith('https://wa.me/?text=') || !wa.includes('Aundh, Pune') || !wa.endsWith('https://volunteer.projectkitab.org/d/DRV-1')) problems.push('WhatsApp gets ' + wa);
    if (TABLES.drives.some((d) => wa.includes(d.title) || wa.includes(d.location))) problems.push('the message gives away the title or address');
    await box.getByRole('button', { name: 'Copy link' }).click(); await page.waitForTimeout(300);
    if (!/copied|blocked/i.test(await box.getByRole('status').innerText())) problems.push('copying says nothing');
    await box.scrollIntoViewIfNeeded(); await box.screenshot({ path: join(OUT, 'drive-desk-share-box-' + page.viewportSize().width + '.png') });
  } },
  { name: 'event-desk', path: '/drives?drive=DRV-5', session: true, wait: 1500, act: async (page, problems) => {
    const lastCall = (name) => (page.rpcCalls ?? []).filter((c) => c.name === name).pop();
    const tl = (await page.locator('.event-timeline').textContent()) ?? '';
    if (!tl.includes('Started late: the timeline expects 3 weeks')) problems.push('the late start is not shown on the event timeline');
    if ((await page.locator('.event-timeline li').count()) !== 7) problems.push('the event timeline does not show seven stages');
    if ((await page.locator('.event-timeline li.is-done').count()) !== 2) problems.push('brief in and the call should be the only stages done');
    if (!(await page.locator('.event-timeline li', { hasText: 'Lock the list' }).textContent()).includes('Due')) problems.push('the lock does not say when it is due');
    if (await page.getByRole('button', { name: 'Call for volunteers' }).count()) problems.push('the call can be sent twice');
    await page.getByRole('button', { name: 'Lock the list' }).click({ timeout: 8000 });
    await page.waitForTimeout(400);
    if (lastCall('set_event_list_locked')?.body.p_locked !== true) problems.push('Lock the list did not lock it');
  } },
  // A Google Doc on a request opens in Google's viewer inside the portal (preview for the other
  // department), with Open in Google as the way out. Google itself is stubbed: no network.
  { name: 'requests-google-doc', path: '/requests', session: true, wait: 1500, roles: [{ roleCode: 'department_manager', departmentId: 'content_writing' }],
    rpcs: { my_department_requests: RPCS.my_department_requests.map((r) => r.request_id === 'REQ-1' ? { ...r, link_url: 'https://docs.google.com/document/d/SYNTHdoc1234567890abc/edit?usp=sharing' } : r) },
    act: async (page, problems) => {
      await page.route('https://docs.google.com/**', (route) => route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>Synthetic</title><p>Synthetic document</p>' }));
      const press = async (loc, step) => { try { await loc.click({ timeout: 8000 }); } catch (e) { throw new Error(step + ': ' + e.message.split('\n').filter((l) => /intercepts|Timeout|waiting for/.test(l)).slice(0, 3).join(' | ')); } };
      await press(page.getByRole('button', { name: 'View here : Brief folder' }).first(), 'view here');
      await page.waitForTimeout(600);
      const viewer = page.getByRole('dialog', { name: 'Brief folder' });
      if (!(await viewer.count())) { problems.push('the Google viewer did not open'); return; }
      const src = await viewer.locator('iframe.google-frame').getAttribute('src');
      if (src !== 'https://docs.google.com/document/d/SYNTHdoc1234567890abc/preview') problems.push(`the viewer shows ${src}, not the preview`);
      const out = await viewer.getByRole('link', { name: /^Open in Google/ }).getAttribute('href');
      if (out !== 'https://docs.google.com/document/d/SYNTHdoc1234567890abc/edit?usp=sharing') problems.push(`Open in Google goes to ${out}`);
      await press(viewer.getByRole('button', { name: 'Edit', exact: true }), 'edit');
      await page.waitForTimeout(300);
      if ((await viewer.locator('iframe.google-frame').getAttribute('src')) !== 'https://docs.google.com/document/d/SYNTHdoc1234567890abc/edit') problems.push('Edit did not switch to Google’s editor');
      await press(viewer.getByRole('button', { name: /^Close/ }), 'close');
      await page.waitForTimeout(600);
      if (await page.getByRole('dialog', { name: 'Brief folder' }).count()) problems.push('Close did not close the viewer');
    } },
  { name: 'drive-desk-shifts', path: '/drives?drive=DRV-1', session: true, wait: 1500, act: async (page, problems) => {
    const phone = page.viewportSize().width < 600;
    const press = async (loc, step) => {
      try { if (phone) await loc.tap({ timeout: 8000 }); else await loc.click({ timeout: 8000 }); }
      catch (e) { throw new Error(step + ': ' + e.message.split('\n').filter((l) => /intercepts|Timeout|waiting for/.test(l)).slice(0, 3).join(' | ')); }
      await page.waitForTimeout(400);
    };
    const lastCall = (name) => (page.rpcCalls ?? []).filter((c) => c.name === name).pop();
    await page.getByLabel('Add to Welcome desk').selectOption('PK-MBR-SYNTH05');
    await press(page.getByRole('button', { name: 'Give a place on Welcome desk' }), 'give a place');
    const given = lastCall('assign_drive_shift');
    if (given?.body.p_shift_id !== 'SHF-3' || given.body.p_member_id !== 'PK-MBR-SYNTH05' || given.body.p_backup !== false) problems.push('Give a place sent ' + JSON.stringify(given?.body));
    await press(page.getByRole('button', { name: 'Make backup: Synthetic Council Member' }), 'make backup');
    if (lastCall('assign_drive_shift')?.body.p_backup !== true) problems.push('Make backup did not ask for a backup');
    await press(page.getByRole('button', { name: 'Add a shift' }), 'add a shift');
    const form = page.getByRole('form', { name: 'New shift' });
    await form.getByLabel('Role').fill('Games corner');
    await form.getByLabel('Places').fill('3');
    await press(form.getByRole('button', { name: 'Add shift' }), 'add shift');
    const saved = lastCall('save_drive_shift');
    if (saved?.body.p_role !== 'Games corner' || saved.body.p_places !== 3 || saved.body.p_shift_id !== null || saved.body.p_drive_id !== 'DRV-1') problems.push('Add shift sent ' + JSON.stringify(saved?.body));
    await page.screenshot({ path: join(OUT, 'drive-desk-shifts-' + page.viewportSize().width + '.png'), fullPage: true });
  } },
  { name: 'journey', path: '/drives?view=pipeline', session: true, wait: 1500, act: async (page, problems) => {
    const phone = page.viewportSize().width < 600;
    const press = async (loc, step) => {
      try { if (phone) await loc.tap({ timeout: 8000 }); else await loc.click({ timeout: 8000 }); }
      catch (e) { throw new Error(step + ': ' + e.message.slice(0, 200)); }
      await page.waitForTimeout(400);
    };
    const lastCall = (name) => (page.rpcCalls ?? []).filter((c) => c.name === name).pop();
    const nudge = page.locator('#nudge-heading ~ ul');
    if (!(await nudge.textContent()).includes('Synthetic Quiet Volunteer')) problems.push('the quiet volunteer is not under Needs a nudge');
    if ((await nudge.textContent()).includes('Synthetic Regular')) problems.push('a regular who still comes is under Needs a nudge');
    const stages = (await page.getByRole('region', { name: 'Stages' }).textContent()) ?? '';
    if (!stages.includes('Regular') || !stages.includes('Brought a friend')) problems.push('the stages are missing: ' + stages);
    await press(page.getByRole('button', { name: /^Regular/ }), 'filter regular');
    const everyone = await page.locator('#journey-heading ~ ul').textContent();
    if (!everyone.includes('Synthetic Regular') || everyone.includes('Synthetic First Timer')) problems.push('filtering by stage did not work');
    if (!everyone.includes('5 drives, last on') || !everyone.includes('Heard through their university')) problems.push('the regular row lacks drives or source: ' + everyone);
    await press(page.getByRole('button', { name: /^Regular/ }), 'clear filter');
    await press(page.getByRole('button', { name: 'Record how they heard: Synthetic First Timer' }), 'open source');
    const form = page.getByRole('form', { name: 'Source for Synthetic First Timer' });
    await form.getByLabel('How they heard').selectOption('friend');
    await form.getByLabel('Friend’s Member ID', { exact: false }).fill('PK-MBR-SYNTH33');
    await press(form.getByRole('button', { name: 'Save' }), 'save source');
    const saved = lastCall('record_volunteer_source');
    if (saved?.body.p_member_id !== 'PK-MBR-SYNTH32' || saved.body.p_heard_from !== 'friend' || saved.body.p_brought_by !== 'PK-MBR-SYNTH33') problems.push('Save sent ' + JSON.stringify(saved?.body));
    await page.screenshot({ path: join(OUT, 'journey-' + page.viewportSize().width + '.png'), fullPage: true });
  } },
  { name: 'universities', path: '/drives?view=universities', session: true, wait: 1500, act: async (page, problems) => {
    const phone = page.viewportSize().width < 600;
    const press = async (loc, step) => {
      try { if (phone) await loc.tap({ timeout: 8000 }); else await loc.click({ timeout: 8000 }); }
      catch (e) { throw new Error(step + ': ' + e.message.slice(0, 200)); }
      await page.waitForTimeout(400);
    };
    for (const city of ['Delhi', 'Pune']) if (!(await page.getByRole('heading', { name: city }).count())) problems.push('no heading for ' + city);
    const text = (await page.locator('main').textContent()) ?? '';
    if (!text.includes('1 without a POC')) problems.push('the count of colleges without a POC is missing');
    if (!text.includes('POC Synthetic University POC') || !text.includes('No POC yet')) problems.push('the POCs are not shown');
    if (!(await page.getByRole('list', { name: 'Contacts at Synthetic College of Arts' }).count())) problems.push('the launched college shows no contacts');
    await press(page.getByRole('button', { name: 'Choose a POC: Synthetic Institute of Technology' }), 'open POC form');
    const form = page.getByRole('form', { name: 'POC for Synthetic Institute of Technology' });
    await form.getByLabel('University POC').selectOption('PK-MBR-SYNTH42');
    await press(form.getByRole('button', { name: 'Save' }), 'save POC');
    const saved = (page.rpcCalls ?? []).filter((c) => c.name === 'set_university_poc').pop();
    if (saved?.body.p_partner_id !== 'PTR-SYN2' || saved.body.p_member_id !== 'PK-MBR-SYNTH42') problems.push('Save sent ' + JSON.stringify(saved?.body));
    await page.screenshot({ path: join(OUT, 'universities-' + page.viewportSize().width + '.png'), fullPage: true });
  } },
  // Migration 5300: internships and their reports.
  { name: 'internships', path: '/internships', session: true, wait: 1500, act: async (page, problems) => {
    const phone = page.viewportSize().width < 600;
    const press = async (loc, step) => {
      try { if (phone) await loc.tap({ timeout: 8000 }); else await loc.click({ timeout: 8000 }); }
      catch (e) { throw new Error(step + ': ' + e.message.slice(0, 200)); }
      await page.waitForTimeout(400);
    };
    const lastCall = (n) => (page.rpcCalls ?? []).filter((c) => c.name === n).pop();
    const pick = async (loc, value, step) => { try { await loc.selectOption(value, { timeout: 8000 }); } catch (e) { throw new Error(step + ': ' + e.message.slice(0, 200)); } };
    for (const h of ['Reports to write', 'Reported and closed']) if (!(await page.getByRole('heading', { name: h }).count())) problems.push('no heading ' + h);
    const text = (await page.locator('main').textContent()) ?? '';
    if (!text.includes('Report overdue')) problems.push('the overdue report is not marked');
    if (!text.includes('12 h counted, 3 drives')) problems.push('the supervisor does not see the hours and drives');
    await press(page.getByRole('button', { name: 'Read the report: Synthetic Past Intern' }), 'read report');
    if (!(await page.getByRole('article', { name: 'Internship report' }).getByText('Outstanding').count())) problems.push('the sent report does not show its ratings');
    await press(page.getByRole('button', { name: 'Close the report' }), 'close report');
    await press(page.getByRole('button', { name: 'Write the report: Synthetic Intern' }), 'write report');
    const form = page.getByRole('form', { name: 'Internship report: Synthetic Intern' });
    // Ratings are stars (Geometry Box D): each star is a radio named with its level.
    for (const [area, level] of [['Reliability', 'Strong'], ['Quality of work', 'Meets'], ['Communication', 'Meets'], ['Teamwork and conduct', 'Outstanding']]) {
      await press(form.getByRole('radiogroup', { name: area + ': rating' }).locator('label').nth(['Needs work', 'Meets', 'Strong', 'Outstanding'].indexOf(level)), area + ' rating');
      if (!(await form.getByRole('radiogroup', { name: area + ': rating' }).getByRole('radio', { name: level }).isChecked())) problems.push(`pressing the ${level} star did not choose it`);
      await form.getByLabel(area + ': one-line reason').fill('Synthetic reason for ' + area);
    }
    await form.getByLabel('What went well').fill('Ran the reading corner well.');
    await form.getByLabel('What to work on').fill('Plan drives a week earlier.');
    await pick(form.getByLabel('Outcome'), 'completed', 'outcome');
    await press(form.getByRole('button', { name: 'Send the report' }), 'send report');
    const sent = lastCall('send_internship_report');
    if (sent?.body.p_internship_id !== 'INT-SYN1' || sent.body.p_teamwork !== 'outstanding' || sent.body.p_outcome !== 'completed') problems.push('Send sent ' + JSON.stringify(sent?.body));
    await press(page.getByRole('button', { name: 'Open an internship' }), 'open form');
    const open = page.getByRole('form', { name: 'Open an internship' });
    await pick(open.getByLabel(/^Intern(?!s)/), 'PK-MBR-SYNTH53', 'intern');
    await pick(open.getByLabel('Supervisor', { exact: false }), 'PK-MBR-SYNTH01', 'supervisor');
    await pick(open.getByLabel(/^University/), 'PTR-SYN1', 'university');
    await page.screenshot({ path: join(OUT, 'internships-' + page.viewportSize().width + '.png'), fullPage: true });
    await press(open.getByRole('button', { name: 'Open internship' }), 'open internship');
    const opened = lastCall('open_internship');
    if (opened?.body.p_member_id !== 'PK-MBR-SYNTH53' || opened.body.p_partner_id !== 'PTR-SYN1' || opened.body.p_supervisor_member_id !== 'PK-MBR-SYNTH01') problems.push('Open sent ' + JSON.stringify(opened?.body));
  } },
  { name: 'internships-intern', path: '/internships', session: true, wait: 1500, profile: PERSONAS.volunteer,
    rpcs: { internships: [internship({ internshipId: 'INT-SYN2', memberId: 'PK-MBR-SYNTH01', name: 'Synthetic Volunteer', isMine: true, isSupervisor: false,
      canWrite: false, canManage: false, status: 'reported', due: false, overdue: false, numbers: null, outcome: 'completed', reported: true, report: internReport })] },
    act: async (page, problems) => {
      if (!(await page.getByText('Your internship').count())) problems.push('the intern is not told it is their internship');
      if (await page.getByRole('button', { name: /Open an internship|Write the report|Change supervisor|Reopen/ }).count()) problems.push('the intern sees HR or supervisor buttons');
      await page.getByRole('button', { name: 'Read the report: Your internship' }).click();
      if (!(await page.getByText('Plan drives a week earlier.').count())) problems.push('the intern cannot read their report');
      await page.screenshot({ path: join(OUT, 'internships-intern-' + page.viewportSize().width + '.png'), fullPage: true });
    } },
  { name: 'internships-empty', path: '/internships', session: true, wait: 1200, profile: PERSONAS.volunteer, rpcs: { internships: [] },
    act: async (page, problems) => {
      if (!(await page.getByText('No internships here').count())) problems.push('an empty list has no empty state');
    } },
  // Migration 6000: messaging, phase 1.
  { name: 'messages', path: '/messages?c=dep:DEP-SYN1', session: true, wait: 1500, tables: {
    // Volunteer A shows their photo to everyone; the others get coloured initials. The Outreach conversation is the pr department's.
    departments: DEPARTMENTS, channels: [{ channel_id: 'dep:DEP-SYN1', department_id: 'pr' }],
    member_cards: [{ member_id: 'PK-MBR-SYNTH61', photo_path: 'PK-MBR-SYNTH61/photo.jpg' }]
  }, act: async (page, problems) => {
    const phone = page.viewportSize().width < 700;
    // Avatars: a shared photo shows as a picture, everyone else as initials on their own colour.
    const avs = await page.locator('.msg .member-av').evaluateAll((els) => els.map((e) => ({ img: !!e.querySelector('img'), text: e.textContent, bg: getComputedStyle(e).backgroundColor })));
    if (avs.length < 3) problems.push('message avatars missing: ' + avs.length);
    else {
      if (!avs[1].img) problems.push('a photo shown to everyone does not appear next to their message');
      if (avs[0].img || avs[0].text !== 'SH') problems.push('a member without a shared photo does not get initials: ' + JSON.stringify(avs[0]));
      if (avs[0].bg === avs[2].bg) problems.push('two members get the same avatar colour here: ' + avs[0].bg);
    }
    if (!phone) {
      const tile = page.locator('.msg-tile.is-dept');
      if ((await tile.count()) !== 1) problems.push('the department conversation tile is not colour-coded');
    }
    const lastCall = (n) => (page.rpcCalls ?? []).filter((c) => c.name === n).pop();
    if (!lastCall('mark_channel_read')) problems.push('opening a conversation does not mark it read');
    const main = (await page.locator('main').textContent()) ?? '';
    for (const t of ['Posters are ready', 'Message hidden by a manager', 'New']) if (!main.includes(t)) problems.push('the conversation does not show ' + t);
    if (!(await page.locator('.msg.is-mention').count())) problems.push('a message that mentions you is not marked');
    if (phone) {
      const box = await page.locator('.msg-main').boundingBox();
      const vw = page.viewportSize();
      if (!box || box.y > 1 || box.height < vw.height - 1) problems.push('the open conversation does not fill the phone screen');
      const cbox = await page.locator('.msg-compose').boundingBox();
      if (!cbox || cbox.y + cbox.height > vw.height + 1) problems.push('the composer is off the bottom of the phone screen');
      // iPhone: the keyboard covers the page without resizing it, so the open chat follows the visible
      // area (lib/viewport.ts). Chromium has no such keyboard, so play one: 400px left, view slid 120px.
      if (!(await page.evaluate(() => document.documentElement.classList.contains('vv-lock')))) problems.push('the chat list behind an open chat can still scroll');
      await page.evaluate(() => { const r = document.documentElement; r.style.setProperty('--vv-h', '400px'); r.style.setProperty('--vv-top', '120px'); });
      const kb = await page.locator('.msg-main').boundingBox();
      if (!kb || Math.abs(kb.y - 120) > 1 || Math.abs(kb.height - 400) > 1) problems.push('the open chat does not follow the area above the keyboard: ' + JSON.stringify(kb));
      const ckb = await page.locator('.msg-compose').boundingBox();
      if (!ckb || ckb.y + ckb.height > 521) problems.push('the composer is under the keyboard');
      await page.evaluate(() => { const r = document.documentElement; r.style.setProperty('--vv-h', innerHeight + 'px'); r.style.setProperty('--vv-top', '0px'); });
    }
    const field = page.getByLabel('Message Synthetic Outreach');
    await field.fill('Thanks @Synth');
    if (!(await page.getByRole('list', { name: 'People to mention' }).count())) problems.push('typing @ does not offer people');
    await page.getByRole('list', { name: 'People to mention' }).getByRole('button', { name: /Synthetic Head/ }).click();
    await field.press('End'); await field.type('I will bring it.');
    await page.screenshot({ path: join(OUT, 'messages-thread-' + page.viewportSize().width + '.png') });
    await field.press('Enter'); await page.waitForTimeout(400);
    const s = lastCall('send_message');
    if (s?.body.p_channel !== 'dep:DEP-SYN1' || !String(s.body.p_body).includes('@Synthetic Head') || JSON.stringify(s.body.p_mentions) !== '["PK-MBR-SYNTH03"]') problems.push('Send sent ' + JSON.stringify(s?.body));
    // @all: offered first in the list, sent as the word 'all' for the server to expand.
    await field.fill('@a');
    const first = page.getByRole('list', { name: 'People to mention' }).getByRole('button').first();
    if (!/Everyone in this conversation/.test((await first.textContent()) ?? '')) problems.push('typing @a does not offer @all first');
    await first.click(); await field.press('End'); await field.type('the room is booked'); await field.press('Enter'); await page.waitForTimeout(400);
    const sa = lastCall('send_message');
    if (sa?.body.p_body !== '@all the room is booked' || JSON.stringify(sa?.body.p_mentions) !== '["all"]') problems.push('@all sent ' + JSON.stringify(sa?.body));
    await page.locator('.msg-title').click(); await page.waitForTimeout(300);
    await page.getByRole('radio', { name: 'Nothing' }).click(); await page.waitForTimeout(400);
    const n = lastCall('set_channel_notify');
    if (n?.body.p_level !== 'none') problems.push('the notify choice sent ' + JSON.stringify(n?.body));
    await page.screenshot({ path: join(OUT, 'messages-details-' + page.viewportSize().width + '.png') });
    await page.getByRole('button', { name: 'Done' }).click(); await page.waitForTimeout(300);
    // Phase 2: reactions, the actions sheet, edits, pins and threads.
    if (!(await page.locator('.msg-pins').count())) problems.push('the pinned strip is missing');
    if ((await page.locator('#msg-MSG-SYN1 .msg-react').count()) !== 2) problems.push('reactions do not show on the message');
    await page.locator('#msg-MSG-SYN1 .msg-react').first().click(); await page.waitForTimeout(300);
    if (lastCall('toggle_reaction')?.body.p_emoji !== '👍') problems.push('tapping a reaction sent ' + JSON.stringify(lastCall('toggle_reaction')?.body));
    await page.locator('#msg-MSG-SYN2').click({ button: 'right' }); await page.waitForTimeout(300);
    if (!(await page.locator('dialog.msg-sheet[open]').count())) problems.push('right-click does not open the actions sheet');
    await page.screenshot({ path: join(OUT, 'messages-actions-' + page.viewportSize().width + '.png') });
    await page.locator('dialog.msg-sheet').getByRole('button', { name: 'Party' }).click(); await page.waitForTimeout(300);
    const r = lastCall('toggle_reaction');
    if (r?.body.p_message !== 'MSG-SYN2' || r?.body.p_emoji !== '🎉') problems.push('the sheet reaction sent ' + JSON.stringify(r?.body));
    await page.locator('#msg-MSG-SYN1').click({ button: 'right' }); await page.waitForTimeout(300);
    await page.locator('dialog.msg-sheet').getByRole('button', { name: 'Edit', exact: true }).click(); await page.waitForTimeout(200);
    const edit = page.getByLabel('Edit your message');
    await edit.fill('Posters are ready for Saturday.'); await edit.press('Enter'); await page.waitForTimeout(400);
    if (lastCall('edit_message')?.body.p_body !== 'Posters are ready for Saturday.') problems.push('editing sent ' + JSON.stringify(lastCall('edit_message')?.body));
    await page.locator('#msg-MSG-SYN1').click({ button: 'right' }); await page.waitForTimeout(300);
    await page.locator('dialog.msg-sheet').getByRole('button', { name: 'Unpin' }).click(); await page.waitForTimeout(300);
    if (lastCall('unpin_message')?.body.p_message !== 'MSG-SYN1') problems.push('Unpin did not reach the server');
    await page.getByRole('button', { name: '2 replies' }).click(); await page.waitForTimeout(600);
    if (!lastCall('thread_messages')) problems.push('opening a thread does not load it');
    const thread = page.locator('.msg-thread');
    if (!(await thread.isVisible())) problems.push('the thread panel does not open');
    if (!((await thread.textContent()) ?? '').includes('I can put them up')) problems.push('the thread does not show its replies');
    if (phone) {
      const tb = await thread.boundingBox(); const vw = page.viewportSize();
      if (!tb || tb.y > 1 || tb.height < vw.height - 1) problems.push('the thread does not fill the phone screen');
    }
    const reply = page.getByLabel('Reply in the thread');
    await reply.fill('Count me in.');
    await page.screenshot({ path: join(OUT, 'messages-threadpanel-' + page.viewportSize().width + '.png') });
    await reply.press('Enter'); await page.waitForTimeout(400);
    const sr = lastCall('send_message');
    if (sr?.body.p_parent !== 'MSG-SYN1' || sr?.body.p_body !== 'Count me in.') problems.push('a thread reply sent ' + JSON.stringify(sr?.body));
    await page.getByRole('button', { name: 'Close thread' }).click(); await page.waitForTimeout(400);
    if (await page.locator('.msg-thread').count()) problems.push('Close thread does not close it');
    if (phone) {
      await page.getByRole('button', { name: 'Back to chats' }).click(); await page.waitForTimeout(300);
      if (!(await page.locator('.msg-row').first().isVisible())) problems.push('Back does not return to the list');
    }
    await page.screenshot({ path: join(OUT, 'messages-list-' + page.viewportSize().width + '.png') });
  } },
  // Messaging update, phase 1: formatting, quote reply, forward, delete, any emoji, drafts, pin to top.
  // One list with private chats and groups; starting each; reporting; a message kept as a decision.
  { name: 'chats', path: '/messages', session: true, wait: 1500, profile: PERSONAS.head, tables: { departments: DEPARTMENTS },
    rpcs: {
      my_channels: [
        { channelId: 'dm:SYN1', withId: 'PK-MBR-SYNTH61', kind: 'direct', label: 'Synthetic Volunteer A', state: 'open', reason: '', canPost: true, notify: 'all', unread: 2, mentions: 0,
          last: { author: 'Synthetic Volunteer A', mine: false, text: 'Chai after the drive?', at: ISO(1) } },
        { channelId: 'chat:SYN1', withId: null, kind: 'custom', label: 'Book fair, both teams', state: 'open', reason: '', canPost: true, notify: 'all', unread: 1, mentions: 0,
          last: { author: 'Synthetic Volunteer B', mine: false, text: 'Stall 14 is ours.', at: ISO(2) } },
        { channelId: 'dep:DEP-SYN1', withId: null, kind: 'department', label: 'Synthetic Outreach', state: 'open', reason: '', canPost: true, notify: 'mentions', unread: 0, mentions: 0, last: null }],
      channel_messages: { channelId: 'dm:SYN1', kind: 'direct', withId: 'PK-MBR-SYNTH61', iBlocked: false, label: 'Synthetic Volunteer A', state: 'open', canPost: true, canPin: true, reason: 'Only the two of you are here.', notify: 'all', lastReadAt: ISO(5), pins: [],
        messages: [
          { messageId: 'MSG-C1', authorId: 'PK-MBR-SYNTH61', author: 'Synthetic Volunteer A', badge: 'Tier 1', mine: false, text: 'Can you print twenty posters?', hidden: false, mentionsMe: false, mentions: [], edited: false, at: ISO(1), canEdit: false, pinned: false, replies: 0, lastReplyAt: null, reactions: [] },
          { messageId: 'MSG-C2', authorId: 'PK-MBR-SYNTH61', author: 'Synthetic Volunteer A', badge: 'Tier 1', mine: false, text: 'Chai after the drive?', hidden: false, mentionsMe: false, mentions: [], edited: false, at: ISO(1), canEdit: false, pinned: false, replies: 0, lastReplyAt: null, reactions: [] }] },
      channel_people: [{ memberId: 'PK-MBR-SYNTH61', name: 'Synthetic Volunteer A', badge: 'Tier 1' }, { memberId: 'PK-MBR-SYNTH03', name: 'Synthetic Head', badge: 'Head' }],
      flag_message: { ok: true }, toggle_decision: { ok: true, decision: true },
      department_roster: [{ member_id: 'PK-MBR-SYNTH61', display_name: 'Synthetic Volunteer A', member_type: 'regular_member', tier: 'tier_1', can_receive_work: true }]
    }, act: async (page, problems) => {
      const last = (n) => (page.rpcCalls ?? []).filter((c) => c.name === n).pop();
      const rows = page.locator('.msg-groups .msg-row');
      await page.screenshot({ path: join(OUT, 'chats-list-' + page.viewportSize().width + '.png') });
      if ((await rows.count()) !== 2) problems.push('chats nobody has written in should fold away: ' + (await rows.count()) + ' rows');
      if ((await page.locator('.msg-count.is-you').count()) !== 1) problems.push('only the private chat should carry a gold count');
      await page.getByRole('button', { name: '1 chat with no messages' }).click(); await page.waitForTimeout(200);
      if ((await rows.count()) !== 3) problems.push('the folded chats do not open');
      await page.getByRole('group', { name: 'Show' }).getByRole('button', { name: 'People' }).click(); await page.waitForTimeout(200);
      if ((await rows.count()) !== 1) problems.push('People should show private chats only');
      // A group across departments.
      await page.getByRole('button', { name: 'New chat' }).click(); await page.waitForTimeout(500);
      await page.getByRole('button', { name: 'Make a group' }).click(); await page.waitForTimeout(200);
      const start = page.getByRole('button', { name: /Start the group/ });
      if (!(await start.isDisabled())) problems.push('a group can start with nobody in it');
      await page.getByLabel('Group name').fill('Book fair, both teams');
      await page.getByRole('checkbox', { name: 'Content Writing', exact: true }).check();
      if (!(await start.isDisabled())) problems.push('a head can bring in departments without their own');
      await page.getByRole('checkbox', { name: 'Public Relations', exact: true }).check();
      await page.getByRole('radio', { name: 'Directors and managers' }).click();
      await page.locator('.chat-pick label').first().click();
      await page.screenshot({ path: join(OUT, 'chats-group-' + page.viewportSize().width + '.png') });
      await start.click(); await page.waitForTimeout(600);
      const made = last('create_group')?.body;
      if (made?.p_departments?.length !== 2 || made?.p_scope !== 'heads' || made?.p_members?.length !== 1) problems.push('the group was not sent as chosen: ' + JSON.stringify(made));
      // A private chat: two messages in a row read as one, and no name on each.
      if ((await page.locator('.msg.is-next').count()) !== 1) problems.push('messages in a row are not joined');
      await page.locator('.msg').first().focus(); await page.keyboard.press('Enter'); await page.waitForTimeout(300);
      const sheet = page.locator('.msg-sheet');
      if (await sheet.getByRole('button', { name: 'Flag to a manager' }).count()) problems.push('a private message offers a manager instead of HR');
      await sheet.getByRole('button', { name: 'Keep as a decision' }).click(); await page.waitForTimeout(300);
      if (last('toggle_decision')?.body?.p_message !== 'MSG-C1') problems.push('the decision was not kept');
      await page.locator('.msg').first().focus(); await page.keyboard.press('Enter'); await page.waitForTimeout(300);
      await sheet.getByRole('button', { name: 'Make it a task' }).click(); await page.waitForTimeout(700);
      const text = page.locator('.chat-task textarea').first();
      if (!(await text.inputValue()).includes('print twenty posters')) problems.push('the task does not carry the message');
      await page.keyboard.press('Escape'); await page.waitForTimeout(500);
      await page.locator('.msg').first().focus(); await page.keyboard.press('Enter'); await page.waitForTimeout(300);
      await sheet.getByRole('button', { name: 'Report to HR' }).click(); await page.waitForTimeout(500);
      await page.getByLabel('What is wrong with it?').fill('Synthetic reason'); await page.getByRole('button', { name: 'Send to HR' }).click(); await page.waitForTimeout(500);
      if (last('flag_message')?.body?.p_message !== 'MSG-C1') problems.push('the report was not sent');
      // Block, behind a confirmation.
      await page.locator('.msg-title').click(); await page.waitForTimeout(600);
      await page.getByRole('button', { name: 'Block Synthetic Volunteer A' }).click();
      if (last('set_member_block')) problems.push('blocking did not ask first');
      await page.getByRole('button', { name: 'Block', exact: true }).click(); await page.waitForTimeout(500);
      if (last('set_member_block')?.body?.p_blocked !== true) problems.push('the block was not sent');
    } },
  // Laptops: a chat beside another page, which stays usable.
  { name: 'chat-dock', path: '/work', session: true, wait: 1500, tables: { departments: DEPARTMENTS }, act: async (page, problems) => {
    const pill = page.locator('.chat-pill');
    if (page.viewportSize().width < 1100) { if (await pill.isVisible()) problems.push('the chat button shows where there is no room beside the page'); return; }
    await pill.click(); await page.waitForTimeout(900);
    await page.locator('.chat-dock .msg-row').filter({ hasText: 'Synthetic Outreach' }).click(); await page.waitForTimeout(900);
    if (!page.url().endsWith('/work')) problems.push('opening a chat left the page');
    if (!((await page.locator('.chat-dock').textContent()) ?? '').includes('Posters are ready')) problems.push('the chat beside the page shows no messages');
    const d = await page.locator('.chat-dock').boundingBox(), m = await page.locator('main > div').boundingBox();
    if (d && m && m.x + m.width > d.x + 1) problems.push('the chat covers the page');
    await page.getByRole('button', { name: 'Back to chats' }).click(); await page.waitForTimeout(300);
    if (!(await page.locator('.chat-dock .msg-row').count())) problems.push('Back does not return to the list');
    await page.locator('.chat-dock .msg-row').filter({ hasText: 'Synthetic Outreach' }).click(); await page.waitForTimeout(700);
  } },
  { name: 'messages-phase1', path: '/messages?c=dep:DEP-SYN1', session: true, wait: 1500,
    tables: { departments: DEPARTMENTS, channels: [{ channel_id: 'dep:DEP-SYN1', department_id: 'pr', description: 'Synthetic outreach notes', icon: '📚' }], channel_settings: [] },
    rpcs: {
      channel_messages: { channelId: 'dep:DEP-SYN1', label: 'Synthetic Outreach', state: 'open', canPost: true, canPin: true, canModerate: true, reason: 'You are in Synthetic Outreach.', notify: 'mentions', lastReadAt: ISO(1), pins: [], messages: [
        { messageId: 'MSG-P1', authorId: 'PK-MBR-SYNTH03', author: 'Synthetic Head', badge: 'Head', mine: true, canDelete: true, text: 'Bring *both* banners and the _new_ `box`.\n- banner\n- box', hidden: false, mentionsMe: false, mentions: [], edited: false, at: ISO(3), canEdit: true, pinned: false, replies: 0, lastReplyAt: null, reactions: [] },
        { messageId: 'MSG-P2', authorId: 'PK-MBR-SYNTH61', author: 'Synthetic Volunteer A', badge: 'Tier 1', mine: false, text: 'On it.', quote: { messageId: 'MSG-P1', author: 'Synthetic Head', text: 'Bring both banners.' }, forwarded: true, hidden: false, mentionsMe: false, mentions: [], edited: false, at: ISO(2), canEdit: false, pinned: false, replies: 0, lastReplyAt: null, reactions: [] },
        { messageId: 'MSG-P3', authorId: 'PK-MBR-SYNTH62', author: 'Synthetic Volunteer B', badge: 'Tier 1', mine: false, text: null, hidden: true, deleted: true, mentionsMe: false, mentions: [], edited: false, at: ISO(1), canEdit: false, pinned: false, replies: 0, lastReplyAt: null, reactions: [] }
      ] }
    },
    act: async (page, problems) => {
      const phone = page.viewportSize().width < 700;
      const lastCall = (n) => (page.rpcCalls ?? []).filter((c) => c.name === n).pop();
      const first = page.locator('#msg-MSG-P1');
      if ((await first.locator('strong').textContent()) !== 'both' || (await first.locator('em').textContent()) !== 'new' || (await first.locator('.msg-md-list li').count()) !== 2) problems.push('message formatting does not render');
      const main = (await page.locator('main').textContent()) ?? '';
      for (const s of ['Forwarded', 'Bring both banners.', 'Message deleted.']) if (!main.includes(s)) problems.push('the conversation does not show ' + s);
      const sheet = page.locator('dialog.msg-sheet');
      const open = async (id) => { await page.locator('#msg-' + id).click({ button: 'right' }); await page.waitForTimeout(250); };
      await open('MSG-P2'); await sheet.getByRole('button', { name: 'Reply', exact: true }).click(); await page.waitForTimeout(200);
      const field = page.getByLabel('Message Synthetic Outreach');
      await field.fill('Thank you.');
      await page.screenshot({ path: join(OUT, 'messages-phase1-reply-' + page.viewportSize().width + '.png') });
      await field.press('Enter'); await page.waitForTimeout(400);
      const q = lastCall('send_quote');
      if (q?.body.p_quote !== 'MSG-P2' || q?.body.p_body !== 'Thank you.') problems.push('a quoted reply sent ' + JSON.stringify(q?.body));
      await open('MSG-P1'); await sheet.getByRole('button', { name: 'Delete for everyone' }).click(); await page.waitForTimeout(300);
      await page.getByRole('dialog', { name: 'Delete message' }).getByRole('button', { name: 'Delete for everyone' }).click(); await page.waitForTimeout(400);
      if (lastCall('delete_message')?.body.p_message !== 'MSG-P1') problems.push('Delete did not reach the server');
      await open('MSG-P2'); await sheet.getByRole('button', { name: 'More emoji' }).click(); await page.waitForTimeout(400);
      const grid = page.getByRole('dialog', { name: 'React' });
      if ((await grid.locator('.msg-emoji-grid button').count()) < 300) problems.push('the emoji picker is nearly empty');
      await page.screenshot({ path: join(OUT, 'messages-phase1-emoji-' + page.viewportSize().width + '.png') });
      await grid.getByRole('button', { name: '🦒' }).click(); await page.waitForTimeout(300);
      if (lastCall('toggle_reaction')?.body.p_emoji !== '🦒') problems.push('the picker reaction sent ' + JSON.stringify(lastCall('toggle_reaction')?.body));
      await open('MSG-P2'); await sheet.getByRole('button', { name: 'Forward' }).click(); await page.waitForTimeout(500);
      await page.getByRole('dialog', { name: 'Forward message' }).locator('.msg-pin-list button').first().click(); await page.waitForTimeout(400);
      if (lastCall('forward_message')?.body.p_message !== 'MSG-P2') problems.push('Forward did not reach the server');
      // Unsent text is still there after leaving the conversation.
      await field.fill('A synthetic draft'); await page.reload(); await page.waitForTimeout(1500);
      if ((await page.getByLabel('Message Synthetic Outreach').inputValue()) !== 'A synthetic draft') problems.push('the draft was lost');
      await page.locator('.msg-title').click(); await page.waitForTimeout(300);
      await page.screenshot({ path: join(OUT, 'messages-phase1-details-' + page.viewportSize().width + '.png') });
      await page.getByRole('button', { name: 'Pin to the top of your list' }).click(); await page.waitForTimeout(300);
      if (lastCall('set_channel_pinned')?.body.p_pinned !== true) problems.push('pinning the conversation sent ' + JSON.stringify(lastCall('set_channel_pinned')?.body));
      await page.getByRole('button', { name: 'Done' }).click(); await page.waitForTimeout(300);
      if (phone) {
        // Swipe a message to the right to reply.
        await page.locator('#msg-MSG-P2').evaluate((el) => {
          const r = el.getBoundingClientRect(), y = r.top + r.height / 2;
          const fire = (type, x) => el.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerType: 'touch', clientX: x, clientY: y }));
          fire('pointerdown', 40); fire('pointermove', 70); fire('pointermove', 130); fire('pointerup', 130);
        });
        await page.waitForTimeout(300);
        if (!(await page.locator('.msg-replying').count())) problems.push('swiping right does not start a reply');
      }
    } },
  // Messaging update, phase 2: search, mentions, saved, the gallery and going to a date.
  { name: 'messages-phase2', path: '/messages?c=dep:DEP-SYN1', session: true, wait: 1500, tables: { departments: DEPARTMENTS, message_saved: [] },
    rpcs: {
      search_messages: [{ messageId: 'MSG-SYN1', parentId: null, channelId: 'dep:DEP-SYN1', channel: 'Synthetic Outreach', author: 'Synthetic Head', at: ISO(30), text: 'Posters are ready for the weekend.' }],
      my_mentions: [], saved_messages: [],
      channel_media: { pictures: [{ messageId: 'MSG-SYN1', parentId: null, channelId: 'dep:DEP-SYN1', channel: 'Synthetic Outreach', author: 'Synthetic Head', at: ISO(30), text: 'Photo', path: 'PK-MBR-SYNTH03/pic.jpg', width: 640, height: 480 }],
        links: [{ messageId: 'MSG-SYN2', parentId: null, channelId: 'dep:DEP-SYN1', channel: 'Synthetic Outreach', author: 'Synthetic Volunteer A', at: ISO(2), text: 'Plan', url: 'https://example.org/a-very-long-synthetic-link/that/should/not/push/the/drawer/wider' }] },
      message_anchor: { messageId: 'MSG-SYN1', before: ISO(1) }
    },
    act: async (page, problems) => {
      const lastCall = (n) => (page.rpcCalls ?? []).filter((c) => c.name === n).pop();
      const phone = page.viewportSize().width < 700;
      const shot = (n) => page.screenshot({ path: join(OUT, 'messages-phase2-' + n + '-' + page.viewportSize().width + '.png') });
      await page.locator('#msg-MSG-SYN1').click({ button: 'right' }); await page.waitForTimeout(250);
      await page.locator('dialog.msg-sheet').getByRole('button', { name: 'Save', exact: true }).click(); await page.waitForTimeout(300);
      if (lastCall('toggle_saved')?.body.p_message !== 'MSG-SYN1') problems.push('Save did not reach the server');
      await page.locator('.msg-title').click(); await page.waitForTimeout(300);
      await page.getByLabel('Go to a date').fill('2026-12-01'); await page.waitForTimeout(500);
      if (lastCall('message_anchor')?.body.p_date !== '2026-12-01') problems.push('the date sent ' + JSON.stringify(lastCall('message_anchor')?.body));
      const latest = page.getByRole('button', { name: 'Back to the latest messages' });
      await latest.waitFor({ timeout: 4000 }).catch(() => {});
      if (!(await latest.isVisible())) problems.push('an older page does not offer the way back');
      else await latest.click();
      await page.locator('.msg-title').click(); await page.waitForTimeout(300);
      await page.getByRole('button', { name: 'Pictures and links' }).click(); await page.waitForTimeout(500);
      const g = page.getByRole('dialog', { name: 'Pictures and links' });
      if (!(await g.locator('.msg-link-row a').count())) problems.push('the gallery lists no link');
      await shot('gallery');
      await g.getByRole('button', { name: 'Done' }).click(); await page.waitForTimeout(300);
      if (phone) { await page.getByRole('button', { name: 'Back to chats' }).click(); await page.waitForTimeout(300); }
      await page.getByRole('button', { name: 'Find messages' }).click(); await page.waitForTimeout(300);
      const d = page.getByRole('dialog', { name: 'Find messages' });
      await d.getByLabel('Search messages').fill('posters'); await d.getByRole('button', { name: 'Search' }).click(); await page.waitForTimeout(500);
      if (lastCall('search_messages')?.body.p_query !== 'posters') problems.push('search sent ' + JSON.stringify(lastCall('search_messages')?.body));
      await shot('search');
      await d.getByRole('tab', { name: 'Saved' }).click(); await page.waitForTimeout(400);
      if (!((await d.textContent()) ?? '').includes('Nothing saved yet')) problems.push('an empty saved list says nothing');
      await d.getByRole('tab', { name: 'Search' }).click(); await page.waitForTimeout(200);
      await d.getByLabel('Search messages').fill('posters'); await d.getByRole('button', { name: 'Search' }).click(); await page.waitForTimeout(400);
      await d.locator('.msg-pin-list button').first().click(); await page.waitForTimeout(800);
      if (await d.count()) problems.push('choosing a result leaves the drawer open');
      if (!(await page.locator('#msg-MSG-SYN1.is-flash').count())) problems.push('a search result does not open at its message');
      if (new URL(page.url()).searchParams.get('m')) problems.push('the message stays in the address after jumping');
    } },
  // Messaging update, phase 3: a link preview, several pictures and stickers.
  { name: 'messages-phase3', path: '/messages?c=dep:DEP-SYN1', session: true, wait: 1500,
    tables: { departments: DEPARTMENTS, link_previews: [] },
    rpcs: {
      channel_messages: { channelId: 'dep:DEP-SYN1', label: 'Synthetic Outreach', state: 'open', canPost: true, canPin: true, canShareImages: true, reason: 'You are in Synthetic Outreach.', notify: 'mentions', lastReadAt: ISO(1), pins: [], messages: [
        { messageId: 'MSG-R1', authorId: 'PK-MBR-SYNTH03', author: 'Synthetic Head', badge: 'Head', mine: false, text: 'See https://example.org/a-very-long-synthetic-address/that/goes/on/and/on', preview: { url: 'https://www.example.org/a-very-long-synthetic-address', title: 'A synthetic page with a rather long title that has to wrap on a phone screen', description: 'Two lines of synthetic description about nothing in particular.', hasImage: false }, hidden: false, mentionsMe: false, mentions: [], edited: false, at: ISO(3), canEdit: false, pinned: false, replies: 0, lastReplyAt: null, reactions: [] },
        { messageId: 'MSG-R2', authorId: 'PK-MBR-SYNTH61', author: 'Synthetic Volunteer A', badge: 'Tier 1', mine: false, text: 'Photo', images: [1, 2, 3].map((n) => ({ path: 'PK-MBR-SYNTH61/' + n + '.jpg', width: 640, height: 480 })), hidden: false, mentionsMe: false, mentions: [], edited: false, at: ISO(2), canEdit: false, pinned: false, replies: 0, lastReplyAt: null, reactions: [] },
        { messageId: 'MSG-R3', authorId: 'PK-MBR-SYNTH62', author: 'Synthetic Volunteer B', badge: 'Tier 1', mine: false, text: 'Sticker', sticker: 'shabash', hidden: false, mentionsMe: false, mentions: [], edited: false, at: ISO(1), canEdit: false, pinned: false, replies: 0, lastReplyAt: null, reactions: [] }
      ] }
    },
    act: async (page, problems) => {
      const lastCall = (n) => (page.rpcCalls ?? []).filter((c) => c.name === n).pop();
      const shot = (n) => page.screenshot({ path: join(OUT, 'messages-phase3-' + n + '-' + page.viewportSize().width + '.png') });
      if (!(await page.locator('#msg-MSG-R1 .msg-preview').count())) problems.push('the link preview is missing');
      if ((await page.locator('#msg-MSG-R2 .msg-pictures .msg-picture').count()) !== 3) problems.push('three pictures do not show');
      if (!(await page.getByRole('img', { name: 'Sticker: Shabash!' }).count())) problems.push('the sticker does not show');
      const wide = await page.locator('.msg-scroll').evaluate((e) => e.scrollWidth - e.clientWidth);
      if (wide > 1) problems.push('the conversation scrolls sideways by ' + wide);
      await shot('conversation');
      await page.getByRole('button', { name: 'Stickers and more' }).click(); await page.waitForTimeout(300);
      await page.getByRole('dialog', { name: 'Add to the conversation' }).getByRole('button', { name: 'Stickers' }).click(); await page.waitForTimeout(400);
      const d = page.getByRole('dialog', { name: 'Stickers' });
      if ((await d.locator('.msg-sticker').count()) !== 24) problems.push('the sticker set is not complete');
      await shot('stickers');
      await d.locator('button:has([aria-label="Sticker: On it"])').click(); await page.waitForTimeout(400);
      if (lastCall('send_sticker')?.body.p_sticker !== 'on-it') problems.push('the sticker sent ' + JSON.stringify(lastCall('send_sticker')?.body));
    } },
  // Messaging update, phase 4: a poll, an event, a Meet link, send later and the rules.
  { name: 'messages-phase4', path: '/messages?c=dep:DEP-SYN1', session: true, wait: 1500,
    tables: { departments: DEPARTMENTS, scheduled_messages: [{ scheduled_id: 'SCH-SYN1', body: 'Reminder about Saturday', send_at: ISO(-48), failed_reason: null }],
      channels: [{ channel_id: 'dep:DEP-SYN1', department_id: 'pr', description: '', icon: null, post_rule: 'default', pin_rule: 'default', share_rule: 'default', slow_seconds: 0 }], channel_settings: [] },
    rpcs: {
      channel_messages: { channelId: 'dep:DEP-SYN1', label: 'Synthetic Outreach', state: 'open', canPost: true, canPin: true, canModerate: true, reason: 'You are in Synthetic Outreach.', notify: 'mentions', lastReadAt: ISO(1), pins: [], messages: [
        { messageId: 'MSG-L1', authorId: 'PK-MBR-SYNTH03', author: 'Synthetic Head', badge: 'Head', mine: false, text: 'Which day suits you for the synthetic drive?', poll: { multiple: false, closesAt: null, closed: false, options: [{ choice: 1, label: 'Saturday', mine: false, voters: ['Synthetic Volunteer A', 'Synthetic Volunteer B'] }, { choice: 2, label: 'Sunday afternoon, after the reading circle finishes', mine: true, voters: ['Synthetic Head'] }] }, hidden: false, mentionsMe: false, mentions: [], edited: false, at: ISO(3), canEdit: false, pinned: false, replies: 0, lastReplyAt: null, reactions: [] },
        { messageId: 'MSG-L2', authorId: 'PK-MBR-SYNTH61', author: 'Synthetic Volunteer A', badge: 'Tier 1', mine: false, text: 'Planning meet', event: { title: 'Planning meet', startsAt: ISO(-72), endsAt: ISO(-73), place: 'Synthetic library, room 1', mine: null, going: ['Synthetic Head'], maybe: 1, cant: 0 }, hidden: false, mentionsMe: false, mentions: [], edited: false, at: ISO(2), canEdit: false, pinned: false, replies: 0, lastReplyAt: null, reactions: [] },
        { messageId: 'MSG-L3', authorId: 'PK-MBR-SYNTH62', author: 'Synthetic Volunteer B', badge: 'Tier 1', mine: false, text: 'Join here https://meet.google.com/abc-defg-hij', hidden: false, mentionsMe: false, mentions: [], edited: false, at: ISO(1), canEdit: false, pinned: false, replies: 0, lastReplyAt: null, reactions: [] }
      ] }
    },
    act: async (page, problems) => {
      const lastCall = (n) => (page.rpcCalls ?? []).filter((c) => c.name === n).pop();
      const shot = (n) => page.screenshot({ path: join(OUT, 'messages-phase4-' + n + '-' + page.viewportSize().width + '.png') });
      const wide = await page.locator('.msg-scroll').evaluate((e) => e.scrollWidth - e.clientWidth);
      if (wide > 1) problems.push('the conversation scrolls sideways by ' + wide);
      await shot('conversation');
      await page.locator('#msg-MSG-L1 .msg-poll button').first().click(); await page.waitForTimeout(300);
      if (JSON.stringify(lastCall('vote_poll')?.body.p_choices) !== '[1]') problems.push('the vote sent ' + JSON.stringify(lastCall('vote_poll')?.body));
      await page.locator('#msg-MSG-L2').getByRole('button', { name: 'Going', exact: true }).click(); await page.waitForTimeout(300);
      if (lastCall('rsvp_chat_event')?.body.p_status !== 'going') problems.push('the answer did not reach the server');
      if (!(await page.getByRole('link', { name: 'Join the Meet call' }).count())) problems.push('a Meet link has no Join button');
      const field = page.getByLabel('Message Synthetic Outreach');
      await field.fill('@Vol'); await page.getByRole('list', { name: 'People to mention' }).getByRole('button', { name: /^Volunteer/ }).first().click();
      await field.press('End'); await field.type('please come'); await field.press('Enter'); await page.waitForTimeout(400);
      if (!JSON.stringify(lastCall('send_message')?.body.p_mentions ?? []).includes('role:volunteer')) problems.push('a role mention sent ' + JSON.stringify(lastCall('send_message')?.body));
      const add = async (name) => { await page.getByRole('button', { name: 'Stickers and more' }).click(); await page.waitForTimeout(300); await page.getByRole('dialog', { name: 'Add to the conversation' }).getByRole('button', { name }).click(); await page.waitForTimeout(400); };
      await add('Poll');
      const poll = page.getByRole('dialog', { name: 'New poll' });
      await poll.getByLabel('Question').fill('Tea or coffee?'); await poll.getByLabel('Choice 1').fill('Tea'); await poll.getByLabel('Choice 2').fill('Coffee');
      await shot('poll');
      await poll.getByRole('button', { name: 'Post the poll' }).click(); await page.waitForTimeout(400);
      if (lastCall('create_poll')?.body.p_options?.length !== 2) problems.push('the poll sent ' + JSON.stringify(lastCall('create_poll')?.body));
      await add('Event');
      const ev = page.getByRole('dialog', { name: 'New event' });
      await ev.getByLabel('Title').fill('Story hour'); await ev.getByRole('button', { name: 'Post the event' }).click(); await page.waitForTimeout(400);
      if (lastCall('create_chat_event')?.body.p_title !== 'Story hour') problems.push('the event sent ' + JSON.stringify(lastCall('create_chat_event')?.body));
      await field.fill('See you tomorrow'); await add('Send later');
      const later = page.getByRole('dialog', { name: 'Send later' });
      if (!((await later.textContent()) ?? '').includes('Reminder about Saturday')) problems.push('waiting messages are not listed');
      await shot('later');
      await later.getByRole('button', { name: 'Schedule' }).click(); await page.waitForTimeout(400);
      if (lastCall('schedule_message')?.body.p_body !== 'See you tomorrow') problems.push('scheduling sent ' + JSON.stringify(lastCall('schedule_message')?.body));
      await later.getByRole('button', { name: 'Cancel' }).click(); await page.waitForTimeout(300);
      await page.locator('.msg-title').click(); await page.waitForTimeout(300);
      await page.getByLabel(/Slow mode/).selectOption('30');
      await shot('rules');
      await page.getByRole('button', { name: 'Save the rules' }).click(); await page.waitForTimeout(300);
      if (lastCall('set_channel_rules')?.body.p_slow !== 30) problems.push('the rules sent ' + JSON.stringify(lastCall('set_channel_rules')?.body));
    } },
  // Migrations 8600 to 8630: an announcement, a picture, a Drive link and a hidden message.
  { name: 'messages-phase5', path: '/messages?c=dep:DEP-SYN1', session: true, wait: 1500,
    tables: { departments: DEPARTMENTS },
    rpcs: {
      channel_messages: { channelId: 'dep:DEP-SYN1', label: 'Synthetic Outreach', state: 'open', canPost: true, canPin: true, canModerate: false, reason: 'You are in Synthetic Outreach.', notify: 'all', lastReadAt: null, pins: [], messages: [
        { messageId: 'MSG-P1', authorId: 'PK-MBR-SYNTH61', author: 'Synthetic Volunteer A', badge: 'Tier 2', mine: false, text: 'Who is bringing the books?', hidden: false, mentions: [], reactions: [], replies: 0, at: ISO(3) },
        { messageId: 'MSG-P2', authorId: 'PK-MBR-SYNTH01', author: 'Synthetic Member', badge: 'Member', mine: true, text: 'I am.', hidden: false, mentions: [], reactions: [], replies: 0, at: ISO(2) }
      ] },
      channel_people: [{ memberId: 'PK-MBR-SYNTH61', name: 'Synthetic Volunteer A', badge: 'Tier 2' }, { memberId: 'PK-MBR-SYNTH01', name: 'Synthetic Member', badge: 'Member' }],
      channel_presence: { readTo: ISO(1), people: [
        { memberId: 'PK-MBR-SYNTH61', name: 'Synthetic Volunteer A', online: true, lastSeen: ISO(0), status: 'At the library till five, back after that', typing: true },
        { memberId: 'PK-MBR-SYNTH01', name: 'Synthetic Member', online: true, lastSeen: ISO(0), status: null, typing: false }] },
      member_profile_card: { cardStyle: 'torn_sheet', memberSince: ISO(4000), memberId: 'PK-MBR-SYNTH61', name: 'Synthetic Volunteer A', mine: false, badge: 'Tier 2', departments: [{ id: 'pr', name: 'PR and Outreach', role: 'volunteer' }], status: 'At the library till five', online: true, lastSeen: ISO(0) },
      message_reads: { read: ['Synthetic Volunteer A'], notYet: [] }
    },
    act: async (page, problems) => {
      const shot = (n) => page.screenshot({ path: join(OUT, 'messages-phase5-' + n + '-' + page.viewportSize().width + '.png') });
      if (!(await page.getByText('Synthetic Volunteer A is typing…').count())) problems.push('the typing line is missing');
      if (!(await page.locator('#msg-MSG-P2 .msg-ticks.is-read').count())) problems.push('a read message has no two ticks');
      await shot('conversation');
      await page.locator('#msg-MSG-P1 .msg-who').click(); await page.waitForTimeout(400);
      if (!(await page.getByRole('dialog', { name: 'Profile card' }).getByText('PR and Outreach').count())) problems.push('the profile card did not open');
      await shot('card');
      await page.getByRole('dialog', { name: 'Profile card' }).getByRole('button', { name: 'Done' }).click(); await page.waitForTimeout(300);
      await page.locator('.msg-title').click(); await page.waitForTimeout(400);
      await shot('people');
      await page.keyboard.press('Escape'); await page.waitForTimeout(300);
      const field = page.getByLabel('Message Synthetic Outreach');
      await field.fill('@here'); await field.press('Escape'); await field.press('End'); await field.type(' now'); await field.press('Enter'); await page.waitForTimeout(400);
      const sent = (page.rpcCalls ?? []).filter((c) => c.name === 'send_message').pop();
      if (!JSON.stringify(sent?.body.p_mentions ?? []).includes('here')) problems.push('@here sent ' + JSON.stringify(sent?.body));
      if (!(page.rpcCalls ?? []).some((c) => c.name === 'presence_ping' && c.body?.p_typing === 'dep:DEP-SYN1')) problems.push('typing was not announced');
    } },
  { name: 'messages-announce', path: '/messages?c=dep:DEP-SYN1', session: true, wait: 1500, tables: { departments: DEPARTMENTS },
    rpcs: {
      channel_messages: { channelId: 'dep:DEP-SYN1', label: 'Synthetic Outreach', state: 'open', canPost: true, canPin: true, canAnnounce: true, canModerate: true, canShareImages: true,
        reason: 'You are in Synthetic Outreach.', notify: 'mentions', lastReadAt: ISO(1), pins: [], messages: [
          { messageId: 'MSG-A1', authorId: 'PK-MBR-SYNTH03', author: 'Synthetic Head', badge: 'Head', mine: false, text: '', hidden: false, mentionsMe: false, mentions: [], edited: false, at: ISO(3), canEdit: false, pinned: false, replies: 0, lastReplyAt: null, reactions: [], title: 'Team meeting on Saturday', text: 'Meet at ten in the synthetic library.', gotIt: false },
          { messageId: 'MSG-A1', authorId: 'PK-MBR-SYNTH03', author: 'Synthetic Head', badge: 'Head', mine: false, text: '', hidden: false, mentionsMe: false, mentions: [], edited: false, at: ISO(3), canEdit: false, pinned: false, replies: 0, lastReplyAt: null, reactions: [], messageId: 'MSG-A2', mine: true, title: 'Handbook updated', text: 'Please read the new pages: https://docs.google.com/document/d/SYNTHETIC0000000000000000000/edit', gotIt: false, receipts: { total: 9, read: 4 } },
          { messageId: 'MSG-A1', authorId: 'PK-MBR-SYNTH03', author: 'Synthetic Head', badge: 'Head', mine: false, text: '', hidden: false, mentionsMe: false, mentions: [], edited: false, at: ISO(3), canEdit: false, pinned: false, replies: 0, lastReplyAt: null, reactions: [], messageId: 'MSG-A3', text: 'Photo', image: { path: 'PK-MBR-SYNTH03/pic.jpg', width: 640, height: 480 } },
          { messageId: 'MSG-A1', authorId: 'PK-MBR-SYNTH03', author: 'Synthetic Head', badge: 'Head', mine: false, text: '', hidden: false, mentionsMe: false, mentions: [], edited: false, at: ISO(3), canEdit: false, pinned: false, replies: 0, lastReplyAt: null, reactions: [], messageId: 'MSG-A4', hidden: true, text: 'Synthetic words that were hidden.', hiddenReason: 'Shows a face without consent' }
        ] },
      pending_announcements: [{ messageId: 'MSG-A1', channelId: 'dep:DEP-SYN1', channel: 'Synthetic Outreach', title: 'Team meeting on Saturday', text: 'Meet at ten in the synthetic library.', author: 'Synthetic Head', at: ISO(3) }],
      announcement_receipts: { total: 9, read: 4, people: [{ memberId: 'PK-MBR-SYNTH61', name: 'Synthetic Volunteer A', readAt: null }, { memberId: 'PK-MBR-SYNTH62', name: 'Synthetic Volunteer B', readAt: ISO(2) }] }
    }, act: async (page, problems) => {
      await page.route('https://docs.google.com/**', (r) => r.fulfill({ status: 200, contentType: 'text/html', body: '<p>Synthetic preview</p>' }));
      const phone = page.viewportSize().width < 700, vw = page.viewportSize().width;
      const lastCall = (n) => (page.rpcCalls ?? []).filter((c) => c.name === n).pop();
      await page.screenshot({ path: join(OUT, 'messages-announce-card-' + vw + '.png') });
      if (await page.locator('.msg-drive iframe').count()) problems.push('a Drive preview loads before it is asked for');
      await page.getByRole('button', { name: 'Show preview' }).click(); await page.waitForTimeout(400);
      if (!(await page.locator('.msg-drive iframe').getAttribute('src'))?.endsWith('/preview')) problems.push('the preview does not use the /preview address');
      if (!(await page.locator('.msg-picture img').count())) problems.push('the picture does not show');
      if (!(await page.getByText('Shows a face without consent').count())) problems.push('a moderator does not see why it was hidden');
      await page.locator('.msg-gotit-btn').click(); await page.waitForTimeout(400);
      if (lastCall('got_it')?.body.p_message !== 'MSG-A1') problems.push('Got it sent ' + JSON.stringify(lastCall('got_it')?.body));
      await page.getByRole('button', { name: '4 of 9 read' }).click(); await page.waitForTimeout(500);
      if (!(await page.getByRole('dialog').getByText('Synthetic Volunteer A').count())) problems.push('the read list does not name who has not read it');
      await page.screenshot({ path: join(OUT, 'messages-readlist-' + vw + '.png') });
      await page.getByRole('button', { name: 'Done' }).click(); await page.waitForTimeout(300);
      await page.getByRole('button', { name: 'Announce', exact: true }).click(); await page.waitForTimeout(400);
      await page.getByLabel('Title').fill('Story hour moved'); await page.getByRole('dialog').getByLabel('Message').fill('It starts at eleven.');
      await page.screenshot({ path: join(OUT, 'messages-announce-form-' + vw + '.png') });
      await page.getByRole('button', { name: 'Post announcement' }).click(); await page.waitForTimeout(400);
      if (lastCall('post_announcement')?.body.p_title !== 'Story hour moved') problems.push('posting sent ' + JSON.stringify(lastCall('post_announcement')?.body));
      await page.locator('#msg-MSG-A3').click({ button: 'right', position: { x: 20, y: 10 } }); await page.waitForTimeout(300);
      await page.locator('dialog.msg-sheet').getByRole('button', { name: 'Hide message' }).click(); await page.waitForTimeout(300);
      await page.getByLabel('Reason').fill('Not appropriate here');
      await page.getByRole('dialog').getByRole('button', { name: 'Hide message' }).click(); await page.waitForTimeout(400);
      if (lastCall('hide_message')?.body.p_message !== 'MSG-A3') problems.push('hiding sent ' + JSON.stringify(lastCall('hide_message')?.body));
      // A picture is shrunk, uploaded to the member's folder, then attached.
      await page.route('https://uicheckmock.supabase.co/storage/v1/object/message-files/**', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '{"Key":"x"}' }));
      const png = await page.evaluate(() => { const c = document.createElement('canvas'); c.width = 2400; c.height = 1200; const x = c.getContext('2d'); x.fillStyle = '#2a7'; x.fillRect(0, 0, 2400, 1200); return c.toDataURL('image/png').split(',')[1]; });
      await page.locator('.msg-compose input[type=file]').setInputFiles({ name: 'synthetic.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
      await page.waitForTimeout(600);
      if (!(await page.locator('.msg-attached img').count())) problems.push('the chosen picture is not shown before sending');
      await page.locator('.msg-compose .msg-send').click(); await page.waitForTimeout(600);
      const si = lastCall('send_images'), one = si?.body.p_images?.[0];
      if (one?.width !== 1600 || one?.height !== 800 || !String(one?.path).startsWith('PK-MBR-SYNTH01/')) problems.push('send_images sent ' + JSON.stringify(si?.body));
      if (phone) { await page.getByRole('button', { name: 'Back to chats' }).click(); await page.waitForTimeout(300); }
      if (!(await page.locator('.msg-pending .msg-pending-title').count())) problems.push('the waiting announcement is not on top of the list');
      await page.screenshot({ path: join(OUT, 'messages-pending-' + vw + '.png') });
    } },
  // Migration 8620: HR gives a reason, reads, hides and reports; the board reads reports.
  { name: 'messages-audit', path: '/messages?view=audit', session: true, wait: 1200, roles: [{ roleCode: 'hr_admin', departmentId: null }],
    rpcs: {
      audit_channels: { channels: [{ channelId: 'dep:DEP-SYN1', kind: 'department', label: 'Synthetic Outreach', messages: 12, lastAt: ISO(2) }], mine: [] },
      open_audit: { ok: true, auditId: 'AUD-SYN1' },
      audit_messages: { auditId: 'AUD-SYN1', label: 'Synthetic Outreach', reason: 'A concern was raised about posts', messages: [
        { messageId: 'MSG-A1', parentId: null, author: 'Synthetic Volunteer A', at: ISO(3), title: null, text: 'Synthetic words.', hidden: false, hiddenReason: null, image: null, edits: [{ text: 'Earlier synthetic words.', replacedAt: ISO(2) }] }] }
    }, act: async (page, problems) => {
      const lastCall = (n) => (page.rpcCalls ?? []).filter((c) => c.name === n).pop();
      await page.locator('.msg-oversight select:has(option[value="dep:DEP-SYN1"])').selectOption('dep:DEP-SYN1');
      await page.getByLabel('Why you are opening it').fill('A concern was raised about posts');
      await page.screenshot({ path: join(OUT, 'messages-audit-form-' + page.viewportSize().width + '.png') });
      await page.getByRole('button', { name: 'Open and record' }).click(); await page.waitForTimeout(600);
      if (lastCall('open_audit')?.body.p_channel !== 'dep:DEP-SYN1') problems.push('opening an audit sent ' + JSON.stringify(lastCall('open_audit')?.body));
      if (!(await page.getByText('Earlier synthetic words.').count())) problems.push('an audit does not show earlier versions');
      await page.screenshot({ path: join(OUT, 'messages-audit-open-' + page.viewportSize().width + '.png') });
      await page.getByLabel('Report for the Executive Council').fill('Spoke to the member about the posts.');
      await page.getByRole('button', { name: 'File report and close' }).click(); await page.waitForTimeout(400);
      if (lastCall('file_audit_report')?.body.p_audit !== 'AUD-SYN1') problems.push('filing sent ' + JSON.stringify(lastCall('file_audit_report')?.body));
    } },
  // Interaction sounds (SND01 sine, 16 Dec 2026): the first press loads the recorded sounds from /sounds and they decode.
  { name: 'sounds', path: '/messages?c=dep:DEP-SYN1', session: true, wait: 1500, tables: { departments: DEPARTMENTS }, act: async (page, problems) => {
    const wavs = [];
    page.on('response', (r) => { if (r.url().includes('/sounds/') && r.url().endsWith('.wav')) wavs.push(r.status()); });
    await page.evaluate(() => {
      const C = window.AudioContext; window.__decoded = 0; window.__decodeFailed = 0;
      const orig = C.prototype.decodeAudioData;
      C.prototype.decodeAudioData = function (b) { return orig.call(this, b).then((x) => { window.__decoded++; return x; }, (e) => { window.__decodeFailed++; throw e; }); };
    });
    await page.locator('.msg-compose textarea, .msg-compose [contenteditable]').first().click(); await page.waitForTimeout(1500);
    const d = await page.evaluate(() => [window.__decoded, window.__decodeFailed]);
    if (wavs.length !== 12 || wavs.some((s) => s !== 200)) problems.push('the sound files did not all load: ' + JSON.stringify(wavs));
    if (d[0] !== 12 || d[1] !== 0) problems.push('the sound files did not all decode: ' + JSON.stringify(d));
  } },
  // Migration 9400: a member flags a message to the conversation's managers; a manager works the queue.
  { name: 'messages-flag', path: '/messages?c=dep:DEP-SYN1', session: true, wait: 1500, profile: PERSONAS.volunteer, tables: { departments: DEPARTMENTS },
    rpcs: { message_flag_queue: { canReview: false, messages: [] }, flag_message: { ok: true, flagId: 'MFL-SYN1' } },
    act: async (page, problems) => {
      if (await page.locator('.msg-list-head').getByRole('button', { name: /Flags/ }).count()) problems.push('a member who reviews nothing sees the Flags button');
      await page.locator('#msg-MSG-SYN2').click({ button: 'right', position: { x: 20, y: 10 } }); await page.waitForTimeout(300);
      const sheet = page.locator('dialog.msg-sheet');
      if (await sheet.getByRole('button', { name: 'Hide message' }).count()) problems.push('a member is offered Hide');
      await sheet.getByRole('button', { name: 'Flag to a manager' }).click(); await page.waitForTimeout(300);
      await page.getByLabel('What is wrong with it?').fill('Rude to a newcomer');
      await page.screenshot({ path: join(OUT, 'messages-flag-form-' + page.viewportSize().width + '.png') });
      await page.getByRole('dialog').getByRole('button', { name: 'Send to a manager' }).click(); await page.waitForTimeout(400);
      const call = (page.rpcCalls ?? []).filter((c) => c.name === 'flag_message').pop()?.body ?? {};
      if (call.p_message !== 'MSG-SYN2' || call.p_reason !== 'Rude to a newcomer') problems.push('flagging sent ' + JSON.stringify(call));
      if (!(await page.getByText('Sent to the managers of this conversation and HR.').count())) problems.push('the member is not told the flag went');
    } },
  { name: 'messages-flags', path: '/messages?view=flags', session: true, wait: 1500, profile: PERSONAS.head,
    rpcs: {
      message_flag_queue: { canReview: true, messages: [
        { messageId: 'MSG-SYN2', channelId: 'dep:DEP-SYN1', channel: 'Synthetic Outreach', author: 'Synthetic Volunteer A', sentAt: ISO(5), title: null,
          text: 'A synthetic message someone flagged.', hidden: false,
          flags: [{ flagId: 'MFL-1', by: 'Synthetic Volunteer B', reason: 'Rude to a newcomer', at: ISO(2) },
                  { flagId: 'MFL-2', by: 'Synthetic Volunteer C', reason: 'Not kind', at: ISO(1) }] }] },
      resolve_message_flags: { ok: true, closed: 2 }, hide_message: { ok: true }
    }, act: async (page, problems) => {
      const item = page.getByRole('list', { name: 'Flagged messages' }).locator('.msg-flag').first();
      const text = (await item.textContent()) ?? '';
      if (!text.includes('Synthetic Volunteer B') || !text.includes('Rude to a newcomer')) problems.push('the queue does not say who flagged it and why: ' + text.slice(0, 160));
      await page.screenshot({ path: join(OUT, 'messages-flags-' + page.viewportSize().width + '.png'), fullPage: true });
      await item.getByRole('button', { name: 'Hide message' }).click(); await page.waitForTimeout(300);
      await page.getByLabel('Reason').fill('Rude to a newcomer');
      await page.getByRole('dialog').getByRole('button', { name: 'Hide message' }).click(); await page.waitForTimeout(600);
      const calls = page.rpcCalls ?? [];
      const hide = calls.filter((c) => c.name === 'hide_message').pop()?.body ?? {};
      const close = calls.filter((c) => c.name === 'resolve_message_flags').pop()?.body ?? {};
      if (hide.p_message !== 'MSG-SYN2') problems.push('hiding sent ' + JSON.stringify(hide));
      if (close.p_message !== 'MSG-SYN2' || close.p_outcome !== 'hidden') problems.push('closing the flag sent ' + JSON.stringify(close));
    } },
  { name: 'messages-reports', path: '/messages?view=reports', session: true, wait: 1200,
    rpcs: { audit_reports: [{ reportId: 'ARP-SYN1', summary: 'Spoke to the member about the posts.', filedAt: ISO(1), channel: 'Synthetic Outreach', reason: 'A concern was raised.', openedAt: ISO(3), closedAt: ISO(1), hr: 'Synthetic HR Lead' }] },
    act: async (page, problems) => {
      if (!(await page.getByText('Spoke to the member about the posts.').count())) problems.push('the board cannot read the report');
      await page.screenshot({ path: join(OUT, 'messages-reports-' + page.viewportSize().width + '.png') });
    } },
  // Migrations 8630 and 8640: the storage meter and HR's yearly download and deletion.
  { name: 'administration-records', path: '/administration', session: true, wait: 1200, roles: [{ roleCode: 'hr_admin', departmentId: null }],
    rpcs: {
      begin_chat_export: { ok: true, exportId: 'EXP-SYN1', total: 1 },
      chat_export_page: { next: null, rows: [{ messageId: 'MSG-A1', parentId: null, channel: 'Synthetic Outreach', authorId: 'PK-MBR-SYNTH61', author: 'Synthetic Volunteer A', at: ISO(24 * 400), title: null, text: '<b>Synthetic</b> words', hiddenReason: null, images: [], toDelete: true, edits: [] }] },
      purge_old_messages: { ok: true, deleted: 3, emptied: 0, files: [] }
    }, act: async (page, problems) => {
      const lastCall = (n) => (page.rpcCalls ?? []).filter((c) => c.name === n).pop();
      if (!(await page.getByRole('heading', { name: 'Storage' }).count())) problems.push('the storage meter is missing');
      if (await page.getByRole('button', { name: 'Delete old messages' }).count()) problems.push('deleting is offered before the download');
      const [file] = await Promise.all([page.waitForEvent('download', { timeout: 8000 }), page.getByRole('button', { name: 'Download the full chat log' }).click()]);
      const html = await readFile(await file.path(), 'utf8');
      if (!html.includes('&lt;b&gt;Synthetic&lt;/b&gt; words')) problems.push('the chat log does not escape message text');
      await page.waitForTimeout(400);
      const del = page.getByRole('button', { name: 'Delete old messages' });
      if (!(await del.isDisabled())) problems.push('deleting is allowed without confirming');
      await page.getByLabel(/I have opened the file/).check(); await page.getByLabel(/Type DELETE/).fill('DELETE');
      await page.screenshot({ path: join(OUT, 'administration-records-' + page.viewportSize().width + '.png'), fullPage: true });
      await del.click(); await page.waitForTimeout(600);
      if (lastCall('purge_old_messages')?.body.p_export !== 'EXP-SYN1') problems.push('deleting sent ' + JSON.stringify(lastCall('purge_old_messages')?.body));
    } },
  // Migration 6800: a new message pops up in the corner, and not while its conversation is open.
  { name: 'message-alerts', path: '/', session: true, wait: 1500, realtime: true,
    rpcs: { message_alert: ({ p_message }) => ({
      'MSG-AL1': { messageId: 'MSG-AL1', channelId: 'announce', threadId: null, kind: 'announcement', title: 'New announcement',
                   sender: 'Synthetic Head', firstLine: 'Drive on Saturday: bring water and a cap.' },
      'MSG-AL2': { messageId: 'MSG-AL2', channelId: 'announce', threadId: null, kind: 'announcement', title: 'New announcement',
                   sender: 'Synthetic Head', firstLine: 'One more thing about Saturday.' },
      'MSG-AL3': { messageId: 'MSG-AL3', channelId: 'dep:DEP-SYN1', threadId: null, kind: 'mention', title: 'You were mentioned in Synthetic Outreach',
                   sender: 'Synthetic Member', firstLine: 'Can you check the poster text before Friday?' },
      'MSG-AL4': { messageId: 'MSG-AL4', channelId: 'grp:hr', threadId: null, kind: 'message', title: 'New message in Human Resources',
                   sender: 'Synthetic Volunteer', firstLine: 'Leave forms are in.' } })[p_message] ?? null },
    act: async (page, problems) => {
      const phone = page.viewportSize().width < 700;
      const asked = (id) => (page.rpcCalls ?? []).some((c) => c.name === 'message_alert' && c.body?.p_message === id);
      const row = (id, channel) => ({ message_id: id, channel_id: channel, author_member_id: 'PK-MBR-SYNTH03', body: 'not used' });
      const alerts = page.locator('.msg-alert');
      if ((await page.locator('.msg-alerts[aria-live="polite"]').count()) !== 1) problems.push('there is no polite live region for pop-ups');
      // Someone else's message elsewhere: a pop-up with the sender, the first line and Open.
      page.realtimeInsert('messages', row('MSG-AL1', 'announce')); await page.waitForTimeout(700);
      if (!asked('MSG-AL1')) problems.push('a new message over Realtime did not ask message_alert');
      if ((await alerts.count()) !== 1) problems.push('a new announcement shows ' + (await alerts.count()) + ' pop-ups, expected 1');
      const text = (await alerts.first().textContent()) ?? '';
      for (const t of ['New announcement', 'Synthetic Head', 'Drive on Saturday']) if (!text.includes(t)) problems.push('the pop-up does not show ' + t);
      const box = await alerts.first().boundingBox(); const vw = page.viewportSize();
      if (!box) problems.push('the pop-up is not on screen');
      else if (phone) {
        const bar = await page.locator('.tabbar').boundingBox();
        if (bar && box.y + box.height > bar.y - 4) problems.push('the pop-up covers the tab bar');
      } else if (box.x + box.width < vw.width - 64 || box.y + box.height < vw.height - 64) problems.push('the pop-up is not in the bottom-right corner');
      await page.screenshot({ path: join(OUT, 'message-alerts-toast-' + vw.width + '.png') });
      // Open goes to the conversation and clears the pop-up.
      await alerts.first().getByRole('button', { name: /^Open/ }).click(); await page.waitForTimeout(900);
      // A laptop opens it beside the page; anything smaller goes to Messages.
      if (vw.width >= 1100 ? !(await page.locator('.chat-dock .msg-convo').count()) : !page.url().includes('/messages?c=announce')) problems.push('Open went to ' + page.url());
      if (await alerts.count()) problems.push('the pop-up stays after opening its conversation');
      // A message in the conversation the member is reading: no pop-up.
      page.realtimeInsert('messages', row('MSG-AL2', 'announce')); await page.waitForTimeout(700);
      if (!asked('MSG-AL2')) problems.push('the second message was not asked about');
      if (await alerts.count()) problems.push('a pop-up showed for the conversation that is open');
      // Two more elsewhere stack; Dismiss removes one.
      page.realtimeInsert('messages', row('MSG-AL3', 'dep:DEP-SYN1')); await page.waitForTimeout(500);
      page.realtimeInsert('messages', row('MSG-AL4', 'grp:hr')); await page.waitForTimeout(700);
      if ((await alerts.count()) !== 2) problems.push('two new messages show ' + (await alerts.count()) + ' pop-ups, expected 2');
      await page.getByRole('button', { name: 'Dismiss: New message in Human Resources' }).click(); await page.waitForTimeout(300);
      if ((await alerts.count()) !== 1) problems.push('Dismiss did not remove the pop-up');
      // My own message never pops up (no question asked).
      page.realtimeInsert('messages', { ...row('MSG-AL5', 'grp:hr'), author_member_id: 'PK-MBR-SYNTH01' }); await page.waitForTimeout(400);
      if (asked('MSG-AL5')) problems.push('my own message was asked about');
      await page.screenshot({ path: join(OUT, 'message-alerts-stack-' + vw.width + '.png') });
    } },
  { name: 'messages-empty', path: '/messages', session: true, wait: 1200, profile: PERSONAS.volunteer, rpcs: { my_channels: [] },
    act: async (page, problems) => {
      if (!(await page.getByText('No chats yet').count())) problems.push('an empty list has no empty state');
    } },
  // Migration 5400: conduct on a drive.
  { name: 'conduct', path: '/conduct', session: true, wait: 1500, act: async (page, problems) => {
    const phone = page.viewportSize().width < 600;
    const press = async (loc, step) => {
      try { if (phone) await loc.tap({ timeout: 8000 }); else await loc.click({ timeout: 8000 }); }
      catch (e) { throw new Error(step + ': ' + e.message.slice(0, 200)); }
      await page.waitForTimeout(400);
    };
    const lastCall = (n) => (page.rpcCalls ?? []).filter((c) => c.name === n).pop();
    const pick = async (loc, value, step) => { try { await loc.selectOption(value, { timeout: 8000 }); } catch (e) { throw new Error(step + ': ' + e.message.slice(0, 200)); } };
    for (const h of ['With HR', 'Earlier notes']) if (!(await page.getByRole('heading', { name: h }).count())) problems.push('no heading ' + h);
    const text = (await page.locator('main').textContent()) ?? '';
    if (!text.includes('Certificates on hold')) problems.push('the certificate hold is not shown');
    if (!text.includes('I did not mean it that way')) problems.push('HR does not see the volunteer’s reply');
    await press(page.getByRole('button', { name: 'Decide: Synthetic Volunteer A' }), 'decide');
    const decide = page.getByRole('form', { name: 'Decide on the note about Synthetic Volunteer A' });
    await pick(decide.getByLabel(/^Decision/), 'not_upheld', 'decision');
    await decide.getByLabel(/^What HR decided/).fill('The POC had agreed to it earlier.');
    await press(decide.getByRole('button', { name: 'Record decision' }), 'record decision');
    const d = lastCall('decide_conduct_note');
    if (d?.body.p_note_id !== 'CDN-SYN1' || d.body.p_decision !== 'not_upheld') problems.push('Decide sent ' + JSON.stringify(d?.body));
    await press(page.getByRole('button', { name: 'Record a note' }), 'open record form');
    const form = page.getByRole('form', { name: 'Record a conduct note' });
    await pick(form.getByLabel(/^Volunteer/), 'PK-MBR-SYNTH62', 'volunteer');
    await pick(form.getByLabel(/^What it was about/), 'substances', 'category');
    if (!(await form.getByText('Always serious').count())) problems.push('an always-serious category is not explained');
    await form.getByLabel(/^What happened/).fill('Smoking beside the library gate during the drive.');
    await page.screenshot({ path: join(OUT, 'conduct-' + page.viewportSize().width + '.png'), fullPage: true });
    await press(form.getByRole('button', { name: 'Send to HR' }), 'send to HR');
    const r = lastCall('record_conduct_note');
    if (r?.body.p_drive_id !== 'DRV-SYN1' || r.body.p_member_id !== 'PK-MBR-SYNTH62' || r.body.p_severity !== 'serious' || r.body.p_category !== 'substances') problems.push('Record sent ' + JSON.stringify(r?.body));
  } },
  { name: 'conduct-volunteer', path: '/conduct', session: true, wait: 1500, profile: PERSONAS.volunteer,
    rpcs: { conduct_notes: [], conduct_options: [], my_conduct_notes: [{ noteId: 'CDN-SYN1', driveId: 'DRV-SYN1', driveTitle: 'Synthetic story hour', driveStartsAt: ISO(5),
      category: 'harassment', severity: 'serious', status: 'awaiting_hr', holdsCertificates: true, recordedAt: ISO(3), reply: null, canReply: true, decidedAt: null, decisionNote: null }] },
    act: async (page, problems) => {
      const text = (await page.locator('main').textContent()) ?? '';
      if (!text.includes('your certificates are on hold')) problems.push('the volunteer is not told about the hold');
      if (text.includes('Synthetic POC')) problems.push('the volunteer can see who wrote the note');
      if (await page.getByRole('button', { name: /Record a note|Decide/ }).count()) problems.push('the volunteer sees recorder or HR buttons');
      await page.getByRole('button', { name: 'Reply to HR' }).click();
      await page.getByLabel(/^Your reply/).fill('I did not mean it that way and have apologised.');
      await page.getByRole('button', { name: 'Send reply' }).click();
      await page.waitForTimeout(400);
      const r = (page.rpcCalls ?? []).filter((c) => c.name === 'reply_to_conduct_note').pop();
      if (r?.body.p_note_id !== 'CDN-SYN1') problems.push('Reply sent ' + JSON.stringify(r?.body));
      await page.screenshot({ path: join(OUT, 'conduct-volunteer-' + page.viewportSize().width + '.png'), fullPage: true });
    } },
  { name: 'conduct-empty', path: '/conduct', session: true, wait: 1200, profile: PERSONAS.volunteer, rpcs: { conduct_notes: [], my_conduct_notes: [], conduct_options: [] },
    act: async (page, problems) => {
      if (!(await page.getByText('No conduct notes').count())) problems.push('an empty list has no empty state');
    } },
  { name: 'universities-poc', path: '/drives?view=universities', session: true, wait: 1500, profile: { ...PERSONAS.volunteer, departments: ['volunteer_management'] },
    rpcs: { university_partners: [college({ partnerId: 'PTR-SYN1', name: 'Synthetic College of Arts', city: 'Delhi', pocMemberId: 'PK-MBR-SYNTH01', isMine: true })] },
    act: async (page, problems) => {
      if (!(await page.getByText('You look after it').count())) problems.push('the POC is not told the college is theirs');
      if (await page.getByRole('button', { name: /Choose a POC|Change POC/ }).count()) problems.push('a POC can change POCs');
    } },
  { name: 'universities-none', path: '/drives?view=universities', session: true, wait: 1200, profile: PERSONAS.volunteer,
    refuse: { university_partners: 'UNIVERSITY_POC_NOT_AUTHORISED' }, act: async (page, problems) => {
      if (!(await page.getByText('No colleges for you yet').count())) problems.push('a member with no college does not get the empty state');
    } },
  { name: 'journey-not-for-role', path: '/drives?view=journey', session: true, wait: 1200, profile: PERSONAS.volunteer,
    act: async (page, problems) => {
      if (!(await page.getByText('Not for your role').count())) problems.push('someone outside the team sees the journey');
      if ((page.rpcCalls ?? []).some((c) => c.name === 'volunteer_journey')) problems.push('the journey was fetched for someone outside the team');
    } },
  // The card photo is the menu's round icon too.
  { name: 'avatar-photo', path: '/drives', session: true, wait: 1500,
    rpcs: { my_card: { style: 'sun_halo', photoPath: 'PK-MBR-SYNTH01/synthetic.jpg', photoVisibility: 'members', memberSince: ISO(24 * 420) } },
    act: async (page, problems) => {
      const img = page.locator('.user-chip .avatar.has-photo img').filter({ visible: true });
      if (!(await img.count())) { problems.push('the menu icon does not show the card photo'); return; }
      if (!(await img.first().evaluate((el) => el.complete && el.naturalWidth > 0))) problems.push('the card photo did not load in the menu icon');
    } },
  { name: 'avatar-initials', path: '/drives', session: true, wait: 1500, act: async (page, problems) => {
    if (await page.locator('.user-chip .avatar img').count()) problems.push('a member with no photo shows an image in the menu icon');
    const text = (await page.locator('.user-chip .avatar').filter({ visible: true }).first().textContent())?.trim();
    if (!text) problems.push('a member with no photo has no initials in the menu icon');
  } },
  // Migration 5000: the briefing pack on the desk, on the volunteer's card, and check-in by role.
  { name: 'drive-desk-brief', path: '/drives?drive=DRV-1', session: true, wait: 1500, act: async (page, problems) => {
    const phone = page.viewportSize().width < 600;
    const press = async (loc, step) => {
      try { if (phone) await loc.tap({ timeout: 8000 }); else await loc.click({ timeout: 8000 }); }
      catch (e) { throw new Error(step + ': ' + e.message.split('\n').filter((l) => /intercepts|Timeout|waiting for/.test(l)).slice(0, 3).join(' | ')); }
      await page.waitForTimeout(400);
    };
    const lastCall = (name) => (page.rpcCalls ?? []).filter((c) => c.name === name).pop();
    if (!(await page.getByRole('button', { name: 'Mark briefing done' }).isDisabled())) problems.push('the briefing can be marked done with no pack');
    if (!(await page.locator('.drive-step', { hasText: 'Brief everyone' }).textContent()).includes('Write the briefing pack first')) problems.push('the desk does not say the pack comes first');
    const form = page.getByRole('form', { name: 'Briefing pack' });
    await form.getByLabel('Where to report', { exact: false }).fill('Library front desk, 9:45');
    await form.getByLabel('Map link', { exact: false }).fill('https://maps.example.org/library');
    await form.getByLabel('What to wear', { exact: false }).fill('Kitab T-shirt');
    await form.getByLabel('Who to call on the day', { exact: false }).fill('The POC, on the drive group');
    await press(form.getByRole('button', { name: 'Save briefing' }), 'save briefing');
    const saved = lastCall('save_drive_brief');
    if (saved?.body.p_drive_id !== 'DRV-1' || saved.body.p_reporting_point !== 'Library front desk, 9:45' || saved.body.p_contact !== 'The POC, on the drive group'
        || saved.body.p_map_url !== 'https://maps.example.org/library' || saved.body.p_group_url !== null || saved.body.p_dress_code !== 'Kitab T-shirt')
      problems.push('Save briefing sent ' + JSON.stringify(saved?.body));
    await page.screenshot({ path: join(OUT, 'drive-desk-brief-' + page.viewportSize().width + '.png'), fullPage: true });
  } },
  { name: 'drive-brief-card', path: '/drives', session: true, wait: 1500,
    tables: {
      drives: TABLES.drives.map((d) => d.drive_id === 'DRV-1' ? { ...d, briefed_at: ISO(2) } : d),
      drive_briefs: [{ drive_id: 'DRV-1', reporting_point: 'Library front desk, 9:45', map_url: 'https://maps.example.org/library', dress_code: 'Kitab T-shirt', bring: 'Water bottle',
        contact: 'The POC, on the drive group', group_url: 'https://chat.example.org/reading-circle', notes: '', updated_at: ISO(2) }]
    },
    act: async (page, problems) => {
      const card = page.locator('article.drv, article.drow', { has: page.locator('h3', { hasText: 'Reading circle' }) });
      const brief = card.locator('details.drive-brief-card');
      if (!(await brief.count())) { problems.push('the volunteer going does not see the briefing'); return; }
      if (!(await brief.evaluate((el) => el.open))) problems.push('the briefing is folded away under 48 hours before the drive');
      const text = await brief.textContent();
      if (!text.includes('Library front desk, 9:45') || !text.includes('Kitab T-shirt') || !text.includes('The POC, on the drive group')) problems.push('the briefing is missing details: ' + text);
      if ((await brief.getByRole('link', { name: 'Map' }).getAttribute('href')) !== 'https://maps.example.org/library') problems.push('the map link is wrong');
      if (await page.locator('article.drv, article.drow', { has: page.locator('h3', { hasText: 'Volfest' }) }).locator('details.drive-brief-card').count()) problems.push('a briefing shows on a drive the volunteer is not going to');
      await page.screenshot({ path: join(OUT, 'drive-brief-card-' + page.viewportSize().width + '.png'), fullPage: true });
    } },
  { name: 'drive-desk-by-role', path: '/drives?drive=DRV-3', session: true, wait: 1500, act: async (page, problems) => {
    const group = (name) => page.getByRole('region', { name });
    const reader = group(/^Story reader/);
    if (!(await reader.count())) { problems.push('the register is not grouped by role'); return; }
    const readerText = await reader.textContent();
    if (!readerText.includes('Synthetic Council Member') || readerText.includes('Arrived: Synthetic Member')) problems.push('the Story reader group holds the wrong people');
    if (!readerText.includes('1 of 2 arrived')) problems.push('the role does not count arrivals: ' + readerText);
    if (!readerText.includes('Backups: Synthetic Volunteer')) problems.push('the backup is not named under the role');
    const rest = await group('Not on a role').textContent();
    if (!rest.includes('Synthetic Member') || !rest.includes('Synthetic Volunteer')) problems.push('people without a role are not listed: ' + rest);
  } },
  // Migration 4900: the welcome list. The Drives page points at it; recording and undoing a welcome.
  { name: 'drives-welcome-nudge', path: '/drives', session: true, wait: 1500, act: async (page, problems) => {
    const nudge = await page.locator('.welcome-nudge').textContent().catch(() => '');
    if (!nudge.includes('2 new volunteers to welcome') || !nudge.includes('1 overdue')) problems.push('the Drives page does not point at the welcome list: ' + nudge);
  } },
  { name: 'welcome', path: '/drives?view=welcome', session: true, wait: 1500, act: async (page, problems) => {
    const phone = page.viewportSize().width < 600;
    const press = async (loc, step) => {
      try { if (phone) await loc.tap({ timeout: 8000 }); else await loc.click({ timeout: 8000 }); }
      catch (e) { throw new Error(step + ': ' + e.message.split('\n').filter((l) => /intercepts|Timeout|waiting for/.test(l)).slice(0, 3).join(' | ')); }
      await page.waitForTimeout(400);
    };
    const lastCall = (name) => (page.rpcCalls ?? []).filter((c) => c.name === name).pop();
    const text = await page.locator('main').textContent();
    if (!text.includes('Overdue since')) problems.push('the overdue volunteer is not flagged');
    if (!text.includes('Hasn’t signed in yet')) problems.push('an invited volunteer is not shown as not signed in');
    if (!text.includes('Welcomed by Synthetic Member')) problems.push('the welcomed volunteer does not say who welcomed them');
    if (text.includes('example.org')) problems.push('the welcome list shows an email address');
    await press(page.getByRole('button', { name: 'Record welcome: Synthetic New Volunteer' }), 'record welcome');
    const form = page.getByRole('form', { name: 'Welcome Synthetic New Volunteer' });
    await form.getByLabel('How').selectOption('message');
    await form.getByLabel('Note (optional)').fill('Sent the drive calendar.');
    await press(form.getByRole('button', { name: 'Save welcome' }), 'save welcome');
    const saved = lastCall('record_volunteer_welcome');
    if (saved?.body.p_member_id !== 'PK-MBR-SYNTH22' || saved.body.p_how !== 'message' || saved.body.p_note !== 'Sent the drive calendar.') problems.push('Save welcome sent ' + JSON.stringify(saved?.body));
    await press(page.getByRole('button', { name: 'Undo: welcome for Synthetic Welcomed Volunteer' }), 'undo');
    if (lastCall('clear_volunteer_welcome')?.body.p_member_id !== 'PK-MBR-SYNTH23') problems.push('Undo did not clear the welcome');
    await page.screenshot({ path: join(OUT, 'welcome-' + page.viewportSize().width + '.png'), fullPage: true });
  } },
  { name: 'onboarding', path: '/onboarding', session: true },
  // Tapping the book's own buttons: the view switch, Back to the cover, then "Open the book".
  // Before HR publishes any template: a closed book that leads to Administration, no dead buttons.
  { name: 'onboarding-empty', path: '/onboarding', session: true, empty: ['onboarding_templates', 'onboarding_template_items'], act: async (page, problems) => {
    if (await page.locator('.view-switch').count()) problems.push('Book/Checklist switch shown with nothing to switch between');
    if (!(await page.locator('.book-unwritten').count())) problems.push('the not-yet-written book is missing');
    await page.screenshot({ path: join(OUT, `onboarding-unwritten-${page.viewportSize().width}.png`), fullPage: true });
    const link = page.getByRole('link', { name: 'Write the first pages' });
    if (page.viewportSize().width < 600) await link.tap(); else await link.click();
    await page.waitForTimeout(500);
    if (!page.url().endsWith('/administration')) problems.push(`"Write the first pages" did not open Administration (${page.url()})`);
  } },
  { name: 'onboarding-taps', path: '/onboarding', session: true, act: async (page, problems) => {
    const tap = async (name) => { const b = page.getByRole('button', { name }).first(); if (page.viewportSize().width < 600) await b.tap(); else await b.click(); await page.waitForTimeout(450); };
    const folio = async () => (await page.locator('.book-folio').count()) ? page.locator('.book-folio').textContent() : null;
    await tap('Checklist');
    if (await page.locator('.book').count()) problems.push('tapping Checklist did not switch views');
    await tap('Book');
    if (!(await page.locator('.book').count())) problems.push('tapping Book did not switch back to the book');
    await tap(/Back/); await tap(/Back/);
    if ((await folio()) !== 'Page 1 of 6') problems.push(`tapping Back did not reach the cover (${await folio()})`);
    await tap('Open the book');
    if ((await folio()) !== 'Page 2 of 6') problems.push(`tapping "Open the book" did not turn the page (${await folio()})`);
    await tap(/Next/);
    if ((await folio()) !== 'Page 3 of 6') problems.push(`tapping Next did not turn the page (${await folio()})`);
  } },
  // The onboarding book: turn to the department chapter, hold to stamp, release early, keyboard stamp.
  { name: 'onboarding-book', path: '/onboarding', session: true, act: async (page, problems) => {
    const folio = () => page.locator('.book-folio').textContent();
    const stamps = () => (page.rpcCalls ?? []).filter((c) => c.name === 'set_onboarding_item');
    if ((await folio()) !== 'Page 3 of 6') problems.push(`book opened at "${await folio()}", expected the first unstamped page (3)`);
    await page.getByRole('button', { name: /Next/ }).click();
    await page.waitForTimeout(400);
    if (!(await page.locator('.book[data-dept]').count())) problems.push('department chapter page did not take the department colour');
    const box = await page.locator('.seal').boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down(); await page.waitForTimeout(250); await page.mouse.up(); await page.waitForTimeout(200);
    if (stamps().length) problems.push('releasing the seal early still stamped');
    await page.mouse.down(); await page.waitForTimeout(1000); await page.mouse.up(); await page.waitForTimeout(300);
    const held = stamps()[0]?.body;
    if (!held || held.p_item_id !== 'style_guide' || held.p_completed !== true) problems.push(`holding the seal did not stamp style_guide (${JSON.stringify(held)})`);
    await page.waitForTimeout(process.env.UI_REAL_TILES ? 7000 : 1200);
    if ((await folio()) !== 'Page 5 of 6') problems.push(`after stamping the book did not turn to page 5 (${await folio()})`);
    await page.getByRole('button', { name: /Back/ }).focus();
    await page.keyboard.press('ArrowLeft'); await page.keyboard.press('ArrowLeft'); await page.waitForTimeout(400);
    if ((await folio()) !== 'Page 3 of 6') problems.push(`arrow keys did not turn back to page 3 (${await folio()})`);
    await page.locator('.seal').focus(); await page.keyboard.press('Enter'); await page.waitForTimeout(400);
    const keyed = stamps()[1]?.body;
    if (!keyed || keyed.p_item_id !== 'meet_team') problems.push(`Enter on the seal did not stamp meet_team (${JSON.stringify(keyed)})`);
  } },
  // Volunteering: the summary tiles, and Log volunteering opens in a drawer.
  { name: 'library', path: '/library', session: true, wait: 1200,
    rpcs: {
      work_library: [{ assignmentId: 'WA-LIB1', ref: 'TSK-0001', title: 'Synthetic phonics lesson with a rather long title about short vowels', description: 'A made-up lesson plan.', departmentId: 'pr', department: 'PR and Outreach', doneBy: 'Synthetic Volunteer A', signedOffBy: 'Synthetic Lead', signedOffAt: '2026-12-01T10:00:00Z', note: 'Warm-up and three activities.', link: 'https://example.org/lesson', kind: 'lesson_plan', ageGroup: '5-7', tags: ['phonics'], canEdit: true }],
      remove_from_library: { ok: true }
    },
    act: async (page, problems) => {
      await page.getByText('Details').click();
      if (!(await page.getByText('Warm-up and three activities.').count())) problems.push('the submission note is missing');
      await page.getByRole('searchbox').fill('nothing like this');
      if (!(await page.getByText('Nothing matches').count())) problems.push('search does not filter');
      await page.getByRole('searchbox').fill('phonics');
      await page.screenshot({ path: join(OUT, 'library-shot-' + page.viewportSize().width + '.png'), fullPage: true });
    } },
  { name: 'player', path: '/manual', session: true, wait: 1200,
    rpcs: {
      portal_videos: { canManage: true, videos: [{ videoId: 'VID-SYN1', title: 'Synthetic drive day in Pune with a rather long title', link: 'https://drive.google.com/file/d/1SyntheticFileId00/view' }] },
      portal_video_add: { ok: true }, portal_video_remove: { ok: true }
    },
    act: async (page, problems) => {
      const w = page.viewportSize().width; const phone = w < 700;
      const shot = (n) => page.screenshot({ path: join(OUT, 'player-' + n + '-' + w + '.png') });
      const open = async () => {
        if (phone && !(await page.locator('.pl-phone').count())) { await page.locator('.tabbar').getByRole('button').click(); await page.getByRole('button', { name: 'Music and videos', exact: true }).last().click(); }
        else await page.locator(phone ? '.pl-phone .pl-open' : '.pl-rail .pl-open').click();
        await page.waitForTimeout(500);
      };
      await open();
      await page.getByRole('button', { name: 'Still', exact: true }).click(); await page.waitForTimeout(300);
      await shot('panel');
      await page.getByText('Add a video').click();
      await page.getByLabel('Title').fill('Synthetic video'); await page.getByLabel(/^YouTube or Google Drive link/).fill('https://example.org/x');
      await page.getByRole('button', { name: 'Add the video' }).click();
      if (!(await page.getByRole('alert').count())) problems.push('a link that is not a video is accepted');
      await page.getByLabel(/^YouTube or Google Drive link/).fill('https://youtu.be/abcdefghijk');
      await page.getByRole('button', { name: 'Add the video' }).click(); await page.waitForTimeout(400);
      if (!(page.rpcCalls ?? []).some((c) => c.name === 'portal_video_add')) problems.push('the video was not sent');
      await page.locator('.task-drawer .drawer-close').click(); await page.waitForTimeout(400);
      const pausing = () => page.getByRole('button', { name: 'Pause the music' }).filter({ visible: true }).count();
      if (!(await pausing())) problems.push('the bar does not show the music playing');
      const go = (name) => (phone ? page.locator('.tabbar') : page.locator('.rail-nav')).getByRole('link', { name }).click();
      await go(/^Messages/); await page.waitForTimeout(700); await go(/^Today/); await page.waitForTimeout(900);
      if (!(await pausing())) problems.push('the music stops when the page changes');
      await shot('music');
      await open(); await page.getByRole('button', { name: /^Portal guide: Everyone/ }).click(); await page.waitForTimeout(500);
      if (await pausing()) problems.push('the music plays over the video');
      await page.evaluate(() => { document.querySelector('.pl-video video').dataset.same = '1'; });
      await go(/^Messages/); await page.waitForTimeout(700); await go(/^Today/); await page.waitForTimeout(900);
      if (!(await page.locator('.pl-video video[data-same]').count())) problems.push('the video restarts when the page changes');
      await shot('video');
      await page.getByRole('button', { name: 'Move the video to the bottom' }).click(); await page.waitForTimeout(300); await shot('video-low');
      await page.getByRole('button', { name: 'Close the video' }).click();
      if (await page.locator('.pl-video').count()) problems.push('the video window does not close');
    } },
  { name: 'handbook', path: '/handbook', session: true, wait: 1200,
    rpcs: {
      handbook: { canManage: true, documents: [{"documentId":"HBK-1","title":"Code of conduct","summary":"A made-up summary of what this document covers.","link":"https://docs.google.com/document/d/1SyntheticDocumentIdForChecks000/edit","mustRead":true,"edition":1,"editionAt":"2026-12-20T10:00:00Z","retired":false,"readAt":"2026-12-22T10:00:00Z","readBefore":false,"readers":12,"activeMembers":75},{"documentId":"HBK-2","title":"Safeguarding children on a drive, step by step for all","summary":"A made-up summary of what this document covers.","link":"https://docs.google.com/document/d/1SyntheticDocumentIdForChecks000/edit","mustRead":true,"edition":1,"editionAt":"2026-12-20T10:00:00Z","retired":false,"readAt":null,"readBefore":false,"readers":12,"activeMembers":75},{"documentId":"HBK-3","title":"Volunteer guidelines","summary":"A made-up summary of what this document covers.","link":"https://docs.google.com/document/d/1SyntheticDocumentIdForChecks000/edit","mustRead":true,"edition":2,"editionAt":"2026-12-20T10:00:00Z","retired":false,"readAt":null,"readBefore":true,"readers":12,"activeMembers":75},{"documentId":"HBK-4","title":"Leave policy","summary":"A made-up summary of what this document covers.","link":"https://docs.google.com/document/d/1SyntheticDocumentIdForChecks000/edit","mustRead":true,"edition":1,"editionAt":"2026-12-20T10:00:00Z","retired":false,"readAt":"2026-12-22T10:00:00Z","readBefore":false,"readers":12,"activeMembers":75},{"documentId":"HBK-10","title":"Brand and logo guide","summary":"A made-up summary of what this document covers.","link":"https://docs.google.com/document/d/1SyntheticDocumentIdForChecks000/edit","mustRead":false,"edition":1,"editionAt":"2026-12-20T10:00:00Z","retired":false,"readAt":"2026-12-22T10:00:00Z","readBefore":false,"readers":12,"activeMembers":75},{"documentId":"HBK-11","title":"How we write","summary":"A made-up summary of what this document covers.","link":"https://docs.google.com/document/d/1SyntheticDocumentIdForChecks000/edit","mustRead":false,"edition":1,"editionAt":"2026-12-20T10:00:00Z","retired":false,"readAt":null,"readBefore":false,"readers":12,"activeMembers":75},{"documentId":"HBK-12","title":"Drive day checklist","summary":"A made-up summary of what this document covers.","link":"https://docs.google.com/document/d/1SyntheticDocumentIdForChecks000/edit","mustRead":false,"edition":1,"editionAt":"2026-12-20T10:00:00Z","retired":false,"readAt":null,"readBefore":false,"readers":12,"activeMembers":75},{"documentId":"HBK-13","title":"Working with schools","summary":"A made-up summary of what this document covers.","link":"https://docs.google.com/document/d/1SyntheticDocumentIdForChecks000/edit","mustRead":false,"edition":1,"editionAt":"2026-12-20T10:00:00Z","retired":false,"readAt":"2026-12-22T10:00:00Z","readBefore":false,"readers":12,"activeMembers":75},{"documentId":"HBK-14","title":"Social media rules","summary":"A made-up summary of what this document covers.","link":"https://docs.google.com/document/d/1SyntheticDocumentIdForChecks000/edit","mustRead":false,"edition":1,"editionAt":"2026-12-20T10:00:00Z","retired":false,"readAt":null,"readBefore":false,"readers":12,"activeMembers":75},{"documentId":"HBK-15","title":"Using the portal","summary":"A made-up summary of what this document covers.","link":"https://docs.google.com/document/d/1SyntheticDocumentIdForChecks000/edit","mustRead":false,"edition":1,"editionAt":"2026-12-20T10:00:00Z","retired":false,"readAt":null,"readBefore":false,"readers":12,"activeMembers":75},{"documentId":"HBK-16","title":"Reimbursements","summary":"A made-up summary of what this document covers.","link":"https://docs.google.com/document/d/1SyntheticDocumentIdForChecks000/edit","mustRead":false,"edition":1,"editionAt":"2026-12-20T10:00:00Z","retired":false,"readAt":"2026-12-22T10:00:00Z","readBefore":false,"readers":12,"activeMembers":75},{"documentId":"HBK-17","title":"Who to call","summary":"A made-up summary of what this document covers.","link":"https://docs.google.com/document/d/1SyntheticDocumentIdForChecks000/edit","mustRead":false,"edition":1,"editionAt":"2026-12-20T10:00:00Z","retired":false,"readAt":null,"readBefore":false,"readers":12,"activeMembers":75},{"documentId":"HBK-9","title":"An old policy","summary":"A made-up summary of what this document covers.","link":"https://docs.google.com/document/d/1SyntheticDocumentIdForChecks000/edit","mustRead":false,"edition":1,"editionAt":"2026-12-20T10:00:00Z","retired":true,"readAt":null,"readBefore":false,"readers":12,"activeMembers":75}] },
      handbook_mark_read: { ok: true }, handbook_save: { ok: true }, handbook_shelve: { ok: true },
      handbook_unread: [{ memberId: 'PK-MBR-SYN1', name: 'Synthetic Volunteer A' }, { memberId: 'PK-MBR-SYN2', name: 'Synthetic Volunteer B' }]
    },
    act: async (page, problems) => {
      const w = page.viewportSize().width;
      const last = (n) => (page.rpcCalls ?? []).filter((c) => c.name === n).pop()?.body;
      if (!(await page.getByText('2 of 4').count())) problems.push('the must-read count is wrong');
      await page.screenshot({ path: join(OUT, 'handbook-shelf-' + w + '.png') });
      await page.getByRole('button', { name: /^Safeguarding children/ }).click(); await page.waitForTimeout(500);
      await page.getByText('Who has not read it').click(); await page.waitForTimeout(400);
      if (!(await page.getByText('Synthetic Volunteer B').count())) problems.push('the names of who has not read it are missing');
      await page.screenshot({ path: join(OUT, 'handbook-open-' + w + '.png') });
      await page.getByRole('button', { name: 'I’ve read this' }).click(); await page.waitForTimeout(400);
      if (last('handbook_mark_read')?.p_document_id !== 'HBK-2' || last('handbook_mark_read')?.p_edition !== 1) problems.push('reading sent ' + JSON.stringify(last('handbook_mark_read')));
      await page.getByRole('button', { name: 'Edit', exact: true }).click(); await page.waitForTimeout(400);
      await page.getByLabel('New edition: ask everyone to read it again').check();
      await page.screenshot({ path: join(OUT, 'handbook-form-' + w + '.png') });
      await page.getByRole('button', { name: 'Save', exact: true }).click(); await page.waitForTimeout(500);
      const s = last('handbook_save');
      if (s?.p_document_id !== 'HBK-2' || s?.p_new_edition !== true || s?.p_must_read !== true) problems.push('the edit sent ' + JSON.stringify(s));
    } },
  { name: 'submissions', path: '/submissions', session: true, wait: 1200,
    rpcs: {
      submissions_board: { period: '2026-11-01', reports: [{ ref: 'pr', who: 'PR and Outreach', departmentId: 'pr', state: 'missing', remindedAt: null, canRemind: true }],
        tasks: [{ ref: 'WA-SYN1', who: 'Synthetic Volunteer A', departmentId: 'pr', title: 'Draft the synthetic poster for the reading circle', due: '2026-12-01', state: 'assigned', overdue: true, remindedAt: null, canRemind: true },
          { ref: 'WA-SYN2', who: 'Synthetic Volunteer B', departmentId: 'pr', title: 'Count the books', due: null, state: 'submitted', overdue: false, note: 'Forty books counted.', link: 'https://example.org/sheet', sentAt: ISO(30), remindedAt: null, canRemind: false }],
        induction: [], internships: [] },
      remind_submission: { ok: true }
    },
    act: async (page, problems) => {
      const shot = (n) => page.screenshot({ path: join(OUT, 'submissions-' + n + '-' + page.viewportSize().width + '.png') });
      await page.getByText('What was sent').click();
      if (!(await page.getByText('Forty books counted.').count())) problems.push('the submitted note is missing');
      await shot('tasks');
      await page.getByRole('button', { name: 'Send a reminder' }).click(); await page.waitForTimeout(400);
      const call = (page.rpcCalls ?? []).filter((c) => c.name === 'remind_submission').pop();
      if (call?.body.p_ref !== 'WA-SYN1' || call?.body.p_kind !== 'task') problems.push('the reminder sent ' + JSON.stringify(call?.body));
      await page.getByRole('button', { name: 'Monthly reports' }).click(); await page.waitForTimeout(300);
      if (!(await page.getByText('Not sent').count())) problems.push('the missing report is not listed');
    } },
  { name: 'search', path: '/search', session: true, wait: 800, act: async (page, problems) => {
    await page.getByLabel(/Search for/).fill('re');
    await page.waitForTimeout(900);
    if (!/result/.test(await page.locator('p.subtle[role=status]').textContent())) problems.push('no result count');
  } },
  // The organisation calendar: a month, the chosen day beside it, and dates only leads can change.
  { name: 'schedule', path: '/schedule', session: true, wait: 1200, act: async (page, problems) => {
    const side = page.locator('.sched-side');
    if (!((await side.textContent()) ?? '').includes('Content Writing weekly')) problems.push('today does not list the meeting');
    if (!(await side.getByRole('link', { name: 'Join on Google Meet' }).count())) problems.push('the meeting has no Join link');
    if (await page.getByRole('button', { name: 'Add a date' }).count()) problems.push('a member who is not a lead can add a date');
    const today = page.locator('.sched-day[aria-current="date"]');
    if ((await today.count()) !== 1 || (await today.getAttribute('aria-pressed')) !== 'true') problems.push('today is not marked and chosen');
    await today.focus(); await page.keyboard.press('ArrowRight'); await page.waitForTimeout(600);
    if (!((await side.textContent()) ?? '').includes('Reading circle at the community library')) problems.push('the right arrow did not move to tomorrow');
    await page.getByRole('button', { name: 'Only mine' }).click();
    if (((await page.locator('.sched-grid').textContent()) ?? '').includes('Volfest helpers')) problems.push('Only mine still shows other people\u2019s drives');
    await page.getByRole('button', { name: 'Everything' }).click();
    await page.getByRole('button', { name: 'Today', exact: true }).click(); await page.waitForTimeout(400);
    if (await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)) problems.push('the calendar scrolls sideways');
  } },
  { name: 'schedule-lead', path: '/schedule', session: true, wait: 1200, rpcs: { org_calendar: { ...ORG_CALENDAR, canManage: true } }, act: async (page, problems) => {
    await page.getByRole('button', { name: 'Change Winter book collection' }).waitFor({ timeout: 4000 }).catch(() => problems.push('a lead cannot change a date'));
    await page.getByRole('button', { name: 'Add a date' }).click();
    const box = page.getByRole('dialog');
    await box.getByLabel('What is it?').fill('Synthetic founders day');
    if (!(await box.getByRole('button', { name: 'Add the date' }).isEnabled())) problems.push('a date cannot be added');
  } },
  { name: 'meetings', path: '/meetings', session: true, wait: 1200,
    rpcs: {
      my_meetings: { orgWide: true, departments: [{ id: 'pr', name: 'PR and Outreach' }], meetings: [
        { meetingId: 'MTG-SYN1', title: 'Weekly check-in about the synthetic reading circle and the books for it', status: 'scheduled', startsAt: ISO(-48), endsAt: ISO(-49), department: 'PR and Outreach' },
        { meetingId: 'MTG-SYN2', title: 'Last month', status: 'minuted', startsAt: ISO(400), endsAt: ISO(399), department: null }] },
      meeting: { meetingId: 'MTG-SYN2', title: 'Last month', agenda: 'Books for Saturday', status: 'minuted', startsAt: ISO(400), endsAt: ISO(399), place: 'Library', meetUrl: null, departmentId: 'pr', department: 'PR and Outreach', minutes: 'We agreed the list.\nThe second line.', decisions: ['Take 40 books'], canRun: true, minutesBy: 'Synthetic Head',
        invitees: [{ memberId: 'PK-MBR-SYNTH61', name: 'Synthetic Volunteer A', attended: true }, { memberId: 'PK-MBR-SYNTH62', name: 'Synthetic Volunteer B', attended: false }],
        actions: [{ actionId: 'MTA-SYN1', title: 'Pack the books', owner: 'Synthetic Volunteer A', due: '2026-12-28', taskStatus: 'assigned' }] },
      meeting_people: [{ memberId: 'PK-MBR-SYNTH61', name: 'Synthetic Volunteer A', departments: ['pr'] }, { memberId: 'PK-MBR-SYNTH62', name: 'Synthetic Volunteer B', departments: [] }],
      schedule_meeting: { ok: true, meetingId: 'MTG-SYN2' }
    },
    act: async (page, problems) => {
      const shot = (n) => page.screenshot({ path: join(OUT, 'meetings-' + n + '-' + page.viewportSize().width + '.png') });
      await page.getByRole('button', { name: /^Last month/ }).click(); await page.waitForTimeout(500);
      const sheet = page.getByRole('dialog', { name: 'Meeting' });
      if (!(await sheet.getByText('Take 40 books').count())) problems.push('the decisions are missing');
      await shot('minutes');
      await sheet.getByRole('button', { name: 'Done' }).click(); await page.waitForTimeout(300);
      await page.getByRole('button', { name: 'Schedule a meeting' }).click(); await page.waitForTimeout(500);
      const form = page.getByRole('dialog', { name: 'Schedule a meeting' });
      await form.getByLabel('Title').fill('Planning'); await form.getByLabel('Starts').fill('2027-01-05T17:00');
      await form.getByRole('button', { name: 'Add the whole department' }).click();
      await shot('schedule');
      await form.getByRole('button', { name: 'Schedule', exact: true }).click(); await page.waitForTimeout(500);
      const call = (page.rpcCalls ?? []).filter((c) => c.name === 'schedule_meeting').pop();
      if (call?.body.p_invitees?.[0] !== 'PK-MBR-SYNTH61') problems.push('scheduling sent ' + JSON.stringify(call?.body));
    } },
  // Light mode: the switch in Profile and in the name menu, kept after a reload; Focus stays dark.
  { name: 'light-mode', path: '/profile', session: true, wait: 1200, act: async (page, problems) => {
    const theme = () => page.evaluate(() => document.documentElement.dataset.theme);
    const ground = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    await page.getByRole('button', { name: 'Dark', exact: true }).click();
    if (await theme() !== 'dark') problems.push('Dark did not give dark mode');
    const dark = await ground();
    await page.getByRole('button', { name: 'Light', exact: true }).click();
    if (await theme() !== 'light' || (await ground()) === dark) problems.push('Light did not change the page');
    if ((await page.evaluate(() => localStorage.getItem('pk-theme-choice'))) !== 'light') problems.push('the choice was not saved');
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.getByRole('button', { name: 'Match device' }).click();
    if (await theme() !== 'dark') problems.push('Match device ignored a dark device');
    await page.emulateMedia({ colorScheme: 'light' }); await page.waitForTimeout(200);
    if (await theme() !== 'light') problems.push('Match device did not follow the device to light');
    if (!process.env.UI_THEME) { await page.reload(); await page.waitForTimeout(1200); if (await theme() !== 'light') problems.push('the choice was lost on reload'); }
    if (page.viewportSize().width >= 1100) {
      await page.locator('.sidebar .user-chip').click(); await page.getByRole('button', { name: 'Dark mode' }).click();
      if (await theme() !== 'dark') problems.push('the menu did not go back to dark');
      await page.keyboard.press('Escape');
    }
    await page.getByRole('button', { name: 'Light', exact: true }).click(); await page.waitForTimeout(300);
  } },
  { name: 'leaderboard', path: '/volunteering?view=board', session: true, wait: 1200,
    rpcs: {
      leaderboard: { month: '2026-12-01', people: 14, myHours: 6.5, optedOut: false, totalHours: 112, drives: 7, mine: { rank: 11, hours: 6.5 }, top: [
        { rank: 1, memberId: 'PK-MBR-SYNTH61', name: 'Synthetic Volunteer With A Very Long Name Indeed Of The Library Team', hours: 42.25, me: false },
        { rank: 2, memberId: 'PK-MBR-SYNTH62', name: 'Synthetic Volunteer B', hours: 30, me: false },
        { rank: 3, memberId: 'PK-MBR-SYNTH63', name: 'Synthetic Volunteer C', hours: 18, me: false },
        { rank: 4, memberId: 'PK-MBR-SYNTH64', name: 'Synthetic Volunteer D', hours: 9, me: false }] }
    },
    act: async (page, problems) => {
      if (!(await page.getByRole('region', { name: 'Your place' }).getByText('#11').count())) problems.push('own rank is missing');
      await page.getByRole('button', { name: 'Take me off the board' }).click(); await page.waitForTimeout(300);
      const call = (page.rpcCalls ?? []).filter((c) => c.name === 'set_leaderboard_optout').pop();
      if (call?.body.p_out !== true) problems.push('opting out sent ' + JSON.stringify(call?.body));
    } },
  { name: 'volunteering', path: '/volunteering', session: true, wait: 1200, act: async (page, problems) => {
    const stats = (await page.getByRole('region', { name: 'Summary' }).textContent()) ?? '';
    if (!stats.includes('Verified hours') || !stats.includes('Milestone')) problems.push(`summary wrong: ${stats}`);
    const ledger = page.getByRole('table', { name: 'Volunteer ledgers' });
    if (await ledger.count()) {
      const who = ((await ledger.locator('tbody tr').first().locator('td').first().textContent()) ?? '').trim();
      if (who !== 'Synthetic Council Member') problems.push(`the ledger Member column shows "${who}"`);
    }
    const log = page.getByRole('button', { name: 'Log volunteering' });
    if (await log.count()) {
      await log.click();
      if (!(await page.getByRole('dialog', { name: 'Log volunteering' }).getByRole('heading', { name: 'Log volunteering' }).count())) problems.push('Log volunteering did not open the form');
      await page.getByRole('dialog').getByRole('button', { name: /Close/ }).click();
    }
  } },
  { name: 'management', path: '/workspace?view=review', session: true },
  // HR tools: a requested certificate is filled in, drawn and saved as a PDF; a letter waits for its own words.
  // While CERTIFICATES_ON is false (src/lib/certificate.ts) the request stays, with no way to make one.
  ...(CERTIFICATES_ON ? [] : [{ name: 'certificates-on-hold', path: '/volunteering', session: true, wait: 1200, act: async (page, problems) => {
    if (await page.getByRole('button', { name: /^Make the (certificate|letter)/ }).count()) problems.push('a certificate can be made while they are on hold');
    if (!(await page.getByText('On hold until the registration number').count())) problems.push('HR is not told certificates are on hold');
  } }]),
  ...(CERTIFICATES_ON ? ['Certificate of Participation', 'Letter of Recommendation'] : []).map((title, n) => ({
    name: n ? 'letter-maker' : 'certificate-maker', path: '/volunteering', session: true, wait: 1200,
    tables: { volunteering_certificate_requests: [{ request_id: 'VCR-1', member_id: 'PK-MBR-SYNTH01', level: n + 1, certificate_title: title, required_signatory: n ? 'Managing Trustee' : 'Department Director', status: 'requested', requested_at: ISO(30), dispatch_due_at: ISO(-120), dispatched_at: null, signatory_name: null, hr_note: null, hours_at_request: 12.5 }] },
    rpcs: { hr_update_volunteering_certificate: { ok: true, status: 'preparing' } },
    act: async (page, problems) => {
      await page.getByRole('button', { name: /^Make the (certificate|letter)/ }).click();
      const dlg = page.getByRole('dialog');
      await dlg.getByLabel(/Who will sign it/).fill('Synthetic Signer');
      const save = dlg.getByRole('button', { name: 'Save as PDF' });
      if (n) {
        if (!(await save.isDisabled())) problems.push('a letter with its [square brackets] left in can be saved');
        const box = dlg.getByLabel(/^The letter/);
        await box.fill((await box.inputValue()).replace(/\[[^\]]*\]/, 'They ran the reading corner every Saturday, kept its books in order and helped new volunteers settle in.'));
      }
      await page.waitForTimeout(900);
      const drawn = await dlg.locator('canvas').evaluate((c) => { const d = c.getContext('2d').getImageData(c.width / 2, 20, 1, 1).data; return [c.width > c.height, d[0], d[1], d[2]].join(); });
      if (drawn !== [n === 0, 11, 34, 52].join()) problems.push('the page was not drawn: ' + drawn);
      const [file] = await Promise.all([page.waitForEvent('download', { timeout: 8000 }), save.click()]);
      const pdf = await readFile(await file.path());
      if (pdf.subarray(0, 8).toString() !== '%PDF-1.4' || !pdf.subarray(-6).toString().includes('%%EOF')) problems.push('what was saved is not a PDF');
      if (!/^(Certificate|Letter)-of-[A-Za-z-]+-PK-MBR-SYNTH01\.pdf$/.test(file.suggestedFilename())) problems.push('the PDF is called ' + file.suggestedFilename());
      await writeFile(join(OUT, (n ? 'letter' : 'certificate') + '.pdf'), pdf);
      const call = (page.rpcCalls ?? []).find((c) => c.name === 'hr_update_volunteering_certificate');
      if (call?.body.p_status !== 'preparing' || call?.body.p_request_id !== 'VCR-1') problems.push('saving did not mark it Preparing: ' + JSON.stringify(call?.body));
    } })),
  { name: 'members-quick-check', path: '/members', session: true, wait: 1200,
    tables: { quick_check_results: [{ member_id: 'PK-MBR-SYNTH02', passed_at: ISO(48) }],
      onboarding_runs: ['PK-MBR-SYNTH02', 'PK-MBR-SYNTH05'].map((member_id) => ({ member_id, status: 'completed', review_status: 'pending_hr_or_department_review', member_completed_at: ISO(24) })) },
    act: async (page, problems) => {
      const t = (await page.getByRole('region', { name: /^Onboarding awaiting review/ }).textContent()) ?? '';
      if (!/Quick check: passed/.test(t) || !/Quick check: not taken yet/.test(t)) problems.push('the review does not say how the quick check went: ' + t);
    } },
  // Applicant tracker (migration 20270203000100): HR's page, then the public one at /apply.
  { name: 'applicants', path: '/applicants', session: true, wait: 1200, act: async (page, problems) => {
    if (await page.locator('.ap-col').count() !== 5) problems.push('the five columns are not there');
    if (!/Late\. Answer was due/.test((await page.getByRole('region', { name: /^Decision/ }).textContent()) ?? '')) problems.push('a late answer is not marked');
    if (!/PR and Outreach has someone waiting/.test((await page.getByRole('region', { name: 'Interviewers and their times' }).textContent()) ?? '')) problems.push('a team with nobody free is not named');
    await page.getByLabel('Day', { exact: true }).fill(ISO(-72).slice(0, 10)); await page.getByLabel(/^Meeting link/).fill('https://meet.google.com/abc');
    await page.getByRole('button', { name: 'Add 4 times' }).click(); await page.waitForTimeout(300);
    const b = (page.rpcCalls ?? []).find((c) => c.name === 'recruitment_add_times')?.body;
    if (b?.p_starts?.length !== 4 || !b.p_starts[0].endsWith('T10:30:00.000Z') || b.p_minutes !== 30) problems.push('the times sent were ' + JSON.stringify(b));
  } },
  { name: 'applicant-open', path: '/applicants', session: true, wait: 1200, act: async (page, problems) => {
    await page.getByRole('button', { name: /^Synthetic Late/ }).click(); await page.waitForTimeout(500);
    const box = page.getByRole('dialog');
    if (!/once you’ve filled in yours/.test((await box.textContent()) ?? '')) problems.push('a hidden scorecard is not explained');
    await box.getByRole('button', { name: 'Fill in your scorecard' }).click();
    for (const g of ['Motivation', 'Skills for this team', 'Communication', 'Time and reliability']) await box.getByRole('group', { name: g }).getByRole('radio', { name: '4' }).check();
    await box.getByRole('group', { name: 'Should they join?' }).getByRole('radio', { name: 'Yes' }).check();
    await page.screenshot({ path: join(OUT, `applicant-scorecard-${page.viewportSize().width}.png`) });
    await box.getByRole('button', { name: 'Save my scorecard' }).click(); await page.waitForTimeout(300);
    const b = (page.rpcCalls ?? []).find((c) => c.name === 'recruitment_score')?.body;
    if (b?.p_skills !== 4 || b?.p_recommend !== 'yes') problems.push('the scorecard sent was ' + JSON.stringify(b));
    await box.getByRole('button', { name: 'Say no, kindly' }).click();
    if (!/^Hi Synthetic,/.test(await box.getByLabel(/^The email they get/).inputValue())) problems.push('no ready-made message');
    if ((page.rpcCalls ?? []).some((c) => c.name === 'recruitment_decide')) problems.push('one press said no');
    await box.getByRole('button', { name: 'Send and close' }).click(); await page.waitForTimeout(300);
    if ((page.rpcCalls ?? []).find((c) => c.name === 'recruitment_decide')?.body?.p_decision !== 'reject') problems.push('the answer was not sent');
  } },
  { name: 'applicant-invite', path: '/applicants', session: true, wait: 1200, rpcs: { recruitment_application: { applicationId: 'APP-5', access: 'manage', name: 'Synthetic Accepted', city: 'Synthetic City', ageBand: '18_24', why: 'Books.', workLink: null, consent: 'not_needed', othersHidden: false, scores: [], email: 'accepted@example.org', emails: [] } }, act: async (page, problems) => {
    await page.getByRole('button', { name: /^Synthetic Accepted/ }).click(); await page.getByRole('link', { name: 'Invite them as a member' }).click(); await page.waitForTimeout(1200);
    if (await page.getByLabel('Google email').inputValue() !== 'accepted@example.org' || await page.getByLabel('Full name').inputValue() !== 'Synthetic Accepted') problems.push('the invite form is not filled in');
  } },
  { name: 'applicants-round', path: '/applicants', session: true, wait: 1200, act: async (page, problems) => {
    await page.getByRole('button', { name: 'Open a round' }).click(); await page.waitForTimeout(400);
    if (!(await page.getByRole('button', { name: 'Save and open it' }).isDisabled())) problems.push('a round can be saved with no team');
  } },
  { name: 'apply-start', path: '/apply', session: false, wait: 800, act: async (page, problems) => {
    if (!(await page.getByRole('button', { name: 'Continue with Google' }).count())) problems.push('no way to start');
    if ((page.rpcCalls ?? []).some((c) => ['claim_invitation', 'my_profile'].includes(c.name))) problems.push('the public page started the portal');
  } },
  { name: 'apply-form', path: '/apply?from=xy98zw7', session: true, wait: 800, rpcs: { apply_to_join: { email: 'synthetic.applicant@example.org', isMember: false, canApply: false, application: { name: 'Synthetic', round: 'Synthetic spring round', department: 'Content Writing', appliedAt: ISO(0), consent: 'waiting', parentEmail: 'parent@example.org', stage: 'new', interview: null, times: null } } }, act: async (page, problems) => {
    await page.getByLabel('Full name').fill('Synthetic Young'); await page.getByLabel('City').fill('Synthetic City');
    if (await page.getByLabel(/^A parent/).count()) problems.push('an adult is asked for a parent');
    await page.getByLabel('Your age').selectOption('under_18'); await page.getByLabel(/^A parent/).fill('parent@example.org');
    await page.getByLabel('Which team?').selectOption('content_writing'); await page.getByLabel(/^Why do you/).fill('I want every child near me to have a book.');
    await page.getByRole('checkbox').check();
    await page.screenshot({ path: join(OUT, `apply-filled-${page.viewportSize().width}.png`), fullPage: true });
    await page.getByRole('button', { name: 'Send my application' }).click(); await page.waitForTimeout(400);
    const b = (page.rpcCalls ?? []).find((c) => c.name === 'apply_to_join')?.body;
    if (b?.p_parent_email !== 'parent@example.org' || b?.p_age_band !== 'under_18' || b?.p_work_link !== null || b?.p_link !== 'xy98zw7') problems.push('the application sent was ' + JSON.stringify(b));
    if ((page.rpcCalls ?? []).filter((c) => c.name === 'link_opened' && c.body.p_code === 'xy98zw7').length !== 1) problems.push('the visit was not counted once');
    if (!(await page.getByRole('heading', { name: 'Waiting for your parent or guardian' }).count())) problems.push('no word on what happens next');
  } },
  { name: 'apply-choose', path: '/apply', session: true, wait: 800, rpcs: { my_application: { email: 'synthetic.applicant@example.org', isMember: false, canApply: false, application: { name: 'Synthetic', round: 'Synthetic spring round', department: 'Content Writing', appliedAt: ISO(50), consent: 'not_needed', parentEmail: null, stage: 'shortlisted', interview: null, times: [-48, -49, -72].map((h, i) => ({ slotId: 'SLT-' + i, startsAt: ISO(h), endsAt: ISO(h - 0.5) })) } },
    application_book: { email: 'synthetic.applicant@example.org', isMember: false, canApply: false, application: { name: 'Synthetic', round: 'Synthetic spring round', department: 'Content Writing', appliedAt: ISO(50), consent: 'not_needed', parentEmail: null, stage: 'interview', interview: { slotId: 'SLT-0', startsAt: ISO(-48), endsAt: ISO(-48.5), link: 'https://meet.google.com/synthetic', canChange: true }, times: [] } } }, act: async (page, problems) => {
    await page.getByRole('list', { name: 'Times you can choose' }).getByRole('button').first().click(); await page.waitForTimeout(400);
    if (await page.getByRole('link', { name: 'Open the interview link' }).getAttribute('href') !== 'https://meet.google.com/synthetic') problems.push('booking does not show the link');
    await page.getByRole('button', { name: 'Withdraw my application' }).click();
    if ((page.rpcCalls ?? []).some((c) => c.name === 'application_withdraw')) problems.push('one press deleted the application');
  } },
  { name: 'apply-parent', path: '/apply/parent#synthetic-code', session: false, wait: 800, rpcs: { application_consent_view: { state: 'ask', name: 'Synthetic', department: 'Content Writing' }, application_consent_answer: { state: 'agreed', name: 'Synthetic' } }, act: async (page, problems) => {
    await page.getByLabel('Your name').fill('Synthetic Parent'); await page.getByRole('checkbox').check();
    await page.getByRole('button', { name: 'I agree' }).click(); await page.waitForTimeout(400);
    const b = (page.rpcCalls ?? []).find((c) => c.name === 'application_consent_answer')?.body;
    if (b?.p_code !== 'synthetic-code' || b?.p_agree !== true || b?.p_guardian !== true) problems.push('the answer sent was ' + JSON.stringify(b));
  } },
  { name: 'pulse', path: '/pulse', session: true, wait: 1200, act: async (page, problems) => {
    const old = (await page.getByRole('table').nth(1).textContent()) ?? '';
    if (!old.includes('Held back')) problems.push('a held-back figure is not named');
    await page.getByRole('button', { name: 'Start a pulse' }).click();
    if ((page.rpcCalls ?? []).some((c) => c.name === 'start_pulse')) problems.push('one press asked everyone');
    await page.getByRole('button', { name: 'Yes, ask everyone' }).click(); await page.waitForTimeout(300);
    if (!(page.rpcCalls ?? []).some((c) => c.name === 'start_pulse')) problems.push('confirming did not start the pulse');
  } },
  { name: 'pulse-answer', path: '/pulse', session: true, wait: 1200, profile: PERSONAS.volunteer,
    rpcs: { pulse: { open: { roundId: 'PLS-3', closesAt: ISO(-100), answered: false }, canRead: false, canStart: false, nextFrom: ISO(-600), rounds: [] } },
    act: async (page, problems) => {
      if (await page.getByRole('heading', { name: 'Results' }).count()) problems.push('a volunteer sees the results');
      for (const [q, a] of [[/enjoying/, /^4/], [/workload/, /^2/], [/help/, /^5/]]) await page.getByRole('group', { name: q }).getByRole('radio', { name: a }).check();
      await page.getByRole('button', { name: 'Send my answers' }).click(); await page.waitForTimeout(300);
      const b = (page.rpcCalls ?? []).find((c) => c.name === 'answer_pulse')?.body;
      if (b?.p_enjoy !== 4 || b?.p_load !== 2 || b?.p_support !== 5) problems.push('the answers sent were ' + JSON.stringify(b));
    } },
  { name: 'quick-check', path: '/onboarding', session: true, wait: 1200,
    tables: { onboarding_template_items: [{ template_id: 'org_core', item_id: 'code_of_conduct', title: 'Read the code of conduct', description: 'Read it.', required: true, estimated_minutes: 5, sort_order: 1 }] },
    act: async (page, problems) => {
      const box = page.getByRole('region', { name: 'Quick check' });
      if (!(await box.count())) { problems.push('no quick check once every stamp is in'); return; }
      for (const q of await box.getByRole('group').all()) await q.getByRole('radio').first().check();
      await box.getByRole('button', { name: 'Check my answers' }).click(); await page.waitForTimeout(400);
      if (!/1 of 2 right/.test((await box.textContent()) ?? '') || !(await box.getByRole('button', { name: 'Try again' }).count())) problems.push('the result or Try again is missing');
      const b = (page.rpcCalls ?? []).find((c) => c.name === 'answer_quick_check')?.body;
      if (JSON.stringify(b?.p_answers) !== '[1,1]') problems.push('the answers sent were ' + JSON.stringify(b));
    } },
  // Members: the summary tiles, and Invite a member opens in a drawer.
  // Department roles (migration 9500): the Members list shows each role; an admin sets it per department.
  { name: 'members-dept-role', path: '/members', session: true, wait: 1200, act: async (page, problems) => {
    const table = page.getByRole('table', { name: 'Members', exact: true });
    if (!/Content Writing \(Volunteer\)/.test((await table.textContent()) ?? '')) problems.push('the Members list does not show department roles');
    await table.getByRole('button', { name: /^Edit/ }).first().click();
    const dlg = page.getByRole('dialog');
    if (!(await dlg.getByRole('heading', { name: 'Role in each department' }).count())) problems.push('no Role in each department in the member drawer');
    await dlg.getByRole('combobox', { name: 'Content Writing' }).selectOption('lead'); await page.waitForTimeout(500);
    const call = (page.rpcCalls ?? []).find((c) => c.name === 'set_department_role');
    if (!call || call.body.p_member_id !== 'PK-MBR-SYNTH02' || call.body.p_department_id !== 'content_writing' || call.body.p_role !== 'lead')
      problems.push('choosing Lead did not set the department role: ' + JSON.stringify(call?.body));
  } },
  // The board's Team load marks the Lead (migration 9500).
  { name: 'board-roles', path: '/workspace', session: true, wait: 1200, act: async (page, problems) => {
    const tags = await page.locator('.team-load .role-tag').allTextContents();
    if (!tags.includes('Lead')) problems.push('the board does not mark the Lead: ' + JSON.stringify(tags));
  } },
  // A folding phone (iPhone Duo's sizes) opened and shut while in use: the layout follows without a
  // reload, half-written text stays, and the on-screen keyboard does not count as folding.
  { name: 'fold', path: '/messages', session: true, wait: 1200,
    init: () => Object.defineProperty(navigator, 'userAgent', { get: () => 'Mozilla/5.0 (iPhone; CPU iPhone OS 20_0 like Mac OS X) AppleWebKit/605.1.15' }),
    act: async (page, problems) => {
      const cdp = await page.context().newCDPSession(page);
      const size = async (w, h, keyboard = 0, displayFeature) => {
        await cdp.send('Emulation.setDeviceMetricsOverride', { width: w, height: h - keyboard, screenWidth: w, screenHeight: h, deviceScaleFactor: 1, mobile: true, ...(displayFeature ? { displayFeature } : {}) });
        await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true });
        await page.waitForTimeout(500);
      };
      const shows = (sel) => page.locator(sel).first().isVisible();
      await size(466, 678);
      if (!(await shows('.tabbar')) || await shows('.sidebar')) problems.push('shut: not the phone layout');
      if (!(await page.locator('.ios-new, .tabbar').count())) problems.push('shut: no iPhone tab bar');
      await page.locator('.msg-row').filter({ hasText: 'Synthetic Outreach' }).click(); await page.waitForTimeout(500);
      const box = page.getByRole('textbox', { name: /Message/ }).last();
      await box.fill('Half a message');
      await size(890, 626);
      if (await shows('.tabbar') || !(await shows('.sidebar'))) problems.push('opened: still the phone layout');
      if (!(await shows('.msg-list')) || !(await shows('.msg-main'))) problems.push('opened: the list and the chat are not side by side');
      if ((await box.inputValue()) !== 'Half a message') problems.push('opening the phone lost the message');
      await size(890, 626, 300);
      if (await shows('.tabbar') || !(await shows('.sidebar'))) problems.push('the keyboard switched an open phone to the phone layout');
      await size(890, 626, 0, { orientation: 'vertical', offset: 445, maskLength: 0 });
      const edge = await page.evaluate(() => ({ on: matchMedia('(horizontal-viewport-segments: 2)').matches, list: document.querySelector('.msg-list').getBoundingClientRect().right, chat: document.querySelector('.msg-main').getBoundingClientRect().left }));
      if (edge.on && (edge.list > 445.5 || edge.chat < 444.5)) problems.push(`half folded: a pane sits across the fold ${JSON.stringify(edge)}`);
      await size(466, 678);
      if ((await box.inputValue()) !== 'Half a message' || !(await shows('.msg-main'))) problems.push('shutting the phone lost the open chat');
      await page.goto(new URL('/work', page.url()).href); await page.waitForTimeout(1200);
      if (!(await page.getByRole('heading', { name: 'My work', level: 1 }).count())) problems.push('shut: My work is not the iPhone page');
      await size(890, 626);
      if (!(await shows('.work-task'))) problems.push('opened: the task is not beside the wheel');
      await page.locator('.work-task textarea').first().fill('Half a note');
      await size(466, 678);
      await page.locator('.wheel').focus(); await page.keyboard.press('Enter'); await page.waitForTimeout(500);
      if ((await page.locator('.task-page textarea').first().inputValue()) !== 'Half a note') problems.push('shutting the phone lost the note');
      await size(890, 626);
      if ((await page.locator('.work-task textarea').first().inputValue()) !== 'Half a note') problems.push('opening it again lost the note');
      // A phone on its side stays a phone.
      await size(844, 390);
      if (!(await shows('.tabbar')) || await shows('.sidebar') || await page.locator('.work-desk').count()) problems.push('a phone on its side lost the phone layout');
      await size(890, 626);
    } },
  { name: 'members', path: '/members', session: true, wait: 1200, act: async (page, problems) => {
    // Invite emails (migration 7300): the Emails column and HR's buttons.
    const invites = page.getByRole('table', { name: 'Invitations' });
    if (!/Emailed /.test((await invites.textContent()) ?? '')) problems.push('the invitations list does not say when the invite was emailed');
    await invites.getByRole('button', { name: /^Email again/ }).first().click(); await page.waitForTimeout(400);
    if (!(page.rpcCalls ?? []).some((c) => c.name === 'email_invite_again' && c.body.p_member_id === 'PK-MBR-SYNTH09')) problems.push('Email again did not ask for an email');
    const stats = (await page.getByRole('region', { name: 'Summary' }).textContent()) ?? '';
    if (!stats.includes('Active members') || !stats.includes('Open invitations')) problems.push(`summary wrong: ${stats}`);
    await page.getByRole('button', { name: 'Invite a member' }).click();
    const dlg = page.getByRole('dialog', { name: 'Invite a member' });
    if (!(await dlg.getByLabel('Google email').count())) problems.push('Invite a member did not open the form');
    await dlg.getByRole('button', { name: /Close/ }).click();
    const edit = page.getByRole('button', { name: /^Edit/ }).first();
    if (await edit.count()) {
      await edit.click();
      if (!(await page.getByRole('dialog').getByLabel('Reason for the change').count())) problems.push('Edit did not open the member drawer');
      await page.getByRole('dialog').getByRole('button', { name: /Close/ }).click();
    }
    // A Council voter can give an invited person a role before they sign in.
    const give = page.locator('a', { hasText: 'Give a role' }).filter({ hasText: 'New Volunteer' }).first();
    if ((await give.getAttribute('href', { timeout: 2000 }).catch(() => null)) !== '/council?appoint=PK-MBR-SYNTH09') problems.push('no Give a role link for the open invitation');
    if (!(await page.getByRole('table', { name: 'Members' }).locator('a', { hasText: 'Give a role' }).count())) problems.push('no Give a role on the member rows');
    // Invite straight into a role: the invitation, then the appointment request for the new member.
    await page.getByRole('button', { name: 'Invite a member' }).click();
    const form = page.getByRole('dialog', { name: 'Invite a member' });
    await form.getByLabel('Full name').fill('Sample Manager');
    await form.getByLabel('Google email').fill('sample.manager@example.org');
    await form.getByLabel(/^A role/).check();
    await form.getByRole('combobox', { name: /^Role/ }).selectOption('department_manager');
    await form.getByLabel('Content Writing').check();
    await form.getByLabel('Reason').fill('Leads Content Writing from January.');
    await form.getByRole('button', { name: 'Invite and request the role' }).click();
    await page.waitForTimeout(600);
    const calls = page.rpcCalls ?? [];
    const inv = calls.find((c) => c.name === 'admin_create_invitation');
    const app = calls.find((c) => c.name === 'council_request_appointment');
    if (inv?.body.p_tier !== 'tier_1') problems.push(`the invitation sent ${JSON.stringify(inv?.body)}`);
    if (app?.body.p_target !== 'PK-MBR-SYNTH10' || app?.body.p_role_code !== 'department_manager' || app?.body.p_department_ids?.join() !== 'content_writing') problems.push(`the role request sent ${JSON.stringify(app?.body)}`);
  } },
  // Members → Invite several: pasted lines are checked before sending, only good rows go, and each comes back with its result.
  { name: 'members-bulk-invite', path: '/members', session: true, wait: 1200, act: async (page, problems) => {
    await page.getByRole('button', { name: 'Invite several' }).click();
    const dlg = page.getByRole('dialog', { name: 'Invite several members' });
    await dlg.getByLabel('Content Writing').check();
    await dlg.getByLabel('People').fill([
      'name,email,tier,departments',
      'Sample One, one@example.org',
      'Sample Two, two@example.org, 2, PR and Outreach; Content Writing',
      'Sample Copy, ONE@example.org',
      'Sample Member, member@example.org',
      'Sample Invited, new@example.org',
      'Sample Nowhere, nowhere@example.org, 1, Astronomy',
      'Sample Bad, not-an-email',
      'Sample Me, founder@example.org'].join('\n'));
    const status = (await dlg.getByRole('status').filter({ hasText: 'ready' }).textContent()) ?? '';
    if (!status.includes('2 ready, 6 to fix')) problems.push(`the check said "${status}"`);
    const check = (await dlg.getByRole('region', { name: 'People to invite' }).textContent()) ?? '';
    for (const why of ['Already listed above', 'Already a member', 'Already has an open invitation', 'No active department called “Astronomy”', 'isn’t a full email', 'your own email'])
      if (!check.includes(why)) problems.push(`no "${why}" in the check`);
    await dlg.getByLabel('Reason').fill('Spring volunteer intake from the campus drive.');
    await dlg.getByRole('button', { name: 'Invite 2 people' }).click();
    await page.waitForTimeout(600);
    const sent = (page.rpcCalls ?? []).find((c) => c.name === 'admin_bulk_create_invitations')?.body ?? {};
    const r = sent.p_rows ?? [];
    if (r.length !== 2 || r[0].email !== 'one@example.org' || r[0].tier !== 'tier_1' || r[0].departmentIds?.join() !== 'content_writing'
        || r[1].tier !== 'tier_2' || r[1].departmentIds?.join() !== 'pr,content_writing' || r[1].primaryDepartmentId !== 'pr') problems.push(`bulk invite sent ${JSON.stringify(sent)}`);
    const results = (await dlg.getByRole('region', { name: 'Bulk invite results' }).textContent().catch(() => '')) ?? '';
    if (!results.includes('Invited') || !results.includes('Skipped: You’ve done this a lot today')) problems.push(`the results read "${results}"`);
  } },
  // The member profile (/members?person=): the same page for HR, the Council, Department HR and Integrated Operations,
  // each asking only for what it could already read. memberFileAsked lists the tables and functions a page asked for.
  ...memberFileScenarios(),
  // The two separate follow-up lists: inactive (6+ weeks, leaders too) and the manual no-show list.
  { name: 'activity-flags', path: '/members', session: true, wait: 1500, act: async (page, problems) => {
    const inactive = await page.getByRole('region', { name: 'Inactive members' }).textContent().catch(() => '');
    const noShows = await page.getByRole('region', { name: 'No-show list', exact: true }).textContent().catch(() => '');
    const suggested = await page.getByRole('region', { name: 'Suggested for the no-show list' }).textContent().catch(() => '');
    if (!inactive.includes('Synthetic Quiet Volunteer') || inactive.includes('Synthetic Absent Volunteer')) problems.push('the inactive list is wrong');
    if (!inactive.includes('Synthetic Quiet Leader') || !inactive.includes('Leader')) problems.push('an inactive leader is not listed');
    if (!inactive.includes('(overdue)')) problems.push('an overdue check-in is not marked');
    if (!noShows.includes('Synthetic Absent Volunteer') || !noShows.includes('Missed four drives') || noShows.includes('Synthetic Unsure')) problems.push('the no-show list is wrong');
    if (!suggested.includes('Synthetic Unsure Volunteer') || suggested.includes('Synthetic Absent')) problems.push('the suggested list is wrong');
    if (await page.getByRole('button', { name: 'Add to list: Synthetic Council Absentee, no-show list' }).count()) problems.push('a button shows on a row the viewer may not change');
    // Add someone with a reason.
    await page.getByRole('button', { name: 'Add to list: Synthetic Unsure Volunteer, no-show list' }).click();
    await page.getByLabel('Reason (10+ characters)').fill('Missed three drives in a row.');
    await page.getByRole('button', { name: 'Add to list', exact: true }).click();
    await page.getByText('Synthetic Unsure Volunteer is on the no-show list.').first().waitFor({ state: 'attached', timeout: 3000 }).catch(() => problems.push('no confirmation after adding'));
    const add = (page.rpcCalls ?? []).find((c) => c.name === 'add_to_no_show_list');
    if (add?.body.p_member_id !== 'PK-MBR-SYNTH10' || add?.body.p_reason !== 'Missed three drives in a row.') problems.push(`adding sent ${JSON.stringify(add?.body)}`);
    // Take someone off, with a reason.
    await page.getByRole('button', { name: 'Take off: Synthetic Absent Volunteer, no-show list' }).click();
    await page.getByLabel('Reason (10+ characters)').fill('Talked it through with them.');
    await page.getByRole('button', { name: 'Take off list' }).click();
    await page.getByText('Synthetic Absent Volunteer is off the no-show list.').first().waitFor({ state: 'attached', timeout: 3000 }).catch(() => problems.push('no confirmation after removing'));
    const rem = (page.rpcCalls ?? []).find((c) => c.name === 'remove_from_no_show_list');
    if (rem?.body.p_member_id !== 'PK-MBR-SYNTH08') problems.push(`removing sent ${JSON.stringify(rem?.body)}`);
  } },

  // Council: counts in the section headings, reviews folded behind a button, and Raise a
  // resolution and New request open in a drawer.
  { name: 'council', path: '/council', session: true, wait: 1200, act: async (page, problems) => {
    if (await page.getByRole('region', { name: 'Summary' }).count()) problems.push('Council still has the summary tiles');
    if (!((await page.locator('#appt-heading').textContent()) ?? '').includes('(1 pending)')) problems.push('the appointments heading has no pending count');
    if (!((await page.locator('#res-heading + p').textContent()) ?? '').includes('1 open for voting')) problems.push('the resolutions line has no open count');
    // Folded <details> (Propose a policy change) keep their fields in the page, hidden; count what shows.
    if (await page.locator('.card textarea:visible').count()) problems.push('a review or vote form is open before its button');
    if (await page.getByRole('heading', { name: 'System health' }).count()) problems.push('System health is still on Council');
    await page.getByRole('button', { name: 'Raise a resolution' }).click();
    if (!(await page.getByRole('dialog').getByLabel('Title').count())) problems.push('Raise a resolution did not open the form');
    await page.getByRole('dialog').getByRole('button', { name: /Close/ }).click();
    await page.getByRole('button', { name: 'New request' }).click();
    if (!(await page.getByRole('dialog').getByLabel('Member').count())) problems.push('New request did not open the form');
    await page.getByRole('dialog').getByRole('button', { name: /Close/ }).click();
  } },
  // Members → Give a role: the appointment form opens for the invited person, who is marked as not signed in yet.
  { name: 'council-appoint-invited', path: '/council?appoint=PK-MBR-SYNTH09', session: true, wait: 1200, act: async (page, problems) => {
    const dlg = page.getByRole('dialog', { name: 'New appointment or revocation' });
    const who = dlg.getByLabel('Member');
    if ((await who.inputValue().catch(() => '')) !== 'PK-MBR-SYNTH09') problems.push('the form did not open for the invited person');
    if (!((await who.locator('option:checked').textContent()) ?? '').includes('(invited, not signed in yet)')) problems.push('the invited person is not marked as not signed in');
    await dlg.getByLabel(/^Reason/).fill('Lead outreach from their first day.');
    await dlg.getByRole('button', { name: 'Submit request' }).click();
    await page.waitForTimeout(300);
    const call = (page.rpcCalls ?? []).find((c) => c.name === 'council_request_appointment');
    if (call?.body.p_target !== 'PK-MBR-SYNTH09' || call?.body.p_action !== 'appoint') problems.push(`appointing sent ${JSON.stringify(call?.body)}`);
  } },
  { name: 'administration', path: '/administration', session: true, wait: 1200, act: async (page, problems) => {
    const stats = (await page.getByRole('region', { name: 'Summary' }).textContent()) ?? '';
    if (!stats.includes('Departments') || !stats.includes('Onboarding templates')) problems.push(`summary wrong: ${stats}`);
    if (!(await page.getByRole('heading', { name: 'System health' }).count())) problems.push('System health is not on Administration for a Council member');
  } },
  // Operations: the period picker in the header asks for the new window.
  // Dashboard: the organisation in counts, every department in one table, the viewer's own marked.
  { name: 'dashboard', path: '/dashboard', session: true, wait: 1200, act: async (page, problems) => {
    const top = (await page.getByRole('region', { name: 'Needs action' }).textContent()) ?? '';
    if (!/Overdue\s*3/.test(top) || (await page.locator('.stats .stat').count()) !== 3) problems.push(`the counts read "${top}"`);
    if (!/Active members|42 active/.test((await page.locator('#dash-people').locator('..').textContent()) ?? '')) problems.push('the People card lost the active count');
    const rows = await page.locator('.data-table tbody tr').count();
    if (rows !== 2) problems.push(`the department table has ${rows} rows`);
    if (!(await page.locator('.dash-dept', { hasText: 'Yours' }).count())) problems.push('the viewer\'s departments are not marked');
  } },
  // The first-sign-in intro: no way out, Next locked until the stop's action, progress saved per stop.
  // Phone setup (owner, 12 Dec 2026): a phone browser shows the Home Screen steps first until the
  // member has opened the installed app once; the installed app asks for notifications first.
  { name: 'phone-setup-install', path: '/', session: true, empty: ['app_installs'], wait: 1500, act: async (page, problems) => {
    const phone = page.viewportSize().width < 600;
    const heading = page.getByRole('heading', { level: 1, name: 'Add the portal to your Home Screen' });
    if (!phone) { if (await heading.count()) problems.push('a laptop is asked to add the portal to the Home Screen'); return; }
    if (!(await heading.count())) { problems.push('a phone browser does not open on the Home Screen steps'); return; }
    if (!(await page.locator('.setup-steps li, .setup-wide').count())) problems.push('the Home Screen screen has no steps or Install button');
    if ((page.rpcCalls ?? []).some((c) => c.name === 'mark_app_installed')) problems.push('the browser marked the app as installed');
    await page.screenshot({ path: join(OUT, 'phone-setup-install-screen-' + page.viewportSize().width + '.png') });
    await page.getByRole('button', { name: 'Not now, continue in the browser' }).click(); await page.waitForTimeout(800);
    if (await heading.count()) problems.push('Not now did not open the portal');
    await page.reload(); await page.waitForTimeout(1500);
    if (await heading.count()) problems.push('Not now did not last for the visit');
  } },
  { name: 'phone-setup-push', path: '/', session: true, wait: 1500, init: () => {
    const mm = window.matchMedia.bind(window);
    window.matchMedia = (q) => (q === '(display-mode: standalone)' ? { ...mm(q), matches: true, media: q } : mm(q));
    if (window.Notification) Object.defineProperty(window.Notification, 'permission', { configurable: true, get: () => 'default' });
  }, act: async (page, problems) => {
    const phone = page.viewportSize().width < 600;
    const heading = page.getByRole('heading', { level: 1, name: 'Turn on notifications' });
    if (!phone) { if (await heading.count()) problems.push('a laptop is asked to turn on notifications at sign-in'); return; }
    if (!(page.rpcCalls ?? []).some((c) => c.name === 'mark_app_installed')) problems.push('opening the installed app did not record it');
    if (!(await heading.count())) { problems.push('the installed app does not open on Turn on notifications'); return; }
    if (!(await page.getByRole('button', { name: 'Turn on notifications' }).count())) problems.push('there is no Turn on notifications button');
    await page.screenshot({ path: join(OUT, 'phone-setup-push-screen-' + page.viewportSize().width + '.png') });
    await page.getByRole('button', { name: 'Not now' }).click(); await page.waitForTimeout(800);
    if (await heading.count()) problems.push('Not now did not open the portal');
  } },
  // Portal banner (owner, 13 Dec 2026): gold strip across every page, scrolling in a loop.
  { name: 'portal-banner', path: '/', session: true, wait: 1500,
    tables: { portal_banners: [{ banner_id: 'BNR-SYN1', body: 'Book drive this Saturday, 10 am at the community library. Bring two books each.', ends_at: '2099-01-01T00:00:00Z', posted_by: 'PK-MBR-SYNTH03' }] },
    act: async (page, problems) => {
    const strip = page.getByRole('region', { name: 'Announcement' });
    if (!(await strip.count())) { problems.push('the banner does not show'); return; }
    if (!((await strip.textContent()) ?? '').includes('Book drive this Saturday')) problems.push('the banner does not carry its text');
    const box = await strip.boundingBox();
    const body = await page.locator('.shell-body').boundingBox();
    if (!box || !body || box.width < body.width - 2 || box.height < 38) problems.push('the banner does not run across the page: ' + JSON.stringify(box));
    const moving = await page.locator('.pbanner-track').evaluate((el) => getComputedStyle(el).animationName);
    if (moving !== 'pbanner-run') problems.push('the banner text does not scroll (' + moving + ')');
    const x1 = await page.locator('.pbanner-track').evaluate((el) => new DOMMatrix(getComputedStyle(el).transform).m41);
    await page.waitForTimeout(600);
    const x2 = await page.locator('.pbanner-track').evaluate((el) => new DOMMatrix(getComputedStyle(el).transform).m41);
    if (!(x2 < x1)) problems.push('the banner did not move left: ' + x1 + ' then ' + x2);
    await page.screenshot({ path: join(OUT, 'portal-banner-screen-' + page.viewportSize().width + '.png'), clip: { x: 0, y: 0, width: page.viewportSize().width, height: 220 } });
  } },
  { name: 'portal-banner-post', path: '/members', session: true, wait: 1500, act: async (page, problems) => {
    const card = page.getByRole('region', { name: 'Portal banner' });
    if (!(await card.count())) { problems.push('a Council member does not see the banner card in Members'); return; }
    await card.getByLabel('Announcement').fill('Monthly reports are due Friday');
    if (!(await card.getByRole('region', { name: 'Banner preview' }).count())) problems.push('typing does not show a preview');
    await card.getByRole('button', { name: 'Put it up for 24 hours' }).click(); await page.waitForTimeout(500);
    const p = (page.rpcCalls ?? []).filter((c) => c.name === 'post_banner').pop();
    if (p?.body.p_body !== 'Monthly reports are due Friday') problems.push('posting sent ' + JSON.stringify(p?.body));
  } },
  { name: 'portal-banner-director', path: '/members', session: true, wait: 1500, profile: { ...PROFILE, roles: [{ roleCode: 'regular_member', departmentId: null }], capabilities: PROFILE.capabilities.filter((c) => !/^(hr|admin)\./.test(c.code)) },
    roles: [{ roleCode: 'department_director', departmentId: 'content_writing' }], act: async (page, problems) => {
    if (!(await page.getByRole('region', { name: 'Portal banner' }).count())) problems.push('a department director does not see the banner card');
    if (await page.locator('table').count()) problems.push('a director without member access sees the members table');
  } },
  // Migration 8300: an Integrated Operations member opens Council only to vote on governance policy.
  { name: 'council-policy-io', path: '/council', session: true, wait: 1500, profile: { ...PROFILE, roles: [{ roleCode: 'regular_member', departmentId: null }], capabilities: PROFILE.capabilities.filter((c) => !/^(hr|admin)\./.test(c.code)) },
    roles: [{ roleCode: 'integrated_operations', departmentId: null }], act: async (page, problems) => {
    if (await page.locator('#appt-heading').count()) problems.push('an IO member sees Council appointments');
    const main = (await page.locator('main').textContent()) ?? '';
    if (!main.includes('1 of 3 voted')) problems.push('the vote count is missing');
    if (/PK-MBR/.test(main)) problems.push('a member ID shows instead of a name');
    await page.getByRole('button', { name: 'Vote on the proposal' }).click();
    await page.getByLabel(/Your reason/).fill('Agreed, this keeps decisions moving.');
    await page.getByRole('button', { name: 'Vote yes' }).click(); await page.waitForTimeout(400);
    const call = (page.rpcCalls ?? []).filter((c) => c.name === 'council_review_policy').pop();
    if (call?.body.p_decision !== 'approve' || call?.body.p_proposal_id !== 'EGP-1') problems.push('Vote yes sent ' + JSON.stringify(call?.body));
  } },
  // Migration 9000: the Managing Trustee votes on resolutions and on policy, but does not close a vote.
  { name: 'council-trustee', path: '/council', session: true, wait: 1500,
    profile: { ...PROFILE, roles: [{ roleCode: 'managing_trustee', departmentId: null }], capabilities: [...PROFILE.capabilities, { code: 'executive.major_decision.signoff', departmentId: null }] },
    roles: [{ roleCode: 'managing_trustee', departmentId: null }], act: async (page, problems) => {
    if (!(await page.getByRole('button', { name: 'Vote', exact: true }).count())) problems.push('the Trustee has no Vote button on an open resolution');
    if (!(await page.getByRole('button', { name: 'Vote on the proposal' }).count())) problems.push('the Trustee has no Vote on the proposal button');
    if (await page.getByText('Close voting and record the result').count()) problems.push('the Trustee can close a vote');
    await page.getByRole('button', { name: 'Vote', exact: true }).click();
    await page.getByLabel(/Reason for your vote/).fill('Agreed, this keeps decisions moving.');
    await page.getByRole('button', { name: 'Approve' }).click(); await page.waitForTimeout(400);
    const call = (page.rpcCalls ?? []).filter((c) => c.name === 'council_vote').pop();
    if (call?.body.p_vote !== 'approve' || call?.body.p_decision_id !== 'ECD-1') problems.push('Approve sent ' + JSON.stringify(call?.body));
  } },
  // Meet the team (migration 9100). Synthetic people only.
  // What's new after an update: once, only this person's items, newest first, and never with the short notice.
  ...[['whats-new', undefined, ['Applicants in one place', 'Today is made for you', 'Slide between pages']],
    ['whats-new-member', PERSONAS.volunteer, ['Today is made for you', 'Slide between pages', 'A light mode']]].map(([name, profile, titles]) => ({
    name, path: '/', session: true, news: true, wait: 3800, ...(profile ? { profile } : {}),
    init: () => { if (!localStorage.getItem('pk-news-seen')) { localStorage.setItem('pk-news-seen', '2026-12-31'); } }, act: async (page, problems) => {
      const box = page.getByRole('dialog', { name: 'What’s new' });
      if (!(await box.count())) { problems.push('What’s new did not open after the update'); return; }
      const got = await box.locator('h3').allTextContents();
      if (got.join() !== titles.join()) problems.push(`What’s new lists: ${got.join(', ')}`);
      await box.getByRole('button', { name: 'Earlier updates' }).click();
      if (!(await page.getByRole('dialog', { name: 'Earlier updates' }).getByText('28 December 2026').count())) problems.push('Earlier updates has no past releases');
      await page.getByRole('button', { name: 'Back to this update' }).click();
      await page.getByRole('button', { name: 'Continue', exact: true }).last().click(); await page.waitForTimeout(600);
      if (await page.locator('dialog.wn').count()) problems.push('Continue did not close What’s new');
      await page.reload(); await page.waitForTimeout(2500);
      if (await page.locator('dialog.wn').count()) problems.push('What’s new opened twice');
      // Left open for the screenshot and the accessibility check.
      await page.evaluate(() => localStorage.setItem('pk-news-seen', '2026-12-31')); await page.reload(); await page.waitForTimeout(3800);
      await page.screenshot({ path: join(OUT, `${name}-screen-${page.viewportSize().width}.png`) });
    } })),
  { name: 'team-tour', path: '/', session: true, wait: 1500, profile: PERSONAS.volunteer, rpcs: { meet_team: TEAM({ toured: false, seenVersion: null }) }, act: async (page, problems) => {
    const tour = page.getByRole('dialog', { name: 'Meet the team' });
    if (!(await tour.count())) { problems.push('the tour did not open for a member who has not seen it'); return; }
    if (!(await tour.getByText('4 people run Project Kitab').count())) problems.push('the intro does not count the team');
    await page.keyboard.press('ArrowRight'); await page.waitForTimeout(500);
    if (!(await tour.getByRole('heading', { name: 'Executive Council' }).count())) problems.push('ArrowRight did not reach the first group');
    await page.keyboard.press('ArrowRight'); await page.waitForTimeout(500);
    if (!(await tour.getByRole('heading', { name: 'Synthetic Chair' }).count())) problems.push('the first person card is missing');
    if (!(await tour.getByText('Planning a drive day').count())) problems.push('"Ask me about" is missing from the card');
    await page.screenshot({ path: `ui-check-output/team-card-${page.viewportSize().width}.png` });
    const slot = await page.locator('.tm-slot').evaluate((el) => ({ sw: el.scrollWidth, cw: el.clientWidth }));
    if (slot.sw > slot.cw + 1) problems.push(`the card spills sideways (${slot.sw}px in ${slot.cw}px), which shows a scrollbar`);
    // A card taller than the screen (phones) scrolls itself first, then the next wheel moves on.
    await page.mouse.move(195, 400);
    for (let k = 0; k < 6 && !(await tour.getByRole('heading', { name: 'Integrated Operations' }).count()); k++) { await page.mouse.wheel(0, 400); await page.waitForTimeout(800); }
    if (!(await tour.getByRole('heading', { name: 'Integrated Operations' }).count())) problems.push('scrolling down did not move to the next step');
    await page.mouse.wheel(0, -120); await page.waitForTimeout(800);
    if (!(await tour.getByRole('heading', { name: 'Synthetic Chair' }).count())) problems.push('scrolling up did not move back');
    await tour.getByRole('button', { name: 'Skip' }).click(); await page.waitForTimeout(900);
    if (await page.getByRole('dialog', { name: 'Meet the team' }).count()) problems.push('Skip did not close the tour');
    const seen = (page.rpcCalls ?? []).filter((c) => c.name === 'team_mark_seen').pop();
    if (seen?.body.p_version !== 3) problems.push('skipping saved ' + JSON.stringify(seen?.body));
  } },
  { name: 'team-changes', path: '/', session: true, wait: 1500, profile: PERSONAS.volunteer, rpcs: { meet_team: TEAM({ seenVersion: 1, changes: [
      { version: 2, kind: 'add', seatId: 'TS-3', group: 'leads', title: 'Social Media lead', memberId: 'PK-MBR-SYNTH13', previousMemberId: null, previousName: null, at: ISO(2) },
      { version: 3, kind: 'replace', seatId: 'TS-2', group: 'operations', title: 'Operations lead', memberId: 'PK-MBR-SYNTH12', previousMemberId: 'PK-MBR-SYNTH19', previousName: 'Synthetic Former Lead', at: ISO(1) }] }) },
    act: async (page, problems) => {
    const tour = page.getByRole('dialog', { name: 'What’s new on the team' });
    if (!(await tour.count())) { problems.push('the changes did not show on the next visit'); return; }
    if (!(await tour.getByRole('heading', { name: 'New on the team' }).count())) problems.push('the deck does not open on who is new');
    if (await tour.getByRole('heading', { name: 'Synthetic Chair' }).count()) problems.push('the change deck replays the whole team');
    for (let k = 0; k < 2; k++) { await tour.getByRole('button', { name: 'Next' }).click(); await page.waitForTimeout(500); }
    if (!(await tour.getByText('takes over as Operations lead from').count())) problems.push('the replacement moment is missing');
    await tour.getByRole('button', { name: 'Go to the team page' }).click(); await page.waitForTimeout(1200);
    if (!page.url().endsWith('/team')) problems.push('finishing did not open the team page, at ' + page.url());
    if (!(await page.locator('.tm-tile.is-new').count())) problems.push('the newcomers have no New sticker on the page');
  } },
  // A phone on its side is wider than 700px; it must keep the phone layout (vite.config.ts,
  // landscapePhones), not squeeze the laptop rail into a 390px-tall screen. Phone run only.
  { name: 'phone-landscape', path: '/', session: true, wait: 1500, act: async (page, problems) => {
    if (page.viewportSize().width >= 700) return;
    const size = page.viewportSize();
    await page.setViewportSize({ width: 844, height: 390 }); await page.waitForTimeout(600);
    if (!(await page.locator('.tabbar').isVisible())) problems.push('landscape phone lost the tab bar');
    const rail = await page.locator('.sidebar').boundingBox().catch(() => null);
    if (rail && rail.width > 0 && rail.x >= 0 && rail.x < 10) problems.push('landscape phone shows the laptop rail');
    const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    if (wide > 1) problems.push('landscape phone scrolls sideways by ' + wide + 'px');
    await page.screenshot({ path: join(OUT, 'phone-landscape.png') });
    await page.setViewportSize(size); await page.waitForTimeout(300);
  } },
  // iPhone Safari colours <button> text system blue and links numbers and dates; neither may show.
  { name: 'no-system-blue', path: '/', session: true, wait: 1200, act: async (page, problems) => {
    const c = await page.evaluate(() => { const m = document.querySelector('main'); const b = document.createElement('button'); m.append(b); const r = [getComputedStyle(b).color, getComputedStyle(m).color]; b.remove(); return r; });
    if (c[0] !== c[1]) problems.push('a plain button does not take the text colour around it: ' + c.join(' vs '));
    const fd = await page.locator('meta[name="format-detection"]').getAttribute('content');
    if (!fd?.includes('telephone=no') || !fd.includes('date=no')) problems.push('iPhone may turn numbers and dates into blue links');
  } },
  { name: 'team-page', path: '/team', session: true, wait: 1500, profile: PERSONAS.volunteer, rpcs: { meet_team: TEAM() }, act: async (page, problems) => {
    for (const h of ['Executive Council', 'Integrated Operations', 'Campaigns team', 'Department leads', 'Past team']) if (!(await page.getByRole('heading', { name: h }).count())) problems.push(`the ${h} section is missing`);
    if (!(await page.getByText('Seat open').count())) problems.push('an open seat does not say so');
    if (await page.getByRole('button', { name: 'Manage the team' }).count()) problems.push('an ordinary member can manage the team');
    await page.locator('button.tm-tile', { hasText: 'Synthetic Chair' }).click(); await page.waitForTimeout(600);
    const card = page.locator('dialog.tm-focus[open]');
    if (!(await card.getByRole('heading', { name: 'Synthetic Chair' }).count())) problems.push('a tile does not open its card');
    await page.keyboard.press('Escape'); await page.waitForTimeout(500);
    if (await page.locator('dialog.tm-focus[open]').count()) problems.push('Escape did not close the card');
  } },
  { name: 'team-manager', path: '/team', session: true, wait: 1500, rpcs: { meet_team: TEAM({ canManage: true }),
      team_candidates: [{ memberId: 'PK-MBR-SYNTH13', name: 'Synthetic Newcomer' }, { memberId: 'PK-MBR-SYNTH12', name: 'Synthetic Organiser', invited: true }] },
    act: async (page, problems) => {
    await page.getByRole('button', { name: 'Manage the team' }).click(); await page.waitForTimeout(500);
    const sheet = page.getByRole('dialog', { name: 'Manage the team' });
    if (!(await sheet.count())) { problems.push('the manager sheet did not open'); return; }
    if (!(await sheet.locator('option', { hasText: 'Synthetic Organiser · PK-MBR-SYNTH12 · not signed in yet' }).count())) problems.push('an invited person is not marked in the picker');
    const form = sheet.locator('form.tm-form');
    await form.getByLabel('Group').selectOption('leads');
    await form.getByLabel('Role title').fill('Design lead');
    await form.getByLabel('Member').selectOption('PK-MBR-SYNTH13');
    await form.getByRole('button', { name: 'Add and announce' }).click(); await page.waitForTimeout(500);
    const add = (page.rpcCalls ?? []).filter((c) => c.name === 'team_add_seat').pop();
    if (add?.body.p_member !== 'PK-MBR-SYNTH13' || add?.body.p_title !== 'Design lead' || add?.body.p_announce !== true) problems.push('adding sent ' + JSON.stringify(add?.body));
    await sheet.getByLabel('Show adds and replacements to everyone on their next visit').uncheck();
    const seat = sheet.locator('.tm-seat', { hasText: 'Operations lead' });
    await seat.locator('summary').click();
    await seat.getByLabel('New holder').selectOption('PK-MBR-SYNTH13');
    await seat.getByRole('button', { name: 'Replace quietly' }).click(); await page.waitForTimeout(500);
    const rep = (page.rpcCalls ?? []).filter((c) => c.name === 'team_replace_holder').pop();
    if (rep?.body.p_seat !== 'TS-2' || rep?.body.p_announce !== false) problems.push('replacing sent ' + JSON.stringify(rep?.body));
  } },
  { name: 'team-profile-lines', path: '/profile', session: true, wait: 1500, rpcs: { meet_team: TEAM() }, act: async (page, problems) => {
    const sec = page.getByRole('region', { name: 'On Meet the team' });
    if (!(await sec.count())) { problems.push('a seat holder has no Meet the team lines on Profile'); return; }
    await sec.getByLabel('Ask me about').fill('Grant writing');
    await sec.getByRole('button', { name: 'Save' }).click(); await page.waitForTimeout(500);
    const c = (page.rpcCalls ?? []).filter((x) => x.name === 'set_team_lines').pop();
    if (c?.body.p_ask !== 'Grant writing') problems.push('saving sent ' + JSON.stringify(c?.body));
  } },
  { name: 'intro', path: '/', session: true, empty: ['portal_intro'], wait: 1500, act: async (page, problems) => {
    if (!(await page.locator('.pi').count())) { problems.push('the intro did not open for a new member'); return; }
    await page.keyboard.press('Escape');
    if (!(await page.locator('.pi').count())) problems.push('Escape closed the intro');
    await page.getByRole('button', { name: 'Begin' }).click(); await page.waitForTimeout(1100);
    const next = page.getByRole('button', { name: 'Next' });
    if (!(await next.isDisabled())) problems.push('Next is open before the stop\'s action');
    await page.locator('.pi-mbtn.is-target', { hasText: 'Continue' }).click();
    if (await next.isDisabled()) problems.push('doing the action did not unlock Next');
    const saved = (page.rpcCalls ?? []).filter((c) => c.name === 'intro_mark_stop').map((c) => c.body.p_stop);
    if (saved.join() !== 'welcome') problems.push(`stops saved: ${JSON.stringify(saved)}`);
    // Phones: the skyline band scrolls away with the stop instead of covering it.
    if ((page.viewportSize()?.width ?? 1440) <= 860) {
      await page.locator('.pi').evaluate((el) => el.scrollTo({ top: 260, behavior: 'instant' }));
      await page.waitForTimeout(150);
      const top = await page.locator('.pi-street').evaluate((el) => el.getBoundingClientRect().top);
      // A tablet can be tall enough to show the whole stop, with nothing to scroll.
      const room = await page.locator('.pi').evaluate((el) => el.scrollHeight - el.clientHeight);
      if (room >= 260 && top > -100) problems.push(`the skyline band stays on screen over the stop when scrolled (top ${Math.round(top)}px)`);
    }
  } },
  // Joint onboarding, host: open a session, the street lobby shows who is waiting, Start together counts down.
  { name: 'joint', path: '/joint-onboarding', session: true, wait: 1200, act: async (page, problems) => {
    await page.getByRole('button', { name: 'Open a session' }).click(); await page.waitForTimeout(600);
    if (!(await page.locator('.jl').count())) { problems.push('the lobby did not open'); return; }
    const lit = await page.locator('.jl-house.is-lit').count();
    if (lit !== 2) problems.push(`${lit} windows lit, expected 2`);
    if (!((await page.locator('.jl-link code').textContent()) ?? '').includes('/join/JNT-SYNTH12345')) problems.push('the join link is wrong');
    await page.getByRole('button', { name: 'Start together' }).click(); await page.waitForTimeout(500);
    if (!(await page.locator('.jl-count b').count())) problems.push('no countdown after Start together');
  } },
  // Joint onboarding, member: opening the link joins the session and waits in the lobby. The
  // lobby re-reads the session every few seconds; it must keep answering with the member's view
  // (on a slow phone the first re-read lands before the checks run).
  { name: 'joint-join', path: '/join/JNT-SYNTH12345', session: true, wait: 1500, rpcs: { joint_session_state: RPCS.joint_session_join }, act: async (page, problems) => {
    const call = (page.rpcCalls ?? []).find((c) => c.name === 'joint_session_join');
    if (call?.body.p_session_id !== 'JNT-SYNTH12345') problems.push(`join sent ${JSON.stringify(call?.body)}`);
    if (!(await page.getByRole('heading', { name: /You’re in, Meera/ }).count())) problems.push('the member panel is missing');
    if (await page.getByRole('button', { name: 'Start together' }).count()) problems.push('a member sees Start together');
    if (new URL(page.url()).pathname !== '/') problems.push(`the join path stayed in the address bar: ${page.url()}`);
  } },
  { name: 'operations', path: '/operations', session: true, wait: 1200, act: async (page, problems) => {
    const stats = (await page.getByRole('region', { name: 'Summary' }).textContent()) ?? '';
    if (!stats.includes('Open work') || !stats.includes('Delivered')) problems.push(`summary wrong: ${stats}`);
    await page.getByLabel('Delivered in').selectOption('90'); await page.waitForTimeout(400);
    const call = (page.rpcCalls ?? []).filter((c) => c.name === 'integrated_operations_snapshot').pop();
    if (call?.body.p_window_days !== 90) problems.push(`the period sent ${JSON.stringify(call?.body)}`);
  } },
  // Campaigns: stat tiles, an overdue milestone, the reference opens the history, New campaign opens a drawer.
  { name: 'campaigns', path: '/campaigns', session: true, wait: 1200, act: async (page, problems) => {
    const stats = (await page.getByRole('region', { name: 'Summary' }).textContent()) ?? '';
    if (!/Active campaignss*1/.test(stats) || !/Milestones overdues*1/.test(stats) || !stats.includes('1 blocked')) problems.push(`summary wrong: ${stats}`);
    const parts = (await page.locator('.campaign-part').allTextContents()).join('|');
    if (!parts.includes('overdue, was due') || !parts.includes('0 of 2 done')) problems.push('the overdue milestone or the count is missing');
    await page.locator('.ref-button', { hasText: 'CMP-0004' }).click();
    await page.getByRole('dialog').waitFor({ timeout: 3000 }).catch(() => problems.push('the reference did not open the history'));
    await page.getByRole('dialog').getByRole('button', { name: /Close/ }).click();
    await page.getByRole('button', { name: 'New campaign' }).click();
    if (!(await page.getByRole('dialog').getByLabel('Target date').count())) problems.push('New campaign did not open the form');
    await page.getByRole('dialog').getByRole('button', { name: /Close/ }).click();
    await page.getByRole('button', { name: /^Edit campaign/ }).click();
    if ((await page.getByRole('dialog').getByLabel('Title').inputValue().catch(() => '')) !== 'Reading Month 2027') problems.push('Edit did not open the campaign');
    await page.getByRole('dialog').getByRole('button', { name: /Close/ }).click();
  } },
  // Records: one list per kind, filters, CSV export, and a row opens the item's history.
  { name: 'records', path: '/records', session: true, wait: 1200 },
  { name: 'records-actions', path: '/records', session: true, wait: 1200, act: async (page, problems) => {
    const rowsNow = () => page.locator('.records-table tbody tr').count();
    if ((await rowsNow()) !== 5) problems.push(`Records lists ${await rowsNow()} tasks, expected 5`);
    const phone = page.viewportSize().width < 600;
    if (phone) {
      // Phones: the filters live in a bottom sheet behind one button.
      if (await page.locator('.filters').count()) problems.push('the inline filters show on a phone');
      await page.getByRole('button', { name: /^Filters/ }).click(); await page.waitForTimeout(700);
      const sheet = page.locator('.sheet-popup');
      const vh = page.viewportSize().height;
      const top = async () => (await sheet.boundingBox())?.y ?? -1;
      if (!(await sheet.count())) problems.push('Filters did not open the bottom sheet');
      else {
        // Opens at the half snap point.
        const t0 = await top();
        await page.screenshot({ path: join(OUT, "records-filter-sheet-half-390.png") });
        if (Math.abs(t0 - vh / 2) > 24) problems.push(`the sheet opened with its top at ${Math.round(t0)}px, expected about ${vh / 2}px (half)`);
        // A real touch drag (CDP touch events) on the header strip snaps it to full height.
        const cdp = await page.context().newCDPSession(page);
        const touch = async (points) => {
          for (const [type, y] of points) {
            await cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: 195, y }] });
            await page.waitForTimeout(16);
          }
        };
        const grabY = t0 + 20;
        if (process.env.SHEET_PERF) {
          // Cost of one drag on a slow phone: 4x CPU, 40 moves down 120px and back, then release.
          // Counts layouts and style recalcs (CDP metrics) and the longest gap between frames.
          await cdp.send('Performance.enable');
          await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
          const metric = async () => Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((m) => [m.name, m.value]));
          await page.evaluate(() => { window.__frames = []; let last = performance.now(); const tick = (t) => { window.__frames.push(t - last); last = t; if (window.__frames.length < 2000) window.__raf = requestAnimationFrame(tick); }; window.__raf = requestAnimationFrame(tick); });
          const before = await metric();
          const moves = [['touchStart', grabY]];
          for (let i = 1; i <= 20; i++) moves.push(['touchMove', grabY + i * 6]);
          for (let i = 19; i >= 0; i--) moves.push(['touchMove', grabY + i * 6]);
          moves.push(['touchEnd', grabY]);
          await touch(moves); await page.waitForTimeout(600);
          const after = await metric();
          const frames = await page.evaluate(() => { cancelAnimationFrame(window.__raf); return window.__frames.slice(2); });
          frames.sort((a, b) => a - b);
          const p = (q) => frames[Math.min(frames.length - 1, Math.floor(frames.length * q))].toFixed(1);
          console.log(`SHEET_PERF layouts=${after.LayoutCount - before.LayoutCount} recalcs=${after.RecalcStyleCount - before.RecalcStyleCount} layoutMs=${((after.LayoutDuration - before.LayoutDuration) * 1000).toFixed(1)} recalcMs=${((after.RecalcStyleDuration - before.RecalcStyleDuration) * 1000).toFixed(1)} frames=${frames.length} p50=${p(0.5)} p95=${p(0.95)} max=${p(1)}`);
          await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
          if (Math.abs((await top()) - t0) > 2) problems.push('the perf drag did not return the sheet to half');
        }
        const path = [['touchStart', grabY]];
        for (let i = 1; i <= 12; i++) path.push(['touchMove', grabY - i * 30]);
        path.push(['touchEnd', grabY - 360]);
        await touch(path); await page.waitForTimeout(700);
        const t1 = await top();
        if (t1 > 40) problems.push(`dragging the sheet up left its top at ${Math.round(t1)}px, expected full height`);
        // Tapping a status chip chooses it and never moves the sheet.
        const chip = page.locator('.sheet-filters .chip').nth(1);
        const box = await chip.boundingBox();
        if (box) {
          const cy = box.y + box.height / 2;
          await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: box.x + box.width / 2, y: cy }] });
          await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: box.x + box.width / 2, y: cy + 6 }] });
          await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
          await page.waitForTimeout(500);
          if (Math.abs((await top()) - t1) > 2) problems.push('tapping a status chip moved the sheet');
          if ((await chip.getAttribute('aria-pressed')) !== 'true') problems.push('tapping a status chip did not choose it');
          await page.locator('.sheet-filters .chip').first().click(); await page.waitForTimeout(150);
        }
        await cdp.detach();
      }
    }
    await page.getByLabel('Find', { exact: true }).fill('library'); await page.waitForTimeout(150);
    if ((await rowsNow()) !== 1) problems.push(`finding "library" leaves ${await rowsNow()} rows`);
    if (phone) {
      await page.screenshot({ path: join(OUT, 'records-filter-sheet-390.png') });
      await page.getByRole('button', { name: 'Show 1 task' }).click(); await page.waitForTimeout(700);
      if (await page.locator('.sheet-popup').count()) problems.push('Show did not close the filter sheet');
      const label = (await page.getByRole('button', { name: /^Filters/ }).textContent()) ?? '';
      if (!/Filters\s*1/.test(label)) problems.push(`the Filters button reads "${label}", expected one filter on`);
    }
    const download = page.waitForEvent('download', { timeout: 3000 }).catch(() => null);
    await page.getByRole('button', { name: /Export 1 to CSV/ }).click();
    const file = await download;
    if (!file) problems.push('Export did not download a file');
    else if (!/^project-kitab-tasks-\d{4}-\d{2}-\d{2}\.csv$/.test(file.suggestedFilename())) problems.push(`the export is named ${file.suggestedFilename()}`);
    if (phone) {
      await page.getByRole('button', { name: 'Clear', exact: true }).click(); await page.waitForTimeout(150);
      if ((await rowsNow()) !== 5) problems.push(`Clear left ${await rowsNow()} rows, expected 5`);
    } else await page.getByLabel('Find', { exact: true }).fill('');
    await page.locator('.ref-button').first().click(); await page.waitForTimeout(500);
    if (!(await page.locator('dialog.task-drawer[open]').count())) problems.push('a reference did not open the record');
    else {
      const lines = await page.locator('.timeline-item').count();
      if (lines !== 4) problems.push(`the history shows ${lines} lines, expected 4`);
      const moved = await page.locator('.timeline-line').nth(2).textContent();
      if (!/Moved from Research to Draft/.test(moved ?? '')) problems.push(`the stage line reads "${moved}"`);
      await page.screenshot({ path: join(OUT, `records-history-${page.viewportSize().width}.png`) });
      await page.keyboard.press('Escape'); await page.waitForTimeout(200);
      if (await page.locator('dialog.task-drawer[open]').count()) problems.push('Escape did not close the record');
      if (page.url().includes('ref=')) problems.push('closing the record left ?ref= in the address');
    }
    await page.getByRole('button', { name: 'Issues', exact: true }).click(); await page.waitForTimeout(400);
    if ((await rowsNow()) !== 3) problems.push(`Records lists ${await rowsNow()} issues, expected 3`);
    if (!page.url().includes('kind=issue')) problems.push('the Issues choice is not kept in the address');
  } },
  // Pages load on demand: Home does not ship the Drives code, and pointing at the Drives link fetches it before the click.
  { name: 'prefetch', path: '/', session: true, profile: PERSONAS.volunteer, act: async (page, problems) => {
    if (page.viewportSize().width < 700) return;
    const scripts = await page.evaluate(() => performance.getEntriesByType('resource').map((r) => r.name).filter((n) => n.endsWith('.js')));
    if (scripts.some((n) => /\/Drives-[\w-]+\.js$/.test(n))) problems.push('Home already loaded the Drives page code');
    const fetched = page.waitForRequest((r) => /\/Drives-[\w-]+\.js$/.test(r.url()), { timeout: 3000 }).then(() => true).catch(() => false);
    await page.locator('.rail-nav a', { hasText: 'Drives' }).first().hover();
    if (!(await fetched)) problems.push('pointing at Drives did not fetch its code');
    await page.locator('.rail-nav a', { hasText: 'Drives' }).first().click();
    await page.getByRole('heading', { level: 1, name: 'Drives' }).waitFor({ timeout: 3000 }).catch(() => problems.push('Drives did not open'));
  } },
  // Ctrl K finds a record by its reference and opens its history from any page.
  { name: 'record-search', path: '/', session: true, act: async (page, problems) => {
    if (page.viewportSize().width < 900) return;
    await page.keyboard.press('Control+k'); await page.waitForTimeout(150);
    await page.keyboard.type('TSK-0140'); await page.waitForTimeout(600);
    const hit = page.locator('.finder-item', { hasText: 'TSK-0140' });
    if (!(await hit.count())) { problems.push('Ctrl K did not find TSK-0140'); return; }
    await page.keyboard.press('Enter'); await page.waitForTimeout(500);
    if (!(await page.locator('dialog.task-drawer[open] .record-head h1', { hasText: 'Draft the December newsletter' }).count())) problems.push('choosing the record did not open its history');
    await page.screenshot({ path: join(OUT, 'record-search-1440.png') });
  } },
  // HR decides a leave; the Council member asks for one.
  { name: 'leaves', path: '/leaves', session: true, wait: 1200, roles: [{ roleCode: 'hr_admin', departmentId: null }], act: async (page, problems) => {
    const decide = (await page.getByRole('region', { name: /Waiting for your decision/ }).textContent().catch(() => '')) ?? '';
    if (!decide.includes('LVE-0012') || !decide.includes('3 days')) problems.push('the pending leave is not waiting for a decision');
    const away = (await page.getByRole('region', { name: /Away now and coming up/ }).textContent().catch(() => '')) ?? '';
    if (!away.includes('Synthetic Designer') || away.includes('Moving house')) problems.push('"Away" should hold others’ approved leave only');
    const mine = (await page.getByRole('region', { name: 'Your leave' }).textContent().catch(() => '')) ?? '';
    if (!mine.includes('Enjoy the new place.') || !mine.includes('1 day')) problems.push('your own leave is wrong');
    await page.getByRole('button', { name: 'Decline', exact: true }).click();
    await page.getByLabel(/Why it is declined/).fill('We need you at the drive.');
    await page.getByRole('button', { name: 'Decline leave' }).click();
    await page.waitForTimeout(300);
    const d = (page.rpcCalls ?? []).find((c) => c.name === 'decide_leave');
    if (d?.body.p_leave_id !== 'LV-1' || d?.body.p_decision !== 'declined' || d?.body.p_note !== 'We need you at the drive.') problems.push(`deciding sent ${JSON.stringify(d?.body)}`);
    await page.getByRole('button', { name: 'Withdraw' }).click(); await page.waitForTimeout(300);
    if (!(page.rpcCalls ?? []).some((c) => c.name === 'withdraw_leave' && c.body.p_leave_id === 'LV-3')) problems.push('Withdraw did not call withdraw_leave');
    await page.getByRole('button', { name: 'Ask for leave' }).first().click();
    await page.getByLabel('Kind of leave').selectOption('medical');
    await page.getByLabel('From').fill(DAY(20));
    await page.getByLabel('To (up to 90 days)').fill(DAY(22));
    await page.getByLabel('Reason (10+ characters)').fill('Minor surgery and rest.');
    await page.screenshot({ path: join(OUT, `leaves-form-${page.viewportSize().width}.png`), fullPage: true });
    await page.getByRole('button', { name: 'Ask for leave' }).last().click(); await page.waitForTimeout(300);
    const r = (page.rpcCalls ?? []).find((c) => c.name === 'request_leave');
    if (r?.body.p_kind !== 'medical' || r?.body.p_starts_on !== DAY(20) || r?.body.p_ends_on !== DAY(22)) problems.push(`asking sent ${JSON.stringify(r?.body)}`);
  } },
  { name: 'complaints', path: '/complaints', session: true, wait: 1200, roles: [{ roleCode: 'hr_admin', departmentId: null }], act: async (page, problems) => {
    const handle = (await page.getByRole('region', { name: /To handle/ }).textContent().catch(() => '')) ?? '';
    if (!handle.includes('CPL-0004') || !handle.includes('About HR') || !handle.includes('about Synthetic Designer')) problems.push('the complaints to handle are wrong');
    const filed = (await page.getByRole('region', { name: 'Complaints you filed' }).textContent().catch(() => '')) ?? '';
    if (!filed.includes('The shelf was fixed') || filed.includes('Internal record')) problems.push('the filer view is wrong');
    await page.getByRole('button', { name: 'Start review' }).click(); await page.waitForTimeout(300);
    if (!(page.rpcCalls ?? []).some((c) => c.name === 'start_complaint_review' && c.body.p_complaint_id === 'CP-1')) problems.push('Start review did not call the server');
    await page.getByRole('button', { name: 'Close with an outcome' }).nth(1).click();
    await page.getByLabel(/Outcome \(10\+ characters\)/).fill('Spoken to; the number was taken down.');
    await page.getByRole('button', { name: 'Close complaint' }).click(); await page.waitForTimeout(300);
    const c = (page.rpcCalls ?? []).find((x) => x.name === 'close_complaint');
    if (c?.body.p_complaint_id !== 'CP-2') problems.push(`closing sent ${JSON.stringify(c?.body)}`);
    await page.getByRole('button', { name: 'File a complaint' }).click();
    await page.getByLabel('Harassment').check();
    await page.getByLabel('Who is it about? (optional)').selectOption('PK-MBR-SYNTH03');
    await page.getByLabel('Title (5 to 120 characters)').fill('Messages late at night');
    await page.getByLabel(/What happened/).fill('Repeated messages after I asked them to stop.');
    await page.screenshot({ path: join(OUT, `complaints-form-${page.viewportSize().width}.png`), fullPage: true });
    await page.getByRole('button', { name: 'File complaint' }).click(); await page.waitForTimeout(300);
    const f = (page.rpcCalls ?? []).find((x) => x.name === 'file_complaint');
    if (f?.body.p_category !== 'harassment' || f?.body.p_against_member_id !== 'PK-MBR-SYNTH03') problems.push(`filing sent ${JSON.stringify(f?.body)}`);
  } },
  // Rate limits (migration 4101): a refused call shows the plain message, never the code.
  { name: 'rate-limited', path: '/complaints', session: true, wait: 1200, refuse: { file_complaint: 'RATE_LIMITED' }, act: async (page, problems) => {
    await page.getByRole('button', { name: 'File a complaint' }).click();
    await page.getByLabel('Harassment').check();
    await page.getByLabel('Title (5 to 120 characters)').fill('Messages late at night');
    await page.getByLabel(/What happened/).fill('Repeated messages after I asked them to stop.');
    await page.getByRole('button', { name: 'File complaint' }).click(); await page.waitForTimeout(400);
    const text = (await page.locator('main').textContent()) ?? '';
    if (!text.includes('You’ve done this a lot today. Try again later or ask HR.')) problems.push('the rate-limit message is not shown');
    if (text.includes('RATE_LIMITED')) problems.push('the raw RATE_LIMITED code is shown');
  } },
  { name: 'records-leave', path: '/records?kind=leave', session: true, wait: 1200, act: async (page, problems) => {
    const n = await page.locator('.records-table tbody tr').count();
    if (n !== 3) problems.push(`Records lists ${n} leaves, expected 3`);
    const head = (await page.locator('.records-table thead').textContent()) ?? '';
    if (!head.includes('Member') || !head.includes('Until')) problems.push(`leave columns read "${head}"`);
  } },
  // Home credits by name in the week tray, and shows a new milestone as a tile until it is closed.
  { name: 'home-credit', path: '/', session: true, wait: 1200, act: async (page, problems) => {
    const tray = (await page.locator('.box-tray').textContent()) ?? '';
    if (!tray.includes('Thank-you note to partner school') || !tray.includes('Approved by Synthetic Outreach Lead')) problems.push(`the tray does not name the reviewer: "${tray}"`);
    if ((await page.locator('.box-tray .disc').count()) !== 3) problems.push(`the tray holds ${await page.locator('.box-tray .disc').count()} coins, expected 3`);
    if (tray.includes('Draft the December newsletter')) problems.push('work sent back is still a coin in the tray');
    const moment = page.locator('.box-moment');
    if (!(await moment.count()) || !((await moment.textContent()) ?? '').includes('Certificate of Participation')) { problems.push('the new milestone is not shown'); return; }
    await moment.getByRole('button', { name: 'Close' }).click();
    if (await moment.count()) problems.push('closing the milestone did not hide it');
    await page.reload(); await page.waitForTimeout(1200);
    if (await page.locator('.box-moment').count()) problems.push('a closed milestone came back after a reload');
  } },
  { name: 'contribution', path: '/contribution', session: true, wait: 1200, act: async (page, problems) => {
    const totals = (await page.getByRole('region', { name: 'All time' }).textContent().catch(() => '')) ?? '';
    if (!totals.includes('12.5 h') || !totals.includes('Tasks approved7')) problems.push(`totals read "${totals}"`);
    const n = await page.locator('.contribution .data-table tbody tr').count();
    if (n !== 3) problems.push(`month by month lists ${n} rows, expected the 3 with approved work`);
    const next = (await page.getByRole('region', { name: 'Milestones' }).textContent().catch(() => '')) ?? '';
    if (!next.includes('12.5 h of 20 h')) problems.push('progress toward the next milestone is missing');
    if (/rank|leaderboard|top volunteer/i.test(((await page.locator('main').textContent()) ?? '').replace('Leaderboard', ''))) problems.push('the record compares the member with others');
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download as CSV' }).click()]);
    const csv = await readFile(await download.path(), 'utf8');
    if (!csv.includes('TSK-0142 Monsoon reading list') || !csv.includes('Synthetic Manager') || !csv.includes('Certificate')) problems.push('the download is missing approvals or certificates');
  } },
  // Offline (phone-ready, stream B). A page seen once still opens with no connection: the saved
  // copy, and one banner saying when it was saved. Writes are refused with a plain sentence.
  { name: 'offline', path: '/leaves', session: true, act: async (page, problems) => {
    if (!(await page.getByText('LVE-0012').count())) { problems.push('the leave list did not load online'); return; }
    await page.waitForTimeout(300);   // the saved copy is written after the page shows
    await page.evaluate(() => { history.pushState({}, '', '/'); dispatchEvent(new PopStateEvent('popstate')); }); await page.waitForTimeout(500);
    page.mockOffline = true; await page.context().setOffline(true);
    await page.goBack(); await page.waitForTimeout(900);
    if (!(await page.getByText('LVE-0012').count())) problems.push('offline, the saved leave list did not show');
    const banner = ((await page.locator('.offline-banner').textContent()) ?? '').replace(/\s+/g, ' ');
    if (!/Offline · showing what you saw at \d{1,2}:\d{2}/i.test(banner)) problems.push(`the offline banner reads "${banner}"`);
    if (!(await page.locator('.offline-slot[role="status"][aria-live="polite"]').count())) problems.push('the banner is not a polite live region');
    // Complaints are confidential: never kept on the device.
    await page.evaluate(() => { history.pushState({}, '', '/complaints'); dispatchEvent(new PopStateEvent('popstate')); }); await page.waitForTimeout(900);
    if (await page.getByText('Synthetic Member').count()) problems.push('complaints were shown from a saved copy');
    // Back online: Retry fetches fresh data and the banner goes.
    await page.goBack(); await page.waitForTimeout(600);
    page.mockOffline = false; await page.context().setOffline(false); await page.waitForTimeout(200);
    const retry = page.getByRole('button', { name: 'Retry' });
    if (await retry.count()) { await retry.click(); await page.waitForTimeout(800); }
    if (await page.locator('.offline-banner').count()) problems.push('the banner stayed after coming back online');
  } },
  // Reopening the phone app an hour later with no signal: the pass has run out and can't be renewed.
  // The member is still signed in: saved pages show, and the portal reconnects by itself.
  { name: 'stay-signed-in', path: '/', session: true, act: async (page, problems) => {
    await page.waitForTimeout(300);
    await page.addInitScript(EXPIRE);
    page.mockOffline = true;
    await page.reload(); await page.waitForTimeout(6000);
    if (await page.locator('.lp').count()) problems.push('no signal at start showed the signed-out landing');
    if (!(await page.locator('#main').count())) problems.push('no signal at start did not open the saved portal');
    if (!(await page.evaluate(() => localStorage.getItem('sb-uicheckmock-auth-token')))) problems.push('the sign-in was dropped');
    const before = page.memberChecks ?? 0;
    page.mockOffline = false;
    await page.evaluate(() => dispatchEvent(new Event('online')));
    for (let i = 0; i < 80 && (page.memberChecks ?? 0) === before; i++) await page.waitForTimeout(500);
    if ((page.memberChecks ?? 0) === before) problems.push('the portal did not reconnect by itself');
    await page.waitForTimeout(500);
    if (await page.locator('.lp').count()) problems.push('reconnecting showed the landing');
  } },
  // The server really ended the sign-in: say so, and offer the same account in one press.
  { name: 'session-ended', path: '/', session: true, act: async (page, problems) => {
    await page.addInitScript(EXPIRE);
    page.refuseRefresh = true;
    await page.reload(); await page.waitForTimeout(1500);
    if (!(await page.locator('.lp').count())) { problems.push('an ended sign-in did not show the landing'); return; }
    if (!((await page.locator('.lp-hero').textContent()) ?? '').includes('Your sign-in on this device has ended')) problems.push('no reason was given');
    const go = page.locator('.lp-top .lp-gbtn');
    if (!/^Continue as /.test((await go.textContent()) ?? '')) problems.push(`the button reads "${await go.textContent()}"`);
    const asked = [];
    page.on('request', (r) => { if (r.url().includes('/auth/v1/authorize')) asked.push(new URL(r.url())); });
    await page.route('**/auth/v1/authorize**', (r) => r.fulfill({ status: 204 }));
    await go.click(); await page.waitForTimeout(400);
    if (asked[0]?.searchParams.get('login_hint') !== 'founder@example.org' || asked[0]?.searchParams.has('prompt')) problems.push('Continue as did not go straight to the account');
    await page.locator('.lp-copy .lp-other').click(); await page.waitForTimeout(400);
    if (asked[1]?.searchParams.get('prompt') !== 'select_account' || asked[1]?.searchParams.has('login_hint')) problems.push('another account did not open the chooser');
  } },
  // Sign out leaves this device only; Profile has the one that leaves them all.
  { name: 'sign-out-scope', path: '/profile', session: true, act: async (page, problems) => {
    const scopes = [];
    page.on('request', (r) => { const u = new URL(r.url()); if (u.pathname.endsWith('/auth/v1/logout') && r.method() === 'POST') scopes.push(u.searchParams.get('scope')); });
    page.on('dialog', (d) => void d.accept());
    await page.getByRole('button', { name: 'Sign out everywhere' }).click(); await page.waitForTimeout(1200);
    if (scopes.join() !== 'global') problems.push(`Sign out everywhere asked for "${scopes.join()}"`);
    await page.goto(BASE + '/'); await page.waitForTimeout(900);   // the init script signs the member in again
    if ((page.viewportSize()?.width ?? 0) < 700) await page.locator('.tabbar button').click(); else await page.locator('.rail-foot button').first().click();
    await page.getByRole('button', { name: 'Sign out', exact: true }).last().click(); await page.waitForTimeout(1200);
    if (scopes[1] !== 'local') problems.push(`Sign out asked for "${scopes[1]}"`);
  } },
  { name: 'offline-write', path: '/profile', session: true, act: async (page, problems) => {
    const on = page.getByRole('button', { name: 'Turn on for this device' });
    if (!(await on.count())) { problems.push('the Notifications card has no Turn on button'); return; }
    page.mockOffline = true; await page.context().setOffline(true); await page.waitForTimeout(200);
    await on.click(); await page.waitForTimeout(400);
    const text = (await page.locator('.push-card').textContent()) ?? '';
    if (!text.includes('You’re offline. This needs a connection; nothing was sent.')) problems.push('an offline write did not say nothing was sent');
    if ((page.rpcCalls ?? []).some((c) => c.name === 'save_push_subscription')) problems.push('an offline write reached the server');
  } },
  // Installable: a manifest with 192 and 512 icons, and a service worker that takes control.
  { name: 'pwa', path: '/', session: false, sw: true, act: async (page, problems) => {
    const manifest = await page.evaluate(async () => {
      const href = document.querySelector('link[rel="manifest"]')?.getAttribute('href');
      return href ? (await fetch(href)).json() : null;
    });
    if (!manifest) { problems.push('no web app manifest'); return; }
    for (const size of ['192x192', '512x512']) if (!manifest.icons?.some((i) => i.sizes === size)) problems.push(`the manifest has no ${size} icon`);
    if (!manifest.icons?.some((i) => i.purpose === 'maskable')) problems.push('the manifest has no maskable icon');
    if (manifest.display !== 'standalone') problems.push(`the manifest display is ${manifest.display}`);
    const sw = await page.evaluate(() => Promise.race([navigator.serviceWorker.ready.then((r) => Boolean(r.active)), new Promise((r) => setTimeout(() => r(false), 8000))]));
    if (!sw) problems.push('the service worker did not become active');
    if (!(await page.locator('link[rel="preload"][as="font"]').count())) problems.push('the body font is not preloaded');
  } },
  // The volunteer address installs as its own app; the member address keeps the member icon.
  { name: 'app-icons', path: '/', session: false, act: async (page, problems) => {
    const read = () => page.evaluate(async () => {
      const href = (rel) => document.querySelector(`link[rel="${rel}"]`)?.getAttribute('href');
      const m = await (await fetch(href('manifest'))).json();
      const bad = [];
      for (const src of [href('apple-touch-icon'), ...m.icons.map((i) => i.src)]) if (!(await fetch(src)).headers.get('content-type')?.startsWith('image/')) bad.push(src);
      return { touch: href('apple-touch-icon'), name: m.name, icons: m.icons.map((i) => i.src).join(), bad };
    });
    const member = await read();
    if (member.touch !== '/brand/apple-touch-icon.png' || member.icons.includes('volunteer') || member.name !== 'Project Kitab Member Portal') problems.push(`the member address has the wrong app: ${JSON.stringify(member)}`);
    await page.goto(BASE.replace('127.0.0.1', 'volunteer.localhost') + '/'); await page.waitForTimeout(600);
    const vol = await read();
    if (vol.touch !== '/brand/volunteer-touch-icon.png' || !vol.icons.split(',').every((s) => s.includes('/volunteer-')) || vol.name !== 'Project Kitab Volunteers') problems.push(`the volunteer address has the wrong app: ${JSON.stringify(vol)}`);
    if (member.bad.length + vol.bad.length) problems.push(`missing icons: ${[...member.bad, ...vol.bad].join()}`);
  } },
  // A page that fails to load keeps the shell and offers Reload (after one quiet reload).
  { name: 'page-error', path: '/', session: true, act: async (page, problems) => {
    await page.route(/\/assets\/Focus-[\w-]+\.js$/, (route) => route.abort('failed'));
    await page.evaluate(() => { history.pushState({}, '', '/focus'); dispatchEvent(new PopStateEvent('popstate')); });
    await page.waitForTimeout(4000);
    if (!page.url().endsWith('/focus')) problems.push(`the failed page went to ${page.url()}`);
    if (!(await page.getByRole('heading', { name: 'This page didn’t open' }).count())) problems.push('no error card after the page failed');
    if (!(await page.getByRole('button', { name: 'Reload' }).count())) problems.push('the error card has no Reload button');
    if (!(await page.locator('.sidebar').count())) problems.push('the shell went away with the page');
  } },
  { name: 'not-found', path: '/does-not-exist', session: true }
];

// The content calendar again, stopped at the parts that send posts (docs/departments/social-connectors.md).
{
  const calendar = scenarios.find((s) => s.name === 'calendar');
  const said = (page, name) => (page.rpcCalls ?? []).filter((c) => c.name === name).map((c) => c.body);
  const open = async (page, title) => {
    await page.getByRole('button', { name: title }).click();
    const dialog = page.getByRole('dialog');
    await dialog.waitFor({ timeout: 3000 });
    return dialog;
  };
  scenarios.push(
    { ...calendar, name: 'calendar-queued', act: async (page, problems) => {
      const dialog = await open(page, /Synthetic campaign launch/);
      const text = (await dialog.textContent()) ?? '';
      if (!text.includes('Synthetic winter drive') || !text.includes('Goes out') || !text.includes('the portal sends it')) problems.push(`queued post wrong: ${text.slice(0, 300)}`);
      if (await dialog.getByRole('button', { name: 'Mark as published' }).count()) problems.push('a post on its way asks for a link');
    } },
    { ...calendar, name: 'calendar-links', act: async (page, problems) => {
      const dialog = await open(page, /Synthetic campaign launch/);
      const box = dialog.getByRole('region', { name: 'Links that count' });
      await box.getByText('1 sign-up from 1,240 visits').waitFor({ timeout: 3000 }).catch(() => problems.push('the totals are missing'));
      const text = (await box.textContent()) ?? '';
      for (const want of ['https://volunteer.projectkitab.org/p/ab12cd3', 'Coming soon', 'story’s link sticker']) if (!text.includes(want)) problems.push(`the links miss ${want}`);
      if (await box.getByRole('button', { name: 'Link to volunteer sign-up' }).count()) problems.push('a link that exists is offered again');
      await box.scrollIntoViewIfNeeded();
      await page.screenshot({ path: join(OUT, `calendar-links-box-${page.viewportSize().width}.png`) });
      await box.getByRole('button', { name: 'Link to joining a team' }).click();
      await page.waitForTimeout(300);
      const body = said(page, 'make_content_link')[0] ?? {};
      if (body.p_post_id !== 'CAL-4' || body.p_goes_to !== 'apply') problems.push(`making a link sent ${JSON.stringify(body)}`);
    } },
    { ...calendar, name: 'calendar-unsure', act: async (page, problems) => {
      const dialog = await open(page, /Synthetic thank you/);
      if (await dialog.getByRole('button', { name: /send again|Try again/ }).count()) problems.push('an unsure post can be sent again without looking first');
      if (await dialog.getByRole('button', { name: /Drop this post|Send back/ }).count()) problems.push('a post that may be out can be dropped or sent back');
      await dialog.getByRole('button', { name: 'Sort this out' }).click();
      await dialog.getByRole('button', { name: /It is not there/ }).click();
      await page.waitForTimeout(300);
      const body = said(page, 'retry_content_send')[0] ?? {};
      if (body.p_send_id !== 'SND-3' || body.p_not_posted !== true) problems.push(`trying again sent ${JSON.stringify(body)}`);
    } },
    { ...calendar, name: 'calendar-details', act: async (page, problems) => {
      const dialog = await open(page, /Synthetic drive recap/);
      await dialog.getByRole('button', { name: 'Set up the post' }).click();
      if (await dialog.getByLabel(/Synthetic LinkedIn/).count()) problems.push('an account that is off is offered');
      await dialog.getByLabel(/Synthetic Instagram/).check();
      await dialog.getByRole('textbox', { name: 'Caption' }).fill('Books for everyone.');
      await dialog.getByLabel('Time').fill('10:30');
      if (!(await dialog.getByRole('button', { name: 'Save' }).isDisabled())) problems.push('an Instagram post can be saved without a picture');
      await dialog.getByLabel(/Synthetic Instagram/).uncheck();
      await dialog.getByRole('button', { name: 'Save' }).click();
      await page.waitForTimeout(300);
      const body = said(page, 'save_content_details')[0] ?? {};
      if (body.p_caption !== 'Books for everyone.' || body.p_send_time !== '10:30' || body.p_accounts?.length !== 0) problems.push(`details sent ${JSON.stringify(body)}`);
      await dialog.getByRole('button', { name: 'Set up the post' }).click();
    } },
    // Someone who leads Campaigns, not Social Media: a campaign post is theirs to approve once copy and design are settled.
    { ...calendar, name: 'calendar-approve', rpcs: { ...calendar.rpcs, approve_content_post: { ok: true, queued: true },
      content_calendar_context: { ...calendar.rpcs.content_calendar_context, canLead: false, campaignsOnly: true, canConnect: false, connection: null },
      content_calendar: calendar.rpcs.content_calendar.map((p) => (p.post_id === 'CAL-4' ? { ...p, status: 'planned', is_mine: false, owner_name: 'Synthetic Manager', owner_member_id: 'PK-MBR-SYNTH07', sends: p.sends.map((s) => ({ ...s, status: 'chosen', dueAt: null })) }
        : p.post_id === 'CAL-1' ? { ...p, pillar: 'campaigns' } : { ...p, can_edit: false, can_approve: false })) }, act: async (page, problems) => {
      let dialog = await open(page, /Synthetic drive recap/);
      if (!(await dialog.getByRole('button', { name: 'Approve' }).isDisabled())) problems.push('a post still waiting for its design can be approved');
      await dialog.locator('.drawer-close').click();
      dialog = await open(page, /Synthetic campaign launch/);
      const approve = dialog.getByRole('button', { name: 'Approve' });
      if (await approve.isDisabled()) problems.push('a campaign post that is ready cannot be approved');
      else { await approve.click(); await page.waitForTimeout(300); }
      if (said(page, 'approve_content_post')[0]?.p_post_id !== 'CAL-4') problems.push('approving sent nothing');
    } },
    // The preview an approver opens: a square first picture, a wide second, a third that is too tall, and too many hashtags.
    ...(() => {
      const sizes = { one: [1000, 1000], two: [1500, 1000], three: [600, 1000] };
      const pictures = Object.keys(sizes).map((n) => ({ path: `PK-MBR-SYNTH01/${n}.jpg`, alt: `Synthetic picture ${n}` }));
      const caption = 'Books for everyone in the neighbourhood, carried by hand and read aloud under one tree until the very last child had chosen a story to take home.\n\nhttps://example.org #kitab #books #reading #pune #stories #drive';
      const serve = (page) => page.route('**/storage/v1/object/sign/post-media/**', (r) => {
        if (r.request().method() === 'POST') return r.fallback();
        const [w, h] = sizes[/(one|two|three)\.jpg/.exec(r.request().url())?.[1]] ?? [1000, 1000];
        return r.fulfill({ status: 200, contentType: 'image/svg+xml', body: `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><rect width="${w}" height="${h}" fill="#c46a3a"/><circle cx="${w / 2}" cy="${h / 2}" r="${Math.min(w, h) * 0.45}" fill="#f5d9a8"/></svg>` });
      });
      return [
        { ...calendar, name: 'calendar-preview', rpcs: { ...calendar.rpcs, content_calendar: calendar.rpcs.content_calendar.map((p) => (p.post_id === 'CAL-4' ? { ...p, caption, pictures } : p)) }, act: async (page, problems) => {
          await serve(page);
          const dialog = await open(page, /Synthetic campaign launch/);
          await dialog.getByRole('button', { name: 'Preview the post' }).click();
          const peek = dialog.getByRole('group', { name: 'Post preview' });
          const notes = peek.getByRole('list', { name: 'Before it goes out' });
          await notes.getByText('Picture 3 is too tall').waitFor({ timeout: 8000 }).catch(() => problems.push('a picture Instagram refuses is not named'));
          const words = (await notes.textContent()) ?? '';
          for (const w of ['Picture 2 loses its sides', '6 hashtags', 'Nobody can tap a link']) if (!words.includes(w)) problems.push(`the notes miss “${w}”: ${words}`);
          if (words.includes('Picture 1')) problems.push('a good first picture is complained about');
          const text = peek.locator('.peek-caption');
          if ((await text.textContent())?.includes('#kitab')) problems.push('the caption is not cut');
          await peek.getByRole('button', { name: 'more', exact: true }).click();
          if (!(await text.textContent())?.includes('#kitab')) problems.push('more does not open the caption');
          await peek.getByRole('button', { name: 'less', exact: true }).click();
          const box = await peek.locator('.peek-slides').boundingBox();
          if (!box || Math.abs(box.width / box.height - 1) > 0.02) problems.push(`slides do not take the first picture's shape: ${JSON.stringify(box)}`);
          await peek.getByRole('button', { name: 'Next picture' }).click();
          if (!(await peek.getByText('2/3').count())) problems.push('the next picture does not show');
          await peek.getByRole('button', { name: 'LinkedIn' }).click();
          if (await notes.count()) problems.push('LinkedIn repeats Instagram’s notes');
          const wall = await peek.locator('.peek-wall').boundingBox();
          const tiles = await peek.locator('.peek-wall > div').evaluateAll((all) => all.map((d) => d.getBoundingClientRect().width));
          if (tiles.length !== 3 || Math.abs(tiles[0] - wall.width) > 1 || tiles[1] > wall.width / 2) problems.push(`LinkedIn lays three pictures out wrongly: ${JSON.stringify(tiles)}`);
          if (process.env.UI_PEEK_SHOT) await peek.screenshot({ path: `${process.env.UI_PEEK_SHOT}-linkedin-${page.viewportSize().width}.png` });
          await peek.getByRole('button', { name: 'Instagram' }).click();
          await peek.scrollIntoViewIfNeeded();
          await page.waitForTimeout(300);
          if (process.env.UI_PEEK_SHOT) await peek.screenshot({ path: `${process.env.UI_PEEK_SHOT}-instagram-${page.viewportSize().width}.png` });
        } },
        // While writing: it follows the words, and shows only the chosen network.
        { ...calendar, name: 'calendar-preview-form', act: async (page, problems) => {
          const dialog = await open(page, /Synthetic drive recap/);
          await dialog.getByRole('button', { name: 'Set up the post' }).click();
          if (await dialog.getByRole('button', { name: 'Preview the post' }).count()) problems.push('an empty post offers a preview');
          await dialog.getByLabel(/Synthetic Instagram/).check();
          await dialog.getByRole('textbox', { name: 'Caption' }).fill('Books for everyone.');
          await dialog.getByRole('button', { name: 'Preview the post' }).click();
          const peek = dialog.getByRole('group', { name: 'Post preview' });
          await dialog.getByRole('textbox', { name: 'Caption' }).fill('किताबें सबके लिए #किताब');
          if ((await peek.locator('.peek-tag').textContent()) !== '#किताब') problems.push('a Hindi hashtag is not whole');
          if (await peek.getByRole('button', { name: 'LinkedIn' }).count()) problems.push('a network that was not chosen is shown');
          if (!(await peek.getByText('Instagram needs a picture or a video.').count())) problems.push('a missing picture is not said');
          await peek.scrollIntoViewIfNeeded();
          await page.waitForTimeout(300);
        } }
      ];
    })(),
    { ...calendar, name: 'calendar-reel', act: async (page, problems) => {
      const clip = await readFile(new URL('./fixtures/clip.webm', import.meta.url));   // Chromium here has no MP4 decoder; it reads the bytes, not the name
      let sent = null;
      await page.route('**/storage/v1/object/post-media/**', async (r) => {
        sent = { type: r.request().headers()['content-type'], url: r.request().url(), auth: r.request().headers().authorization };
        return r.fulfill({ status: 200, contentType: 'application/json', body: '{"Key":"x"}' });
      });
      await page.route('**/storage/v1/object/sign/post-media/**', (r) => (r.request().method() === 'POST' ? r.fallback() : r.fulfill({ status: 200, contentType: 'video/webm', body: clip })));
      const dialog = await open(page, /Synthetic drive recap/);
      await dialog.getByRole('button', { name: 'Set up the post' }).click();
      await dialog.getByLabel(/Synthetic Instagram/).check();
      await dialog.getByLabel('Time').fill('10:30');
      const pick = dialog.getByLabel('Choose a video');
      await pick.setInputFiles({ name: 'notes.webm', mimeType: 'video/webm', buffer: clip });
      await dialog.getByText('Choose an MP4 or MOV video.').waitFor({ timeout: 10000 }).catch(() => problems.push('a wrong kind of video is not refused'));
      await pick.setInputFiles({ name: 'reel.mp4', mimeType: 'video/mp4', buffer: clip });
      const cover = dialog.getByRole('button', { name: 'Use this moment as the cover' });
      await cover.waitFor({ timeout: 10000 });
      if (sent?.type !== 'video/mp4' || !/\.mp4$/.test(sent.url) || !/^Bearer /.test(sent.auth ?? '')) problems.push(`upload wrong: ${JSON.stringify({ ...sent, auth: !!sent?.auth })}`);
      if (await dialog.getByRole('button', { name: 'Add pictures' }).count()) problems.push('pictures can be added beside a video');
      // A pretend answer cannot be moved through as real storage can, so the playing position is set by hand.
      await dialog.locator('.post-video video').evaluate((v) => Object.defineProperty(v, 'currentTime', { value: 2 }));
      await cover.click();
      await dialog.getByLabel('What the video shows').fill('Books being packed');
      await dialog.getByRole('button', { name: 'Save' }).click();
      await page.waitForTimeout(300);
      const p = said(page, 'save_content_details')[0]?.p_pictures?.[0] ?? {};
      if (!/\.mp4$/.test(p.path ?? '') || p.alt !== 'Books being packed' || Math.abs((p.coverMs ?? 0) - 2000) > 100) problems.push(`video sent ${JSON.stringify(p)}`);
      // Left open on a chosen video, for the picture.
      await dialog.getByRole('button', { name: 'Set up the post' }).click();
      await dialog.getByLabel('Choose a video').setInputFiles({ name: 'reel.mp4', mimeType: 'video/mp4', buffer: clip });
      await dialog.locator('.post-video video').waitFor({ timeout: 10000 });
      await dialog.getByRole('button', { name: 'Preview the post' }).click();
      const peek = dialog.getByRole('group', { name: 'Post preview' });
      const reel = await peek.locator('.peek-slides').boundingBox();
      if (!(await peek.getByText('As a Reel').count()) || Math.abs(reel.width / reel.height - 9 / 16) > 0.02) problems.push(`the preview is not an upright Reel: ${JSON.stringify(reel)}`);
      await page.waitForTimeout(600);
      if (await peek.getByText('The video is not 9:16').count()) problems.push('an upright video is complained about');
      if (process.env.UI_PEEK_SHOT) await peek.screenshot({ path: `${process.env.UI_PEEK_SHOT}-reel-${page.viewportSize().width}.png` });
      await dialog.locator('.post-video video').scrollIntoViewIfNeeded({ timeout: 10000 });
      await page.waitForTimeout(500);
    } },
    // Social insights: two periods of posts, daily readings, follower counts. The second is for a reader who may not type counts, before any numbers.
    ...(() => {
      const day = (n) => new Date(NOW + 5.5 * 3600e3 + n * 86400e3).toISOString().slice(0, 10);
      const post = (n, ago, title, pillar, campaign, sn, stats) => ({ sendId: `SND-${n}`, postId: `CAL-${n}`, title, pillar, campaign, accountId: sn === 'instagram' ? 'SOC-1' : 'SOC-2', account: sn === 'instagram' ? 'Synthetic Instagram' : 'Synthetic LinkedIn',
        service: sn, sentAt: ISO(ago * 24), day: day(-ago), url: `https://example.org/p/${n}`, readAt: stats ? ISO(20) : null, stats: stats ?? {} });
      const accounts = [{ id: 'SOC-1', name: 'Synthetic Instagram', service: 'instagram', followers: [{ day: day(-9), n: 1180 }, { day: day(-2), n: 1240 }] }, { id: 'SOC-2', name: 'Synthetic LinkedIn', service: 'linkedin', followers: [] }];
      const posts = [post(1, 1, 'Synthetic fresh Reel', 'join', null, 'instagram', null),
        post(2, 6, 'Synthetic book drive with a long title that runs on to a second line on a phone', 'campaigns', 'Synthetic winter drive', 'instagram', { reach: 1240, views: 2100, reactions: 86, comments: 9, shares: 12, saves: 31, engagementRate: 11.13, averageTimeWatched: 7.4, totalTimeWatched: 259 }),
        post(3, 12, 'Synthetic volunteers wanted', 'join', null, 'linkedin', { reach: 2310, impressions: 3400, reactions: 40, comments: 3, shares: 5, clicks: 77, engagementRate: 3.7 }),
        post(4, 20, 'Synthetic thank you', 'impact', 'Synthetic winter drive', 'instagram', { reach: 640, views: 900, reactions: 51, comments: 4, shares: 2, saves: 6 }),
        post(5, 41, 'Synthetic earlier post', 'impact', null, 'instagram', { reach: 2000, reactions: 50 })];
      const daily = [[-19, 4, 400], [-18, 4, 180], [-17, 4, 60], [-11, 3, 1500], [-10, 3, 600], [-9, 3, 210], [-5, 2, 700], [-4, 2, 390], [-3, 2, 150]].flatMap(([d, n, v]) => [
        { day: day(d), sendId: `SND-${n}`, metric: 'reach', n: v }, { day: day(d), sendId: `SND-${n}`, metric: 'reactions', n: Math.round(v / 20) }]);
      const base = { path: '/insights', session: true, wait: 1500 };
      const off = { on: false, accountId: null, username: null, askedAt: null, checkedAt: null, problem: null, canCheck: false, days: [] };
      const answer = { ok: true, from: day(-29), today: day(0), canRecord: true, accounts, posts, daily, instagram: off };
      const outside = { ...post(7, 4, 'Synthetic caption of a post made on a phone. '.repeat(4).trim(), null, null, 'instagram', { reach: 310, views: 520, reactions: 24, comments: 2, shares: 1, saves: 3 }), postId: null, outside: true };
      const account = { on: true, accountId: 'SOC-1', username: 'synthetic_insta', askedAt: ISO(50), checkedAt: ISO(5), problem: null, canCheck: true,
        days: Array.from({ length: 28 }, (_, i) => [{ day: day(-i - 1), metric: 'reach', n: 100 + ((i * 37) % 90) }, { day: day(-i - 1), metric: 'profile_views', n: 10 }, { day: day(-i - 1), metric: 'website_clicks', n: 1 }]).flat() };
      return [
        { ...base, name: 'insights', rpcs: { social_insights: answer, record_followers: { ok: true }, content_links: { ok: true, open: { volunteer: false, apply: true }, links: [
          { code: 'ab12cd3', postId: 'CAL-3', title: 'Synthetic volunteers wanted', platform: 'linkedin', goesTo: 'volunteer', visits: 310, signups: 14 },
          { code: 'cd34ef5', postId: 'CAL-4', title: 'Synthetic thank you', platform: 'instagram', goesTo: 'apply', visits: 22, signups: 1 },
          { code: 'instagram', postId: null, title: 'Instagram profile', platform: null, goesTo: 'volunteer', visits: 95, signups: 0 },
          { code: 'zz99zz9', postId: 'CAL-5', title: 'Synthetic quiet post', platform: 'linkedin', goesTo: 'volunteer', visits: 0, signups: 0 }] } }, act: async (page, problems) => {
          const brings = (await page.getByRole('region', { name: 'What brings volunteers' }).textContent()) ?? '';
          for (const want of ['14 sign-ups from 310 visits', '1 application from 22 visits', 'Instagram profile', '1 more post link has no visits']) if (!brings.includes(want)) problems.push(`what brings volunteers misses ${want}`);
          if (brings.includes('Synthetic quiet post')) problems.push('a link nobody opened is listed');
          const summary = (await page.getByRole('region', { name: 'Summary' }).textContent()) ?? '';
          for (const want of ['4,190', '249', '1,240', '110% more']) if (!summary.includes(want)) problems.push(`the summary misses ${want}: ${summary}`);
          if ((await page.locator('.insights-col').count()) !== 9) problems.push('the chart does not show nine days');
          await page.getByRole('button', { name: 'Views', exact: true }).click();
          if (!(await page.getByText('Nothing to draw yet').count())) problems.push('a measure without readings is not explained');
          await page.getByRole('button', { name: 'Reach', exact: true }).click();
          await page.getByRole('button', { name: 'Show as a table' }).click();
          if ((await page.getByRole('region', { name: 'Reach by day' }).locator('tbody tr').count()) !== 9) problems.push('the table does not match the chart');
          await page.getByRole('button', { name: 'Show as a chart' }).click();
          const first = (await page.getByRole('region', { name: 'What works' }).locator('li').first().textContent()) ?? '';
          if (!first.includes('Join us') || !first.includes('2,310')) problems.push(`best theme wrong: ${first}`);
          await page.getByLabel('Order').selectOption('interactions');
          const top = (await page.getByRole('list', { name: 'All posts' }).locator('li').first().textContent()) ?? '';
          if (!top.includes('Synthetic book drive') || !top.includes('7.4 s')) problems.push(`most interactions is not first: ${top.slice(0, 120)}`);
          await page.getByLabel('Followers now').fill('1300');
          await page.getByRole('button', { name: 'Save the count' }).click();
          await page.waitForTimeout(300);
          const body = said(page, 'record_followers')[0] ?? {};
          if (body.p_account_id !== 'SOC-1' || body.p_followers !== 1300 || body.p_counted_on !== day(0)) problems.push(`the count sent ${JSON.stringify(body)}`);
          await page.locator('.insights-filters select').nth(1).selectOption('SOC-2');
          if ((await page.getByRole('list', { name: 'All posts' }).locator('li').count()) !== 1) problems.push('one account shows other posts');
          await page.locator('.insights-filters select').nth(1).selectOption('');
          await page.locator('.insights-filters select').first().selectOption('90');
          await page.waitForTimeout(300);
          if (!said(page, 'social_insights').some((b) => b.p_days === 90)) problems.push('the period is not asked for');
          await page.locator('.insights-filters select').first().selectOption('30');
          await page.waitForTimeout(300);
        } },
        // Instagram read straight from Meta: the account's days, a post made outside the portal, followers by themselves.
        { ...base, name: 'insights-instagram', rpcs: { social_insights: { ...answer, posts: [outside, ...posts], instagram: account } }, act: async (page, problems) => {
          const own = page.getByRole('region', { name: 'Instagram account' });
          if ((await own.locator('.insights-col').count()) !== 28) problems.push('the account chart does not show 28 days');
          await own.getByRole('button', { name: 'Profile visits' }).click();
          const text = (await own.textContent()) ?? '';
          if (!text.includes('280') || !text.includes('28 taps on the website link')) problems.push(`the account numbers are wrong: ${text.slice(0, 200)}`);
          if (await own.getByRole('button', { name: /Check Instagram|Connect/ }).count()) problems.push('a working connection still offers to connect');
          if (!((await page.getByRole('list', { name: 'All posts' }).textContent()) ?? '').includes('Made outside the portal')) problems.push('an outside post is not marked');
          if (((await page.getByRole('region', { name: 'What works' }).textContent()) ?? '').includes('null')) problems.push('an outside post has a theme');
          const options = await page.getByRole('region', { name: 'Followers' }).locator('option').allTextContents();
          if (options.length !== 1 || !options[0].includes('LinkedIn')) problems.push(`followers are still typed for Instagram: ${options}`);
          await page.locator('.insights-filters select').nth(1).selectOption('SOC-2');
          if (await own.count()) problems.push('the Instagram account shows under LinkedIn');
          await page.locator('.insights-filters select').nth(1).selectOption('');
        } },
        { ...base, name: 'insights-token', rpcs: { check_instagram: { ok: true, asked: true }, social_insights: { ...answer, instagram: { ...off, canCheck: true, askedAt: ISO(30), problem: 'Instagram refused the token. It may have ended: make a new one in the Meta app and put it in Supabase.' } } }, act: async (page, problems) => {
          if (!(await page.getByText('Instagram refused the token').count())) problems.push('the problem is not shown');
          await page.getByRole('button', { name: 'Connect Instagram insights' }).click();
          await page.waitForTimeout(300);
          if (!said(page, 'check_instagram').length) problems.push('asking Instagram sent nothing');
        } },
        { ...base, name: 'insights-first', profile: PERSONAS.operations, rpcs: { social_insights: { ...answer, canRecord: false, posts: posts.slice(0, 1), daily: [], accounts: accounts.map((a) => ({ ...a, followers: [] })) } }, act: async (page, problems) => {
          if (await page.getByRole('button', { name: 'Save the count' }).count()) problems.push('a reader is offered the follower form');
          if (!(await page.getByText('No numbers yet.').count())) problems.push('a post without numbers is not explained');
        } }
      ];
    })(),
    { ...calendar, name: 'calendar-accounts', act: async (page, problems) => {
      const dialog = await open(page, 'Connected accounts');
      await dialog.getByRole('button', { name: 'Switch on Synthetic LinkedIn' }).click();
      await page.waitForTimeout(300);
      const body = said(page, 'switch_social_account')[0] ?? {};
      if (body.p_account_id !== 'SOC-2' || body.p_on !== true) problems.push(`switching sent ${JSON.stringify(body)}`);
    } }
  );
}
// UI_PHONE=1: a low-end Android phone (360px, CPU slowed 4x, Slow 4G). Each screen reports how long
// it took to show its title; over PHONE_BUDGET_MS fails the screen.
const PHONE = process.env.UI_PHONE === '1';
const PHONE_BUDGET_MS = 4000;
// UI_SIZES=890x626,744x1133: touch screens of exactly that size (folding phones open and shut, tablets).
const viewports = PHONE ? [{ w: 360, h: 740 }] : process.env.UI_SIZES ? process.env.UI_SIZES.split(',').map((x) => { const [w, h] = x.split('x').map(Number); return { w, h, sized: true }; }) : process.env.UI_WIDTHS ? process.env.UI_WIDTHS.split(',').map((w) => ({ w: Number(w), h: process.env.UI_VIDEO ? Math.round(Number(w) * 0.625) : 900 })) : [{ w: 1440, h: 900 }, { w: 390, h: 844 }];

// The preview server does not send public/_headers, so the screens above cannot see the live CSP.
// Check it here: on 4 Dec 2026 a missing img-src entry hid every uploaded card photo on the live site.
{
  const csp = (await readFile(new URL('../public/_headers', import.meta.url), 'utf8')).match(/Content-Security-Policy: (.*)/)?.[1] ?? '';
  const dir = (name) => (csp.match(new RegExp(`(?:^|; )${name} ([^;]*)`))?.[1] ?? '').split(' ');
  const need = { 'media-src': ['blob:', 'https://*.supabase.co'], 'img-src': ['blob:', 'https://*.supabase.co'], 'connect-src': ['https://*.supabase.co', 'https://tiles.openfreemap.org', 'https://overpass-api.de', 'https://api.open-meteo.com'], 'frame-src': ['https://docs.google.com', 'https://drive.google.com', 'https://www.youtube-nocookie.com'] };
  const missing = Object.entries(need).flatMap(([d, vals]) => vals.filter((v) => !dir(d).includes(v)).map((v) => `${d} ${v}`));
  if (missing.length) { console.log(`FAIL _headers CSP is missing: ${missing.join(', ')} (member photos, map tiles or the Google viewer would not load)`); process.exit(1); }
  console.log('PASS _headers CSP allows member photos, map tiles and the Google viewer');
  const headers = await readFile(new URL('../public/_headers', import.meta.url), 'utf8');
  if (!headers.includes('geolocation=(self)')) { console.log('FAIL _headers Permissions-Policy blocks "Use my location"'); process.exit(1); }
}
// UI_PLATFORM=ios or android gives phone widths that platform's user agent, so theme-boot.js marks the
// page and the platform's bars, sheets and menu are what gets measured and screenshotted.
const PLATFORM = ['ios', 'android'].includes(process.env.UI_PLATFORM) ? process.env.UI_PLATFORM : null;
const PLATFORM_UA = {
  ios: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
  android: 'Mozilla/5.0 (Linux; Android 15; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36'
};
const SHOT_SUFFIX = (PLATFORM ? '-' + PLATFORM : '');
// UI_VIDEO=<dir>: scenarios marked guide:true are recorded (see scripts/guide-kit.mjs).
const VIDEO = process.env.UI_VIDEO ? resolve(process.env.UI_VIDEO) : null;
// The walk through every page borrows each page's own made-up data.
{
  const from = ['meetings', 'places', 'volunteers-overview', 'member-kpis', 'partners', 'insights', 'blog', 'reports', 'fundraising', 'handbook', 'library', 'team-page', 'schedule', 'calendar', 'press', 'submissions'].map((n) => scenarios.find((x) => x.name === n)).filter(Boolean);
  Object.assign(scenarios.find((x) => x.name === 'steady-pages'), { rpcs: Object.assign({}, ...from.map((x) => x.make?.().rpcs ?? x.rpcs)), tables: Object.assign({}, ...from.map((x) => x.tables)) });
}
scenarios.push(...volunteerScenarios(OUT));   // the volunteer address, scripts/ui-check-volunteer.mjs
if (VIDEO) scenarios.push(...defineClips(scenarios, {}));
await mkdir(OUT, { recursive: true });
// UI_ONLY=drives,drive-desk runs just those scenarios (handy while working on one screen).
// like: 'partners' starts from that screen's made-up answers and changes some.
for (const s of scenarios) if (s.like) s.rpcs = { ...scenarios.find((x) => x.name === s.like).rpcs, ...s.rpcs };
const every = viewports.flatMap((vp) => scenarios.filter((x) => !process.env.UI_ONLY || process.env.UI_ONLY.split(',').includes(x.name)).map((s) => ({ vp, s })));
// UI_SHARD=0/5 runs the first of five groups: every fifth screen, so slow neighbours are shared out.
// The groups together are always every screen. GitHub runs them side by side (.github/workflows/test.yml).
const [group, groups] = (process.env.UI_SHARD || '0/1').split('/').map(Number);
if (!(Number.isInteger(group) && Number.isInteger(groups) && group >= 0 && group < groups)) throw new Error(`UI_SHARD must be like 0/5, not ${process.env.UI_SHARD}`);
const mine = every.filter((_, i) => i % groups === group);
if (!mine.length) throw new Error('no screens to check');
// UI_LIST=1 prints what would run, and runs nothing.
if (process.env.UI_LIST) { for (const { vp, s } of mine) console.log(`${s.name}@${vp.w}`); process.exit(0); }
if (groups > 1) console.log(`Group ${group + 1} of ${groups}: ${mine.length} of ${every.length} screens`);
// UI_PROTO=desktop or phone opens the built portal in a real window on the same made-up data, to click
// around in. Saves are accepted and forgotten. Closing the window ends the run.
if (process.env.UI_PROTO) {
  const phone = process.env.UI_PROTO === 'phone';
  // The installed Chrome, with a throwaway profile: the bundled window browser does not start on every PC.
  const real = await chromium.launch({ headless: false, channel: process.env.UI_PROTO_BROWSER || 'chrome' });
  const context = await real.newContext({ serviceWorkers: 'block', ...(phone
    ? { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, userAgent: PLATFORM_UA.ios }
    : { viewport: null }) });
  const page = await context.newPage();
  await fakeRealtime(page);
  await mockBackend(page, { member: true, empty: [], roles: [], departments: [], tables: {}, rpcs: {}, stall: [], refuse: {} });
  await page.addInitScript((session) => localStorage.setItem('sb-uicheckmock-auth-token', JSON.stringify(session)), SESSION);
  if (process.env.UI_THEME) await page.addInitScript((c) => { if (!localStorage.getItem('pk-theme-choice')) localStorage.setItem('pk-theme-choice', c); }, process.env.UI_THEME);
  await page.goto(BASE + '/');
  console.log('PROTOTYPE open. Close the window to stop.');
  await new Promise((done) => { page.on('close', done); real.on('disconnected', done); });
  process.exit(0);
}
// A card inside a card: a painted, rounded block (not a control, a photo or a chat bubble) that sits
// inside another one. One surface is enough; what is inside it is set apart by space and hairlines.
const nestedCards = () => {
  const num = (v) => parseFloat(v) || 0;
  const alpha = (c) => { const m = /^rgba?\(([^)]+)\)/.exec(c); if (!m) return c === 'transparent' ? 0 : 1; const p = m[1].split(/[ ,/]+/); return p.length > 3 ? num(p[3]) : 1; };
  const seen = new Map();
  const isCard = (el) => {
    if (seen.has(el)) return seen.get(el);
    const c = getComputedStyle(el), b = el.getBoundingClientRect();
    const edge = ['Top', 'Right', 'Bottom', 'Left'].every((s) => c['border' + s + 'Style'] !== 'none' && num(c['border' + s + 'Width']) && alpha(c['border' + s + 'Color']) > 0.02);
    const yes = b.width >= 140 && b.height >= 52 && num(c.borderTopLeftRadius) >= 6 && num(c.opacity) > 0.05 && c.visibility !== 'hidden'
      && (alpha(c.backgroundColor) > 0.02 || c.backgroundImage !== 'none' || (c.boxShadow !== 'none' && el !== document.activeElement) || edge)
      && !el.matches('td, th') && !el.closest('button, input, select, textarea, label, svg, img, video, iframe, canvas, .maplibregl-map, .msg-b, .btn, .btn-primary, .btn-secondary, [role="tablist"], [role="menu"], [role="switch"], .menu-link, .ring, .msg-field, [class*="lp-"], .pi-mock, .pi-nav, .share-preview, .peek-card, .pseg, .plan-seg, .view-switch, .section-tabs, .msg-seg, .idc-tilt, .member-av');
    seen.set(el, yes); return yes;
  };
  const name = (el) => el.tagName.toLowerCase() + [...el.classList].map((k) => '.' + k).join('');
  const out = {};
  for (const el of document.querySelectorAll('body *')) {
    if (!isCard(el) || el.matches('dialog')) continue;
    let up = el.parentElement; while (up && up !== document.body && !isCard(up)) up = up.matches('dialog') ? null : up.parentElement;
    if (!up || up === document.body) continue;
    const k = name(up) + ' > ' + name(el); const b = el.getBoundingClientRect(), c = getComputedStyle(el);
    (out[k] ??= { n: 0, size: Math.round(b.width) + 'x' + Math.round(b.height), bg: c.backgroundColor, line: c.borderTopWidth, shadow: c.boxShadow !== 'none', text: (el.innerText || '').trim().replace(/\s+/g, ' ').slice(0, 40) }).n += 1;
  }
  return out;
};
const browser = await chromium.launch();
let failures = 0;
for (const { vp, s } of mine) {
  // The volunteer app is a phone app: on a wide window it is the same phone-wide column.
  // Phone widths get a real touch screen, so taps go through the same path as on a phone.
  const touch = vp.w < 600 || !!vp.sized;
  // Service workers only where a scenario checks them: elsewhere the precache download would
  // compete with the screen being measured.
  const context = await browser.newContext({ serviceWorkers: s.sw ? 'allow' : 'block', viewport: { width: vp.w, height: vp.h }, hasTouch: touch, isMobile: touch, ...(VIDEO && s.guide ? { recordVideo: { dir: VIDEO, size: { width: vp.w, height: vp.h } } } : {}), ...(s.ua ? { userAgent: s.ua } : PLATFORM && vp.w < 1200 ? { userAgent: PLATFORM_UA[PLATFORM] } : {}) });
  const live = s.make?.();
  const videoStart = Date.now();
  const page = await context.newPage();
  // UI_THEME=light runs every screen in light mode.
  if (process.env.UI_THEME) await page.addInitScript((c) => localStorage.setItem('pk-theme-choice', c), process.env.UI_THEME);
  // What's new opens only in its own scenario.
  if (!s.news) await page.addInitScript(() => localStorage.setItem('pk-news-seen', '9999'));
  const errors = [];
  if (VIDEO && s.guide) await page.addInitScript(GUIDE_INIT);
  page.on('pageerror', (e) => errors.push(e.message));
  if (s.realtime) await fakeRealtime(page);
  await mockBackend(page, { member: s.member !== false, empty: s.empty ?? [], roles: s.roles ?? [], departments: s.departments ?? [], tables: s.tables ?? {}, rpcs: live?.rpcs ?? s.rpcs ?? {}, stall: s.stall ?? [], refuse: s.refuse ?? {}, profile: s.profile ?? PROFILE });
  if (s.session) {
    await page.addInitScript((session) => localStorage.setItem('sb-uicheckmock-auth-token', JSON.stringify(session)), SESSION);
    if (s.init) await page.addInitScript(s.init);
  }
  let readyMs = null;
  if (PHONE) {
    const cdp = await context.newCDPSession(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
    await cdp.send('Network.enable');
    await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 150, downloadThroughput: (1.6 * 1024 * 1024) / 8, uploadThroughput: (750 * 1024) / 8 });
  }
  // A scenario may pin the clock (the sign-in sky follows the hour and season in India).
  if (s.clock) await page.clock.setFixedTime(new Date(s.clock));
  if (s.calm) await page.emulateMedia({ reducedMotion: 'reduce' });
  const t0 = Date.now();
  await page.goto((s.host ? BASE.replace('127.0.0.1', `${s.host}.localhost`) : BASE) + s.path);
  if (PHONE) {
    // Ready when the page's title shows: any visible h1, since some screens put it outside main
    // (the intro overlay, the joint lobby). On 5 Dec 2026 the narrower main h1 selector waited 15 s on those.
    await page.locator('h1:visible').first().waitFor({ timeout: 15000 }).catch(() => {});
    readyMs = Date.now() - t0;
  }
  await page.waitForTimeout(s.wait ?? 700);   // screens that load several tables at once need longer to settle
  // Measure once entrance animations have finished (a rising card is briefly scaled to 98.5%).
  await page.waitForFunction(() => document.getAnimations().every((x) => x.playState !== 'running' || x.effect?.getTiming().iterations === Infinity), null, { timeout: 3000 }).catch(() => {});
  const acted = [];
  if (VIDEO && s.guide) {
    const kit = makeKit(page, videoStart, s.beats);
    await page.mouse.move(720, 450);
    try { await s.guide(page, kit); } catch (e) { console.log(`FAIL ${s.name}: ${e.message.split("\n")[0]}`); failures += 1; }
    await writeFile(join(VIDEO, s.name + ".cues.json"), JSON.stringify({ length: Date.now() - videoStart, cues: kit.cues }, null, 1));
    const video = page.video();
    await context.close();
    await video.saveAs(join(VIDEO, s.name + ".webm"));
    console.log(`RECORDED ${s.name} (${kit.cues.length} sounds)`);
    continue;
  }
  if (s.act) { try { await s.act(page, acted, live); } catch (e) { acted.push(`interaction failed: ${e.message.split('\n')[0]}`); } }
  // Forms opened by an interaction animate in too; measure them at rest.
  if (s.act) await page.waitForFunction(() => document.getAnimations().every((x) => x.playState !== 'running' || x.effect?.getTiming().iterations === Infinity), null, { timeout: 3000 }).catch(() => {});
  // UI_NESTED=<dir> only lists cards inside cards, for every screen, and checks nothing else.
  if (process.env.UI_NESTED) {
    await writeFile(join(process.env.UI_NESTED, `${s.name}-${vp.w}${SHOT_SUFFIX}.json`), JSON.stringify(await page.evaluate(nestedCards)));
    if (process.env.UI_NESTED_SHOTS) await page.screenshot({ path: join(process.env.UI_NESTED, `${s.name}-${vp.w}${SHOT_SUFFIX}.png`), fullPage: true });
    await context.close(); continue;
  }
  const result = await page.evaluate(measure);
  result.problems.push(...acted);
  for (const [k, x] of Object.entries(await page.evaluate(nestedCards))) if (s.host !== 'volunteer') result.problems.push(`a card sits inside a card: ${k} ("${x.text}")`);
  // Nobody in the portal should ever see a code: no snake_case keys, dotted permission names or SHOUTING_CODES.
  const codeOnScreen = await page.evaluate(() => {
    // Material's icons are ligatures: the font draws "chevron_right" as an arrow.
    const text = [...document.querySelectorAll('.ms')].reduce((all, e) => all.replaceAll(e.textContent, ''), document.body.innerText);
    const m = text.match(/[a-z]+(?:_[a-z0-9]+)+|[a-z]+.[a-z_]+.[a-z_]+|[A-Z]{2,}(?:_[A-Z0-9]+)+/);
    return m ? m[0] : null;
  });
  if (codeOnScreen) result.problems.push(`a code is showing on screen: "${codeOnScreen}"`);
  await page.evaluate(AXE);
  const axe = await page.evaluate(() => window.axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] }, resultTypes: ['violations'] })
    .then((r) => {
      // An open menu pops over the rail and half-covers the links beneath it, which axe counts as a small
      // target. Those links can't be pressed until the menu closes, so skip target-size on them.
      const menus = [...document.querySelectorAll('[role="menu"], .menu-list, [id^="menu-"]')].map((m) => m.getBoundingClientRect()).filter((b) => b.width && b.height);
      const underMenu = (sel) => { const el = document.querySelector(sel); if (!el) return false; const b = el.getBoundingClientRect();
        return menus.some((m) => b.left < m.right && b.right > m.left && b.top < m.bottom && b.bottom > m.top); };
      return r.violations.map((v) => ({ ...v, nodes: v.id === 'target-size' ? v.nodes.filter((n) => !underMenu(n.target.join(' '))) : v.nodes }))
        .filter((v) => v.nodes.length)
        .map((v) => ({ id: v.id, impact: v.impact, help: v.help, nodes: v.nodes.slice(0, 3).map((n) => n.target.join(' ')) }));
    }));
  for (const v of axe) {
    const line = `axe ${v.impact}: ${v.id} (${v.help}) at ${v.nodes.join(' | ')}`;
    if (v.impact === 'serious' || v.impact === 'critical') result.problems.push(line);
    else if (process.env.UI_AXE === 'all') console.log(`     ~ ${line}`);
  }
  if (s.session && s.member !== false && !s.act) {   // interaction scenarios leave focus inside the page on purpose
    await page.keyboard.press('Tab');
    const first = await page.evaluate(() => document.activeElement?.textContent?.trim());
    if (first !== 'Skip to main content') result.problems.push(`first Tab focus is "${first}", expected the skip link`);
  }
  result.problems.push(...errors.map((e) => `JS error: ${e}`));
  if (PHONE && readyMs > PHONE_BUDGET_MS) result.problems.push(`took ${readyMs} ms to show its title on a slow phone (budget ${PHONE_BUDGET_MS} ms)`);
  await page.screenshot({ path: join(OUT, `${s.name}-${vp.w}${vp.sized ? `x${vp.h}` : ''}${SHOT_SUFFIX}.png`), fullPage: true });
  const ok = result.problems.length === 0;
  if (!ok) failures += 1;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${s.name} @${vp.w}${vp.sized ? `x${vp.h}` : 'px'}  (${result.textCount} text elements, smallest ${result.minFont}px${PHONE ? `, ready in ${readyMs} ms` : ''})`);
  result.problems.slice(0, 8).forEach((p) => console.log(`     - ${p}`));
  await context.close();
}
await browser.close();
server.close();
console.log(failures ? `\n${failures} screen(s) failed. Screenshots in ui-check-output/` : '\nALL UI CHECKS PASSED. Screenshots in ui-check-output/');
process.exit(failures ? 1 : 0);
