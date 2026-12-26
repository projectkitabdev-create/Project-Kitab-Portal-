/* The public donation page (give.projectkitab.org), and its preview inside the portal's address
   (/give-preview). No sign-in and nothing saved on the device. In this part (4a) the public sees
   "not open yet", or who we are and Contact us; contributing is shown in the preview only. */
import '@fontsource-variable/archivo/wdth.css';
import '@fontsource/homemade-apple/400.css';
import './give.css';
import { show, type Face } from './kipo';
import { messages } from './messages';

type Info = { state: 'closed' | 'contact'; legalName?: string | null; registration?: string | null; address?: string | null;
  contactPerson?: string | null; contactEmail?: string | null; botSiteKey?: string | null };
type Step = 'closed' | 'start' | 'details' | 'pay' | 'upi' | 'thanks' | 'who' | 'abroad' | 'contact' | 'sent';
declare global { interface Window { turnstile?: { render(el: HTMLElement, o: Record<string, unknown>): string; reset(id?: string): void } } }

const URL_ = (import.meta.env.VITE_SUPABASE_URL as string | undefined) ?? '';
const KEY = (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined) ?? '';
const preview = location.pathname === '/give-preview';
const OS = new URLSearchParams(location.search).get('os') || (matchMedia('(min-width:900px)').matches ? 'desk' : /Android/.test(navigator.userAgent) ? 'android' : 'ios');
const root = document.createElement('main');
root.id = 'app';
let info: Info = { state: 'closed' };
const REF = 'PLG-PREVIEW';
const S = { step: 'closed' as Step, amount: '500', own: false, name: '', contact: '', indian: false, adult: false, hide: false, updates: false,
  topic: 'question', message: '', from: '', reach: '', token: '', error: '', sending: false, reference: '' };

