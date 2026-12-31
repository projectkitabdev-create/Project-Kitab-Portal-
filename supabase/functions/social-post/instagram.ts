// Reading our own Instagram account from Meta (read 31 Dec 2026). Two kinds of token work:
//   Unified Login, which new Meta apps get: https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-unified-login
//   Instagram Login: https://developers.facebook.com/docs/instagram-platform/instagram-api-with-instagram-login
// They differ in address, in how the account is found, and in renewal; the numbers are asked for the same way.
// Read only: nothing here can post. No Deno or Supabase here, so web/scripts/instagram-check.mjs can run
// it in Node with a pretend Meta. The token travels in a header, never in an address that may be logged.

const HOST = 'https://graph.instagram.com';
const UNIFIED = 'https://graph.facebook.com';
/** Instagram Login tokens start with IG. Every other token goes to the Unified Login address. */
export const isUnified = (token: string) => !token.startsWith('IG');
type Fetch = typeof fetch;
export type Day = { day: string; numbers: Record<string, number> };
export type Post = { id: string; url: string; caption: string | null; kind: 'post' | 'reel'; postedAt: string };

export const TROUBLE = {
  token: 'Instagram refused the token. It may have ended: make a new one in the Meta app and put it in Supabase.',
  permission: 'The Instagram token may not read insights. Make a new one that includes insights.',
  none: 'The token does not cover an Instagram account. Make it again and choose the Project Kitab account.',
  many: 'The token covers more than one Instagram account. Make it again and choose only the Project Kitab account.',
  busy: 'Instagram is busy or could not be reached. The portal tries again in an hour.'
};
/** `soon`: worth trying again in an hour. Otherwise a person has to do something, or tomorrow will do. */
export class Trouble extends Error {
  soon: boolean;
  constructor(message: string, soon: boolean) { super(message); this.soon = soon; }
}
class Rejected extends Error {}

// deno-lint-ignore no-explicit-any
async function get(f: Fetch, token: string, path: string, query: Record<string, string>): Promise<any> {
  let res: Response; let body;
  try {
    res = await f(`${isUnified(token) ? UNIFIED : HOST}/v27.0/${path}?${new URLSearchParams(query)}`, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(20000) });
    body = await res.json();
  } catch { throw new Trouble(TROUBLE.busy, true); }
  const e = body?.error;
  if (res.ok && !e) return body;
  if (e?.code === 190) throw new Trouble(TROUBLE.token, false);
  if (e?.code === 10 || (e?.code >= 200 && e?.code < 300)) throw new Trouble(TROUBLE.permission, false);
  if (e?.code === 100) throw new Rejected(String(e.message ?? ''));
  throw new Trouble(TROUBLE.busy, true);
}

/** A fresh Instagram Login token for another 60 days, or null when Meta will not give one now: the old one still works. */
export async function renew(f: Fetch, token: string): Promise<{ token: string; expiresIn: number } | null> {
  try {
    // Meta takes the token only in the address here.
    const res = await f(`${HOST}/refresh_access_token?${new URLSearchParams({ grant_type: 'ig_refresh_token', access_token: token })}`, { signal: AbortSignal.timeout(20000) });
    const b = await res.json();
    return res.ok && typeof b?.access_token === 'string' && b.expires_in > 0 ? { token: b.access_token, expiresIn: Math.floor(b.expires_in) } : null;
  } catch { return null; }
}

export async function readAccount(f: Fetch, token: string): Promise<{ id: string; username: string; followers: number | null }> {
  if (isUnified(token)) {
    // Here "me" is Meta's own system user, so the account is looked up first.
    let list;
    try { list = (await get(f, token, 'me/assigned_instagram_accounts', { fields: 'id,username' })).data ?? []; }
    catch (e) { throw e instanceof Rejected ? new Trouble(TROUBLE.none, false) : e; }
    if (list.length !== 1) throw new Trouble(list.length ? TROUBLE.many : TROUBLE.none, false);
    const a = await get(f, token, String(list[0].id), { fields: 'username,followers_count' });
    if (!a.username) throw new Trouble(TROUBLE.busy, true);
    return { id: String(list[0].id), username: a.username, followers: Number.isInteger(a.followers_count) ? a.followers_count : null };
  }
  const b = await get(f, token, 'me', { fields: 'user_id,username,followers_count' });
  const me = Array.isArray(b.data) ? b.data[0] : b;
  if (!me?.user_id || !me.username) throw new Trouble(TROUBLE.busy, true);
  return { id: String(me.user_id), username: me.username, followers: Number.isInteger(me.followers_count) ? me.followers_count : null };
}

