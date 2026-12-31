// Supabase Edge Function "social-post" (Deno).
//
// Sends approved posts from the content calendar to Instagram and LinkedIn through the organisation's
// Buffer account. Called only by the database (app.social_wake, migration 20270130000100) through pg_net,
// with the header X-Push-Secret and the body {"task": "work"}, "accounts" or "instagram".
//   work      claims what is due (api.social_claim), sends it, asks what became of earlier posts, and
//             deletes pictures no open post needs. Also reads the daily stats of posts already out.
//   accounts  reads the list of connected accounts for the board.
//   instagram reads our own Instagram account from Meta: followers, daily numbers, every post (migration 20270201000100).
//
// Secrets:
//   BUFFER_API_KEY      typed in by the owner: Supabase dashboard, Edge Functions, Secrets. The key needs
//                       to read the account, create posts, read and write assets (pictures, videos), and read insights (stats).
//   INSTAGRAM_TOKEN     typed in by the owner, optional: a token for our own Instagram account from the Meta app's
//                       dashboard. It only reads. The function renews it and keeps the renewed one in Vault.
//   PUSH_SHARED_SECRET  already set for send-push; this function shares it.
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided by Supabase automatically.
//
// Deploy: npx.cmd supabase functions deploy social-post --no-verify-jwt
// (no JWT: the caller is the database, which proves itself with the shared secret instead).

import { createClient } from 'jsr:@supabase/supabase-js@2';
import { readInstagram } from './instagram.ts';
import { checkPost, listAccounts, NO_INSIGHTS, type Outcome, readStats, sendPost, type Send, uploadVideo } from './buffer.ts';

const NO_KEY = 'No Buffer key has been added in Supabase yet.';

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
  const task = await req.json().then((b) => b?.task, () => null);
  if (task !== 'work' && task !== 'accounts' && task !== 'instagram') return json(400, { error: 'task' });

  const key = (Deno.env.get('BUFFER_API_KEY') ?? '').trim();
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false, autoRefreshToken: false }
  });
  const api = db.schema('api');

  // Answers the database at once (it waits five seconds) and carries on in the background.
  const background = async (run: () => Promise<void>) => {
    // deno-lint-ignore no-explicit-any
    const edge = (globalThis as any).EdgeRuntime;
    if (edge?.waitUntil) edge.waitUntil(run().catch((e) => console.error('run failed', String(e))));
    else await run();
  };

  if (task === 'instagram') {
    const typed = (Deno.env.get('INSTAGRAM_TOKEN') ?? '').trim();
    const call = async (name: string, args: Record<string, unknown>) => {
      const { data, error } = await api.rpc(name, args);
      if (error) throw new Error(`${name}: ${error.message}`);
      return data;
    };
    const finish = async (p_problem: string | null, p_soon: boolean) => { await call('instagram_finish', { p_problem, p_soon }); };
    if (!typed) { await finish('No Instagram token has been added in Supabase yet.', false); return json(200, { ok: false }); }
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(typed)));
    const hash = [...digest].map((b) => b.toString(16).padStart(2, '0')).join('');
    await background(() => readInstagram(fetch, typed, {
      start: () => call('instagram_start', { p_seed_hash: hash }),
      keepToken: async (p_token, p_expires_in) => { await call('instagram_keep_token', { p_token, p_expires_in }); },
      saveAccount: async (p_username, p_followers, p_days) => { await call('instagram_save_account', { p_username, p_followers, p_days }); },
      savePosts: (p_posts) => call('instagram_save_posts', { p_posts }),
      savePost: async (p_media_id, p_stats) => { await call('instagram_save_post_stats', { p_media_id, p_stats }); },
      finish
    }));
    return json(200, { ok: true });
  }

  if (task === 'accounts') {
    let accounts = null;
    let problem: string | null = null;
    if (!key) problem = NO_KEY;
    else {
      try { accounts = await listAccounts(fetch, key); }
      catch (e) { problem = e instanceof Error ? e.message : String(e); }
    }
    const { error } = await api.rpc('social_save_accounts', { p_accounts: accounts, p_problem: problem });
    return error ? json(500, { error: 'save' }) : json(200, { ok: true });
  }

  const { data: work, error } = await api.rpc('social_claim');
  if (error) { console.error('claim failed', error.message); return json(500, { error: 'claim' }); }

  const report = async (sendId: string, r: Outcome) => {
    if (r.outcome === 'later') return;
    const row = { p_send_id: sendId, p_outcome: r.outcome, p_buffer_post_id: r.postId ?? null, p_url: r.url ?? null, p_problem: r.problem ?? null };
    // A lost report would leave the send "handing", which turns into "unsure" and never into a second post.
    for (let i = 0; i < 3; i++) {
      const { error: e } = await api.rpc('social_result', row);
      if (!e) return;
      console.error('result not saved', sendId, r.outcome, e.message);
      await new Promise((done) => setTimeout(done, 1000));
    }
  };

  // One at a time: stats are never urgent, and sending must not run into Buffer's limits because of them.
  const stats = async () => {
    const { data: due } = await api.rpc('social_claim_stats');
    for (const s of (due ?? []) as { sendId: string; bufferPostId: string }[]) {
      try {
        const r = await readStats(fetch, key, s.bufferPostId);
        if (r) await api.rpc('social_save_stats', { p_send_id: s.sendId, p_stats: r.stats, p_read_at: r.readAt });
      } catch (e) {
        if (e instanceof Error && e.message === NO_INSIGHTS) { await api.rpc('social_note_problem', { p_problem: NO_INSIGHTS }); return; }
        console.error('stats not saved', s.sendId, String(e));
      }
    }
  };

  const run = async () => {
    const files = db.storage.from('post-media');
    const read = async (path: string) => {
      const { data } = await files.download(path);
      return data ? new Uint8Array(await data.arrayBuffer()) : null;
    };
    // A video for two accounts is given to Buffer once.
    const pause = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));
    const videos = new Map<string, Promise<string | null>>();
    const video = (s: Send, path: string) => {
      const id = `${s.orgId}|${path}`;
      if (!videos.has(id)) {
        videos.set(id, (async () => {
          const { data } = await files.createSignedUrl(path, 900);
          return data?.signedUrl ? await uploadVideo(fetch, key, s.orgId, path.split('/').pop()!, data.signedUrl, pause) : null;
        })());
      }
      return videos.get(id)!;
    };
    await Promise.all((work.sends as Send[]).map(async (s) =>
      report(s.sendId, key ? await sendPost(fetch, key, s, read, pause, video) : { outcome: 'failed', problem: NO_KEY })));
    if (key) {
      await Promise.all((work.checks as { sendId: string; bufferPostId: string; last: boolean }[]).map(async (c) =>
        report(c.sendId, await checkPost(fetch, key, c.bufferPostId, c.last))));
    }
    if (work.unused.length) await files.remove(work.unused);
    if (key) await stats();
  };
  await background(run);
  return json(200, { sends: work.sends.length, checks: work.checks.length });
});
