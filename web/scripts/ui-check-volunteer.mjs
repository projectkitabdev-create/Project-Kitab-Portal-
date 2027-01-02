/* The volunteer app's browser checks: volunteer.projectkitab.org, on both phone looks. ui-check.mjs
   runs these with its own fake server. Every name, place and number here is made up.
   make() gives each run its own state, so an answer the page sends shows up in what it reads next. */
import { join } from 'node:path';

const UA = {
  laptop: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36',
  ios: 'Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Mobile/15E148 Safari/604.1',
  android: 'Mozilla/5.0 (Linux; Android 16; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36'
};
const HOUR = 3600e3;
// 9:30 in the morning in India, today: "in two hours" is then always still today.
const NOW = Date.parse(`${new Date().toISOString().slice(0, 10)}T04:00:00Z`);
const at = (h) => new Date(NOW + h * HOUR).toISOString();

const volunteer = (over) => ({ volunteerId: 'VOL-SYN1', name: 'Synthetic Volunteer', city: 'Pune', area: 'Kothrud', status: 'approved', under18: false, consent: 'not_needed', consentDueOn: null, askedAt: at(-30), parentEmail: null, phone: '+919000000000', notifyDrives: true, unread: 0, ...over });
const account = (v, over) => ({ ok: true, signupOpen: true, consentDays: 7, volunteer: v, ...over });
const place = (over) => ({ location: '12 Synthetic Lane, Aundh, Pune', lat: null, lng: null, details: 'Bring a pencil.', leadName: 'Synthetic Lead', briefedAt: null,
  brief: { reportingPoint: 'Gate 2', mapUrl: null, dressCode: 'Closed shoes', bring: 'Water bottle', contact: 'Synthetic Lead, 90000 00000', groupUrl: null, notes: 'Class 3, about 30 children.' }, ...over });
const seat = (over) => ({ status: 'going', standby: false, confirmedAt: null, briefedAt: null, lateMinutes: null, arrivedAt: null, leftAt: null, hours: null, outcome: null, feedbackSent: false, hoursReport: null, ...over });
const drive = (id, hours, over = {}) => ({ driveId: id, kind: 'drive', title: 'Reading circle', area: 'Aundh', startsAt: at(hours), endsAt: at(hours + 2), status: 'open', cancelReason: null, placesLeft: 6, canJoin: true, clash: false, mine: null, ...over });
const held = (hours, mine = {}, over = {}) => drive('DRV-1', hours, { mine: seat(mine), place: place(), ...over });
const OTHERS = [drive('DRV-7', 100, { title: 'Story afternoon', area: 'Baner', placesLeft: 2 }), drive('DRV-8', 200, { title: 'Maths games', placesLeft: 0 }), drive('DRV-9', 900, { title: 'Book sorting', placesLeft: null })];

// Made-up people. The public answer has first names only, and no "Ask me about".
const TEAM = [['Synthia Sample-Longsurname', 'Managing Trustee'], ['Testa', 'Executive Council, Partnerships and Fundraising lead'], ['Mockesh Placeholder', 'Operations Director'], ['Fixtura', 'Campaigns lead'], ['Dummia Example', 'Volunteer Management lead'], ['Stubbs', 'Design lead'], ['Samplea', 'Content lead'], ['Proxima', 'Human Resources lead'], ['Nulla', 'Outreach lead']];
const team = (full, n = TEAM.length) => ({ full, people: TEAM.slice(0, n).map(([name, title], i) => ({ id: `TS-${i}`, name: full ? name : name.split(' ')[0], title, photoPath: full && i === 2 ? null : `PK-SYN-${i}/a.jpg`, face: i ? null : { x: 0.75, y: 0.5, size: 0.18 }, ask: full && i !== 3 ? 'Joining, and what to bring on your first drive' : null })) });

const knows = (id, question, also, answer, over = {}) => ({ id, question, also, answer, answerHi: null, source: 'Synthetic guide', sourceUrl: null, starter: true, ...over });
const KIPO = {
  entries: [
    knows('K1', 'What should I bring to a drive?', 'what to wear\nkya lana hai\nक्या लाना है', 'Bring a synthetic bottle.', { answerHi: 'एक बोतल लाएँ।' }),
    knows('K2', 'What if I can’t come?', 'cancel my place\nnahi aa sakta', 'Tap I can’t come on your ticket. <b>Not bold</b>', { sourceUrl: 'https://example.org/guide' }),
    knows('K3', 'How do I get a certificate?', 'certificate kab milega', 'After 10 counted hours.'),
    knows('K4', 'Can I take photos of the children?', 'post photos', 'Ask first.', { starter: false })
  ],
  contacts: [{ name: 'Synthetic Pune Contact With A Long Name', detail: 'Call first', phone: '9000000001', backup: false, local: true }, { name: 'Synthetic Backup', detail: '', phone: '9000000002', backup: true, local: true },
    { name: 'Childline', detail: 'For a child in danger, day or night', phone: '1098', backup: false, local: false }, { name: 'Emergency services', detail: 'Police, fire or ambulance, day or night', phone: '112', backup: false, local: false }]
};

const step = (name, minutes, text) => ({ name, minutes, text });
const four = (word) => [step('Show', 5, `${word} aloud, and point at the words.`), step('Try', 10, 'Read together.'), step('Apply', 10, 'Each child reads one line.'), step('Share', 5, 'Ask what they liked.')];
const lesson = (id, title, topic, ageGroup, over = {}) => ({ versionId: id, itemId: id, kind: 'module', title, topic, ageGroup, goal: 'Each child reads one synthetic line.', bring: 'Two picture books', steps: four('Read'), hindi: null, driveUrl: null, live: true, read: false, ...over });
const LEARN = [
  lesson('LV1', 'Synthetic picture book <b>reading</b>', 'Reading', '5-7', { driveUrl: 'https://drive.google.com/file/d/synthetic', hindi: { title: 'चित्रों वाली किताब', goal: 'हर बच्चा एक पंक्ति पढ़े।', bring: 'दो किताबें', steps: ['ज़ोर से पढ़ें।', 'साथ में पढ़ें।', 'हर बच्चा पढ़े।', 'क्या अच्छा लगा, पूछें।'] } }),
  lesson('LV2', 'Synthetic counting with everyday things that every child can find in the classroom', 'Numbers', '8-10', { driveUrl: 'https://evil.example/x' }), lesson('LV3', 'Synthetic songs', 'Reading', null),
  { ...lesson('LV4', 'Synthetic first drive', '', null), kind: 'instruction', bring: '', steps: [step('Arrive', null, 'Come ten minutes early.')] }
];
const taught = { module: { versionId: 'LV1', title: 'Synthetic picture book <b>reading</b>', read: false } };

