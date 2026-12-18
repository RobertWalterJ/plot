/**
 * Principle metrics (SPEC section 9). Distances are walking distances over the
 * pedestrian network. Radii are the user's or the preset's choice.
 * Pure functions.
 */
import type { Pt } from '../geometry/index.ts';
import { distanceTo, distancesFrom, intersections, snapToGraph, type Graph } from './network.ts';

export interface UnitPoint { at: Pt; units: number }

/** Walking distance from one origin to each point (Infinity where the network cannot reach). */
export function walkDistances(graph: Graph, from: Pt, to: readonly Pt[]): number[] {
  const o = snapToGraph(graph, from);
  if (!o) return to.map(() => Infinity);
  const dist = distancesFrom(graph, o);
  return to.map((p) => {
    const s = snapToGraph(graph, p);
    return s ? distanceTo(graph, dist, s, o) : Infinity;
  });
}

/** Units within each walking radius of a station (e.g. 500 m and 800 m). */
export function walkshed(graph: Graph, station: Pt, points: readonly UnitPoint[], radii: readonly number[]) {
  const d = walkDistances(graph, station, points.map((p) => p.at));
  const total = points.reduce((s, p) => s + p.units, 0);
  return radii.map((r) => {
    const units = points.reduce((s, p, i) => s + (d[i]! <= r ? p.units : 0), 0);
    return { radius: r, units, share: total ? units / total : 0 };
  });
}

/** Junctions of three or more ways per square kilometre. */
export const intersectionDensity = (graph: Graph, areaM2: number) => (areaM2 > 0 ? intersections(graph) / (areaM2 / 1e6) : 0);

/**
 * Route directness: mean of walking distance over straight-line distance from
 * each origin to a destination. 1 is perfectly direct; grids run about 1.3.
 */
export function directness(graph: Graph, destination: Pt, origins: readonly Pt[]): number {
  const d = walkDistances(graph, destination, origins);
  const ratios = origins
    .map((o, i) => ({ walk: d[i]!, line: Math.hypot(o.x - destination.x, o.y - destination.y) }))
    .filter((r) => Number.isFinite(r.walk) && r.line > 1e-6)
    .map((r) => r.walk / r.line);
  return ratios.length ? ratios.reduce((s, r) => s + r, 0) / ratios.length : NaN;
}

/** Share of points within a walking distance of the nearest of several targets (e.g. lots within 400 m of a park). */
export function shareWithin(graph: Graph, points: readonly Pt[], targets: readonly Pt[], radius: number): number {
  if (!points.length) return 0;
  const best = points.map(() => Infinity);
  for (const t of targets) walkDistances(graph, t, points).forEach((d, i) => { if (d < best[i]!) best[i] = d; });
  return best.filter((d) => d <= radius).length / points.length;
}
