import { useEffect, useMemo, useRef, useState } from 'react';
import { rpc, useLoad } from '../lib/data';
import { DIRECTORIES, LOOK_FOR, MAX_STOPS, MESSAGES, bestOrder, findNearby, kmText, mailUrl, partnerKey, routeUrl, scanCard, unfilled, whatsappNumber, whatsappUrl, kmBetween, type Card, type Found } from '../lib/outreach';
import type { LatLng } from '../lib/places';
import { EmptyState, ErrorState } from './States';
import { PinPicker } from './PinPicker';
import { SkeletonList } from './Skeleton';
import { Field } from './Ui';
import '../styles/outreach.css';

/** A photo of a business card, read on this device into the form's fields. */
export function CardScan({ onRead }: { onRead: (card: Card) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState('');
  const read = async (photo: File | undefined) => {
    if (!photo) return;
    setBusy(true); setSaid('Reading the card. The first time takes up to a minute.');
    try {
      const card = await scanCard(photo);
      if (Object.values(card).some(Boolean)) { onRead(card); setSaid('Filled in from the card. Check every field: letters can be misread.'); }
      else setSaid('Nothing readable on that photo. Try again in better light, or type it in.');
    } catch { setSaid('The card could not be read on this device. Type it in instead.'); }
    setBusy(false);
  };
  return (
    <div className="card-scan">
      <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => input.current?.click()}>{busy ? 'Reading…' : 'Scan a business card'}</button>
      <input ref={input} type="file" accept="image/*" capture="environment" hidden aria-label="Photo of a business card"
        onChange={(e) => { void read(e.target.files?.[0]); e.target.value = ''; }} />
      <p className="field-hint" role="status">{said || 'The photo stays on your device and is not saved.'}</p>
    </div>
  );
}

type Person = { contact_id: string; name: string; phone: string | null; email: string | null };
/** Writes the message; the member reads it, sends it from their own WhatsApp or email, then logs it. */
export function MessageMaker({ partner, me, contacts, onSent }: { partner: string; me: string; contacts: Person[]; onSent: (kind: 'message' | 'email', summary: string) => void }) {
  const [who, setWho] = useState(contacts[0]?.contact_id ?? '');
  const [which, setWhich] = useState(MESSAGES[0].key);
  const person = contacts.find((c) => c.contact_id === who);
  const message = MESSAGES.find((m) => m.key === which)!;
  const start = message.text({ contact: person?.name ?? 'there', partner, me });
  const [typed, setTyped] = useState<{ from: string; text: string } | null>(null);
  const text = typed?.from === start ? typed.text : start;
  const [said, setSaid] = useState('');
  const waiting = unfilled(text);
  const copy = async () => {
    try { await navigator.clipboard.writeText(text); setSaid('Message copied.'); } catch { setSaid('Copying is blocked in this browser. Select the text instead.'); }
  };
  return (
    <div className="message-maker">
      <div className="form-row">
        <Field label="Message">
          <select value={which} onChange={(e) => setWhich(e.target.value)}>{MESSAGES.map((m) => <option key={m.key} value={m.key}>{m.label}</option>)}</select>
        </Field>
        {contacts.length > 0 && (
          <Field label="To">
            <select value={who} onChange={(e) => setWho(e.target.value)}>{contacts.map((c) => <option key={c.contact_id} value={c.contact_id}>{c.name}</option>)}</select>
          </Field>
        )}
      </div>
      <Field label="What it says" hint="Change anything. Don’t promise dates, volunteers or money before that department agrees.">
        <textarea rows={6} value={text} maxLength={1500} onChange={(e) => setTyped({ from: start, text: e.target.value })} />
      </Field>
      {waiting && <p className="notice notice-info">Replace the parts in [square brackets] first.</p>}
      <div className="actions">
        {waiting ? <button type="button" className="btn btn-secondary" disabled>Open in WhatsApp</button>
          : <a className="btn btn-secondary" href={whatsappUrl(person?.phone ?? null, text)} target="_blank" rel="noopener noreferrer">Open in WhatsApp</a>}
        {person?.email && !waiting && <a className="btn btn-text" href={mailUrl(person.email, message.subject, text)}>Write an email</a>}
        <button type="button" className="btn btn-text" disabled={waiting} onClick={() => void copy()}>Copy</button>
      </div>
      <p className="field-hint" role="status">{said || (whatsappNumber(person?.phone ?? null) ? 'You press Send yourself.' : 'No mobile number saved, so WhatsApp asks you who to send it to.')}</p>
      <div className="actions">
        <button type="button" className="btn btn-text" onClick={() => onSent('message', `Sent on WhatsApp: ${message.label.toLowerCase()}`)}>Sent on WhatsApp? Add it to the log</button>
        {person?.email && <button type="button" className="btn btn-text" onClick={() => onSent('email', `Sent by email: ${message.label.toLowerCase()}`)}>Emailed? Add it to the log</button>}
      </div>
    </div>
  );
}

