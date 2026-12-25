/**
 * Neighbourhood centres (docs/proposals/neighbourhood-structure.md): where they go, how many homes walk to them, and
 * which have shops. The shops people support decide how many centres have them; the share of homes near a centre is a
 * result, held against a goal. Pure functions. Every setting comes from rulesets/plot-design-defaults/neighbourhood.json.
 */
import data from '../../rulesets/plot-design-defaults/neighbourhood.json' with { type: 'json' };
import type { Pt } from '../geometry/index.ts';
import { loadRuleset, resolve } from '../rules/index.ts';
import type { UnitPoint } from './metrics.ts';
import { distancesFrom, distanceTo, snapToGraph, type Graph, type Snap } from './network.ts';

const RULES = loadRuleset(data);
export const neighbourhoodRule = (id: string) => resolve(RULES, `design.neighbourhood.${id}`);
const val = (id: string) => neighbourhoodRule(id).value;

/** Spacing of the places tried along the streets (m), and rounds of moving them. Search settings, not standards. */
const SPOT = 40, ROUNDS = 6;

export interface CentreSpot { at: Pt; /** On a main street, where people already pass. */ busy: boolean }
export interface CentresInput {
  graph: Graph;
  homes: readonly UnitPoint[];
  /** The streets a centre may stand on. */
  streets: readonly { points: readonly Pt[]; busy: boolean }[];
  /** Centres that stay where they are: shops already placed, with their floor, or the person's own list. */
  fixed?: readonly { at: Pt; floor?: number }[];
  /** Whether to propose more beside the fixed ones. */
  propose: boolean;
  /** Propose exactly this many more, however few homes they bring: the person asked for one. */
  add?: number;
  /** Everyday shop floor the homes support (m2), the least one shop needs, the least for a centre with shops, and what the main centre keeps before another gets any. */
  shops: { room: number; store: number; least: number; main: number };
  /** Centres with shops, where the person sets it. */
  shopCentres?: number | null;
  /** Goal, 0 to 1. */
  goal?: number;
}
export interface Centre {
  at: Pt; busy: boolean;
  /** Stands at shops already placed as a block. */
  block: boolean;
  /** Homes within the walk. */
  homes: number;
  /** Shop floor (m2); 0 for a local square with no shops. */
  floor: number;
}
export interface CentresResult {
  centres: Centre[];
  /** Share of homes within the walk of any centre, and of one with shops. */
  share: number; shopShare: number;
  /** Share within the same distance in a straight line: what more direct streets could reach at most. */
  straight: number;
  goal: number; walk: number;
  /** Shop floor in the centres is more than the homes support. */
  over: boolean;
}

/** Places along the streets, junctions first: a main street's own places are kept where two are close. */
function spotsOn(streets: CentresInput['streets']): CentreSpot[] {
  const out: CentreSpot[] = [], add = (at: Pt, busy: boolean) => { if (!out.some((q) => Math.hypot(q.at.x - at.x, q.at.y - at.y) < SPOT * 0.9)) out.push({ at, busy }); };
  for (const s of [...streets].sort((a, b) => Number(b.busy) - Number(a.busy))) {
    for (let i = 0; i + 1 < s.points.length; i++) {
      const a = s.points[i]!, b = s.points[i + 1]!, l = Math.hypot(b.x - a.x, b.y - a.y), n = Math.max(1, Math.ceil(l / SPOT));
      for (let k = 0; k <= n; k++) add({ x: a.x + ((b.x - a.x) * k) / n, y: a.y + ((b.y - a.y) * k) / n }, s.busy);
    }
  }
  return out;
}

/** Walking distance from a place to every home, with the homes joined to the network once. */
function reachFrom(graph: Graph, snaps: readonly (Snap | null)[]) {
  return (p: Pt): number[] => {
    const o = snapToGraph(graph, p);
    if (!o) return snaps.map(() => Infinity);
    const d = distancesFrom(graph, o);
    return snaps.map((s) => (s ? distanceTo(graph, d, s, o) : Infinity));
  };
}

