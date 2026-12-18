/**
 * Transit-oriented development gradient (SPEC section 9). Each block's
 * housing mix moves from a core mix (near the station) to an edge mix (far
 * from it) by walking distance over the pedestrian network, never straight
 * line. Blocks within the core distance can be marked for apartment massing.
 *
 * Distances and mixes are design inputs, normally from a pattern preset.
 * Pure function.
 */
import { centroid, type Polygon, type Pt } from '../geometry/index.ts';
import { distanceTo, distancesFrom, snapToGraph, type Graph } from './network.ts';

export type Mix = Record<string, number>;

export interface TodParams {
  station: Pt;
  /** Walking distance within which the core mix applies in full (m). */
  coreDistance: number;
  /** Walking distance beyond which the edge mix applies in full (m). */
  edgeDistance: number;
  coreMix: Mix;
  edgeMix: Mix;
  /** Blocks whose walk is within this distance become apartment blocks (m). Omit for none. */
  apartmentDistance?: number;
}

export interface BlockGradient {
  block: number;
  /** Walking distance from the station to the block's nearest network point (m). */
  distance: number;
  /** 0 at the core, 1 at the edge. */
  t: number;
  mix: Mix;
  apartment: boolean;
}

/** Shares between the two mixes, normalised to sum to 1. */
export function blendMix(core: Mix, edge: Mix, t: number): Mix {
  const k = Math.min(1, Math.max(0, t));
  const keys = [...new Set([...Object.keys(core), ...Object.keys(edge)])];
  const raw = Object.fromEntries(keys.map((key) => [key, (core[key] ?? 0) * (1 - k) + (edge[key] ?? 0) * k]));
  const sum = Object.values(raw).reduce((s, v) => s + v, 0);
  return sum > 0 ? Object.fromEntries(Object.entries(raw).map(([key, v]) => [key, v / sum])) : raw;
}

/** Where a distance falls between core and edge, 0 to 1. */
export function gradientT(distance: number, coreDistance: number, edgeDistance: number): number {
  if (!Number.isFinite(distance)) return 1;
  if (edgeDistance <= coreDistance) return distance <= coreDistance ? 0 : 1;
  return Math.min(1, Math.max(0, (distance - coreDistance) / (edgeDistance - coreDistance)));
}

/** The gradient for each block. Blocks the network cannot reach take the edge mix. */
export function todGradient(blocks: readonly Polygon[], graph: Graph, p: TodParams): BlockGradient[] {
  const origin = snapToGraph(graph, p.station);
  const dist = origin ? distancesFrom(graph, origin) : null;
  return blocks.map((b, i) => {
    const s = snapToGraph(graph, centroid(b.outer));
    // The block is entered from its nearest street, so measure to that point, not to the centroid.
    const d = origin && dist && s ? distanceTo(graph, dist, s, origin) - s.offset : Infinity;
    const t = gradientT(d, p.coreDistance, p.edgeDistance);
    return { block: i, distance: d, t, mix: blendMix(p.coreMix, p.edgeMix, t), apartment: p.apartmentDistance !== undefined && d <= p.apartmentDistance };
  });
}