const RADII = [1, 2, 5];
/** Schools, libraries, NGOs and colleges around a point, from OpenStreetMap. */
export function PartnerFinder({ known, onAdd }: { known: { name: string; city: string }[]; onAdd: (place: Found) => void }) {
  const [at, setAt] = useState<LatLng | null>(null);
  const [km, setKm] = useState(2);
  const [keys, setKeys] = useState<string[]>(['school']);
  const [found, setFound] = useState<Found[] | null>(null);
  const [state, setState] = useState<'' | 'busy' | 'failed'>('');
  const [shown, setShown] = useState(30);
  const names = useMemo(() => new Map(known.map((k) => [partnerKey(k.name), k.city])), [known]);
  const look = async () => {
    if (!at) return;
    setState('busy'); setFound(null); setShown(30);
    try { setFound(await findNearby(at, km, keys)); setState(''); } catch { setState('failed'); }
  };
  return (
    <div className="nearby">
      <h2>Find partners nearby</h2>
      <form className="form" onSubmit={(e) => { e.preventDefault(); void look(); }}>
        <PinPicker start={null} onChange={setAt} intro="Mark the middle of the area to search." />
        <fieldset className="field">
          <legend className="field-label">Look for</legend>
          <div className="nearby-kinds">
            {LOOK_FOR.map((l) => (
              <label key={l.key} className="check"><input type="checkbox" checked={keys.includes(l.key)}
                onChange={(e) => setKeys(e.target.checked ? [...keys, l.key] : keys.filter((k) => k !== l.key))} /> {l.label}</label>
            ))}
          </div>
        </fieldset>
        <Field label="Within"><select value={km} onChange={(e) => setKm(Number(e.target.value))}>{RADII.map((r) => <option key={r} value={r}>{r} km</option>)}</select></Field>
        <button type="submit" className="btn btn-primary" disabled={!at || !keys.length || state === 'busy'}>{state === 'busy' ? 'Searching…' : 'Search'}</button>
        {!at && <p className="field-hint">Choose a point on the map first.</p>}
      </form>
      <div role="status">
        {state === 'busy' && <SkeletonList label="Searching the map" />}
        {state === 'failed' && <p className="notice notice-error">The free map search is busy. Wait a minute and search again, or choose a smaller distance.</p>}
        {found && <p>{found.length ? `${found.length} found, nearest first.` : 'Nothing on the map here. Try a wider distance: small places are often missing.'}</p>}
      </div>
      {found && found.length > 0 && (
        <ul className="partner-list">
          {found.slice(0, shown).map((f) => {
            const inCity = names.get(partnerKey(f.name));
            return (
              <li key={f.id} className="nearby-row">
                <span><strong>{f.name}</strong>
                  <span className="subtle">{[f.what, kmText(f.km), f.area, f.city].filter(Boolean).join(' · ')}</span>
                  {inCity && <span className="badge-soft">Same name in the register, {inCity}</span>}
                </span>
                <span className="actions">
                  <button type="button" className="btn btn-secondary" onClick={() => onAdd(f)}>Add as partner<span className="visually-hidden">: {f.name}</span></button>
                  <a className="btn btn-text" href={`https://www.openstreetmap.org/${f.id}`} target="_blank" rel="noopener noreferrer">Map<span className="visually-hidden">: {f.name}</span></a>
                </span>
              </li>
            );
          })}
        </ul>
      )}
      {found && found.length > shown && <button type="button" className="btn btn-secondary" onClick={() => setShown(shown + 30)}>Show more</button>}
      <p className="field-hint">Places from © OpenStreetMap contributors, added by the public, so check before you call. Official lists:{' '}
        {DIRECTORIES.map((d, i) => <span key={d.url}>{i > 0 && ', '}<a href={d.url} target="_blank" rel="noopener noreferrer">{d.label}</a></span>)}.</p>
    </div>
  );
}

