/* Made-up blogs in the shape the portal's database returns, and a stand-in for that database. Nothing here is real. */
const T = (t, ...c) => ({ t, c: c.map(x => typeof x === 'string' ? { x } : x) });
export const PHOTO = 'BLG-TESTTESTTEST/11111111-2222-4333-8444-555555555555.webp', DB = 'https://database.test';
export const FULL = { address: 'sample-blog', title: 'Sample: how to write a blog for this page', summary: 'It shows each thing a writer can add, from headings to photos.', cover: PHOTO, coverAlt: 'A sample cover', by: 'Asha Sample', words: 420, publishedAt: '2026-12-28T20:00:00+00:00', updatedAt: '2026-12-29T04:30:00+00:00',
  body: [T('p', 'Open on something you saw. ', { x: 'Then say why it matters.', b: true }), T('h', 'Start with one moment'), T('q', 'One clear moment stays with a reader.'), { t: 'img', path: PHOTO, alt: 'A sample photo' }, T('s', 'Three things help'), T('ul', 'Short paragraphs.'), T('ul', { x: 'Clear headings.', i: true }), T('ol', 'Write.'), T('ol', 'Send it for review.'), T('p', 'A link to ', { x: 'a source', a: 'https://example.org/a?b=1&c=2' }, '.')], sources: [{ url: 'https://example.org/source', title: '' }] };
const EVIL = '"><img src=x onerror=alert(1)><script>alert(1)</script>';
export const HOSTILE = { ...FULL, address: 'hostile', title: EVIL, summary: EVIL, coverAlt: EVIL, by: EVIL, body: [T('p', { x: EVIL, a: 'javascript:alert(1)' }), { t: 'img', path: '../../secret' + EVIL, alt: EVIL }, T('unknown', EVIL)], sources: [{ url: 'javascript:alert(1)', title: EVIL }] };
export const LONG = { ...FULL, address: 'long', title: 'Whathappenswhenateacherwritesaverylongtitle'.repeat(3).slice(0, 120), summary: 'word '.repeat(40), body: [T('h', 'x'.repeat(200)), T('p', 'y'.repeat(300))] };
export const MANY = Array.from({ length: 30 }, (_, i) => ({ ...FULL, address: 'blog-' + (30 - i), title: 'Made-up blog number ' + (30 - i), body: undefined, sources: undefined }));
const seat = (n, name, title, more) => ({ id: 'TS-00000000000' + n, name, title, photoPath: `M-TEST-${n}/11111111-2222-4333-8444-55555555555${n}.jpg`, face: { x: .5, y: .4, size: .3 }, ask: null, ...more });
export const TEAM = [seat(1, 'Asha', 'Chair'), seat(2, 'Ravi', 'Treasurer & Secretary'), seat(3, 'Noor', 'Head of Content Writing, Head of Volunteer Management', { face: null }), seat(4, EVIL, EVIL, { face: { x: '1;}', y: EVIL, size: 9 } }), seat(5, 'Nophoto', 'Coach', { photoPath: null }), seat(6, 'Wrongpath', 'Coach', { photoPath: '../../secret.jpg' }), seat(7, 'Whathappenswhenafirstnameisverylong', 'x'.repeat(90))];
export function database(state) {
  const real = globalThis.fetch; globalThis.fetch = async (u, o = {}) => {
    u = String(u.url || u); if (!u.startsWith(DB)) return real(u, o); state.asked.push(u.slice(DB.length)); if (state.down) throw Error('unreachable');
    if (o.headers?.apikey !== 'public-test-key') return new Response('no', { status: 401 });
    if (u.endsWith('/team_for_volunteers')) return Response.json({ full: false, people: state.team ?? TEAM }); if (/\/storage\/v1\/object\/authenticated\/team-photos\/M-TEST-\d\/[\w-]+\.jpg$/.test(u)) return new Response(state.face || 'face', { headers: { 'content-type': 'image/jpeg' } }); if (u.endsWith('/blog_list')) return Response.json(state.list); if (u.endsWith('/blog_page')) return Response.json(state.pages[JSON.parse(o.body).p_address] ?? null);
    if (u === `${DB}/storage/v1/object/authenticated/blog-photos/${PHOTO}` && state.photo) return new Response(state.photo, { headers: { 'content-type': 'image/webp' } }); return new Response('{}', { status: 400 });
  };
  return state;
}
export function cache() { const m = new Map(); globalThis.caches = { default: { match: async k => m.get(k)?.clone(), put: async (k, r) => void m.set(k, r) } }; return m; }
