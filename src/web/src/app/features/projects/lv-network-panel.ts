import { DatePipe, DecimalPipe } from '@angular/common';
import { Component, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { toApiProblem } from '../../core/api-problem';
import { SymbolIcon } from '../../shared/symbol';
import { ConductorLibrary } from './conductor-library';
import { FeederBars, FeederRow } from './feeder-bars';
import { FEEDER_COLOURS, LvFeederResult, LvLayers, LvNetwork, LvNetworkApi, PHASE_COLOURS, PHASE_NAMES, lvLayers, sourceLinkResult } from './lv-network.api';

/** The LV network model (plan 2.1): the marked LV routes and sites joined into a network, with its feeders and what to fix. */
@Component({
  selector: 'app-lv-network',
  imports: [DatePipe, DecimalPipe, ConductorLibrary, SymbolIcon, FeederBars],
  template: `
    <section class="lv">
      <div class="page-head">
        <h2>LV network</h2>
        @if (canEdit()) {
          <button type="button" [class.primary]="!network() || !!network()?.stale" (click)="build()" [disabled]="busy()">
            {{ busy() ? 'Building…' : network() ? 'Build again' : 'Build LV network' }}
          </button>
        }
      </div>

      @if (problem()) { <p class="error" role="alert">{{ problem() }}</p> }

      @if (network(); as n) {
        @if (n.stale) { <p class="banner warn" role="status">Out of date: {{ n.stale }}{{ canEdit() ? ' Build again to update it.' : '' }}</p> }
        <ul class="chips" aria-label="LV network summary">
          <li>{{ n.summary.routes }} routes, {{ n.summary.routeLengthM / 1000 | number: '1.2-2' }} km</li>
          <li [class.warn]="n.summary.sourcesConnected < n.summary.sources"><app-symbol name="transformer" [size]="22" /> {{ n.summary.sourcesConnected }} of {{ n.summary.sources }} sources connected</li>
          <li>{{ n.summary.feeders }} feeders</li>
          @if (n.summary.poles) { <li [class.warn]="n.summary.polesPlaced < n.summary.poles">{{ n.summary.polesPlaced }} of {{ n.summary.poles }} poles on a route</li> }
          @if (n.summary.unfedLengthM) { <li class="warn">{{ n.summary.unfedLengthM | number: '1.0-0' }} m not fed</li> }
        </ul>

        @if (n.issues.length) {
          <ul class="issues">
            @for (i of n.issues; track i.code) {
              <li [class]="i.severity">
                <strong>{{ i.severity === 'error' ? 'Fix' : 'Check' }}:</strong> {{ i.message }}
                @if (i.count > 1) { ({{ i.count }}) }
                @if (i.samples.length) { <span class="muted">{{ i.samples.slice(0, 6).join(', ') }}</span> }
              </li>
            }
          </ul>
          @if (topologyErrors() > 0) {
            <p class="muted">Feeders are worked out only for parts fed by one source with no loops. Fix the routes in the field, then build again.</p>
          }
        } @else {
          <p class="ok">The network is radial and every route is fed.</p>
        }

        @if (rows().length) {
          <h4>Feeders</h4>
          <app-feeder-bars [feeders]="rows()" [limitPct]="n.analysis!.limitPct" [selected]="selected()" (pick)="select($event)" />
        }
        @if (n.feeders.length) {
          <details>
          <summary>Feeder lengths</summary>
          <div class="wide"><table class="feeders">
            <thead><tr><th>Feeder</th><th>Branches</th><th>Length</th><th>Ends</th><th>Farthest from source</th></tr></thead>
            <tbody>
              @for (f of n.feeders; track f.id; let i = $index) {
                <tr>
                  <td><span class="swatch" [style.background]="colour(i)"></span>{{ f.id }}</td>
                  <td>{{ f.branches }}</td>
                  <td>{{ f.lengthM | number: '1.0-0' }} m</td>
                  <td>{{ f.ends }}</td>
                  <td>{{ f.farthestM | number: '1.0-0' }} m</td>
                </tr>
              }
            </tbody>
          </table></div>
          </details>
        }
        @if (n.loads; as l) {
          <h4>Loads and phases</h4>
          <ul class="chips" aria-label="Loads summary">
            <li [class.warn]="l.summary.allocated < l.summary.loads">{{ l.summary.allocated }} of {{ l.summary.loads }} buildings connected</li>
            @if (l.summary.boxes) { <li>{{ l.summary.boxes }} service boxes</li> }
            @if (l.summary.threePhase) { <li>{{ l.summary.threePhase }} three-phase</li> }
            <li>{{ l.summary.allocatedKva | number: '1.0-1' }} kVA ADMD connected</li>
            @if (l.summary.allocated) { <li>longest service {{ l.summary.longestServiceM | number: '1.0-0' }} m</li> }
          </ul>
          @if (l.feeders.length) {
            <div class="balance" aria-hidden="true">
              @for (f of l.feeders; track f.feeder) {
                <div>
                  <span class="small">{{ f.feeder }}</span>
                  <span class="split">
                    @for (ph of phaseKeys; track ph) { <i [style.flex-grow]="f.phases[ph].kva" [style.background]="phaseColours[ph]"></i> }
                  </span>
                  <span class="small num">{{ f.unbalancePct | number: '1.0-0' }} % out</span>
                </div>
              }
            </div>
            <details>
            <summary>Customers and kVA per phase</summary>
            <div class="wide"><table class="phases">
              <thead>
                <tr>
                  <th>Feeder</th>
                  @for (ph of phaseKeys; track ph) { <th><span class="swatch" [style.background]="phaseColours[ph]"></span>{{ phaseNames[ph] }}</th> }
                  <th>Unbalance</th>
                </tr>
              </thead>
              <tbody>
                @for (f of l.feeders; track f.feeder) {
                  <tr>
                    <td>{{ f.feeder }}</td>
                    @for (ph of phaseKeys; track ph) {
                      <td>
                        {{ f.phases[ph].customers }} · {{ f.phases[ph].kva | number: '1.0-1' }} kVA
                        @if (f.phases[ph].boxes) { <span class="muted">({{ f.phases[ph].boxes }} {{ f.phases[ph].boxes === 1 ? 'box' : 'boxes' }})</span> }
                      </td>
                    }
                    <td>{{ f.unbalancePct | number: '1.0-1' }} %</td>
                  </tr>
                }
              </tbody>
            </table></div>
            <p class="muted small">
              Customers and ADMD on each phase. Three-phase loads count on every phase with a third of their kVA. Unbalance is the largest
              difference from the mean of the three phases.
            </p>
            </details>
          }
          <p class="muted small">Connected using {{ l.clause }}.</p>
        }

        @if (n.analysis; as a) {
          <h4>Checks</h4>
          @if (a.placeholders.length) {
            <div class="banner warn" role="note" aria-label="Placeholder inputs">
              <strong>Not fit to submit:</strong> these checks use placeholder values until the governing standards are held.
              <ul>
                @for (p of a.placeholders; track p) { <li>{{ p }}</li> }
              </ul>
            </div>
          }
          @if (checkRows().length) {
            <details>
            <summary>Voltage drop, loading and fault current</summary>
            <div class="wide"><table class="checks">
              <thead>
                <tr><th>Feeder</th><th>Voltage drop</th><th>Loading</th><th>Lowest fault current</th><th>Result</th></tr>
              </thead>
              <tbody>
                @for (f of checkRows(); track f.feeder) {
                  <tr>
                    <td>{{ f.feeder }}</td>
                    <td [class.warn]="f.maxDropPct > a.limitPct">{{ f.maxDropPct | number: '1.2-2' }} % <span class="muted">at {{ f.maxDropAt }}</span></td>
                    <td [class.warn]="f.maxUtilisationPct > 100">{{ f.maxUtilisationPct | number: '1.0-0' }} % <span class="muted">on {{ f.maxUtilisationBranch }}</span></td>
                    <td>{{ f.minFaultA | number: '1.0-0' }} A <span class="muted">at {{ f.minFaultAt }}</span></td>
                    <td [class.ok]="f.passes" [class.warn]="!f.passes">{{ f.passes ? 'Passes' : 'Fails' }}</td>
                  </tr>
                }
              </tbody>
            </table></div>
            </details>
          }
          <p class="muted small">
            Voltage drop is the worst phase at {{ a.confidencePct | number: '1.0-0' }} % confidence (Herman-Beta), against a limit of
            {{ a.limitPct | number: '1.0-1' }} % of {{ a.phaseVoltageV | number: '1.0-0' }} V. Loading is the design current of each
            section against its conductor rating. Source links run from a transformer to its route and carry all its feeders. Fault current is phase to neutral at the far point. Checked using {{ a.clause }}.
          </p>
        }

        <p class="muted small">
          Built {{ n.builtAt | date: 'd MMM y, HH:mm' }} with rules {{ n.rulesRef }} ({{ n.rulesHash }}). Joined using {{ n.clause }}.
        </p>
      } @else if (loaded()) {
        <p class="muted">
          Not built yet. Mark LV routes and transformer or mini-sub sites in the field{{ canEdit() ? ', then build the network' : '' }}.
        </p>
      }

      <app-conductor-library [projectId]="projectId()" />
    </section>
  `,
  styles: `
    .warn { color: var(--danger); }
    .banner.warn { display: block; color: var(--text); }
    .banner ul { margin: .35rem 0 0; padding-left: 1.1rem; }
    .issues { padding-left: 1.1rem; }
    .issues .error { color: var(--danger); }
    .ok { color: var(--ok); }
    h4 { margin: 1.4rem 0 .5rem; }
    details { border-top: 1px solid var(--border); }
    .wide { overflow-x: auto; }
    .balance > div { display: grid; grid-template-columns: 4.6rem 1fr 4.4rem; gap: .6rem; align-items: center; min-height: 28px; }
    .split { display: flex; gap: 2px; height: 12px; }
    .split i { flex-basis: 0; border-radius: 2px; }
    .num { text-align: right; font-variant-numeric: tabular-nums; }
  `,
})
export class LvNetworkPanel {
  readonly projectId = input.required<string>();
  readonly canEdit = input(false);
  readonly layersChange = output<LvLayers | null>();
  readonly networkChange = output<LvNetwork | null>();
  /** A feeder picked from the list, to show on the map. */
  readonly focusFeeder = output<string | null>();

  private readonly api = inject(LvNetworkApi);

  protected readonly network = signal<LvNetwork | null>(null);
  protected readonly loaded = signal(false);
  protected readonly busy = signal(false);
  protected readonly problem = signal<string | null>(null);
  /** Loops and tied sources: the errors that stop feeders being worked out. */
  protected readonly topologyErrors = computed(() => this.network()?.issues.filter((i) => i.code === 'loop' || i.code === 'sources_tied').length ?? 0);

  /** A row per feeder, then the source links. */
  protected readonly checkRows = computed<LvFeederResult[]>(() => {
    const a = this.network()?.analysis;
    if (!a) return [];
    const links = sourceLinkResult(a);
    return links ? [...a.feeders, links] : a.feeders;
  });

  protected readonly selected = signal<string | null>(null);
  protected readonly rows = computed<FeederRow[]>(() => {
    const n = this.network();
    const results = new Map((n?.analysis?.feeders ?? []).map((f) => [f.feeder, f]));
    if (!n || !results.size) return [];
    const connected = (id: string) => (n.loads ? n.loads.connections.filter((c) => c.feeder === id).length : null);
    return n.feeders.map((f, i) => {
      // A feeder nothing is connected to has no drop or loading to speak of; 0 % would read as a good result.
      const idle = !!n.loads && !connected(f.id);
      const r = idle ? undefined : results.get(f.id);
      return { id: f.id, colour: this.colour(i), customers: n.loads ? connected(f.id) : null, dropPct: r?.maxDropPct ?? null, loadPct: r?.maxUtilisationPct ?? null, passes: r?.passes ?? true };
    });
  });

  protected select(feeder: string | null): void {
    this.selected.set(feeder);
    this.focusFeeder.emit(feeder);
  }

  constructor() {
    effect(() => {
      const id = this.projectId();
      untracked(() => void this.load(id));
    });
  }

  protected readonly phaseKeys = ['R', 'W', 'B'] as const;
  protected readonly phaseColours = PHASE_COLOURS;
  protected readonly phaseNames = PHASE_NAMES;

  protected colour(i: number): string {
    return FEEDER_COLOURS[i % FEEDER_COLOURS.length];
  }

  protected async build(): Promise<void> {
    this.busy.set(true);
    this.problem.set(null);
    try {
      this.show(await firstValueFrom(this.api.build(this.projectId())));
    } catch (e) {
      const p = toApiProblem(e);
      this.problem.set(p.fieldErrors['rulesRef']?.[0] ?? p.message);
    } finally {
      this.busy.set(false);
    }
  }

  private async load(id: string): Promise<void> {
    try {
      this.show(await firstValueFrom(this.api.get(id)));
    } catch (e) {
      this.problem.set(toApiProblem(e).message);
    } finally {
      this.loaded.set(true);
    }
  }

  private show(n: LvNetwork | null): void {
    this.network.set(n);
    this.selected.set(null);
    this.networkChange.emit(n);
    this.layersChange.emit(n ? lvLayers(n) : null);
  }
}
