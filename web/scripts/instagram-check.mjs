// Checks supabase/functions/social-post/instagram.ts against a pretend Meta. No network.
import { dayStart, readInstagram, TROUBLE } from '../../supabase/functions/social-post/instagram.ts';

let failed = 0;
const ok = (condition, label) => { if (!condition) failed++; console.log(`${condition ? 'PASS' : 'FAIL'} ${label}`); };
const reply = (body, status = 200) => new Response(JSON.stringify(body), { status });
const refuse = (code, message = 'no') => reply({ error: { code, message } }, 400);
const media = (n) => ({ id: `m${n}`, permalink: `https://www.instagram.com/p/A${n}/`, timestamp: '2026-12-01T10:00:00+0000', media_product_type: n % 2 ? 'REELS' : 'FEED', caption: `Post ${n}` });

/** A pretend Meta and a pretend database. `over` replaces an answer by path. */
async function run({ typed = 'IGtyped', over = {}, plan = {}, wanted = (posts) => posts.map((p) => p.id) } = {}) {
  const calls = [], db = { days: [], stats: {} };
  const f = async (address, init) => {
    const u = new URL(address), q = Object.fromEntries(u.searchParams), path = u.pathname.replace('/v27.0/', '');
    calls.push({ path, q, auth: init.headers?.Authorization, address });
    const name = path === 'me' ? 'me' : path === 'me/assigned_instagram_accounts' ? 'accounts' : path === '178' ? 'account' : path === '/refresh_access_token' ? 'renew' : path === '178/media' ? 'media' : path === '178/insights' ? 'day' : 'post';
    const own = over[name]?.(q, path);
    if (own) return own;
    if (name === 'me') return reply({ user_id: '178', username: 'synthetic_insta', followers_count: 1240 });
    if (name === 'accounts') return reply({ data: [{ id: '178', username: 'synthetic_insta' }] });
    if (name === 'account') return reply({ id: '178', username: 'synthetic_insta', followers_count: 1240 });
    if (name === 'renew') return reply({ access_token: 'IGfresh', token_type: 'bearer', expires_in: 5183944 });
    if (name === 'media') return q.after ? reply({ data: [media(3)], paging: { cursors: { after: 'z' } } }) : reply({ data: [media(1), media(2)], paging: { cursors: { after: 'c1' }, next: 'https://x' } });
    return reply({ data: q.metric.split(',').map((m) => ({ name: m, total_value: { value: 7 } })) });
  };
  await readInstagram(f, typed, {
    start: async () => ({ token: null, renew: false, days: ['2026-12-28', '2026-12-27'], ...plan }),
    keepToken: async (token, seconds) => { db.kept = [token, seconds]; },
    saveAccount: async (username, followers, days) => { Object.assign(db, { username, followers, days }); },
    savePosts: async (posts) => { db.posts = posts; return wanted(posts); },
    savePost: async (id, stats) => { db.stats[id] = stats; },
    finish: async (problem, soon) => { db.end = [problem, soon]; }
  });
  return { calls, db };
}

