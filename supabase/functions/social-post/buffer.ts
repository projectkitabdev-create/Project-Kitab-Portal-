// Talking to Buffer (https://developers.buffer.com, read 29 Dec 2026). No Deno or Supabase here, so
// tests/social_post.mjs can run this file in Node with a pretend Buffer.
//
// The one rule that matters: Buffer has no way to recognise a repeated createPost. So every answer is
// sorted by what we KNOW. "retry" and "failed" mean the post certainly did not go out. Anything unclear
// after createPost was sent is "unsure", and only a person can try that again.

export type Outcome = { outcome: 'handed' | 'retry' | 'failed' | 'unsure' | 'sent' | 'waiting' | 'later'; postId?: string; url?: string; problem?: string };
export type Send = { sendId: string; channelId: string; orgId: string; service: string; text: string; pictures: Media[] };
export type Media = { path: string; alt: string; kind?: 'picture' | 'video'; coverMs?: number | null };
export type Account = { channelId: string; orgId: string; service: string; name: string; disconnected: boolean };
type Fetch = typeof fetch;

const API = 'https://api.buffer.com';
const UPLOADS = 'https://uploads.buffer.com/uploads';
/** How long one send may wait for Buffer to fetch a video: the function itself lives 150 seconds. */
const VIDEO_WAITS = [5000, 10000, 15000, 20000];

export const PROBLEMS = {
  key: 'Buffer refused the key. The board needs to check it in Supabase.',
  busy: 'Buffer is busy or could not be reached.',
  picture: 'Buffer did not accept a picture.',
  video: 'Buffer could not use the video. Save it again as an MP4 and add it to the post.',
  slow: 'Buffer was still fetching the video.',
  lost: 'Buffer did not answer clearly. Look at the account before trying again.'
};

const short = (text: unknown, max = 240) => {
  const t = typeof text === 'string' ? text.replace(/\s+/g, ' ').trim() : '';
  return t.length > max ? t.slice(0, max - 1) + '…' : t;
};

class Refused extends Error {
  outcome: 'retry' | 'failed';
  constructor(outcome: 'retry' | 'failed', message: string) { super(message); this.outcome = outcome; }
}

// deno-lint-ignore no-explicit-any
async function ask(f: Fetch, key: string, query: string, variables: Record<string, unknown>, ms = 20000): Promise<any> {
  const res = await f(API, {
    method: 'POST', signal: AbortSignal.timeout(ms),
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
    body: JSON.stringify({ query, variables })
  });
  // Refused before anything was done with it.
  if (res.status === 429) throw new Refused('retry', PROBLEMS.busy);
  if (res.status === 401 || res.status === 403) throw new Refused('failed', PROBLEMS.key);
  if (res.status === 400) throw new Refused('failed', 'Buffer did not understand the request.');
  if (!res.ok) throw new Error(`status ${res.status}`);
  const body = await res.json();
  const code = body?.errors?.[0]?.extensions?.code;
  if (code === 'RATE_LIMIT_EXCEEDED') throw new Refused('retry', PROBLEMS.busy);
  if (code === 'UNAUTHORIZED' || code === 'FORBIDDEN') throw new Refused('failed', PROBLEMS.key);
  if (code === 'NOT_FOUND') throw new Refused('failed', short(body.errors[0].message) || 'Buffer could not find that.');
  if (body?.errors?.length || !body?.data) throw new Error('unclear answer');
  return body.data;
}

/** Every Instagram and LinkedIn account in the Buffer account. Throws with words fit to show. */
export async function listAccounts(f: Fetch, key: string): Promise<Account[]> {
  try {
    const org = await ask(f, key, 'query { account { organizations { id } } }', {});
    const out: Account[] = [];
    for (const o of org.account?.organizations ?? []) {
      const d = await ask(f, key, 'query Channels($input: ChannelsInput!) { channels(input: $input) { id name displayName service isDisconnected } }',
        { input: { organizationId: o.id } });
      for (const c of d.channels ?? []) {
        if (c.service !== 'instagram' && c.service !== 'linkedin') continue;
        out.push({ channelId: c.id, orgId: o.id, service: c.service, name: c.displayName || c.name || '', disconnected: c.isDisconnected === true });
      }
    }
    return out;
  } catch (e) {
    throw new Error(e instanceof Refused ? e.message : PROBLEMS.busy);
  }
}