export function findCentres(q: CentresInput): CentresResult {
  const walk = val('walk'), goal = q.goal ?? val('share') / 100, gain = val('gain') / 100, prefer = val('busy') / 100;
  const units = q.homes.map((h) => h.units), total = units.reduce((s, u) => s + u, 0);
  const empty: CentresResult = { centres: [], share: 0, shopShare: 0, straight: 0, goal, walk, over: false };
  if (!total || !q.graph.edges.length) return empty;
  const from = reachFrom(q.graph, q.homes.map((h) => snapToGraph(q.graph, h.at))), near = (p: Pt) => from(p).map((d) => d <= walk);
  const sum = (sets: readonly (readonly boolean[])[]) => units.reduce((s, u, i) => s + (sets.some((c) => c[i]) ? u : 0), 0) / total;
  const busyAt = (p: Pt) => q.streets.some((s) => s.busy && s.points.some((a, i) => { const b = s.points[i + 1]; if (!b) return false; const l = (b.x - a.x) ** 2 + (b.y - a.y) ** 2 || 1, t = Math.max(0, Math.min(1, ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / l)); return Math.hypot(a.x + (b.x - a.x) * t - p.x, a.y + (b.y - a.y) * t - p.y) < SPOT; }));
  const fixed = (q.fixed ?? []).map((f) => ({ at: f.at, busy: busyAt(f.at), floor: f.floor, near: near(f.at) }));

  let picked: { at: Pt; busy: boolean; near: boolean[] }[] = [];
  if (q.propose) {
    const spots = spotsOn(q.streets).map((s) => ({ ...s, near: near(s.at) }));
    // The first centre weighs passing trade against homes; the rest are for the homes near them.
    const worth = (set: typeof picked) => sum([...fixed, ...set].map((c) => c.near)) + (!fixed.length && set.some((c) => c.busy) ? prefer : 0);
    let now = sum(fixed.map((c) => c.near));
    while (spots.length && (q.add ? picked.length < q.add : now < goal)) {
      const base = picked;
      let next = [...base, spots.reduce((a, b) => (worth([...base, b]) > worth([...base, a]) ? b : a))];
      // Each in turn moves to the best place given the others, until none does.
      for (let r = 0, moved = true; r < ROUNDS && moved; r++) {
        moved = false;
        next.forEach((_, i) => {
          const rest = next.filter((__, k) => k !== i);
          let best = next[i]!, w = worth(next);
          for (const s of spots) { const v = worth([...rest, s]); if (v > w + 1e-9) { best = s; w = v; } }
          if (best !== next[i]) { next = next.map((c, k) => (k === i ? best : c)); moved = true; }
        });
      }
      const share = sum([...fixed, ...next].map((c) => c.near));
      // The first is worth having whatever it reaches; a further one has to bring enough homes with it.
      if (!q.add && fixed.length + base.length > 0 && share - now < gain) break;
      picked = next;
      now = share;
    }
  }

  const all: (Centre & { near: boolean[] })[] = [
    ...fixed.map((f) => ({ ...f, block: f.floor !== undefined, homes: sum([f.near]) * total, floor: f.floor ?? 0 })),
    ...picked.map((p) => ({ ...p, block: false, homes: sum([p.near]) * total, floor: 0 })),
  ];
  const { room, store, least, main } = q.shops, given = all.some((c) => c.floor > 0), order = [...all].sort((a, b) => b.floor - a.floor || Number(b.busy) - Number(a.busy) || b.homes - a.homes);
  if (q.shopCentres !== null && q.shopCentres !== undefined) {
    // The person's number: the floor supported is shared among them, and each has at least one shop.
    const own = order.slice(0, q.shopCentres), walkers = own.reduce((s, c) => s + c.homes, 0) || 1;
    order.forEach((c) => { c.floor = own.includes(c) ? Math.max(c.floor, store, (room * c.homes) / walkers) : c.floor; });
  } else if (!given && room >= least && order.length) {
    // The main centre keeps a full cluster of shops before another gets any.
    let left = room;
    for (const c of order.slice(1)) { const f = (room * c.homes) / total; if (f >= least && left - f >= main) { c.floor = f; left -= f; } }
    order[0]!.floor = left;
  }
  // Judged by Plot's own share, so the person's goal never makes a large site count as a small one.
  // Homes one walk reaches, too few for a centre with shops, are part of a neighbourhood and not one of their own.
  if (!q.add && !fixed.length && !order.some((c) => c.floor > 0) && all.length === 1 && sum([all[0]!.near]) >= val('share') / 100) return empty;
  const line = units.reduce((s, u, i) => s + (all.some((c) => Math.hypot(c.at.x - q.homes[i]!.at.x, c.at.y - q.homes[i]!.at.y) <= walk) ? u : 0), 0) / total;
  return {
    centres: order.map(({ at, busy, block, homes, floor }) => ({ at, busy, block, homes: Math.round(homes), floor: Math.round(floor) })),
    share: sum(all.map((c) => c.near)), shopShare: sum(all.filter((c) => c.floor > 0).map((c) => c.near)), straight: line, goal, walk,
    over: order.reduce((s, c) => s + c.floor, 0) > Math.max(room, 0) * 1.02,
  };
}

/** The parts of the network within a walk of a place: the walking area drawn on the plan. */
export function walkArea(graph: Graph, from: Pt, walk: number): [Pt, Pt][] {
  const o = snapToGraph(graph, from);
  if (!o) return [];
  const d = distancesFrom(graph, o), out: [Pt, Pt][] = [], at = (a: Pt, b: Pt, t: number): Pt => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
  graph.edges.forEach((e, i) => {
    const a = graph.nodes[e.a]!, b = graph.nodes[e.b]!, da = d[e.a]!, db = d[e.b]!;
    if (i === o.edge) { out.push([at(a, b, Math.max(0, o.t - walk / e.len)), at(a, b, Math.min(1, o.t + walk / e.len))]); return; }
    const fa = Math.max(0, Math.min(1, (walk - da) / e.len)), fb = Math.max(0, Math.min(1, (walk - db) / e.len));
    if (fa + fb >= 1) out.push([a, b]);
    else { if (fa > 0) out.push([a, at(a, b, fa)]); if (fb > 0) out.push([at(a, b, 1 - fb), b]); }
  });
  return out;
}

/** Every trip between a spread of homes a short walk apart: how much longer the walk is than the straight line. */
export function detours(graph: Graph, points: readonly Pt[]): { typical: number; over: number; limit: number; trips: number } | null {
  const least = val('trip.min'), most = val('trip.max'), limit = val('detour'), snaps = points.map((p) => snapToGraph(graph, p)), from = reachFrom(graph, snaps);
  // An even spread of starts keeps the answer the same each time.
  const starts = Math.min(points.length, DETOUR_STARTS), ratios: number[] = [];
  for (let k = 0; k < starts; k++) {
    const a = points[Math.floor((k * points.length) / starts)]!, d = from(a);
    points.forEach((b, i) => { const l = Math.hypot(a.x - b.x, a.y - b.y); if (l >= least && l <= most && Number.isFinite(d[i]!)) ratios.push(d[i]! / l); });
  }
  if (!ratios.length) return null;
  ratios.sort((a, b) => a - b);
  return { typical: ratios[Math.floor(ratios.length / 2)]!, over: ratios.filter((r) => r > limit).length / ratios.length, limit, trips: ratios.length };
}
const DETOUR_STARTS = 60;
