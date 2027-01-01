import { Suspense, lazy, useState } from 'react';
import { inIndiaBox, parseMapsLink, type LatLng } from '../lib/places';
import { Field } from './Ui';
import { SkeletonList } from './Skeleton';

const PlaceMap = lazy(() => import('./PlaceMap'));

/** Choosing a spot: paste a Google Maps link, tap the map, use the phone's location or type the numbers. */
export function PinPicker({ start, onChange, intro = 'Mark the spot where the drive happens, never a child’s home.' }: { start: LatLng | null; onChange: (point: LatLng | null) => void; intro?: string }) {
  const [lat, setLat] = useState(start ? String(start[0]) : '');
  const [lng, setLng] = useState(start ? String(start[1]) : '');
  const [link, setLink] = useState('');
  const [locating, setLocating] = useState(false);
  const [hint, setHint] = useState('');
  const read = (a: string, b: string): LatLng | null =>
    a.trim() !== '' && b.trim() !== '' && inIndiaBox(Number(a), Number(b)) ? [Number(a), Number(b)] : null;
  const put = (a: string, b: string) => { setLat(a); setLng(b); onChange(read(a, b)); };
  const set = (a: number, b: number) => put(a.toFixed(6), b.toFixed(6));
  const point = read(lat, lng);
  const typed = lat.trim() !== '' && lng.trim() !== '';

  const pasted = (text: string) => {
    setLink(text);
    if (!text.trim()) { setHint(''); return; }
    const pair = parseMapsLink(text);
    if (pair) { set(pair[0], pair[1]); setHint('Pin placed from the link. Check it on the map.'); }
    else if (/maps\.app\.goo\.gl|goo\.gl\/maps/i.test(text)) setHint('That is a short link. Open it, then copy the long address from the browser’s address bar.');
    else setHint('No location in that link. Copy the address of the place from Google Maps.');
  };
  const locate = () => {
    if (!navigator.geolocation) { setHint('This browser can’t tell where you are. Tap the map or paste a link.'); return; }
    setLocating(true);
    setHint('');
    navigator.geolocation.getCurrentPosition(
      (at) => {
        setLocating(false);
        set(at.coords.latitude, at.coords.longitude);
        setHint(`Accurate to about ${Math.round(at.coords.accuracy)} m. Check it on the map.`);
      },
      () => { setLocating(false); setHint('Your location didn’t come through. Allow location for this site, or tap the map.'); },
      { enableHighAccuracy: true, timeout: 15000 });
  };

  return (
    <>
      <p className="muted">{intro}</p>
      <Field label="Google Maps link" hint="In Google Maps, open the place and copy the address or link.">
        <input type="text" inputMode="url" value={link} onChange={(e) => pasted(e.target.value)} />
      </Field>
      <div role="status">{hint && <p className="subtle">{hint}</p>}</div>
      <Suspense fallback={<SkeletonList label="Loading the map" />}>
        <PlaceMap label="Map: tap to place the pin" focus={point ? [point] : []} picked={point} onPick={set} />
      </Suspense>
      <div className="actions">
        <button type="button" className="btn btn-secondary" onClick={locate} disabled={locating}>{locating ? 'Finding you…' : 'Use my location'}</button>
      </div>
      <div className="form-row">
        <Field label="Latitude"><input type="text" inputMode="decimal" value={lat} onChange={(e) => put(e.target.value, lng)} /></Field>
        <Field label="Longitude"><input type="text" inputMode="decimal" value={lng} onChange={(e) => put(lat, e.target.value)} /></Field>
      </div>
      {typed && !point && <p className="notice notice-error">That point is outside India. Latitude comes first, then longitude.</p>}
    </>
  );
}
