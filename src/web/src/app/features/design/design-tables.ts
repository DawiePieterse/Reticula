import { DecimalPipe } from '@angular/common';
import { Component, input } from '@angular/core';
import { SymbolIcon } from '../../shared/symbol';
import { Design } from './design.api';

/** The schedules behind a design: transformers, MV sections and taps, and the bill of quantities. Every number is the calc service's. */
@Component({
  selector: 'app-design-tables',
  imports: [DecimalPipe, SymbolIcon],
  template: `
    @let d = design();
    <h3>Transformers</h3>
    <table>
      <thead>
        <tr>
          <th>Site</th>
          <th class="num">Loads</th>
          <th class="num">Demand</th>
          <th class="num">Rating</th>
          <th class="num">Loading</th>
          <th class="num">Spare</th>
          <th>Result</th>
        </tr>
      </thead>
      <tbody>
        @for (t of d.transformers.transformers; track t.id) {
          <tr>
            <td>
              <app-symbol
                [name]="t.mounting === 'minisub' ? 'minisub' : 'transformer'"
                [size]="22"
              />
              {{ t.label ?? t.id }}
              @if (t.fixed) {
                <span class="badge">fixed</span>
              }
            </td>
            <td class="num">{{ t.loads }}</td>
            <td class="num">{{ t.demand_kva | number: '1.0-1' }} kVA</td>
            <td class="num">{{ t.rating_kva | number: '1.0-0' }} kVA</td>
            <td class="num">{{ t.loading_pct | number: '1.0-0' }} %</td>
            <td class="num">{{ t.spare_kva | number: '1.0-0' }} kVA</td>
            <td>
              <span class="badge" [class.ok]="t.passes" [class.danger]="!t.passes">{{
                t.passes ? 'Pass' : 'Fail'
              }}</span>
              <span class="muted small mono">{{ t.trace.formula_id }}</span>
            </td>
          </tr>
        }
      </tbody>
    </table>

    @if (d.mv; as mv) {
      <h3>
        <app-symbol
          [name]="mv.construction === 'underground' ? 'mv_cable' : 'mv_line'"
          [size]="22"
        />
        MV network, {{ mv.voltage_kv | number: '1.0-1' }} kV
      </h3>
      <table>
        <thead>
          <tr>
            <th>Section</th>
            <th>Conductor</th>
            <th class="num">Length</th>
            <th class="num">Current</th>
            <th class="num">Loading</th>
            <th class="num">Drop</th>
            <th>Result</th>
          </tr>
        </thead>
        <tbody>
          @for (b of mv.branches; track b.id) {
            <tr>
              <td>{{ b.id }}</td>
              <td>{{ b.conductor }}</td>
              <td class="num">{{ b.length_m | number: '1.0-0' }} m</td>
              <td class="num">
                {{ b.current_a | number: '1.0-1' }} A of {{ b.rating_a | number: '1.0-0' }}
              </td>
              <td class="num">{{ b.utilisation_pct | number: '1.0-0' }} %</td>
              <td class="num">{{ b.drop_pct | number: '1.2-2' }} %</td>
              <td>
                <span class="badge" [class.ok]="b.passes" [class.danger]="!b.passes">{{
                  b.passes ? 'Pass' : 'Fail'
                }}</span>
              </td>
            </tr>
          }
        </tbody>
      </table>
      @if (mv.taps.length) {
        <table class="taps">
          <thead>
            <tr>
              <th>Transformer</th>
              <th class="num">MV drop</th>
              <th class="num">Tap</th>
              <th class="num">LV at full load</th>
              <th class="num">LV at no load</th>
              <th>Result</th>
            </tr>
          </thead>
          <tbody>
            @for (t of mv.taps; track t.id) {
              <tr>
                <td>{{ t.label ?? t.id }}</td>
                <td class="num">{{ t.drop_pct | number: '1.2-2' }} %</td>
                <td class="num">{{ t.tap_pct | number: '1.1-1' }} %</td>
                <td class="num">{{ t.lv_full_load_pct | number: '1.1-1' }} %</td>
                <td class="num">{{ t.lv_no_load_pct | number: '1.1-1' }} %</td>
                <td>
                  <span class="badge" [class.ok]="t.passes" [class.danger]="!t.passes">{{
                    t.passes ? 'Pass' : 'Fail'
                  }}</span>
                </td>
              </tr>
            }
          </tbody>
        </table>
      }
    }

    <h3>Bill of quantities</h3>
      <table>
        <thead>
          <tr>
            <th>Code</th>
            <th>Description</th>
            <th class="num">Quantity</th>
            <th class="num">Rate</th>
            <th class="num">Amount</th>
          </tr>
        </thead>
        <tbody>
          @for (l of d.cost.lines; track l.code + l.group) {
            <tr [class.fail]="l.amount === null">
              <td class="mono small">{{ l.code }}</td>
              <td>{{ l.description }}</td>
              <td class="num">{{ l.qty | number: '1.0-2' }} {{ l.unit }}</td>
              <td class="num">{{ l.rate === null ? 'no rate' : (l.rate | number: '1.2-2') }}</td>
              <td class="num">{{ l.amount === null ? '–' : (l.amount | number: '1.0-0') }}</td>
            </tr>
          }
        </tbody>
      </table>
  `,
  styles: `
    :host { display: block; height: 100%; overflow: auto; background: var(--surface); padding: 1rem 1.1rem 2rem; }
    h3 { display: flex; align-items: center; gap: .4rem; margin: 1.5rem 0 .5rem; }
    h3:first-child { margin-top: 0; }
    table { box-shadow: none; border-radius: 0; font-size: .95rem; }
    th, td { padding: .5rem .6rem; }
    td.num { white-space: nowrap; }
    table + table { margin-top: .75rem; }
    .mono { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
    tr.fail td { background: var(--danger-bg); }
  `,
})
export class DesignTables {
  readonly design = input.required<Design>();
}
