import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, map } from 'rxjs';
import { Position } from './geo';
import { FeatureCollection, GeoJsonLineString, GeoJsonPoint } from './layout.api';

export type LvNodeKind = 'source' | 'pole' | 'junction' | 'joint' | 'end';

export interface LvNode {
  id: string;
  kind: LvNodeKind;
  coordinates: Position;
  /** TX1, MS1 or P1 at a marked site. */
  label: string | null;
  candidateId: string | null;
  feeder: string | null;
  /** Along the network from the source; null outside a radial part fed by one source. */
  distanceM: number | null;
}

export interface LvBranch {
  id: string;
  /** route: part of a marked LV route. link: from a source to the nearest point on its route. */
  kind: 'route' | 'link';
  fromNode: string;
  toNode: string;
  coordinates: Position[];
  lengthM: number;
  candidateId: string | null;
  feeder: string | null;
}

export interface LvFeeder {
  id: string;
  source: string;
  branches: number;
  lengthM: number;
  ends: number;
  farthestM: number;
}

export interface LvIssue {
  severity: 'error' | 'warning';
  code: string;
  message: string;
  count: number;
  samples: string[];
  at: Position[];
}

export interface LvSummary {
  routes: number;
  sources: number;
  sourcesConnected: number;
  poles: number;
  polesPlaced: number;
  feeders: number;
  nodes: number;
  branches: number;
  routeLengthM: number;
  unfedLengthM: number;
}

export type LvPhase = 'R' | 'W' | 'B' | 'RWB';

/** One building's service connection (plan 2.2). */
export interface LvConnection {
  loadPointId: string;
  buildingId: string;
  /** Erf number, when the building is on a stand. */
  label: string | null;
  kind: 'residential' | 'special';
  kva: number;
  branch: string;
  node: string | null;
  offsetM: number;
  serviceM: number;
  /** Service distribution box on a pole, e.g. P3-1; null for three-phase loads. */
  box: string | null;
  feeder: string | null;
  distanceM: number | null;
  phase: LvPhase | null;
  /** From the building to where the service meets the network. */
  service: Position[];
}

export interface LvBox {
  id: string;
  pole: string;
  feeder: string | null;
  phase: 'R' | 'W' | 'B' | null;
  loads: number;
  kva: number;
  distanceM: number | null;
}

export interface LvPhaseLoad { customers: number; kva: number; boxes: number }

export interface LvFeederPhases {
  feeder: string;
  phases: Record<'R' | 'W' | 'B', LvPhaseLoad>;
  threePhase: number;
  /** Largest difference between a phase's kVA and the mean of the three, as a percentage of the mean. */
  unbalancePct: number;
}

export interface LvLoadSummary {
  loads: number;
  allocated: number;
  unallocated: number;
  unestimated: number;
  onFeeders: number;
  threePhase: number;
  boxes: number;
  allocatedKva: number;
  longestServiceM: number;
}

export interface LvLoads {
  clause: string;
  summary: LvLoadSummary;
  feeders: LvFeederPhases[];
  boxes: LvBox[];
  connections: LvConnection[];
}

export interface TracedValue {
  value: number;
  unit: string;
  formulaId: string;
  formula: string;
  clause: string;
  rulesHash: string;
  inputs: { name: string; value: number | string | boolean; unit: string; source: string }[];
}

export interface LvPointResult {
  /** A network node id, or the load point id at a service connection. */
  id: string;
  kind: 'node' | 'connection';
  feeder: string | null;
  distanceM: number;
  dropPct: Record<'R' | 'W' | 'B', number>;
  worstPct: number;
  faultA: number;
  passes: boolean;
}

export interface LvBranchResult {
  id: string;
  feeder: string | null;
  conductor: string;
  ratingA: number;
  currentA: Record<'R' | 'W' | 'B', number>;
  utilisationPct: number;
  passes: boolean;
}

export interface LvFeederResult {
  feeder: string;
  maxDropPct: number;
  maxDropAt: string;
  maxUtilisationPct: number;
  maxUtilisationBranch: string;
  minFaultA: number;
  minFaultAt: string;
  passes: boolean;
}

/** Voltage drop, thermal loading and fault level (plan 2.4). */
export interface LvAnalysis {
  rulesRef: string;
  rulesHash: string;
  clause: string;
  limitPct: number;
  phaseVoltageV: number;
  confidencePct: number;
  points: LvPointResult[];
  branches: LvBranchResult[];
  feeders: LvFeederResult[];
  issues: LvIssue[];
  worstDrop: TracedValue | null;
  worstCurrent: TracedValue | null;
  lowestFault: TracedValue | null;
  /** Inputs that are placeholders, in words. */
  placeholders: string[];
}

export interface LvNetwork {
  id: string;
  rulesRef: string;
  rulesHash: string;
  /** Where the joining tolerances come from. */
  clause: string;
  builtAt: string;
  /** Why the network no longer matches the marked routes and sites, or null. */
  stale: string | null;
  summary: LvSummary;
  feeders: LvFeeder[];
  issues: LvIssue[];
  nodes: LvNode[];
  branches: LvBranch[];
  /** How loads are connected and phased; null when the rules file has no service settings. */
  loads: LvLoads | null;
  /** Voltage drop, loading and fault level; null when the rules file has no design settings. */
  analysis?: LvAnalysis | null;
}

