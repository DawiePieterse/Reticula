import { DecimalPipe } from '@angular/common';
import { Component, computed, input, output } from '@angular/core';
import { DRAWING } from '../../shared/symbols';
import { Design, NetModel, TransformerDesign } from './design.api';
import { constructionName, feederRows } from './design-facts';

interface FeederBox { id: string; short: string; x: number; customers: number; dropPct: number | null; loadPct: number | null; conductor: string; fuseA: number | null; passes: boolean }
interface TxBox { tx: TransformerDesign; name: string; x: number; top: number; onMv: boolean; bar: [number, number]; feeders: FeederBox[]; link: { pct: number; passes: boolean } | null }
interface Diagram { width: number; height: number; row: number; boxes: TxBox[]; rails: { x1: number; y1: number; x2: number; y2: number }[]; joints: { x: number; y: number }[]; supply: { x: number; y: number } | null }

const TOP = 58;
const LEVEL = 40;
const FEEDER_W = 98;
const MIN_W = 212;
const LEFT = 132;

/** The design's single-line diagram: supply, MV line in its true branching order, transformers, and the LV feeders each one carries. */
export function layoutDiagram(d: Design): Diagram {
  const rows = new Map(feederRows(d).map((r) => [r.id, r]));
  const results = new Map((d.lv.analysis.feeders ?? []).map((f) => [f.feeder, f]));
  const conductors = new Map(d.lv.analysis.branches.map((b) => [b.feeder, b.conductor]));
  const byCandidate = (t: TransformerDesign) => t.candidate_id ?? t.label ?? t.id;
  const todo = new Map(d.transformers.transformers.map((t) => [byCandidate(t), t]));

  const boxes: TxBox[] = [];
  const rails: Diagram['rails'] = [];
  const joints: Diagram['joints'] = [];
  let cursor = LEFT;
  let deepest = 0;

  const place = (t: TransformerDesign, top: number, onMv: boolean): number => {
    const own = d.lv.network.feeders.filter((f) => f.source === t.id);
    const w = Math.max(MIN_W, own.length * FEEDER_W + 24);
    const x = cursor + w / 2;
    cursor += w;
    const first = x - ((own.length - 1) * FEEDER_W) / 2;
    const linkBranch = d.lv.network.branches.find((b) => b.kind === 'link' && (b.from_node === t.id || b.to_node === t.id));
    const link = d.lv.analysis.branches.find((b) => b.id === linkBranch?.id);
    boxes.push({
      tx: t, name: t.label ?? t.id, x, top, onMv, bar: [first - 34, first + (own.length - 1) * FEEDER_W + 34],
      link: link ? { pct: link.utilisation_pct, passes: link.passes } : null,
      feeders: own.map((f, i) => {
        const r = rows.get(f.id)!;
        return { id: f.id, short: f.id.replace(`${t.label ?? t.id}-`, ''), x: first + i * FEEDER_W, customers: r.customers ?? 0, dropPct: r.dropPct, loadPct: r.loadPct, conductor: conductors.get(f.id) ?? '', fuseA: results.get(f.id)?.fuse_a ?? null, passes: r.passes };
      }),
    });
    todo.delete(byCandidate(t));
    return x;
  };

  let supply: Diagram['supply'] = null;
  const net = d.mv_network;
  const source = net?.nodes.find((n) => n.kind === 'source');
  if (net && source) {
    supply = { x: 56, y: TOP };
    const tree = mvTree(net, source.id, (n) => (n.candidate_id !== null && todo.get(n.candidate_id)) || [...todo.values()].find((t) => t.label !== null && t.label === n.label && n.kind === 'tap') || null);
    const y = (level: number) => TOP + level * LEVEL;
    /** Draws a run of line at one height and returns where it ends. */
    const walk = (at: MvPlace, level: number, from: number): void => {
      let end = from;
      let here: MvPlace | null = at;
      while (here) {
        if (here.tx) end = place(here.tx, y(level), true);
        const next: MvPlace[] = here.children.filter((c) => {
          if (c.tx && !c.children.length) {
            end = place(c.tx, y(level), true);
            return false;
          }
          return true;
        });
        next.sort((a, b) => a.count - b.count);
        const main: MvPlace | null = next.pop() ?? null;
        for (const side of next) {
          const x = cursor + 18;
          deepest++;
          const down = deepest;
          rails.push({ x1: x, y1: y(level), x2: x, y2: y(down) });
          joints.push({ x, y: y(level) });
          end = x;
          walk(side, down, x);
        }
        here = main;
      }
      rails.push({ x1: from, y1: y(level), x2: end, y2: y(level) });
    };
    if (tree) walk(tree, 0, supply.x);
  }
  // Whatever the MV line does not reach is still shown, without a line to it.
  for (const t of [...todo.values()]) place(t, TOP, false);

  const row = TOP + deepest * LEVEL + 66;
  return { width: Math.max(cursor + 20, 560), height: row + 268, row, boxes, rails, joints, supply };
}

