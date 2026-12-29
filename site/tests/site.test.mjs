/* Builds the site against a made-up database and checks what each address answers. */
import test, { before } from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import path from 'node:path'; import { execFileSync } from 'node:child_process'; import { fileURLToPath } from 'node:url';
import { DB, FULL, HOSTILE, MANY, PHOTO, TEAM, cache, database } from './fixture.mjs';
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), dist = f => fs.readFileSync(path.join(ROOT, 'dist', f), 'utf8'), ENV = { ...process.env, VITE_SUPABASE_URL: DB, VITE_SUPABASE_ANON_KEY: 'public-test-key' };
let run, st, kept; const get = async (p, o) => { const r = await run(new Request('https://projectkitab.org' + p, o)); return { r, t: await r.text() }; };
before(async () => { execFileSync(process.execPath, ['build.mjs'], { cwd: ROOT, env: ENV }); kept = cache(); st = database({ asked: [], down: false, list: [FULL], pages: { 'sample-blog': FULL, hostile: HOSTILE }, photo: 'webp' }); run = await (await import('../scripts/serve.mjs')).site(); });
const forget = () => { kept.clear(); st.down = false; st.list = [FULL]; st.team = TEAM; st.asked.length = 0; };

test('every page has its own address, title and content', async () => {
  const seen = new Set(); for (const p of ['/', '/who-we-are', '/gallery', '/get-involved', '/donate', '/initiatives/kitab-cup', '/initiatives/har-haath-mein-kitab', '/initiatives/nsids', '/initiatives/summer-program', '/blog/why-play-is-not-a-waste-of-time', '/blog/when-language-becomes-a-barrier-to-learning', '/blog', '/team']) {
    const { r, t } = await get(p); assert.equal(r.status, 200, p); const title = t.match(/<title>(.*?)</)[1]; assert.ok(!seen.has(title), title); seen.add(title); assert.equal((t.match(/<h1/g) || []).length, 1, p); assert.ok(t.includes(`rel="canonical" href="https://projectkitab.org${p}"`), p); assert.ok(!/undefined|\[object|\$\{/.test(t), p); assert.match(r.headers.get('content-security-policy'), /script-src 'self' 'sha256-/); }
});
test('every link and picture on every page leads somewhere', async () => {
  const pages = ['/'], done = new Set(); while (pages.length) { const p = pages.pop(); if (done.has(p)) continue; done.add(p); const { r, t } = await get(p); assert.equal(r.status, 200, p); if (!/html/.test(r.headers.get('content-type'))) continue;
    for (const [, u] of t.matchAll(/(?:href|src)="(\/[^"]*)"/g)) { const [q, h] = u.split('#'); if (h) assert.ok((await get(q)).t.includes(`id="${h}"`), u); if (q.startsWith('/')) pages.push(q); } } for (const p of ['/', '/who-we-are', '/gallery', '/get-involved', '/donate', '/team', '/initiatives/nsids', '/initiatives/summer-program', '/blog/sample-blog']) assert.ok(done.has(p), p + ' is linked from somewhere');
});
test('old addresses still work', async () => { for (const [a, b] of [['/what-we-do', '/who-we-are'], ['/initiatives', '/#initiatives'], ['/initiatives/kitab-cup-season-2', '/initiatives/kitab-cup']]) { const { r } = await get(a); assert.equal(r.status, 301); assert.equal(r.headers.get('location'), b); } });
test('a portal blog appears in the list, first, and once', async () => { forget(); st.list = [FULL, { ...FULL, address: 'why-play-is-not-a-waste-of-time', title: 'Copy' }]; const { t } = await get('/blog'); assert.ok(t.indexOf(FULL.title) < t.indexOf('Why play is not')); assert.ok(!t.includes('Copy')); assert.ok((await get('/blog/_latest')).t.startsWith('<a href="/blog/sample-blog">')); });
test('a portal blog shows everything a writer can add', async () => {
  forget(); const { r, t } = await get('/blog/sample-blog'); assert.equal(r.status, 200);
  for (const x of ['<h2>Start with one moment</h2>', '<h3>Three things help</h3>', '<blockquote>One clear', '<ul><li>Short paragraphs.</li><li><em>Clear headings.</em></li></ul><ol><li>Write.</li><li>Send', '<strong>Then say', 'href="https://example.org/a?b=1&#38;c=2"', 'By Asha Sample', '29 December 2026', '2 min read', `/blog/photo/${PHOTO}" alt="A sample photo"`, '"@type":"BlogPosting"', `og:image" content="https://projectkitab.org/blog/photo/${PHOTO}"`]) assert.ok(t.includes(x), x);
});
test('nothing a writer types runs as code', async () => { forget(); st.list = [HOSTILE]; for (const p of ['/blog/hostile', '/blog', '/blog/_latest']) { const { t } = await get(p); assert.ok(!/<img src=x|<script>alert|javascript:|secret/.test(t), p); } });
test('unknown, unpublished and malformed blogs are not found', async () => { forget(); for (const p of ['/blog/no-such-blog', '/blog/A%20B', '/blog/..%2f..%2fx', '/blog/%E0%A4%A', '/blog/photo/BLG-X/../../other.webp', '/blog/photo/other/' + PHOTO, '/nothing-here']) assert.equal((await get(p)).r.status, 404, p); });
test('only a well-formed photo address reaches the storage', async () => { forget(); assert.equal((await get('/blog/photo/' + PHOTO)).t, 'webp'); st.asked.length = 0; await get('/blog/photo/BLG-A/../secret.webp'); await get('/blog/photo/x'); assert.deepEqual(st.asked, []); });
test('answers are kept, and used while the database is down', async () => {
  forget(); await get('/blog/sample-blog'); const n = st.asked.length; await get('/blog/sample-blog'); assert.equal(st.asked.length, n);
  st.down = true; const real = Date.now; try { Date.now = () => real() + 4e5; const { r, t } = await get('/blog/sample-blog'); assert.equal(r.status, 200); assert.ok(t.includes(FULL.title)); const l = await get('/blog'); assert.equal(l.r.headers.get('x-blogs'), 'kept'); assert.ok(l.t.includes(FULL.title)); } finally { Date.now = real; }
});
test('with nothing kept, the list has the older stories and a blog says to try again', async () => { forget(); st.down = true; const l = await get('/blog'); assert.equal(l.r.status, 200); assert.ok(l.t.includes('Why play is not')); const b = await get('/blog/sample-blog'); assert.equal(b.r.status, 503); assert.equal(b.r.headers.get('cache-control'), 'no-store'); });
test('a blog taken down stops showing after five minutes', async () => { forget(); await get('/blog/sample-blog'); const was = st.pages['sample-blog'], real = Date.now; try { st.pages['sample-blog'] = null; st.list = []; Date.now = () => real() + 301e3; assert.equal((await get('/blog/sample-blog')).r.status, 404); assert.ok(!(await get('/blog')).t.includes(FULL.title)); } finally { Date.now = real; st.pages['sample-blog'] = was; } });
test('older blogs are folded away but in the page', async () => { forget(); st.list = MANY; const { t } = await get('/blog'); assert.equal((t.match(/<li><a href="\/blog\//g) || []).length, 31); assert.ok(t.indexOf('Show older blogs') < t.indexOf('Made-up blog number 1<')); });
test('the team page shows who the portal says, and never a member number', async () => {
  forget(); const { r, t } = await get('/team'); assert.equal(r.status, 200); assert.ok(t.indexOf('>Asha Sample</h4><p>Chair</p>') < t.indexOf('>Ravi</h4><p>Treasurer &#38; Secretary</p>')); assert.equal((t.match(/<li class="w\d" style/g) || []).length, 5);
  assert.ok(!/M-TEST|Nophoto|Wrongpath|secret|<img src=x|<script>alert/.test(t)); assert.ok(!/style="[^"]*(NaN|Infinity|\}|&)/.test(t));
  const [, url] = t.match(/src="(\/team\/photo\/TS-000000000001-[0-9a-f]{8})"/), pic = await get(url); assert.equal(pic.t, 'face'); assert.equal(pic.r.headers.get('content-type'), 'image/jpeg');
  st.asked.length = 0; for (const u of ['/team/photo/TS-000000000001-00000000', '/team/photo/TS-000000000006-00000000', '/team/photo/M-TEST-1/11111111-2222-4333-8444-555555555551.jpg', '/team/photo/../x', '/team/x']) assert.equal((await get(u)).r.status, 404, u); assert.ok(!st.asked.some(u => /storage/.test(u)));
});
test('the team stands by department, and the last shelf always has room for a volunteer', async () => {
  const say = async titles => { forget(); st.team = titles.map((x, i) => ({ ...TEAM[0], id: 'TS-0000000001' + String(i).padStart(2, '0'), name: 'Person ' + i, title: x })); return (await get('/team')).t; }, heads = t => [...t.matchAll(/<div class="dept[^>]*><h3>([^<]*)/g)].map(m => m[1]), all = n => Array.from({ length: n }, (_, i) => `Manager of Dept ${i % 7}`);
  const t = await say(['Founder', 'Trustee', 'Creative Director', 'Campaigns Manager', 'Director of Design', 'Manager of Design', 'Co-Manager of Teaching Division', 'Cook']);
  assert.deepEqual(heads(t), ['Executive Council', 'Campaigns', 'Design', 'Teaching', 'More of the team', 'You, next']); assert.ok(t.includes('<p>Co-Manager</p>') && t.includes('<p>Creative Director</p>'));
  for (let n = 1; n < 40; n++) { const t = await say(all(n)); assert.equal((t.match(/class="plate"/g) || []).length, n); assert.equal(heads(t).at(-1), 'You, next'); for (const row of t.split('<div class="row">').slice(1)) assert.equal([...row.matchAll(/--s:(\d)/g)].reduce((s, m) => s + +m[1], 0), 4, n + ' people'); }
});
test('someone taken off the team is gone after five minutes, photo too', async () => {
  forget(); const url = (await get('/team')).t.match(/\/team\/photo\/TS-000000000001-[0-9a-f]{8}/)[0], real = Date.now; try { st.team = TEAM.slice(1); Date.now = () => real() + 301e3; assert.ok(!(await get('/team')).t.includes('>Asha Sample</h4>')); assert.equal((await get(url)).r.status, 404); } finally { Date.now = real; }
});
test('the team page explains itself with nobody to show, or no database', async () => { forget(); st.team = []; const a = await get('/team'); assert.equal(a.r.status, 200); assert.ok(a.t.includes('on their way')); forget(); st.down = true; const b = await get('/team'); assert.equal(b.r.status, 503); assert.equal(b.r.headers.get('cache-control'), 'no-store'); assert.ok(b.t.includes('try again')); });
test('photographs come in small sizes, and the 3D is not asked for by the page itself', () => { const t = dist('index.html'); assert.ok(/<img [^>]*loading="lazy"/.test(t)); assert.ok(!/modulepreload|scene-|shaper/.test(t)); if (fs.existsSync(path.join(ROOT, 'private/photos'))) assert.match(t, / 400w, [^"]* 800w/); });
test('the sitemap lists pages and blogs', async () => { forget(); const { r, t } = await get('/sitemap.xml'); assert.match(r.headers.get('content-type'), /xml/); for (const p of ['/donate', '/team', '/blog', '/blog/sample-blog', '/initiatives/nsids']) assert.ok(t.includes(`<loc>https://projectkitab.org${p}</loc>`), p); });
test('it only answers reads', async () => { assert.equal((await get('/blog', { method: 'POST' })).r.status, 405); const h = await get('/blog', { method: 'HEAD' }); assert.equal(h.r.status, 200); assert.equal(h.t, ''); assert.equal((await get('/blog/')).r.headers.get('location'), '/blog'); });
test('it is hidden from search engines until launch, and the key stays on the server', async () => { assert.match(dist('robots.txt'), /Disallow: \/\n/); assert.match((await get('/')).r.headers.get('x-robots-tag'), /noindex/); for (const f of fs.readdirSync(path.join(ROOT, 'dist/assets')).filter(f => /js|css/.test(f))) assert.ok(!dist('assets/' + f).includes('public-test-key'), f); assert.ok(!dist('index.html').includes('public-test-key')); });
test('a private test copy opens only from its link', async () => {
  const file = path.join(ROOT, 'private/test-key.txt'), had = fs.existsSync(file); execFileSync(process.execPath, ['build.mjs', '--private'], { cwd: ROOT, env: ENV }); const key = fs.readFileSync(file, 'utf8').trim(), go = await (await import('../scripts/serve.mjs')).site(), ask = (p, h) => go(new Request('https://test.example' + p, { headers: h }));
  const pic = '/assets/' + fs.readdirSync(path.join(ROOT, 'dist/assets')).find(f => /webp$/.test(f));
  try { for (const p of ['/', '/gallery', '/blog', '/robots.txt', '/sitemap.xml', pic, '/?key=wrong', '/?key=']) assert.equal((await ask(p)).status, 403, p); assert.equal((await ask('/', { cookie: 'kitab-test=wrong' })).status, 403);
    const r = await ask('/gallery?key=' + key); assert.equal(r.status, 302); assert.equal(r.headers.get('location'), '/gallery'); const c = r.headers.get('set-cookie'); assert.match(c, /HttpOnly; Secure; SameSite=Lax/); for (const p of ['/', '/gallery', '/blog', pic]) { const o = await ask(p, { cookie: c.split(';')[0] }); assert.equal(o.status, 200, p); assert.match(o.headers.get('cache-control'), /^private/); }
    for (const f of ['_worker.js', 'index.html']) assert.ok(!dist(f).includes(key), f);
  } finally { if (!had) fs.rmSync(file); }
});
test('a secret key stops the build, and a release needs every private file', () => {
  const fails = (args, env) => { try { execFileSync(process.execPath, ['build.mjs', ...args], { cwd: ROOT, env, stdio: 'pipe' }); return false; } catch (e) { return String(e.stderr); } };
  assert.match(fails([], { ...ENV, VITE_SUPABASE_ANON_KEY: 'sb_secret_x' }), /not the public key/); assert.match(fails(['--live'], ENV), /needs --release/);
});