/** A small stand-in for the database functions, holding one volunteer and some drives. */
function server(v, drives, totalHours = 0, news = []) {
  const st = { v, drives: structuredClone(drives), totalHours, news, learn: structuredClone(LEARN) };
  const find = (b) => st.drives.find((d) => d.driveId === b.p_drive_id);
  const ok = (f) => (b) => { f(find(b), b); return { ok: true }; };
  return { st, rpcs: {
    my_volunteer: () => account(st.v), volunteer_drives: () => ({ ok: true, totalHours: st.totalHours, drives: st.drives }),
    volunteer_notices: () => st.news, volunteer_notices_read: () => { st.news = st.news.map((n) => ({ ...n, read: true })); return { ok: true }; },
    learn: () => ({ items: st.learn.filter((i) => st.v?.status === 'approved' || i.kind === 'instruction') }),
    learn_read: (b) => { for (const i of st.learn) if (i.versionId === b.p_version_id) i.read = true; for (const d of st.drives) if (d.module?.versionId === b.p_version_id) d.module.read = true; return { ok: true }; },
    team_for_volunteers: () => team(true), kipo: () => KIPO, kipo_vote: { ok: true }, kipo_send_question: { ok: true }, volunteer_save_push: { ok: true }, volunteer_remove_push: { ok: true },
    volunteer_set_reminders: (b) => { st.v = { ...st.v, notifyDrives: b.p_on }; return account(st.v); }, volunteer_set_phone: (b) => { st.v = { ...st.v, phone: `+91${b.p_phone.slice(-10)}` }; return account(st.v); },
    volunteer_report_hours: ok((d) => { d.mine.hoursReport = 'open'; }),
    volunteer_join_drive: (b) => { const d = find(b); const standby = d.placesLeft === 0; d.mine = seat({ standby }); d.canJoin = false; if (!standby) d.place = place(); return { ok: true, standby }; },
    volunteer_leave_drive: ok((d) => { d.mine = null; d.canJoin = true; delete d.place; }),
    volunteer_confirm_drive: ok((d) => { d.mine.confirmedAt = at(0); }), volunteer_read_briefing: ok((d) => { d.mine.briefedAt = at(0); }),
    volunteer_running_late: ok((d, b) => { d.mine.lateMinutes = b.p_minutes; }), volunteer_send_feedback: ok((d) => { d.mine.feedbackSent = true; }),
    volunteer_set_parent_email: (b) => { st.v = { ...st.v, consent: 'email_given', parentEmail: b.p_email }; return account(st.v); },
    volunteer_sign_up: (b) => { st.v = volunteer({ name: b.p_name, city: b.p_city, area: b.p_area, status: 'waiting', under18: !b.p_adult, consent: b.p_adult ? 'not_needed' : 'needed' }); return account(st.v); }
  } };
}

