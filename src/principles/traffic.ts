/**
 * Traffic on the proposed streets (SPEC 4.4, 6.1): an estimate of the vehicles a day each street carries, from the
 * homes on it and the access points they leave by, set against the volume a ruleset gives for the street's class.
 *
 * Nobody knows which way each driver will turn, so two cases are run and each stretch of street keeps the larger: every
 * home uses its nearest access point, and every home uses the nearest one on the highest class of road outside. Both
 * take the shortest route, so the figure is the larger of two cases and not the most a street could carry. Traffic passing through the site from outside is not counted: that needs a traffic study.
 *
 * Pure function. The trips a home makes and the volume limits are arguments, from rulesets.
 */
import type { Pt } from '../geometry/index.ts';
import { buildGraph, distancesFrom, snapToGraph, type Graph, type NetLine } from './network.ts';
import type { AccessPoint } from './curvilinear.ts';
import { roadRank } from './mainStreets.ts';

export interface TrafficInput {
  streets: readonly NetLine[];
  /** Homes, where they stand: each joins the nearest street. */
  homes: readonly { at: Pt; units: number; /** Trips a day, where the place is not homes at the given rate. */ trips?: number }[];
  access: readonly AccessPoint[];
  /** Vehicle trips a day per home, both directions. */
  tripsPerHome: number;
}

export interface TrafficEstimate {
  /** Vehicles a day on the busiest stretch of each street, both directions. */
  streets: { id: string; volume: number }[];
  /** Vehicles a day at each access point when it takes the most, both directions. */
  access: { id: string; volume: number }[];
  /** Homes with no way out to any access point: their trips are in no figure above. */
  cutOff: number;
}

/** The network with the vehicles a day on every edge of it, for reading a street stretch by stretch. */
export interface TrafficOnNetwork extends TrafficEstimate { graph: Graph; edges: Float64Array; /** The edge each joined access point stands on. */ at: { id: string; edge: number; t: number }[] }

/** An access point this far from every street is not joined to the network (m): a drawing tolerance. */
const JOINED = 1;

/** The access points traffic is sent to in each case: all of them, and those on the highest class of road. */
function cases(points: readonly AccessPoint[]): AccessPoint[][] {
  const open = points.filter((p) => p.movement !== 'future-connection');
  const top = Math.max(...open.map((p) => roadRank(p.externalClass)));
  const best = open.filter((p) => roadRank(p.externalClass) === top);
  return best.length < open.length ? [open, best] : [open];
}

/** Trips on every edge, and at every exit, with each home taking the shortest route to the nearest of the exits. */
function assign(g: Graph, homes: readonly { edge: number; t: number; trips: number }[], exits: readonly Float64Array[]): { edges: Float64Array; exits: number[] } {
  const edges = new Float64Array(g.edges.length), out = exits.map(() => 0);
  const at = exits.map(() => new Float64Array(g.nodes.length));
  for (const h of homes) {
    const e = g.edges[h.edge]!;
    let best = { d: Infinity, exit: -1, node: e.a };
    exits.forEach((dist, exit) => {
      for (const [node, d] of [[e.a, dist[e.a]! + e.len * h.t], [e.b, dist[e.b]! + e.len * (1 - h.t)]] as const) if (d < best.d - 1e-9) best = { d, exit, node };
    });
    if (best.exit < 0) continue;
    edges[h.edge]! += h.trips;
    out[best.exit]! += h.trips;
    at[best.exit]![best.node]! += h.trips;
  }
  // Everything at a place moves on along its shortest way out, farthest place first, so each place is dealt with once.
  const edgeAt = new Map<number, number[]>();
  g.edges.forEach((e, i) => { for (const n of [e.a, e.b]) edgeAt.set(n, [...(edgeAt.get(n) ?? []), i]); });
  exits.forEach((dist, x) => {
    const order = [...dist.keys()].filter((n) => Number.isFinite(dist[n]!)).sort((p, q) => dist[q]! - dist[p]!);
    for (const n of order) {
      const load = at[x]![n]!;
      if (!load) continue;
      const via = (edgeAt.get(n) ?? []).find((i) => {
        const e = g.edges[i]!, m = e.a === n ? e.b : e.a;
        return dist[m]! < dist[n]! && Math.abs(dist[m]! + e.len - dist[n]!) < 1e-6;
      });
      // No way on: the access point is on one of the edges here.
      if (via === undefined) continue;
      const e = g.edges[via]!;
      edges[via]! += load;
      at[x]![e.a === n ? e.b : e.a]! += load;
    }
  });
  return { edges, exits: out };
}

export function estimateTraffic(input: TrafficInput): TrafficEstimate {
  const { streets, access, cutOff } = trafficOnNetwork(input);
  return { streets, access, cutOff };
}

export function trafficOnNetwork(input: TrafficInput): TrafficOnNetwork {
  const g = buildGraph(input.streets);
  const joined = input.access.filter((p) => p.movement !== 'future-connection').flatMap((p) => {
    const snap = snapToGraph(g, p.at);
    return snap && snap.offset <= JOINED ? [{ p, snap, dist: distancesFrom(g, snap) }] : [];
  });
  if (!joined.length) return { streets: [], access: [], cutOff: input.homes.reduce((s, h) => s + h.units, 0), graph: g, edges: new Float64Array(g.edges.length), at: [] };
  const homes = input.homes.flatMap((h) => {
    const s = snapToGraph(g, h.at);
    const trips = h.trips ?? h.units * input.tripsPerHome;
    return s && trips > 0 ? [{ edge: s.edge, t: s.t, units: h.units, trips }] : [];
  });
  const cutOff = homes.filter((h) => joined.every((j) => !Number.isFinite(j.dist[g.edges[h.edge]!.a]!))).reduce((s, h) => s + h.units, 0);
  const street = new Map(input.streets.map((s) => [s.id, 0])), gate = joined.map(() => 0), most = new Float64Array(g.edges.length);
  for (const use of cases(joined.map((j) => j.p))) {
    const on = joined.map((_, i) => i).filter((i) => use.includes(joined[i]!.p));
    const r = assign(g, homes, on.map((i) => joined[i]!.dist));
    g.edges.forEach((e, i) => { street.set(e.line, Math.max(street.get(e.line) ?? 0, r.edges[i]!)); most[i] = Math.max(most[i]!, r.edges[i]!); });
    on.forEach((i, k) => { gate[i] = Math.max(gate[i]!, r.exits[k]!); });
  }
  return { streets: [...street].map(([id, volume]) => ({ id, volume })), access: joined.map(({ p }, i) => ({ id: p.id ?? String(i + 1), volume: gate[i]! })), cutOff, graph: g, edges: most, at: joined.map(({ p, snap }, i) => ({ id: p.id ?? String(i + 1), edge: snap.edge, t: snap.t })) };
}
