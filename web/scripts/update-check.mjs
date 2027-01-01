/* A new version reaching an open portal (src/lib/pwa.ts): it goes in by itself when nothing would be
   lost, waits and says so when something would be, and says afterwards that it happened.
   Run after building dist-uicheck: node scripts/update-check.mjs */
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, resolve } from 'node:path';
import { chromium } from 'playwright';

const DIST = resolve(process.env.DIST ?? 'dist-uicheck');
const SHOTS = process.env.UPDATE_SHOTS;
const TYPES = { '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };
const browser = await chromium.launch({ args: ['--host-resolver-rules=MAP *.supabase.co 127.0.0.1:9'] });
let failed = 0;

const ONLY = process.env.UPDATE_ONLY;
async function scenario(name, run, { width = 1280 } = {}) {
  if (ONLY && !name.includes(ONLY)) return;
  let version = 1;
  const server = createServer(async (req, res) => {
    const path = new URL(req.url, 'http://x').pathname;
    const file = extname(path) ? path : '/index.html';
    try {
      let body = await readFile(join(DIST, file));
      if (path === '/sw.js') body = `${body}\n// version ${version}`;
      res.writeHead(200, { 'cache-control': 'no-cache', 'content-type': TYPES[extname(file)] ?? 'text/html' }).end(body);
    } catch { res.writeHead(404).end(); }
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const context = await browser.newContext({ viewport: { width, height: 844 }, reducedMotion: 'reduce' });
  // No What's new waiting: it would speak instead of the short notice.
  await context.addInitScript(() => {
    if (!location.protocol.startsWith('http')) return;
    localStorage.setItem('pk-news-seen', '9999');
    sessionStorage.setItem('loads', String(Number(sessionStorage.getItem('loads') ?? 0) + 1));   // per tab
  });
  const problems = [];
  const open = async (first = false) => {
    const page = await context.newPage();
    await page.clock.install();
    await page.goto(`http://portal.localhost:${server.address().port}/`);
    await page.waitForFunction(() => !document.querySelector('.boot'));
    await page.evaluate(() => navigator.serviceWorker.ready);
    await page.waitForFunction(() => caches.keys().then((k) => k.some((n) => n.includes('precache'))));
    // A page opened before the first worker is not controlled by it: start from a normal visit.
    if (!first && !(await page.evaluate(() => !!navigator.serviceWorker.controller))) { await page.reload(); await page.waitForFunction(() => !!navigator.serviceWorker.controller && !document.querySelector('.boot')); }
    await page.evaluate(() => { window.sameLoad = true; });
    return page;
  };
  const t = {
    open, problems,
    release: () => { version++; },
    // Asked again until the page answers: on a slow machine it may not be listening yet.
    look: async (page) => {
      for (let i = 0; i < 20; i++) {
        if (await page.evaluate(() => { dispatchEvent(new Event('online')); return !window.sameLoad || !!document.querySelector('.update-note'); }).catch(() => true)) return;
        await page.waitForTimeout(400);
      }
    },
    stays: async (page, why) => { await page.waitForTimeout(1200); if (!(await page.evaluate(() => window.sameLoad).catch(() => false))) problems.push(`reloaded ${why}`); },
    reloads: async (page, why) => { if (!(await page.waitForFunction(() => !window.sameLoad && !document.querySelector('.boot'), null, { timeout: 20000 }).then(() => true, () => false))) problems.push(`did not reload ${why}`); },
    says: async (page, text) => { if (!(await page.locator('.update-slot', { hasText: text }).waitFor({ timeout: 10000 }).then(() => true, () => false))) problems.push(`no “${text}”`); },
    type: (page, value) => page.evaluate((v) => {
      const el = document.querySelector('#draft') ?? document.body.appendChild(Object.assign(document.createElement('textarea'), { id: 'draft' }));
      el.value = v; el.dispatchEvent(new Event('input', { bubbles: true }));
    }, value),
    hide: (page) => page.evaluate(() => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' }); document.dispatchEvent(new Event('visibilitychange')); })
  };
  try { await run(t); } catch (e) { problems.push(String(e)); }
  await context.close(); server.close();
  if (problems.length) failed++;
  console.log(`${problems.length ? 'FAIL' : 'PASS'} ${name}${problems.length ? `: ${problems.join('; ')}` : ''}`);
}

const shot = (page, name) => (SHOTS ? page.waitForTimeout(500).then(() => page.screenshot({ path: `${SHOTS}-${name}.png` })) : undefined);
// Three at a time: each opens real pages, and a busy machine makes them time out.
const jobs = [
  () => scenario('an untouched page updates at once', async (t) => {
    const page = await t.open(); t.release(); await t.look(page); await t.reloads(page, 'an untouched page');
  }),
  () => scenario('a page on screen looks by itself within ten minutes', async (t) => {
    const page = await t.open(); t.release(); await page.clock.runFor(11 * 60_000); await t.reloads(page, 'after ten minutes');
  }),
  () => scenario('a page in use says so, and Update now works', async (t) => {
    const page = await t.open(); await page.keyboard.press('Shift'); t.release(); await t.look(page);
    await t.says(page, 'An update is ready'); await t.stays(page, 'a page in use'); await shot(page, 'ready');
    await page.getByRole('button', { name: 'Update now' }).click(); await t.reloads(page, 'after Update now');
  }),
  // Registering can be slow to answer: the new version is then already installing, or waiting.
  ...['installing', 'waiting'].map((when) => () => scenario(`a version already ${when} as the page opens goes in`, async (t) => {
    const page = await t.open();
    await page.addInitScript((state) => {
      const real = navigator.serviceWorker.register.bind(navigator.serviceWorker);
      navigator.serviceWorker.register = async (...a) => { const reg = await real(...a); void reg.update(); while (!reg[state]) await new Promise((done) => setTimeout(done, 5)); return reg; };
    }, when);
    const loads = () => page.evaluate(() => Number(sessionStorage.getItem('loads'))).catch(() => 0);
    // One load is this reload, and one more is the new version going in. It can be quicker than the test.
    const want = (await loads()) + 2;
    t.release(); await page.reload();
    for (let i = 0; i < 50 && (await loads()) < want; i++) await page.waitForTimeout(300);
    if ((await loads()) < want) t.problems.push('did not reload by itself');
  })),
  () => scenario('a tab from a first visit updates too', async (t) => {
    const page = await t.open(true); t.release(); await t.look(page); await t.reloads(page, 'after a first visit');
  }),
  () => scenario('the phone notice fits', async (t) => {
    const page = await t.open(); await page.keyboard.press('Shift'); t.release(); await t.look(page); await t.says(page, 'An update is ready'); await shot(page, 'ready-phone');
    const wide = await page.evaluate(() => { const r = document.querySelector('.update-note').getBoundingClientRect(); return r.left < 0 || r.right > innerWidth; });
    if (wide) t.problems.push('the notice runs off the screen');
  }, { width: 390 }),
  () => scenario('typed words are safe; the update goes in once they are gone', async (t) => {
    const page = await t.open(); await t.type(page, 'half a message'); t.release(); await t.look(page); await t.says(page, 'An update is ready');
    await page.clock.runFor(5 * 60_000); await t.stays(page, 'over typed words when idle');
    await t.hide(page); await t.stays(page, 'over typed words when hidden');
    await t.type(page, ''); await t.hide(page); await t.reloads(page, 'after the words were sent');
  }),
  () => scenario('an idle page updates after three minutes', async (t) => {
    const page = await t.open(); await page.keyboard.press('Shift'); t.release(); await t.look(page); await t.says(page, 'An update is ready');
    await page.clock.runFor(4 * 60_000); await t.reloads(page, 'when idle');
  }),
  () => scenario('updating one tab leaves typed words in another', async (t) => {
    const a = await t.open(), b = await t.open(); await t.type(b, 'half a form'); await a.keyboard.press('Shift'); t.release(); await t.look(a);
    await t.says(a, 'An update is ready'); await a.getByRole('button', { name: 'Update now' }).click(); await t.reloads(a, 'the first tab');
    await t.stays(b, 'the other tab over typed words'); await t.says(b, 'An update is ready');
    await b.getByRole('button', { name: 'Update now' }).click(); await t.reloads(b, 'the other tab when asked');
  }),
  () => scenario('a new version is announced once', async (t) => {
    const page = await t.open(); if (await page.locator('.update-note').count()) t.problems.push('a first visit was called an update');
    await page.evaluate(() => localStorage.setItem('pk-version', '/assets/older.js')); await page.reload();
    await t.says(page, 'The portal was updated'); await shot(page, 'done');
    await page.reload(); await page.waitForFunction(() => !document.querySelector('.boot')); await page.waitForTimeout(500);
    if (await page.locator('.update-note').count()) t.problems.push('it was announced twice');
  })
];
await Promise.all([0, 1, 2].map(async () => { for (let j; (j = jobs.shift());) await j(); }));
await browser.close();
process.exit(failed ? 1 : 0);
