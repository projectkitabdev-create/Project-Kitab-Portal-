// Supabase Edge Function "send-push" (Deno).
//
// Called only by the database triggers app.push_on_notification() (migration 4001) and, for on-field
// volunteers, app.push_on_volunteer_notice() (migration 20270105000500), through pg_net, with the body
// {"notificationId": "NTF-…"} or {"volunteerNoticeId": "VNT-…"} and the header X-Push-Secret.
//  1. Checks the shared secret (env PUSH_SHARED_SECRET; the same value sits in Vault).
//  2. Reads the notification and the recipient's devices with the service role.
//  3. Sends each device a push with the title, a short body and the page to open. Owner decision
//     (11 Dec 2026): pushes carry context. A message push names the sender and shows the first
//     line of the message; any other push shows the first line of the notification's text.
//     (Until then only the title was sent, because lock screens are seen by others.)
//  4. Deletes a device the push service says is gone (404 or 410); stamps last_success_at.
//
// Secrets (set once with `npx.cmd supabase secrets set`, see README "Push notifications"):
//   VAPID_KEYS          JSON {"publicKey": JWK, "privateKey": JWK} from the setup script
//   PUSH_SHARED_SECRET  random string; also stored in Vault as push_shared_secret
//   PUSH_CONTACT        the portal's https address (VAPID "sub"; Apple requires one)
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided by Supabase automatically.
//
// Deploy: npx.cmd supabase functions deploy send-push --no-verify-jwt
// (no JWT: the caller is the database, which proves itself with the shared secret instead).

import * as webpush from 'jsr:@negrel/webpush@0.5.0';
import { createClient } from 'jsr:@supabase/supabase-js@2';

// Same map as web/src/pages/Inbox.tsx (VIEW_ROUTES): where a notification's button leads.
const VIEW_ROUTES: Record<string, string> = {
  home: '/', profile: '/profile', work: '/work', onboarding: '/onboarding', volunteering: '/volunteering',
  management: '/workspace?view=review', hr: '/members', administration: '/administration', executive: '/council',
  operations: '/dashboard?view=operations', campaigns: '/campaigns', drives: '/drives', issues: '/issues', requests: '/requests',
  workflows: '/workflows', leaves: '/leaves', complaints: '/complaints', reports: '/reports', partners: '/partners',
  places: '/places', calendar: '/calendar', welcome: '/drives?view=pipeline', internships: '/internships', conduct: '/conduct',
  messages: '/messages', volunteers: '/volunteers?view=waiting', handbook: '/handbook'
};

// Same rule as migration 4000: only real browser push services.
const PUSH_HOST = /^https:\/\/(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|[a-z0-9-]+\.notify\.windows\.com|web\.push\.apple\.com)\//;

let server: Promise<webpush.ApplicationServer> | null = null;
function appServer(): Promise<webpush.ApplicationServer> {
  server ??= (async () => {
    const vapidKeys = await webpush.importVapidKeys(JSON.parse(Deno.env.get('VAPID_KEYS') ?? 'null'), { extractable: false });
    return webpush.ApplicationServer.new({
      contactInformation: Deno.env.get('PUSH_CONTACT') ?? '',
      vapidKeys
    });
  })().catch((e) => { server = null; throw e; });   // a bad secret is retried once fixed
  return server;
}

