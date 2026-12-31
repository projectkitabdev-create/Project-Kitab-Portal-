import { Suspense, lazy, useState } from 'react';
import { rpc, type useAction } from '../lib/data';
import { type LatLng, type Pin } from '../lib/places';
import { PinPicker } from './PinPicker';
import { SkeletonList } from './Skeleton';
import { MapLinks } from './PlacesOverview';

const PlaceMap = lazy(() => import('./PlaceMap'));

type Props = { siteId: string; name: string; pin: Pin | undefined; canPin: boolean; action: ReturnType<typeof useAction> };

/** A site's pin in its record: where it is, and (for its keepers and POC) setting it by tapping the
    map, typing the coordinates or using the phone's location. */
export function SiteLocation({ siteId, name, pin, canPin, action }: Props) {
  const [open, setOpen] = useState(false);
  const [point, setPoint] = useState<LatLng | null>(null);
  const edit = () => { setPoint(pin ? [pin.lat, pin.lng] : null); setOpen(true); };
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
          <PinPicker start={pin ? [pin.lat, pin.lng] : null} onChange={setPoint} />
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
