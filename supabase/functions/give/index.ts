// Supabase Edge Function "give" (Deno): a question from the public donation page
// (migration 20270120000100; spec docs/departments/fundraising.md).
//
// The page has no sign-in, so it cannot write to the database. It sends the question here with the
// answer to Cloudflare Turnstile's bot test; this checks that, then calls api.give_enquiry, which
// only the service role may call. Without the secret, everything is refused.
//
// Secrets: TURNSTILE_SECRET (set in the Supabase dashboard). Deploy:
//   npx.cmd supabase functions deploy give --no-verify-jwt

import { createClient } from 'jsr:@supabase/supabase-js@2';

const ORIGIN = (Deno.env.get('GIVE_URL') ?? 'https://give.projectkitab.org').replace(/\/+$/, '');
const cors = {
  'Access-Control-Allow-Origin': ORIGIN,
  'Access-Control-Allow-Headers': 'apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS'
};
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

async function hex(text: string): Promise<string> {
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
  return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 32);
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST' || req.headers.get('origin') !== ORIGIN) return json(403, { code: 'GIVE_NOT_ALLOWED' });
  const secret = Deno.env.get('TURNSTILE_SECRET');
  if (!secret) return json(503, { code: 'GIVE_CLOSED' });
  const text = await req.text();
  if (text.length > 8000) return json(413, { code: 'ENQUIRY_MESSAGE_REQUIRED' });
  let body: Record<string, unknown>;
  try { body = JSON.parse(text); } catch { return json(400, { code: 'GIVE_NOT_ALLOWED' }); }
  const str = (k: string) => (typeof body[k] === 'string' ? body[k] as string : '');

  const ip = (req.headers.get('x-forwarded-for') ?? '').split(',')[0].trim();
  const form = new URLSearchParams({ secret, response: str('token'), remoteip: ip });
  const check = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', body: form, signal: AbortSignal.timeout(8000) })
    .then((r) => r.json() as Promise<{ success?: boolean }>).catch(() => ({ success: false }));
  if (!check.success) return json(403, { code: 'GIVE_BOT_CHECK' });

  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
  // The address is kept only as a scrambled value that changes every day, to limit repeat sends.
  const day = new Date().toISOString().slice(0, 10);
  const { data, error } = await db.schema('api').rpc('give_enquiry', {
    p_topic: str('topic'), p_name: str('name'), p_contact: str('contact'), p_message: str('message'),
    p_ip_hash: await hex(`${day}|${ip}|${Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')}`)
  });
  if (error) {
    const code = /^[A-Z_]+$/.test(error.message) ? error.message : 'GIVE_FAILED';
    if (code === 'GIVE_FAILED') console.error(error.message);
    return json(400, { code });
  }
  return json(200, { reference: (data as { enquiryId: string }).enquiryId });
});
