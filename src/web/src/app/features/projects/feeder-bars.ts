import { DecimalPipe } from '@angular/common';
import { Component, input, output } from '@angular/core';

export interface FeederRow {
  id: string;
  /** Its colour on the map. */
  colour: string;
  customers: number | null;
  dropPct: number | null;
  loadPct: number | null;
  passes: boolean;
}

/** Every feeder at a glance: how close its worst voltage drop and its busiest section come to their limits. Tap one to see it on the map. */
@Component({
  selector: 'app-feeder-bars',
  imports: [DecimalPipe],
  template: `
    <div class="cols muted small" aria-hidden="true"><span>Feeder</span><span>Drop, limit {{ limitPct() | number: '1.0-1' }} %</span><span>Busiest section</span></div>
    @for (f of feeders(); track f.id) {
      <button type="button" class="feeder" [class.on]="selected() === f.id" [attr.aria-pressed]="selected() === f.id" (click)="pick.emit(selected() === f.id ? null : f.id)">
        <span class="name"><i [style.background]="f.colour"></i><span>{{ f.id }}@if (f.customers !== null) {<small>{{ f.customers }} customers</small>}</span></span>
        <span class="measure">
          @if (f.dropPct !== null) {
            <span class="val" [class.bad]="f.dropPct > limitPct()">{{ f.dropPct | number: '1.1-1' }} %</span>
            <span class="gauge" [class]="tone(f.dropPct, limitPct())"><span [style.width.%]="share(f.dropPct, limitPct())"></span><i [style.left.%]="tick"></i></span>
          } @else { <span class="val muted">None connected</span> }
        </span>
        <span class="measure">
          @if (f.loadPct !== null) {
            <span class="val" [class.bad]="f.loadPct > 100">{{ f.loadPct | number: '1.0-0' }} %</span>
            <span class="gauge" [class]="tone(f.loadPct, 100)"><span [style.width.%]="share(f.loadPct, 100)"></span><i [style.left.%]="tick"></i></span>
          }
        </span>
      </button>
    }
  `,
  styles: `
    :host { display: block; }
    .cols, .feeder { display: grid; grid-template-columns: 7.6rem 1fr 1fr; gap: .9rem; align-items: center; width: 100%; }
    .cols { padding: 0 .4rem .35rem; }
    .feeder { background: none; border: 0; border-top: 1px solid var(--border); border-radius: 0; padding: .45rem .4rem; text-align: left; font-weight: 500; }
    .feeder:hover { background: var(--surface-2); filter: none; }
    .feeder:active { transform: none; }
    .feeder.on { background: var(--accent-soft); color: var(--text); }
    .name { display: flex; gap: .5rem; align-items: center; min-width: 0; font-weight: 600; font-size: .95rem; }
    .name i { width: 5px; height: 30px; border-radius: 3px; flex: 0 0 auto; }
    .name small { display: block; font-weight: 400; color: var(--muted); }
    .measure { display: flex; flex-direction: column; gap: .3rem; }
    .val { font-size: .95rem; line-height: 1; font-variant-numeric: tabular-nums; }
    .val.bad { color: var(--danger); font-weight: 650; }
    .gauge { display: block; }
  `,
})
export class FeederBars {
  readonly feeders = input.required<FeederRow[]>();
  readonly limitPct = input.required<number>();
  readonly selected = input<string | null>(null);
  readonly pick = output<string | null>();

  /** The limit sits at four fifths of the track, so a value past it still has room to show by how much. */
  protected readonly tick = 80;
  protected share(value: number, limit: number): number {
    return Math.min(100, (value / limit) * this.tick);
  }
  protected tone(value: number, limit: number): string {
    return value > limit ? 'gauge over' : value > 0.8 * limit ? 'gauge near' : 'gauge';
  }
}
