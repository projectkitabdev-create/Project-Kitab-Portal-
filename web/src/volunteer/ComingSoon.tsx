import { useEffect, useRef, useState } from 'react';
import { rpc } from '../lib/data';
import { useSession } from '../lib/session';
import { Art, type Os } from './art';
import './soon.css';

/* What everyone but members sees at volunteer.projectkitab.org until sign-up opens
   (docs/VOLUNTEER-PORTAL.md, Coming Soon). The database decides: api.volunteer_coming_soon(). */

const KEY = 'pk-volunteer-soon';
const kept = (): boolean | null => { try { const v = localStorage.getItem(KEY); return v === null ? null : v === '1'; } catch { return null; } };

/** true: Coming Soon. null: not known yet. No answer and nothing remembered counts as Coming Soon. */
export function useComingSoon(): boolean | null {
  const [soon, setSoon] = useState(kept);
  useEffect(() => {
    const ask = () => {
      if (document.visibilityState === 'hidden') return;
      rpc<boolean>('volunteer_coming_soon').then((v) => {
        setSoon(v === true);
        try { localStorage.setItem(KEY, v === true ? '1' : '0'); } catch { /* storage blocked */ }
      }, () => setSoon((s) => s ?? true));
    };
    ask();
    document.addEventListener('visibilitychange', ask);
    return () => document.removeEventListener('visibilitychange', ask);
  }, []);
  return soon;
}

/** The phone's status bar takes the page's colour while this is open. */
function useTeal(): void {
  useEffect(() => {
    const tag = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
    const before = tag?.content;
    if (tag) tag.content = '#0a6b80';
    return () => { if (tag && before) tag.content = before; };
  }, []);
}

const STEPS: [string, string][] = [
  ['Join', 'Sign up with your Google account. Our team says hello and approves you.'],
  ['Choose', 'Pick a drive near you, on a day that suits you. Your place is held on a ticket like this one.'],
  ['Read', 'Get directions and a short briefing, then spend the day with children and books.'],
  ['Finish', 'Your hours are counted for you, and you can tell us how the day went.']
];
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** The page's colour while the sign-in is being checked, so nothing flashes. */
export function SoonBlank() { useTeal(); return <div className="soon" role="status" aria-label="Opening your page" />; }

export function ComingSoon({ os, email, notice }: { os: Os; email?: string; notice?: string }) {
  const { signIn } = useSession();
  const [busy, setBusy] = useState(false);
  const [at, setAt] = useState(-1);
  const [done, setDone] = useState<number[]>([]);
  const touched = useRef(false);
  const punch = (i: number) => { touched.current = true; setAt(i); setDone((d) => (d.includes(i) ? d : [...d, i])); };
  useTeal();
  useEffect(() => {
    const t = setTimeout(() => { if (!touched.current) punch(0); }, calm() ? 0 : 1900);
    return () => clearTimeout(t);
  }, []);
  useEffect(() => { setBusy(false); }, [notice]);
  // Back from Google's page with the Back button: the button works again.
  useEffect(() => { const back = () => setBusy(false); addEventListener('pageshow', back); return () => removeEventListener('pageshow', back); }, []);
  return (
    <div className={`soon ${os}`}><div className="soon-in">
      <header>
        <img src="/brand/wordmark.png" alt="Project Kitab" width={157} height={44} />
        <button type="button" className="soon-sign" disabled={busy} onClick={() => { setBusy(true); void signIn(!!email); }}>{email ? 'Use another account' : 'Member sign in'}</button>
      </header>
      <main>
        <div className="soon-print"><div className="soon-slot" /><div className="soon-feed"><div className="soon-tk">
          <div className="soon-main">
            <div className="soon-pic" dangerouslySetInnerHTML={{ __html: Art.reading() }} />
            <div className="soon-txt">
              <h1>Good for one reading drive</h1>
              <div className="soon-holes">{STEPS.map(([name], i) => (
                <button key={name} type="button" aria-pressed={at === i} className={done.includes(i) ? 'done' : undefined} onClick={() => punch(i)}>
                  <span className="soon-hole">{done.includes(i) && <i />}</span>{name}
                </button>
              ))}</div>
              <p className="soon-what" aria-live="polite">{at < 0 ? 'Punch a hole to see how it will work.' : STEPS[at][1]}</p>
            </div>
          </div>
          <div className="soon-stub"><b>Coming soon</b><p>The Project Kitab Volunteer Portal opens here.</p></div>
        </div></div></div>
        {email && <p className="soon-note" role="status">You’re signed in as {email}, which isn’t a member account. Sign-up for volunteers opens soon.</p>}
        {notice && <p className="soon-note" role="alert">{notice}</p>}
      </main>
    </div></div>
  );
}
