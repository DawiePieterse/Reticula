import { Component, ElementRef, OnDestroy, afterNextRender, computed, effect, input, output, signal, untracked, viewChild } from '@angular/core';
import type { Feature as GjFeature } from 'geojson';
import type { GeoJSONSource, Map as MlMap, MapMouseEvent } from 'maplibre-gl';
import { Icon } from '../../shared/icon';
import { MapKey, MapLayerGroup, Swatch } from '../../shared/map-key';
import { Backdrop, CONTEXT_FILL, LABEL_FONT, TEXT_FONT, byZoom, onlineStyle, setBackdrop } from '../../shared/map-style';
import { LAYOUT_LEGEND, NETWORK_ICON, lineColour, lineDash, registerSymbols } from '../../shared/symbols';
import { GeoJsonPolygon, Position, bounds, emptyCollection, positionsOf, withIdProperty } from './geo';
import { AnyGeometry, BUILDING_COLOURS, FeatureCollection, GeoJsonPoint, flagIncomplete } from './layout.api';
import { LvLayers, PHASE_COLOURS, SHARE_SCALE, UNFED_COLOUR } from './lv-network.api';
import { PolygonDraw } from './polygon-draw';

const SOUTH_AFRICA_CENTRE: Position = [25.0, -29.0];

/**
 * MapLibre 6 resolves its worker relative to its own module, which breaks once bundled.
 * The worker files are copied to /maplibre by angular.json assets.
 */
const WORKER_PATH = 'maplibre/maplibre-gl-worker.mjs';
const DRAW_SOURCE = 'area-draw';
const STANDS = 'stands';
const BUILDINGS = 'buildings';
const PREVIEW = 'preview';
const ROADS = 'roads';
const CONTOURS = 'contours';
const NETWORK = 'network';
const LV_BRANCHES = 'lv-branches';
const LV_NODES = 'lv-nodes';
const LV_ISSUES = 'lv-issues';
const LV_SERVICES = 'lv-services';
const LV_LOADS = 'lv-loads';
const LV_NAMES = 'lv-names';
const HIGHLIGHT = 'highlight';

export type AnyCollection = FeatureCollection<unknown, AnyGeometry> | null;

/** What the LV lines are coloured by. */
export type ColourBy = 'feeder' | 'drop' | 'loading' | 'phase';
const COLOUR_BY: { value: ColourBy; label: string }[] = [
  { value: 'feeder', label: 'Feeder' },
  { value: 'drop', label: 'Voltage drop' },
  { value: 'loading', label: 'Loading' },
  { value: 'phase', label: 'Phase' },
];
const BRANCH_COLOUR = { feeder: ['get', 'colour'], drop: ['get', 'dropShare'], loading: ['get', 'loadShare'], phase: UNFED_COLOUR } as Record<ColourBy, never>;
const SERVICE_COLOUR = { feeder: ['get', 'feederColour'], drop: ['get', 'dropShare'], loading: UNFED_COLOUR, phase: ['get', 'colour'] } as Record<ColourBy, never>;

/** Which layers each switch in the key turns on and off. */
const GROUPS: Record<string, { label: string; layers: string[] }> = {
  stands: { label: 'Stands', layers: ['stands-fill', 'stands-line', 'stands-label'] },
  buildings: { label: 'Buildings', layers: ['buildings-fill', 'buildings-low', 'buildings-focus'] },
  roads: { label: 'Roads', layers: ['roads-line', 'roads-label'] },
  contours: { label: 'Contours', layers: ['contours-line', 'contours-label'] },
  network: { label: 'MV and existing', layers: ['network-line', 'network-point', 'network-incomplete'] },
  services: { label: 'Services', layers: ['lv-service', 'lv-load'] },
  poles: { label: 'Poles', layers: ['lv-pole', 'lv-node'] },
  labels: { label: 'Names', layers: ['lv-label', 'stands-label', 'roads-label', 'contours-label'] },
};

/** What a tapped element is, in words and values already worked out by the calc service. */
export interface MapFacts {
  title: string;
  facts: [label: string, value: string][];
  failed?: boolean;
}
export type PickKind = 'lv-branch' | 'lv-node' | 'load' | 'network' | 'building';
export type Describe = (kind: PickKind, id: string) => MapFacts | null;

