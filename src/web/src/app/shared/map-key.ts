import { Component, input, model, output, signal } from '@angular/core';
import { Icon } from './icon';
import { Backdrop, BACKDROPS } from './map-style';
import { SymbolIcon } from './symbol';
import { LegendItem } from './symbols';

export interface MapLayerGroup {
  id: string;
  label: string;
  on: boolean;
}
export interface Swatch {
  colour: string;
  label: string;
}

/** The control over a map: what is drawn, how it is coloured, what lies under it, and what the symbols mean. */
@Component({
  selector: 'app-map-key',
  imports: [SymbolIcon, Icon],
  template: `
    @if (open()) {
      <div class="key" role="region" aria-label="Layers and key">
        <div class="head">
          <strong>Layers and key</strong>
          <button type="button" class="quiet close" (click)="open.set(false)" aria-label="Close layers and key"><app-icon name="close" [size]="20" /></button>
        </div>
        @if (groups().length) {
          <div class="groups">
            @for (g of groups(); track g.id) {
              <label class="inline"><input type="checkbox" [checked]="g.on" (change)="toggle.emit(g.id)" /> {{ g.label }}</label>
            }
          </div>
        }
        @if (hasBackdrop()) {
        <div class="under">
          <span class="muted small">Background map</span>
          <div class="seg" role="group" aria-label="Background map">
            @for (b of backdrops; track b.value) {
              <button type="button" [class.on]="backdrop() === b.value" [attr.aria-pressed]="backdrop() === b.value" (click)="backdrop.set(b.value)">{{ b.label }}</button>
            }
          </div>
        </div>
        }
        <ul>
          @for (i of items(); track i.symbol + i.label) {
            <li><app-symbol [name]="i.symbol" [size]="24" /><span>{{ i.label }}</span>@if (i.note) { <span class="muted">{{ i.note }}</span> }</li>
          }
          @if (proposed()) {
            <li class="faded"><app-symbol name="transformer" [size]="24" /><span>Proposed, to check</span><span class="muted">faded</span></li>
          }
        </ul>
      </div>
    } @else {
      <button type="button" class="float" (click)="open.set(true)" aria-expanded="false"><app-icon name="layers" [size]="20" /> Layers and key</button>
    }
    @if (swatches().length) {
      <ul class="swatches" [attr.aria-label]="swatchTitle()">
        <li class="muted">{{ swatchTitle() }}</li>
        @for (s of swatches(); track s.label) { <li><span class="line" [style.background]="s.colour"></span>{{ s.label }}</li> }
      </ul>
    }
  `,
  styles: `
    :host { position: absolute; left: .75rem; top: .75rem; bottom: .75rem; z-index: 2; width: min(300px, calc(100% - 4.5rem)); display: flex; flex-direction: column; align-items: flex-start; gap: .5rem; pointer-events: none; }
    :host > * { pointer-events: auto; }
    .float { background: var(--surface); box-shadow: var(--shadow-float); padding: .25rem .9rem; min-height: 42px; font-size: .95rem; }
    .key { width: 100%; background: var(--surface); border-radius: var(--radius); padding: .5rem .9rem .75rem; box-shadow: var(--shadow-float); overflow-y: auto; font-size: .95rem; min-height: 0; }
    .head { display: flex; justify-content: space-between; align-items: center; }
    .close { min-height: 40px; padding: 0 .5rem; margin-right: -.5rem; }
    .groups { display: grid; grid-template-columns: 1fr 1fr; }
    label.inline { display: flex; align-items: center; gap: .5rem; min-height: 38px; margin: 0; font-weight: 500; }
    label.inline input { width: 1.2rem; height: 1.2rem; }
    .under { margin: .5rem 0; }
    .under .seg { display: flex; }
    .under .seg button { flex: 1; min-height: 38px; padding: .2rem .4rem; font-size: .9rem; }
    ul { list-style: none; margin: 0; padding: 0; }
    .key ul { border-top: 1px solid var(--border); padding-top: .4rem; }
    .key li { display: flex; align-items: center; gap: .6rem; min-height: 32px; }
    .key li .muted { font-size: .85rem; margin-left: auto; }
    .key app-symbol { background: #fff; border-radius: 3px; }
    .faded app-symbol { opacity: .55; }
    .swatches { background: var(--surface); border-radius: var(--radius-sm); box-shadow: var(--shadow-float); padding: .45rem .75rem; font-size: .875rem; line-height: 1.6; }
    .line { display: inline-block; width: 20px; height: 5px; border-radius: 2px; margin-right: .5rem; vertical-align: middle; }
  `,
})
export class MapKey {
  readonly items = input.required<LegendItem[]>();
  /** Adds the row that explains faded proposals. */
  readonly proposed = input(false);
  /** Layers the person can switch on and off; none for a map that always shows everything. */
  readonly groups = input<MapLayerGroup[]>([]);
  readonly toggle = output<string>();
  /** False when the background is the map kept on the tablet, which has one look. */
  readonly hasBackdrop = input(true);
  readonly backdrop = model<Backdrop>('quiet');
  /** What the line colours mean now; always in view, because the drawing cannot be read without it. */
  readonly swatches = input<Swatch[]>([]);
  readonly swatchTitle = input('');
  protected readonly open = signal(false);
  protected readonly backdrops = BACKDROPS;
}
