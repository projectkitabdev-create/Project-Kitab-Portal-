// One-off owner script: turns on push notifications for the live project.
//
//   node supabase/scripts/push_setup.mjs --site https://<the portal's address>
//
// From the repository root, after `npx.cmd supabase link`. It never prints a secret.
//  1. Makes a VAPID key pair (for signing pushes) and a random shared secret.
//  2. Stores VAPID_KEYS, PUSH_SHARED_SECRET and PUSH_CONTACT as Edge Function secrets with
//     `npx.cmd supabase secrets set --env-file <temp file>`, then deletes the temp file.
//  3. Writes the Vault script (function URL + shared secret) to a temp .sql file for you to
//     run once in Supabase → SQL Editor, then delete.
//  4. Puts the PUBLIC key in web/.env.local as VITE_VAPID_PUBLIC_KEY (safe: browsers need it).
//
// Running it again makes NEW keys: every device then has to turn notifications on again.
// It refuses unless you add --rotate.

import { webcrypto, randomBytes } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const args = process.argv.slice(2);
const site = args[args.indexOf('--site') + 1];
const rotate = args.includes('--rotate');
if (!args.includes('--site') || !/^https:\/\/[^\s/]+\/?$/.test(site ?? '')) {
  console.error('Give the portal address: node supabase/scripts/push_setup.mjs --site https://<portal address>');
  process.exit(1);
}

const envPath = join('web', '.env.local');
if (!existsSync(envPath)) { console.error('web/.env.local is missing. Run this from the repository root.'); process.exit(1); }
let env = readFileSync(envPath, 'utf8');
const supabaseUrl = env.match(/^VITE_SUPABASE_URL=(https:\/\/[a-z0-9]+\.supabase\.co)\s*$/m)?.[1];
if (!supabaseUrl) { console.error('VITE_SUPABASE_URL in web/.env.local is not a Supabase project address.'); process.exit(1); }
if (/^VITE_VAPID_PUBLIC_KEY=/m.test(env) && !rotate) {
  console.error('Push keys already exist. Add --rotate to replace them (every device must turn notifications on again).');
  process.exit(1);
}

const b64url = (buf) => Buffer.from(buf).toString('base64url');
const subtle = webcrypto.subtle;
const pair = await subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
const vapid = { publicKey: await subtle.exportKey('jwk', pair.publicKey), privateKey: await subtle.exportKey('jwk', pair.privateKey) };
const publicRaw = b64url(await subtle.exportKey('raw', pair.publicKey));
const sharedSecret = b64url(randomBytes(32));

// 2. Edge Function secrets, through a temp file that is removed straight after.
const secretsFile = join(tmpdir(), `kitab-push-secrets-${process.pid}.env`);
writeFileSync(secretsFile, `VAPID_KEYS='${JSON.stringify(vapid)}'\nPUSH_SHARED_SECRET=${sharedSecret}\nPUSH_CONTACT=${site.replace(/\/$/, '')}\n`, { mode: 0o600 });
try {
  execFileSync(process.platform === 'win32' ? 'npx.cmd' : 'npx', ['supabase', 'secrets', 'set', '--yes', '--env-file', process.platform === 'win32' ? `"${secretsFile}"` : secretsFile],
    { stdio: ['ignore', 'ignore', 'inherit'], shell: process.platform === 'win32' });
} finally {
  rmSync(secretsFile, { force: true });
}
console.log('1/3 Edge Function secrets saved (VAPID_KEYS, PUSH_SHARED_SECRET, PUSH_CONTACT).');

// 3. Vault script.
const sql = (s) => `'${s.replace(/'/g, "''")}'`;
const vaultFile = join(tmpdir(), 'kitab-push-vault.sql');
writeFileSync(vaultFile, `-- Run once in Supabase -> SQL Editor, then delete this file. Contains a secret.
do $$
declare v_id uuid;
begin
  select id into v_id from vault.secrets where name = 'push_function_url';
  if v_id is null then perform vault.create_secret(${sql(`${supabaseUrl}/functions/v1/send-push`)}, 'push_function_url');
  else perform vault.update_secret(v_id, ${sql(`${supabaseUrl}/functions/v1/send-push`)}); end if;
  select id into v_id from vault.secrets where name = 'push_shared_secret';
  if v_id is null then perform vault.create_secret(${sql(sharedSecret)}, 'push_shared_secret');
  else perform vault.update_secret(v_id, ${sql(sharedSecret)}); end if;
end $$;
select name from vault.secrets where name in ('push_function_url', 'push_shared_secret') order by name;
`, { mode: 0o600 });
console.log(`2/3 Vault script written to ${vaultFile}`);

// 4. Public key for the website build.
env = /^VITE_VAPID_PUBLIC_KEY=/m.test(env)
  ? env.replace(/^VITE_VAPID_PUBLIC_KEY=.*$/m, `VITE_VAPID_PUBLIC_KEY=${publicRaw}`)
  : `${env.replace(/\s*$/, '')}\nVITE_VAPID_PUBLIC_KEY=${publicRaw}\n`;
writeFileSync(envPath, env);
console.log('3/3 web/.env.local now has VITE_VAPID_PUBLIC_KEY (public). Rebuild and deploy the site to use it.');
