/**
 * Neighbourhood centres (docs/proposals/neighbourhood-structure.md). A centre is a real place on the plan that the
 * neighbourhood is arranged around: its shops or mixed use, or its main park where it has no shops. Where the plan has
 * neither there is no centre. Also how far a place walks, and how direct the walks are. Pure functions. Every setting
 * comes from rulesets/plot-design-defaults/neighbourhood.json.
 */
import data from '../../rulesets/plot-design-defaults/neighbourhood.json' with { type: 'json' };
import { centroid, polygonArea, type Polygon, type Pt } from '../geometry/index.ts';
import { loadRuleset, resolve } from '../rules/index.ts';
import { distancesFrom, distanceTo, snapToGraph, type Graph, type Snap } from './network.ts';

const RULES = loadRuleset(data);
export const neighbourhoodRule = (id: string) => resolve(RULES, `design.neighbourhood.${id}`);
const val = (id: string) => neighbourhoodRule(id).value;

export interface CentrePlace { at: Pt; kind: 'mixed_use' | 'commercial' | 'park'; /** The pieces of land that make it, shops first. */ polygons: Polygon[] }

/** Shops, or shops and a park, nearer than this are one centre (m). A drawing tolerance. */
const TOGETHER = 150;
const apart = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);

/** The centres a plan has: each group of shops blocks, or the largest park where there are none. */
export function centrePlaces(blocks: readonly { use?: string; polygon: Polygon }[], parkMin: number): CentrePlace[] {
  const size = (p: Polygon) => polygonArea(p), mid = (p: Polygon) => centroid(p.outer), out: CentrePlace[] = [];
  const parks = blocks.filter((b) => b.use === 'park' && size(b.polygon) >= parkMin).map((b) => b.polygon).sort((a, b) => size(b) - size(a));
  const kinds = ['mixed_use', 'commercial'] as const;
  for (const kind of kinds) for (const b of blocks.filter((x) => x.use === kind).sort((x, y) => size(y.polygon) - size(x.polygon))) {
    const by = out.find((o) => o.polygons.some((p) => apart(mid(p), mid(b.polygon)) < TOGETHER));
    if (by) by.polygons.push(b.polygon); else out.push({ at: mid(b.polygon), kind, polygons: [b.polygon] });
  }
  for (const c of out) c.at = weighted(c.polygons.map((p) => ({ at: mid(p), w: size(p) })));
  if (!out.length && parks.length) out.push({ at: mid(parks[0]!), kind: 'park', polygons: [parks[0]!] });
  return out;
}
const weighted = (ps: readonly { at: Pt; w: number }[]): Pt => { const w = ps.reduce((s, p) => s + p.w, 0); return { x: ps.reduce((s, p) => s + p.at.x * p.w, 0) / w, y: ps.reduce((s, p) => s + p.at.y * p.w, 0) / w }; };

/** Walking distance from a place to every home, with the homes joined to the network once. */
function reachFrom(graph: Graph, snaps: readonly (Snap | null)[]) {
  return (p: Pt): number[] => {
    const o = snapToGraph(graph, p);
    if (!o) return snaps.map(() => Infinity);
    const d = distancesFrom(graph, o);
    return snaps.map((s) => (s ? distanceTo(graph, d, s, o) : Infinity));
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
