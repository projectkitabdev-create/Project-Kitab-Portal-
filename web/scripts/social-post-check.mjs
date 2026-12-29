// Checks supabase/functions/social-post/buffer.ts against a pretend Buffer: what it sends, and above all
// that anything unclear after a post was handed over is "unsure" and never tried twice. No network.
// Node reads the TypeScript file as it is (22.18 or later).
import { checkPost, listAccounts, NO_INSIGHTS, readStats, sendPost, uploadVideo } from '../../supabase/functions/social-post/buffer.ts';

let failed = 0;
const ok = (condition, label) => { if (!condition) failed++; console.log(`${condition ? 'PASS' : 'FAIL'} ${label}`); };
const reply = (status, body) => new Response(JSON.stringify(body), { status });
const isUpload = (url) => url.startsWith('https://uploads.buffer.com/');

/** A pretend Buffer: `post` answers createPost and reads, `file` answers uploads. */
function pretend({ post, file = () => reply(201, { id: 'asset-1', status: 'ready' }) }) {
  const calls = [];
  const f = async (url, init) => {
    calls.push({ url, headers: init.headers, body: isUpload(url) ? init.body : JSON.parse(init.body) });
    return isUpload(url) ? file(calls) : post(calls);
  };
  return { f, calls, posts: () => calls.filter((c) => !isUpload(c.url)).length };
}
const send = { sendId: 'SND-1', channelId: 'ch-1', orgId: 'org-1', service: 'instagram', text: 'Hello', pictures: [{ path: 'PK-1/a.jpg', alt: 'Books' }] };
const read = async () => new Uint8Array([1, 2, 3]);
const noWait = async () => {};
const made = () => reply(200, { data: { createPost: { post: { id: 'buf-1' } } } });
const refused = (type, message) => () => reply(200, { data: { createPost: { __typename: type, message } } });

