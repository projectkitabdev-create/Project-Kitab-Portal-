import type { VolunteerApp } from './app';
import { h, raw, type Html } from './html';
import { calm } from './motion';
import { ALWAYS, isDanger, people, reply, type Contact, type Face, type Knowledge, type Reply } from './kipoBrain';
import { isPractice, rpc } from './server';
import { messageFor } from '../lib/errors';
import { readSaved, saveRead } from '../lib/offline';

/* Kipo's page. The approved answers are kept on the phone, so he works with no signal and what
   people ask stays on their phone (docs/KIPO-CHATBOT.md, step 1). The chat lives in memory only. */

type Said = { me: string } | (Reply & { asked: string; vote?: boolean; sent?: boolean });

/** Pictures in each animation, six to a row, and how long one round takes. Files: public/kipo. */
const MOVES: Record<Face, [number, number]> = {
  idle: [42, 3], hello: [24, 1.6], listening: [36, 2.4], thinking: [36, 2.4], answering: [24, 1.6], happy: [18, 1], celebrate: [18, 1.2],
  thanks: [30, 2], unsure: [30, 2.2], private: [24, 1.8], sorry: [42, 2.8], serious: [36, 2.4], asleep: [48, 3.6]
};
const KEEP = 'volunteer-kipo';
const FRESH = 10 * 60_000;
const DOZE = 90_000;

export class Kipo {
  private said: Said[] = [];
  private know: Knowledge | null = null;
  private at = 0;
  private face: Face = 'idle';
  private el: HTMLElement | null = null;
  private frame = 0;
  private turn = 0;
  private timers: Record<string, ReturnType<typeof setTimeout>> = {};
  private stopped = false;

  constructor(private app: VolunteerApp) {}

  stop(): void {
    this.stopped = true;
    cancelAnimationFrame(this.frame);
    Object.values(this.timers).forEach(clearTimeout);
  }

  /** Fetches the approved answers, or uses the ones saved on this phone. */
  async load(): Promise<void> {
    if (Date.now() - this.at < FRESH) return;
    try {
      const fresh = await rpc<Knowledge>('kipo');
      this.at = Date.now();
      this.know = fresh;
      if (!isPractice()) await saveRead(KEEP, fresh);
    } catch {
      // Emergency numbers never depend on this. The page says so when there are no answers.
      if (!isPractice()) this.know ??= (await readSaved<Knowledge>(KEEP))?.data ?? null;
    }
    if (!this.stopped) this.draw();
  }

  /* ---------- the page ---------- */
  page(): Html {
    const started = this.said.length > 0;
    return h`<div class="ask ${started ? 'on' : ''}"><header class="khead"><div class="kspr" role="img" aria-label="Kipo the elephant"></div>
      <div class="kname"><h1>${started ? 'Kipo' : 'Ask Kipo'}</h1><p>Automated helper</p></div>
      <button type="button" class="rnd glass kcall" data-a="kipo:people" aria-label="Who to call">${raw(this.app.icon('tel'))}</button></header>
      <div class="klog" role="log" aria-label="Chat with Kipo" tabindex="0">${this.log()}</div>
      <div class="kbar"><input data-f="ask" value="${this.app.s.ask}" maxlength="300" placeholder="Ask a question" aria-label="Ask Kipo a question" enterkeyhint="send" autocomplete="off">
      <button type="button" class="rnd ksend" data-a="kipo:ask" aria-label="Send question">${raw(this.app.icon('send'))}</button></div></div>`;
  }

  private log(): Html {
    if (this.said.length) return h`${this.said.map((m, i) => ('me' in m ? h`<p class="kq">${m.me}</p>` : this.bubble(m, i)))}`;
    const ready = this.know?.entries ?? [];
    return h`<div class="kintro"><p>${ready.length ? 'I answer with what the Project Kitab team has approved.' : 'The team is still preparing my answers. I can show you who to call, or pass your question on.'} Please don’t type anyone’s name or number.</p>
      <div class="kopts">${ready.filter((e) => e.starter).slice(0, 5).map((e) => h`<button type="button" class="chip" data-a="kipo:pick:${e.id}">${e.question}</button>`)}<button type="button" class="chip" data-a="kipo:people">Who can I call?</button></div></div>`;
  }