const b64 = (s: string) => btoa(String.fromCharCode(...new TextEncoder().encode(s)));

/** Gives Buffer one picture and returns its id there. Nothing is posted by this. */
async function upload(f: Fetch, key: string, orgId: string, name: string, bytes: Uint8Array): Promise<string> {
  const res = await f(UPLOADS, {
    method: 'POST', signal: AbortSignal.timeout(40000),
    headers: {
      Authorization: `Bearer ${key}`, 'Tus-Resumable': '1.0.0', 'Content-Type': 'application/offset+octet-stream',
      'Upload-Length': String(bytes.byteLength), 'Upload-Metadata': `filename ${b64(name)},organizationId ${b64(orgId)}`
    },
    body: bytes as unknown as BodyInit
  });
  if (res.status === 401 || res.status === 403) throw new Refused('failed', 'The Buffer key may not upload pictures. It needs assets:read and assets:write.');
  if (res.status === 429 || res.status >= 500) throw new Refused('retry', PROBLEMS.busy);
  if (!res.ok) throw new Refused('failed', PROBLEMS.picture);
  const body = await res.json().catch(() => null);
  const id = body?.id ?? body?.asset?.id ?? body?.data?.id;
  if (typeof id !== 'string' || !id) throw new Refused('failed', PROBLEMS.picture);
  return id;
}

/**
 * Buffer fetches the video itself from a private link that soon ends, so it never passes through this
 * function. Returns its id there once it is ready. Nothing is posted by this.
 */
export async function uploadVideo(f: Fetch, key: string, orgId: string, name: string, url: string, pause: (ms: number) => Promise<void>): Promise<string> {
  const res = await f(`${UPLOADS}/url`, {
    method: 'POST', signal: AbortSignal.timeout(50000),
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', Prefer: 'wait=40' },
    body: JSON.stringify({ url, metadata: { filename: name, organizationId: orgId } })
  });
  if (res.status === 401 || res.status === 403) throw new Refused('failed', 'The Buffer key may not upload videos. It needs assets:read and assets:write.');
  if (res.status === 429 || res.status >= 500) throw new Refused('retry', PROBLEMS.busy);
  if (!res.ok) throw new Refused('failed', PROBLEMS.video);
  const body = await res.json().catch(() => null);
  const id = body?.id;
  if (typeof id !== 'string' || !id) throw new Refused('retry', PROBLEMS.busy);
  let status = body.status;
  for (const wait of VIDEO_WAITS) {
    if (status !== 'processing') break;
    await pause(wait);
    const d = await ask(f, key, 'query Assets($input: AssetsInput!) { assets(input: $input) { edges { node { id status } } } }',
      { input: { organizationId: orgId, ids: [id] } });
    // deno-lint-ignore no-explicit-any
    status = d.assets?.edges?.find((e: any) => e?.node?.id === id)?.node?.status ?? 'processing';
  }
  if (status === 'failed') throw new Refused('failed', PROBLEMS.video);
  if (status === 'processing') throw new Refused('retry', PROBLEMS.slow);
  return id;
}

const CREATE = `mutation Send($input: CreatePostInput!) { createPost(input: $input) {
  ... on PostActionSuccess { post { id } }
  ... on MutationError { __typename message } } }`;

