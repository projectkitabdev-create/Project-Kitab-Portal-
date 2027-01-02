import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { SessionProvider, useSession } from '../lib/session';
import { installChunkReload } from '../lib/chunkReload';
import { PORTAL_URL, type MyVolunteer } from '../lib/volunteer';
import { VolunteerApp } from './app';
import type { Os } from './art';
import { installVolunteerWorker } from './worker';
import { ParentPage } from './ParentPage';
import { ComingSoon, SoonBlank, useComingSoon } from './ComingSoon';
import { DrivePage } from './DrivePage';
import { linkedDrive, wantDrive } from './driveLink';
import { noticePostLink } from '../lib/postLink';
import { TeamPanel, useBesideTeam } from './team';
import { practise, stopPractice } from './server';
import { pushForVolunteers, resyncPush } from '../lib/push';
import './base.css';
import './ios.css';
import './android.css';
import './wide.css';

/** Android phones and tablets get Material; iPhones and every laptop get the iPhone look (owner, 24 Dec 2026). */
const os: Os = /Android/.test(navigator.userAgent) ? 'android' : 'ios';

/** Follows the iPhone's text size setting, within what the ticket can hold. */
function followTextSize(): void {
  if (os !== 'ios' || !CSS.supports('font', '-apple-system-body')) return;
  const probe = document.createElement('i');
  probe.style.font = '-apple-system-body';
  document.body.append(probe);
  document.documentElement.style.fontSize = `${Math.max(15, Math.min(23, parseFloat(getComputedStyle(probe).fontSize) || 17))}px`;
  probe.remove();
}

let app: VolunteerApp | null = null;

/** Holds the app. It draws itself (app.ts), so React only starts it, stops it and passes news on. */
function Host({ email, mine, notice }: { email: string; mine: MyVolunteer | null; notice?: string }) {
  const { signIn, signOut, keepVolunteer } = useSession();
  const box = useRef<HTMLDivElement>(null);
  const deps = useRef({ email, mine, notice, signIn, signOut, onMine: keepVolunteer });
  useEffect(() => {
    const running = new VolunteerApp(box.current!, os, deps.current);
    app = running;
    return () => { running.destroy(); app = null; };
  }, []);
  // The session came back after no signal, or was checked again: fetch what is new.
  const first = useRef(true);
  const isVolunteer = !!mine?.volunteer;
  useEffect(() => { if (isVolunteer) void resyncPush(); }, [isVolunteer]);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    void app?.refresh();
  }, [mine]);
  const team = useBesideTeam(mine?.volunteer?.status === 'approved');
  return <div className={`vol-host${team ? ' withteam' : ''}`}><div ref={box} />{team && <TeamPanel team={team} />}</div>;
}

/** Members look around on made-up drives until volunteers arrive. Nothing here is sent or saved. */
function Preview({ email }: { email: string }) {
  const { signIn, signOut } = useSession();
  const box = useRef<HTMLDivElement>(null);
  const deps = useRef({ signIn, signOut });
  useEffect(() => {
    const mine = practise();
    const running = new VolunteerApp(box.current!, os, { email, mine, ...deps.current, onMine: () => undefined });
    app = running;
    return () => { running.destroy(); app = null; stopPractice(); };
  }, [email]);
  const team = useBesideTeam(true);
  return (
    <div className={`vol-host preview${team ? ' withteam' : ''}`}>
      <div className="preview-strip"><span>Preview with made-up drives</span><a href={PORTAL_URL}>Member portal</a></div>
      <div ref={box} />
      {team && <TeamPanel team={team} />}
    </div>
  );
}

function Message({ title, text, email, children }: { title: string; text: string; email?: string; children?: React.ReactNode }) {
  const { signOut } = useSession();
  return (
    <div className="vol-host"><main className={`app ${os}`}><div className="plain">
      <h1 className="big">{title}</h1>
      <p className="sub">{text}</p>
      {children}
      {email !== undefined && <button type="button" className="btn soft" onClick={() => void signOut()}><span>Use another Google account</span></button>}
      {email && <p className="lf">Signed in as {email}</p>}
    </div></main></div>
  );
}

function Gate() {
  const { state } = useSession();
  const soon = useComingSoon();
  // Someone already looking around, or signing in, is not moved when the answer changes under them.
  const [previewing, setPreviewing] = useState(false);
  useEffect(() => { if (state.status === 'ready' && soon) setPreviewing(true); else if (state.status !== 'ready') setPreviewing(false); }, [state.status, soon]);
  if (soon !== false) {
    if (state.status === 'loading' || (soon === null && state.status !== 'volunteer')) return <SoonBlank />;
    if (state.status === 'signed-out') return <ComingSoon os={os} notice={state.notice} />;
    if (state.status === 'not-member') return <ComingSoon os={os} email={state.email} />;
  }
  if (state.status === 'ready' && (soon || previewing)) return <Preview email={state.profile.member.email} />;
  switch (state.status) {
    case 'config-missing': return <Message title="Not set up yet" text="This copy of the site has no connection settings." />;
    case 'loading': return <Message title="Opening your page" text="Checking your sign-in." />;
    case 'signed-out': return <Host key="out" email="" mine={null} notice={state.notice} />;
    case 'volunteer': return <Host key={state.email} email={state.email} mine={state.mine} />;
    case 'not-member': return (
      <Message title="Sign-up isn’t open yet" email={state.email} text="Project Kitab will open volunteer sign-up here soon. If you already have a volunteer account, use the Google account you signed up with." />
    );
    case 'ready': return (
      <Message title="You’re a member" email={state.profile.member.email} text="This page is for on-field volunteers. Members join drives from the member portal.">
        <a className="btn go" href={PORTAL_URL}><span>Open the member portal</span></a>
      </Message>
    );
    case 'error': return (
      <Message title="This page could not open" text={state.message} email="">
        <button type="button" className="btn go" onClick={() => location.reload()}><span>Try again</span></button>
      </Message>
    );
  }
}

/** A shared drive link: volunteers go straight to the drive in the app, everyone else sees its public page. */
function Door() {
  const { state } = useSession();
  const [drive, setDrive] = useState(linkedDrive);
  const enter = !!drive && state.status === 'volunteer';
  useEffect(() => {
    if (!enter) return;
    wantDrive(drive);
    history.replaceState(null, '', '/');
    setDrive(null);
  }, [enter, drive]);
  if (enter) return <SoonBlank />;
  return drive ? <DrivePage os={os} id={drive} /> : <Gate />;
}

/** A parent opens /parent from an email. No account, no sign-in: the code after # is the key. */
const forParent = location.pathname === '/parent';

noticePostLink();
pushForVolunteers();
followTextSize();
installChunkReload();
installVolunteerWorker(() => app?.idle ?? true);
// Coming back to the app, getting signal back, and a quiet check while a ticket is on screen.
const wake = () => { if (document.visibilityState === 'visible') void app?.refresh(); };
document.addEventListener('visibilitychange', () => { followTextSize(); wake(); });
addEventListener('online', wake);
addEventListener('offline', wake);
setInterval(() => { if (navigator.onLine) wake(); }, 120_000);

createRoot(document.getElementById('root')!).render(forParent ? <ParentPage os={os} /> : <SessionProvider><Door /></SessionProvider>);
