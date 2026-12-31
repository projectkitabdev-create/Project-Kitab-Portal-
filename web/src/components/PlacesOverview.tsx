import { Suspense, lazy, useEffect, useState, type ReactNode } from 'react';
import { formatDate } from '../lib/data';
import { STAGES, directionsUrl, driveTimes, googleMapsUrl, stageName, type LatLng, type Pin, type PlaceRow } from '../lib/places';
import '../styles/places-globe.css';
import { SkeletonList } from './Skeleton';
import type { MapPin } from './PlaceMap';

const PlaceMap = lazy(() => import('./PlaceMap'));

type Props = {
  rows: PlaceRow[];
  pins: Map<string, Pin>;
  /** Active partners per city; empty for members who don't see the board. */
  partners: Map<string, number>;
  board: boolean;
  onOpen: (id: string, edit?: boolean) => void;
  /** The page's title, views and main action: they float over the map. */
  head: ReactNode;
};

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function useWide(): boolean {
  const [wide, setWide] = useState(() => window.matchMedia('(min-width: 900px)').matches);
  useEffect(() => {
    const query = window.matchMedia('(min-width: 900px)');
    const change = () => setWide(query.matches);
    query.addEventListener('change', change);
    return () => query.removeEventListener('change', change);
  }, []);
  return wide;
}

/**
 * The map view: the whole page is a globe with our places on it. A strip of states and cities flies
 * to one and opens its card (a panel on a laptop, a sheet on a phone); a site's card carries the
 * way there. Everything on the globe is also reachable from the strip and the cards.
 */
