// Prints what a first visit downloads before anything is clicked: index.html, the scripts and
// styles it links, and the Latin fonts (Atkinson; Newsreader 500 and 600, the worst case). Usage: node scripts/first-load-size.mjs [dist] [portal|volunteer]
import { readFileSync, readdirSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { join } from 'node:path';

const dist = process.argv[2] ?? 'dist';
const side = process.argv[3] ?? 'portal';
const html = readFileSync(join(dist, 'index.html'), 'utf8');
const files = new Set(['index.html', ...[...html.matchAll(/(?:src|href)="\/([^"]+\.(?:js|css|woff2))"/g)].map((m) => m[1]),
  ...(html.match(new RegExp(`data-${side}="([^"]*)"`))?.[1] ?? '').split(' ').filter(Boolean).map((f) => f.slice(1))]);
for (const f of readdirSync(join(dist, 'assets'))) {
  if (side === 'volunteer') { if (/^vol-.*.woff2$/.test(f)) files.add(`assets/${f}`); continue; }
  if (/^(atkinson-hyperlegible-next-latin-wght|newsreader-latin-(500|600))-normal-.*.woff2$/.test(f)) files.add(`assets/${f}`);
}
let total = 0;
for (const f of [...files].sort()) {
  const buf = readFileSync(join(dist, f));
  const size = f.endsWith('.woff2') ? buf.length : gzipSync(buf, { level: 9 }).length;
  total += size;
  console.log(`${(size / 1024).toFixed(1).padStart(7)} KB  ${f}`);
}
console.log(`${(total / 1024).toFixed(1).padStart(7)} KB  total (scripts and styles gzipped; fonts as sent)`);
