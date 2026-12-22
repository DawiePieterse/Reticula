import { DatePipe, DecimalPipe } from '@angular/common';
import { Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { toApiProblem } from '../../core/api-problem';
import { AuthService } from '../../core/auth/auth.service';
import { Icon } from '../../shared/icon';
import { Assumption, FieldApi, LoadPoint, LoadSchedule } from './field.api';

/** Load schedule with totals after diversity, and the assumptions register. */
@Component({
  selector: 'app-loads-page',
  host: { class: 'page', style: 'display: block' },
  imports: [FormsModule, DecimalPipe, DatePipe, Icon],
  template: `
    <div class="page-head">
      <h2>Loads</h2>
      <button type="button" (click)="downloadCsv()" [disabled]="!schedule()"><app-icon name="download" [size]="20" /> Download CSV</button>
    </div>
    @if (problem()) { <p class="error" role="alert">{{ problem() }}</p> }

    @if (schedule(); as s) {
      @if (s.totals; as t) {
        <div class="figures" role="group" aria-label="Totals">
          <div class="grand"><span class="k">Total after diversity</span><span class="v">{{ t.totalKva | number: '1.0-2' }} kVA</span><span class="n">{{ t.residentialCount + t.specialCount }} loads</span></div>
          <div><span class="k">Residential</span><span class="v">{{ t.residentialKva | number: '1.0-2' }} kVA</span><span class="n">{{ t.residentialCount }} loads, factor {{ t.diversityFactor | number: '1.0-3' }}</span></div>
          <div><span class="k">Special</span><span class="v">{{ t.specialKva | number: '1.0-2' }} kVA</span><span class="n">{{ t.specialCount }} loads</span></div>
          <div><span class="k">Confirmed</span><span class="v">{{ confirmed() }}<small> of {{ s.rows.length }}</small></span><span class="n"><span class="meter"><span [style.width.%]="s.rows.length ? (confirmed() * 100) / s.rows.length : 0"></span></span></span></div>
        </div>
      }
      <p class="muted small">Rules {{ s.rulesRef }} ({{ s.rulesHash || '—' }}), generated {{ s.generatedAt | date: 'd MMM y, HH:mm' }}. Every value is an estimate until it is confirmed.</p>
      @if (s.totals; as t) { <details class="formula small"><summary>How the total is worked out</summary><p class="muted">{{ t.formula }}</p></details> }
    }

    <section class="assumptions">
      <div class="page-head">
        <h3>Assumptions @if (open()) { <span class="badge warn">{{ open() }} open</span> }</h3>
        <label class="inline"><input type="checkbox" [ngModel]="showCleared()" (ngModelChange)="showCleared.set($event); reload()" name="cleared" /> Show cleared</label>
      </div>
      <p class="muted">Every open item must be cleared before sign-off.</p>
      @if (assumptions().length) {
        <ul class="register">
          @for (a of assumptions().slice(0, shownAssumptions()); track a.id) {
            <li [class.cleared]="a.status === 'cleared'">
              <div>
                {{ a.text }} <span class="code">{{ a.code }}</span>
                @if (a.status === 'cleared') { <div class="muted">Cleared {{ a.clearedAt | date: 'yyyy-MM-dd' }}: {{ a.clearNote }}</div> }
              </div>
              @if (a.status === 'open' && auth.isEngineer()) {
                <div class="clear">
                  <input [ngModel]="noteFor(a.id)" (ngModelChange)="setNote(a.id, $event)" [name]="'note-' + a.id" placeholder="Why it is acceptable" />
                  <button type="button" (click)="clear(a)" [disabled]="busy()">Clear</button>
                </div>
              }
            </li>
          }
        </ul>
        @if (assumptions().length > shownAssumptions()) {
          <button type="button" class="quiet" (click)="shownAssumptions.set(shownAssumptions() + 50)">Show more ({{ assumptions().length - shownAssumptions() }} left)</button>
        }
      } @else {
        <p class="ok">No open assumptions.</p>
      }
    </section>

    @if (schedule(); as s) {
      <div class="page-head">
        <h3>Load schedule</h3>
        <div class="row">
          <div class="seg" role="group" aria-label="Show">
            @for (f of filters; track f.key) {
              <button type="button" [class.on]="filter() === f.key" [attr.aria-pressed]="filter() === f.key" (click)="filter.set(f.key)">{{ f.label }} {{ counts()[f.key] }}</button>
            }
          </div>
          <input class="find" type="search" [ngModel]="find()" (ngModelChange)="find.set($event)" name="find" placeholder="Find an erf" aria-label="Find an erf" />
        </div>
      </div>
      <div class="wide">
      <table>
        <thead><tr><th>Erf</th><th>Building</th><th>Load</th><th>Category</th><th class="num">kVA</th><th>Status</th>@if (auth.isEngineer()) {<th></th>}</tr></thead>
        <tbody>
          @for (r of rows().slice(0, limit()); track r.buildingId) {
            <tr [class.missing]="r.kva === null">
              <td>{{ r.erf ?? '—' }}</td>
              <td class="cap">{{ r.buildingType }} <span class="muted">({{ r.buildingStatus }})</span></td>
              <td class="cap">{{ r.loadKind ?? 'No load recorded' }}</td>
              <td>{{ (r.category ?? '').replace('_', ' ') }} @if (r.incomeBand) { <span class="muted">({{ r.incomeBand }})</span> }</td>
              <td class="num">
                @if (r.kva !== null) {
                  {{ r.kva | number: '1.0-2' }}
                  @if (r.overridden) { <span class="warn" [title]="r.overrideReason ?? ''">*</span> }
                }
              </td>
              <td>@if (r.loadStatus) { <span class="badge" [class.ok]="r.loadStatus === 'confirmed'">{{ r.loadStatus }}</span> }</td>
              @if (auth.isEngineer()) {
                <td class="num">
                  @if (r.loadStatus === 'estimated') {
                    <button type="button" class="small-button" (click)="confirm(r.buildingId)" [disabled]="busy()">Confirm</button>
                  }
                </td>
              }
            </tr>
          } @empty {
            <tr><td colspan="7" class="muted">No loads match.</td></tr>
          }
        </tbody>
      </table>
      </div>
      @if (rows().length > limit()) { <button type="button" class="quiet" (click)="limit.set(limit() + 200)">Show more ({{ rows().length - limit() }} left)</button> }
      @if (overrides().length) {
        <p class="muted">* Overridden: @for (r of overrides(); track r.buildingId) { erf {{ r.erf ?? '—' }}: {{ r.overrideReason }}. }</p>
      }
    }

  `,
  styles: `
    .figures { grid-template-columns: repeat(auto-fit, minmax(13rem, 1fr)); }
    .grand { box-shadow: inset 4px 0 0 var(--accent); }
    .meter { display: block; margin-top: .3rem; }
    .cap { text-transform: capitalize; }
    td, th { vertical-align: middle; padding: .45rem .9rem; }
    tr.missing td { color: var(--danger); }
    .warn { color: var(--danger); }
    .ok { color: var(--ok); }
    .assumptions { background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius); padding: 1rem 1.1rem; margin: 1rem 0 1.5rem; }
    .assumptions .page-head { margin: 0; }
    .register { list-style: none; padding: 0; margin: 0; }
    .register li { display: flex; justify-content: space-between; align-items: center; gap: .5rem 1rem; padding: .5rem 0; border-top: 1px solid var(--border); flex-wrap: wrap; }
    .register li > div:first-child { flex: 1 1 18rem; min-width: 0; }
    .formula summary { min-height: 36px; font-weight: 500; justify-content: flex-start; }
    .formula summary::after { margin-left: .6rem; }
    .register li.cleared { opacity: .7; }
    .code { color: var(--muted); font-size: .85rem; }
    .clear { display: flex; gap: .4rem; }
    .find { width: 11rem; }
    .small-button { min-height: 38px; padding: .2rem .8rem; }
    .wide { overflow-x: auto; }
    label.inline { display: flex; gap: .5rem; align-items: center; }
  `,
})
export class LoadsPage {
  readonly id = input.required<string>();

  private readonly api = inject(FieldApi);
  protected readonly auth = inject(AuthService);

  protected readonly schedule = signal<LoadSchedule | null>(null);
  protected readonly assumptions = signal<Assumption[]>([]);
  protected readonly loadPoints = signal<LoadPoint[]>([]);
  protected readonly showCleared = signal(false);
  protected readonly busy = signal(false);
  protected readonly problem = signal<string | null>(null);
  private readonly notes = signal<Record<string, string>>({});

  /** A few at a time: a township can have hundreds, and the schedule below must stay in reach. */
  protected readonly shownAssumptions = signal(4);
  protected readonly open = computed(() => this.assumptions().filter((a) => a.status === 'open').length);
  protected readonly filters = [{ key: 'all', label: 'All' }, { key: 'estimated', label: 'To confirm' }, { key: 'missing', label: 'No load' }] as const;
  protected readonly filter = signal<'all' | 'estimated' | 'missing'>('all');
  protected readonly find = signal('');
  protected readonly limit = signal(100);
  protected readonly counts = computed(() => {
    const rows = this.schedule()?.rows ?? [];
    return { all: rows.length, estimated: rows.filter((r) => r.loadStatus === 'estimated').length, missing: rows.filter((r) => r.kva === null).length };
  });
  protected readonly confirmed = computed(() => (this.schedule()?.rows ?? []).filter((r) => r.loadStatus === 'confirmed').length);
  protected readonly rows = computed(() => {
    const find = this.find().trim().toLowerCase();
    const filter = this.filter();
    return (this.schedule()?.rows ?? []).filter((r) =>
      (filter === 'all' || (filter === 'missing' ? r.kva === null : r.loadStatus === 'estimated')) && (!find || (r.erf ?? '').toLowerCase().includes(find)));
  });
  protected readonly overrides = computed(() => (this.schedule()?.rows ?? []).filter((r) => r.overridden));

  constructor() {
    effect(() => {
      this.id();
      untracked(() => void this.reload());
    });
  }

  protected noteFor(id: string): string {
    return this.notes()[id] ?? '';
  }

  protected setNote(id: string, v: string): void {
    this.notes.update((n) => ({ ...n, [id]: v }));
  }

  async reload(): Promise<void> {
    try {
      const [schedule, assumptions, loadPoints] = await Promise.all([
        firstValueFrom(this.api.schedule(this.id())),
        firstValueFrom(this.api.assumptions(this.id(), this.showCleared() ? undefined : 'open')),
        firstValueFrom(this.api.loadPoints(this.id())),
      ]);
      this.schedule.set(schedule);
      this.assumptions.set(assumptions);
      this.loadPoints.set(loadPoints);
    } catch (e) {
      this.problem.set(toApiProblem(e).message);
    }
  }

  protected async confirm(buildingId: string): Promise<void> {
    const lp = this.loadPoints().find((l) => l.buildingId === buildingId);
    if (!lp) return;
    await this.run(() => firstValueFrom(this.api.confirmLoad(this.id(), lp.id)));
  }

  protected async clear(a: Assumption): Promise<void> {
    await this.run(() => firstValueFrom(this.api.clearAssumption(this.id(), a.id, this.noteFor(a.id).trim() || null)));
  }

  protected async downloadCsv(): Promise<void> {
    try {
      const blob = await firstValueFrom(this.api.scheduleCsv(this.id()));
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `load-schedule-${this.id()}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      this.problem.set(toApiProblem(e).message);
    }
  }

  private async run(fn: () => Promise<unknown>): Promise<void> {
    this.busy.set(true);
    this.problem.set(null);
    try {
      await fn();
      await this.reload();
    } catch (e) {
      this.problem.set(toApiProblem(e).message);
    } finally {
      this.busy.set(false);
    }
  }
}