/** The project map: its layout and networks as a drawing. Tap an element to read it; when editable, tap out the project area. */
@Component({
  selector: 'app-area-map',
  imports: [MapKey, Icon],
  template: `
    <div class="map" #mapEl></div>
    <app-map-key [items]="legend" [groups]="groups()" (toggle)="toggle($event)" [(backdrop)]="backdrop" [swatches]="swatches()" [swatchTitle]="swatchTitle()" />
    @if (lv() && !drawing()) {
      <div class="colour seg" role="group" aria-label="Colour the LV network by">
        @for (c of colourings; track c.value) {
          <button type="button" [class.on]="colourBy() === c.value" [attr.aria-pressed]="colourBy() === c.value" (click)="colourBy.set(c.value)">{{ c.label }}</button>
        }
      </div>
    }
    @if (picked(); as p) {
      <div class="facts" role="status">
        <div class="head">
          <strong>{{ p.title }}</strong>
          @if (p.failed) { <span class="badge danger">Fails</span> }
          <button type="button" class="quiet close" (click)="unpick()" aria-label="Close"><app-icon name="close" [size]="20" /></button>
        </div>
        <dl>@for (f of p.facts; track f[0]) { <div><dt>{{ f[0] }}</dt><dd>{{ f[1] }}</dd></div> }</dl>
      </div>
    }
    @if (editable()) {
      <div class="tools">
        @if (drawing()) {
          <span class="hint">Tap the map to add corners ({{ draw.points().length }})</span>
          <button type="button" (click)="undo()" [disabled]="!draw.points().length">Undo</button>
          <button type="button" class="primary" (click)="finish()" [disabled]="!draw.canFinish()">Finish</button>
          @if (draw.points().length >= 3 && draw.selfIntersects()) {
            <span class="warn">The area crosses itself. Undo the last corner.</span>
          }
        } @else {
          <button type="button" [class.primary]="!draw.closed()" (click)="start()">{{ draw.closed() ? 'Redraw area' : 'Draw area' }}</button>
          @if (draw.closed()) {
            <button type="button" (click)="clear()">Clear</button>
          }
        }
      </div>
    }
  `,
  styles: `
    :host { display: block; position: relative; height: 100%; min-height: 240px; }
    .map { position: absolute; inset: 0; }
    .colour { position: absolute; right: 3.6rem; top: .75rem; z-index: 1; box-shadow: var(--shadow-float); max-width: calc(100% - 15.5rem); }
    .colour button { min-height: 36px; font-size: .92rem; padding: .2rem .7rem; }
    .tools, .facts { position: absolute; z-index: 2; background: var(--surface); box-shadow: var(--shadow-float); border-radius: var(--radius); }
    .tools { left: .75rem; right: 3.6rem; bottom: 1.9rem; width: fit-content; display: flex; flex-wrap: wrap; gap: .5rem; align-items: center; padding: .5rem; }
    .hint { padding: 0 .5rem; font-weight: 500; }
    .warn { color: var(--danger); padding: 0 .5rem; }
    .facts { left: .75rem; bottom: 1.9rem; width: min(320px, calc(100% - 1.5rem)); padding: .5rem .9rem .75rem; z-index: 3; }
    .head { display: flex; align-items: center; gap: .5rem; }
    .close { min-height: 40px; padding: 0 .5rem; margin: 0 -.5rem 0 auto; }
    dl { margin: 0; font-size: .95rem; }
    dl div { display: flex; justify-content: space-between; gap: 1rem; padding: .2rem 0; border-top: 1px solid var(--border); }
    dt { color: var(--muted); }
    dd { margin: 0; text-align: right; font-weight: 550; }
    @media (max-width: 700px) { .colour { top: auto; bottom: 1.9rem; right: .75rem; max-width: calc(100% - 1.5rem); } }
  `,
})
export class AreaMap implements OnDestroy {
  readonly area = input<GeoJsonPolygon | null>(null);
  readonly editable = input(false);
  readonly areaChange = output<GeoJsonPolygon | null>();
  /** Optional overlays: imported stands, buildings coloured by predicted type, and an import preview. */
  readonly stands = input<AnyCollection>(null);
  readonly buildings = input<AnyCollection>(null);
  readonly preview = input<AnyCollection>(null);
  readonly roads = input<AnyCollection>(null);
  readonly contours = input<AnyCollection>(null);
  readonly network = input<AnyCollection>(null);
  /** The LV network model. While one is shown, buildings drop back to grey so the network reads. */
  readonly lv = input<LvLayers | null>(null);
  protected readonly legend = LAYOUT_LEGEND;
  /** Building to zoom to and highlight. */
  readonly focusId = input<string | null>(null);
  /** Geometry to zoom to and highlight, such as the element of a failed check or a whole feeder. */
  readonly focus = input<AnyGeometry[] | null>(null);
  readonly featureClick = output<string>();
  /** Answers what a tapped element is; without it only buildings can be tapped. */
  readonly describe = input<Describe | null>(null);

