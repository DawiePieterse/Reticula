import { formatNumber } from '@angular/common';
import { MapFacts, PickKind } from './area-map';
import { BuildingProps, FeatureCollection, AnyGeometry } from './layout.api';
import { LvNetwork, PHASE_NAMES } from './lv-network.api';

const num = (v: number, digits = '1.0-0') => formatNumber(v, 'en-US', digits);
export const phaseName = (p: string | null): string => (p === 'RWB' ? 'All three' : p ? PHASE_NAMES[p as 'R' | 'W' | 'B'] : 'None');

export interface BranchFacts { feeder: string | null; link: boolean; conductor?: string; lengthM: number; ratingA?: number; loadingPct?: number; farDropPct?: number; limitPct?: number; passes?: boolean }
export interface NodeFacts { name: string; feeder: string | null; distanceM: number | null; dropPct?: number; limitPct?: number; faultA?: number; passes?: boolean }
export interface LoadFacts { label: string | null; feeder: string | null; phase: string | null; box: string | null; kva: number; serviceM: number; dropPct?: number; limitPct?: number; passes?: boolean }

export function branchFacts(b: BranchFacts): MapFacts {
  const facts: MapFacts['facts'] = [];
  if (b.conductor) facts.push(['Conductor', b.conductor]);
  facts.push(['Length', `${num(b.lengthM)} m`]);
  if (b.loadingPct !== undefined) facts.push(['Loading', `${num(b.loadingPct)} % of ${num(b.ratingA ?? 0)} A`]);
  if (b.farDropPct !== undefined) facts.push(['Voltage drop at far end', `${num(b.farDropPct, '1.2-2')} % of ${num(b.limitPct ?? 0, '1.0-1')} %`]);
  return { title: b.link ? 'Source link' : b.feeder ? `Feeder ${b.feeder}` : 'Section with no supply', facts, failed: b.passes === false };
}

export function nodeFacts(n: NodeFacts): MapFacts {
  const facts: MapFacts['facts'] = [];
  if (n.feeder) facts.push(['Feeder', n.feeder]);
  if (n.distanceM !== null) facts.push(['From the source', `${num(n.distanceM)} m`]);
  if (n.dropPct !== undefined) facts.push(['Voltage drop', `${num(n.dropPct, '1.2-2')} % of ${num(n.limitPct ?? 0, '1.0-1')} %`]);
  if (n.faultA !== undefined) facts.push(['Fault current', `${num(n.faultA)} A`]);
  return { title: n.name, facts, failed: n.passes === false };
}

export function loadFacts(l: LoadFacts): MapFacts {
  const facts: MapFacts['facts'] = [['Demand', `${num(l.kva, '1.0-2')} kVA`], ['Phase', phaseName(l.phase)]];
  if (l.feeder) facts.push(['Feeder', l.feeder]);
  if (l.box) facts.push(['Service box', l.box]);
  facts.push(['Service length', `${num(l.serviceM)} m`]);
  if (l.dropPct !== undefined) facts.push(['Voltage drop at the customer', `${num(l.dropPct, '1.2-2')} % of ${num(l.limitPct ?? 0, '1.0-1')} %`]);
  return { title: l.label ? `Erf ${l.label}` : 'Customer', facts, failed: l.passes === false };
}

export function buildingFacts(buildings: FeatureCollection<BuildingProps, AnyGeometry> | null, id: string): MapFacts | null {
  const p = buildings?.features.find((b) => b.id === id)?.properties;
  if (!p) return null;
  const status = { predicted: 'Not yet inspected', confirmed: 'Confirmed', notpresent: 'Not present', new: 'Added on site' }[p.status];
  return { title: p.erf ? `Erf ${p.erf}` : 'Building', facts: [['Type', p.effectiveType], ['Field check', status]] };
}

/** What each element of the LV network model is, for the map to show when it is tapped. */
export function networkFacts(n: LvNetwork): (kind: PickKind, id: string) => MapFacts | null {
  const nodes = new Map(n.nodes.map((x) => [x.id, x]));
  const branches = new Map(n.branches.map((x) => [x.id, x]));
  const loads = new Map((n.loads?.connections ?? []).map((x) => [x.loadPointId, x]));
  const points = new Map((n.analysis?.points ?? []).map((x) => [`${x.kind}:${x.id}`, x]));
  const loading = new Map((n.analysis?.branches ?? []).map((x) => [x.id, x]));
  const limitPct = n.analysis?.limitPct;
  return (kind, id) => {
    if (kind === 'lv-branch') {
      const b = branches.get(id);
      if (!b) return null;
      const r = loading.get(id);
      const ends = [b.fromNode, b.toNode].map((e) => points.get(`node:${e}`)?.worstPct).filter((x) => x !== undefined);
      return branchFacts({ feeder: b.feeder, link: b.kind === 'link', conductor: r?.conductor, lengthM: b.lengthM, ratingA: r?.ratingA, loadingPct: r?.utilisationPct, farDropPct: ends.length ? Math.max(...ends) : undefined, limitPct, passes: r?.passes });
    }
    if (kind === 'lv-node') {
      const x = nodes.get(id);
      if (!x) return null;
      const p = points.get(`node:${id}`);
      return nodeFacts({ name: x.label ?? { source: 'Source', pole: 'Pole', junction: 'Junction', joint: 'Joint', end: 'End of line' }[x.kind], feeder: x.feeder, distanceM: x.distanceM, dropPct: p?.worstPct, limitPct, faultA: p?.faultA, passes: p?.passes });
    }
    if (kind === 'load') {
      const l = loads.get(id);
      const p = points.get(`connection:${id}`);
      return l ? loadFacts({ label: l.label, feeder: l.feeder, phase: l.phase, box: l.box, kva: l.kva, serviceM: l.serviceM, dropPct: p?.worstPct, limitPct, passes: p?.passes }) : null;
    }
    return null;
  };
}
