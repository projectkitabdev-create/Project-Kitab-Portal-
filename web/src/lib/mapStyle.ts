import type { StyleSpecification } from 'maplibre-gl';
import indiaOutline from '../assets/india-outline.json';

/**
 * The map in the portal's own colours, drawn from OpenFreeMap's vector tiles (OpenStreetMap data:
 * free, no key, no card, no cookies). A globe when zoomed out, a flat street map close up.
 */

export const TILE_HOST = 'https://tiles.openfreemap.org';

const NIGHT = {
  water: '#0b2b42', land: '#1c4058', green: '#1d4a4c', building: '#2a536d', road: '#46728c', main: '#7fa3b8',
  rail: '#35596f', border: '#8fb6cc', state: '#4a7690', ink: '#eaf2f6', muted: '#b9cad3', halo: '#071721', sky: '#3f7fa8'
};
const DAY: typeof NIGHT = {
  water: '#a9cbdc', land: '#f7fafb', green: '#d9ebdf', building: '#d9e4ea', road: '#b4c6d1', main: '#86a1b1',
  rail: '#b4c6d1', border: '#4a6371', state: '#8fa6b4', ink: '#0b2234', muted: '#304b5b', halo: '#ffffff', sky: '#9fd0ea'
};

// The territory Pakistan holds, roughly: its province lines and province names are not shown.
const HELD_BY_PAKISTAN = { type: 'Polygon', coordinates: [[[72.4, 33.0], [75.0, 32.6], [75.6, 34.4], [78.0, 35.4], [76.5, 37.2], [72.4, 37.0], [72.4, 33.0]]] };
const NOT_NAMED = ['Gilgit-Baltistan', 'Azad Kashmir', 'Azad Jammu and Kashmir', 'Aksai Chin'];

const name = ['coalesce', ['get', 'name_en'], ['get', 'name:latin'], ['get', 'name']] as never;
const width = (from: number, a: number, to: number, b: number) => ['interpolate', ['exponential', 1.4], ['zoom'], from, a, to, b] as never;

