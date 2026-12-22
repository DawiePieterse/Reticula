import { formatNumber } from '@angular/common';
import { FeederRow } from '../projects/feeder-bars';
import { MapFacts, PickKind } from '../projects/area-map';
import { branchFacts, loadFacts, nodeFacts } from '../projects/network-facts';
import { AnyGeometry } from '../projects/layout.api';
import { FEEDER_COLOURS } from '../projects/lv-network.api';
import { Position } from '../projects/geo';
import { Check, Design } from './design.api';

/*
  Reading a stored design for the screen: which element is which, and where it is. Nothing here is a calculation; the figures are
  the calc service's, picked out and put into words.
*/

const num = (v: number, digits = '1.0-0') => formatNumber(v, 'en-US', digits);
const line = (coordinates: Position[]): AnyGeometry => ({ type: 'LineString', coordinates });
const point = (coordinates: Position): AnyGeometry => ({ type: 'Point', coordinates });

/** R 2.90 m or R 850 k: a cost with rate uncertainty is not worth more digits than that. */
export function money(v: number, currency = 'ZAR'): string {
  const unit = currency === 'ZAR' ? 'R' : currency;
  return v >= 1e6 ? `${unit} ${num(v / 1e6, '1.2-2')} m` : v >= 1e3 ? `${unit} ${num(v / 1e3)} k` : `${unit} ${num(v)}`;
}

export const constructionName = (c: string): string => (c === 'underground' ? 'Underground' : 'Overhead');

/** One row per LV feeder, in network order, so its colour is the one on the map. */
export function feederRows(d: Design): FeederRow[] {
  const customers = countBy(d.lv.allocation.allocations.map((a) => a.feeder));
  return d.lv.network.feeders.map((f, i) => {
    const drops = d.lv.analysis.points.filter((p) => p.feeder === f.id);
    const sections = d.lv.analysis.branches.filter((b) => b.feeder === f.id);
    return {
      id: f.id,
      colour: FEEDER_COLOURS[i % FEEDER_COLOURS.length],
      customers: customers.get(f.id) ?? 0,
      dropPct: drops.length ? Math.max(...drops.map((p) => p.worst_pct)) : null,
      loadPct: sections.length ? Math.max(...sections.map((b) => b.utilisation_pct)) : null,
      passes: drops.every((p) => p.passes) && sections.every((b) => b.passes),
    };
  });
}

function countBy(ids: (string | null)[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const id of ids) if (id) m.set(id, (m.get(id) ?? 0) + 1);
  return m;
}

export const feederGeometry = (d: Design, feeder: string): AnyGeometry[] =>
  d.lv.network.branches.filter((b) => b.feeder === feeder).map((b) => line(b.coordinates));

/** Where the element of a check is on the ground, or null when it is not one place (the whole supply, a stringing section). */
export function checkGeometry(d: Design, c: Check): AnyGeometry[] | null {
  const mv = c.category.startsWith('mv_') || c.id.includes(':mv:');
  const net = mv ? d.mv_network : d.lv.network;
  const branch = net?.branches.find((b) => b.id === c.element);
  if (branch) return [line(branch.coordinates)];
  const node = net?.nodes.find((n) => n.id === c.element);
  if (node) return [point(node.coordinates)];
  if (c.category === 'not_inspected') {
    const elements = new Set(d.not_inspected.find((n) => n.candidate_id === c.element)?.elements ?? []);
    const found: AnyGeometry[] = [
      ...d.lv.network.nodes.filter((n) => elements.has(n.id)).map((n) => point(n.coordinates)),
      ...d.lv.network.branches.filter((b) => elements.has(b.id)).map((b) => line(b.coordinates)),
      ...(d.mv_network?.branches ?? []).filter((b) => elements.has(`MV:${b.id}`)).map((b) => line(b.coordinates)),
    ];
    return found.length ? found : null;
  }
  const customer = d.lv.allocation.allocations.find((a) => a.load_id === c.element);
  if (customer) return customer.location ? [point(customer.location), line([customer.location, customer.at])] : [point(customer.at)];
  const feeder = feederGeometry(d, c.element);
  return feeder.length ? feeder : null;
}

