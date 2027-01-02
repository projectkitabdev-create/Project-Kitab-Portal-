import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { rpc } from '../lib/data';
import { messageFor } from '../lib/errors';
import { AGE_BANDS, longDate, markFromApply, slotTime, type AgeBand } from '../lib/recruitment';
import { forgetPostLink, noticePostLink, postLink } from '../lib/postLink';
import { currentSession, isConfigured, supabase } from '../lib/supabase';
import { Field } from '../components/Ui';
import '../styles/apply.css';

/* The public page for joining Project Kitab (/apply), and the page a parent opens from our email
   (/apply/parent#code). No member account: an applicant signs in with Google, which proves the
   address is theirs, and reaches only their own application (migration 20270203000100).
   The wording a parent sees is recorded with their answer: when it changes, change the default of
   application_consent_links.wording in a new migration too. */

type Open = { name: string; closesOn: string; departments: { id: string; name: string }[] } | null;
type Time = { slotId: string; startsAt: string; endsAt: string };
type Application = {
  name: string; round: string; department: string; appliedAt: string; consent: 'not_needed' | 'waiting' | 'agreed'; parentEmail: string | null;
  stage: 'new' | 'shortlisted' | 'interview' | 'decision' | 'accepted' | 'rejected';
  interview: (Time & { link: string; canChange: boolean }) | null; times: Time[] | null;
};
type Mine = { email: string; isMember: boolean; canApply: boolean; application: Application | null };

function Shell({ children }: { children: ReactNode }) {
  return (
    <main className="apply">
      <img className="apply-mark" src="/brand/wordmark.png" alt="Project Kitab" width={200} height={56} />
      {children}
    </main>
  );
}

export function ApplyApp() {
  return <Shell>{location.pathname.startsWith('/apply/parent') ? <Parent /> : <Apply />}</Shell>;
}

function Apply() {
  const [open, setOpen] = useState<Open | undefined>();
  const [mine, setMine] = useState<Mine | null>(null);
  const [error, setError] = useState('');
  const [again, setAgain] = useState(false);

  const load = useCallback(async () => {
    setError('');
    try {
      const { data } = isConfigured ? await currentSession() : { data: { session: null } };
      if (location.pathname !== '/apply') history.replaceState(null, '', '/apply');
      const [o, m] = await Promise.all([rpc<Open>('recruitment_open'), data.session ? rpc<Mine>('my_application') : null]);
      setMine(m);
      setOpen(o);
    } catch (e) { setError(messageFor(e, 'This page could not load. Check your connection and try again.')); }
  }, []);
  useEffect(() => { document.title = 'Join Project Kitab'; noticePostLink(); void load(); }, [load]);

  const signIn = async () => {
    markFromApply();
    const { error: failed } = await supabase.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: location.origin, queryParams: { prompt: 'select_account' } } });
    if (failed) setError('Google sign-in could not start. Try again.');
  };
  // This device only, and only when asked: a member may be signed in to the portal here.
  const signOut = async () => { await supabase.auth.signOut({ scope: 'local' }); setMine(null); void load(); };

  if (error) return <><h1>This page could not open</h1><p role="alert">{error}</p><button type="button" className="btn btn-primary" onClick={() => void load()}>Try again</button></>;
  if (open === undefined) return <p role="status">Opening…</p>;
  const account = mine && <p className="apply-foot">Signed in as {mine.email}. <button type="button" className="btn btn-text" onClick={() => void signOut()}>Use another account</button></p>;

  if (mine?.isMember) return <><h1>You’re already a member</h1><p>This page is for people who want to join. Your work is in the member portal.</p><a className="btn btn-primary" href="/">Open the portal</a>{account}</>;
  if (mine?.application && !(again && mine.canApply)) return <><Status a={mine.application} onMine={setMine} onGone={() => { void supabase.auth.signOut({ scope: 'local' }); setMine(null); }} />
    {mine.canApply && open && <section className="card"><h2>{open.name} is open</h2><p>You can apply again until {longDate(open.closesOn)}.</p><button type="button" className="btn btn-primary" onClick={() => setAgain(true)}>Apply again</button></section>}{account}</>;
  if (!open) return <><h1>We’re not taking applications now</h1><p>Please look again later. If you have applied, sign in to see where your application is.</p>{!mine && <button type="button" className="btn btn-secondary" onClick={() => void signIn()}>See my application</button>}{account}</>;
  if (!mine) return (
    <>
      <h1>Join Project Kitab</h1>
      <p className="lead">We help children read. Tell us who you are and which team you’d like to join.</p>
      <section className="card">
        <h2>{open.name}</h2>
        <p>Open until {longDate(open.closesOn)}, for {open.departments.map((d) => d.name).join(', ')}.</p>
        <ol className="apply-steps"><li>Apply. It takes about five minutes.</li><li>If we’d like to talk, you choose a time for an online interview.</li><li>We aim to answer within 5 days of your interview.</li></ol>
        <button type="button" className="btn btn-primary" onClick={() => void signIn()}>Continue with Google</button>
        <p className="field-hint">We use your Google account only to check that your email address is yours. Already applied? Sign in the same way to see where it is.</p>
      </section>
    </>
  );
  return <><Form open={open} email={mine.email} onMine={(m) => { setMine(m); setAgain(false); scrollTo(0, 0); }} />{account}</>;
}