export function mapStyle(light: boolean): StyleSpecification {
  const c = light ? DAY : NIGHT;
  const label = (id: string, placeClass: string, minzoom: number, maxzoom: number, size: number, color: string, bold = false) => ({
    id, type: 'symbol' as const, source: 'omt', 'source-layer': 'place', minzoom, maxzoom,
    filter: ['all', ['==', ['get', 'class'], placeClass], ['!', ['in', name, ['literal', NOT_NAMED]]]] as never,
    layout: { 'text-field': name, 'text-font': [bold ? 'Noto Sans Bold' : 'Noto Sans Regular'], 'text-size': size, 'text-max-width': 8 },
    paint: { 'text-color': color, 'text-halo-color': c.halo, 'text-halo-width': 1.4 }
  });
  const road = (id: string, classes: string[], minzoom: number, color: string, w: never) => ({
    id, type: 'line' as const, source: 'omt', 'source-layer': 'transportation', minzoom,
    filter: ['in', ['get', 'class'], ['literal', classes]] as never,
    layout: { 'line-cap': 'round' as const, 'line-join': 'round' as const },
    paint: { 'line-color': color, 'line-width': w }
  });
  // India's border is drawn from our own outline (assets/india-outline.json: DataMeet, CC0, to match
  // the Survey of India), never from the tiles. The tiles only say whose a line is from zoom 5, so
  // below that no other border is drawn; above it, every tile line that touches India is left out,
  // as are lines marked disputed and the one between Pakistan and China inside India's outline.
  const boundary = (id: string, color: string, w: number, filter: unknown[]) => ({
    id, type: 'line' as const, source: 'omt', 'source-layer': 'boundary', minzoom: 5,
    filter: ['all', ['!=', ['get', 'maritime'], 1], ['!=', ['get', 'disputed'], 1], ...filter] as never,
    paint: { 'line-color': color, 'line-width': w }
  });
  const otherCountries = [['==', ['get', 'admin_level'], 2], ['has', 'adm0_l'], ['has', 'adm0_r'],
    ['!=', ['get', 'adm0_l'], 'IND'], ['!=', ['get', 'adm0_r'], 'IND'],
    ['!', ['all', ['in', ['get', 'adm0_l'], ['literal', ['PAK', 'CHN']]], ['in', ['get', 'adm0_r'], ['literal', ['PAK', 'CHN']]]]]];
  // Province lines of the territory Pakistan holds would show it as separate: left out too.
  const states = [['==', ['get', 'admin_level'], 4], ['!', ['within', HELD_BY_PAKISTAN]]];

  return {
    version: 8,
    projection: { type: 'globe' },
    glyphs: `${TILE_HOST}/fonts/{fontstack}/{range}.pbf`,
    sources: {
      india: { type: 'geojson', data: indiaOutline as never },
      omt: {
        type: 'vector', url: `${TILE_HOST}/planet`,
        attribution: '<a href="https://openfreemap.org" target="_blank" rel="noopener noreferrer">OpenFreeMap</a> <a href="https://www.openmaptiles.org/" target="_blank" rel="noopener noreferrer">© OpenMapTiles</a> <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">© OpenStreetMap</a>'
      }
    },
    // The thin haze round the sphere is what makes it read as a globe; gone once it is a street map.
    sky: { 'sky-color': c.sky, 'atmosphere-blend': ['interpolate', ['linear'], ['zoom'], 0, 0.7, 4, 0.5, 6, 0] },
    layers: [
      { id: 'land', type: 'background', paint: { 'background-color': c.land } },
      { id: 'green', type: 'fill', source: 'omt', 'source-layer': 'landcover', minzoom: 7,
        filter: ['in', ['get', 'class'], ['literal', ['wood', 'grass']]], paint: { 'fill-color': c.green, 'fill-opacity': 0.7 } },
      { id: 'park', type: 'fill', source: 'omt', 'source-layer': 'park', minzoom: 9, paint: { 'fill-color': c.green } },
      { id: 'water', type: 'fill', source: 'omt', 'source-layer': 'water', paint: { 'fill-color': c.water } },
      { id: 'building', type: 'fill', source: 'omt', 'source-layer': 'building', minzoom: 14, paint: { 'fill-color': c.building } },
      road('rail', ['rail', 'transit'], 11, c.rail, width(11, 0.6, 18, 3)),
      road('road-small', ['minor', 'service', 'path', 'track'], 13, c.road, width(13, 0.6, 18, 9)),
      road('road-mid', ['secondary', 'tertiary'], 10, c.road, width(10, 0.6, 18, 13)),
      road('road-main', ['motorway', 'trunk', 'primary'], 6, c.main, width(6, 0.5, 18, 17)),
      boundary('border-state', c.state, 0.8, states),
      boundary('border-country', c.state, 1, otherCountries),
      // About 1 km true, so it fades out before street level.
      { id: 'border-india', type: 'line', source: 'india', maxzoom: 10,
        paint: { 'line-color': c.border, 'line-width': 1.3, 'line-opacity': ['interpolate', ['linear'], ['zoom'], 8, 1, 10, 0] } },
      { id: 'road-name', type: 'symbol', source: 'omt', 'source-layer': 'transportation_name', minzoom: 13,
        layout: { 'symbol-placement': 'line', 'text-field': name, 'text-font': ['Noto Sans Regular'], 'text-size': 13 },
        paint: { 'text-color': c.muted, 'text-halo-color': c.halo, 'text-halo-width': 1.4 } },
      { id: 'landmark', type: 'symbol', source: 'omt', 'source-layer': 'poi', minzoom: 15,
        filter: ['in', ['get', 'class'], ['literal', ['school', 'college', 'library', 'hospital', 'park', 'railway', 'bus', 'town_hall']]],
        layout: { 'text-field': name, 'text-font': ['Noto Sans Regular'], 'text-size': 12, 'text-max-width': 8 },
        paint: { 'text-color': c.muted, 'text-halo-color': c.halo, 'text-halo-width': 1.4 } },
      label('suburb', 'suburb', 11, 17, 13, c.muted),
      label('village', 'village', 11, 17, 12, c.muted),
      label('town', 'town', 8, 14, 13, c.muted),
      label('city', 'city', 4, 13, 14, c.ink, true),
      label('state', 'state', 4.2, 7, 12, c.muted),
      label('country', 'country', 1.5, 5, 13, c.muted, true)
    ]
  };
}
