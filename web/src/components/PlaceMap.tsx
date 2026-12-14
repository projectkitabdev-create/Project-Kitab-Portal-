import { useEffect, useRef, useState } from 'react';
import { AttributionControl, LngLatBounds, Map as GlMap, Marker, setWorkerUrl, type PaddingOptions } from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import 'maplibre-gl/dist/maplibre-gl.css';
import '../styles/places-map.css';
import { mapStyle } from '../lib/mapStyle';
import type { LatLng } from '../lib/places';

/**
 * The map (MapLibre with OpenFreeMap tiles: free, no key, no card). A globe when zoomed out. Load it
 * lazily: the library is only for people who look at a map. Three uses: the full-page globe of our
 * places, a small map of one site, and picking a point (tap the map, or drag the pin).
 * Phones and laptops get the same moves: drag to spin, pinch or scroll to zoom. North stays up.
 */

setWorkerUrl(workerUrl);

export type MapPin = { id: string; lat: number; lng: number; name: string; group: string; groupName: string; tone: 'run' | 'opening' | 'off' };

type Props = {
  label: string;
  pins?: MapPin[];
  /** Points to fly to; empty shows the whole globe with India in front. */
  focus: LatLng[];
  /** The full-page map: the wheel zooms and the zoom buttons show. */
  full?: boolean;
  /** Room covered by parts floating over the map. */
  pad?: PaddingOptions;
  selected?: string;
  onPin?: (id: string) => void;
  /** A coin that stands for one city was tapped. */
  onGroup?: (group: string) => void;
  onHome?: () => void;
  /** Given, the map picks a point instead: a tap or a drag of the pin reports it. */
  picked?: LatLng | null;
  onPick?: (lat: number, lng: number) => void;
};

const INDIA_CENTRE: [number, number] = [80, 21];
const INDIA: [[number, number], [number, number]] = [[68.5, 8], [96.5, 35.5]];
const NO_PAD: PaddingOptions = { top: 0, right: 0, bottom: 0, left: 0 };
const isLight = () => document.documentElement.dataset.theme === 'light';

