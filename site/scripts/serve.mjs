/* Serves dist/ the way Cloudflare Pages does: built files, clean addresses, redirects, and _worker.js for the blog.
   Used by `npm run dev` and by the checks. `db` can stand in for the portal's database. */
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import { pathToFileURL, fileURLToPath } from 'node:url';
const DIST = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist'), TYPE = { html: 'text/html; charset=utf-8', css: 'text/css', js: 'text/javascript', webp: 'image/webp', png: 'image/png', wav: 'audio/wav', svg: 'image/svg+xml', woff2: 'font/woff2', txt: 'text/plain' };
export async function site() {
  const { default: worker } = await import(pathToFileURL(path.join(DIST, '_worker.js')) + '?' + Date.now()), routes = JSON.parse(fs.readFileSync(path.join(DIST, '_routes.json')));
  const moved = new Map(fs.readFileSync(path.join(DIST, '_redirects'), 'utf8').trim().split('\n').map(l => l.split(' '))), all = Object.fromEntries(fs.readFileSync(path.join(DIST, '_headers'), 'utf8').split('\n\n')[0].split('\n').slice(1).map(l => { const i = l.indexOf(': '); return [l.slice(2, i), l.slice(i + 2)]; }));
  const file = p => { const f = path.join(DIST, p); return f.startsWith(DIST) && !/[\\/]_/.test(f.slice(DIST.length)) && fs.existsSync(f) && fs.statSync(f).isFile() ? f : null; };
  const assets = { async fetch(r) { const p = decodeURIComponent(new URL(r.url).pathname); if (moved.has(p)) return new Response(null, { status: 301, headers: { location: moved.get(p) } }); const f = file(p === '/' ? 'index.html' : p) || file(p + '.html'); return new Response(fs.readFileSync(f || path.join(DIST, '404.html')), { status: f ? 200 : 404, headers: { ...all, 'content-type': TYPE[(f || '.html').split('.').pop()] || 'application/octet-stream' } }); } };
  const hit = (rule, p) => rule.endsWith('*') ? p.startsWith(rule.slice(0, -1)) : p === rule;
  return async r => { const p = new URL(r.url).pathname; return routes.include.some(x => hit(x, p)) && !routes.exclude.some(x => hit(x, p)) ? worker.fetch(r, { ASSETS: assets }, { waitUntil() { } }) : assets.fetch(r); };
}
export async function serve(port = 4180) {
  const run = await site(); const s = http.createServer(async (q, a) => { try { const r = await run(new Request('http://localhost:' + port + q.url, { method: q.method, headers: q.headers })); a.writeHead(r.status, Object.fromEntries(r.headers)); a.end(q.method === 'HEAD' ? undefined : Buffer.from(await r.arrayBuffer())); } catch (e) { a.writeHead(500); a.end(String(e)); } });
  await new Promise(r => s.listen(port, r)); return s;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) { await serve(+process.env.PORT || 4180); console.log('http://localhost:' + (process.env.PORT || 4180)); }
