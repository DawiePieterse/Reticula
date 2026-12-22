import { Component, ElementRef, OnDestroy, afterNextRender, computed, effect, input, output, signal, untracked, viewChild } from '@angular/core';
import type { FeatureCollection as GjCollection } from 'geojson';
import type { GeoJSONSource, Map as MlMap, MapMouseEvent } from 'maplibre-gl';
import { Position, bounds, emptyCollection, positionsOf, withIdProperty } from '../projects/geo';
import { MapKey } from '../../shared/map-key';
import { Backdrop, LABEL_FONT, byZoom, setBackdrop } from '../../shared/map-style';
import { CANDIDATE_ICON, FIELD_LEGEND, NETWORK_ICON, lineColour, lineDash, registerSymbols } from '../../shared/symbols';
import { AnyGeometry, BUILDING_COLOURS, FeatureCollection, flagIncomplete } from '../projects/layout.api';
import { GpsFix } from './field.api';
import { basemapStyle } from './map/basemap';
import { LocalMapPack } from './map/map-pack.store';

export type FieldMode = 'select' | 'building' | 'site' | 'route';

const WORKER_PATH = 'maplibre/maplibre-gl-worker.mjs';
const SOURCES = ['stands', 'network', 'buildings', 'candidates', 'draft', 'gps'] as const;
type Coll = FeatureCollection<unknown, AnyGeometry> | null;

/** Field map: tap a building or candidate to select it, tap to place, or tap out a route. */
@Component({
  selector: 'app-field-map',
  imports: [MapKey],
  template: `
    <div class="map" #mapEl [class.placing]="mode() !== 'select'"></div>
    <app-map-key [items]="legend" [proposed]="true" [hasBackdrop]="!pack()" [(backdrop)]="backdrop" />
    @if (mode() === 'route') {
      <div class="route-tools">
        <span>{{ draft().length }} points</span>
        <button type="button" (click)="undoPoint()" [disabled]="!draft().length">Undo</button>
        <button type="button" class="primary" (click)="finishRoute()" [disabled]="draft().length < 2">Finish route</button>
      </div>
    }
  `,
  styles: `
    :host { display: block; position: relative; height: 100%; }
    .map { position: absolute; inset: 0; }
    .placing { outline: 3px solid var(--accent); outline-offset: -3px; }
    .route-tools {
      position: absolute; left: 50%; transform: translateX(-50%); bottom: calc(var(--tools, 0px) + 1.25rem); z-index: 2; white-space: nowrap; display: flex; gap: .5rem; align-items: center;
      background: var(--surface); padding: .5rem .75rem; border-radius: var(--radius); box-shadow: var(--shadow-float); font-weight: 600;
    }
  `,
})
export class FieldMap implements OnDestroy {
  readonly stands = input<Coll>(null);
  /** The authority's existing network, drawn for reference. */
  readonly network = input<Coll>(null);
  readonly buildings = input<Coll>(null);
  readonly candidates = input<Coll>(null);
  readonly selectedId = input<string | null>(null);
  readonly mode = input<FieldMode>('select');
  readonly gps = input<GpsFix | null>(null);
  /** The offline basemap on the device; the online basemap shows without one. */
  readonly pack = input<LocalMapPack | null>(null);

  readonly buildingSelect = output<string>();
  readonly candidateSelect = output<string>();
  readonly mapTap = output<Position>();
  readonly routeFinish = output<Position[]>();

  protected readonly draft = signal<Position[]>([]);
  protected readonly legend = FIELD_LEGEND;
  protected readonly backdrop = signal<Backdrop>('quiet');
  private readonly mapEl = viewChild.required<ElementRef<HTMLDivElement>>('mapEl');
  private map: MlMap | null = null;
  private fitted = false;
  private shownPack: string | null = null;