function Form({ open, email, onMine }: { open: NonNullable<Open>; email: string; onMine: (m: Mine) => void }) {
  const [f, setF] = useState({ name: '', city: '', age: '' as AgeBand | '', dept: open.departments.length === 1 ? open.departments[0].id : '', why: '', link: '', parent: '', agree: false });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = (x: Partial<typeof f>) => { setF((p) => ({ ...p, ...x })); setError(''); };
  const send = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      onMine(await rpc<Mine>('apply_to_join', { p_department_id: f.dept, p_name: f.name, p_city: f.city, p_age_band: f.age, p_why: f.why, p_work_link: f.link.trim() || null,
        p_parent_email: f.age === 'under_18' ? f.parent : null, p_agree: f.agree, p_link: postLink() }));
      forgetPostLink();
    } catch (x) { setError(messageFor(x, 'Your application could not be sent. Try again.')); setBusy(false); }
  };
  return (
    <>
      <h1>Your application</h1>
      <p className="lead">{open.name}, open until {longDate(open.closesOn)}.</p>
      <form className="card form" onSubmit={(e) => void send(e)}>
        <Field label="Full name"><input type="text" value={f.name} onChange={(e) => set({ name: e.target.value })} autoComplete="name" minLength={2} maxLength={80} required /></Field>
        <Field label="Email" hint="From your Google account. We write to you here."><input type="email" value={email} readOnly /></Field>
        <Field label="City"><input type="text" value={f.city} onChange={(e) => set({ city: e.target.value })} autoComplete="address-level2" minLength={2} maxLength={60} required /></Field>
        <Field label="Your age"><select value={f.age} onChange={(e) => set({ age: e.target.value as AgeBand })} required><option value="">Choose</option>{Object.entries(AGE_BANDS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
        {f.age === 'under_18' && <Field label="A parent’s or guardian’s email" hint="We ask them first. Nobody reads your application until they agree."><input type="email" value={f.parent} onChange={(e) => set({ parent: e.target.value })} maxLength={254} required /></Field>}
        <Field label="Which team?"><select value={f.dept} onChange={(e) => set({ dept: e.target.value })} required><option value="">Choose</option>{open.departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select></Field>
        <Field label="Why do you want to join?" hint={`${f.why.trim().length} of 1,500 characters. At least 30.`}><textarea rows={6} value={f.why} onChange={(e) => set({ why: e.target.value })} minLength={30} maxLength={1500} required /></Field>
        <Field label="A link to your work, if you have one" hint="It must start with https:// and open without a password."><input type="url" value={f.link} onChange={(e) => set({ link: e.target.value })} pattern="https://.+" maxLength={1000} placeholder="https://" /></Field>
        <label className="check-row"><input type="checkbox" checked={f.agree} onChange={(e) => set({ agree: e.target.checked })} required /><span>I agree that Project Kitab’s HR team, Council and my interviewers may read this to decide on my application.</span></label>
        <p className="field-hint">If you don’t join, we delete everything here 6 months after this round closes. You can withdraw and delete it yourself before we decide.</p>
        {error && <p className="notice notice-error" role="alert">{error}</p>}
        <button type="submit" className="btn btn-primary" disabled={busy}>Send my application</button>
      </form>
    </>
  );
}

const SAYS: Record<Application['stage'], [string, string]> = {
  new: ['We have your application', 'Our HR team is reading it. We’ll email you either way.'],
  shortlisted: ['We’d like to talk to you', 'Choose a time for your interview. It is online, and all times are India time.'],
  interview: ['Your interview is booked', 'Open the link at your time. All times are India time.'],
  decision: ['Thank you for talking to us', 'We aim to answer within 5 days of your interview.'],
  accepted: ['Welcome to Project Kitab', 'We’d love you to join. Look for an email with your invitation, and sign in with this same Google account.'],
  rejected: ['We can’t offer you a place this time', 'Thank you for the time you gave this. We’ve written to you by email.']
};

function Status({ a, onMine, onGone }: { a: Application; onMine: (m: Mine) => void; onGone: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [sure, setSure] = useState(false);
  const [changing, setChanging] = useState(false);
  const [gone, setGone] = useState(false);
  const [parent, setParent] = useState(a.parentEmail ?? '');
  const act = async (work: () => Promise<void>) => {
    if (busy) return;
    setBusy(true); setError('');
    try { await work(); } catch (e) { setError(messageFor(e, 'That did not work. Try again.')); }
    setBusy(false);
  };
  const waiting = a.consent === 'waiting';
  const [title, text] = waiting ? ['Waiting for your parent or guardian', 'We email them soon, usually within two hours. Once they agree, our HR team reads your application. Without an answer in 30 days, we delete it.'] : SAYS[a.stage];
  const choose = !waiting && (a.stage === 'shortlisted' || changing);
  if (gone) return <><h1>Your application is deleted</h1><p>We’ve removed everything you sent us. You can apply again while a round is open.</p><button type="button" className="btn btn-secondary" onClick={onGone}>Done</button></>;
  return (
    <>
      <h1>{title}</h1>
      <p className="lead">{text}</p>
      <section className="card">
        <p className="apply-what"><strong>{a.department}</strong>{a.round}, sent {longDate(a.appliedAt)}</p>
        {error && <p className="notice notice-error" role="alert">{error}</p>}
        {waiting && (
          <form className="form" onSubmit={(e) => { e.preventDefault(); void act(async () => onMine(await rpc<Mine>('application_set_parent_email', { p_email: parent }))); }}>
            <Field label="Their email" hint="Wrong address? Correct it and we’ll write to the new one. Ask them to look in spam too."><input type="email" value={parent} onChange={(e) => setParent(e.target.value)} maxLength={254} required /></Field>
            <button type="submit" className="btn btn-secondary" disabled={busy || parent.trim().toLowerCase() === a.parentEmail}>Save the address</button>
          </form>
        )}
        {a.stage === 'interview' && a.interview && !changing && (
          <>
            <p className="apply-when">{slotTime(a.interview.startsAt)}</p>
            <div className="actions">
              <a className="btn btn-primary" href={a.interview.link} target="_blank" rel="noreferrer">Open the interview link</a>
              {a.interview.canChange && <button type="button" className="btn btn-secondary" onClick={() => setChanging(true)}>Change the time</button>}
            </div>
            {!a.interview.canChange && <p className="field-hint">It’s less than 12 hours away, so the time can’t be changed here. Reply to our email if you can’t come.</p>}
          </>
        )}
        {choose && (a.times?.length ? (
          <ul className="apply-times" aria-label="Times you can choose">
            {a.times.map((t) => <li key={t.slotId}><button type="button" className="btn btn-secondary" disabled={busy} onClick={() => void act(async () => { onMine(await rpc<Mine>('application_book', { p_slot_id: t.slotId })); setChanging(false); })}>{slotTime(t.startsAt)}</button></li>)}
          </ul>
        ) : <p>{changing ? 'There are no other times now.' : 'There are no times yet. We’ll email you when there are.'}</p>)}
        {changing && <button type="button" className="btn btn-text" onClick={() => setChanging(false)}>Keep my time</button>}
      </section>
      {a.stage !== 'accepted' && a.stage !== 'rejected' && (sure ? (
        <div className="card">
          <p>This deletes your application and everything in it. It can’t be undone.</p>
          <div className="actions">
            <button type="button" className="btn btn-danger" disabled={busy} onClick={() => void act(async () => { await rpc('application_withdraw'); setGone(true); })}>Yes, delete it</button>
            <button type="button" className="btn btn-secondary" onClick={() => setSure(false)}>Keep it</button>
          </div>
        </div>
      ) : <button type="button" className="btn btn-text" onClick={() => setSure(true)}>Withdraw my application</button>)}
    </>
  );
}

type Consent = { state: 'ask' | 'agreed' | 'refused' | 'expired' | 'gone'; name?: string; department?: string };

function Parent() {
  const [view, setView] = useState<Consent | null>(null);
  const [error, setError] = useState('');
  const [name, setName] = useState('');
  const [guardian, setGuardian] = useState(false);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const code = location.hash.slice(1);
  useEffect(() => {
    document.title = 'Consent to join, Project Kitab';
    rpc<Consent>('application_consent_view', { p_code: code }).then(setView, (e) => setError(messageFor(e, 'This page could not load. Reload it to try again.')));
  }, [code]);
  const answer = async (agree: boolean) => {
    if (busy) return;
    setBusy(true); setError('');
    try { setView({ department: view?.department, ...await rpc<Consent>('application_consent_answer', { p_code: code, p_agree: agree, p_name: agree ? name : null, p_guardian: guardian }) }); setAsking(false); scrollTo(0, 0); }
    catch (e) { setError(messageFor(e, 'Your answer could not be saved. Try again.')); }
    setBusy(false);
  };
  const who = view?.name ?? 'Your child';
  const problem = error && <p className="notice notice-error" role="alert">{error}</p>;
  const no = asking && (
    <div className="stack">
      <p>We’ll delete {who}’s application now. This can’t be undone.</p>
      <div className="actions"><button type="button" className="btn btn-danger" disabled={busy} onClick={() => void answer(false)}>Yes, delete it</button><button type="button" className="btn btn-secondary" onClick={() => setAsking(false)}>Go back</button></div>
    </div>
  );
  if (!view) return error ? <><h1>This page could not open</h1>{problem}</> : <p role="status">Opening…</p>;
  if (view.state === 'agreed') return <><h1>Thank you. We’ll read {who}’s application</h1><p>We’ll write to {who} about it. Keep our email: if you change your mind, open its link again.</p>{problem}{no || <button type="button" className="btn btn-secondary" onClick={() => setAsking(true)}>I’ve changed my mind</button>}</>;
  if (view.state === 'refused') return <><h1>The application is deleted</h1><p>We’ve removed what {who} sent us, and your email address. Thank you for telling us.</p></>;
  if (view.state !== 'ask') return <><h1>This link can’t be used</h1><p>{view.state === 'expired' ? 'It has expired.' : 'It may be from an older email, or the application no longer exists.'} If you still want to answer, reply to our email and our team will help.</p></>;
  return (
    <>
      <h1>Can {who} join Project Kitab?</h1>
      <p className="lead">{who} is under 18 and applied to join our {view.department} team. We need a parent or guardian to agree before we read the application.</p>
      <section className="card">
        <h2>What would happen</h2>
        <ul><li>Our HR team reads the application. They may invite {who} to an online interview.</li><li>If we offer a place, {who} gets an account in our member portal and does volunteer work for the {view.department} team.</li></ul>
        <h2>What we keep</h2>
        <ul><li>{who}’s name, email, city, age band, and what they wrote. Also interviewers’ notes.</li><li>Your email, your name and your answer.</li><li>Only our HR team, Council and {who}’s interviewer see the application.</li><li>If {who} doesn’t join, we delete all of it 6 months after applications close.</li></ul>
        <p>You can change your mind later with this same link. We then delete the application.</p>
        <form className="form" onSubmit={(e) => { e.preventDefault(); void answer(true); }}>
          <Field label="Your name"><input type="text" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" minLength={2} maxLength={80} required /></Field>
          <label className="check-row"><input type="checkbox" checked={guardian} onChange={(e) => setGuardian(e.target.checked)} required /><span>I’m {view.name ? `${who}’s` : 'this applicant’s'} parent or legal guardian</span></label>
          {problem}
          {no || <div className="actions"><button type="submit" className="btn btn-primary" disabled={busy}>I agree</button><button type="button" className="btn btn-secondary" onClick={() => setAsking(true)}>No, delete it</button></div>}
        </form>
      </section>
    </>
  );
}
