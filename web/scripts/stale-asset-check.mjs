/* Right after a deploy the edge can answer a new file with index.html, marked "keep for a year".
   Opens each side with one startup file poisoned like that and checks the page repairs itself.
   Run after building dist-uicheck: node scripts/stale-asset-check.mjs */
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, resolve } from 'node:path';
import { chromium } from 'playwright';

const DIST = resolve(process.env.DIST ?? 'dist-uicheck');
const TYPES = { '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };
const html = await readFile(join(DIST, 'index.html'), 'utf8');
const main = html.match(/type="module"[^>]*src="([^"]+)"/)[1];
const list = (side) => html.match(new RegExp(`data-${side}="([^"]*)"`))[1].split(' ').filter((f) => f.endsWith('.js'));
// Never the real server. No request interception: Playwright turns the browser cache off with it.
const browser = await chromium.launch({ args: ['--host-resolver-rules=MAP *.supabase.co 127.0.0.1:9'] });
let failed = 0;

async function check(side, bad) {
  // Two bad answers: the first visit's, and the first try at repairing it.
  let left = bad ? 2 : 0;
  const server = createServer(async (req, res) => {
    const path = new URL(req.url, 'http://x').pathname;
    const headers = { 'cache-control': path.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache' };
    const page = () => res.writeHead(200, { ...headers, 'content-type': 'text/html' }).end(html);
    if (path === bad && left-- > 0) return page();
    if (!extname(path)) return page();
    try { const body = await readFile(join(DIST, path)); res.writeHead(200, { ...headers, 'content-type': TYPES[extname(path)] ?? 'text/plain' }).end(body); } catch { page(); }
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const context = await browser.newContext({ serviceWorkers: 'block' });
  const page = await context.newPage();
  await page.goto(`http://${side}.localhost:${server.address().port}/`);
  const opened = await page.waitForFunction(() => !document.querySelector('.boot'), null, { timeout: 20000 }).then(() => true, () => false);
  const met = !bad || left < 1;
  if (!opened || !met) failed++;
  console.log(`${opened && met ? 'PASS' : 'FAIL'} ${side} ${bad ? `recovers from a bad ${bad}` : 'opens'}`);
  await context.close(); server.close();
}

const jobs = ['volunteer', 'portal'].flatMap((side) => [null, ...new Set([main, ...list(side)])].map((bad) => [side, bad]));
await Promise.all([0, 1, 2, 3].map(async () => { for (let j; (j = jobs.shift());) await check(...j); }));
await browser.close();
process.exit(failed ? 1 : 0);
