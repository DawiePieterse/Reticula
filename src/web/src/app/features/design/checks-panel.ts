import { DecimalPipe } from '@angular/common';
import { Component, computed, effect, input, output, signal, untracked } from '@angular/core';
import { AnyGeometry } from '../projects/layout.api';
import { Icon } from '../../shared/icon';
import { CHECK_NAMES, Check, CheckCategory, Design } from './design.api';
import { checkGeometry } from './design-facts';

interface Group { key: CheckCategory; name: string; checks: Check[]; failed: number; closest: Check | null; share: number | null }

/** Checks whose value must stay above its limit; for the rest the limit is a ceiling. */
const FLOORS: ReadonlySet<CheckCategory> = new Set(['oh_clearance', 'oh_service', 'lv_fault', 'bulk_voltage']);
const PAGE = 40;

/** How much of its limit a check uses: 1 is at the limit. Only for ordering and drawing; the pass or fail is the calc service's. */
export function limitShare(c: Check): number | null {
  if (c.value === null || c.limit === null || !c.limit || !c.value) return null;
  return FLOORS.has(c.category) ? c.limit / c.value : c.value / c.limit;
}

/** Every check, by kind, the failures and the closest calls first. Tap one to see it on the map with its clause and formula. */
@Component({
  selector: 'app-checks-panel',
  imports: [DecimalPipe, Icon],
  template: `
    <div class="page-head">
      <p class="sum">
        @if (failures()) { <strong class="bad">{{ failures() }} failed</strong> of {{ design().checks.length }} checks } @else { <strong class="ok">All {{ design().checks.length }} checks pass</strong> }
      </p>
      <label class="inline"><input type="checkbox" [checked]="failingOnly()" (change)="failingOnly.set(!failingOnly())" /> Failing only</label>
    </div>
    @for (g of groups(); track g.key) {
      <section>
        <button type="button" class="group" [attr.aria-expanded]="open() === g.key" (click)="toggle(g.key)">
          <span class="mark" [class.bad]="g.failed"><app-icon [name]="g.failed ? 'close' : 'check'" [size]="14" /></span>
          <span class="title">{{ g.name }}<small>{{ g.failed ? g.failed + ' of ' + g.checks.length + ' fail' : g.checks.length + (g.checks.length === 1 ? ' check' : ' checks') }}</small></span>
          <span class="measure">
            @if (g.share !== null) {
              <small>{{ g.failed ? 'worst' : 'closest' }} {{ g.closest!.value | number: '1.0-2' }} of {{ g.closest!.limit | number: '1.0-2' }} {{ g.closest!.unit }}</small>
              <span class="gauge" [class.near]="g.share > .8 && !g.failed" [class.over]="g.failed"><span [style.width.%]="80 * min(g.share, 1.25)"></span><i style="left: 80%"></i></span>
            }
          </span>
        </button>
        @if (open() === g.key) {
          <ul>
            @for (c of g.checks.slice(0, limit()); track c.id) {
              <li [class.fail]="!c.passes" [class.on]="picked() === c.id">
                <button type="button" class="check" (click)="pick(c)">
                  <span>{{ name(c) }}</span>
                  <span class="value">@if (c.value !== null) {{{ c.value | number: '1.0-3' }}@if (c.limit !== null) { of {{ c.limit | number: '1.0-3' }}} {{ c.unit }}}</span>
                  <span class="badge" [class.ok]="c.passes" [class.danger]="!c.passes">{{ c.passes ? 'Pass' : 'Fail' }}</span>
                </button>
                @if (picked() === c.id) {
                  <p class="why small">{{ c.clause }}@if (c.index) { [{{ c.index }}]}@if (c.formula_id) {<br /><span class="muted">Formula {{ c.formula_id }}</span>}@if (!onMap()) {<br /><span class="muted">This check is not tied to one place on the map.</span>}</p>
                }
              </li>
            }
          </ul>
          @if (g.checks.length > limit()) { <button type="button" class="quiet" (click)="limit.set(limit() + 200)">Show more ({{ g.checks.length - limit() }} left)</button> }
        }
      </section>
    } @empty {
      <p class="muted">No checks fail.</p>
    }
  `,
  styles: `
    .sum { margin: 0; }
    label.inline { display: flex; align-items: center; gap: .5rem; }
    .bad { color: var(--danger); }
    .ok { color: var(--ok); }
    section { margin: 0 !important; padding: 0 !important; border-top: 1px solid var(--border); }
    .group { display: grid; grid-template-columns: 22px minmax(0, 1fr) minmax(0, 1.1fr); gap: .7rem; width: 100%; text-align: left; background: none; border: 0; border-radius: 0; padding: .5rem .3rem; }
    .group:hover, .check:hover { background: var(--surface-2); filter: none; }
    .group:active, .check:active { transform: none; }
    .mark { width: 22px; height: 22px; border-radius: 50%; display: inline-flex; align-items: center; justify-content: center; background: var(--ok-bg); color: var(--ok); }
    .mark.bad { background: var(--danger); color: var(--surface); }
    small { display: block; font-weight: 400; color: var(--muted); font-size: .85rem; }
    .measure .gauge { display: block; margin-top: .3rem; }
    ul { list-style: none; margin: 0 0 .75rem; padding: 0; }
    .check { display: grid; grid-template-columns: minmax(0, 1fr) auto auto; gap: .6rem; width: 100%; min-height: 40px; text-align: left; background: none; border: 0; border-radius: 0; padding: .3rem .3rem .3rem 2rem; font-weight: 500; font-size: .95rem; }
    li.fail { background: var(--danger-bg); }
    li.on { background: var(--accent-soft); }
    .value { font-variant-numeric: tabular-nums; color: var(--muted); }
    .why { margin: 0; padding: 0 .5rem .6rem 2rem; overflow-wrap: anywhere; }
  `,
})
export class ChecksPanel {
  readonly design = input.required<Design>();
  /** Where the picked check is; null clears it. */
  readonly show = output<AnyGeometry[] | null>();