{
  const { calls, db } = await run();
  ok(db.end[0] === null && db.end[1] === false, 'a good reading ends well');
  ok(db.username === 'synthetic_insta' && db.followers === 1240 && db.days.length === 2 && db.days[0].numbers.profile_views === 7, 'the account and its days are read');
  ok(db.posts.length === 3 && db.posts[0].kind === 'reel' && db.posts[1].kind === 'post' && db.posts[2].id === 'm3', 'every page of posts is read');
  ok(JSON.stringify(db.stats.m1) === JSON.stringify({ reach: 7, views: 7, reactions: 7, comments: 7, shares: 7, saves: 7 }), 'a post is saved by the portal’s names');
  ok(calls.every((c) => c.auth === 'Bearer IGtyped' && !c.address.includes('IGtyped')), 'the token travels in a header, never in the address');
  ok(calls.every((c) => c.address.startsWith('https://graph.instagram.com/')), 'only Instagram is asked');
}
{
  const { calls, db } = await run({ plan: { renew: true } });
  ok(db.kept?.[0] === 'IGfresh' && db.kept[1] === 5183944 && calls.at(-1).auth === 'Bearer IGfresh', 'a renewed token is kept and used');
  const r = await run({ plan: { renew: true, token: 'IGstored' }, over: { renew: () => refuse(100) } });
  ok(!r.db.kept && r.db.end[0] === null && r.calls.at(-1).auth === 'Bearer IGstored', 'a refused renewal does not stop the reading');
}
{
  let r = await run({ over: { me: () => refuse(190) } });
  ok(r.db.end[0] === TROUBLE.token && r.db.end[1] === false, 'an ended token is told, and not hammered');
  r = await run({ over: { day: () => refuse(10) } });
  ok(r.db.end[0] === TROUBLE.permission, 'a token without insights is told');
  r = await run({ over: { me: () => refuse(4) } });
  ok(r.db.end[0] === TROUBLE.busy && r.db.end[1] === true, 'too many requests: again in an hour');
  r = await run({ over: { media: () => new Response('<html>', { status: 502 }) } });
  ok(r.db.end[0] === TROUBLE.busy && r.db.days.length === 2, 'what was read before a trouble is kept');
}
{
  const r = await run({ over: { day: (q) => (q.metric.includes('views,') || q.metric === 'website_clicks' ? refuse(100) : null) } });
  ok(r.db.end[0] === null && r.db.days[0].numbers.reach === 7 && !('website_clicks' in r.db.days[0].numbers), 'one metric Meta refuses does not cost the others');
  const p = await run({ over: { post: (q, path) => (path.startsWith('m1/') && q.metric.includes('views') ? refuse(100) : path.startsWith('m2/') ? refuse(100) : null) } });
  ok(p.db.stats.m1.reach === 7 && !('views' in p.db.stats.m1) && Object.keys(p.db.stats.m2).length === 0 && p.db.end[0] === null, 'an old post may lack numbers');
  const c = await run({ over: { media: (q) => (q.fields.includes('caption') ? refuse(100) : null) } });
  ok(c.db.posts.length === 3, 'posts are listed even where captions may not be read');
}
{
  const r = await run({ wanted: () => Array.from({ length: 61 }, (_, i) => `x${i}`) });
  ok(Object.keys(r.db.stats).length === 60 && r.db.end[1] === true, 'a long list is read over several runs');
}
{
  const { calls, db } = await run({ typed: 'EAAtyped', plan: { renew: true } });
  ok(db.end[0] === null && db.username === 'synthetic_insta' && db.followers === 1240 && db.days.length === 2 && Object.keys(db.stats).length === 3, 'a Unified Login token reads the same things');
  ok(calls.every((c) => c.address.startsWith('https://graph.facebook.com/v27.0/') && c.auth === 'Bearer EAAtyped' && !c.address.includes('EAAtyped')), 'it goes to its own address, in a header');
  ok(!db.kept && !calls.some((c) => c.path.includes('refresh')), 'it is not renewed');
  let r = await run({ typed: 'EAAtyped', over: { accounts: () => reply({ data: [] }) } });
  ok(r.db.end[0] === TROUBLE.none && r.db.end[1] === false, 'a token without an account is told');
  r = await run({ typed: 'EAAtyped', over: { accounts: () => reply({ data: [{ id: '178' }, { id: '179' }] }) } });
  ok(r.db.end[0] === TROUBLE.many && !r.db.posts, 'two accounts are never guessed between');
  r = await run({ typed: 'EAAtyped', over: { accounts: () => refuse(190) } });
  ok(r.db.end[0] === TROUBLE.token, 'an ended Unified token is told');
}
ok(dayStart('2026-12-28') === Date.parse('2026-12-28T08:00:00Z') / 1000 && dayStart('2026-07-01') === Date.parse('2026-07-01T07:00:00Z') / 1000, 'a day starts at midnight in California, summer and winter');
console.log(failed ? `\n${failed} check(s) failed.` : '\nALL INSTAGRAM CHECKS PASSED');
process.exit(failed ? 1 : 0);