/** Compares two strings in time that does not depend on where they differ. */
function sameSecret(a: string, b: string): boolean {
  const x = new TextEncoder().encode(a);
  const y = new TextEncoder().encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0 && x.length > 0;
}

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json(405, { error: 'method' });
  const expected = Deno.env.get('PUSH_SHARED_SECRET') ?? '';
  if (!expected || !sameSecret(req.headers.get('X-Push-Secret') ?? '', expected)) return json(401, { error: 'secret' });

  let notificationId = '';
  let noticeId = '';
  try {
    const sent = await req.json();
    notificationId = String(sent?.notificationId ?? '');
    noticeId = String(sent?.volunteerNoticeId ?? '');
  } catch { /* handled below */ }
  const forVolunteer = /^VNT-[A-Za-z0-9_-]{1,64}$/.test(noticeId);
  if (!forVolunteer && !/^NTF-[A-Za-z0-9_-]{1,64}$/.test(notificationId)) return json(400, { error: 'notification' });

  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false, autoRefreshToken: false }
  });
  if (forVolunteer) {
    const { data: notice, error } = await db.from('volunteer_notices').select('notice_id, volunteer_id, kind, title, body').eq('notice_id', noticeId).maybeSingle();
    if (error) return json(500, { error: 'read' });
    if (!notice) return json(404, { error: 'notification' });
    const { data: phones, error: phoneError } = await db.from('volunteer_push').select('endpoint, p256dh, auth').eq('volunteer_id', notice.volunteer_id);
    if (phoneError) return json(500, { error: 'read' });
    const urgent = notice.kind === 'cancelled' || notice.kind === 'changed';
    return json(200, await deliver(db, 'volunteer_push', phones ?? [], { title: notice.title, body: oneLine(notice.body, 160), url: '/', tag: notice.notice_id }, urgent));
  }
  const { data: note, error: noteError } = await db.from('notifications')
    .select('notification_id, recipient_member_id, title, body, action_view, priority, module, related_record_id, created_at')
    .eq('notification_id', notificationId).maybeSingle();
  if (noteError) return json(500, { error: 'read' });
  if (!note) return json(404, { error: 'notification' });

  const { data: devices, error: devError } = await db.from('push_subscriptions')
    .select('endpoint, p256dh, auth').eq('member_id', note.recipient_member_id);
  if (devError) return json(500, { error: 'read' });

  // Message pushes open the conversation and share one tag per conversation, so a burst in one
  // channel replaces its earlier banner instead of stacking. The service worker also skips the
  // banner when the portal is open and focused: the page shows its own pop-up then.
  const channel = note.module === 'messages' && typeof note.related_record_id === 'string'
    && /^[A-Za-z0-9:_-]{1,80}$/.test(note.related_record_id) ? note.related_record_id : null;
  const body = channel ? await messageLine(db, channel, note.recipient_member_id, note.created_at) : oneLine(note.body, 120);
  const payload = channel
    ? { title: note.title, body, url: '/messages?c=' + encodeURIComponent(channel), tag: 'msg:' + channel, kind: 'message' }
    : { title: note.title, body, url: VIEW_ROUTES[note.action_view ?? ''] ?? '/inbox', tag: note.notification_id };
  return json(200, await deliver(db, 'push_subscriptions', devices ?? [], payload, note.priority === 'high'));
});

type Device = { endpoint: string; p256dh: string; auth: string };

/** Sends one push to each device, then forgets the devices the push service says are gone. */
// deno-lint-ignore no-explicit-any
async function deliver(db: any, table: 'push_subscriptions' | 'volunteer_push', devices: Device[], content: Record<string, unknown>, high: boolean) {
  const payload = JSON.stringify(content);
  const as = await appServer();
  const urgency = high ? webpush.Urgency.High : webpush.Urgency.Normal;

  let sent = 0;
  const gone: string[] = [];
  const delivered: string[] = [];
  await Promise.all(devices.map(async (d) => {
    if (!PUSH_HOST.test(d.endpoint)) { gone.push(d.endpoint); return; }
    try {
      await as.subscribe({ endpoint: d.endpoint, keys: { p256dh: d.p256dh, auth: d.auth } })
        .pushTextMessage(payload, { urgency, ttl: 2 * 24 * 3600 });
      sent++;
      delivered.push(d.endpoint);
    } catch (e) {
      const status = e instanceof webpush.PushMessageError ? e.response.status : 0;
      if (status === 404 || status === 410) gone.push(d.endpoint);
      else console.warn('push failed', status || String(e));
    }
  }));

  if (gone.length) await db.from(table).delete().in('endpoint', gone);
  if (delivered.length) await db.from(table).update({ last_success_at: new Date().toISOString() }).in('endpoint', delivered);
  return { sent, removed: gone.length };
}

// The message that raised a message notification: the latest visible message in that conversation
// by someone else, up to the moment the notification was made. Notifications store the conversation,
// not the message, and a busy conversation raises one notification until it is read, so this is the
// message that started it. Returns "Sender: first line", or an empty string if none is found.
// deno-lint-ignore no-explicit-any
async function messageLine(db: any, channel: string, recipient: string, notedAt: string): Promise<string> {
  const upTo = new Date(new Date(notedAt).getTime() + 5000).toISOString();
  const { data } = await db.from('messages')
    .select('body, author:members!messages_author_member_id_fkey(display_name)')
    .eq('channel_id', channel).neq('author_member_id', recipient).is('hidden_at', null)
    .lte('created_at', upTo).order('created_at', { ascending: false }).limit(1).maybeSingle();
  if (!data) return '';
  const sender = oneLine(data.author?.display_name, 40);
  const line = oneLine(data.body, 80);
  return sender ? sender + ': ' + line : line;
}

// Collapses whitespace and cuts to max characters with an ellipsis.
function oneLine(text: unknown, max: number): string {
  const t = typeof text === 'string' ? text.replace(/\s+/g, ' ').trim() : '';
  return t.length > max ? t.slice(0, max - 1).trimEnd() + '…' : t;
}