/**
 * The links from sources to their routes, which carry every feeder of the source, summed up like a feeder; null when the
 * network has none.
 */
export function sourceLinkResult(a: LvAnalysis): LvFeederResult | null {
  const pts = a.points.filter((p) => p.feeder === null);
  const brs = a.branches.filter((b) => b.feeder === null);
  if (!pts.length && !brs.length) return null;
  const d = pts.reduce<LvPointResult | null>((m, p) => (!m || p.worstPct > m.worstPct ? p : m), null);
  const f = pts.reduce<LvPointResult | null>((m, p) => (!m || p.faultA < m.faultA ? p : m), null);
  const u = brs.reduce<LvBranchResult | null>((m, b) => (!m || b.utilisationPct > m.utilisationPct ? b : m), null);
  return {
    feeder: 'Source links', maxDropPct: d?.worstPct ?? 0, maxDropAt: d?.id ?? '', maxUtilisationPct: u?.utilisationPct ?? 0,
    maxUtilisationBranch: u?.id ?? '', minFaultA: f?.faultA ?? 0, minFaultAt: f?.id ?? '',
    passes: pts.every((p) => p.passes) && brs.every((b) => b.passes),
  };
}

/**
 * Feeder colours, in feeder order: neighbours in the list stay apart for colour-blind readers, and red is left to MV and failures.
 * The map also names each feeder; branches nothing feeds are grey.
 */
export const FEEDER_COLOURS = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2'];
export const UNFED_COLOUR = '#8c959f';

/** Red, white and blue phases; white is drawn dark grey so it shows on a light map. Three-phase is purple. */
export const PHASE_COLOURS: Record<LvPhase, string> = { R: '#cf222e', W: '#57606a', B: '#0969da', RWB: '#8250df' };
export const PHASE_NAMES: Record<'R' | 'W' | 'B', string> = { R: 'Red', W: 'White', B: 'Blue' };

/** Voltage drop against the limit: under 80 % of it, up to it, over it. */
export type DropBand = 'ok' | 'near' | 'over';
export const DROP_COLOURS: Record<DropBand, string> = { ok: '#1a7f37', near: '#bf8700', over: '#cf222e' };

/** A value as a share of its limit, for colouring a line: darker as the limit nears, amber in the last fifth, red past it. */
export const SHARE_SCALE: { upTo: number; colour: string; label: string }[] = [
  { upTo: 0.25, colour: '#8fc7ee', label: 'under 25 %' },
  { upTo: 0.5, colour: '#4a97d6', label: '25 to 50 %' },
  { upTo: 0.8, colour: '#1c5fa3', label: '50 to 80 %' },
  { upTo: 1, colour: '#e08a00', label: '80 to 100 %' },
  { upTo: Infinity, colour: '#cf222e', label: 'over the limit' },
];
export const shareColour = (value: number | null | undefined, limit: number): string =>
  value === null || value === undefined ? UNFED_COLOUR : SHARE_SCALE.find((s) => value / limit <= s.upTo)!.colour;

export interface LvBranchProps {
  kind: LvBranch['kind'];
  feeder: string | null;
  colour: string;
  lengthM: number;
  overloaded: boolean;
  /** Voltage drop at its far end, and loading, on the share scale. */
  dropShare: string;
  loadShare: string;
}
export interface LvNodeProps { kind: LvNodeKind; label: string | null; feeder: string | null; band: DropBand | null; dropColour: string | null; dropShare: string }
export interface LvIssueProps { severity: LvIssue['severity']; code: string; message: string }
export interface LvServiceProps {
  phase: LvPhase | null;
  /** By phase. */
  colour: string;
  feederColour: string;
  dropShare: string;
  box: string | null;
  label: string | null;
}

/** The network as map layers. */
export interface LvLayers {
  branches: FeatureCollection<LvBranchProps, GeoJsonLineString>;
  nodes: FeatureCollection<LvNodeProps, GeoJsonPoint>;
  issues: FeatureCollection<LvIssueProps, GeoJsonPoint>;
  /** Service connections, coloured by phase, and a dot at each building. */
  services: FeatureCollection<LvServiceProps, GeoJsonLineString>;
  loads: FeatureCollection<LvServiceProps, GeoJsonPoint>;
}

