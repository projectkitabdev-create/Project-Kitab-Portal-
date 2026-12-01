// Local preview server for web/ (no dependencies). Applies the headers from web/_headers
// so the Content-Security-Policy is tested locally too.
// Usage: node scripts/serve-web.mjs [port]   → http://localhost:8788
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { join, normalize, extname, dirname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', 'web');
const port = Number(process.argv[2] || process.env.PORT || 8788);
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8' };

// Parse the "/*" block of web/_headers.
const headers = {};
for (const line of (await readFile(join(root, '_headers'), 'utf8')).split(/\r?\n/)) {
  const m = line.match(/^\s+([A-Za-z-]+):\s*(.+)$/);
  if (m) headers[m[1]] = m[2];
}

const smokeRoot = join(dirname(fileURLToPath(import.meta.url)), '..', 'tests', 'ui');

createServer(async (req, res) => {
  let path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  // Local-only smoke page: the real index.html with supabase-js swapped for tests/ui/fake-supabase.js.
  if (path === '/__smoke/' || path === '/__smoke/index.html') {
    const html = (await readFile(join(root, 'index.html'), 'utf8'))
      .replace(/<script src="vendor\/[^"]+"><\/script>/, '<script src="/__smoke/fake-supabase.js"></script>')
      .replace(/(href|src)="(?!\/|https?:)([^"]+)"/g, '$1="/$2"');
    res.writeHead(200, { ...headers, 'Content-Type': types['.html'] }).end(html);
    return;
  }
  if (path === '/__smoke/fake-supabase.js') {
    res.writeHead(200, { ...headers, 'Content-Type': types['.js'] }).end(await readFile(join(smokeRoot, 'fake-supabase.js')));
    return;
  }
  if (path.endsWith('/')) path += 'index.html';
  const file = normalize(join(root, path));
  if (!file.startsWith(root + sep) || path.includes('/_headers')) { res.writeHead(404).end(); return; }
  try {
    const body = await readFile(file);
    res.writeHead(200, { ...headers, 'Content-Type': types[extname(file)] || 'application/octet-stream' });
    res.end(body);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain' }).end('Not found');
  }
}).listen(port, () => console.log(`Serving web/ on http://localhost:${port}`));
