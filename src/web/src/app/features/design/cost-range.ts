import { Component, computed, input, output } from '@angular/core';
import { money } from './design-facts';

export interface CostRow {
  key: string;
  label: string;
  low: number;
  value: number;
  high: number;
  lifetime: number;
  note?: string;
  tooClose?: boolean;
}

/** Capital costs with the range their rates leave open, on one scale. Ranges that overlap cannot be told apart. */
@Component({
  selector: 'app-cost-range',
  template: `
    @for (r of rows(); track r.key) {
      <button type="button" [class.on]="selected() === r.key" [disabled]="!selectable()" [attr.aria-pressed]="selectable() ? selected() === r.key : null" (click)="pick.emit(r.key)">
        <span class="top"><strong>{{ r.label }}</strong><span>{{ text(r.value) }}</span></span>
        <span class="track"><i class="range" [style.left.%]="pct(r.low)" [style.width.%]="pct(r.high) - pct(r.low)"></i><i class="mark" [style.left.%]="pct(r.value)"></i></span>
        <span class="muted small">{{ text(r.low) }} to {{ text(r.high) }}, lifetime {{ text(r.lifetime) }}@if (r.note) {<br />{{ r.note }}}</span>
        @if (r.tooClose) { <span class="badge warn">Too close to call</span> }
      </button>
    }
  `,
  styles: `
    :host { display: block; border-bottom: 1px solid var(--border); }
    button { display: block; width: 100%; text-align: left; background: none; border: 0; border-top: 1px solid var(--border); border-radius: 0; padding: .6rem .4rem; font-weight: 400; }
    button:disabled { opacity: 1; }
    button:active { transform: none; }
    button.on { background: var(--accent-soft); color: var(--text); }
    .top { display: flex; justify-content: space-between; gap: .75rem; }
    .top span { font-weight: 600; font-variant-numeric: tabular-nums; }
    .track { display: block; position: relative; height: 14px; margin: .35rem 0 .3rem; background: linear-gradient(var(--track), var(--track)) center / 100% 2px no-repeat; }
    .range { position: absolute; top: 3px; height: 8px; border-radius: 4px; background: color-mix(in srgb, var(--plot) 38%, var(--surface)); }
    .mark { position: absolute; top: 0; width: 4px; height: 14px; margin-left: -2px; border-radius: 2px; background: var(--plot); }
    .badge { margin: .3rem 0 0 .6rem; }
  `,
})
export class CostRange {
  readonly rows = input.required<CostRow[]>();
  readonly currency = input('ZAR');
  readonly selectable = input(false);
  readonly selected = input<string | null>(null);
  readonly pick = output<string>();

  private readonly max = computed(() => Math.max(1, ...this.rows().map((r) => r.high)));
  protected pct(v: number): number {
    return (v / this.max()) * 100;
  }
  protected text(v: number): string {
    return money(v, this.currency());
  }
}
