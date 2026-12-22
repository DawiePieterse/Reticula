import { DecimalPipe } from '@angular/common';
import { Component, computed, input, output } from '@angular/core';
import { CostRange, CostRow } from './cost-range';
import { OBJECTIVE_NAMES, Objective, OptimiseResult } from './design.api';
import { constructionName } from './design-facts';

/** The options of an optimisation side by side (plan 5.4): what each costs, whether rate uncertainty can tell them apart, and what made it. */
@Component({
  selector: 'app-compare-view',
  imports: [DecimalPipe, CostRange],
  template: `
    @let r = result();
    <p class="muted">Each option is a full design with every check. Pick one to see it on the map.</p>
    <h3>Capital cost</h3>
    <app-cost-range [rows]="costs()" [selectable]="true" [selected]="selected()" (pick)="pick.emit($any($event))" />

    @if (row(); as o) {
      <div class="figures" role="group" [attr.aria-label]="names[o.objective]">
        <div><span class="k">Transformers</span><span class="v">{{ o.transformers }}</span><span class="n">{{ o.transformer_kva | number: '1.0-0' }} kVA</span></div>
        <div><span class="k">Spare</span><span class="v">{{ o.spare_pct | number: '1.0-0' }}<small> %</small></span><span class="n">capacity</span></div>
        <div><span class="k">Worst LV drop</span><span class="v">{{ o.worst_lv_drop_pct === null ? '–' : (o.worst_lv_drop_pct | number: '1.1-1') }}<small> %</small></span></div>
        <div><span class="k">Failed checks</span><span class="v" [class.warn]="o.failures > 0">{{ o.failures }}</span></div>
      </div>
      @if (canAdopt()) {
        <button type="button" class="primary big" (click)="adopt.emit(o.objective)" [disabled]="busy()">Adopt: {{ names[o.objective].toLowerCase() }}</button>
      }
    }
    @if (option(); as o) {
      <details>
        <summary>{{ o.moves.length }} change{{ o.moves.length === 1 ? '' : 's' }} from the {{ o.start }} design</summary>
        <ol>
          @for (m of o.moves; track $index) {
            <li>
              <strong>{{ m.target }}</strong
              >: {{ m.detail }} <span class="muted small">({{ m.kind.replace('_', ' ') }})</span>
            </li>
          }
        </ol>
      </details>
    }
    <p class="muted small">
      {{ r.evaluations }} designs tried.
      @if (r.siting; as s) { Transformer siting: {{ s.status }}{{ s.optimal ? ', proven optimal' : '' }}. }
    </p>
  `,
  styles: `
    h3 { margin-top: 1rem; }
    details { margin-top: .75rem; }
  `,
})
export class CompareView {
  readonly result = input.required<OptimiseResult>();
  readonly selected = input.required<Objective>();
  readonly canAdopt = input(false);
  readonly busy = input(false);
  readonly pick = output<Objective>();
  readonly adopt = output<Objective>();
  protected readonly names = OBJECTIVE_NAMES;

  protected readonly row = computed(() => this.result().comparison.find((o) => o.objective === this.selected()) ?? null);
  protected readonly option = computed(() => this.result().options.find((o) => o.objective === this.selected()) ?? null);
  protected readonly costs = computed<CostRow[]>(() =>
    this.result().comparison.map((o) => ({
      key: o.objective, label: OBJECTIVE_NAMES[o.objective], low: o.capex_low, value: o.capex, high: o.capex_high, lifetime: o.lifetime,
      note: o.same_as.length ? `Same design as ${this.label(o.same_as)}` : constructionName(o.construction), tooClose: o.too_close.length > 0,
    })),
  );

  private label(list: Objective[]): string {
    return list.map((o) => OBJECTIVE_NAMES[o].replace(/^(Lowest|Most) /, '').toLowerCase()).join(' and ');
  }
}
