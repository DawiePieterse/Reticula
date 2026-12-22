import { DecimalPipe } from '@angular/common';
import { Component, DestroyRef, ElementRef, afterNextRender, computed, inject, input, output, signal } from '@angular/core';
import { Design } from './design.api';
import { feederRows } from './design-facts';

interface Pt { id: string; name: string; feeder: string; distance: number; drop: number; fault: number; customer: boolean }

/** Voltage drop against distance from the transformer. One feeder stands out, the rest stay behind it for comparison. */
@Component({
  selector: 'app-voltage-profile',
  imports: [DecimalPipe],
  template: `
    @let p = plot();
    <div class="head">
      <div>
        <h3>Voltage drop along each feeder</h3>
        <p class="muted">{{ shown() }} reaches {{ p.worst?.drop ?? 0 | number: '1.2-2' }} % at {{ p.worst?.name }}. The limit is {{ limit() | number: '1.0-1' }} %.</p>
      </div>
      <label>Feeder
        <select [value]="shown()" (change)="pick.emit($any($event.target).value)">
          @for (f of feeders(); track f.id) { <option [value]="f.id" [selected]="f.id === shown()">{{ f.id }}, {{ f.dropPct | number: '1.1-1' }} %</option> }
        </select>
      </label>
    </div>
    <div class="frame" #frame>
      <svg [attr.viewBox]="'0 0 ' + size().w + ' ' + size().h" [attr.width]="size().w" [attr.height]="size().h" role="img" [attr.aria-label]="'Voltage drop against distance, ' + shown() + ' highlighted'"
        (pointermove)="hover($event)" (pointerdown)="hover($event)" (pointerleave)="near.set(null)">
        @for (t of p.yTicks; track t) {
          <line class="grid" [attr.x1]="M.l" [attr.x2]="size().w - M.r" [attr.y1]="p.y(t)" [attr.y2]="p.y(t)" />
          <text class="tick end" [attr.x]="M.l - 10" [attr.y]="p.y(t) + 4">{{ t }}</text>
        }
        @for (t of p.xTicks; track t) { <text class="tick mid" [attr.x]="p.x(t)" [attr.y]="size().h - M.b + 22">{{ t }}</text> }
        <text class="axis" [attr.x]="M.l" [attr.y]="18">Voltage drop, %</text>
        <text class="axis end" [attr.x]="size().w - M.r" [attr.y]="size().h - 8">Distance from the transformer, m</text>

        <line class="limit" [attr.x1]="M.l" [attr.x2]="size().w - M.r" [attr.y1]="p.y(limit())" [attr.y2]="p.y(limit())" />
        <text class="limit-text end" [attr.x]="size().w - M.r" [attr.y]="p.y(limit()) + 18">Limit {{ limit() | number: '1.0-1' }} %</text>

        <path class="quiet" [attr.d]="p.others" />
        @for (c of p.customers; track c.id) { <circle class="customer" [attr.cx]="p.x(c.distance)" [attr.cy]="p.y(c.drop)" r="3.5" /> }
        <path class="main" [attr.d]="p.main" />
        @if (near(); as n) {
          <line class="cross" [attr.x1]="p.x(n.distance)" [attr.x2]="p.x(n.distance)" [attr.y1]="M.t" [attr.y2]="size().h - M.b" />
          <circle class="dot" [attr.cx]="p.x(n.distance)" [attr.cy]="p.y(n.drop)" r="6" />
        }
      </svg>
      @if (near(); as n) {
        <div class="tip" [style.left.px]="tipLeft(p.x(n.distance))" [style.top.px]="p.y(n.drop) + 14">
          <strong>{{ n.name }}</strong><span>{{ n.drop | number: '1.2-2' }} % at {{ n.distance | number: '1.0-0' }} m</span><span>Fault current {{ n.fault | number: '1.0-0' }} A</span>
        </div>
      }
    </div>
    <ul class="legend small">
      <li><i class="main"></i>{{ shown() }}, along the line</li><li><i class="customer"></i>Its customers, with the service cable</li><li><i class="quiet"></i>Other feeders</li>
    </ul>
  `,
  styles: `
    :host { display: flex; flex-direction: column; height: 100%; background: var(--surface); padding: 1rem 1.1rem; }
    .head { display: flex; justify-content: space-between; gap: 1rem; align-items: flex-start; flex-wrap: wrap; }
    .head h3, .head p { margin: 0; }
    label { display: flex; align-items: center; gap: .5rem; font-weight: 500; }
    select { width: auto; }
    .frame { position: relative; flex: 1; min-height: 240px; margin-top: .75rem; }
    svg { position: absolute; inset: 0; touch-action: pan-y; font-family: inherit; }
    .grid { stroke: var(--grid); }
    .tick, .axis { fill: var(--muted); font-size: 13px; font-variant-numeric: tabular-nums; }
    .end { text-anchor: end; }
    .mid { text-anchor: middle; }
    .limit { stroke: var(--danger); stroke-width: 1.6; stroke-dasharray: 6 4; }
    .limit-text { fill: var(--danger); font-size: 13px; font-weight: 600; }
    path { fill: none; stroke-linejoin: round; stroke-linecap: round; }
    .quiet { stroke: var(--plot-quiet); stroke-width: 1.5; }
    .main { stroke: var(--plot); stroke-width: 2.8; }
    .customer { fill: var(--plot); fill-opacity: .35; }
    .cross { stroke: var(--muted); stroke-width: 1; }
    .dot { fill: var(--plot); stroke: var(--surface); stroke-width: 2; }
    .tip { position: absolute; width: 190px; pointer-events: none; background: var(--surface); box-shadow: var(--shadow-float); border-radius: var(--radius-sm); padding: .45rem .7rem; font-size: .9rem; display: flex; flex-direction: column; }
    .legend { display: flex; flex-wrap: wrap; gap: .25rem 1.25rem; list-style: none; padding: 0; margin: .5rem 0 0; }
    .legend li { display: flex; align-items: center; gap: .5rem; }
    .legend i { width: 20px; height: 3px; border-radius: 2px; background: var(--plot); }
    .legend i.quiet { background: var(--plot-quiet); }
    .legend i.customer { width: 8px; height: 8px; border-radius: 50%; opacity: .45; }
  `,
})
export class VoltageProfile {
  readonly design = input.required<Design>();
  readonly selected = input<string | null>(null);
  readonly pick = output<string>();

