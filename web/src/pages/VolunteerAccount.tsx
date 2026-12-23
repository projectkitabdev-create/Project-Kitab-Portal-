import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useSession } from '../lib/session';
import { rpc, useAction } from '../lib/data';
import { HEARD, daysUntil, type MyVolunteer } from '../lib/volunteer';
import { CenterPanel } from '../components/States';
import { Field, Notice, ViewSwitch } from '../components/Ui';
import '../styles/volunteer.css';

const PROMISES: [string, string][] = [
  ['Be on time, and stay', 'Arrive when your ticket says and stay until cleanup is done.'],
  ['Ask before you help', 'Ask a child before any physical contact, even to guide a hand.'],
  ['No photos on your accounts', 'Never post a photo of a child on your own accounts.'],
  ['Tell us early', 'If you can’t come, say so 24 hours before.']
];
const STEPS = ['What should we call you?', 'Where can you volunteer?', 'How did you hear about us?', 'Our promise to every child'];

/** What a volunteer account sees: the sign-up steps, then where their request stands. */
export function VolunteerAccount({ mine, email }: { mine: MyVolunteer; email: string }) {
  const { signOut } = useSession();
  const [state, setState] = useState(mine);
  return (
    <CenterPanel label="Volunteer with Project Kitab">
      {state.volunteer ? <Request state={state} onChange={setState} /> : <SignUp state={state} onDone={setState} />}
      <p className="identity">Signed in as {email}</p>
      <button type="button" className="btn btn-secondary btn-block" onClick={() => void signOut()}>
        {state.volunteer ? 'Sign out' : 'Sign out and use another account'}
      </button>
    </CenterPanel>
  );
}

function SignUp({ state, onDone }: { state: MyVolunteer; onDone: (next: MyVolunteer) => void }) {
  const [step, setStep] = useState(0);
  const [f, setF] = useState({ name: '', adult: '' as '' | 'yes' | 'no', phone: '', city: '', area: '', heard: '' });
  const [problem, setProblem] = useState('');
  const action = useAction();
  const title = useRef<HTMLHeadingElement>(null);
  const moved = useRef(false);
  useEffect(() => { if (moved.current) title.current?.focus(); }, [step]);
  const set = (k: keyof typeof f) => (v: string) => { setF((x) => ({ ...x, [k]: v })); setProblem(''); };

  const check = () => {
    if (step === 0) {
      if (f.name.trim().length < 2) return 'Enter your name.';
      if (!f.adult) return 'Choose Yes or No.';
      if (f.adult === 'yes' && !/^(\+?91)?[6-9]\d{9}$/.test(f.phone.replace(/[\s()-]/g, ''))) return 'Enter a 10-digit Indian mobile number.';
    }
    if (step === 1 && (f.city.trim().length < 2 || f.area.trim().length < 2)) return 'Enter your city and your area.';
    if (step === 2 && !f.heard) return 'Choose one.';
    return '';
  };
  const next = async (e: FormEvent) => {
    e.preventDefault();
    const p = check();
    setProblem(p);
    if (p) return;
    moved.current = true;
    if (step < 3) { setStep(step + 1); return; }
    await action.run(async () => {
      onDone(await rpc<MyVolunteer>('volunteer_sign_up', {
        p_name: f.name, p_adult: f.adult === 'yes', p_phone: f.adult === 'yes' ? f.phone : null,
        p_city: f.city, p_area: f.area, p_heard: f.heard, p_promise: true
      }));
    }, 'Request sent.');
  };

  return (
    <form className="vol-form" onSubmit={(e) => void next(e)} noValidate>
      <p className="page-context">Step {step + 1} of 4</p>
      <h1 ref={title} tabIndex={-1}>{STEPS[step]}</h1>
      {step === 0 && (
        <>
          <p className="notice notice-info">Volunteer sign-up. If Project Kitab invited you as a member, sign out and use the Google account the invitation was sent to.</p>
          <Field label="Name" hint="Your drive lead uses this to find you on the day.">
            <input type="text" value={f.name} onChange={(e) => set('name')(e.target.value)} autoComplete="name" maxLength={80} required />
          </Field>
          <div>
            <p className="field-label" aria-hidden="true">Are you 18 or over?</p>
            <ViewSwitch label="Are you 18 or over?" value={f.adult} options={[{ value: 'yes', label: 'Yes' }, { value: 'no', label: 'No' }]} onChange={set('adult')} />
          </div>
          {f.adult === 'yes' && (
            <Field label="Mobile number" hint="Only the team and your drive lead can see it.">
              <input type="tel" inputMode="tel" autoComplete="tel" value={f.phone} onChange={(e) => set('phone')(e.target.value)} maxLength={20} required />
            </Field>
          )}
          {f.adult === 'no' && <p>You can join. Once you’re approved, you’ll have {state.consentDays} days to get a parent’s or guardian’s consent.</p>}
        </>
      )}
      {step === 1 && (
        <>
          <p className="lead">We’ll show drives near you first.</p>
          <Field label="City"><input type="text" value={f.city} onChange={(e) => set('city')(e.target.value)} autoComplete="address-level2" maxLength={60} required /></Field>
          <Field label="Area" hint="Your neighbourhood. We don’t need your address."><input type="text" value={f.area} onChange={(e) => set('area')(e.target.value)} maxLength={80} required /></Field>
        </>
      )}
      {step === 2 && (
        <fieldset className="vol-options">
          <legend>This helps us find more volunteers.</legend>
          {Object.entries(HEARD).map(([k, label]) => (
            <label key={k}><input type="radio" name="heard" checked={f.heard === k} onChange={() => set('heard')(k)} /> {label}</label>
          ))}
        </fieldset>
      )}
      {step === 3 && (
        <>
          <p className="lead">Every volunteer agrees to these four things.</p>
          <ul className="vol-promises">{PROMISES.map(([t, d]) => <li key={t}><strong>{t}</strong><span>{d}</span></li>)}</ul>
        </>
      )}
      {problem && <p className="notice notice-error" role="alert">{problem}</p>}
      <Notice notice={action.notice} />
      <div className="actions">
        {step > 0 && <button type="button" className="btn btn-secondary" onClick={() => { moved.current = true; setProblem(''); setStep(step - 1); }}>Back</button>}
        <button type="submit" className="btn btn-primary" disabled={action.busy}>{step < 3 ? 'Continue' : action.busy ? 'Sending' : 'I promise, send my request'}</button>
      </div>
    </form>
  );
}

