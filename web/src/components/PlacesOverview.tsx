import { Suspense, lazy, useRef, useState } from 'react';
import { formatDate } from '../lib/data';
import { STAGES, directionsUrl, driveTimes, googleMapsUrl, stageName, type LatLng, type Pin, type PlaceRow } from '../lib/places';
import { EmptyState, SkeletonList } from './States';
import type { MapPin } from './PlaceMap';

const PlaceMap = lazy(() => import('./PlaceMap'));

type Props = {
  rows: PlaceRow[];
  pins: Map<string, Pin>;
  /** Active partners per city; empty for members who don't see the board. */
  partners: Map<string, number>;
  board: boolean;
  onOpen: (id: string) => void;
};

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const running = (c: PlaceRow) => (c.stage ?? 0) >= 4 && !c.paused && c.status === 'active';

/**
 * The map view: a map of India with a pin per site, a preview for each state and city (tap one to
 * zoom to it and read its numbers), and the same places as a list.
 */
export function PlacesOverview({ rows, pins, partners, board, onOpen }: Props) {
  const [area, setArea] = useState('');
  const top = useRef<HTMLDivElement>(null);
  const byId = new Map(rows.map((r) => [r.place_id, r]));
  const kids = (id: string) => rows.filter((r) => r.parent_id === id);
  const sitesUnder = (id: string): PlaceRow[] => kids(id).flatMap((r) => (r.kind === 'site' ? [r] : sitesUnder(r.place_id)));
  const cityOf = (r: PlaceRow | undefined): PlaceRow | undefined => (!r || r.kind === 'city' ? r : cityOf(byId.get(r.parent_id ?? '')));
  const citiesOf = (id: string) => kids(id).filter((c) => c.kind === 'city');
  const states = rows.filter((r) => r.kind === 'state' && citiesOf(r.place_id).length > 0);
  const allSites = rows.filter((r) => r.kind === 'site');

  const mapPins: MapPin[] = allSites.flatMap((s) => {
    const pin = pins.get(s.place_id);
    if (!pin) return [];
    const city = cityOf(s);
    const tone: MapPin['tone'] = s.status !== 'active' || !city || city.paused || city.status !== 'active' ? 'off'
      : (city.stage ?? 0) < 4 ? 'opening' : 'run';
    const detail = [s.area, city?.name, driveTimes(s), tone === 'opening' ? 'City being opened' : tone === 'off' ? 'Not running' : '']
      .filter(Boolean).join(' · ');
    return [{ id: s.place_id, lat: pin.lat, lng: pin.lng, name: s.name, detail, tone }];
  });
  const pointsOf = (list: PlaceRow[]): LatLng[] => list.flatMap((s) => { const p = pins.get(s.place_id); return p ? [[p.lat, p.lng] as LatLng] : []; });

  const summary = (id: string) => {
    const place = byId.get(id);
    const cities = place?.kind === 'city' ? [place] : citiesOf(id);
    const sites = sitesUnder(id).filter((s) => s.status === 'active');
    return {
      cities, sites,
      pinned: sites.filter((s) => pins.has(s.place_id)).length,
      partners: cities.reduce((n, c) => n + (partners.get(c.place_id) ?? 0), 0),
      stage: place?.kind === 'city'
        ? `${stageName(place.stage)}${place.paused ? ', paused' : ''}`
        : STAGES.map((s, i) => ({ s, n: cities.filter((c) => c.stage === i && !c.paused).length }))
          .filter((x) => x.n > 0).map((x) => `${x.n} at ${x.s}`).join(', ') || 'Paused',
      nextDrive: sites.map((s) => s.next_drive).filter((d): d is string => !!d).sort()[0]
    };
  };
  const show = (id: string) => {
    setArea(id);
    top.current?.scrollIntoView({ block: 'nearest', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  };

  const selected = area ? byId.get(area) : undefined;
  const current = selected ? summary(selected.place_id) : null;
  const active = allSites.filter((s) => s.status === 'active');
  const shownStates = states.filter((s) => citiesOf(s.place_id).some(running));
  const siteList = (id: string) => <SiteList sites={kids(id).filter((s) => s.kind === 'site' && s.status === 'active')} pins={pins} onOpen={onOpen} />;

  return (
    <>
      <div className="place-atlas" ref={top}>
        <Suspense fallback={<SkeletonList label="Loading the map" />}>
          <PlaceMap label={selected ? `Map of ${selected.name}` : 'Map of India with our sites'} pins={mapPins}
            focus={selected ? pointsOf(sitesUnder(selected.place_id)) : []} onOpen={onOpen} />
        </Suspense>

        <div className="place-atlas-side">
          <section className="place-summary" aria-label="Summary of the chosen area" aria-live="polite">
            <h2>{selected ? selected.name : 'All of India'}</h2>
            {current && selected ? (
              <>
                <dl className="partner-facts">
                  <dt>{selected.kind === 'city' ? 'Stage' : 'Cities'}</dt><dd>{current.stage}</dd>
                  <dt>Active sites</dt><dd>{current.sites.length}</dd>
                  {board && <><dt>Active partners</dt><dd>{current.partners}</dd></>}
                  {selected.kind === 'city' && selected.lead_name && <><dt>City Lead</dt><dd>{selected.lead_name}</dd></>}
                  {current.nextDrive && <><dt>Next drive</dt><dd>{formatDate(current.nextDrive)}</dd></>}
                </dl>
                <p className="subtle">
                  {current.pinned === 0 ? 'No site here is pinned on the map yet.' : `${current.pinned} of ${plural(current.sites.length, 'site')} on the map.`}
                </p>
                <div className="actions">
                  <button type="button" className="btn btn-secondary" onClick={() => onOpen(selected.place_id)}>Open the {selected.kind}</button>
                  <button type="button" className="btn btn-text" onClick={() => setArea('')}>Show all of India</button>
                </div>
              </>
            ) : (
              <p className="subtle">
                {plural(active.length, 'active site')}, {mapPins.length === 0 ? 'none pinned yet' : `${plural(mapPins.length, 'pin')} on the map`}.
                {states.length > 0 && ' Choose a state or city to zoom in.'}
              </p>
            )}
          </section>

          {states.length > 0 && (
            <ul className="chapter-list" aria-label="States and cities">
              {states.flatMap((st) => [st, ...citiesOf(st.place_id)]).map((r) => {
                const s = summary(r.place_id);
                return (
                  <li key={r.place_id} className={`is-${r.kind}`}>
                    <button type="button" className="chapter" aria-pressed={area === r.place_id} onClick={() => setArea(area === r.place_id ? '' : r.place_id)}>
                      <span className="place-name">{r.name}</span>
                      <span className="subtle">{r.kind === 'city' ? `${STAGES[r.stage ?? 0]}${r.paused ? ', paused' : ''}` : plural(s.cities.length, 'city', 'cities')}</span>
                      <span className="subtle">{plural(s.sites.length, 'site')}{board ? ` · ${plural(s.partners, 'partner')}` : ''}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>

      {shownStates.length === 0 ? (
        <EmptyState title="No running cities yet">Cities are listed here once they reach Sustain, with their active sites and drive days.</EmptyState>
      ) : (
        <div className="place-map">
          {shownStates.map((st) => (
            <section key={st.place_id} className="place-state" aria-label={st.name}>
              <h2>{st.name}</h2>
              {citiesOf(st.place_id).filter(running).map((c) => (
                <div key={c.place_id} className="place-city">
                  <h3>
                    <button type="button" className="place-link" onClick={() => onOpen(c.place_id)}>{c.name}</button>
                    <span className="subtle"> · {plural(c.sites ?? 0, 'site')}{c.lead_name ? ` · lead ${c.lead_name}` : ''}</span>
                    {c.checkin_due && c.checkin_due <= new Date().toISOString().slice(0, 10) && c.can_edit && <span className="badge-soft is-alert">Check-in due</span>}
                    <button type="button" className="btn btn-text place-zoom" onClick={() => show(c.place_id)}>Show on map<span className="visually-hidden">: {c.name}</span></button>
                  </h3>
                  {siteList(c.place_id)}
                  {kids(c.place_id).filter((s) => s.kind === 'sector' && s.status === 'active').map((sec) => (
                    <div key={sec.place_id} className="place-sector">
                      <h4><button type="button" className="place-link" onClick={() => onOpen(sec.place_id)}>{sec.name}</button>
                        {sec.lead_name && <span className="subtle"> · lead {sec.lead_name}</span>}</h4>
                      {siteList(sec.place_id)}
                    </div>
                  ))}
                </div>
              ))}
            </section>
          ))}
        </div>
      )}
    </>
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

function SiteList({ sites, pins, onOpen }: { sites: PlaceRow[]; pins: Map<string, Pin>; onOpen: (id: string) => void }) {
  if (sites.length === 0) return null;
  return (
    <ul className="place-list">
      {sites.map((s) => {
        const pin = pins.get(s.place_id);
        return (
          <li key={s.place_id}>
            <button type="button" className="place-row" onClick={() => onOpen(s.place_id)}>
              <span className="place-name">{s.name}</span>
              {s.area && <span className="subtle">{s.area}</span>}
              <span className="place-when">{driveTimes(s) || 'Drive days not set'}</span>
              <span className="subtle">POC {s.poc_name ?? 'not set'}{s.next_drive ? ` · next drive ${formatDate(s.next_drive)}` : ''}</span>
              {!pin && s.can_edit && <span className="subtle">Not pinned on the map yet</span>}
            </button>
            {pin && <MapLinks pin={pin} name={s.name} />}
          </li>
        );
      })}
    </ul>
  );
}