  private bubble(m: Reply & { asked: string; vote?: boolean; sent?: boolean }, i: number): Html {
    const { entry } = m;
    return h`<div class="ka ${m.face === 'serious' ? 'urgent' : ''}"><p>${m.text}</p>
      ${m.contacts ? h`<ul class="kcon">${m.contacts.map((c) => this.contact(c))}</ul>` : ''}
      ${m.options ? h`<div class="kopts">${m.options.map((e) => h`<button type="button" class="chip" data-a="kipo:pick:${e.id}">${e.question}</button>`)}</div>` : ''}
      ${m.go ? h`<button type="button" class="btn soft" data-a="${m.go[1]}"><span>${m.go[0]}</span></button>` : ''}
      ${m.send ? (m.sent ? h`<p class="knote">Sent to the team, without your name.</p>`
        : h`<button type="button" class="btn soft" data-a="kipo:send:${i}"><span>Send to the team</span></button><p class="knote">It goes without your name, so they can’t reply to you. It helps them add the answer.</p>`) : ''}
      ${entry ? h`<p class="knote">From ${entry.sourceUrl ? h`<a href="${entry.sourceUrl}" target="_blank" rel="noopener noreferrer">${entry.source}</a>` : entry.source}</p>
        <div class="kvote">${m.vote === undefined ? h`<span>Did this help?</span><button type="button" data-a="kipo:yes:${i}">Yes</button><button type="button" data-a="kipo:no:${i}">No</button>` : h`<span>${m.vote ? 'Glad it helped.' : 'Thanks. The team will see that it didn’t help.'}</span>`}</div>` : ''}</div>`;
  }

  private contact(c: Contact): Html {
    return h`<li><a href="tel:${c.phone}"><i>${raw(this.app.icon('tel'))}</i><span><b>${c.name}</b>${c.detail || c.backup ? h`<small>${[c.backup ? 'Backup' : '', c.detail].filter(Boolean).join('. ')}</small>` : ''}</span><em>${c.phone}</em></a></li>`;
  }

  /** Called whenever the page has been drawn again. */
  attach(el: HTMLElement): void {
    this.el = el;
    void this.load();
    if (!this.said.length) this.show('hello', 3200);
    else this.show('idle');
    const input = el.querySelector('input')!;
    input.addEventListener('focus', () => this.app.root.classList.add('typing'));
    input.addEventListener('blur', () => this.app.root.classList.remove('typing'));
    this.scroll(false);
  }

  private draw(): void {
    if (!this.el?.isConnected) return;
    const log = this.el.querySelector<HTMLElement>('.klog')!;
    this.el.querySelector('.ask')!.classList.toggle('on', this.said.length > 0);
    this.el.querySelector('h1')!.textContent = this.said.length ? 'Kipo' : 'Ask Kipo';
    const held = document.activeElement instanceof HTMLElement && log.contains(document.activeElement);
    log.innerHTML = this.log().text;
    if (held) log.focus({ preventScroll: true });   // the button that was pressed is gone
  }
  private scroll(smooth = true): void {
    const log = this.el?.querySelector<HTMLElement>('.klog');
    const last = log?.lastElementChild as HTMLElement | null | undefined;
    if (!log || !last || !this.said.length) return;
    // A long answer starts at its top, under the question.
    const from = (last.classList.contains('ka') ? last.previousElementSibling as HTMLElement | null : null) ?? last;
    log.scrollTo({ top: from.offsetTop - log.offsetTop - 8, behavior: smooth && !calm.matches ? 'smooth' : 'auto' });
  }

  /* ---------- what he does ---------- */
  act(what: string, el: HTMLElement | null): void {
    const [name, v] = [what.split(':')[0], what.split(':').slice(1).join(':')];
    const m = this.said[Number(v)];
    if (name === 'ask') this.ask(this.app.s.ask);
    else if (name === 'pick') { const e = this.know?.entries.find((x) => x.id === v); if (e) this.ask(e.question); }
    else if (name === 'people') this.answer('Who can I call?', { face: 'answering', text: 'If someone is hurt or in danger, call the emergency number first.', contacts: this.contacts() });
    else if (name === 'send' && m && !('me' in m)) void this.send(m, el);
    else if ((name === 'yes' || name === 'no') && m && !('me' in m)) void this.vote(m, name === 'yes');
  }
  private contacts(): Contact[] {
    const all = people(this.know, this.app);
    return all.length ? all : ALWAYS;
  }