/** Uploads the pictures or video, then posts now. `read` returns a picture's bytes; `video` gives Buffer a video and returns its id. */
export async function sendPost(f: Fetch, key: string, s: Send, read: (path: string) => Promise<Uint8Array | null>,
                               pause: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms)),
                               video?: (s: Send, path: string) => Promise<string | null>): Promise<Outcome> {
  const assets: unknown[] = [];
  try {
    for (const p of s.pictures) {
      if (p.kind === 'video') {
        const id = video ? await video(s, p.path) : null;
        if (!id) return { outcome: 'failed', problem: 'The video is missing. Send the post back and add it again.' };
        assets.push({ video: { id, ...(typeof p.coverMs === 'number' && s.service === 'instagram' ? { metadata: { thumbnailOffset: p.coverMs } } : {}) } });
        continue;
      }
      const bytes = await read(p.path);
      if (!bytes) return { outcome: 'failed', problem: 'A picture is missing. Send the post back and add it again.' };
      const id = await upload(f, key, s.orgId, p.path.split('/').pop() ?? 'picture.jpg', bytes);
      assets.push({ image: { id, metadata: { altText: p.alt } } });
    }
  } catch (e) {
    // Nothing has been posted yet, so trying again is safe.
    return e instanceof Refused ? { outcome: e.outcome, problem: e.message } : { outcome: 'retry', problem: PROBLEMS.busy };
  }

  const input: Record<string, unknown> = {
    channelId: s.channelId, text: s.text, schedulingType: 'automatic', mode: 'shareNow', needsApproval: false, source: 'kitab-portal'
  };
  if (assets.length) input.assets = assets;
  if (s.service === 'instagram') input.metadata = { instagram: { type: s.pictures.some((p) => p.kind === 'video') ? 'reel' : 'post', shouldShareToFeed: true } };

  for (let attempt = 0; ; attempt++) {
    try {
      const d = await ask(f, key, CREATE, { input }, 30000);
      const r = d.createPost;
      if (r?.post?.id) return { outcome: 'handed', postId: String(r.post.id) };
      if (r?.__typename === 'UnexpectedError' || r?.__typename === 'RestProxyError' || !r?.message) return { outcome: 'unsure', problem: short(r?.message) || PROBLEMS.lost };
      // A picture Buffer is still preparing: refused, so it is safe to ask again shortly.
      if (/still processing/i.test(r.message) && attempt < 4) { await pause(3000); continue; }
      return { outcome: 'failed', problem: short(r.message) };
    } catch (e) {
      return e instanceof Refused ? { outcome: e.outcome, problem: e.message } : { outcome: 'unsure', problem: PROBLEMS.lost };
    }
  }
}

/** What became of a post Buffer has. "later" means ask again at the next check. */
export async function checkPost(f: Fetch, key: string, postId: string, last: boolean): Promise<Outcome> {
  const later: Outcome = last ? { outcome: 'waiting' } : { outcome: 'later' };
  try {
    const d = await ask(f, key, 'query Check($input: PostInput!) { post(input: $input) { status externalLink error { message } } }', { input: { id: postId } });
    const p = d.post;
    if (p?.status === 'error') return { outcome: 'failed', problem: short(p.error?.message) || 'The network refused the post.' };
    if (p?.status !== 'sent') return later;
    if (typeof p.externalLink === 'string' && p.externalLink.startsWith('https://')) return { outcome: 'sent', url: p.externalLink };
    return last ? { outcome: 'waiting' } : { outcome: 'sent' };
  } catch {
    return later;
  }
}

export type Stats = { stats: Record<string, number>; readAt: string };
export const NO_INSIGHTS = 'The Buffer key may not read stats. Create a key that also has the insights permission.';

/** A post's numbers as Buffer last read them, or null when there are none yet. Throws NO_INSIGHTS when the key may not ask. */
export async function readStats(f: Fetch, key: string, postId: string): Promise<Stats | null> {
  try {
    const d = await ask(f, key, 'query Stats($input: PostInput!) { post(input: $input) { metrics { type value } metricsUpdatedAt } }', { input: { id: postId } });
    const p = d.post;
    if (!p?.metricsUpdatedAt || !Array.isArray(p.metrics)) return null;
    const stats: Record<string, number> = {};
    for (const m of p.metrics) if (typeof m?.type === 'string' && Number.isFinite(m.value)) stats[m.type] = m.value;
    return Object.keys(stats).length ? { stats, readAt: p.metricsUpdatedAt } : null;
  } catch (e) {
    if (e instanceof Refused && e.message === PROBLEMS.key) throw new Error(NO_INSIGHTS);
    return null;
  }
}