interface MvPlace { tx: TransformerDesign | null; children: MvPlace[]; count: number; distance: number }

/** The MV network from its source, keeping only the parts that lead to a transformer. */
function mvTree(net: NetModel, source: string, txAt: (n: NetModel['nodes'][number]) => TransformerDesign | null): MvPlace | null {
  const next = new Map<string, string[]>();
  for (const b of net.branches) {
    next.set(b.from_node, [...(next.get(b.from_node) ?? []), b.to_node]);
    next.set(b.to_node, [...(next.get(b.to_node) ?? []), b.from_node]);
  }
  const nodes = new Map(net.nodes.map((n) => [n.id, n]));
  const parent = new Map<string, string | null>([[source, null]]);
  const order = [source];
  for (const id of order) {
    for (const n of next.get(id) ?? []) {
      if (parent.has(n)) continue;
      parent.set(n, id);
      order.push(n);
    }
  }
  const made = new Map<string, MvPlace | null>();
  // Children come after their parent in `order`, so building backwards has every child ready.
  for (const id of [...order].reverse()) {
    const node = nodes.get(id);
    const children = order.filter((c) => parent.get(c) === id).map((c) => made.get(c) ?? null).filter((c) => c !== null);
    const tx = node ? txAt(node) : null;
    const count = children.reduce((n, c) => n + c.count, tx ? 1 : 0);
    // A pole the line only passes through is not a place on the diagram.
    // In the order the line reaches them, so the last transformer on it is drawn last.
    children.sort((a, b) => a.distance - b.distance);
    made.set(id, count === 0 ? null : !tx && children.length === 1 ? children[0] : { tx, children, count, distance: node?.distance_m ?? 0 });
  }
  return made.get(source) ?? null;
}