type PinRow = { partner_id: string; name: string; city: string; lat: number; lng: number; is_mine: boolean };
/** Puts a day's visits in the shortest order and opens the route in Google Maps. */
export function VisitPlanner() {
  const pins = useLoad(() => rpc<PinRow[]>('partner_pins'), [], { cacheKey: false });
  const [picked, setPicked] = useState<string[]>([]);
  const [from, setFrom] = useState<LatLng | null>(null);
  const [said, setSaid] = useState('');
  const live = useRef(true);
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);
  const rows = pins.data ?? [];
  const plan = useMemo(() => bestOrder(rows.filter((r) => picked.includes(r.partner_id)).map((r) => ({ ...r, at: [r.lat, r.lng] as LatLng })), from), [rows, picked, from]);
  const locate = () => {
    if (!navigator.geolocation) { setSaid('This browser can’t tell where you are.'); return; }
    setSaid('Finding you…');
    navigator.geolocation.getCurrentPosition(
      (p) => { if (live.current) { setFrom([p.coords.latitude, p.coords.longitude]); setSaid('Starting from where you are now.'); } },
      () => { if (live.current) setSaid('Your location didn’t come through. The route starts at the first visit.'); }, { timeout: 15000 });
  };
  if (pins.error && !pins.data) return <ErrorState message={pins.error} onRetry={() => void pins.reload()} />;
  return (
    <div className="planner">
      <h2>Plan a day of visits</h2>
      {!pins.data ? <SkeletonList label="Loading partners" />
        : rows.length === 0 ? <EmptyState title="No partner has a map pin yet">Open a partner and press “Add a map pin”. Partners added from “Find partners nearby” have one already.</EmptyState>
        : (
          <>
            <p className="muted">Choose up to {MAX_STOPS} visits. Only partners with a map pin show here.</p>
            <ul className="planner-list">
              {rows.map((r) => (
                <li key={r.partner_id}><label className="check"><input type="checkbox" checked={picked.includes(r.partner_id)} disabled={!picked.includes(r.partner_id) && picked.length >= MAX_STOPS}
                  onChange={(e) => setPicked(e.target.checked ? [...picked, r.partner_id] : picked.filter((x) => x !== r.partner_id))} /> <span>{r.name} <span className="subtle">{r.city}{r.is_mine ? ' · yours' : ''}</span></span></label></li>
              ))}
            </ul>
            <div className="actions"><button type="button" className="btn btn-text" onClick={locate}>Start from where I am</button></div>
            <p className="field-hint" role="status">{said}</p>
            {plan.stops.length > 1 && (
              <section aria-label="Best order">
                <h3>Best order</h3>
                <ol className="planner-order">
                  {plan.stops.map((s, i) => {
                    const before = i ? plan.stops[i - 1].at : from;
                    return <li key={s.partner_id}><strong>{s.name}</strong>{before && <span className="subtle">{kmText(kmBetween(before, s.at))} in a straight line</span>}</li>;
                  })}
                </ol>
              </section>
            )}
            {plan.stops.length > 0 && <a className="btn btn-primary" href={routeUrl(plan.stops.map((s) => s.at), from)} target="_blank" rel="noopener noreferrer">Open the route in Google Maps</a>}
          </>
        )}
    </div>
  );
}
