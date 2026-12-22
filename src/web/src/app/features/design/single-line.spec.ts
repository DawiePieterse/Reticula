import { NetBranch, NetNode, TransformerDesign } from './design.api';
import { layoutDiagram } from './single-line';
import { design } from './testing';

const node = (id: string, kind: string, tx: string | null = null): NetNode => ({ id, kind, coordinates: [28, -25], label: tx, candidate_id: tx, feeder: null, distance_m: 0 });
const branch = (from: string, to: string): NetBranch => ({ id: `${from}${to}`, kind: 'route', from_node: from, to_node: to, coordinates: [], length_m: 1, candidate_id: null, feeder: null });
const tx = (id: string): TransformerDesign => ({ ...design().transformers.transformers[0], id, label: id, candidate_id: id });

describe('layoutDiagram', () => {
  it('follows the MV line: transformers in order, a side branch one level down', () => {
    // CP ── J1(T1) ── J2 ── J3(T3) ── T4, with T2 off J2 down its own branch of two.
    const g = layoutDiagram(design({
      transformers: { transformers: ['T1', 'T2', 'T2b', 'T3', 'T4', 'T5'].map(tx) },
      mv_network: {
        nodes: [node('CP', 'source'), node('J1', 'pole'), node('t1', 'tap', 'T1'), node('J2', 'pole'), node('K', 'pole'), node('t2', 'tap', 'T2'), node('t2b', 'tap', 'T2b'), node('J3', 'pole'), node('t3', 'tap', 'T3'), node('J4', 'pole'), node('t4', 'tap', 'T4'), node('J5', 'pole'), node('t5', 'tap', 'T5'), node('stub', 'end')],
        branches: [branch('CP', 'J1'), branch('J1', 't1'), branch('J1', 'J2'), branch('J2', 'K'), branch('K', 't2'), branch('K', 't2b'), branch('J2', 'J3'), branch('J3', 't3'), branch('J3', 'J4'), branch('J4', 't4'), branch('J4', 'J5'), branch('J5', 't5'), branch('J5', 'stub')],
        feeders: [],
      },
    }));
    expect(g.boxes.map((b) => b.name)).toEqual(['T1', 'T2', 'T2b', 'T3', 'T4', 'T5']);
    expect(g.boxes.every((b) => b.onMv)).toBe(true);
    const main = g.boxes[0].top;
    expect(g.boxes.map((b) => b.top > main)).toEqual([false, true, true, false, false, false]);
    expect(g.joints).toHaveLength(1);
    const xs = g.boxes.map((b) => b.x);
    expect([...xs].sort((a, b) => a - b)).toEqual(xs);
  });

  it('draws the last transformer on the line last, whatever order the network lists them in', () => {
    const at = (n: NetNode, distance_m: number): NetNode => ({ ...n, distance_m });
    const g = layoutDiagram(design({
      transformers: { transformers: ['T1', 'T2'].map(tx) },
      mv_network: {
        nodes: [node('CP', 'source'), at(node('J1', 'pole'), 90), at(node('J2', 'pole'), 200), at(node('t2', 'tap', 'T2'), 206), at(node('t1', 'tap', 'T1'), 96)],
        branches: [branch('CP', 'J1'), branch('J1', 'J2'), branch('J2', 't2'), branch('J1', 't1')],
        feeders: [],
      },
    }));
    expect(g.boxes.map((b) => b.name)).toEqual(['T1', 'T2']);
  });

  it('still shows a transformer the MV line does not reach, without a line to it', () => {
    const g = layoutDiagram(design());
    expect(g.boxes.map((b) => [b.name, b.onMv])).toEqual([['TX1', false]]);
    expect(g.boxes[0].feeders.map((f) => [f.short, f.customers, f.passes])).toEqual([['F1', 1, false]]);
  });
});