  private readonly gpsCollection = computed<GjCollection>(() => {
    const g = this.gps();
    return { type: 'FeatureCollection', features: g ? [{ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: [g.lon, g.lat] } }] : [] };
  });

  private readonly draftCollection = computed(() => {
    const d = this.draft();
    return {
      type: 'FeatureCollection',
      features: [
        ...(d.length >= 2 ? [{ type: 'Feature', id: 'l', properties: {}, geometry: { type: 'LineString', coordinates: d } }] : []),
        ...d.map((p, i) => ({ type: 'Feature', id: `p${i}`, properties: {}, geometry: { type: 'Point', coordinates: p } })),
      ],
    } as never;
  });

  constructor() {
    effect(() => this.set('stands', this.stands()));
    effect(() => this.set('network', flagIncomplete(this.network())));
    effect(() => {
      const b = this.buildings();
      untracked(() => {
        this.set('buildings', b);
        if (!this.fitted && b?.features.length && this.map) this.fitTo(b);
      });
    });
    effect(() => {
      const c = this.candidates();
      this.set('candidates', c);
      // Before any buildings are imported, the marked and proposed sites set the view.
      if (!this.fitted && c?.features.length && !this.buildings()?.features.length && this.map) this.fitTo(c);
    });
    effect(() => this.set('gps', this.gpsCollection() as never));
    effect(() => this.set('draft', this.draftCollection()));
    effect(() => {
      const id = this.selectedId();
      untracked(() => this.highlight(id));
    });
    effect(() => {
      if (this.mode() !== 'route') untracked(() => this.draft.set([]));
    });
    effect(() => {
      const b = this.backdrop();
      if (this.map?.getLayer('stands-line')) setBackdrop(this.map, b);
    });
    effect(() => {
      const pack = this.pack();
      untracked(() => void this.showBasemap(pack));
    });

    afterNextRender(async () => {
      const { Map, NavigationControl, setWorkerUrl } = await import('maplibre-gl');
      setWorkerUrl(new URL(WORKER_PATH, document.baseURI).href);
      const pack = this.pack();
      this.shownPack = pack?.packId ?? null;
      const map = new Map({ container: this.mapEl().nativeElement, style: await basemapStyle(pack), center: [25, -29], zoom: 4.6, attributionControl: { compact: true } });
      map.addControl(new NavigationControl(), 'top-right');
      // Each basemap change brings a new style; the project layers are added again on top of it.
      map.on('style.load', async () => {
        for (const s of SOURCES) map.addSource(s, { type: 'geojson', data: { type: 'FeatureCollection', features: [] }, promoteId: 'id' });
        await registerSymbols(map);
        if (!map.getSource('stands')) return; // the style changed again while the icons were drawn; the next style.load adds the layers
        setBackdrop(map, this.backdrop());
        map.addLayer({ id: 'stands-fill', type: 'fill', source: 'stands', minzoom: 14, paint: { 'fill-color': '#ffffff', 'fill-opacity': 0.55 } });
        map.addLayer({ id: 'stands-line', type: 'line', source: 'stands', paint: { 'line-color': '#7d8b96', 'line-width': byZoom(0.3, 0.8, 1.4) } });
        // The authority's existing network and the field's candidates in the drawing standard's symbols (shared/symbols).
        map.addLayer({ id: 'network-line', type: 'line', source: 'network', filter: ['==', ['geometry-type'], 'LineString'],
          paint: { 'line-color': lineColour('assetType') as never, 'line-width': ['match', ['get', 'assetType'], ['mv_line', 'mv_cable'], 3, 2] as never,
            'line-dasharray': lineDash('assetType') as never, 'line-opacity': 0.85 } });
        map.addLayer({ id: 'network-point', type: 'symbol', source: 'network', filter: ['==', ['geometry-type'], 'Point'],
          layout: { 'icon-image': NETWORK_ICON as never, 'icon-size': byZoom(['match', ['get', 'assetType'], 'pole', 0.16, 0.6], ['match', ['get', 'assetType'], 'pole', 0.35, 0.8], ['match', ['get', 'assetType'], 'pole', 0.6, 1.1]), 'icon-allow-overlap': true, 'icon-ignore-placement': true } });
        map.addLayer({ id: 'network-incomplete', type: 'circle', source: 'network', filter: ['all', ['==', ['geometry-type'], 'Point'], ['==', ['get', 'incomplete'], true]],
          paint: { 'circle-radius': 15, 'circle-opacity': 0, 'circle-stroke-color': '#fb8500', 'circle-stroke-width': 2 } });
        const typeColour = ['match', ['get', 'effectiveType'], ...Object.entries(BUILDING_COLOURS).flat(), BUILDING_COLOURS['other']] as never;
        map.addLayer({
          id: 'buildings-fill', type: 'fill', source: 'buildings', filter: ['==', ['geometry-type'], 'Polygon'],
          paint: {
            'fill-color': ['case', ['==', ['get', 'status'], 'notpresent'], '#afb8c1', typeColour] as never,
            'fill-opacity': ['case', ['==', ['get', 'status'], 'predicted'], ['interpolate', ['linear'], ['get', 'confidence'], 0, 0.2, 1, 0.6], 0.85] as never,
          },
        });
        map.addLayer({
          id: 'buildings-outline', type: 'line', source: 'buildings', filter: ['==', ['geometry-type'], 'Polygon'],
          paint: {
            'line-color': ['match', ['get', 'status'], 'confirmed', '#1a7f37', 'new', '#1a7f37', 'notpresent', '#6e7781',
              ['case', ['get', 'lowConfidence'], '#cf222e', '#57606a']] as never,
            'line-width': byZoom(0.6, ['match', ['get', 'status'], 'predicted', 1.2, 1.8], ['match', ['get', 'status'], 'predicted', 1.8, 3]),
          },
        });
        map.addLayer({
          id: 'buildings-point', type: 'circle', source: 'buildings', filter: ['==', ['geometry-type'], 'Point'],
          paint: { 'circle-radius': 8, 'circle-color': typeColour, 'circle-stroke-color': '#1a7f37', 'circle-stroke-width': 3 },
        });
        // The erf number is how the inspector finds the house in front of them.
        map.addLayer({ id: 'stands-label', type: 'symbol', source: 'stands', minzoom: 16.8,
          layout: { 'text-field': ['coalesce', ['get', 'erf'], ''], 'text-size': byZoom(11, 11, 14), 'text-font': LABEL_FONT, 'text-padding': 4 },
          paint: { 'text-color': '#14212b', 'text-halo-color': '#ffffff', 'text-halo-width': 1.6 } });
        // Routes and sites carry the standard's line styles and symbols; a proposal from the pre-design is faded until confirmed.
        const faded = ['case', ['==', ['get', 'source'], 'proposed'], 0.55, 1] as never;
        map.addLayer({ id: 'candidates-line', type: 'line', source: 'candidates', filter: ['==', ['geometry-type'], 'LineString'],
          paint: { 'line-color': lineColour('kind') as never, 'line-width': byZoom(['match', ['get', 'kind'], 'mv_route', 2.6, 2], ['match', ['get', 'kind'], 'mv_route', 4, 3], 5),
            'line-dasharray': lineDash('kind') as never, 'line-opacity': faded } });
        map.addLayer({ id: 'candidates-point', type: 'symbol', source: 'candidates', filter: ['==', ['geometry-type'], 'Point'],
          layout: { 'icon-image': CANDIDATE_ICON as never, 'icon-size': byZoom(['match', ['get', 'kind'], 'pole', 0.25, 0.7], ['match', ['get', 'kind'], 'pole', 0.55, 1], ['match', ['get', 'kind'], 'pole', 0.8, 1.3]), 'icon-allow-overlap': true, 'icon-ignore-placement': true },
          paint: { 'icon-opacity': faded } });
        map.addLayer({ id: 'selected-line', type: 'line', source: 'buildings', filter: ['==', ['get', 'id'], ''], paint: { 'line-color': '#fb8500', 'line-width': 5 } });
        map.addLayer({ id: 'selected-cand-line', type: 'line', source: 'candidates', filter: ['==', ['get', 'id'], ''], paint: { 'line-color': '#fb8500', 'line-width': 9, 'line-opacity': 0.45 } }, 'candidates-line');
        map.addLayer({ id: 'selected-cand', type: 'circle', source: 'candidates', filter: ['all', ['==', ['geometry-type'], 'Point'], ['==', ['get', 'id'], '']], paint: { 'circle-radius': 15, 'circle-color': 'rgba(0,0,0,0)', 'circle-stroke-color': '#fb8500', 'circle-stroke-width': 4 } });
        map.addLayer({ id: 'draft-line', type: 'line', source: 'draft', paint: { 'line-color': '#fb8500', 'line-width': 3, 'line-dasharray': [2, 1] } });
        map.addLayer({ id: 'draft-point', type: 'circle', source: 'draft', filter: ['==', ['geometry-type'], 'Point'], paint: { 'circle-radius': 6, 'circle-color': '#fb8500' } });
        map.addLayer({ id: 'gps', type: 'circle', source: 'gps', paint: { 'circle-radius': 7, 'circle-color': '#0969da', 'circle-stroke-color': '#fff', 'circle-stroke-width': 3 } });

        this.set('stands', this.stands());
        this.set('network', flagIncomplete(this.network()));
        this.set('buildings', this.buildings());
        this.set('candidates', this.candidates());
        this.set('gps', this.gpsCollection() as never);
        this.set('draft', this.draftCollection());
        // Start on the buildings; before any are imported, on whatever is marked or proposed.
        const b = this.buildings();
        const c = this.candidates();
        if (!this.fitted && b?.features.length) this.fitTo(b);
        else if (!this.fitted && c?.features.length) this.fitTo(c);
        this.highlight(this.selectedId());
      });
      map.on('click', (e: MapMouseEvent) => this.onClick(e));
      this.map = map;
    });
  }

  ngOnDestroy(): void {
    this.map?.remove();
    this.map = null;
  }

  /** Switches between the pack on the device and the online basemap, keeping the view and the project layers. */
  private async showBasemap(pack: LocalMapPack | null): Promise<void> {
    const id = pack?.packId ?? null;
    if (!this.map || id === this.shownPack) return;
    this.shownPack = id;
    const style = await basemapStyle(pack);
    if (this.map && this.shownPack === id) this.map.setStyle(style, { diff: false });
  }

  protected undoPoint(): void {
    this.draft.update((d) => d.slice(0, -1));
  }

  protected finishRoute(): void {
    const d = this.draft();
    if (d.length < 2) return;
    this.routeFinish.emit(d);
    this.draft.set([]);
  }

  private onClick(e: MapMouseEvent): void {
    const p: Position = [e.lngLat.lng, e.lngLat.lat];
    const mode = this.mode();
    if (mode === 'route') {
      this.draft.update((d) => [...d, p]);
      return;
    }
    if (mode !== 'select') {
      this.mapTap.emit(p);
      return;
    }
    const map = this.map!;
    const box: [[number, number], [number, number]] = [[e.point.x - 8, e.point.y - 8], [e.point.x + 8, e.point.y + 8]];
    const cand = map.queryRenderedFeatures(box, { layers: ['candidates-point', 'candidates-line'] })[0];
    if (cand?.id !== undefined) {
      this.candidateSelect.emit(String(cand.id));
      return;
    }
    const b = map.queryRenderedFeatures(box, { layers: ['buildings-fill', 'buildings-point'] })[0];
    if (b?.id !== undefined) this.buildingSelect.emit(String(b.id));
  }

  private set(source: (typeof SOURCES)[number], data: Coll): void {
    (this.map?.getSource(source) as GeoJSONSource | undefined)?.setData((data ? withIdProperty(data) : emptyCollection()) as never);
  }

  private fitTo(fc: NonNullable<Coll>): void {
    const pts = fc.features.flatMap((f) => positionsOf(f.geometry));
    if (!pts.length || !this.map) return;
    this.map.fitBounds(bounds({ type: 'Polygon', coordinates: [pts] }), { padding: { top: 70, bottom: 110, left: 40, right: 60 }, duration: 0, maxZoom: 18 });
    this.fitted = true;
  }

  /** Highlights by the `id` property that `withIdProperty` copies: MapLibre's `['id']` expression does not match promoted ids in a filter. */
  private highlight(id: string | null): void {
    if (!this.map?.getLayer('selected-line')) return;
    this.map.setFilter('selected-line', ['==', ['get', 'id'], id ?? '']);
    this.map.setFilter('selected-cand', ['all', ['==', ['geometry-type'], 'Point'], ['==', ['get', 'id'], id ?? '']]);
    this.map.setFilter('selected-cand-line', ['==', ['get', 'id'], id ?? '']);
    const f = [...(this.buildings()?.features ?? []), ...(this.candidates()?.features ?? [])].find((x) => x.id === id);
    if (!f) return;
    const pts = positionsOf(f.geometry);
    const [sw, ne] = bounds({ type: 'Polygon', coordinates: [pts] });
    const view = this.map.getBounds();
    // Bring a selected item into view, and close enough to see: a selection from a list may come from far away.
    if (!view.contains(sw) || !view.contains(ne) || this.map.getZoom() < 15) this.map.fitBounds([sw, ne], { padding: 120, duration: 300, maxZoom: 18 });
  }
}
