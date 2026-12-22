import { DecimalPipe } from '@angular/common';
import { Component, computed, input, output } from '@angular/core';
import { FeederBars } from '../projects/feeder-bars';
import { SymbolIcon } from '../../shared/symbol';
import { CostRange, CostRow } from './cost-range';
import { Design, TransformerDesign } from './design.api';
import { constructionName, feederRows, money } from './design-facts';

/**
 * One design summed up: whether it is fit to submit and why not, then its size, feeders, transformers, supply and cost. The single
 * checks are in ChecksPanel and the full schedules in DesignTables. Every number is the calc service's.
 */
@Component({
  selector: 'app-design-results',
  imports: [DecimalPipe, SymbolIcon, FeederBars, CostRange],
  template: `
    @let d = design();
    @if (d.fit_to_submit) {
      <p class="banner ok" role="status">
        <span><strong>Fit to submit.</strong> Every check passes, nothing is uninspected and no rules value is a placeholder.</span>
      </p>
    } @else {
      <div class="banner danger" role="alert">
        <div>
          <strong>Not fit to submit.</strong>
          <ul>
            @if (failed().length) {
              <li>
                <button type="button" class="link" (click)="openChecks.emit()">{{ failed().length }} failed check{{ failed().length === 1 ? '' : 's' }}</button>
              </li>
            }
            @if (d.not_inspected.length) {
              <li>
                {{ d.not_inspected.length }} proposed element{{ d.not_inspected.length === 1 ? '' : 's' }} not inspected in the field ({{ notInspectedLabels() }})
              </li>
            }
            @if (d.bulk.stopped) {
              <li>Bulk studies did not run: {{ d.bulk.stopped }}</li>
            }
            @if (d.placeholders.length) {
              <li>
                <details>
                  <summary>{{ d.placeholders.length }} placeholder rules value{{ d.placeholders.length === 1 ? '' : 's' }}</summary>
                  <ul>
                    @for (p of d.placeholders; track p) {
                      <li>{{ p }}</li>
                    }
                  </ul>
                </details>
              </li>
            }
          </ul>
        </div>
      </div>
    }

    <div class="figures" role="group" aria-label="Design summary">
      <div><span class="k">Customers</span><span class="v">{{ d.summary.connected }}<small> of {{ d.summary.loads }}</small></span><span class="n">connected</span></div>
      <div><span class="k">Transformers</span><span class="v">{{ d.summary.transformers }}</span><span class="n">{{ d.summary.transformer_kva | number: '1.0-0' }} kVA, {{ d.summary.spare_pct | number: '1.0-0' }} % spare</span></div>
      <div><span class="k">LV</span><span class="v">{{ d.summary.lv_km | number: '1.2-2' }}<small> km</small></span><span class="n">{{ construction(d.construction).toLowerCase() }}{{ extras() }}</span></div>
      <div><span class="k">MV</span><span class="v">{{ d.summary.mv_km | number: '1.2-2' }}<small> km</small></span><span class="n">{{ d.mv ? construction(d.mv.construction).toLowerCase() : 'none' }}</span></div>
    </div>

    @if (rows().length) {
      <h3>LV feeders</h3>
      <app-feeder-bars [feeders]="rows()" [limitPct]="d.lv.analysis.limit_pct" [selected]="feeder()" (pick)="pickFeeder.emit($event)" />
    }

    @if (d.transformers.transformers.length) {
      <h3>Transformers</h3>
      @for (t of d.transformers.transformers; track t.id) {
        <button type="button" class="tx" (click)="pickTx.emit(t)">
          <app-symbol [name]="t.mounting === 'minisub' ? 'minisub' : 'transformer'" [size]="28" />
          <span class="who"><strong>{{ t.label ?? t.id }}</strong><small>{{ t.rating_kva | number: '1.0-0' }} kVA</small></span>
          <span class="measure">
            <span class="small" [class.bad]="!t.passes">{{ t.demand_kva | number: '1.0-0' }} kVA, {{ t.loading_pct | number: '1.0-0' }} %@if (!t.passes) {, fails}</span>
            <span class="gauge" [class.over]="!t.passes"><span [style.width.%]="cap(t.loading_pct)"></span></span>
          </span>
        </button>
      }
    }

    <h3><app-symbol name="connection_point" [size]="22" /> Bulk supply</h3>
    @if (d.bulk.stopped) {
      <p class="banner danger">{{ d.bulk.stopped }}</p>
    } @else {
      <dl>
        @if (d.bulk.supply; as s) {
          <div [class.bad]="!s.passes"><dt>Required</dt><dd>{{ s.required_kva | number: '1.0-0' }} of {{ s.capacity_kva === null ? '?' : (s.capacity_kva | number: '1.0-0') }} kVA</dd></div>
        }
        @if (d.summary.nmd_kva !== null) { <div><dt>Notified maximum demand</dt><dd>{{ d.summary.nmd_kva | number: '1.0-0' }} kVA</dd></div> }
        @if (d.bulk.min_vm_pu != null) {
          <div><dt>Bus voltage</dt><dd>{{ d.bulk.min_vm_pu | number: '1.3-3' }} to {{ d.bulk.max_vm_pu | number: '1.3-3' }} pu</dd></div>
        }
        @if (d.bulk.fault_trace; as f) { <div [title]="f.formula_id"><dt>Fault level</dt><dd>{{ f.value | number: '1.2-2' }} {{ f.unit }}</dd></div> }
      </dl>
    }

    <h3>Capital cost</h3>
    <app-cost-range [rows]="costs()" [currency]="d.cost.currency" />
    @if (d.cost.indicative) {
      <p class="small"><strong>Estimate.</strong> Indicative rates ({{ d.cost.library }}, {{ d.cost.rate_date }}), not a price.</p>
    }
    <p class="muted small">Losses, present value {{ text(d.cost.losses.npv) }}.</p>
    <p class="muted small">Rules {{ d.rules_ref }} ({{ d.rules_hash }}), inputs {{ d.inputs_hash }}.</p>
  `,
  styles: `
    .banner ul { margin: .35rem 0 0; padding-left: 1.1rem; }
    .banner summary { min-height: 0; font-weight: 500; gap: .75rem; }
    .banner.danger { color: var(--text); }
    .banner.danger > div > strong { color: var(--danger); }
    .link { min-height: 0; padding: 0; background: none; border: 0; color: inherit; text-decoration: underline; font-weight: 600; }
    h3 { display: flex; align-items: center; gap: .4rem; margin: 1.5rem 0 .5rem; }
    .tx { display: grid; grid-template-columns: 28px 5.2rem 1fr; gap: .75rem; width: 100%; text-align: left; background: none; border: 0; border-top: 1px solid var(--border); border-radius: 0; padding: .45rem .4rem; font-weight: 500; }
    .tx:hover { background: var(--surface-2); filter: none; }
    .tx:active { transform: none; }
    .tx app-symbol { background: #fff; border-radius: 3px; }
    .who small { display: block; color: var(--muted); font-weight: 400; }
    .measure { display: flex; flex-direction: column; gap: .3rem; }
    .gauge { display: block; }
    .bad, .bad dd { color: var(--danger); font-weight: 600; }
    dl { margin: 0; }
    dl div { display: flex; justify-content: space-between; gap: 1rem; padding: .35rem .4rem; border-top: 1px solid var(--border); }
    dt { color: var(--muted); }
    dd { margin: 0; font-weight: 550; text-align: right; }
  `,
})
export class DesignResults {
  readonly design = input.required<Design>();
  /** The feeder shown on the map. */
  readonly feeder = input<string | null>(null);
  readonly pickFeeder = output<string | null>();
  readonly pickTx = output<TransformerDesign>();
  readonly openChecks = output<void>();

