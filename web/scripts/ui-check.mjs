// Automated UI/accessibility check against a FAKE Supabase backend (synthetic data only).
// Run with `npm run check:ui` (builds with .env.uicheck, then runs this script).
// Requires Playwright with Chromium. One-time on a laptop:
//   npm i -D playwright  and then  npx playwright install chromium
// Fails (exit 1) on: text < 12px, WCAG AA contrast failures, buttons/nav targets < 44px,
// horizontal overflow, missing skip link, or JavaScript errors.
import { createServer } from 'node:http';
import { readFile, mkdir } from 'node:fs/promises';
import { extname, join, resolve } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
let chromium;
try { ({ chromium } = require('playwright')); } catch {
  console.error('Playwright is not installed. Run: npm i -D playwright && npx playwright install chromium');
  process.exit(2);
}

const DIST = resolve('dist-uicheck');
const OUT = resolve('ui-check-output');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png' };

// --- static server with SPA fallback --------------------------------------
const server = createServer(async (req, res) => {
  const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  const file = join(DIST, path);
  try {
    const body = await readFile(extname(file) ? file : join(DIST, 'index.html'));
    res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'text/html' }).end(body);
  } catch { res.writeHead(200, { 'content-type': 'text/html' }).end(await readFile(join(DIST, 'index.html'))); }
});
await new Promise((r) => server.listen(4319, '127.0.0.1', r));
const BASE = 'http://127.0.0.1:4319';

// --- synthetic backend ----------------------------------------------------
const PROFILE = {
  ok: true,
  member: { memberId: 'PK-MBR-SYNTH01', displayName: 'Synthetic Council Member', email: 'founder@example.org',
            memberType: 'appointed_role', tier: null, primaryDepartmentId: 'content_writing' },
  departments: ['content_writing', 'pr'],
  roles: [{ roleCode: 'regular_member', departmentId: null }, { roleCode: 'executive_council', departmentId: null }],
  capabilities: [{ code: 'work.submit.self', departmentId: null }, { code: 'hr.members.manage', departmentId: null }],
  unreadNotifications: 2
};
const DEPARTMENTS = [
  { department_id: 'content_writing', name: 'Content Writing', division_id: 'multimedia', status: 'active' },
  { department_id: 'pr', name: 'PR and Outreach', division_id: 'outreach', status: 'active' }
];
const NOW = Date.now();
const NOTIFICATIONS = [
  { notification_id: 'NTF-1', module: 'administration', title: 'Welcome to Project Kitab', body: 'Your Google account is now linked. Open Onboarding to begin your induction.', action_view: 'onboarding', priority: 'normal', is_read: false, created_at: new Date(NOW - 3600e3).toISOString() },
  { notification_id: 'NTF-2', module: 'executive', title: 'New Council resolution for voting', body: 'A resolution is open for Council review and voting.', action_view: 'executive', priority: 'high', is_read: false, created_at: new Date(NOW - 7200e3).toISOString() },
  { notification_id: 'NTF-3', module: 'hr', title: 'Your department assignment changed', body: 'HR updated your department assignment.', action_view: 'profile', priority: 'normal', is_read: true, created_at: new Date(NOW - 86400e3).toISOString() }
];

function fakeJwt() {
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  return `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: '00000000-0000-0000-0000-000000000001', exp: Math.floor(NOW / 1000) + 3600, role: 'authenticated' })}.sig`;
}
const SESSION = {
  access_token: fakeJwt(), refresh_token: 'synthetic', token_type: 'bearer', expires_in: 3600,
  expires_at: Math.floor(NOW / 1000) + 3600,
  user: { id: '00000000-0000-0000-0000-000000000001', email: 'founder@example.org', aud: 'authenticated', role: 'authenticated', app_metadata: { provider: 'google' }, user_metadata: {} }
};

async function mockBackend(page, { member = true } = {}) {
  await page.route('https://uicheckmock.supabase.co/**', async (route) => {
    const url = new URL(route.request().url());
    const json = (body, headers = {}) => route.fulfill({ status: 200, contentType: 'application/json', headers, body: JSON.stringify(body) });
    if (url.pathname.endsWith('/rpc/claim_invitation')) return json({ ok: true, linked: false });
    if (url.pathname.endsWith('/rpc/my_profile')) return json(member ? PROFILE : { ok: false, code: 'NOT_PROVISIONED' });
    if (url.pathname.endsWith('/rpc/mark_notification_read')) return json({ ok: true, updated: 1 });
    if (url.pathname.endsWith('/rpc/mark_all_notifications_read')) return json({ ok: true, updated: 2 });
    if (url.pathname.endsWith('/rest/v1/departments')) return json(DEPARTMENTS);
    if (url.pathname.endsWith('/rest/v1/notifications')) {
      if (route.request().method() === 'HEAD') return route.fulfill({ status: 200, headers: { 'content-range': '*/2' } });
      return json(NOTIFICATIONS, { 'content-range': `0-${NOTIFICATIONS.length - 1}/*` });
    }
    return json({});
  });
}