export function PlacesOverview({ rows, pins, partners, board, onOpen, head }: Props) {
  const [area, setArea] = useState('');
  const [site, setSite] = useState('');
  const wide = useWide();
  const byId = new Map(rows.map((r) => [r.place_id, r]));
  const kids = (id: string) => rows.filter((r) => r.parent_id === id);
  const sitesUnder = (id: string): PlaceRow[] => kids(id).flatMap((r) => (r.kind === 'site' ? [r] : sitesUnder(r.place_id)));
  const cityOf = (r: PlaceRow | undefined): PlaceRow | undefined => (!r || r.kind === 'city' ? r : cityOf(byId.get(r.parent_id ?? '')));
  const citiesOf = (id: string) => kids(id).filter((c) => c.kind === 'city' && c.status === 'active');
  const states = rows.filter((r) => r.kind === 'state' && citiesOf(r.place_id).length > 0);
  const today = new Date().toISOString().slice(0, 10);

  const mapPins: MapPin[] = rows.filter((r) => r.kind === 'site').flatMap((s) => {
    const pin = pins.get(s.place_id);
    const city = cityOf(s);
    if (!pin) return [];
    const tone: MapPin['tone'] = s.status !== 'active' || !city || city.paused || city.status !== 'active' ? 'off'
      : (city.stage ?? 0) < 4 ? 'opening' : 'run';
    return [{ id: s.place_id, lat: pin.lat, lng: pin.lng, name: s.name, group: city?.place_id ?? s.place_id, groupName: city?.name ?? s.name, tone }];
  });
  const pointsOf = (list: PlaceRow[]): LatLng[] => list.flatMap((s) => { const p = pins.get(s.place_id); return p ? [[p.lat, p.lng] as LatLng] : []; });

  const chosenSite = site ? byId.get(site) : undefined;
  const chosen = area ? byId.get(area) : undefined;
  const open = !!(chosenSite || chosen);
  const focus = chosenSite ? pointsOf([chosenSite]) : [];
  const areaPoints = chosen ? pointsOf(sitesUnder(chosen.place_id)) : [];

  const showArea = (id: string) => { setSite(''); setArea(id); };
  const showSite = (id: string) => { setSite(id); setArea(cityOf(byId.get(id))?.place_id ?? ''); };
  const close = () => { setSite(''); setArea(''); };
  useEffect(() => {
    if (!open) return;
    // A record drawer closes on Escape by itself; this is only the card's turn.
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape' && !document.querySelector('.drawer')) close(); };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [open]);

  // What floats over the map, so a city or site lands clear of it.
  const pad = wide
    ? { top: 150, right: open ? 390 : 40, bottom: 130, left: 40 }
    : { top: 160, right: 16, bottom: open ? Math.round(window.innerHeight * 0.55) : 190, left: 16 };

  const siteRow = (s: PlaceRow) => (
    <li key={s.place_id}>
      <button type="button" className="globe-row" onClick={() => showSite(s.place_id)}>
        <span className="place-name">{s.name}</span>
        <span className="subtle">{[s.area, driveTimes(s) || 'Drive days not set'].filter(Boolean).join(' · ')}</span>
        {!pins.has(s.place_id) && s.can_edit && <span className="subtle">Not pinned on the map yet</span>}
      </button>
    </li>
  );

  const areaCard = (place: PlaceRow) => {
    const cities = place.kind === 'city' ? [place] : citiesOf(place.place_id);
    const sites = sitesUnder(place.place_id).filter((s) => s.status === 'active');
    const sectors = place.kind === 'city' ? kids(place.place_id).filter((s) => s.kind === 'sector' && s.status === 'active') : [];
    const next = sites.map((s) => s.next_drive).filter((d): d is string => !!d).sort()[0];
    const stage = place.kind === 'city'
      ? `${stageName(place.stage)}${place.paused ? ', paused' : ''}`
      : STAGES.map((s, i) => ({ s, n: cities.filter((c) => c.stage === i && !c.paused).length }))
        .filter((x) => x.n > 0).map((x) => `${x.n} at ${x.s}`).join(', ') || 'Paused';
    return (
      <>
        <h2>{place.name}</h2>
        {place.checkin_due && place.checkin_due <= today && place.can_edit && <p><span className="badge-soft is-alert">Check-in due</span></p>}
        <dl className="partner-facts">
          <dt>{place.kind === 'city' ? 'Stage' : 'Cities'}</dt><dd>{stage}</dd>
          <dt>Active sites</dt><dd>{sites.length}</dd>
          {board && <><dt>Active partners</dt><dd>{cities.reduce((n, c) => n + (partners.get(c.place_id) ?? 0), 0)}</dd></>}
          {place.kind === 'city' && place.lead_name && <><dt>City Lead</dt><dd>{place.lead_name}</dd></>}
          {next && <><dt>Next drive</dt><dd>{formatDate(next)}</dd></>}
        </dl>
        {place.kind === 'state'
          ? <ul className="globe-rows">{cities.map((c) => (
              <li key={c.place_id}><button type="button" className="globe-row" onClick={() => showArea(c.place_id)}>
                <span className="place-name">{c.name}</span><span className="subtle">{stageName(c.stage)}</span>
              </button></li>
            ))}</ul>
          : sites.length > 0 && <ul className="globe-rows" aria-label="Sites">{sites.map(siteRow)}</ul>}
        {sectors.length > 0 && (
          <div className="actions" aria-label="Sectors" role="group">
            {sectors.map((s) => <button key={s.place_id} type="button" className="btn btn-text" onClick={() => onOpen(s.place_id)}>{s.name}</button>)}
          </div>
        )}
        <div className="actions">
          <button type="button" className="btn btn-secondary" onClick={() => onOpen(place.place_id)}>Open the {place.kind}</button>
        </div>
      </>
    );
  };

  const siteCard = (s: PlaceRow) => {
    const pin = pins.get(s.place_id);
    const city = cityOf(s);
    return (
      <>
        <h2>{s.name}</h2>
        <p className="subtle">{[s.area, city?.name].filter(Boolean).join(', ')}</p>
        <dl className="partner-facts">
          <dt>Drive days</dt><dd>{driveTimes(s) || 'Not set'}</dd>
          <dt>POC</dt><dd>{s.poc_name ?? 'Not set'}</dd>
          <dt>Next drive</dt><dd>{s.next_drive ? formatDate(s.next_drive) : 'None planned'}</dd>
        </dl>
        {pin ? (
          <div className="actions">
            <a className="btn btn-secondary" href={directionsUrl(pin.lat, pin.lng)} target="_blank" rel="noopener noreferrer">Directions<span className="visually-hidden"> to {s.name}</span></a>
            <a className="btn btn-secondary" href={googleMapsUrl(pin.lat, pin.lng)} target="_blank" rel="noopener noreferrer">Open in Google Maps<span className="visually-hidden">: {s.name}</span></a>
          </div>
        ) : <p className="muted">Not pinned on the map yet.</p>}
        <div className="actions">
          {s.can_edit && <button type="button" className="btn btn-secondary" onClick={() => onOpen(s.place_id, true)}>Edit POC and drive days</button>}
          <button type="button" className="btn btn-secondary" onClick={() => onOpen(s.place_id)}>Open the site</button>
          {city && <button type="button" className="btn btn-text" onClick={() => showArea(city.place_id)}>Back to {city.name}</button>}
        </div>
      </>
    );
  };

  return (
    <div className={`globe${open ? ' has-card' : ''}`}>
      <Suspense fallback={<SkeletonList label="Loading the map" />}>
        <PlaceMap full label={chosen ? `Map of ${chosen.name}` : 'Globe with our places'} pins={mapPins} pad={pad} selected={site}
          focus={chosenSite ? focus : areaPoints} onPin={showSite} onGroup={showArea} onHome={close} />
      </Suspense>

      <div className="globe-head">{head}</div>

      {open && (
        <section className="globe-card" aria-label="Summary of the chosen area" aria-live="polite">
          <button type="button" className="btn btn-secondary globe-close" onClick={close}>Close<span className="visually-hidden"> the card</span></button>
          {chosenSite ? siteCard(chosenSite) : areaCard(chosen!)}
        </section>
      )}

      {states.length === 0
        ? <p className="globe-none">No cities on the map yet. They show here once added.</p>
        : (
          <ul className="globe-strip" aria-label="States and cities">
            {states.flatMap((st) => [st, ...citiesOf(st.place_id)]).map((r) => {
              const sites = sitesUnder(r.place_id).filter((s) => s.status === 'active').length;
              return (
                <li key={r.place_id} className={`is-${r.kind}`}>
                  <button type="button" className="globe-chip" aria-pressed={area === r.place_id && !site} onClick={() => (area === r.place_id && !site ? close() : showArea(r.place_id))}>
                    <span className="place-name">{r.name}</span>
                    <span className="globe-n" aria-hidden="true">{sites}</span>
                    <span className="subtle">{r.kind === 'city' ? `${STAGES[r.stage ?? 0]}${r.paused ? ', paused' : ''}` : plural(citiesOf(r.place_id).length, 'city', 'cities')}
                      <span className="visually-hidden">, {plural(sites, 'site')}</span></span>
                    {r.checkin_due && r.checkin_due <= today && r.can_edit && <span className="badge-soft is-alert">Check-in due</span>}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
    </div>
  );
}

/** The links out to Google Maps for a pinned site. */
export function MapLinks({ pin, name }: { pin: Pin; name: string }) {
  return (
    <p className="map-links">
      <a className="btn btn-text" href={googleMapsUrl(pin.lat, pin.lng)} target="_blank" rel="noopener noreferrer">Open in Google Maps<span className="visually-hidden">: {name}</span></a>
      <a className="btn btn-text" href={directionsUrl(pin.lat, pin.lng)} target="_blank" rel="noopener noreferrer">Directions<span className="visually-hidden"> to {name}</span></a>
    </p>
  );
}