  protected readonly construction = constructionName;
  protected readonly rows = computed(() => feederRows(this.design()));
  protected readonly failed = computed(() => this.design().checks.filter((c) => !c.passes && c.category !== 'not_inspected'));
  protected readonly notInspectedLabels = computed(() =>
    this.design().not_inspected.slice(0, 8).map((n) => (n.label ?? n.kind).replace('_', ' ')).join(', '),
  );
  protected readonly extras = computed(() => {
    const s = this.design().summary;
    return [s.poles && `${s.poles} poles`, s.stays && `${s.stays} stays`, s.kiosks && `${s.kiosks} kiosks`].filter(Boolean).map((x) => `, ${x}`).join('');
  });
  /** Both constructions when the run compared them, otherwise this design alone. */
  protected readonly costs = computed<CostRow[]>(() => {
    const d = this.design();
    if (d.comparison.length) {
      return d.comparison.map((o) => ({
        key: o.construction, label: `${constructionName(o.construction)}${o.chosen ? ' (this design)' : ''}`, low: o.capex_low, value: o.capex, high: o.capex_high, lifetime: o.lifetime,
        note: `${o.transformers} transformers, ${o.failures} failed check${o.failures === 1 ? '' : 's'}`, tooClose: o.too_close,
      }));
    }
    return [{ key: d.construction, label: constructionName(d.construction), low: d.cost.capex_low, value: d.cost.capex, high: d.cost.capex_high, lifetime: d.cost.lifetime }];
  });

  protected cap(pct: number): number {
    return Math.min(100, pct);
  }
  protected text(v: number): string {
    return money(v, this.design().cost.currency);
  }
}