export default function PlaceMap({ label, pins = [], focus, full, pad = NO_PAD, selected, onPin, onGroup, onHome, picked, onPick }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<GlMap | null>(null);
  const [failed, setFailed] = useState(false);
  const [noTiles, setNoTiles] = useState(false);
  // The map's own handlers are bound once; they read the latest props from here.
  const now = useRef({ pins, focus, full, pad, selected, onPin, onGroup, onPick });
  now.current = { pins, focus, full, pad, selected, onPin, onGroup, onPick };
  const redraw = useRef(() => {});

  const fit = (animate: boolean) => {
    const m = map.current;
    const el = box.current;
    if (!m || !el) return;
    const { focus: points, full: whole, pad: p } = now.current;
    const { top = 0, right = 0, bottom = 0, left = 0 } = p;
    const offset: [number, number] = [(left - right) / 2, (top - bottom) / 2];
    // MapLibre jumps instead of flying for people who ask for reduced motion.
    const go = (center: [number, number], zoom: number) =>
      (animate ? m.flyTo({ center, zoom, offset, speed: 1.4 }) : m.easeTo({ center, zoom, offset, duration: 0 }));
    if (points.length === 0) {
      if (!whole) { m.fitBounds(INDIA, { animate: false }); return; }
      // As large as the free space allows, so all of the sphere shows.
      const room = Math.max(160, Math.min(el.clientWidth - left - right, el.clientHeight - top - bottom));
      go(INDIA_CENTRE, Math.log2((room * 1.25 * Math.cos((INDIA_CENTRE[1] * Math.PI) / 180) * Math.PI) / 512));
      return;
    }
    if (points.length === 1) { go([points[0][1], points[0][0]], 15); return; }
    const bounds = points.reduce((b, [lat, lng]) => b.extend([lng, lat]), new LngLatBounds());
    const camera = m.cameraForBounds(bounds, { padding: { top: top + 40, right: right + 40, bottom: bottom + 40, left: left + 40 }, maxZoom: 14 });
    if (!camera?.center || camera.zoom === undefined) return;
    if (animate) m.flyTo({ ...camera, speed: 1.4 }); else m.jumpTo(camera);
  };

  useEffect(() => {
    let m: GlMap;
    try {
      m = new GlMap({
        container: box.current!, style: mapStyle(isLight()), center: INDIA_CENTRE, zoom: 2,
        minZoom: 0.5, maxZoom: 18, attributionControl: false,
        dragRotate: false, pitchWithRotate: false, touchPitch: false,
        // A small map inside a page leaves the wheel to the page.
        scrollZoom: !!now.current.full
      });
    } catch { setFailed(true); return; }
    map.current = m;
    m.touchZoomRotate.disableRotation();
    m.keyboard.disableRotation();
    m.addControl(new AttributionControl({ compact: false }), now.current.full ? 'top-right' : 'bottom-right');
    m.on('click', (e) => now.current.onPick?.(e.lngLat.lat, e.lngLat.lng));
    m.on('error', () => setNoTiles(true));
    m.on('sourcedata', (e) => { if ((e as { tile?: unknown }).tile) setNoTiles(false); });

    // Coins and pins. Ones that would sit on each other share a coin, so every city stays tappable.
    let drawn: Marker[] = [];
    let drawnKey = '';
    const draw = () => {
      const { pins: all, selected: on, onPick: picking, full: whole } = now.current;
      const far = !!whole && m.getZoom() < 8;
      const clusters: { pins: MapPin[]; x: number; y: number }[] = [];
      if (!picking) {
        const groups = new Map<string, MapPin[]>();
        for (const pin of all) {
          const key = far ? pin.group : pin.id;
          groups.set(key, [...(groups.get(key) ?? []), pin]);
        }
        for (const list of groups.values()) {
          const at = m.project([mean(list, 'lng'), mean(list, 'lat')]);
          const near = far ? clusters.find((c) => Math.hypot(c.x - at.x, c.y - at.y) < 56) : undefined;
          if (near) near.pins.push(...list); else clusters.push({ pins: [...list], x: at.x, y: at.y });
        }
      }
      const key = JSON.stringify([far, on, clusters.map((c) => c.pins.map((p) => [p.id, p.lat, p.lng, p.name, p.tone]))]);
      if (key === drawnKey) return;
      drawnKey = key;
      for (const marker of drawn) marker.remove();
      drawn = clusters.map(({ pins: list }) => {
        const groups = [...new Set(list.map((p) => p.group))];
        const el = document.createElement(whole ? 'button' : 'div');
        if (el instanceof HTMLButtonElement) el.type = 'button';
        const tone = list.some((p) => p.tone === 'run') ? 'run' : list[0].tone;
        if (far) {
          // Built as elements, never as HTML text: names are typed by members.
          const count = document.createElement('b');
          count.textContent = String(list.length);
          const word = document.createElement('i');
          word.textContent = groups.length === 1 ? list[0].groupName : `${list[0].groupName} +${groups.length - 1}`;
          el.className = `pm-coin is-${tone}`;
          el.append(count, word);
        } else {
          el.className = `pm-pin is-${tone}${list[0].id === on ? ' is-on' : ''}`;
          el.append(document.createElement('b'));
          el.title = list[0].name;
        }
        el.addEventListener('click', (e) => {
          e.stopPropagation();
          if (!far) now.current.onPin?.(list[0].id);
          else if (groups.length === 1) now.current.onGroup?.(groups[0]);
          else m.fitBounds(list.reduce((b, p) => b.extend([p.lng, p.lat]), new LngLatBounds()), { padding: 120, maxZoom: 12 });
        });
        const marker = new Marker({ element: el, anchor: 'center' }).setLngLat([mean(list, 'lng'), mean(list, 'lat')]).addTo(m);
        // After adding: MapLibre puts its own "Map marker" label on the element.
        el.setAttribute('aria-label', far ? `${el.querySelector('i')!.textContent}: ${list.length} ${list.length === 1 ? 'site' : 'sites'}` : list[0].name);
        return marker;
      });
    };
    redraw.current = draw;
    m.on('moveend', draw);
    fit(false);
    draw();

    const theme = new MutationObserver(() => m.setStyle(mapStyle(isLight())));
    theme.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    // In a drawer the box has no size at first, and a turned phone changes it: measure and refit.
    let size = `${box.current!.clientWidth}x${box.current!.clientHeight}`;
    const watch = new ResizeObserver(([entry]) => {
      const next = `${Math.round(entry.contentRect.width)}x${Math.round(entry.contentRect.height)}`;
      if (next === size) return;
      size = next;
      m.resize();
      if (!now.current.onPick) { fit(false); draw(); }
    });
    watch.observe(box.current!);
    return () => { watch.disconnect(); theme.disconnect(); m.remove(); map.current = null; redraw.current = () => {}; };
  }, []);   // eslint-disable-line react-hooks/exhaustive-deps

  // Fly when what is in view changes: a chosen city or site, or the card opening beside the map.
  const viewKey = JSON.stringify([focus, pad]);
  const shown = useRef(viewKey);
  useEffect(() => {
    if (shown.current === viewKey) return;
    shown.current = viewKey;
    if (!onPick) fit(true);
  }, [viewKey]);   // eslint-disable-line react-hooks/exhaustive-deps

  const pinKey = JSON.stringify([pins, selected]);
  useEffect(() => { redraw.current(); }, [pinKey]);

  const pickedKey = picked ? picked.join(',') : '';
  useEffect(() => {
    const m = map.current;
    if (!m || !onPick || !picked) return;
    const at: [number, number] = [picked[1], picked[0]];
    const el = document.createElement('div');
    el.className = 'pm-pick';
    el.title = 'The chosen point: drag to move it';
    const marker = new Marker({ element: el, anchor: 'bottom', draggable: true }).setLngLat(at).addTo(m);
    marker.on('dragend', () => { const to = marker.getLngLat(); now.current.onPick?.(to.lat, to.lng); });
    if (!m.getBounds().contains(at) || m.getZoom() < 10) m.easeTo({ center: at, zoom: 15 });
    return () => { marker.remove(); };
  }, [pickedKey]);   // eslint-disable-line react-hooks/exhaustive-deps

  if (failed) return <p className="subtle pm-failed">This device can’t draw the map. The list of places and the Google Maps links still work.</p>;
  return (
    <div className={`pm-frame${full ? ' is-full' : ''}`}>
      <div ref={box} className={`pm-canvas${onPick ? ' is-picking' : ''}`} role="region" aria-label={label} />
      <div className="pm-zoom">
          <button type="button" aria-label="Zoom in" onClick={() => map.current?.zoomIn()}>+</button>
          <button type="button" aria-label="Zoom out" onClick={() => map.current?.zoomOut()}>−</button>
          {full && <button type="button" aria-label="Show the whole globe" onClick={() => {
            // With a card open, closing it flies home; with none, fly there now.
            if (now.current.focus.length === 0) fit(true);
            onHome?.();
          }}>
            <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2">
              <circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18" />
            </svg>
          </button>}
      </div>
      {noTiles && <p className="subtle pm-offline" role="status">The map background isn’t loading. Check the connection; the pins and the list still work.</p>}
    </div>
  );
}

function mean(list: MapPin[], key: 'lat' | 'lng'): number {
  return list.reduce((n, p) => n + p[key], 0) / list.length;
}