  protected readonly M = { l: 46, r: 16, t: 32, b: 48 };
  protected readonly size = signal({ w: 800, h: 420 });
  protected readonly near = signal<Pt | null>(null);
  protected readonly limit = computed(() => this.design().lv.analysis.limit_pct);
  protected readonly feeders = computed(() => feederRows(this.design()));
  /** The picked feeder, or the one closest to the limit. */
  protected readonly shown = computed(() => {
    const list = this.feeders();
    const picked = this.selected();
    if (picked && list.some((f) => f.id === picked)) return picked;
    return list.reduce((m, f) => ((f.dropPct ?? 0) > (m?.dropPct ?? -1) ? f : m), list[0])?.id ?? '';
  });

  private readonly points = computed<Pt[]>(() => {
    const d = this.design();
    const node = new Map(d.lv.network.nodes.map((n) => [n.id, n.label ?? n.id]));
    const load = new Map(d.lv.allocation.allocations.map((a) => [a.load_id, a.label ? `Erf ${a.label}` : 'Customer']));
    return d.lv.analysis.points.filter((p) => p.feeder !== null)
      .map((p) => ({ id: p.id, name: (p.kind === 'node' ? node : load).get(p.id) ?? p.id, feeder: p.feeder!, distance: p.distance_m, drop: p.worst_pct, fault: p.fault_a, customer: p.kind === 'connection' }));
  });

  protected readonly plot = computed(() => {
    const { w, h } = this.size();
    const pts = this.points();
    const id = this.shown();
    const own = pts.filter((p) => p.feeder === id);
    const xMax = Math.max(50, ...pts.map((p) => p.distance)) * 1.03;
    const yMax = Math.max(this.limit() * 1.12, ...pts.map((p) => p.drop * 1.06));
    const x = (v: number) => this.M.l + (v / xMax) * (w - this.M.l - this.M.r);
    const y = (v: number) => this.M.t + (v / yMax) * (h - this.M.t - this.M.b);
    const at = new Map(this.design().lv.analysis.points.filter((p) => p.kind === 'node').map((p) => [p.id, p]));
    const path = (mine: boolean) => this.design().lv.network.branches.filter((b) => b.feeder !== null && (b.feeder === id) === mine).map((b) => {
      const a = at.get(b.from_node);
      const c = at.get(b.to_node);
      return a && c ? `M${x(a.distance_m).toFixed(1)} ${y(a.worst_pct).toFixed(1)}L${x(c.distance_m).toFixed(1)} ${y(c.worst_pct).toFixed(1)}` : '';
    }).join('');
    return {
      x, y, own, main: path(true), others: path(false), customers: own.filter((p) => p.customer),
      worst: own.reduce<Pt | null>((m, p) => (!m || p.drop > m.drop ? p : m), null),
      xTicks: ticks(xMax, Math.max(3, Math.floor(w / 130))), yTicks: ticks(yMax, 6),
    };
  });

  private readonly frame = inject<ElementRef<HTMLElement>>(ElementRef);

  constructor() {
    const destroy = inject(DestroyRef);
    afterNextRender(() => {
      const el = this.frame.nativeElement.querySelector('.frame')!;
      if (typeof ResizeObserver === 'undefined') return;
      const ro = new ResizeObserver(([e]) => {
        if (e.contentRect.width > 0) this.size.set({ w: Math.round(e.contentRect.width), h: Math.round(e.contentRect.height) });
      });
      ro.observe(el);
      destroy.onDestroy(() => ro.disconnect());
    });
  }

  protected tipLeft(x: number): number {
    return Math.max(0, Math.min(x + 10, this.size().w - 195));
  }

  protected hover(e: PointerEvent): void {
    const box = (e.currentTarget as SVGElement).getBoundingClientRect();
    const px = e.clientX - box.left;
    const py = e.clientY - box.top;
    const { x, y, own } = this.plot();
    this.near.set(own.reduce<{ p: Pt | null; d: number }>((m, p) => {
      const d = Math.hypot(x(p.distance) - px, y(p.drop) - py);
      return d < m.d ? { p, d } : m;
    }, { p: null, d: Infinity }).p);
  }
}

/** Round values from 0 up to the end of an axis. */
export function ticks(max: number, about: number): number[] {
  const raw = max / about;
  const base = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map((m) => m * base).find((s) => s >= raw)!;
  return Array.from({ length: Math.floor(max / step + 1e-9) + 1 }, (_, i) => Number((i * step).toPrecision(6)));
}