// --- measurements (run inside the page) -----------------------------------
const measure = () => {
  const parse = (c) => { const m = c.match(/rgba?\(([^)]+)\)/); if (!m) return null; const p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number); return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 }; };
  const lum = (c) => { const f = (x) => { x /= 255; return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4); }; return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b); };
  const bgOf = (el) => { const layers = []; let e = el; while (e) { const cs = getComputedStyle(e); const c = parse(cs.backgroundColor); if (cs.backgroundImage && cs.backgroundImage.includes('gradient')) { const g = cs.backgroundImage.match(/rgba?\([^)]+\)/); if (g) { layers.push(parse(g[0])); break; } } if (c && c.a > 0) { layers.push(c); if (c.a >= 1) break; } e = e.parentElement; } let base = { r: 7, g: 23, b: 33 }; for (let i = layers.length - 1; i >= 0; i--) { const l = layers[i]; base = { r: l.r * l.a + base.r * (1 - l.a), g: l.g * l.a + base.g * (1 - l.a), b: l.b * l.a + base.b * (1 - l.a) }; } return base; };
  const hidden = (el) => el.closest('.visually-hidden') || el.closest('[aria-hidden="true"]');
  const textEls = [...document.querySelectorAll('body *')].filter((e) => !hidden(e) && e.getBoundingClientRect().width > 0 && [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim().length > 0));
  const problems = [];
  let minFont = 99;
  textEls.forEach((e) => {
    const cs = getComputedStyle(e); const size = parseFloat(cs.fontSize); minFont = Math.min(minFont, size);
    const label = e.textContent.trim().slice(0, 40);
    if (size < 12) problems.push(`text ${size}px: "${label}"`);
    const fg = parse(cs.color); const bg = bgOf(e);
    const f = { r: fg.r * fg.a + bg.r * (1 - fg.a), g: fg.g * fg.a + bg.g * (1 - fg.a), b: fg.b * fg.a + bg.b * (1 - fg.a) };
    const ratio = (Math.max(lum(f), lum(bg)) + 0.05) / (Math.min(lum(f), lum(bg)) + 0.05);
    const large = size >= 24 || (size >= 18.66 && parseInt(cs.fontWeight, 10) >= 700);
    if (ratio < (large ? 3 : 4.5)) problems.push(`contrast ${ratio.toFixed(2)}: "${label}"`);
  });
  document.querySelectorAll('.btn, .nav-link').forEach((e) => {
    const r = e.getBoundingClientRect(); if (r.width > 0 && r.height < 43.5) problems.push(`target ${Math.round(r.height)}px: "${e.textContent.trim().slice(0, 30)}"`);
  });
  if (document.documentElement.scrollWidth > window.innerWidth + 1) problems.push('horizontal overflow');
  return { problems, textCount: textEls.length, minFont };
};

// --- scenarios --------------------------------------------------------------
const scenarios = [
  { name: 'sign-in', path: '/', session: false },
  { name: 'not-member', path: '/', session: true, member: false },
  { name: 'home', path: '/', session: true },
  { name: 'inbox', path: '/inbox', session: true },
  { name: 'profile', path: '/profile', session: true },
  { name: 'not-found', path: '/does-not-exist', session: true }
];
const viewports = [{ w: 1440, h: 900 }, { w: 390, h: 844 }];

await mkdir(OUT, { recursive: true });
const browser = await chromium.launch();
let failures = 0;
for (const vp of viewports) {
  for (const s of scenarios) {
    const context = await browser.newContext({ viewport: { width: vp.w, height: vp.h } });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await mockBackend(page, { member: s.member !== false });
    if (s.session) {
      await page.addInitScript((session) => localStorage.setItem('sb-uicheckmock-auth-token', JSON.stringify(session)), SESSION);
    }
    await page.goto(BASE + s.path);
    await page.waitForTimeout(700);
    const result = await page.evaluate(measure);
    if (s.session && s.member !== false) {
      await page.keyboard.press('Tab');
      const first = await page.evaluate(() => document.activeElement?.textContent?.trim());
      if (first !== 'Skip to main content') result.problems.push(`first Tab focus is "${first}", expected the skip link`);
    }
    result.problems.push(...errors.map((e) => `JS error: ${e}`));
    await page.screenshot({ path: join(OUT, `${s.name}-${vp.w}.png`), fullPage: true });
    const ok = result.problems.length === 0;
    if (!ok) failures += 1;
    console.log(`${ok ? 'PASS' : 'FAIL'} ${s.name} @${vp.w}px  (${result.textCount} text elements, smallest ${result.minFont}px)`);
    result.problems.slice(0, 8).forEach((p) => console.log(`     - ${p}`));
    await context.close();
  }
}
await browser.close();
server.close();
console.log(failures ? `\n${failures} screen(s) failed. Screenshots in ui-check-output/` : '\nALL UI CHECKS PASSED. Screenshots in ui-check-output/');
process.exit(failures ? 1 : 0);