const esc = (s: unknown) => String(s ?? '').replace(/[<>&"']/g, (c) => `&#${c.charCodeAt(0)};`);
const rs = () => (Number(S.amount) > 0 ? '₹' + Number(S.amount).toLocaleString('en-IN') : '₹');
const ready = () => Boolean(S.name.trim() && S.contact.trim() && S.indian && S.adult);
const who = () => (S.hide ? 'a friend of Kitab' : S.name ? esc(S.name) : '<i>your name</i>');
const trust = () => (info.legalName ? esc(info.legalName) : '[Registered trust name]');

const buddy = (line: string) => `<div class="buddy"><div class="kipo" role="img" aria-label="Kipo the elephant"></div><p class="say" aria-live="polite">${line}</p></div>`;
/* While closed there is no amount to show: the plate waits for its first name. */
const waiting = () => `<div class="plate"><div class="in"><span class="logo" role="img" aria-label="Project Kitab"></span>
  <p class="gift">This bookplate is waiting for</p><p class="from"><i>your name</i></p><p class="cap">Har haath mein kitab</p></div></div>`;
/* How contributing will work, on a library card. */
const card = () => `<section class="fold card"><h2>How it will work</h2><ol>
  <li><b>Choose any amount</b><span>Every amount counts the same here.</span></li>
  <li><b>Pay by UPI or bank transfer</b><span>Straight to the trust’s own account, never a person’s.</span></li>
  <li><b>Get your receipt</b><span>We check the money against the bank first.</span></li></ol>
  <p class="note">At first, for Indian citizens aged 18 or older.</p></section>`;
const plate = (stamp?: boolean) => S.step === 'closed' ? waiting() : `<div class="plate"><div class="in"><span class="logo" role="img" aria-label="Project Kitab"></span>
  <p class="gift">This contribution to Project Kitab</p><p class="disp amt">${rs()}</p><p class="cap">is from</p><p class="from">${who()}</p></div>${stamp ? '<p class="stamp">Waiting for<br>the bank</p>' : ''}</div>`;
const books = () => Array.from({ length: 16 }, (_, i) => `<i class="book" style="left:${(i * 61) % 94}%;--d:${0.7 + (i % 5) * 0.14}s;--r:${(i % 2 ? 1 : -1) * (90 + i * 17)}deg;--c:${['#e5573b', '#0a6b80', '#f5b800', '#0b2234'][i % 4]}"></i>`).join('');
const bar = (to: Step) => `<div class="top"><button class="back" data-go="${to}" aria-label="Back">${OS === 'android' ? '←' : '‹ Back'}</button><span>${preview ? `${rs()} to Project Kitab` : 'Project Kitab'}</span></div>`;
const page = (html: string) => `<div class="page">${html}</div>`;
const home = (): Step => (preview ? 'start' : info.state === 'contact' ? 'who' : 'closed');

const fake = '<div class="fake">Your UPI code appears here</div>';
const PAY: Record<string, () => string> = {
  android: () => '<button class="go" data-sheet="1">Pay with UPI</button>',
  ios: () => '<button class="go" data-go="upi">Open my UPI app</button><div class="two"><button class="soft" data-say="UPI ID copied.">Copy UPI ID</button><button class="soft" data-say="Code saved.">Save QR code</button></div>',
  desk: () => fake + '<p class="note" style="text-align:center">Scan it with any UPI app on your phone.</p>'
};
const sheet = () => '<div class="scrim" data-sheet=""></div><div class="sheet" role="dialog" aria-label="Open with"><i></i><h3>Open with</h3><div class="apps">' + ['UPI app 1', 'UPI app 2', 'UPI app 3'].map((n) => `<button data-go="thanks"><b></b>${n}</button>`).join('') + '</div><p class="note">Your phone lists the UPI apps you have.</p></div>';

const facts = () => `<div class="fold facts"><dl><dt>Registered as</dt><dd>${trust()}</dd>${info.registration ? `<dt>Registration</dt><dd>${esc(info.registration)}</dd>` : ''}
  <dt>Address</dt><dd>${esc(info.address || '[Registered address]')}</dd><dt>Contact</dt><dd>${[info.contactPerson, info.contactEmail].filter(Boolean).map(esc).join(', ') || '[Named person and email]'}</dd></dl></div>`;
const TOPICS: [string, string][] = [['question', 'A question'], ['company', 'Company support'], ['books', 'Donating books'], ['receipt', 'A missing receipt'], ['details', 'Change or remove my details'], ['other', 'Something else']];

const STEPS: Record<Step, () => string> = {
  closed: () => `<div class="stage drop">${buddy('Namaste! I’m Kipo.')}${plate()}</div><div class="end soon"><h1 class="disp h2">We’re not open yet.</h1><p>Project Kitab gets books to readers and builds places to read them. Soon you’ll be able to contribute here.</p>${card()}<p class="note">This page isn’t taking any money yet.</p></div>`,
  start: () => `<div class="stage drop">${buddy('Namaste! I’m Kipo.')}${plate()}</div><div class="body">
    <div class="amts" role="group" aria-label="Amount">${[100, 500, 1000].map((n) => `<button data-amt="${n}" aria-pressed="${!S.own && S.amount === String(n)}">₹${n.toLocaleString('en-IN')}</button>`).join('')}<button data-own="1" aria-pressed="${S.own}">Other</button></div>
    <label class="other" ${S.own ? '' : 'hidden'}>₹<input type="text" inputmode="numeric" data-f="amount" aria-label="Your amount in rupees" value="${S.own ? S.amount : ''}" placeholder="Any amount from 1"></label>
    <button class="go" data-go="details" ${Number(S.amount) > 0 ? '' : 'disabled'}>${Number(S.amount) > 0 ? 'Contribute ' + rs() : 'Enter an amount'}</button>
    <p class="payto">Money goes to <b>${trust()}</b></p><div class="links"><button class="text" data-go="who">Who we are</button><button class="text" data-go="contact">Contact us</button></div></div>`,
  details: () => page(`${bar('start')}${buddy('Who shall I write on it?')}
    <div class="mini" aria-hidden="true">This contribution of ${rs()} is from <span class="from">${who()}</span></div>
    <label>Your name<input type="text" data-f="name" autocomplete="name" value="${esc(S.name)}"></label>
    <label>Email or phone, for your receipt<input type="text" data-f="contact" value="${esc(S.contact)}"></label>
    <label class="tick"><input type="checkbox" data-c="indian" ${S.indian ? 'checked' : ''}>I am an Indian citizen</label>
    <label class="tick"><input type="checkbox" data-c="adult" ${S.adult ? 'checked' : ''}>I am 18 or older</label>
    <label class="tick"><input type="checkbox" data-c="hide" ${S.hide ? 'checked' : ''}>Keep my name private</label>
    <label class="tick"><input type="checkbox" data-c="updates" ${S.updates ? 'checked' : ''}>Send me news now and then</label>
    <p class="note">We keep these to record your contribution and send your receipt.</p>
    <button class="go" data-go="pay" ${ready() ? '' : 'disabled'}>Continue</button><button class="text" data-go="abroad">I am not an Indian citizen</button>`),
  pay: () => page(`${bar('details')}${buddy('Check the name before you pay.')}<h2 class="disp">Pay ${rs()}</h2>
    <div class="slip"><span>Your payment app must show</span><b class="disp">${trust()}</b><span>Any other name? Stop and tell us.</span></div>
    ${PAY[OS]()}
    <details class="fold"><summary>Pay by bank transfer</summary><dl><dt>Name</dt><dd>${trust()}</dd><dt>Account</dt><dd>[Account number]</dd><dt>IFSC</dt><dd>[IFSC]</dd><dt>Note</dt><dd>${REF}</dd></dl></details>
    <p class="note">Your reference is <span class="ref">${REF}</span>. It goes in the payment note.</p><button class="text" data-go="thanks">I have paid</button>`),
  upi: () => page(`<p class="note">Stand-in for the contributor’s own UPI app</p><h2 class="disp">Paying ${trust()}</h2><h2 class="disp">${rs()}</h2><button class="go" data-go="thanks">Return to Project Kitab</button>`),
  thanks: () => `${books()}<div class="stage hit">${buddy('Thank you!')}${plate(true)}</div><div class="end"><h2 class="disp">Your bookplate is ready.</h2>
    <p>We haven’t confirmed the money yet. Two of our people check it against the bank, then we send your receipt.</p><p class="note">Reference <span class="ref">${REF}</span></p><button class="go" data-go="start">Done</button></div>`,
  who: () => page(`${preview ? bar('start') : ''}${buddy('Here’s who we are.')}<h1 class="disp h2">Who we are</h1><p>Project Kitab gets books to readers and builds places to read them.</p>${facts()}
    ${preview ? '' : '<p class="note">We’re not taking contributions yet.</p>'}<button class="go" data-go="contact">Contact us</button>`),
  abroad: () => page(`${bar('details')}${buddy('I’m sorry.')}<h2 class="disp">We can’t accept it yet</h2><p>Indian law needs a separate registration before we can accept money from foreign citizens. We don’t have it.</p><button class="go" data-go="contact">Contact us</button>`),
  contact: () => page(`${bar(home())}${buddy('I’m listening.')}<h2 class="disp">Talk to us</h2>
    <label>About<select data-f="topic">${TOPICS.map(([v, l]) => `<option value="${v}" ${S.topic === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
    <label>Your name<input type="text" data-f="from" autocomplete="name" maxlength="160" value="${esc(S.from)}"></label>
    <label>Email or phone<input type="text" data-f="reach" maxlength="200" value="${esc(S.reach)}"></label>
    <label>Message<textarea rows="3" data-f="message" maxlength="2000">${esc(S.message)}</textarea></label>
    <p class="note">We use these only to reply to you.</p>${preview ? '' : '<div class="bot"></div>'}
    <p class="err" role="alert">${esc(S.error)}</p><button class="go" data-go="send">Send</button>`),
  sent: () => page(`${buddy('Got it.')}<h2 class="disp">Sent</h2><p>Your reference is <span class="ref">${esc(S.reference)}</span>. We aim to reply within two working days.</p><button class="go" data-go="${home()}">Done</button>`)
};
const FACE: Record<Step, [Face?, Face?]> = { closed: ['hello', 'idle'], start: ['hello', 'idle'], details: ['listening'], pay: ['answering', 'idle'], upi: [], thanks: ['celebrate', 'thanks'],
  who: ['answering', 'idle'], abroad: ['sorry'], contact: ['listening'], sent: ['thanks', 'idle'] };

function draw(): void {
  const t = document.createElement('div');
  t.innerHTML = STEPS[S.step]();
  if (OS === 'desk') {
    // The bookplate and Kipo stay on the left; the step changes on the right.
    const line = t.querySelector('.say')?.textContent || 'Namaste! I’m Kipo.';
    t.querySelectorAll('.stage,.buddy,.mini,.book').forEach((x) => x.remove());
    const done = S.step === 'thanks';
    t.innerHTML = `<aside class="stage drop${done ? ' hit' : ''}">${buddy(esc(line))}${plate(done)}</aside><section class="side">${t.innerHTML}</section>${done ? books() : ''}`;
  }
  root.innerHTML = (preview ? '<p class="proto">Preview. Nothing is sent or saved.</p>' : '') + t.innerHTML;
  const [face, then] = FACE[S.step];
  if (face) show(root, face, then);
  scrollTo(0, 0);
  if (S.step === 'contact' && !preview) botCheck();
}

const say = (text: string) => { const b = root.querySelector('.say'); if (!b || b.textContent === text) return; const n = b.cloneNode() as HTMLElement; n.textContent = text; b.replaceWith(n); };
/* The first screen changes in place, so the plate and Kipo keep moving. */
function amountChanged(line?: string): void {
  const a = root.querySelector<HTMLElement>('.amt')!, b = root.querySelector<HTMLButtonElement>('.go')!;
  a.textContent = rs(); a.classList.remove('pop'); void a.offsetWidth; a.classList.add('pop');
  b.disabled = !(Number(S.amount) > 0); b.textContent = Number(S.amount) > 0 ? 'Contribute ' + rs() : 'Enter an amount';
  root.querySelectorAll<HTMLElement>('.amts button').forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.own ? S.own : !S.own && x.dataset.amt === S.amount)));
  root.querySelector<HTMLElement>('.other')!.hidden = !S.own;
  if (line) { say(line); show(root, 'happy', 'idle'); }
}

/* Cloudflare's bot test, loaded only when someone opens the contact form. */
let widget: string | undefined;
function botCheck(): void {
  const box = root.querySelector<HTMLElement>('.bot');
  if (!box || !info.botSiteKey) return;
  const render = () => { if (box.isConnected) widget = window.turnstile!.render(box, { sitekey: info.botSiteKey, theme: 'light', callback: (t: string) => { S.token = t; }, 'expired-callback': () => { S.token = ''; } }); };
  S.token = '';
  if (window.turnstile) { render(); return; }
  const s = document.createElement('script');
  s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
  s.onload = render;
  s.onerror = () => fail('GIVE_BOT_LOAD');
  document.head.appendChild(s);
}
function fail(code: string): void {
  S.error = messages(code, info.contactEmail);
  const e = root.querySelector('.err'); if (e) e.textContent = S.error;
  say('Oh. Let’s try that again.');
}

async function send(): Promise<void> {
  if (S.sending) return;
  if (S.from.trim().length < 2) return fail('DONOR_NAME_INVALID');
  if (!S.reach.trim()) return fail('ENQUIRY_CONTACT_REQUIRED');
  if (S.message.trim().length < 4) return fail('ENQUIRY_MESSAGE_REQUIRED');
  if (preview) { S.reference = 'ENQ-PREVIEW'; S.step = 'sent'; draw(); return; }
  if (!S.token) return fail('GIVE_BOT_CHECK');
  S.sending = true;
  try {
    const r = await fetch(`${URL_}/functions/v1/give`, { method: 'POST', headers: { apikey: KEY, 'content-type': 'application/json' },
      body: JSON.stringify({ topic: S.topic, name: S.from, contact: S.reach, message: S.message, token: S.token }) });
    const body = await r.json() as { reference?: string; code?: string };
    if (!r.ok || !body.reference) { window.turnstile?.reset(widget); S.token = ''; return fail(body.code ?? 'GIVE_FAILED'); }
    Object.assign(S, { reference: body.reference, message: '', error: '', step: 'sent' });
    draw();
  } catch { fail('GIVE_OFFLINE'); } finally { S.sending = false; }
}

root.addEventListener('click', (e) => {
  const el = e.target as HTMLElement;
  if (el.classList.contains('kipo')) { show(root, 'happy', 'idle'); return; }
  const hit = el.closest<HTMLElement>('[data-sheet],[data-say]');
  if (hit?.dataset.say) { say(hit.dataset.say); return; }
  if (hit) { if (hit.dataset.sheet) root.insertAdjacentHTML('beforeend', sheet()); else root.querySelectorAll('.scrim,.sheet').forEach((x) => x.remove()); return; }
  const d = el.closest('button')?.dataset;
  if (!d) return;
  if (d.go === 'send') void send();
  else if (d.go) { if (d.go === 'start' && S.step === 'thanks') Object.assign(S, { amount: '500', own: false, name: '', contact: '' }); S.error = ''; S.step = d.go as Step; draw(); }
  // The same delight for every amount: a small one is never a lesser one.
  else if (d.amt) { S.amount = d.amt; S.own = false; amountChanged('Lovely!'); }
  else if (d.own) { S.own = true; S.amount = ''; const i = root.querySelector<HTMLInputElement>('.other input')!; i.value = ''; amountChanged(); say('Any amount counts.'); i.focus(); }
});
const typed = (e: Event) => {
  const el = e.target as HTMLInputElement, d = el.dataset;
  if (d.f === 'amount') { S.amount = el.value.replace(/\D/g, '').slice(0, 8).replace(/^0+/, ''); el.value = S.amount; amountChanged(); return; }
  if (d.c) (S as unknown as Record<string, boolean>)[d.c] = el.checked;
  else if (d.f) (S as unknown as Record<string, string>)[d.f] = el.value;
  else return;
  root.querySelectorAll('.from').forEach((x) => { x.innerHTML = who(); });
  if (S.step === 'details') root.querySelector<HTMLButtonElement>('.go')!.disabled = !ready();
};
root.addEventListener('input', typed);
root.addEventListener('change', typed);

async function load(): Promise<Info | null> {
  if (preview) {
    // Fundraising people only: the database says so, as everywhere else.
    const { api } = await import('../lib/supabase');
    const { data, error } = await api().rpc('give_settings');
    return error ? null : (data as Info);
  }
  const r = await fetch(`${URL_}/rest/v1/rpc/give_public`, { method: 'POST', headers: { apikey: KEY, 'content-type': 'application/json', 'content-profile': 'api' }, body: '{}' });
  if (!r.ok) throw new Error('give_public ' + r.status);
  return r.json() as Promise<Info>;
}

async function start(): Promise<void> {
  document.title = 'Contribute to Project Kitab';
  document.documentElement.removeAttribute('data-theme');
  document.body.className = OS;
  let got: Info | null = null;
  try { got = await load(); } catch (e) { console.error(e); }
  document.querySelector('.boot')?.remove();
  (document.getElementById('root') ?? document.body).replaceWith(root);
  if (!got) { root.innerHTML = page(`<h1 class="disp h2">${preview ? 'Page not found' : 'This page could not open.'}</h1><p>${preview ? 'Sign in to the portal with a Fundraising account.' : 'Check your connection, then reload it.'}</p>`); return; }
  info = got;
  S.step = home();
  draw();
}
void start();
