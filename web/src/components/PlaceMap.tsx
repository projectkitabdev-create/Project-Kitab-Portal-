import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import '../styles/places-map.css';
import { directionsUrl, googleMapsUrl, type LatLng } from '../lib/places';

/**
 * The map of India (Leaflet with OpenStreetMap tiles: free, no key, no card). Load it lazily: the
 * library is only for people who look at a map. Two uses: the sites as pins, or picking one point
 * (tap the map, or drag the pin).
 */

export type MapPin = { id: string; lat: number; lng: number; name: string; detail: string; tone: 'run' | 'opening' | 'off' };

type Props = {
  label: string;
  pins?: MapPin[];
  /** Points to zoom to; empty shows all of India. */
  focus: LatLng[];
  onOpen?: (id: string) => void;
  /** Given, the map picks a point instead: a tap or a drag of the pin reports it. */
  picked?: LatLng | null;
  onPick?: (lat: number, lng: number) => void;
};

const INDIA: L.LatLngBoundsLiteral = [[8, 68.5], [35.5, 96.5]];
const calm = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const icon = (tone: MapPin['tone'] | 'pick') =>
  L.divIcon({ className: `map-pin is-${tone}`, html: '<span></span>', iconSize: [32, 40], iconAnchor: [16, 38], popupAnchor: [0, -36] });

/** Built as elements, never as HTML text: names are typed by members. */
function popup(pin: MapPin, onOpen?: (id: string) => void): HTMLElement {
  const el = document.createElement('div');
  el.className = 'map-popup';
  const line = (tag: 'strong' | 'span', text: string) => { const n = document.createElement(tag); n.textContent = text; el.append(n); };
  line('strong', pin.name);
  if (pin.detail) line('span', pin.detail);
  for (const [text, href] of [['Open in Google Maps', googleMapsUrl(pin.lat, pin.lng)], ['Directions', directionsUrl(pin.lat, pin.lng)]]) {
    const a = document.createElement('a');
    a.textContent = text; a.href = href; a.target = '_blank'; a.rel = 'noopener noreferrer';
    el.append(a);
  }
  if (onOpen) {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'btn btn-secondary'; b.textContent = 'Open the site';
    b.addEventListener('click', () => onOpen(pin.id));
    el.append(b);
  }
  return el;
}

export default function PlaceMap({ label, pins = [], focus, onOpen, picked, onPick }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const layer = useRef<L.LayerGroup | null>(null);
  const [noTiles, setNoTiles] = useState(false);
  const pickRef = useRef(onPick);
  pickRef.current = onPick;
  const openRef = useRef(onOpen);
  openRef.current = onOpen;
  const focusRef = useRef(focus);
  focusRef.current = focus;

  const fit = (animate: boolean) => {
    const m = map.current;
    if (!m) return;
    const points = focusRef.current;
    const options = { animate: animate && !calm() };
    if (points.length === 0) m.fitBounds(INDIA, options);
    else if (points.length === 1) m.setView(points[0], 15, options);
    else m.fitBounds(L.latLngBounds(points), { ...options, padding: [40, 40], maxZoom: 15 });
  };

  useEffect(() => {
    // The wheel scrolls the page, not the map: zoom with the buttons, a pinch or a double click.
    const m = L.map(box.current!, { scrollWheelZoom: false, minZoom: 3, maxBounds: [[-5, 50], [48, 115]], zoomSnap: 0.5 });
    map.current = m;
    m.attributionControl.setPrefix(false);
    const tiles = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a> contributors'
    });
    tiles.on('tileerror', () => setNoTiles(true));
    tiles.on('tileload', () => setNoTiles(false));
    tiles.addTo(m);
    layer.current = L.layerGroup().addTo(m);
    m.on('click', (e: L.LeafletMouseEvent) => pickRef.current?.(e.latlng.lat, e.latlng.lng));
    fit(false);
    // In a drawer or a hidden tab the box has no size at first: measure again when it gets one.
    let width = box.current!.clientWidth;
    const watch = new ResizeObserver(([entry]) => {
      m.invalidateSize();
      if (width === 0 && entry.contentRect.width > 0) fit(false);
      width = entry.contentRect.width;
    });
    watch.observe(box.current!);
    return () => { watch.disconnect(); m.remove(); map.current = null; };
  }, []);

  const focusKey = JSON.stringify(focus);
  useEffect(() => { if (!onPick) fit(true); }, [focusKey]);   // eslint-disable-line react-hooks/exhaustive-deps

  const pinKey = JSON.stringify(pins);
  useEffect(() => {
    const group = layer.current;
    if (!group || onPick) return;
    group.clearLayers();
    for (const pin of pins) {
      L.marker([pin.lat, pin.lng], { icon: icon(pin.tone), title: pin.name, riseOnHover: true })
        .bindPopup(() => popup(pin, openRef.current && ((id) => openRef.current?.(id))), { minWidth: 180, maxWidth: 232, autoPanPaddingTopLeft: [60, 12], autoPanPaddingBottomRight: [12, 28] })
        .addTo(group);
    }
  }, [pinKey]);   // eslint-disable-line react-hooks/exhaustive-deps

  const pickedKey = picked ? picked.join(',') : '';
  useEffect(() => {
    const group = layer.current;
    const m = map.current;
    if (!group || !m || !onPick) return;
    group.clearLayers();
    if (!picked) return;
    const marker = L.marker(picked, { icon: icon('pick'), draggable: true, title: 'The chosen point: drag to move it' }).addTo(group);
    marker.on('dragend', () => { const at = marker.getLatLng(); pickRef.current?.(at.lat, at.lng); });
    if (!m.getBounds().contains(picked) || m.getZoom() < 10) m.setView(picked, 15, { animate: !calm() });
  }, [pickedKey]);   // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="place-map-frame">
      <div ref={box} className={`place-map-canvas${onPick ? ' is-picking' : ''}`} role="region" aria-label={label} />
      {noTiles && <p className="subtle map-offline">The map background isn’t loading. Check the connection; the pins and the list still work.</p>}
    </div>
  );
}