{
  const b = pretend({ post: made });
  const r = await sendPost(b.f, 'k', send, read, noWait);
  const input = b.calls[1].body.variables.input;
  const meta = b.calls[0].headers['Upload-Metadata'];
  ok(r.outcome === 'handed' && r.postId === 'buf-1', 'a good post is handed over');
  ok(input.mode === 'shareNow' && input.schedulingType === 'automatic' && input.channelId === 'ch-1' && input.needsApproval === false, 'it is posted now, by Buffer itself');
  ok(input.assets[0].image.id === 'asset-1' && input.assets[0].image.metadata.altText === 'Books', 'the picture goes with its description');
  ok(input.metadata.instagram.type === 'post' && input.metadata.instagram.shouldShareToFeed === true, 'Instagram gets its required fields');
  ok(meta === `filename ${btoa('a.jpg')},organizationId ${btoa('org-1')}` && b.calls[0].headers['Upload-Length'] === '3', 'the upload is labelled as Buffer asks');
  ok(b.calls.every((c) => c.headers.Authorization === 'Bearer k'), 'every call carries the key');
}
{
  const b = pretend({ post: made });
  await sendPost(b.f, 'k', { ...send, service: 'linkedin', pictures: [] }, read, noWait);
  const input = b.calls[0].body.variables.input;
  ok(!('assets' in input) && !('metadata' in input), 'a LinkedIn text post is plain');
}
const once = async (label, post, outcome) => {
  const b = pretend({ post });
  const r = await sendPost(b.f, 'k', send, read, noWait);
  ok(r.outcome === outcome && b.posts() === 1, `${label}: ${outcome}, asked once`);
  return r;
};
await once('no answer after posting', () => { throw new TypeError('network'); }, 'unsure');
await once('a server error after posting', () => reply(502, {}), 'unsure');
await once('a broken answer', () => new Response('<html>', { status: 200 }), 'unsure');
await once('an unexpected error', refused('UnexpectedError', 'Something went wrong'), 'unsure');
await once('an error from the network behind Buffer', refused('RestProxyError', 'Bad gateway'), 'unsure');
await once('too many requests', () => reply(429, {}), 'retry');
await once('a refused key', () => reply(401, {}), 'failed');
ok((await once('a caption Buffer refuses', refused('InvalidInputError', 'Text is too long'), 'failed')).problem === 'Text is too long', 'the reason reaches the member');
{
  let n = 0;
  const b = pretend({ post: () => (++n < 3 ? refused('InvalidInputError', 'Asset asset-1 is still processing')() : made()) });
  ok((await sendPost(b.f, 'k', send, read, noWait)).outcome === 'handed' && n === 3, 'a picture still being prepared is waited for');
}
{
  const b = pretend({ post: made, file: () => { throw new TypeError('network'); } });
  ok((await sendPost(b.f, 'k', send, read, noWait)).outcome === 'retry' && b.posts() === 0, 'an upload that fails posts nothing and may be retried');
  const c = pretend({ post: made, file: () => reply(403, {}) });
  const r = await sendPost(c.f, 'k', send, read, noWait);
  ok(r.outcome === 'failed' && /assets:write/.test(r.problem) && c.posts() === 0, 'a key without picture permission says so');
  const d = pretend({ post: made });
  ok((await sendPost(d.f, 'k', send, async () => null, noWait)).outcome === 'failed' && d.calls.length === 0, 'a missing picture posts nothing');
}
{
  const reel = { ...send, pictures: [{ path: 'PK-1/v.mp4', alt: 'Children reading', kind: 'video', coverMs: 2500 }] };
  const b = pretend({ post: made });
  const r = await sendPost(b.f, 'k', reel, read, noWait, async () => 'vid-1');
  const input = b.calls[0].body.variables.input;
  ok(r.outcome === 'handed' && input.metadata.instagram.type === 'reel' && input.metadata.instagram.shouldShareToFeed === true, 'a video goes to Instagram as a Reel, shown on the page too');
  ok(input.assets.length === 1 && input.assets[0].video.id === 'vid-1' && input.assets[0].video.metadata.thumbnailOffset === 2500, 'with its chosen cover');
  const l = pretend({ post: made });
  await sendPost(l.f, 'k', { ...reel, service: 'linkedin' }, read, noWait, async () => 'vid-1');
  const li = l.calls[0].body.variables.input;
  ok(li.assets[0].video.id === 'vid-1' && !li.assets[0].video.metadata && !li.metadata, 'LinkedIn gets a plain video, with no cover setting it does not know');
  const gone = pretend({ post: made });
  ok((await sendPost(gone.f, 'k', reel, read, noWait, async () => null)).outcome === 'failed' && gone.posts() === 0, 'a missing video posts nothing');
  const down = pretend({ post: made });
  ok((await sendPost(down.f, 'k', reel, read, noWait, async () => { throw new TypeError('network'); })).outcome === 'retry' && down.posts() === 0, 'a video that cannot be handed over posts nothing and is tried again');

  const asset = (status) => reply(200, { data: { assets: { edges: [{ node: { id: 'vid-1', status } }] } } });
  const up = (file, post) => { const p = pretend({ file: () => file, post }); return [p, uploadVideo(p.f, 'k', 'org-1', 'v.mp4', 'https://example.org/v', noWait).catch((e) => e)]; };
  const [p1, id1] = up(reply(200, { id: 'vid-1', status: 'ready' }));
  ok((await id1) === 'vid-1' && p1.calls[0].url === 'https://uploads.buffer.com/uploads/url' && JSON.parse(p1.calls[0].body).metadata.organizationId === 'org-1', 'Buffer fetches the video from the link');
  let n = 0;
  const [, id2] = up(reply(202, { id: 'vid-1', status: 'processing' }), () => asset(++n < 3 ? 'processing' : 'ready'));
  ok((await id2) === 'vid-1' && n === 3, 'a slow video is waited for');
  const [, slow] = up(reply(202, { id: 'vid-1', status: 'processing' }), () => asset('processing'));
  ok((await slow).outcome === 'retry', 'a very slow one is tried again later');
  const [, bad] = up(reply(202, { id: 'vid-1', status: 'processing' }), () => asset('failed'));
  ok((await bad).outcome === 'failed' && /MP4/.test((await bad).message), 'a broken video says what to do');
  const [, no] = up(reply(422, { error: 'x' }));
  ok((await no).outcome === 'failed', 'a video Buffer refuses is not tried again');
}
const check = async (post, last = false) => checkPost(pretend({ post }).f, 'k', 'buf-1', last);
const state = (p) => () => reply(200, { data: { post: p } });
ok((await check(state({ status: 'sent', externalLink: 'https://example.org/p' }))).url === 'https://example.org/p', 'a sent post brings its link');
ok((await check(state({ status: 'sent', externalLink: null }))).outcome === 'sent', 'sent without a link yet');
ok((await check(state({ status: 'sending' }))).outcome === 'later' && (await check(state({ status: 'sending' }), true)).outcome === 'waiting', 'still sending: later, then a person looks');
ok((await check(state({ status: 'error', error: { message: 'Picture too wide' } }))).problem === 'Picture too wide', 'a refusal by the network is passed on');
ok((await check(() => reply(500, {}))).outcome === 'later', 'a failed check changes nothing');
{
  const b = pretend({ post: (calls) => (calls.length === 1
    ? reply(200, { data: { account: { organizations: [{ id: 'org-1' }] } } })
    : reply(200, { data: { channels: [{ id: 'c1', name: 'kitab', displayName: 'Kitab', service: 'instagram', isDisconnected: false },
                                      { id: 'c2', name: 'x', service: 'twitter', isDisconnected: false }] } })) });
  const a = await listAccounts(b.f, 'k');
  ok(a.length === 1 && a[0].channelId === 'c1' && a[0].orgId === 'org-1', 'only Instagram and LinkedIn accounts are listed');
  const e = await listAccounts(pretend({ post: () => reply(401, {}) }).f, 'k').catch((x) => x);
  ok(/refused the key/.test(e.message), 'a wrong key is explained');
}
{
  const numbers = (post) => readStats(pretend({ post }).f, 'k', 'buf-1');
  const r = await numbers(state({ metricsUpdatedAt: '2026-12-29T00:00:00Z', metrics: [{ type: 'reach', value: 120 }, { type: 'engagementRate', value: 4.5 }] }));
  ok(r.stats.reach === 120 && r.stats.engagementRate === 4.5 && r.readAt === '2026-12-29T00:00:00Z', 'stats are read');
  ok((await numbers(state({ metricsUpdatedAt: null, metrics: null }))) === null, 'no stats yet is not zero');
  ok((await numbers(() => reply(500, {}))) === null, 'a failed read saves nothing');
  const denied = await numbers(() => reply(200, { data: { post: null }, errors: [{ message: 'no', extensions: { code: 'FORBIDDEN' } }] })).catch((e) => e);
  ok(denied.message === NO_INSIGHTS, 'a key without the insights permission is explained');
}
console.log(failed ? `${failed} FAILED` : 'ALL PASSED');
process.exit(failed ? 1 : 0);