  protected readonly draw = new PolygonDraw();
  protected readonly drawing = signal(false);
  protected readonly colourings = COLOUR_BY;
  protected readonly colourBy = signal<ColourBy>('feeder');
  protected readonly backdrop = signal<Backdrop>('quiet');
  protected readonly picked = signal<MapFacts | null>(null);
  private readonly hidden = signal<ReadonlySet<string>>(new Set());

  /** Only layers that have something in them get a switch. */
  protected readonly groups = computed<MapLayerGroup[]>(() => {
    const has: Record<string, boolean> = {
      stands: !!this.stands()?.features.length, buildings: !!this.buildings()?.features.length, roads: !!this.roads()?.features.length,
      contours: !!this.contours()?.features.length, network: !!this.network()?.features.length, services: !!this.lv()?.services.features.length,
      poles: !!this.lv()?.nodes.features.length, labels: !!this.lv() || !!this.stands()?.features.length,
    };
    return Object.entries(GROUPS).filter(([id]) => has[id]).map(([id, g]) => ({ id, label: g.label, on: !this.hidden().has(id) }));
  });
  protected readonly swatches = computed<Swatch[]>(() => {
    if (!this.lv()) return [];
    switch (this.colourBy()) {
      case 'feeder': return [];
      case 'phase': return [
        { colour: PHASE_COLOURS.R, label: 'Red' }, { colour: PHASE_COLOURS.W, label: 'White' }, { colour: PHASE_COLOURS.B, label: 'Blue' }, { colour: PHASE_COLOURS.RWB, label: 'Three-phase' },
      ];
      default: return SHARE_SCALE;
    }
  });
  protected readonly swatchTitle = computed(() => ({ feeder: '', drop: 'Voltage drop, share of the limit', loading: 'Current, share of the rating', phase: 'Services by phase' })[this.colourBy()]);

  private readonly mapEl = viewChild.required<ElementRef<HTMLDivElement>>('mapEl');
  private map: MlMap | null = null;
  private ready = false;
  private fitted = false;