  typing(): void { this.show(this.app.s.ask.trim() ? 'listening' : 'idle'); }

  ask(q: string): void {
    const text = q.trim();
    if (!text) { this.el?.querySelector('input')?.focus(); return; }
    this.app.s.ask = '';
    const input = this.el?.querySelector('input');
    if (input) input.value = '';
    this.answer(text, reply(text, this.know, this.app));
  }

  private answer(asked: string, r: Reply): void {
    clearTimeout(this.timers.think);
    const turn = ++this.turn;
    this.said.push({ me: asked });
    const tell = () => {
      if (turn !== this.turn && !this.stopped) return;
      this.said.push({ ...r, asked });
      this.draw();
      this.scroll();
      this.show(r.face, r.face === 'serious' ? 0 : 4200);
    };
    // Someone may be hurt: no pause, and no thinking face.
    if (r.face === 'serious' || isDanger(asked)) { tell(); return; }
    this.draw();
    this.scroll();
    this.show('thinking');
    this.timers.think = setTimeout(tell, 500);
  }

  private async vote(m: Reply & { vote?: boolean }, helpful: boolean): Promise<void> {
    if (m.vote !== undefined || !m.entry) return;
    m.vote = helpful;
    this.draw();
    this.show(helpful ? 'happy' : 'sorry', 2600);
    try { await rpc('kipo_vote', { p_entry_id: m.entry.id, p_helpful: helpful }); } catch (e) {
      m.vote = undefined;
      this.draw();
      this.app.toast(messageFor(e, 'That could not be saved.'));
    }
  }

  private async send(m: Reply & { asked: string; sent?: boolean }, el: HTMLElement | null): Promise<void> {
    if (m.sent || el?.getAttribute('aria-busy')) return;
    el?.setAttribute('aria-busy', 'true');
    try {
      await rpc('kipo_send_question', { p_question: m.asked });
      m.sent = true;
      this.draw();
      this.show('thanks', 2600);
    } catch (e) { this.app.toast(messageFor(e, 'Your question could not be sent.')); } finally { el?.removeAttribute('aria-busy'); }
  }

  /* ---------- how he looks ---------- */
  /** Plays a reaction. After `ms` he goes back to waiting; 0 keeps it. */
  private show(face: Face, ms = 0): void {
    clearTimeout(this.timers.face);
    clearTimeout(this.timers.doze);
    if (ms) this.timers.face = setTimeout(() => this.show('idle'), ms);
    if (face === 'idle') this.timers.doze = setTimeout(() => this.show('asleep'), DOZE);
    const el = this.el?.querySelector<HTMLElement>('.kspr');
    if (!el || (face === this.face && el.dataset.face === face)) return;
    this.face = face;
    el.dataset.face = face;
    cancelAnimationFrame(this.frame);
    const still = () => { el.style.cssText = `background-image:url(/kipo/still-${face}.webp);background-size:100% 100%`; };
    if (calm.matches) { still(); return; }
    // The still picture is saved on the phone. The moving one replaces it once it has arrived.
    if (!el.style.backgroundImage) still();
    const moving = new Image();
    moving.src = `/kipo/${face}.webp`;
    moving.decode().then(() => {
      if (this.stopped || this.face !== face || !el.isConnected) return;
      const [n, secs] = MOVES[face];
      const rows = Math.ceil(n / 6);
      const began = performance.now();
      let shown = -1;
      const step = (now: number) => {
        if (this.face !== face || !el.isConnected) return;
        const i = Math.floor((Math.max(0, now - began) / 1000 / secs) * n) % n;
        if (i !== shown) { shown = i; el.style.backgroundPosition = `${(i % 6) * 20}% ${rows > 1 ? (Math.floor(i / 6) / (rows - 1)) * 100 : 0}%`; }
        this.frame = requestAnimationFrame(step);
      };
      el.style.cssText = `background-image:url(/kipo/${face}.webp);background-size:600% ${rows * 100}%;background-position:0 0`;
      this.frame = requestAnimationFrame(step);
    }).catch(() => { if (this.face === face) still(); });
  }
}
