import { Suspense, lazy, useState, type ClipboardEvent } from 'react';
import { rpc, type useAction } from '../lib/data';
import { inIndiaBox, parsePair, type LatLng, type Pin } from '../lib/places';
import { Field } from './Ui';
import { SkeletonList } from './States';
import { MapLinks } from './PlacesOverview';

const PlaceMap = lazy(() => import('./PlaceMap'));

type Props = { siteId: string; name: string; pin: Pin | undefined; canPin: boolean; action: ReturnType<typeof useAction> };

/** A site's pin in its record: where it is, and (for its keepers and POC) setting it by tapping the
    map, typing the coordinates or using the phone's location. */
export function SiteLocation({ siteId, name, pin, canPin, action }: Props) {
  const [open, setOpen] = useState(false);
  const [lat, setLat] = useState('');
  const [lng, setLng] = useState('');
  const [locating, setLocating] = useState(false);
  const [hint, setHint] = useState('');
  const typed = lat.trim() !== '' && lng.trim() !== '' && Number.isFinite(Number(lat)) && Number.isFinite(Number(lng));
  const point: LatLng | null = typed && inIndiaBox(Number(lat), Number(lng)) ? [Number(lat), Number(lng)] : null;

  const set = (a: number, b: number) => { setLat(a.toFixed(6)); setLng(b.toFixed(6)); };
  const edit = () => {
    if (pin) set(pin.lat, pin.lng); else { setLat(''); setLng(''); }
    setHint('');
    setOpen(true);
  };
  // A pasted "latitude, longitude" pair fills both boxes.
  const paste = (e: ClipboardEvent) => {
    const pair = parsePair(e.clipboardData.getData('text'));
    if (pair) { e.preventDefault(); setLat(String(pair[0])); setLng(String(pair[1])); }
  };
  const locate = () => {
    if (!navigator.geolocation) { setHint('This browser can’t tell where you are. Tap the map or type the numbers.'); return; }
    setLocating(true);
    setHint('');
    navigator.geolocation.getCurrentPosition(
      (at) => {
        setLocating(false);
        set(at.coords.latitude, at.coords.longitude);
        setHint(`Accurate to about ${Math.round(at.coords.accuracy)} m. Check it on the map, then save.`);
      },
      () => { setLocating(false); setHint('Your location didn’t come through. Allow location for this site, or tap the map.'); },
      { enableHighAccuracy: true, timeout: 15000 });
  };
  const save = async (a: number | null, b: number | null, done: string) => {
    if (await action.run(() => rpc('set_site_location', { p_site_id: siteId, p_lat: a, p_lng: b }), done)) setOpen(false);
  };

  return (
    <section className="partner-section" aria-label="Location">
      <h3>Location</h3>
      {!open && (pin ? (
        <>
          <Suspense fallback={<SkeletonList label="Loading the map" />}>
            <PlaceMap label={`Map of ${name}`} focus={[[pin.lat, pin.lng]]}
              pins={[{ id: siteId, lat: pin.lat, lng: pin.lng, name, group: siteId, groupName: name, tone: 'run' }]} />
          </Suspense>
          <p className="subtle">{pin.lat}, {pin.lng}</p>
          <MapLinks pin={pin} name={name} />
        </>
      ) : <p className="muted">Not pinned on the map yet.</p>)}
      {!open && canPin && <button type="button" className="btn btn-secondary" onClick={edit}>{pin ? 'Move the pin' : 'Pin on the map'}</button>}
      {open && (
        <form className="form" onSubmit={(e) => { e.preventDefault(); if (point) void save(point[0], point[1], 'Pin saved.'); }}>
          <p className="muted">Tap the spot where the drive happens, never a child’s home.</p>
          <Suspense fallback={<SkeletonList label="Loading the map" />}>
            <PlaceMap label="Map: tap to place the pin" focus={point ? [point] : []} picked={point} onPick={set} />
          </Suspense>
          <div className="actions">
            <button type="button" className="btn btn-secondary" onClick={locate} disabled={locating}>{locating ? 'Finding you…' : 'Use my location'}</button>
          </div>
          <div role="status">{hint && <p className="subtle">{hint}</p>}</div>
          <div className="form-row">
            <Field label="Latitude"><input type="text" inputMode="decimal" value={lat} onChange={(e) => setLat(e.target.value)} onPaste={paste} required /></Field>
            <Field label="Longitude"><input type="text" inputMode="decimal" value={lng} onChange={(e) => setLng(e.target.value)} onPaste={paste} required /></Field>
          </div>
          {typed && !point && <p className="notice notice-error">That point is outside India. Latitude comes first, then longitude.</p>}
          <div className="actions">
            <button type="submit" className="btn btn-primary" disabled={action.busy || !point}>Save pin</button>
            {pin && <button type="button" className="btn btn-text" disabled={action.busy} onClick={() => void save(null, null, 'Pin removed.')}>Remove pin</button>}
            <button type="button" className="btn btn-text" onClick={() => setOpen(false)}>Cancel</button>
          </div>
        </form>
      )}
    </section>
  );
}