  constructor() {
    effect(() => {
      const a = this.area();
      untracked(() => {
        if (this.drawing()) return; // don't clobber an in-progress drawing
        this.draw.load(a);
        this.render();
        this.fitted = false;
        this.fit();
      });
    });

    effect(() => this.setData(STANDS, this.stands()));
    effect(() => this.setData(BUILDINGS, this.buildings()));
    effect(() => this.setData(ROADS, this.roads()));
    effect(() => this.setData(CONTOURS, this.contours()));
    effect(() => {
      const n = this.network();
      untracked(() => {
        this.setData(NETWORK, flagIncomplete(n));
        this.fit(); // a connection point usually lies outside the project area
      });
    });
    effect(() => {
      const lv = this.lv();
      untracked(() => {
        this.setLv(lv);
        this.picked.set(null);
        this.paintBuildings();
      });
    });
    effect(() => {
      const p = this.preview();
      untracked(() => {
        this.setData(PREVIEW, p);
        if (p?.features.length) this.fitTo(p.features.flatMap((f) => positionsOf(f.geometry)));
      });
    });
    effect(() => {
      const id = this.focusId();
      untracked(() => this.focusOn(id));
    });
    effect(() => {
      const g = this.focus();
      untracked(() => {
        this.picked.set(null);
        this.highlight(g, true);
      });
    });
    effect(() => {
      this.colourBy();
      untracked(() => this.paintLv());
    });
    effect(() => {
      const b = this.backdrop();
      if (this.map && this.ready) setBackdrop(this.map, b);
    });
    effect(() => {
      const hidden = this.hidden();
      untracked(() => this.showGroups(hidden));
    });

    afterNextRender(async () => {
      const { Map, NavigationControl, ScaleControl, setWorkerUrl } = await import('maplibre-gl');
      setWorkerUrl(new URL(WORKER_PATH, document.baseURI).href);
      const map = new Map({
        container: this.mapEl().nativeElement, style: onlineStyle('© OpenStreetMap contributors', document.baseURI), center: SOUTH_AFRICA_CENTRE, zoom: 4.6,
        attributionControl: { compact: true },
      });
      map.addControl(new NavigationControl(), 'top-right');
      map.addControl(new ScaleControl({ unit: 'metric' }), 'bottom-right');
      // Not 'load': that waits for the basemap tiles, so a slow or blocked tile server would hide the project's own layers.
      map.on('style.load', async () => {
        for (const id of [CONTOURS, ROADS, STANDS, BUILDINGS, NETWORK, LV_SERVICES, LV_LOADS, LV_BRANCHES, LV_NODES, LV_ISSUES, LV_NAMES, HIGHLIGHT, PREVIEW]) map.addSource(id, { type: 'geojson', data: emptyCollection(), promoteId: 'id' });
        map.addSource(DRAW_SOURCE, { type: 'geojson', data: emptyCollection() });
        await registerSymbols(map);
        if (!map.getSource(STANDS)) return; // the style changed while the icons were drawn
        this.addLayers(map);
        this.ready = true;
        setBackdrop(map, this.backdrop());
        this.render();
        this.setData(STANDS, this.stands());
        this.setData(BUILDINGS, this.buildings());
        this.setData(PREVIEW, this.preview());
        this.setData(ROADS, this.roads());
        this.setData(CONTOURS, this.contours());
        this.setData(NETWORK, flagIncomplete(this.network()));
        this.setLv(this.lv());
        this.paintLv();
        this.paintBuildings();
        this.showGroups(this.hidden());
        this.fit();
        this.highlight(this.focus(), true);
      });
      map.on('click', (e: MapMouseEvent) => this.onClick(e));
      this.map = map;
    });
  }