  protected readonly min = Math.min;
  protected readonly failingOnly = signal(false);
  protected readonly open = signal<CheckCategory | null>(null);
  protected readonly picked = signal<string | null>(null);
  protected readonly onMap = signal(true);
  protected readonly limit = signal(PAGE);
  protected readonly failures = computed(() => this.design().checks.filter((c) => !c.passes).length);

  protected readonly groups = computed<Group[]>(() => {
    const by = new Map<CheckCategory, Check[]>();
    for (const c of this.design().checks) if (!this.failingOnly() || !c.passes) by.set(c.category, [...(by.get(c.category) ?? []), c]);
    const share = (c: Check) => limitShare(c) ?? -1;
    return [...by].map(([key, list]) => {
      const checks = [...list].sort((a, b) => Number(a.passes) - Number(b.passes) || share(b) - share(a));
      const closest = checks.find((c) => limitShare(c) !== null) ?? null;
      return { key, name: CHECK_NAMES[key] ?? key, checks, failed: checks.filter((c) => !c.passes).length, closest, share: closest ? limitShare(closest) : null };
    }).sort((a, b) => Number(b.failed > 0) - Number(a.failed > 0) || (b.share ?? 0) - (a.share ?? 0));
  });

  constructor() {
    // Open on what needs fixing.
    effect(() => {
      this.design();
      untracked(() => {
        const first = this.groups()[0];
        this.open.set(first?.failed ? first.key : null);
        this.picked.set(null);
        this.limit.set(PAGE);
      });
    });
  }

  protected name(c: Check): string {
    const label = (c.label || c.element).replace(/_/g, ' ');
    // Many sections share a conductor, so its code alone does not say which one.
    return /^[BN]\d+$/.test(c.element) && label !== c.element ? `${label}, ${c.element}` : label;
  }

  protected toggle(key: CheckCategory): void {
    this.open.set(this.open() === key ? null : key);
    this.limit.set(PAGE);
  }

  protected pick(c: Check): void {
    const again = this.picked() === c.id;
    this.picked.set(again ? null : c.id);
    const where = again ? null : checkGeometry(this.design(), c);
    this.onMap.set(!!where);
    this.show.emit(where);
  }
}
