import { useEffect, useState } from 'react';
import { rpc, useAction, useLoad } from '../../lib/data';
import { Field } from '../Ui';
import { ErrorState } from '../States';
import { SkeletonList } from '../Skeleton';

/** The public donation page: whether visitors see it, and the facts it shows about the trust. */
type Settings = { state: 'closed' | 'contact'; legalName: string | null; registration: string | null; address: string | null;
  contactPerson: string | null; contactEmail: string | null; botSiteKey: string | null; deskLive: boolean; canChange: boolean };

const FIELDS = [
  ['legalName', 'Registered name of the trust', 160], ['registration', 'Registration number', 120], ['address', 'Registered address', 400],
  ['contactPerson', 'Contact person', 120], ['contactEmail', 'Contact email', 200], ['botSiteKey', 'Turnstile site key', 100]
] as const;
type Form = Record<(typeof FIELDS)[number][0], string>;

export function PublicPage({ action }: { action: ReturnType<typeof useAction> }) {
  const page = useLoad(() => rpc<Settings>('give_settings'), [], { cacheKey: false });
  const [f, setF] = useState<Form | null>(null);
  const d = page.data;
  useEffect(() => { if (d) setF(Object.fromEntries(FIELDS.map(([k]) => [k, d[k] ?? ''])) as Form); }, [d]);
  if (page.error && !d) return <ErrorState message={page.error} onRetry={() => void page.reload()} />;
  if (!d || !f) return <SkeletonList label="Loading the public page" />;
  const save = (state: Settings['state']) => void action.run(async () => {
    await rpc('set_give_page', { p_state: state, p_legal_name: f.legalName, p_registration: f.registration, p_address: f.address,
      p_contact_person: f.contactPerson, p_contact_email: f.contactEmail, p_bot_site_key: f.botSiteKey });
    await page.reload();
  }, state === 'contact' ? 'Visitors can now see the page and contact you.' : 'Saved. The page is closed.');
  return (
    <div className="stack">
      <p className="muted">Visitors to <strong>give.projectkitab.org</strong> see: <strong>{d.state === 'contact' ? 'who we are and Contact us' : '“Not open yet”'}</strong>. Contributions can’t be made there yet.</p>
      <div className="actions"><a className="btn btn-secondary" href="/give-preview">Preview the whole page</a></div>
      {!d.deskLive && <p className="notice">The page can’t take questions until the desk is open to real donors.</p>}
      {d.canChange ? (
        <form className="card form" onSubmit={(e) => { e.preventDefault(); save(d.state); }}>
          {FIELDS.map(([k, label, max]) => (
            <Field key={k} label={label}><input type={k === 'contactEmail' ? 'email' : 'text'} maxLength={max} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} /></Field>
          ))}
          <div className="actions">
            <button type="submit" className="btn btn-secondary" disabled={action.busy}>Save details</button>
            {d.state === 'closed'
              ? <button type="button" className="btn btn-primary" disabled={action.busy || !d.deskLive} onClick={() => save('contact')}>Open for contact</button>
              : <button type="button" className="btn btn-danger" disabled={action.busy} onClick={() => save('closed')}>Close the page</button>}
          </div>
        </form>
      ) : <p className="muted">The Council or a Managing Trustee opens the page.</p>}
    </div>
  );
}