export function lvLayers(net: LvNetwork): LvLayers {
  const order = new Map(net.feeders.map((f, i) => [f.id, i]));
  const connections = net.loads?.connections ?? [];
  const analysis = net.analysis ?? null;
  const overloaded = new Set((analysis?.branches ?? []).filter((b) => !b.passes).map((b) => b.id));
  const nodeDrop = new Map((analysis?.points ?? []).filter((p) => p.kind === 'node').map((p) => [p.id, p.worstPct]));
  const limit = analysis?.limitPct ?? 1;
  const loading = new Map((analysis?.branches ?? []).map((b) => [b.id, b.utilisationPct]));
  const pointDrop = new Map((analysis?.points ?? []).filter((p) => p.kind === 'connection').map((p) => [p.id, p.worstPct]));
  const farDrop = (b: LvBranch) => farther(nodeDrop.get(b.fromNode), nodeDrop.get(b.toNode));
  const dropOf = (id: string): { band: DropBand | null; dropColour: string | null } => {
    const pct = nodeDrop.get(id);
    if (pct === undefined || !analysis) return { band: null, dropColour: null };
    const band: DropBand = pct > analysis.limitPct ? 'over' : pct > 0.8 * analysis.limitPct ? 'near' : 'ok';
    return { band, dropColour: DROP_COLOURS[band] };
  };
  const colour = (feeder: string | null) => (feeder !== null && order.has(feeder) ? FEEDER_COLOURS[order.get(feeder)! % FEEDER_COLOURS.length] : UNFED_COLOUR);
  const service = (c: LvConnection): LvServiceProps => ({
    phase: c.phase, colour: c.phase ? PHASE_COLOURS[c.phase] : UNFED_COLOUR, box: c.box, label: c.label,
    feederColour: colour(c.feeder), dropShare: shareColour(pointDrop.get(c.loadPointId), limit),
  });
  return {
    branches: {
      type: 'FeatureCollection',
      features: net.branches.map((b) => ({
        type: 'Feature', id: b.id, geometry: { type: 'LineString', coordinates: b.coordinates },
        properties: { kind: b.kind, feeder: b.feeder, colour: colour(b.feeder), lengthM: b.lengthM, overloaded: overloaded.has(b.id),
          dropShare: shareColour(farDrop(b), limit), loadShare: shareColour(loading.get(b.id), 100) },
      })),
    },
    nodes: {
      type: 'FeatureCollection',
      features: net.nodes.map((n) => ({
        type: 'Feature', id: n.id, geometry: { type: 'Point', coordinates: n.coordinates },
        properties: { kind: n.kind, label: n.label, feeder: n.feeder, ...dropOf(n.id), dropShare: shareColour(nodeDrop.get(n.id), limit) },
      })),
    },
    issues: {
      type: 'FeatureCollection',
      features: net.issues.flatMap((i) => i.at.map((at, k) => ({
        type: 'Feature' as const, id: `${i.code}-${k}`, geometry: { type: 'Point' as const, coordinates: at },
        properties: { severity: i.severity, code: i.code, message: i.message },
      }))),
    },
    services: {
      type: 'FeatureCollection',
      features: connections.map((c) => ({
        type: 'Feature', id: c.loadPointId, geometry: { type: 'LineString', coordinates: c.service }, properties: service(c),
      })),
    },
    loads: {
      type: 'FeatureCollection',
      features: connections.map((c) => ({
        type: 'Feature', id: c.loadPointId, geometry: { type: 'Point', coordinates: c.service[0] }, properties: service(c),
      })),
    },
  };
}

/** The drop at the end of a branch farther from its source: the larger of its two ends. */
export const farther = (a: number | undefined, b: number | undefined): number | undefined =>
  a === undefined ? b : b === undefined ? a : Math.max(a, b);

/** A conductor or cable from the project's rules file (plan 2.3). */
export interface Conductor {
  code: string;
  description: string;
  kind: 'overhead' | 'underground';
  material: 'cu' | 'al' | null;
  sizeMm2: number | null;
  cores: number | null;
  uses: ('feeder' | 'service')[];
  /** DC resistance at 20 °C. */
  rOhmPerKm: number;
  /** AC resistance at rAcTempC, where the source gives it. */
  rAcOhmPerKm: number | null;
  rAcTempC: number | null;
  xOhmPerKm: number;
  ratingA: number;
  /** Rating by installation: ground, pipe, air. */
  ratingsA: Partial<Record<'ground' | 'pipe' | 'air', number>>;
  faultK: number | null;
  /** Short-circuit withstand for 1 s. */
  oneSecondKa: number | null;
  /** Fields whose values are placeholders, not yet from the governing standard. */
  placeholder: string[];
  clause: string;
  ratingClause: string;
  index: string;
}

export interface ConductorLibrary {
  rulesRef: string;
  rulesHash: string;
  conductors: Conductor[];
}

@Injectable({ providedIn: 'root' })
export class LvNetworkApi {
  private readonly http = inject(HttpClient);

  get(projectId: string): Observable<LvNetwork | null> {
    return this.http.get<{ network: LvNetwork | null }>(`/api/projects/${projectId}/lv-network`).pipe(map((r) => r.network));
  }

  conductors(projectId: string): Observable<ConductorLibrary> {
    return this.http.get<ConductorLibrary>(`/api/projects/${projectId}/conductors`);
  }

  /** Builds the network again from the LV routes and sites marked now. */
  build(projectId: string): Observable<LvNetwork> {
    return this.http.post<LvNetwork>(`/api/projects/${projectId}/lv-network`, null);
  }
}
