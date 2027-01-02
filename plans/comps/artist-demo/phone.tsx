/* One phone. The page around it (index.html) says which look and which moment to show. */
import { createRoot, type Root } from 'react-dom/client';
import { VolunteerApp } from '../../../web/src/volunteer/app';
import { ComingSoon } from '../../../web/src/volunteer/ComingSoon';
import { ParentPage } from '../../../web/src/volunteer/ParentPage';
import { account, askedParent, hasAccount, moveTo, prepare, reset } from './server';
import { demo } from './stubs';
import '../../../web/src/volunteer/base.css';
import '../../../web/src/volunteer/ios.css';
import '../../../web/src/volunteer/android.css';

const os = document.documentElement.dataset.os as 'ios' | 'android';
const root = document.getElementById('root')!;
// The app reads this to decide whether the notifications step can be shown. The demo never asks the phone.
Object.defineProperty(window, 'Notification', { value: { permission: 'default' }, configurable: true });

type Inside = { push: string; apple: boolean; pushOn: boolean; calendar: () => Promise<void>; cover: (v: string) => void; base: { v: string }; stack: { v: string }[]; coverPage: { v: string } | null; s: { stage: string; step: number } };
let app: VolunteerApp | null = null;
let react: Root | null = null;
let special = '';
const inside = () => app as unknown as Inside;

function clear(): void {
  app?.destroy(); app = null;
  react?.unmount(); react = null;
  root.innerHTML = '';
  special = '';
}
function open(mine: ReturnType<typeof reset>): void {
  clear();
  const host = document.createElement('div');
  const box = document.createElement('div');
  host.className = 'vol-host';
  host.append(box);
  root.append(host);
  app = new VolunteerApp(box, os, {
    email: 'sample@example.org', mine, signIn: async () => { open(reset(true)); }, signOut: async () => { open(reset(false)); }, onMine: () => undefined
  });
  const a = inside();
  a.push = 'ready';                 // show the notifications step, as on a real phone
  a.apple = true;                   // the phone's Back button belongs to the page around the demo
  a.calendar = async () => { app!.toast('On a real phone, this opens the calendar'); };
}
function page(name: string, el: React.ReactNode): void {
  clear();
  special = name;
  react = createRoot(root);
  react.render(el);
}
const settled = async () => { for (let i = 0; i < 40 && !(app && inside().base); i++) await new Promise((r) => setTimeout(r, 50)); };

async function go(to: string): Promise<void> {
  if (to === 'soon') { demo.signIn = () => void go('start'); page('soon', <ComingSoon os={os} />); return; }
  if (to === 'start') { open(reset(false)); return; }
  if (to === 'setup') { open(reset(true)); return; }
  if (to === 'parent') { page('consent', <ParentPage os={os} />); return; }
  if (to === 'waiting') { reset(true); open(account('waiting')); return; }
  if (to === 'approved') {
    if (!hasAccount() || app === null) { if (!askedParent()) reset(true); }
    const mine = account('approved');
    try { localStorage.setItem('pk-volunteer-welcomed', mine.volunteer!.volunteerId); } catch { /* storage blocked */ }
    open(mine);
    await settled();
    inside().cover('approved');
    return;
  }
  // Everything below belongs to an approved volunteer.
  const mine = account('approved');
  if (to === 'in' && app && inside().base?.v === 'today' && !inside().stack.length && !inside().coverPage) {
    moveTo('in');                   // the last hole punches itself and the stub tears
    await app.refresh();
    return;
  }
  if (to === 'tomorrow' || to === 'day' || to === 'in' || to === 'after') moveTo(to);
  open(mine);
  await settled();
  const tab = { drives: 'drives', learn: 'learn', kipo: 'ask' }[to];
  if (tab) root.querySelector<HTMLElement>(`[data-a="tab:${tab}"]`)?.click();
}

// A sandboxed frame may refuse to submit forms, so the parent's form is told about the press directly.
addEventListener('click', (e) => {
  const form = (e.target as Element).closest<HTMLButtonElement>('button[type=submit]')?.form;
  if (!form) return;
  e.preventDefault();
  form.dispatchEvent(new SubmitEvent('submit', { bubbles: true, cancelable: true }));
});

const where = () => {
  if (special) return special;
  if (!app || !inside().base) return '';
  const a = inside();
  return a.coverPage?.v ?? a.stack.at(-1)?.v ?? a.base.v;
};
let was = '';
setInterval(() => { const now = where(); if (now && now !== was) { was = now; parent.postMessage({ demo: os, screen: now }, '*'); } }, 200);

addEventListener('message', (e) => {
  if (e.source !== parent) return;
  const d = e.data as { go?: string; theme?: string; framed?: boolean };
  if (d.framed !== undefined) document.documentElement.classList.toggle('framed', d.framed);
  if (d.theme) document.documentElement.dataset.theme = d.theme;
  if (d.go) void go(d.go);
});
void prepare().then(() => { void go('start'); parent.postMessage({ demo: os, ready: true }, '*'); });
