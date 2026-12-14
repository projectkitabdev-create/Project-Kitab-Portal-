// Supabase Edge Function "calendar-feed" (Deno): a member's personal calendar (migration 8700).
//
// Google Calendar, Apple Calendar and Outlook subscribe to
//   https://<project>.supabase.co/functions/v1/calendar-feed?token=pkcal_…
// and fetch it every few hours, with no sign-in and no custom headers. This function passes the
// token to api.calendar_feed (the only rights it has are those of the public anon key) and
// returns the iCalendar text. An unknown, replaced or turned-off token gets 404.
//
// SUPABASE_URL and SUPABASE_ANON_KEY are provided by Supabase automatically: no secrets to set.
// Deploy: npx.cmd supabase functions deploy calendar-feed --no-verify-jwt
// (no JWT: calendar apps cannot sign in; the secret token in the link is the guard).

import { createClient } from 'jsr:@supabase/supabase-js@2';

const TOKEN = /^pkcal_[0-9a-f]{64}$/;
// The portal's address, for each item's "Open in the portal" line. Optional secret PORTAL_URL.
const PORTAL_URL = (Deno.env.get('PORTAL_URL') ?? 'https://kitab-portal.projectkitabdev.workers.dev').replace(/\/+$/, '');

const text = (status: number, body: string, type = 'text/plain; charset=utf-8') =>
  new Response(body, {
    status,
    headers: {
      'Content-Type': type,
      // Private to the member; calendar apps poll on their own schedule anyway.
      'Cache-Control': 'private, max-age=900',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      'X-Robots-Tag': 'noindex, nofollow'
    }
  });

Deno.serve(async (req) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') return text(405, 'Method not allowed');
  const token = new URL(req.url).searchParams.get('token') ?? '';
  if (!TOKEN.test(token)) return text(404, 'This calendar link is not valid. Make a new one on your portal Profile.');

  const db = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_ANON_KEY') ?? '', {
    auth: { persistSession: false, autoRefreshToken: false },
    db: { schema: 'api' }
  });
  const { data, error } = await db.rpc('calendar_feed', { p_token: token, p_portal: PORTAL_URL });
  if (error) {
    if (error.message === 'CALENDAR_FEED_NOT_FOUND') {
      return text(404, 'This calendar link is not valid any more. Make a new one on your portal Profile.');
    }
    console.error('calendar_feed failed', error.code);
    return text(503, 'The calendar is not available right now. Try again later.');
  }
  return text(200, typeof data === 'string' ? data : '', 'text/calendar; charset=utf-8');
});
