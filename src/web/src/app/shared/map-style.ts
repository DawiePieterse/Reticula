import type { Map as MlMap, StyleSpecification } from 'maplibre-gl';

/** What lies under the drawing: OpenStreetMap faded so the design reads over it, OpenStreetMap as it comes, or nothing. */
export type Backdrop = 'quiet' | 'street' | 'none';
export const BACKDROPS: { value: Backdrop; label: string }[] = [
  { value: 'quiet', label: 'Faded' },
  { value: 'street', label: 'Full colour' },
  { value: 'none', label: 'None' },
];

/** Names of the font stacks served from public/map-assets, so labels draw offline too. */
export const LABEL_FONT = ['Noto Sans Medium'];
export const TEXT_FONT = ['Noto Sans Regular'];

/** Building colours when the network is the subject: the houses stay in the background. */
export const CONTEXT_FILL = '#aebac3';

export function onlineStyle(attribution: string, base: string): StyleSpecification {
  return {
    version: 8,
    glyphs: `${base}map-assets/fonts/{fontstack}/{range}.pbf`,
    sources: { osm: { type: 'raster', tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'], tileSize: 256, maxzoom: 19, attribution } },
    layers: [
      { id: 'backdrop', type: 'background', paint: { 'background-color': '#f3f5f6' } },
      { id: 'osm', type: 'raster', source: 'osm' },
    ],
  };
}

/** Applies a backdrop to a map that has the online style; an offline pack keeps its own look. */
export function setBackdrop(map: MlMap, backdrop: Backdrop): void {
  if (!map.getLayer('osm')) return;
  map.setLayoutProperty('osm', 'visibility', backdrop === 'none' ? 'none' : 'visible');
  map.setPaintProperty('osm', 'raster-saturation', backdrop === 'quiet' ? -0.9 : 0);
  map.setPaintProperty('osm', 'raster-opacity', backdrop === 'quiet' ? 0.5 : 1);
}

/** A size that grows with zoom, so symbols do not cover the network when the whole project is in view. */
export const byZoom = (far: unknown, mid: unknown, near: unknown) =>
  ['interpolate', ['linear'], ['zoom'], 14, far, 16.5, mid, 19, near] as never;