export function volunteerScenarios(OUT) {
  const list = [];
  const both = (name, o) => { for (const os of ['ios', 'android']) list.push({ path: '/', session: true, member: false, host: 'volunteer', clock: at(0), ...o, name: `vol-${os}-${name}`, ua: UA[os], os, act: o.act && ((page, problems, live) => o.act(kit(page, problems, live, os, name))) }); };
  const kit = (page, problems, live, os, name) => {
    const front = page.locator('.covers.on .page, .page:not([inert]):not(.gone)').last();
    const k = {
      page, problems, live, os, front,
      btn: (n) => page.getByRole('button', { name: n, exact: true }),
      tap: async (n) => { await k.btn(n).last().click({ timeout: 4000 }); await page.waitForTimeout(650); },
      see: async (t, why) => { await page.getByText(t, { exact: false }).last().waitFor({ timeout: 4000 }).catch(() => problems.push(why ?? `"${t}" is not shown`)); },
      gone: async (t, why) => { if (await page.getByText(t).filter({ visible: true }).count()) problems.push(why ?? `"${t}" is still shown`); },
      title: async (t) => { await page.getByRole('heading', { level: 1, name: t, exact: true }).first().waitFor({ timeout: 4000 }).catch(() => problems.push(`no "${t}" title`)); },
      sent: (fn) => (page.rpcCalls ?? []).filter((c) => c.name === fn),
      holes: async (n) => { const y = await page.locator('.pages .pun .y').count(); if (y !== n) problems.push(`${y} holes punched, expected ${n}`); },
      shot: (s) => page.screenshot({ path: join(OUT, `vol-${os}-${name}-${s}-${page.viewportSize().width}.png`) })
    };
    return k;
  };
  const me = (v, drives, hours, news) => ({ make: () => server(volunteer(v), drives, hours, news) });
  const wakeUp = (page) => page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));

  both('welcome', { session: false, act: async ({ page, problems, btn, shot }) => {
    await page.waitForTimeout(1000); await shot('first');
    if (await btn('Continue with Google').count() !== 1) problems.push('no Google button');
    await page.locator('.slides').evaluate((e) => e.scrollTo({ left: e.clientWidth * 2, behavior: 'instant' }));
    await page.waitForTimeout(400);
    if (!(await page.getByText('Your ticket guides you').isVisible())) problems.push('the third slide has no text');
    const asked = page.waitForRequest(/auth\/v1\/authorize/, { timeout: 4000 }).catch(() => null);
    await page.route('**/auth/v1/authorize**', (r) => r.fulfill({ status: 204 }));
    await btn('Continue with Google').click();
    const url = (await asked)?.url();
    if (!url?.includes('provider=google') || !decodeURIComponent(url).includes('volunteer.localhost')) problems.push(`Google sign-in would come back to ${url}`);
  } });

  both('signup', { path: '/p/AB12CD3', make: () => server(null, OTHERS), act: async ({ page, problems, tap, btn, title, see, sent, shot }) => {
    await tap('Continue');
    await see('Enter your name'); await see('Choose Yes or No');
    await page.getByLabel('Name').fill('Synthetic <b>Volunteer</b>');
    await page.getByRole('radio', { name: 'Yes' }).click();
    await page.getByLabel('Mobile number').fill('123'); await tap('Continue');
    await see('Enter a 10-digit Indian mobile number');
    await page.getByRole('radio', { name: 'No', exact: true }).click();
    if (await page.getByLabel('Mobile number').count()) problems.push('an under-18 is asked for a phone number');
    await see('7 days to get a parent’s'); await shot('name'); await tap('Continue');
    await tap('Continue'); await see('Enter your city');
    await page.getByLabel('City').fill('Pune'); await page.getByLabel('Area').fill('Kothrud'); await tap('Continue');
    await page.getByRole('radio', { name: 'A friend' }).click(); await tap('Continue');
    await shot('promise');
    // Letting go early must not send it.
    const hold = await btn('Hold to promise').boundingBox();
    await page.mouse.move(hold.x + 60, hold.y + 20); await page.mouse.down(); await page.waitForTimeout(400); await page.mouse.up(); await page.waitForTimeout(300);
    if (sent('volunteer_sign_up').length) problems.push('a short press sent the request');
    await page.mouse.down(); await page.waitForTimeout(1400); await page.mouse.up();
    await title('Request sent');
    const b = sent('volunteer_sign_up').pop()?.body;
    if (b?.p_adult !== false || b?.p_phone !== null || b?.p_heard !== 'friend' || b?.p_link !== 'ab12cd3') problems.push('sign-up sent ' + JSON.stringify(b));
    const opened = sent('link_opened');
    if (opened.length !== 1 || opened[0].body.p_code !== 'ab12cd3') problems.push('the post link was counted as ' + JSON.stringify(opened));
    if (await page.evaluate(() => location.pathname !== '/' || localStorage.getItem('pk-post-link'))) problems.push('the post link is still kept after sign-up');
    await tap('Me');
    await see('Synthetic <b>Volunteer</b>', 'a name with markup is not shown as plain text');
  } });

  const askKipo = async (page, q) => { await page.getByLabel('Ask Kipo a question').fill(q); await page.keyboard.press('Enter'); await page.waitForTimeout(900); };
  both('kipo', { ...me({}, [held(30)]), act: async ({ page, problems, tap, btn, title, see, gone, sent, shot }) => {
    await tap('Ask'); await title('Ask Kipo'); await see('Automated helper'); await page.waitForTimeout(700); await shot('first');
    if (await page.locator('.kintro .chip').count() !== 4) problems.push('the ready questions are wrong');
    if (await page.locator('.kspr').getAttribute('data-at') !== 'hello') problems.push('Kipo does not say hello');
    await tap('What should I bring to a drive?'); await see('Bring a synthetic bottle.'); await see('From Synthetic guide');
    await tap('Yes'); await see('Glad it helped.');
    if (JSON.stringify(sent('kipo_vote').map((c) => c.body)) !== '[{"p_entry_id":"K1","p_helpful":true}]') problems.push('the vote sent ' + JSON.stringify(sent('kipo_vote')));
    await askKipo(page, 'क्या लाना है'); await see('एक बोतल लाएँ।');
    await askKipo(page, 'nahi aa sakta'); await see('<b>Not bold</b>', 'markup in an answer is not shown as text'); await shot('chat');
    await askKipo(page, 'kya khana milega'); await see('I don’t know that one');
    await tap('Send to the team'); await see('Sent to the team, without your name');
    if (JSON.stringify(sent('kipo_send_question').map((c) => c.body)) !== '[{"p_question":"kya khana milega"}]') problems.push('sent ' + JSON.stringify(sent('kipo_send_question')));
    await askKipo(page, 'what is Priya\'s phone number'); await see('I can’t share anyone’s details');
    await askKipo(page, 'a child is bleeding <img src=x onerror=alert(1)>');
    const calls = await page.locator('.urgent').last().locator('a').evaluateAll((l) => l.map((a) => a.getAttribute('href')));
    if (calls.length !== 5 || calls[0] !== 'tel:112' || !calls.includes('tel:9000000000')) problems.push('for danger he shows ' + calls);
    await shot('danger');
    await askKipo(page, 'when is my next drive'); await tap('Open this drive'); await see('Gate 2'); await btn('Back').click(); await page.waitForTimeout(600);
    await see('when is my next drive', 'the chat was lost'); await tap('Today'); await tap('Ask'); await see('when is my next drive', 'the chat was lost after changing tabs');
    await btn('Who to call').click(); await page.waitForTimeout(900); await see('call the emergency number first');
    const box = await page.getByLabel('Ask Kipo a question').boundingBox(); const tabs = await page.locator('.tg').boundingBox();
    if (page.viewportSize().width < 900 && box.y + box.height > tabs.y) problems.push('the question box is under the tabs');
    if ((page.rpcCalls ?? []).some((c) => JSON.stringify(c.body ?? {}).includes('bleeding'))) problems.push('a private question left the phone');
  } });
  /* Every change of reaction must be a movement: no two pictures in a row may differ as much as a straight cut. */
  both('kipo-moves', { ...me({}, [held(30)]), act: async ({ page, problems, tap, shot }) => {
    await tap('Ask'); await page.waitForFunction(() => document.querySelector('.kspr')?.dataset.at === 'hello');
    await page.evaluate(async () => {
      const read = (src) => { const c = document.createElement('canvas'); c.width = 85; c.height = 81; const x = c.getContext('2d', { willReadFrequently: true }); return (s = src) => { x.clearRect(0, 0, 85, 81); x.drawImage(s, 0, 0, 85, 81); return x.getImageData(0, 0, 85, 81).data; }; };
      const apart = (a, b) => { let n = 0; for (let i = 0; i < a.length; i++) n += Math.abs(a[i] - b[i]); return n / a.length; };
      const still = async (f) => { const i = new Image(); i.src = `/kipo/still-${f}.webp`; await i.decode(); return read(i)(); };
      const at = { idle: await still('idle'), listening: await still('listening'), thinking: await still('thinking'), sorry: await still('sorry'), celebrate: await still('celebrate') };
      window.kipoCut = Math.min(apart(at.idle, at.listening), apart(at.thinking, at.sorry), apart(at.idle, at.celebrate));
      const el = document.querySelector('.kspr'); const now = read(el.firstChild); let last = now(); window.kipoLog = [];
      const step = () => { const next = now(); window.kipoLog.push([Math.round(performance.now()), el.dataset.at, el.dataset.face, Number(apart(last, next).toFixed(2))]); last = next; requestAnimationFrame(step); };
      requestAnimationFrame(step);
    });
    const until = (f) => page.waitForFunction((w) => document.querySelector('.kspr').dataset.at === w, f, { timeout: 8000 }).catch(() => problems.push('Kipo never got to ' + f));
    const box = page.getByLabel('Ask Kipo a question');
    await box.fill('kya'); await until('listening'); await page.waitForTimeout(500);
    await box.fill(''); await page.waitForTimeout(260); await box.fill('kya lana hai'); await until('listening');   // turns round halfway
    await page.keyboard.press('Enter'); await until('answering'); await page.waitForTimeout(500);
    await tap('No'); await until('sorry'); await shot('sorry'); await until('idle');
    await box.fill('someone is bleeding'); await page.waitForTimeout(700); await page.keyboard.press('Enter'); await until('serious');
    const { log, cut } = await page.evaluate(() => ({ log: window.kipoLog, cut: window.kipoCut }));
    const worst = [...log].sort((x, y) => y[3] - x[3])[0];
    console.log(`    Kipo: a straight cut is ${cut.toFixed(1)}, his biggest step was ${worst[3]} (${worst[1]} to ${worst[2]}), ${log.length} pictures`);
    if (worst[3] > cut * 0.6) problems.push(`Kipo jumps: ${JSON.stringify(worst)} against ${cut.toFixed(1)} for a cut`);
    if (process.env.KIPO_LOG) console.log(log.filter((l) => l[3] > cut * 0.35).map(String).join('\n'));
  } });
  both('kipo-calm', { ...me({}, [held(30)]), act: async ({ page, problems, tap }) => {
    const fetched = []; page.on('request', (r) => { if (/\/kipo\//.test(r.url())) fetched.push(new URL(r.url()).pathname); });
    await page.emulateMedia({ reducedMotion: 'reduce' }); await tap('Ask');
    const until = (f) => page.waitForFunction((w) => document.querySelector('.kspr')?.dataset.at === w, f, { timeout: 6000 }).catch(() => problems.push('Kipo never got to ' + f));
    await until('hello'); await page.getByLabel('Ask Kipo a question').fill('someone is bleeding'); await page.keyboard.press('Enter'); await until('serious');
    if (fetched.some((p) => !p.includes('/still-'))) problems.push('he moves with reduced motion: ' + fetched);
  } });
  both('kipo-empty', { make: () => { const s = server(volunteer(), [held(30)]); s.rpcs.kipo = () => ({ entries: [], contacts: [] }); return s; }, act: async ({ page, problems, tap, see, shot }) => {
    await tap('Ask'); await see('still preparing my answers'); await shot('first');
    await askKipo(page, 'someone fainted');
    if (!(await page.locator('.urgent a[href="tel:112"]').count())) problems.push('no emergency number without saved answers');
  } });
  both('kipo-waiting', { ...me({ status: 'waiting' }, OTHERS), act: async ({ problems, btn }) => { if (await btn('Ask').count()) problems.push('Kipo is offered before approval'); } });

  // A phone that can show notifications gets a fifth step; the phone's own question comes after the tap.
  const PUSH = () => {
    let on = false; let permission = 'default';
    const sub = { endpoint: 'https://fcm.googleapis.com/fcm/send/synthetic', options: {}, getKey: () => new Uint8Array(65).buffer, unsubscribe: async () => { on = false; return true; } };
    const reg = { pushManager: { getSubscription: async () => (on ? sub : null), subscribe: async () => { on = true; return sub; } }, update: async () => undefined };
    class FakeNotification { static get permission() { return permission; } static async requestPermission() { permission = 'granted'; return permission; } }
    Object.defineProperty(window, 'Notification', { value: FakeNotification, configurable: true });
    Object.defineProperty(window, 'PushManager', { value: class {}, configurable: true });
    Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: { ready: Promise.resolve(reg), getRegistration: async () => reg, register: async () => reg, addEventListener: () => undefined, controller: null } });
  };
  list.push({ name: 'vol-android-notify', path: '/', session: true, member: false, host: 'volunteer', clock: at(0), ua: UA.android, os: 'android', init: PUSH, make: () => server(null, OTHERS), act: async (page, problems, live) => {
    const k = kit(page, problems, live, 'android', 'notify');
    await page.getByLabel('Name').fill('Synthetic Volunteer'); await page.getByRole('radio', { name: 'Yes' }).click(); await page.getByLabel('Mobile number').fill('9000000000'); await k.tap('Continue');
    await page.getByLabel('City').fill('Pune'); await page.getByLabel('Area').fill('Kothrud'); await k.tap('Continue');
    await page.getByRole('radio', { name: 'A friend' }).click(); await k.tap('Continue');
    const hold = await k.btn('Hold to promise').boundingBox();
    // A real finger: when it lifts, the browser clicks whatever is there by then ("Not now").
    const finger = await page.context().newCDPSession(page);
    await finger.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: hold.x + hold.width / 2, y: hold.y + hold.height / 2 }] });
    await page.waitForTimeout(2000);
    await finger.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await page.waitForTimeout(500);
    await k.title('Hear from us'); await k.shot('ask');
    if (k.sent('volunteer_save_push').length) problems.push('notifications were turned on without asking');
    await k.tap('Turn on notifications'); await k.title('Request sent'); await k.see('We’ll send a notification');
    if (k.sent('volunteer_save_push').length < 1) problems.push('the phone was not saved');
    await k.tap('Me'); await page.getByRole('button', { name: /Notifications/ }).click(); await page.waitForTimeout(600); await k.shot('settings');
    await page.getByRole('switch', { name: /Drive reminders/ }).click(); await page.waitForTimeout(400);
    if (k.sent('volunteer_set_reminders').pop()?.body.p_on !== false) problems.push('reminders were not switched off');
    await page.getByRole('switch', { name: /On this phone/ }).click(); await page.waitForTimeout(500);
    if (k.sent('volunteer_remove_push').length !== 1) problems.push('the phone was not removed');
  } });

  // Updates: the newest unread one is on Today; reading the list clears it.
  const NEWS = [{ id: 'VNT-2', kind: 'changed', title: 'Your drive has changed', body: '"Reading circle": Sat 26 Dec, 10:00 am, Aundh. Check your ticket for the time and place.', driveId: 'DRV-1', at: at(-1), read: false },
    { id: 'VNT-1', kind: 'account', title: 'You’re in', body: 'The team approved your request. Choose your first drive.', driveId: null, at: at(-40), read: true }];
  both('updates', { ...me({ unread: 1 }, [held(26)], 0, NEWS), act: async ({ page, live, problems, tap, title, see, sent, shot }) => {
    await page.getByRole('button', { name: /Your drive has changed/ }).click(); await page.waitForTimeout(700); await title('Updates'); await see('Choose your first drive'); await shot('list');
    if (sent('volunteer_notices_read').length !== 1) problems.push('the updates were not marked as read');
    await page.getByRole('button', { name: /Your drive has changed/ }).last().click(); await page.waitForTimeout(700); await title('Reading circle');
    await page.locator('.over .rnd').last().click(); await page.waitForTimeout(600); await page.locator('.over .rnd').last().click(); await page.waitForTimeout(600);
    if (await page.locator('.page:not(.over)').getByText('Your drive has changed').count()) problems.push('a read update is still on Today');
    live.st.news = [{ ...NEWS[1], id: 'VNT-3', title: 'A synthetic new update', read: false }, ...live.st.news]; await wakeUp(page); await page.waitForTimeout(500);
    if (!(await page.locator('.toast.on').getByText('A synthetic new update').count())) problems.push('no banner for a new update');
    await tap('Me'); await see('1 new'); await page.getByRole('button', { name: /Notifications/ }).click(); await page.waitForTimeout(600); await title('Notifications'); await shot('settings');
  } });

  both('report', { ...me({}, [held(-50, { confirmedAt: at(-70), outcome: 'no_show' }, { status: 'completed', place: undefined })]), act: async ({ page, problems, tap, see, sent, shot }) => {
    await tap('Me'); await page.getByRole('button', { name: /Past drives/ }).click(); await page.waitForTimeout(600); await see('Marked absent'); await shot('past');
    await page.getByRole('button', { name: /Report a mistake/ }).click(); await page.waitForTimeout(600);
    await tap('Send report'); await see('Say what is wrong');
    await page.getByLabel('What’s wrong').fill('I was there from the start.'); await shot('form'); await tap('Send report'); await see('You reported a mistake');
    if (sent('volunteer_report_hours').pop()?.body.p_message !== 'I was there from the start.') problems.push('the report was not sent');
  } });

  both('phone', { ...me({ under18: true, consent: 'agreed', phone: null }, []), act: async ({ page, tap, see, sent, problems }) => {
    await tap('Pick my first drive'); await tap('Me'); await page.getByRole('button', { name: /My details/ }).click(); await page.waitForTimeout(600); await page.getByRole('button', { name: /Add your mobile number/ }).click(); await page.waitForTimeout(600);
    await page.getByLabel('Mobile number').fill('123'); await tap('Save'); await see('Enter a 10-digit Indian mobile number');
    await page.getByLabel('Mobile number').fill('9000000001'); await tap('Save'); await see('+919000000001');
    if (sent('volunteer_set_phone').length !== 1) problems.push('the number was not sent once');
  } });

  // The parent's page: no account, and the code never leaves the part after #.
  const consent = (state) => () => { let s = state; return { st: {}, rpcs: { consent_view: () => ({ state: s, name: 'Kiran' }), consent_answer: (b) => { s = b.p_agree ? 'agreed' : 'refused'; return { state: s, name: 'Kiran' }; } } }; };
  both('consent', { path: '/parent#' + 'a'.repeat(64), session: false, make: consent('ask'), act: async ({ page, problems, tap, title, see, sent, shot }) => {
    await title('Can Kiran volunteer with Project Kitab?'); await shot('ask');
    await tap('I agree'); await see('Enter your name'); await page.getByLabel('Your name').fill('Synthetic Parent');
    await tap('I agree'); await see('Tick the box'); await page.getByRole('checkbox').check(); await page.waitForTimeout(100); await shot('form'); await tap('I agree');
    await title('Thank you. Kiran can volunteer');
    const b = sent('consent_answer')[0]?.body;
    if (sent('consent_answer').length !== 1 || b.p_agree !== true || b.p_guardian !== true || b.p_code.length !== 64) problems.push('the answer sent ' + JSON.stringify(b));
    await tap('I’ve changed my mind'); await see('delete their account within a day'); await tap('Go back'); await tap('I’ve changed my mind'); await tap('Yes, delete the account'); await title('We’ve stopped it');
  } });
  both('consent-gone', { path: '/parent#nonsense', session: false, make: () => ({ st: {}, rpcs: { consent_view: () => ({ state: 'gone' }) } }), act: ({ title }) => title('This link can’t be used') });

  const soon = { volunteer_coming_soon: true, team_for_volunteers: () => team(false), my_volunteer: account(null, { signupOpen: false }) };
  both('soon', { session: false, rpcs: soon, act: async ({ page, problems, tap, title, see, btn, shot }) => {
    await title('Good for one reading drive'); await see('Coming soon');
    if (!await page.getByRole('img', { name: 'Project Kitab' }).evaluate((i) => i.naturalWidth > 0)) problems.push('the Project Kitab logo did not load');
    if (await page.locator('.soon-stub b').evaluate((b) => { const c = getComputedStyle(b); return parseFloat(c.fontSize) < 36 || !c.fontFamily.includes('Archivo'); })) problems.push('Coming soon is not in the large title lettering');
    await tap('Choose'); await see('Pick a drive near you');
    if (await page.locator('.soon-holes .done').count() !== 2 && await page.locator('.soon-holes .done').count() !== 1) problems.push('the hole was not punched');
    if (!await btn('Member sign in').isVisible()) problems.push('no way in for members');
    if (await page.getByText('Continue with Google').count()) problems.push('volunteer sign-up shows');
    // Focusing a hole must not scroll the paper inside its own edges.
    if (await page.locator('.soon-main .soon-face').evaluate((f) => { f.scrollTop = 80; return f.scrollTop; })) problems.push('the ticket scrolls inside itself');
    await shot('hole');
    const wall = page.getByRole('region', { name: 'Meet the team' });
    if (await wall.locator('li').count() !== 9) problems.push('the team wall does not show all nine people');
    if (await wall.locator('img').evaluateAll((l) => l.filter((i) => !i.naturalWidth).length)) problems.push('a team photo did not load');
    // Everyone is the same size, names stay off the photos, and a found face is brought to the middle.
    const sizes = await wall.locator('.tphoto').evaluateAll((l) => l.map((e) => Math.round(e.getBoundingClientRect().width)));
    if (Math.max(...sizes) - Math.min(...sizes) > 1) problems.push(`team photos differ in size: ${sizes}`);
    const at = await wall.locator('.tphoto').first().evaluate((e) => { const t = e.getBoundingClientRect(), i = e.firstElementChild.getBoundingClientRect(); return [(i.left + i.width * 0.75 - t.left) / t.width, (i.top + i.height * 0.5 - t.top) / t.height, i.width / t.width]; });
    if (Math.abs(at[0] - 0.5) > 0.02 || Math.abs(at[1] - 0.46) > 0.02 || at[2] < 1.9) problems.push(`the face is not centred: ${at.map((v) => v.toFixed(2))}`);
    if (await wall.locator('li').evaluateAll((l) => l.some((li) => { const p = li.firstElementChild.getBoundingClientRect(), c = li.lastElementChild.getBoundingClientRect(); return c.top < p.bottom - 1 || Math.abs(p.width - p.height) > 1; }))) problems.push('a name covers a photo, or a photo is not square');
    // Room under the ticket, a button that glides down, and people who rise once and stay.
    const gap = await wall.evaluate((w) => w.offsetTop - (document.querySelector('.soon-stub').getBoundingClientRect().bottom + document.querySelector('.soon').scrollTop));
    if (gap < 140) problems.push(`only ${Math.round(gap)}px between the ticket and the team`);
    if (!await wall.locator('li[data-rise=wait]').count()) problems.push('nobody waits to rise');
    await page.locator('.soon').evaluate((e) => { e.scrollTop = e.scrollHeight > e.clientHeight ? document.querySelector('.teamwall').offsetTop - e.clientHeight * 0.55 : 0; }); await page.waitForTimeout(900); await shot('half');
    await page.locator('.soon').evaluate((e) => { e.scrollTop = 0; }); await btn('Meet the team').click(); await page.waitForTimeout(1600);
    const top = await wall.evaluate((w) => w.getBoundingClientRect().top); if (Math.abs(top) > 90) problems.push(`the button stops ${Math.round(top)}px from the team`);
    await shot('team'); await page.locator('.soon').evaluate((e) => { e.scrollTop = e.scrollHeight; }); await page.waitForTimeout(1200);
    if (await wall.locator('li').evaluateAll((l) => l.some((e) => getComputedStyle(e).opacity !== '1'))) problems.push('someone in the team stays hidden');
    await page.locator('.soon').evaluate((e) => { e.scrollTop = 0; }); await page.waitForTimeout(200); await shot('gap');
    // The ticket is a thing to hold: it follows a drag, swings back, and its stub tears off and goes back on.
    const moved = (s) => page.locator(s).evaluate((e) => e.style.transform);
    const drag = async (s, dx, dy) => { const r = await page.locator(s).boundingBox(); const [x, y] = [r.x + r.width / 2, r.y + r.height / 2]; await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x + 8, y); for (let i = 1; i <= 6; i++) await page.mouse.move(x + 8 + (dx * i) / 6, y + (dy * i) / 6); await page.waitForTimeout(80); };
    await drag('.soon-txt h1', 60, 50);
    if (!(await moved('.soon-tk')).includes('translate3d(60px, 50px')) problems.push(`the ticket does not follow a drag: ${await moved('.soon-tk')}`);
    await page.mouse.up(); await page.mouse.move(2, 2); await page.waitForTimeout(3000);
    if (await moved('.soon-tk')) problems.push(`the ticket did not come back: ${await moved('.soon-tk')}`);
    await drag('.soon-stub b', 80, 90); await page.mouse.up(); await page.waitForTimeout(1500);
    if (!await page.locator('.soon.torn').count()) problems.push('the stub does not tear off');
    if (await page.locator('.soon').evaluate((e) => e.scrollWidth > e.clientWidth)) problems.push('a torn stub makes the page scroll sideways');
    await shot('torn');
    await page.locator('.soon-stub b').click(); await page.waitForTimeout(300);
    if (await page.locator('.soon.torn').count()) problems.push('a tap does not put the stub back');
  } });
  both('soon-noteam', { session: false, rpcs: { ...soon, team_for_volunteers: { full: false, people: [] } }, act: async ({ page, title, problems }) => { await title('Good for one reading drive'); if (await page.getByText('Meet the team').count()) problems.push('an empty team still shows a heading'); } });
  both('soon-few', { session: false, rpcs: { ...soon, team_for_volunteers: () => team(false, 3) }, act: async ({ page, see, shot }) => { await see('Synthia'); await page.locator('.soon').evaluate((e) => { e.scrollTop = 9999; }); await page.waitForTimeout(400); await shot('team'); } });
  list.push({ name: 'vol-laptop-look', path: '/', session: false, member: false, host: 'volunteer', clock: at(0), ua: UA.laptop, os: 'ios', rpcs: soon, act: async (page, problems) => { if (!await page.locator('.soon.ios').count()) problems.push('a Windows laptop does not get the iPhone look'); } });
  both('soon-stranger', { member: false, rpcs: soon, act: async ({ title, see, btn, problems }) => { await title('Good for one reading drive'); await see('isn’t a member account'); if (!await btn('Use another account').isVisible()) problems.push('no way to change account'); } });
  both('soon-member', { member: true, rpcs: { ...soon, team_for_volunteers: () => team(true) }, act: async ({ page, problems, tap, see, shot }) => {
    await see('Preview with made-up drives'); await see('Reading circle'); await shot('today');
    const side = page.getByRole('complementary', { name: 'Meet the team' });
    if (page.viewportSize().width >= 1000) {
      if (!(await side.innerText()).includes('Dummia Example')) problems.push('the team panel does not open on the Volunteer Management lead');
      await side.getByRole('button', { name: /^Mockesh/ }).click();
      if (!(await side.innerText()).includes('Operations Director')) problems.push('picking a face does not show the person');
      await shot('panel');
    } else if (await side.count()) problems.push('the team panel shows on a phone');
    await tap('Drives'); await see('Story afternoon'); await shot('drives');
    await tap('Me'); await see('Sample Volunteer');
    const sent = (page.rpcCalls ?? []).map((c) => c.name).filter((n) => /^volunteer_(?!coming_soon)/.test(n));
    if (sent.length) problems.push(`the preview called the server: ${sent}`);
  } });
  // A shared drive link, before and after signing in.
  const link = (over) => ({ drive_preview: { state: 'open', kind: 'drive', area: 'Aundh, Pune', on: at(100).slice(0, 10), placesLeft: 6, signupOpen: true, ...over } });
  const LINK = { path: '/d/DRV-7', session: false };
  both('link', { ...LINK, rpcs: link(), act: async ({ page, problems, title, see, btn, shot }) => {
    await title('Reading drive in Aundh, Pune'); await see('6 places left'); await shot('open');
    if (!await btn('Join with Google').isVisible()) problems.push('no way to join');
    if (page.rpcCalls.find((c) => c.name === 'drive_preview')?.body.p_drive_id !== 'DRV-7') problems.push('asked for the wrong drive');
    await page.route('**/auth/v1/authorize**', (r) => r.fulfill({ contentType: 'text/html', body: 'Google' }));
    await btn('Join with Google').click(); await page.waitForURL('**/auth/v1/authorize**'); await page.goBack(); await title('Reading drive in Aundh, Pune');
    if (!(await page.evaluate(() => localStorage.getItem('pk-volunteer-drive')))?.includes('DRV-7')) problems.push('the drive is forgotten while signing in');
  } });
  both('link-soon', { ...LINK, rpcs: { ...soon, ...link({ signupOpen: false, area: 'Sector 56 and the Synthetic Extension Beyond It, Gurugram Metropolitan Area', placesLeft: null }) }, act: async ({ page, problems, see, btn, shot }) => {
    await see('Volunteer sign-up opens soon.'); await see('Places open'); await shot('soon');
    if (await btn('Join with Google').count()) problems.push('offers to join while sign-up is off');
  } });
  both('link-full', { ...LINK, rpcs: link({ placesLeft: 0, kind: 'event' }), act: async ({ title, see }) => { await title('Event in Aundh, Pune'); await see('You can join the waitlist'); } });
  both('link-over', { ...LINK, rpcs: link({ state: 'over' }), act: async ({ see, btn, problems }) => { await see('This one is over'); if (await btn('Join with Google').count()) problems.push('offers to join a past drive'); } });
  both('link-gone', { ...LINK, rpcs: { drive_preview: { state: 'gone' } }, act: ({ title }) => title('This link doesn’t open a drive') });
  both('link-member', { path: '/d/DRV-7', member: true, rpcs: link(), act: async ({ page, problems }) => {
    if (await page.getByRole('link', { name: 'Open it in the member portal' }).getAttribute('href') !== 'https://portal.projectkitab.org/drives?drive=DRV-7') problems.push('a member is sent to the wrong place');
  } });
  // The drives' photos: on the ticket, the cards, the list and the drive's page. One has none and keeps its drawing.
  both('photos', { ...me({}, [held(20, {}, { cover: 'DRV-1/a.webp' }), ...OTHERS.map((d, i) => (i < 2 ? { ...d, cover: `${d.driveId}/a.webp` } : d))]), init: () => localStorage.setItem('pk-volunteer-welcomed', 'VOL-SYN1'),
    act: async ({ page, problems, tap, shot }) => {
      const drawn = (sel) => page.locator(`${sel} .dphoto`).evaluateAll((l) => l.filter((i) => i.complete && i.naturalWidth && Math.abs(i.getBoundingClientRect().width - i.parentElement.getBoundingClientRect().width) < 2).length);
      await page.waitForTimeout(700);
      if (await drawn('.tart') < 1) problems.push('the ticket has no photo');
      await shot('ticket');
      await tap('Drives');
      await page.waitForTimeout(700);
      const n = await page.locator('.top [data-a="open:drive:DRV-7"] .dphoto, [data-a="open:drive:DRV-7"] .dphoto').count();
      if (!n) problems.push('the drives list has no photo');
      if (await page.locator('[data-a="open:drive:DRV-9"] .dphoto').count()) problems.push('a drive without a photo shows one');
      await shot('list');
      await page.locator('[data-a="open:drive:DRV-7"]').first().click();
      await page.waitForTimeout(900);
      if (await drawn('.hart') < 1) problems.push('the drive page has no photo');
    } });
  both('link-volunteer', { path: '/d/DRV-7', ...me({}, OTHERS), init: () => localStorage.setItem('pk-volunteer-welcomed', 'VOL-SYN1'), act: async ({ page, problems, title, see }) => {
    await title('Story afternoon'); await see('Baner');
    if (new URL(page.url()).pathname !== '/') problems.push('the link stays in the address');
    if (await page.evaluate(() => localStorage.getItem('pk-volunteer-drive'))) problems.push('the drive would open again next time');
  } });
  both('link-welcome', { path: '/d/DRV-7', ...me({}, OTHERS), act: async ({ title, tap, page }) => { await title('You’re in, Synthetic'); await page.locator('.covers .btn').first().click(); await page.waitForTimeout(900); await title('Story afternoon'); } });
  both('link-waiting', { path: '/d/DRV-7', ...me({ status: 'waiting' }, OTHERS), act: async ({ page, problems, title }) => {
    await title('Story afternoon');
    if (!await page.evaluate(() => localStorage.getItem('pk-volunteer-drive'))) problems.push('the drive is forgotten before they are approved');
  } });
  both('link-closed-to-them', { path: '/d/DRV-GONE', ...me({}, OTHERS), init: () => localStorage.setItem('pk-volunteer-welcomed', 'VOL-SYN1'), act: ({ see }) => see('That drive is over or no longer open to volunteers.') });
  both('closed', { rpcs: { my_volunteer: account(null, { signupOpen: false }) }, act: ({ title }) => title('Sign-up isn’t open yet') });
  both('member', { member: true, act: async ({ page, title, problems }) => { await title('You’re a member'); if (await page.getByRole('link', { name: 'Open the member portal' }).getAttribute('href') !== 'https://portal.projectkitab.org') problems.push('no link to the member portal'); } });
  both('approved', { ...me({}, OTHERS), act: async ({ page, title, tap, shot }) => { await title('You’re in, Synthetic'); await shot('cover'); await tap('Pick my first drive'); await title('Drives'); await page.reload(); await page.waitForTimeout(900); await title('Hello, Synthetic'); } });
  both('waiting', { ...me({ status: 'waiting' }, OTHERS), act: async ({ page, title, tap, problems }) => {
    await title('Request sent'); await tap('Drives'); await page.getByRole('button', { name: /Story afternoon/ }).click(); await page.waitForTimeout(700);
    if (!(await page.getByRole('button', { name: 'Waiting for approval' }).isDisabled())) problems.push('a waiting volunteer can press join');
  } });
  both('declined', { ...me({ status: 'declined' }, []), act: ({ title }) => title('We can’t take your request forward') });
  both('paused', { ...me({ status: 'paused' }, OTHERS), act: ({ see }) => see('Your account is paused') });

  // Taking a place, then giving it up; a full drive gives the waitlist.
  both('join', { ...me({}, OTHERS), act: async ({ page, live, problems, tap, title, see, shot, holes, front }) => {
    await tap('Pick my first drive');
    await page.getByRole('button', { name: /Story afternoon/ }).click(); await page.waitForTimeout(700);
    await see('You’ll see the address once you have a place'); await shot('drive');
    await tap('Take a place'); await title('You have a place'); await page.waitForTimeout(1100); await shot('booked');
    await tap('See your ticket'); await title('Your next drive'); await holes(1); await shot('ticket');
    await tap('I can’t come'); await see('Give up your place?'); await shot('alert'); await tap('Keep my place');
    if (!live.st.drives[0].mine) problems.push('keeping the place gave it up');
    await tap('I can’t come'); await tap('Give it up'); await see('Your place is free for someone else');
    await tap('Drives'); await page.getByRole('button', { name: /Maths games/ }).click(); await page.waitForTimeout(700);
    await tap('Join the waitlist'); await see('You’re on the waitlist');
    await front.getByRole('button', { name: 'Back' }).click(); await page.waitForTimeout(700);
    await page.getByRole('button', { name: /Book sorting/ }).getByText('Places open').waitFor({ timeout: 2000 }).catch(() => problems.push('a drive with no limit does not say places are open'));
  } });

  // The ticket from "are you coming" to ready, one hole at a time.
  both('confirm', { ...me({}, [held(26), ...OTHERS]), act: async ({ page, problems, os, tap, title, see, shot, holes, sent }) => {
    await title('Tomorrow'); await holes(1); await shot('ask'); await tap('I’m coming'); await holes(2); await see('Read your briefing');
    await tap('Open the briefing'); await see('Gate 2');
    const href = await page.getByRole('link', { name: 'Get directions' }).last().getAttribute('href');
    if (!href?.startsWith('https://www.google.com/maps/')) problems.push(`directions go to ${href}`);
    await shot('brief');
    for (let i = 0; i < 4; i++) await tap('Next');
    if (await page.getByRole('link', { name: 'Call now' }).getAttribute('href') !== 'tel:9000000000') problems.push('the phone number is not callable');
    await tap('I’ve read it'); await see('You’re all set'); await holes(3);
    if (sent('volunteer_read_briefing').length !== 1) problems.push('the briefing answer was not sent once');
    if (os === 'android') {
      // The phone's own Back closes what is open, one at a time, before leaving.
      await tap('Briefing'); await page.goBack(); await page.waitForTimeout(500); await title('Tomorrow');
      await tap('Me'); await page.goBack(); await page.waitForTimeout(500); await title('Tomorrow');
    }
  } });

  // The day itself: late, then checked in by the drive lead while the ticket is open.
  both('day', { ...me({}, [held(2, { confirmedAt: at(-20), briefedAt: at(-19) })]), act: async ({ page, live, problems, tap, title, see, shot, holes, sent }) => {
    await title('Today'); await see('Find Synthetic Lead'); await shot('day');
    await tap('Running late'); await see('How late will you be?'); await shot('late');
    await page.getByRole('button', { name: 'About 20 minutes' }).click(); await page.waitForTimeout(700);
    await see('knows you’ll be about 20 minutes late');
    if (sent('volunteer_running_late').pop()?.body.p_minutes !== 20) problems.push('the wrong lateness was sent');
    live.st.drives[0].mine.arrivedAt = at(1.9); await wakeUp(page); await page.waitForTimeout(1000);
    await title('You’re here'); await holes(4); await shot('in');
    if (!(await page.locator('.tk.torn').count())) problems.push('the stub did not tear off');
    await tap('How a lesson runs'); await see('Each child reads one line');
  } });

  both('after', { ...me({}, [held(-3, { confirmedAt: at(-30), briefedAt: at(-30), arrivedAt: at(-3), leftAt: at(-1), hours: 2, outcome: 'counted' }, { status: 'completed' }), ...OTHERS], 2), act: async ({ page, problems, tap, title, see, sent, shot }) => {
    await title('Well done'); await tap('Give feedback');
    if (!(await page.getByRole('button', { name: 'Choose 1 to 5' }).isDisabled())) problems.push('feedback can be sent with no rating');
    await page.getByRole('radio', { name: '4 out of 5' }).click(); await page.getByRole('button', { name: 'Great drive lead' }).click(); await page.getByRole('button', { name: 'We needed more books' }).click();
    await page.getByLabel('What could be better?').fill('Synthetic note'); await shot('form'); await tap('Send feedback');
    await title('Thank you for coming'); await shot('thanks'); await tap('Back to Today');
    const b = sent('volunteer_send_feedback').pop()?.body;
    if (b?.p_rating !== 4 || b.p_went_well !== 'Great drive lead.' || b.p_improve !== 'We needed more books. Synthetic note') problems.push('feedback sent ' + JSON.stringify(b));
    await tap('Me'); await page.getByRole('button', { name: /Past drives/ }).click(); await page.waitForTimeout(600); await see('2 hours');
  } });

  both('parent', { ...me({ under18: true, consent: 'needed', consentDueOn: at(120).slice(0, 10) }, [held(26)]), act: async ({ page, tap, see, sent, problems, shot }) => {
    await see('5 days left'); await shot('today'); await page.getByRole('button', { name: /Add a parent/ }).click(); await page.waitForTimeout(600);
    await page.getByLabel('Their email').fill('founder@example.org'); await tap('Save the email'); await see('This is your own email');
    await page.getByLabel('Their email').fill('parent.with.a.long.address@synthetic-example.org'); await tap('Save the email'); await see('Waiting for your parent or guardian'); await see('We’ll write to them soon');
    if (sent('volunteer_set_parent_email').length !== 1) problems.push('the parent email was not sent once');
  } });

  both('learn', { ...me({}, [held(26, { confirmedAt: at(-1), briefedAt: at(-1) }, taught), ...OTHERS]), act: async ({ page, problems, tap, btn, title, see, gone, sent, shot }) => {
    await see('Read your module'); await shot('ticket'); await tap('Read the module'); await title('Synthetic picture book <b>reading</b>'); await see('Two picture books'); await shot('module');
    const link = page.getByRole('link', { name: 'Open the full module' });
    if (await link.getAttribute('href') !== 'https://drive.google.com/file/d/synthetic') problems.push('the full module is not linked');
    await page.getByRole('radio', { name: 'हिन्दी' }).click(); await title('चित्रों वाली किताब'); await see('साथ में पढ़ें'); await shot('hindi');
    await page.getByRole('radio', { name: 'English' }).click(); await tap('I’ve read it');
    if (sent('learn_read').length !== 1 || sent('learn_read')[0].body.p_version_id !== 'LV1') problems.push('reading sent ' + JSON.stringify(sent('learn_read').map((c) => c.body)));
    await see('You’re all set'); await gone('Read your module'); await see('Module, read');
    await tap('Learn'); await title('Learn'); await see('For your next drive'); await see('Synthetic first drive'); await shot('list');
    const rows = () => page.locator('.page:not([inert]) .list').last().locator('.row').count();
    if (await rows() !== 3) problems.push(`${await rows()} modules listed, expected 3`);
    await page.getByRole('radio', { name: 'Ages 8 to 10' }).click(); await page.waitForTimeout(200); if (await rows() !== 2) problems.push('the age filter must keep modules for all ages');
    await page.getByRole('radio', { name: 'Numbers' }).click(); await page.waitForTimeout(200); if (await rows() !== 1) problems.push('the topic filter is wrong');
    await page.getByRole('button', { name: /Synthetic counting/ }).click(); await page.waitForTimeout(600);
    if (await link.count()) problems.push('a link outside Google Drive is shown'); await shot('long');
    await btn('Back').last().click(); await page.waitForTimeout(600); if (!(await btn('Me').isVisible())) await tap('Learn');
    const labels = await page.locator('.tg .tl_').evaluateAll((l) => l.filter((e) => e.scrollWidth > e.parentElement.clientWidth + 1).map((e) => e.textContent));
    if (labels.length || await page.locator('.tg button').count() !== 5) problems.push('the five tabs do not fit: ' + labels);
  } });
  both('learn-waiting', { ...me({ status: 'waiting' }, OTHERS), act: async ({ page, problems, tap, see }) => {
    await tap('Learn'); await see('Synthetic first drive'); await see('Volunteer Guidelines'); if (await page.getByRole('heading', { name: 'Teaching modules' }).count()) problems.push('the modules section is shown'); await page.getByRole('button', { name: /Synthetic first drive/ }).click(); await see('ten minutes early');
    if (await page.getByText('Synthetic counting').count()) problems.push('modules are shown before approval');
  } });
  both('learn-paused', { ...me({ status: 'paused' }, []), act: async ({ problems, btn }) => { if (await btn('Learn').count()) problems.push('Learn is offered to a paused account'); } });
  both('learn-feedback', { ...me({}, [held(-3, { confirmedAt: at(-30), briefedAt: at(-30), arrivedAt: at(-3), leftAt: at(-1), hours: 2, outcome: 'counted' }, { status: 'completed', ...taught })], 2), act: async ({ page, problems, tap, sent, shot }) => {
    await tap('Give feedback'); await page.getByRole('radio', { name: '5 out of 5' }).click(); await page.getByRole('button', { name: 'Partly' }).click(); await page.getByLabel('What was hard?').fill('Synthetic hard part'); await shot('form'); await tap('Send feedback');
    const b = sent('volunteer_send_feedback').pop()?.body;
    if (b?.p_module_worked !== 'partly' || b.p_module_hard !== 'Synthetic hard part') problems.push('feedback sent ' + JSON.stringify(b));
  } });
  both('learn-offline', { sw: true, ...me({}, [held(26, { confirmedAt: at(-1), briefedAt: at(-1) }, taught)]), act: async ({ page, problems, tap, see, title, sent, shot }) => {
    await page.evaluate(() => Promise.race([navigator.serviceWorker.ready, new Promise((r) => setTimeout(r, 8000))]));
    page.mockOffline = true; page.siteOffline = true; await page.context().setOffline(true); await page.reload();
    await tap('Read the module'); await see('Each child reads one line'); await tap('I’ve read it'); await see('You’re all set'); await tap('Learn'); await see('Everything here is saved'); await shot('list');
    if (sent('learn_read').length) problems.push('it was sent with no signal');
    page.mockOffline = false; await page.context().setOffline(false); await page.waitForTimeout(1500); await title('Learn');
    if (sent('learn_read').length !== 1) problems.push(`the reading was sent ${sent('learn_read').length} times`);
  } });

  // No signal: the page still opens, the answer waits on the phone, and goes out once.
  both('offline', { sw: true, ...me({}, [held(26, {}, { place: place() }), ...OTHERS]), act: async ({ page, problems, tap, btn, title, see, sent, shot, holes }) => {
    const ready = await page.evaluate(() => Promise.race([navigator.serviceWorker.ready.then((r) => r.active?.scriptURL), new Promise((r) => setTimeout(() => r('none'), 8000))]));
    if (!ready?.endsWith('/volunteer-sw.js')) problems.push(`the volunteer worker is ${ready}`);
    page.mockOffline = true; page.siteOffline = true;
    await page.context().setOffline(true);
    await page.reload(); await title('Tomorrow'); await see('No signal. Your ticket and briefing are saved'); await holes(1);
    await tap('I’m coming'); await holes(2); await see('Your answer is saved'); await shot('saved');
    await tap('Open the briefing'); await see('Gate 2'); await page.locator('.over .rnd').click(); await page.waitForTimeout(600);
    // Scrolling shrinks the iPhone's tab bar to one icon; a tap opens it again.
    if (!(await btn('Drives').isVisible())) await tap('Today');
    await tap('Drives'); await page.getByRole('button', { name: /Story afternoon/ }).click(); await page.waitForTimeout(600);
    if (!(await page.getByRole('button', { name: 'Connect to take a place' }).isDisabled())) problems.push('a place can be taken with no signal');
    if (sent('volunteer_confirm_drive').length) problems.push('the answer went out with no signal');
    // Kipo answers from what the phone kept, and his picture is there.
    await btn('Back').last().click(); await page.waitForTimeout(600); if (!(await btn('Ask').isVisible())) await tap('Drives');
    await tap('Ask'); await askKipo(page, 'kya lana hai'); await see('Bring a synthetic bottle.', 'Kipo has no answers with no signal');
    await askKipo(page, 'someone fainted'); if (!(await page.locator('.urgent a[href="tel:112"]').count())) problems.push('no emergency number with no signal');
    if (!(await page.evaluate(() => new Promise((r) => { const i = new Image(); i.onload = () => r(true); i.onerror = () => r(false); i.src = '/kipo/still-serious.webp'; })))) problems.push('Kipo’s picture is missing with no signal');
    await shot('kipo');
    page.mockOffline = false; await page.context().setOffline(false); await page.waitForTimeout(1500);
    if (sent('volunteer_confirm_drive').length !== 1) problems.push(`the saved answer was sent ${sent('volunteer_confirm_drive').length} times`);
    if (await page.locator('.offl').filter({ visible: true }).count()) problems.push('it still says there is no signal');
  } });

  // The worst realistic content, and motion turned off.
  const LONG = { title: 'Reading circle with the Class 3 and Class 4 children of the Synthetic Municipal School', area: 'Chandrashekharendra Nagar Extension' };
  both('long', { calm: true, ...me({ name: 'Venkatanarasimharajuvaripeta Synthetic-Krishnamoorthy', area: LONG.area, city: 'Thiruvananthapuram' }, [held(26, { confirmedAt: at(-1), briefedAt: at(-1) }, { ...LONG, place: place({ location: 'Synthetic Municipal Corporation Primary School Number 143, Behind the Old Water Tank, Chandrashekharendra Nagar Extension', leadName: 'Venkatanarasimharajuvaripeta Synthetic-Krishnamoorthy' }) }), drive('DRV-2', 60, { ...LONG, status: 'cancelled', cancelReason: 'The school has closed for a week because of heavy rain.', mine: seat() }), drive('DRV-3', 70, { ...LONG, mine: seat({ standby: true }) }), ...OTHERS]), act: async ({ page, problems, tap, title, see, shot }) => {
    await see('Cancelled:'); await shot('today');
    const spill = () => page.evaluate(() => { const W = innerWidth; return [...document.querySelectorAll('.page:not([inert]) *')].filter((e) => !e.closest('.rail,.chips,.cards,svg,.vh,.ms') && e.getBoundingClientRect().width && (e.getBoundingClientRect().right > W + 1 || e.getBoundingClientRect().left < -1)).slice(0, 3).map((e) => `${e.className || e.tagName}: ${e.textContent.slice(0, 30)}`); });
    for (const t of ['Today', 'Drives', 'Learn', 'Me']) { await tap(t); const s = await spill(); if (s.length) problems.push(`${t} runs past the edge: ${s.join(' | ')}`); await shot(t.toLowerCase()); }
    await title('Me');
  } });

  // iPhone: swipe back follows the finger, and a panel can be flicked away.
  list.push({ name: 'vol-ios-swipe', path: '/', session: true, member: false, host: 'volunteer', clock: at(0), ua: UA.ios, os: 'ios', make: () => server(volunteer(), [held(2, { confirmedAt: at(-20), briefedAt: at(-19) })]), act: async (page, problems) => {
    await page.waitForTimeout(300);
    await page.getByRole('button', { name: 'Briefing' }).click(); await page.waitForTimeout(800);
    await page.mouse.move(6, 400); await page.mouse.down(); await page.mouse.move(120, 400, { steps: 5 });
    const x = await page.locator('.page.over').evaluate((e) => e.getBoundingClientRect().left);
    if (Math.abs(x - 104) > 4) problems.push(`the page is at ${Math.round(x)}px with the finger at 114px`);
    await page.mouse.move(300, 400, { steps: 4 }); await page.mouse.up(); await page.waitForTimeout(800);
    if (await page.locator('.page.over').count()) problems.push('swiping did not go back');
    await page.getByRole('button', { name: 'Running late' }).click(); await page.waitForTimeout(700);
    const s = await page.locator('.sheet').boundingBox();
    await page.mouse.move(180, s.y + 40); await page.mouse.down(); await page.mouse.move(180, s.y + 220, { steps: 4 }); await page.mouse.up(); await page.waitForTimeout(800);
    if (await page.locator('.sheeton').count()) problems.push('flicking the panel down did not close it');
  } });
  return list;
}