/** Midnight in California, where Instagram's day starts, as seconds. */
export function dayStart(day: string): number {
  const utc = Date.parse(`${day}T00:00:00Z`);
  const hour = Number(new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', hour: '2-digit', hourCycle: 'h23' }).format(new Date(utc + 8 * 3600e3)));
  return (utc + (8 - hour) * 3600e3) / 1000;
}
const next = (day: string) => new Date(Date.parse(`${day}T00:00:00Z`) + 86400e3).toISOString().slice(0, 10);

// deno-lint-ignore no-explicit-any
const totals = (b: any): Record<string, number> => {
  const out: Record<string, number> = {};
  for (const m of b?.data ?? []) {
    const v = m?.total_value?.value ?? m?.values?.[0]?.value;
    if (typeof m?.name === 'string' && Number.isFinite(v)) out[m.name] = v;
  }
  return out;
};

const DAY_METRICS = ['reach', 'views', 'profile_views', 'website_clicks', 'accounts_engaged', 'total_interactions'];
/** What the whole account did on one day. A metric Meta stops accepting must not take the others with it. */
export async function readDay(f: Fetch, token: string, id: string, day: string): Promise<Day> {
  const ask = (metric: string) => get(f, token, `${id}/insights`, { metric, period: 'day', metric_type: 'total_value', since: String(dayStart(day)), until: String(dayStart(next(day)) - 1) });
  try { return { day, numbers: totals(await ask(DAY_METRICS.join(','))) }; }
  catch (e) {
    if (!(e instanceof Rejected)) throw e;
    const numbers: Record<string, number> = {};
    for (const m of DAY_METRICS) {
      try { Object.assign(numbers, totals(await ask(m))); } catch (x) { if (!(x instanceof Rejected)) throw x; }
    }
    return { day, numbers };
  }
}

/** The newest posts, up to `most`. Stories are not in Meta's list. */
export async function listPosts(f: Fetch, token: string, id: string, most = 200): Promise<Post[]> {
  const out: Post[] = [];
  let fields = 'id,permalink,timestamp,media_product_type,caption';
  let after = '';
  while (out.length < most) {
    let b;
    try { b = await get(f, token, `${id}/media`, { fields, limit: '50', ...(after && { after }) }); }
    catch (e) {
      if (!(e instanceof Rejected) || !fields.endsWith(',caption')) throw e instanceof Rejected ? new Trouble(TROUBLE.busy, true) : e;
      fields = fields.replace(',caption', '');   // some logins may not read captions
      continue;
    }
    for (const m of b.data ?? []) {
      if (!m?.id || !m.permalink || Number.isNaN(Date.parse(m.timestamp))) continue;
      out.push({ id: String(m.id), url: m.permalink, caption: typeof m.caption === 'string' ? m.caption.slice(0, 400) : null,
        kind: m.media_product_type === 'REELS' ? 'reel' : 'post', postedAt: new Date(m.timestamp).toISOString() });
    }
    const cursor = b.paging?.next ? b.paging?.cursors?.after : '';
    if (!cursor || cursor === after) break;
    after = cursor;
  }
  return out.slice(0, most);
}

const NAMES: Record<string, string> = { reach: 'reach', views: 'views', likes: 'reactions', comments: 'comments', shares: 'shares', saved: 'saves' };
/** One post's numbers, by the names the portal uses. Empty when Instagram has none for it. */
export async function readPost(f: Fetch, token: string, mediaId: string): Promise<Record<string, number>> {
  const ask = async (metric: string) => Object.fromEntries(Object.entries(totals(await get(f, token, `${mediaId}/insights`, { metric }))).filter(([k]) => NAMES[k]).map(([k, v]) => [NAMES[k], v]));
  try { return await ask(Object.keys(NAMES).join(',')); }
  catch (e) {
    if (!(e instanceof Rejected)) throw e;
    // An older post may lack one of them, for example views.
    try { return await ask('reach,likes,comments,shares,saved'); } catch (x) { if (x instanceof Rejected) return {}; throw x; }
  }
}

/** Runs `work` over the list, a few at a time, and stops at the first trouble. */
export async function inTurn<T, R>(list: T[], size: number, work: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = [];
  for (let i = 0; i < list.length; i += size) out.push(...await Promise.all(list.slice(i, i + size).map(work)));
  return out;
}

export type Store = {
  start: () => Promise<{ token: string | null; renew: boolean; days: string[] }>;
  keepToken: (token: string, expiresIn: number) => Promise<void>;
  saveAccount: (username: string, followers: number | null, days: Day[]) => Promise<void>;
  savePosts: (posts: Post[]) => Promise<string[]>;
  savePost: (id: string, stats: Record<string, number>) => Promise<void>;
  finish: (problem: string | null, soon: boolean) => Promise<void>;
};
const AT_ONCE = 60;

/** One whole reading. Whatever was read before a trouble is kept, and the trouble is told. */
export async function readInstagram(f: Fetch, typed: string, store: Store): Promise<void> {
  try {
    const plan = await store.start();
    let token = plan.token ?? typed;
    // A Unified token has the life chosen in the Meta app ("never" is offered) and is not renewed here.
    if (plan.renew && !isUnified(token)) {
      const fresh = await renew(f, token);
      if (fresh) { await store.keepToken(fresh.token, fresh.expiresIn); token = fresh.token; }
    }
    const me = await readAccount(f, token);
    const days = await inTurn(plan.days, 5, (d) => readDay(f, token, me.id, d));
    await store.saveAccount(me.username, me.followers, days);
    const wanted = await store.savePosts(await listPosts(f, token, me.id));
    await inTurn(wanted.slice(0, AT_ONCE), 5, async (id) => store.savePost(id, await readPost(f, token, id)));
    await store.finish(null, wanted.length > AT_ONCE);
  } catch (e) {
    const known = e instanceof Trouble;
    if (!known) console.error('instagram', e instanceof Error ? e.message : String(e));
    await store.finish(known ? e.message : 'The Instagram reading stopped part way. The portal tries again in an hour.', known ? e.soon : true);
  }
}