/** What each element of the design is, for the map to show when it is tapped. */
export function designFacts(d: Design): (kind: PickKind, id: string) => MapFacts | null {
  const { network, analysis, allocation } = d.lv;
  const nodes = new Map(network.nodes.map((n) => [n.id, n]));
  const branches = new Map(network.branches.map((b) => [b.id, b]));
  const loads = new Map(allocation.allocations.map((a) => [a.load_id, a]));
  const points = new Map(analysis.points.map((p) => [`${p.kind}:${p.id}`, p]));
  const loading = new Map(analysis.branches.map((b) => [b.id, b]));
  const poles = new Map((d.overhead?.poles ?? []).map((p) => [p.id, p]));
  const mvPoles = new Map((d.mv_overhead?.poles ?? []).map((p) => [`MVP:${p.id}`, p]));
  const limitPct = analysis.limit_pct;
  return (kind, id) => {
    switch (kind) {
      case 'lv-branch': {
        const b = branches.get(id);
        if (!b) return null;
        const r = loading.get(id);
        const ends = [b.from_node, b.to_node].map((e) => points.get(`node:${e}`)?.worst_pct).filter((x) => x !== undefined);
        return branchFacts({ feeder: b.feeder, link: b.kind === 'link', conductor: r?.conductor, lengthM: b.length_m, ratingA: r?.rating_a, loadingPct: r?.utilisation_pct, farDropPct: ends.length ? Math.max(...ends) : undefined, limitPct, passes: r?.passes });
      }
      case 'lv-node': {
        const tx = d.transformers.transformers.find((t) => t.id === id);
        if (tx) {
          return {
            title: tx.label ?? tx.id, failed: !tx.passes,
            facts: [['Type', tx.mounting === 'minisub' ? 'Mini-sub' : 'Pole-mounted'], ['Rating', `${num(tx.rating_kva)} kVA`], ['Demand', `${num(tx.demand_kva, '1.0-1')} kVA (${num(tx.loading_pct)} %)`], ['Spare', `${num(tx.spare_kva)} kVA`], ['Customers', String(tx.loads)]],
          };
        }
        const n = nodes.get(id);
        const servicePole = id.split(':SP');
        if (!n) return servicePole.length === 2 ? { title: `Service pole for erf ${loads.get(servicePole[0])?.label ?? '?'}`, facts: [] } : null;
        const p = points.get(`node:${id}`);
        const facts = nodeFacts({ name: n.label ? `${n.kind === 'pole' ? 'Pole ' : ''}${n.label}` : 'Junction', feeder: n.feeder, distanceM: n.distance_m, dropPct: p?.worst_pct, limitPct, faultA: p?.fault_a, passes: p?.passes });
        const pole = poles.get(id);
        if (pole) facts.facts.push(['Pole', poleText(pole)]);
        return facts;
      }
      case 'load': {
        const l = loads.get(id);
        const p = points.get(`connection:${id}`);
        return l ? loadFacts({ label: l.label, feeder: l.feeder, phase: l.phase, box: l.box, kva: l.kva, serviceM: l.service_m, dropPct: p?.worst_pct, limitPct, passes: p?.passes }) : null;
      }
      case 'network': {
        const pole = mvPoles.get(id);
        if (pole) return { title: `MV pole ${pole.label ?? pole.id}`, facts: [['Pole', poleText(pole)]], failed: !pole.passes };
        const b = d.mv?.branches.find((x) => `MV:${x.id}` === id);
        if (b) {
          return {
            title: `MV section ${b.id}`, failed: !b.passes,
            facts: [['Conductor', b.conductor], ['Length', `${num(b.length_m)} m`], ['Current', `${num(b.current_a, '1.0-1')} A of ${num(b.rating_a)} A`], ['Voltage drop', `${num(b.drop_pct, '1.2-2')} %`]],
          };
        }
        const s = d.bulk.supply;
        return d.mv_network?.nodes.some((n) => `MV:${n.id}` === id && n.kind === 'source')
          ? { title: 'Connection point', failed: s ? !s.passes : undefined, facts: s ? [['Required', `${num(s.required_kva)} kVA`], ['Available', s.capacity_kva === null ? 'not given' : `${num(s.capacity_kva)} kVA`]] : [] }
          : null;
      }
      default: return null;
    }
  };
}

const poleText = (p: { height_m: number; pole_class: string | null; stays: number }) =>
  [`${num(p.height_m, '1.0-1')} m`, p.pole_class && `class ${p.pole_class}`, p.stays ? `${p.stays} stay${p.stays === 1 ? '' : 's'}` : null].filter(Boolean).join(', ');