const WORDS = {
  waiting: ['Request sent', 'The Volunteer Management team reads every request. We aim to answer within 3 days. Open this page again to see the answer.'],
  approved: ['You’re approved', 'Welcome to Project Kitab. Drives will appear here when they open.'],
  paused: ['Your account is paused', 'You can’t join drives for now. Speak to your drive lead or the Volunteer Management team.'],
  declined: ['We can’t take your request forward', 'Thank you for offering your time.']
} as const;

function Request({ state, onChange }: { state: MyVolunteer; onChange: (next: MyVolunteer) => void }) {
  const v = state.volunteer!;
  const [title, text] = WORDS[v.status];
  const askParent = (v.consent === 'needed' || v.consent === 'email_given') && v.status !== 'declined';
  const left = v.consentDueOn ? daysUntil(v.consentDueOn) : null;
  return (
    <div className="vol-form">
      <h1>{title}</h1>
      <p className="lead">{text}</p>
      {v.consent === 'refused' && <p className="notice notice-info">Your parent or guardian said no, so you can’t join drives.</p>}
      {askParent && (
        <section className="vol-parent" aria-labelledby="vol-parent-h">
          <h2 id="vol-parent-h">A parent or guardian needs to agree</h2>
          <p>
            {left === null ? `You can join drives for ${state.consentDays} days after you’re approved. After that, drives lock until they agree.`
              : left < 0 ? 'Drives are locked until they agree.'
                : left === 0 ? 'Today is the last day to join drives without their consent.'
                  : `${left} ${left === 1 ? 'day' : 'days'} left. After that, drives lock until they agree.`}
          </p>
          <ParentEmail saved={v.parentEmail} onChange={onChange} />
        </section>
      )}
    </div>
  );
}

function ParentEmail({ saved, onChange }: { saved: string | null; onChange: (next: MyVolunteer) => void }) {
  const [editing, setEditing] = useState(!saved);
  const [email, setEmail] = useState('');
  const action = useAction();
  if (!editing && saved) {
    return (
      <>
        <p>We’ll email <strong className="vol-email">{saved}</strong> to ask for their consent.</p>
        <button type="button" className="btn btn-secondary" onClick={() => setEditing(true)}>Change the email</button>
        <Notice notice={action.notice} />
      </>
    );
  }
  return (
    <form onSubmit={(e) => {
      e.preventDefault();
      void action.run(async () => { onChange(await rpc<MyVolunteer>('volunteer_set_parent_email', { p_email: email })); setEditing(false); }, 'Email saved.');
    }}>
      <Field label="Their email" hint="We only use it to ask for their consent.">
        <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="off" autoCapitalize="none" maxLength={254} required />
      </Field>
      <Notice notice={action.notice} />
      <button type="submit" className="btn btn-primary" disabled={action.busy}>Save the email</button>
    </form>
  );
}
