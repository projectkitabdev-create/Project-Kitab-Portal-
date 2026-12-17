// node supabase/functions/link-preview/guard.test.mjs  (Node 22.6+ strips the types)
import assert from 'node:assert/strict';
import { isPublicAddress, safeUrl } from './guard.ts';

for (const ip of ['93.184.216.34', '1.1.1.1', '2606:4700:4700::1111']) assert.equal(isPublicAddress(ip), true, ip);
for (const ip of ['127.0.0.1', '10.0.0.1', '172.16.5.5', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '255.255.255.255',
  '::1', '::', 'fd00::1', 'fe80::1', '::ffff:127.0.0.1', '64:ff9b::a9fe:a9fe', '2002:7f00:1::', '2001:db8::1', '2001::1', 'junk']) assert.equal(isPublicAddress(ip), false, ip);
assert.ok(safeUrl('https://example.org/a?b=1'));
for (const u of ['http://example.org', 'https://localhost', 'https://127.0.0.1', 'https://2130706433', 'https://0x7f.1', 'https://[::1]/',
  'https://user:pw@example.org', 'https://example.org:8443', 'https://db.internal', 'file:///etc/passwd', 'not a url']) assert.equal(safeUrl(u), null, u);
console.log('guard: all checks passed');
