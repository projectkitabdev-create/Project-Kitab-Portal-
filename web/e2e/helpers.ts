import { test as base, expect, type Browser, type Page } from '@playwright/test';
import { createClient, type Session } from '@supabase/supabase-js';
import { readFileSync } from 'node:fs';
import { PERSONAS } from './personas.mjs';

export type Persona = keyof typeof PERSONAS;
export { PERSONAS };

type State = { apiUrl: string; anonKey: string; password: string };
let state: State | null = null;
function readState(): State {
  if (!state) {
    try { state = JSON.parse(readFileSync(new URL('./.state.json', import.meta.url), 'utf8')) as State; }
    catch { throw new Error('web/e2e/.state.json is missing. Run `npm run e2e:prepare` (with the local Supabase stack running) first.'); }
  }
  return state;
}

/** A short tag for this run, so records made by one run are told apart from an earlier one. */
export const RUN = Date.now().toString(36).slice(-6);

// One password sign-in per persona per test run (Auth rate-limits sign-ins), reused by every page.
const sessions = new Map<Persona, Session>();
async function sessionFor(who: Persona): Promise<Session> {
  const cached = sessions.get(who);
  if (cached && (cached.expires_at ?? 0) * 1000 > Date.now() + 5 * 60_000) return cached;
  const { apiUrl, anonKey, password } = readState();
  const client = createClient(apiUrl, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await client.auth.signInWithPassword({ email: PERSONAS[who].email, password });
  if (error || !data.session) throw new Error(`Sign-in failed for the ${who} persona: ${error?.message ?? 'no session'}`);
  sessions.set(who, data.session);
  return data.session;
}

/**
 * A new browser page already signed in as the persona: the session is put where supabase-js keeps
 * it (localStorage `sb-<host label>-auth-token`) before the site's code runs. The live site signs in
 * with Google only; this is the local stack's email/password sign-in, used here and nowhere else.
 */
async function pageAs(browser: Browser, who: Persona, errors: string[]): Promise<Page> {
  const session = await sessionFor(who);
  const storageKey = `sb-${new URL(readState().apiUrl).hostname.split('.')[0]}-auth-token`;
  const context = await browser.newContext();
  await context.addInitScript(({ key, value }) => {
    localStorage.setItem(key, value);
    localStorage.setItem('pk-work-view', 'list');   // My work as a list: plain links, no wheel to turn
    localStorage.setItem('pk-sounds', 'off');
    localStorage.setItem('pk-news-seen', '9999');   // no What's new pop-up over the page
  }, { key: storageKey, value: JSON.stringify(session) });
  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push(`${who}: ${e.message}`));
  return page;
}

/** `as(persona)` opens a signed-in page; every page is closed after the test, and a JavaScript error fails it. */
export const test = base.extend<{ as: (who: Persona) => Promise<Page> }>({
  as: async ({ browser }, use) => {
    const errors: string[] = [];
    const pages: Page[] = [];
    await use(async (who) => { const p = await pageAs(browser, who, errors); pages.push(p); return p; });
    for (const p of pages) await p.context().close();
    expect(errors, 'JavaScript errors on the page').toEqual([]);
  }
});
export { expect };

/** Opens a path and waits until the member's workspace is showing (not the loading or sign-in screens). */
export async function open(page: Page, path: string): Promise<void> {
  await page.goto(path);
  await expect(page.locator('#site-nav'), `the portal did not open at ${path}`).toBeAttached();
  await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
}

/**
 * Waits for an action's outcome: the success text in the page's status region, or its error
 * notice, in which case the test fails with the message the member would have read.
 */
export async function expectDone(page: Page, text: string | RegExp): Promise<void> {
  const ok = page.locator('[role="status"]').filter({ hasText: text });
  const bad = page.locator('.notice-error');
  await expect(ok.or(bad).first()).toBeAttached();
  if (await bad.count()) throw new Error(`The page showed an error instead of "${text}": ${await bad.first().innerText()}`);
}

/** The card (an <article>) whose heading is this title. */
export const card = (page: Page, title: string | RegExp) =>
  page.locator('article').filter({ has: page.getByRole('heading', { name: title }) });

/** A date N days from today, as YYYY-MM-DD in India time (the site's own zone for dates). */
export function isoDay(offsetDays = 0): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(Date.now() + offsetDays * 86_400_000));
}
