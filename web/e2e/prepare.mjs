// Prepares the LOCAL Supabase stack for the end-to-end tests. Never points at the live project:
// it reads the address and keys from `npx supabase status` (the Docker stack on 127.0.0.1) and
// refuses to go on if that address is not local.
//   1. creates (or resets the password of) the five synthetic persona accounts through the local
//      Auth admin API;
//   2. loads tests/e2e/fixture.sql into the local database (once; skipped when already loaded);
//   3. writes web/.env.e2e (the local API address and public key for `vite build --mode e2e`) and
//      web/e2e/.state.json (address, public key and the throwaway password, for the specs).
// Both written files are git-ignored. Run from web/: `npm run e2e:prepare`.
import { execSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PERSONAS } from './personas.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const WEB = resolve(HERE, '..');
const ROOT = resolve(WEB, '..');
// supabase/config.jsonc sets project_id, so the database container always has this name.
const DB_CONTAINER = 'supabase_db_kitab-portal-local';

function fail(message) { console.error(`e2e prepare: ${message}`); process.exit(1); }

// --- 1. local stack address and keys ------------------------------------------------------
let statusText;
try {
  statusText = execSync('npx supabase status -o env --agent no', { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
} catch (e) {
  fail(`the local Supabase stack is not running. Start it with: npx supabase start\n${e.stderr ?? e.message}`);
}
const status = {};
for (const line of statusText.split(/\r?\n/)) {
  const m = line.match(/^([A-Z0-9_]+)=(?:"(.*)"|(.*))$/);
  if (m) status[m[1]] = m[2] ?? m[3];
}
const apiUrl = status.API_URL;
const anonKey = status.ANON_KEY || status.PUBLISHABLE_KEY;
const serviceKey = status.SERVICE_ROLE_KEY || status.SECRET_KEY;
if (!apiUrl || !anonKey || !serviceKey) fail(`could not read API_URL and the keys from supabase status (got: ${Object.keys(status).join(', ') || 'nothing'})`);
if (!/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(apiUrl)) fail(`refusing to run against a non-local API (${apiUrl})`);

// --- 2. persona accounts (local Auth admin API) -------------------------------------------
const password = process.env.E2E_PASSWORD || `e2e-${randomBytes(18).toString('base64url')}`;
const admin = async (path, init = {}) => {
  const res = await fetch(`${apiUrl}/auth/v1/admin${path}`, {
    ...init,
    headers: { apikey: serviceKey, authorization: `Bearer ${serviceKey}`, 'content-type': 'application/json', ...(init.headers ?? {}) }
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) fail(`Auth admin ${init.method ?? 'GET'} ${path} failed (${res.status}): ${JSON.stringify(body)}`);
  return body;
};
const existing = (await admin('/users?page=1&per_page=200')).users ?? [];
for (const p of Object.values(PERSONAS)) {
  const found = existing.find((u) => u.email?.toLowerCase() === p.email);
  if (found) await admin(`/users/${found.id}`, { method: 'PUT', body: JSON.stringify({ password }) });
  else await admin('/users', { method: 'POST', body: JSON.stringify({ email: p.email, password, email_confirm: true }) });
}
console.log(`e2e prepare: ${Object.keys(PERSONAS).length} persona accounts ready`);

// --- 3. fixture (through psql inside the database container) ------------------------------
// The container's own psql, so nothing extra is needed on the machine. It connects over TCP with
// the local stack's database password (from DB_URL), passed by environment, not on the command line.
const dbPassword = status.DB_URL ? decodeURIComponent(new URL(status.DB_URL).password) : 'postgres';
const psql = (args, input) => execSync(
  `docker exec -i -e PGPASSWORD ${DB_CONTAINER} psql -h 127.0.0.1 -p 5432 -U postgres -d postgres -v ON_ERROR_STOP=1 -X -q ${args}`,
  { cwd: ROOT, encoding: 'utf8', input, stdio: ['pipe', 'pipe', 'inherit'], env: { ...process.env, PGPASSWORD: dbPassword } });
const loaded = psql(`-tA -c "select count(*) from public.members where member_id = 'PK-E2E-VOL'"`).trim() === '1';
if (loaded) console.log('e2e prepare: fixture already loaded (run `npx supabase db reset` first for a clean database)');
else {
  psql('', readFileSync(resolve(ROOT, 'tests/e2e/fixture.sql'), 'utf8'));
  console.log('e2e prepare: fixture loaded');
}

// --- 4. settings for the build and the specs ----------------------------------------------
writeFileSync(resolve(WEB, '.env.e2e'),
  `# Written by e2e/prepare.mjs for the LOCAL Supabase stack only. Git-ignored; never commit.\nVITE_SUPABASE_URL=${apiUrl}\nVITE_SUPABASE_ANON_KEY=${anonKey}\n`);
writeFileSync(resolve(HERE, '.state.json'), JSON.stringify({ apiUrl, anonKey, password }, null, 2));
console.log(`e2e prepare: wrote web/.env.e2e and web/e2e/.state.json for ${apiUrl}`);