  /** Bottom to top: the ground, the layout, the networks, then what needs attention. */
  private addLayers(map: MlMap): void {
    const text = (size: number, colour: string) => ({ layout: { 'text-size': size, 'text-font': TEXT_FONT }, paint: { 'text-color': colour, 'text-halo-color': '#ffffff', 'text-halo-width': 1.4 } });
    const isPoint = ['==', ['geometry-type'], 'Point'] as never;
    const isLine = ['==', ['geometry-type'], 'LineString'] as never;
    const white = '#ffffff';

    map.addLayer({ id: 'area-fill', type: 'fill', source: DRAW_SOURCE, filter: ['==', '$type', 'Polygon'], paint: { 'fill-color': '#1259b8', 'fill-opacity': 0.04 } });
    map.addLayer({ id: 'contours-line', type: 'line', source: CONTOURS, paint: { 'line-color': '#bc8f5a', 'line-width': 0.8, 'line-opacity': 0.8 } });
    map.addLayer({ id: 'stands-fill', type: 'fill', source: STANDS, minzoom: 14, paint: { 'fill-color': white, 'fill-opacity': 0.55 } });
    map.addLayer({ id: 'stands-line', type: 'line', source: STANDS, paint: { 'line-color': '#8b99a4', 'line-width': byZoom(0.3, 0.7, 1.2) } });
    map.addLayer({ id: 'roads-line', type: 'line', source: ROADS, layout: { 'line-cap': 'round' }, paint: { 'line-color': '#d9b978', 'line-width': byZoom(1, 3, 9), 'line-opacity': 0.75 } });
    map.addLayer({
      id: 'buildings-fill', type: 'fill', source: BUILDINGS,
      paint: { 'fill-color': CONTEXT_FILL, 'fill-opacity': ['interpolate', ['linear'], ['get', 'confidence'], 0, 0.3, 1, 0.9] },
    });
    map.addLayer({ id: 'buildings-low', type: 'line', source: BUILDINGS, filter: ['==', ['get', 'lowConfidence'], true], paint: { 'line-color': '#c22a20', 'line-width': 2 } });
    map.addLayer({ id: 'buildings-focus', type: 'line', source: BUILDINGS, filter: ['==', ['get', 'id'], ''], paint: { 'line-color': '#fb8500', 'line-width': 4 } });
    map.addLayer({ id: 'contours-label', type: 'symbol', source: CONTOURS, minzoom: 15, ...text(11, '#7a4f25'),
      layout: { 'symbol-placement': 'line', 'text-field': ['to-string', ['get', 'elevationM']], 'text-size': 11, 'text-font': TEXT_FONT } });
    map.addLayer({ id: 'roads-label', type: 'symbol', source: ROADS, minzoom: 15.5, ...text(12, '#6b5320'),
      layout: { 'symbol-placement': 'line', 'text-field': ['coalesce', ['get', 'name'], ''], 'text-size': 12, 'text-font': TEXT_FONT } });
    map.addLayer({ id: 'stands-label', type: 'symbol', source: STANDS, minzoom: 17.2, ...text(11, '#4a5863'),
      layout: { 'text-field': ['coalesce', ['get', 'erf'], ''], 'text-size': 11, 'text-font': TEXT_FONT, 'text-padding': 6, 'text-offset': [0, 1.3] } });

    map.addLayer({ id: 'highlight-line', type: 'line', source: HIGHLIGHT, filter: isLine, layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#ffb020', 'line-width': byZoom(9, 14, 20), 'line-opacity': 0.75 } });

    // The authority's network, and the design's MV line, in the drawing standard's symbols (shared/symbols).
    map.addLayer({ id: 'network-line', type: 'line', source: NETWORK, filter: isLine,
      paint: { 'line-color': lineColour('assetType') as never,
        'line-width': byZoom(['match', ['get', 'assetType'], ['mv_line', 'mv_cable'], 2, 1.2], ['match', ['get', 'assetType'], ['mv_line', 'mv_cable'], 3, 2], 4),
        'line-dasharray': lineDash('assetType') as never } });

    map.addLayer({ id: 'lv-service', type: 'line', source: LV_SERVICES, minzoom: 15, paint: { 'line-color': UNFED_COLOUR, 'line-width': byZoom(0.4, 0.9, 1.8), 'line-opacity': 0.85 } });
    map.addLayer({ id: 'lv-overload', type: 'line', source: LV_BRANCHES, filter: ['==', ['get', 'overloaded'], true],
      layout: { 'line-cap': 'round' }, paint: { 'line-color': '#cf222e', 'line-width': byZoom(9, 14, 20), 'line-opacity': 0.35 } });
    map.addLayer({ id: 'lv-casing', type: 'line', source: LV_BRANCHES, layout: { 'line-cap': 'round' }, paint: { 'line-color': white, 'line-width': byZoom(3.5, 6, 9) } });
    map.addLayer({ id: 'lv-route', type: 'line', source: LV_BRANCHES, filter: ['==', ['get', 'kind'], 'route'],
      layout: { 'line-cap': 'round' }, paint: { 'line-color': UNFED_COLOUR, 'line-width': byZoom(2, 3.6, 6) } });
    map.addLayer({ id: 'lv-link', type: 'line', source: LV_BRANCHES, filter: ['==', ['get', 'kind'], 'link'],
      paint: { 'line-color': UNFED_COLOUR, 'line-width': byZoom(1.6, 3, 5), 'line-dasharray': [1.5, 1] } });
    map.addLayer({ id: 'lv-load', type: 'circle', source: LV_LOADS, minzoom: 15.5,
      paint: { 'circle-radius': byZoom(1, 2, 5), 'circle-color': UNFED_COLOUR, 'circle-stroke-color': white, 'circle-stroke-width': byZoom(0, 0.6, 1.2) } });
    map.addLayer({ id: 'lv-node', type: 'circle', source: LV_NODES, filter: ['!', ['in', ['get', 'kind'], ['literal', ['source', 'pole']]]] as never,
      minzoom: 16, paint: { 'circle-radius': 2.5, 'circle-color': white, 'circle-stroke-color': '#24292f', 'circle-stroke-width': 1 } });
    map.addLayer({ id: 'lv-pole', type: 'symbol', source: LV_NODES, minzoom: 15.3, filter: ['==', ['get', 'kind'], 'pole'],
      layout: { 'icon-image': 'pole_lv', 'icon-size': byZoom(0.14, 0.32, 0.6), 'icon-allow-overlap': true, 'icon-ignore-placement': true } });
    map.addLayer({ id: 'network-point', type: 'symbol', source: NETWORK, filter: isPoint,
      layout: { 'icon-image': NETWORK_ICON as never, 'icon-allow-overlap': true, 'icon-ignore-placement': true,
        'icon-size': byZoom(['match', ['get', 'assetType'], 'pole', 0.16, 0.6], ['match', ['get', 'assetType'], 'pole', 0.35, 0.8], ['match', ['get', 'assetType'], 'pole', 0.6, 1.1]) } });
    map.addLayer({ id: 'network-incomplete', type: 'circle', source: NETWORK, filter: ['all', isPoint, ['==', ['get', 'incomplete'], true]] as never,
      paint: { 'circle-radius': 14, 'circle-opacity': 0, 'circle-stroke-color': '#fb8500', 'circle-stroke-width': 2 } });
    // Rings only where something is wrong: a node past the voltage limit, and what the network's own checks point at.
    map.addLayer({ id: 'lv-drop', type: 'circle', source: LV_NODES, filter: ['==', ['get', 'band'], 'over'],
      paint: { 'circle-radius': byZoom(4, 7, 13), 'circle-opacity': 0, 'circle-stroke-color': '#cf222e', 'circle-stroke-width': 2.5 } });
    map.addLayer({ id: 'lv-issue', type: 'circle', source: LV_ISSUES,
      paint: { 'circle-radius': byZoom(4, 8, 14), 'circle-opacity': 0, 'circle-stroke-width': 2,
        'circle-stroke-color': ['match', ['get', 'severity'], 'error', '#cf222e', '#fb8500'] as never } });
    map.addLayer({ id: 'highlight-point', type: 'circle', source: HIGHLIGHT, filter: isPoint, paint: { 'circle-radius': byZoom(11, 15, 22), 'circle-color': '#ffb020', 'circle-opacity': 0.35, 'circle-stroke-color': '#fb8500', 'circle-stroke-width': 3 } });
    map.addLayer({ id: 'lv-source', type: 'symbol', source: LV_NODES, filter: ['==', ['get', 'kind'], 'source'],
      layout: { 'icon-image': 'transformer', 'icon-size': byZoom(0.55, 0.9, 1.3), 'icon-allow-overlap': true, 'icon-ignore-placement': true,
        'text-field': ['coalesce', ['get', 'label'], ''], 'text-font': LABEL_FONT, 'text-size': byZoom(11, 13, 15), 'text-anchor': 'left', 'text-justify': 'left', 'text-offset': [1.5, 0], 'text-optional': true },
      paint: { 'text-color': '#14212b', 'text-halo-color': white, 'text-halo-width': 2 } });
    map.addLayer({ id: 'lv-label', type: 'symbol', source: LV_NAMES, minzoom: 14.5,
      layout: { 'text-field': ['get', 'name'], 'text-font': LABEL_FONT, 'text-size': byZoom(10, 12, 14), 'text-anchor': 'right', 'text-offset': [-0.8, 0], 'text-allow-overlap': true },
      paint: { 'text-color': '#14212b', 'text-halo-color': white, 'text-halo-width': 2 } });

    map.addLayer({ id: 'preview-line', type: 'line', source: PREVIEW, filter: ['!=', ['geometry-type'], 'Point'], paint: { 'line-color': '#fb8500', 'line-width': 2, 'line-dasharray': [2, 1] } });
    map.addLayer({ id: 'preview-point', type: 'circle', source: PREVIEW, filter: isPoint, paint: { 'circle-color': '#fb8500', 'circle-radius': 5 } });
    map.addLayer({ id: 'area-line', type: 'line', source: DRAW_SOURCE, filter: ['==', '$type', 'LineString'], paint: { 'line-color': '#1259b8', 'line-width': 1.6, 'line-dasharray': [4, 2] } });
    map.addLayer({ id: 'area-points', type: 'circle', source: DRAW_SOURCE, filter: ['==', '$type', 'Point'], paint: { 'circle-radius': 6, 'circle-color': white, 'circle-stroke-color': '#1259b8', 'circle-stroke-width': 2 } });
  }

  ngOnDestroy(): void {
    this.map?.remove();
    this.map = null;
  }

  protected start(): void {
    this.draw.clear();
    this.drawing.set(true);
    this.picked.set(null);
    this.map?.doubleClickZoom.disable();
    this.map?.getCanvas().style.setProperty('cursor', 'crosshair');
    this.render();
  }

  protected undo(): void {
    this.draw.undo();
    this.render();
  }

  protected finish(): void {
    if (!this.draw.finish()) return;
    this.stopDrawing();
    this.render();
    this.areaChange.emit(this.draw.toPolygon());
  }

  protected clear(): void {
    this.draw.clear();
    this.stopDrawing();
    this.render();
    this.areaChange.emit(null);
  }

  protected toggle(group: string): void {
    this.hidden.update((h) => {
      const next = new Set(h);
      if (!next.delete(group)) next.add(group);
      return next;
    });
  }

  protected unpick(): void {
    this.picked.set(null);
    this.highlight(null, false);
  }

  private stopDrawing(): void {
    this.drawing.set(false);
    this.map?.doubleClickZoom.enable();
    this.map?.getCanvas().style.removeProperty('cursor');
  }

  private onClick(e: MapMouseEvent): void {
    if (this.drawing()) {
      this.draw.add([e.lngLat.lng, e.lngLat.lat]);
      this.render();
      return;
    }
    const map = this.map!;
    if (!this.ready) return;
    const near = (layers: string[], px: number) => map.queryRenderedFeatures([[e.point.x - px, e.point.y - px], [e.point.x + px, e.point.y + px]], { layers })[0];
    const describe = this.describe();
    if (describe) {
      // Small things first, so a pole is not lost to the line it stands on.
      const tries: [PickKind, string[], number][] = [
        ['lv-node', ['lv-source'], 10], ['lv-node', ['lv-pole', 'lv-node'], 6], ['network', ['network-point'], 8], ['lv-branch', ['lv-route', 'lv-link'], 8],
        ['load', ['lv-load'], 6], ['network', ['network-line'], 8], ['building', ['buildings-fill'], 0],
      ];
      for (const [kind, layers, px] of tries) {
        const f = near(layers, px);
        if (f?.id === undefined) continue;
        const facts = describe(kind, String(f.id));
        if (!facts) continue;
        this.picked.set(facts);
        this.highlight(this.geometryOf(kind, String(f.id)), false);
        return;
      }
      this.unpick();
    }
    const b = near(['buildings-fill'], 0);
    if (b?.id !== undefined) this.featureClick.emit(String(b.id));
  }

  private geometryOf(kind: PickKind, id: string): AnyGeometry[] | null {
    const lv = this.lv();
    const from: AnyCollection = kind === 'lv-branch' ? (lv?.branches ?? null) : kind === 'lv-node' ? (lv?.nodes ?? null) : kind === 'load' ? (lv?.loads ?? null) : kind === 'network' ? this.network() : null;
    const f = from?.features.find((x) => x.id === id);
    return f ? [f.geometry] : null;
  }

  private render(): void {
    const source = this.map?.getSource(DRAW_SOURCE) as GeoJSONSource | undefined;
    if (!source) return;
    const pts = this.draw.points();
    const closed = this.draw.closed();
    // The corners matter while the area is being drawn; afterwards they only clutter the drawing.
    const features: GjFeature[] = this.drawing() ? pts.map((p) => ({ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: p } })) : [];
    if (pts.length >= 2) {
      features.push({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: closed ? [...pts, pts[0]] : pts } });
    }
    if (pts.length >= 3) {
      features.push({ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [[...pts, pts[0]]] } });
    }
    source.setData({ type: 'FeatureCollection', features });
  }

  private setLv(lv: LvLayers | null): void {
    this.setData(LV_BRANCHES, lv?.branches ?? null);
    this.setData(LV_NODES, lv?.nodes ?? null);
    this.setData(LV_ISSUES, lv?.issues ?? null);
    this.setData(LV_SERVICES, lv?.services ?? null);
    this.setData(LV_LOADS, lv?.loads ?? null);
    this.setData(LV_NAMES, lv ? feederNames(lv) : null);
  }

  private paintLv(): void {
    if (!this.map || !this.ready) return;
    const by = this.colourBy();
    this.map.setPaintProperty('lv-route', 'line-color', BRANCH_COLOUR[by]);
    this.map.setPaintProperty('lv-link', 'line-color', BRANCH_COLOUR[by]);
    this.map.setPaintProperty('lv-service', 'line-color', SERVICE_COLOUR[by]);
    this.map.setPaintProperty('lv-load', 'circle-color', SERVICE_COLOUR[by]);
  }

  private paintBuildings(): void {
    if (!this.map || !this.ready) return;
    const byType = ['match', ['get', 'predictedType'], ...Object.entries(BUILDING_COLOURS).flat(), BUILDING_COLOURS['other']];
    const context = !!this.lv();
    this.map.setPaintProperty('buildings-fill', 'fill-color', (context ? CONTEXT_FILL : byType) as never);
    this.map.setLayoutProperty('buildings-low', 'visibility', context || this.hidden().has('buildings') ? 'none' : 'visible');
  }

  private showGroups(hidden: ReadonlySet<string>): void {
    if (!this.map || !this.ready) return;
    const off = new Set([...hidden].flatMap((g) => GROUPS[g].layers));
    for (const l of new Set(Object.values(GROUPS).flatMap((g) => g.layers))) this.map.setLayoutProperty(l, 'visibility', off.has(l) ? 'none' : 'visible');
    this.paintBuildings();
  }

  private setData(source: string, data: AnyCollection): void {
    const src = this.map?.getSource(source) as GeoJSONSource | undefined;
    src?.setData((data ? withIdProperty(data) : emptyCollection()) as never);
  }

  private highlight(geometries: AnyGeometry[] | null, zoom: boolean): void {
    if (!this.map || !this.ready) return;
    const features = (geometries ?? []).map((geometry) => ({ type: 'Feature' as const, properties: {}, geometry }));
    (this.map.getSource(HIGHLIGHT) as GeoJSONSource).setData({ type: 'FeatureCollection', features } as never);
    if (!zoom || !features.length) return;
    this.map.fitBounds(bounds({ type: 'Polygon', coordinates: [geometries!.flatMap(positionsOf)] }), { padding: 90, duration: 400, maxZoom: 18 });
  }

  private focusOn(id: string | null): void {
    if (!this.map || !this.ready) return;
    this.map.setFilter('buildings-focus', ['==', ['get', 'id'], id ?? '']);
    const f = (this.buildings()?.features ?? []).find((x) => x.id === id);
    if (f) this.map.fitBounds(bounds({ type: 'Polygon', coordinates: [positionsOf(f.geometry)] }), { padding: 80, duration: 300, maxZoom: 19 });
  }

  private fitTo(points: Position[]): void {
    if (!this.map || !points.length) return;
    this.map.fitBounds(bounds({ type: 'Polygon', coordinates: [points] }), { padding: { top: 70, bottom: 50, left: 50, right: 60 }, duration: 0, maxZoom: 18 });
  }

  /** Shows the whole project once: its area and any network that reaches outside it. After that the view is the person's. */
  private fit(): void {
    const polygon = this.draw.toPolygon();
    if (!this.map || !polygon || this.fitted) return;
    const network = (this.network()?.features ?? []).flatMap((f) => positionsOf(f.geometry));
    this.fitTo([...polygon.coordinates[0], ...network]);
    this.fitted = network.length > 0;
  }
}

/** Each feeder's name at the westernmost end of its line, where the text runs clear of the network. */
export function feederNames(lv: LvLayers): FeatureCollection<{ name: string }, GeoJsonPoint> {
  const west = new Map<string, Position>();
  for (const b of lv.branches.features) {
    const feeder = b.properties.feeder;
    if (!feeder) continue;
    for (const p of b.geometry.coordinates) if (!west.has(feeder) || p[0] < west.get(feeder)![0]) west.set(feeder, p);
  }
  return { type: 'FeatureCollection', features: [...west].map(([name, coordinates]) => ({ type: 'Feature', id: name, properties: { name }, geometry: { type: 'Point', coordinates } })) };
}
