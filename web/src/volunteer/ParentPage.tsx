import { useEffect, useState, type FormEvent } from 'react';
import { rpc } from '../lib/data';
import { messageFor } from '../lib/errors';
import type { Os } from './art';

/* What a parent or guardian sees from our email (docs/VOLUNTEER-PORTAL.md, Under-18s).
   The wording is recorded with their answer: when it changes, change the default of
   volunteer_consent_links.wording in a new migration too. */

type View = { state: 'ask' | 'agreed' | 'refused' | 'expired' | 'gone'; name?: string };

const code = () => location.hash.slice(1);

export function ParentPage({ os }: { os: Os }) {
  const [view, setView] = useState<View | null>(null);
  const [error, setError] = useState('');
  const [name, setName] = useState('');
  const [guardian, setGuardian] = useState(false);
  const [asking, setAsking] = useState(false);   // "No" is confirmed once: it deletes the account
  const [busy, setBusy] = useState(false);

  const load = () => { setError(''); rpc<View>('consent_view', { p_code: code() }).then(setView, (e) => setError(messageFor(e, 'This page could not load.'))); };
  useEffect(load, []);
  useEffect(() => { document.title = 'Consent to volunteer, Project Kitab'; }, []);

  const answer = async (agree: boolean) => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      setView(await rpc<View>('consent_answer', { p_code: code(), p_agree: agree, p_name: agree ? name.trim() : null, p_guardian: guardian }));
      setAsking(false);
      scrollTo(0, 0);
    } catch (e) { setError(messageFor(e, 'Your answer could not be saved. Try again.')); }
    setBusy(false);
  };
  const agree = (e: FormEvent) => {
    e.preventDefault();
    if (name.trim().length < 2) { setError('Enter your name.'); return; }
    if (!guardian) { setError('Tick the box to confirm you’re their parent or guardian.'); return; }
    void answer(true);
  };

  const who = view?.name ?? 'Your child';
  const problem = error && <p className="err" role="alert">{error}</p>;
  const no = asking ? (
    <div className="ask">
      <p>We’ll stop {who} joining drives and delete their account within a day. This can’t be undone.</p>
      <button type="button" className="btn soft red" disabled={busy} onClick={() => void answer(false)}><span>Yes, delete the account</span></button>
      <button type="button" className="btn text" disabled={busy} onClick={() => setAsking(false)}><span>Go back</span></button>
    </div>
  ) : null;

  let body;
  if (!view) body = error ? <><h1 className="big">This page could not open</h1>{problem}<button type="button" className="btn go" onClick={load}><span>Try again</span></button></> : <h1 className="big" role="status">Opening</h1>;
  else if (view.state === 'ask') body = (
    <>
      <h1 className="big">Can {who} volunteer with Project Kitab?</h1>
      <p className="sub">{who} is under 18 and asked to help children read at our drives. We need a parent or guardian to agree.</p>
      <h2 className="lh">What they’ll do</h2>
      <ul className="say">
        <li>Read, tell stories and play number games with groups of children, for a few hours at a time.</li>
        <li>Go to schools and community places near them. A Project Kitab drive lead is there and checks them in.</li>
        <li>Choose which drives to join. They can give up a place at any time.</li>
      </ul>
      <h2 className="lh">What we keep</h2>
      <ul className="say">
        <li>Their name, email, city and area, and the drives and hours they do. If you agree, they can add a phone number.</li>
        <li>Your email, your name and your answer.</li>
        <li>The Project Kitab team sees this. Their drive lead sees only their name and phone number.</li>
      </ul>
      <p className="lf">You can change your mind later with this same link. We then delete their account.</p>
      <form onSubmit={agree} noValidate>
        <div className="fg"><div className="fld"><label><span>Your name</span><input value={name} onChange={(e) => { setName(e.target.value); setError(''); }} autoComplete="name" maxLength={80} placeholder=" " /></label></div></div>
        <label className="tickb"><input type="checkbox" checked={guardian} onChange={(e) => { setGuardian(e.target.checked); setError(''); }} /><span>I’m {who === 'Your child' ? 'this volunteer' : who}’s parent or legal guardian</span></label>
        {problem}
        {no ?? <>
          <button type="submit" className="btn go" disabled={busy}><span>I agree</span></button>
          <button type="button" className="btn soft" disabled={busy} onClick={() => setAsking(true)}><span>No, delete the account</span></button>
        </>}
      </form>
    </>
  );
  else if (view.state === 'agreed') body = (
    <>
      <h1 className="big">Thank you. {who} can volunteer</h1>
      <p className="sub">Every drive is open to them now. Keep our email: if you change your mind, open its link again.</p>
      {problem}
      {no ?? <button type="button" className="btn soft" onClick={() => setAsking(true)}><span>I’ve changed my mind</span></button>}
    </>
  );
  else if (view.state === 'refused') body = <><h1 className="big">We’ve stopped it</h1><p className="sub">They can’t join drives any more. Their account and what we keep about them will be deleted within a day.</p></>;
  else body = <><h1 className="big">This link can’t be used</h1><p className="sub">{view.state === 'expired' ? 'It has expired.' : 'It may be from an older email, or the account no longer exists.'} If you still want to answer, reply to the email and our team will help.</p></>;

  return <div className="vol-host"><main className={`app ${os}`}><div className="plain parentp">{body}</div></main></div>;
}