@Component({
  selector: 'app-single-line',
  imports: [DecimalPipe],
  template: `
    @let g = diagram();
    @let d = design();
    <div class="scroll">
      <svg [style.max-width.px]="g.width" [style.min-width.px]="g.width * 0.76" [attr.viewBox]="'0 0 ' + g.width + ' ' + g.height" role="group" aria-label="Single-line diagram">
        <!-- MV -->
        @for (r of g.rails; track $index) { <line class="mv" [attr.x1]="r.x1" [attr.y1]="r.y1" [attr.x2]="r.x2" [attr.y2]="r.y2" /> }
        @for (j of g.joints; track $index) { <circle [attr.cx]="j.x" [attr.cy]="j.y" r="4" [attr.fill]="mv" /> }
        @if (g.supply; as s) {
          <rect [attr.x]="s.x - 18" [attr.y]="s.y - 18" width="36" height="36" rx="4" [attr.fill]="mv" />
          <path [attr.d]="'M' + (s.x + 3) + ' ' + (s.y - 12) + 'l-10 14h7l-3 10 11-15h-7z'" fill="#fff" />
          <text [attr.x]="s.x - 18" [attr.y]="s.y + 38" class="name">Supply</text>
          @if (d.bulk.supply; as b) {
            <text [attr.x]="s.x - 18" [attr.y]="s.y + 56" class="sub">{{ b.required_kva | number: '1.0-0' }} kVA needed</text>
            <text [attr.x]="s.x - 18" [attr.y]="s.y + 73" class="sub" [class.bad]="!b.passes">of {{ b.capacity_kva === null ? '?' : (b.capacity_kva | number: '1.0-0') }} kVA</text>
          }
        }
        @if (d.mv; as m) {
          <text [attr.x]="88" [attr.y]="28" class="sub">{{ m.voltage_kv | number: '1.0-1' }} kV {{ construction(m.construction).toLowerCase() }}, {{ mvConductors() }}</text>
        }

        @for (b of g.boxes; track b.tx.id) {
          <!-- Transformer -->
          @if (b.onMv) { <line class="mv" [attr.x1]="b.x" [attr.y1]="b.top" [attr.x2]="b.x" [attr.y2]="g.row - 24" /><circle [attr.cx]="b.x" [attr.cy]="b.top" r="4" [attr.fill]="mv" /> }
          <g class="hit" tabindex="0" role="button" [attr.aria-label]="b.name + ', show on the map'" (click)="pickTx.emit(b.tx)" (keydown.enter)="pickTx.emit(b.tx)">
            <rect [attr.x]="b.x - 26" [attr.y]="g.row - 28" width="144" height="78" class="pad" />
            @if (b.tx.mounting === 'minisub') { <rect [attr.x]="b.x - 23" [attr.y]="g.row - 24" width="46" height="70" rx="3" class="box" /> }
            <circle [attr.cx]="b.x" [attr.cy]="g.row" r="16" class="coil" />
            <circle [attr.cx]="b.x" [attr.cy]="g.row + 21" r="16" class="coil open" />
            <text [attr.x]="b.x + 34" [attr.y]="g.row - 6" class="name">{{ b.name }}</text>
            <text [attr.x]="b.x + 34" [attr.y]="g.row + 12" class="sub">{{ b.tx.rating_kva | number: '1.0-0' }} kVA</text>
            <text [attr.x]="b.x + 34" [attr.y]="g.row + 29" class="sub" [class.bad]="!b.tx.passes">{{ b.tx.loading_pct | number: '1.0-0' }} % loaded</text>
            <rect [attr.x]="b.x + 34" [attr.y]="g.row + 37" width="70" height="6" rx="3" class="track" />
            <rect [attr.x]="b.x + 34" [attr.y]="g.row + 37" [attr.width]="0.7 * min(b.tx.loading_pct, 100)" height="6" rx="3" [class]="b.tx.passes ? 'fill' : 'fill bad'" />
          </g>
          <!-- LV board and feeders -->
          <line [attr.class]="b.link && !b.link.passes ? 'lv fail' : 'lv'" [attr.x1]="b.x" [attr.y1]="g.row + 37" [attr.x2]="b.x" [attr.y2]="g.row + 84" />
          @if (b.link && !b.link.passes) { <text [attr.x]="b.x + 10" [attr.y]="g.row + 70" class="sub bad">Link overloaded, {{ b.link.pct | number: '1.0-0' }} %</text> }
          @if (b.feeders.length) { <line class="bus" [attr.x1]="b.bar[0]" [attr.y1]="g.row + 84" [attr.x2]="b.bar[1]" [attr.y2]="g.row + 84" /> }
          @for (f of b.feeders; track f.id) {
            <g class="hit" [class.on]="selected() === f.id" tabindex="0" role="button" [attr.aria-pressed]="selected() === f.id" [attr.aria-label]="'Feeder ' + f.id" (click)="pick.emit(f.id)" (keydown.enter)="pick.emit(f.id)">
              <rect [attr.x]="f.x - 49" [attr.y]="g.row + 88" width="98" height="176" rx="4" class="pad" />
              <line [attr.class]="f.passes ? 'lv' : 'lv fail'" [attr.x1]="f.x" [attr.y1]="g.row + 86" [attr.x2]="f.x" [attr.y2]="g.row + 142" />
              <rect [attr.x]="f.x - 5" [attr.y]="g.row + 98" width="10" height="20" class="fuse" />
              <path [attr.d]="'M' + (f.x - 6) + ' ' + (g.row + 140) + 'h12l-6 10z'" [attr.class]="f.passes ? 'head' : 'head fail'" />
              @if (f.fuseA !== null) { <text [attr.x]="f.x + 11" [attr.y]="g.row + 112" class="tiny">{{ f.fuseA | number: '1.0-0' }} A</text> }
              <text [attr.x]="f.x" [attr.y]="g.row + 170" class="name mid">{{ f.short }}</text>
              <text [attr.x]="f.x" [attr.y]="g.row + 188" class="sub mid">{{ f.customers }} customers</text>
              <text [attr.x]="f.x" [attr.y]="g.row + 205" class="sub mid">{{ f.conductor }}</text>
              @if (f.dropPct !== null) { <text [attr.x]="f.x" [attr.y]="g.row + 227" class="figure mid" [class.bad]="f.dropPct > d.lv.analysis.limit_pct">{{ f.dropPct | number: '1.1-1' }} % drop</text> }
              @if (f.loadPct !== null) { <text [attr.x]="f.x" [attr.y]="g.row + 245" class="sub mid" [class.bad]="f.loadPct > 100">{{ f.loadPct | number: '1.0-0' }} % loaded</text> }
            </g>
          }
        }
      </svg>
    </div>
    <p class="note muted small">Drawn in the order the MV line runs, not to scale. The limit for voltage drop is {{ d.lv.analysis.limit_pct | number: '1.0-1' }} %. Tap a transformer or feeder to find it on the map.</p>
  `,
  styles: `
    :host { display: flex; flex-direction: column; height: 100%; background: var(--surface); }
    .scroll { flex: 1; min-height: 0; overflow: auto; padding: 1rem; }
    svg { display: block; width: 100%; height: auto; margin: 0 auto; font-family: inherit; }
    .note { margin: 0; padding: .5rem 1rem; border-top: 1px solid var(--border); }
    text { fill: var(--text); font-size: 13.5px; }
    .name { font-weight: 650; font-size: 15px; }
    .sub { fill: var(--muted); }
    .tiny { fill: var(--muted); font-size: 12px; }
    .figure { font-weight: 600; }
    .mid { text-anchor: middle; }
    .bad { fill: var(--danger); font-weight: 650; }
    .mv { stroke: #e3001b; stroke-width: 2.6; }
    .lv { stroke: #00962e; stroke-width: 2.4; }
    .lv.fail { stroke: var(--danger); stroke-width: 4; }
    .bus { stroke: var(--text); stroke-width: 6; }
    .coil { fill: var(--surface); stroke: #e3001b; stroke-width: 2.6; }
    .coil.open { fill: none; stroke: #00962e; }
    .box { fill: none; stroke: var(--muted); stroke-width: 1.4; stroke-dasharray: 4 3; }
    .fuse { fill: var(--surface); stroke: var(--text); stroke-width: 1.6; }
    .head { fill: #00962e; }
    .head.fail { fill: var(--danger); }
    .track { fill: var(--track); }
    .fill { fill: var(--plot); }
    .fill.bad { fill: var(--danger); }
    .pad { fill: transparent; }
    .hit { cursor: pointer; outline: none; }
    .hit:hover .pad, .hit:focus-visible .pad { fill: var(--surface-2); }
    .hit.on .pad { fill: var(--accent-soft); }
    .hit:focus-visible .pad { stroke: var(--accent); stroke-width: 2; }
  `,
})
export class SingleLine {
  readonly design = input.required<Design>();
  readonly selected = input<string | null>(null);
  readonly pick = output<string>();
  readonly pickTx = output<TransformerDesign>();

  protected readonly mv = DRAWING.mv;
  protected readonly min = Math.min;
  protected readonly construction = constructionName;
  protected readonly diagram = computed(() => layoutDiagram(this.design()));
  protected readonly mvConductors = computed(() => [...new Set((this.design().mv?.branches ?? []).map((b) => b.conductor))].join(' and '));
}
