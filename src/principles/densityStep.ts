/**
 * The housing mix stepped down from a neighbourhood's centre: denser homes near it, the largest lots farthest away, with
 * the shares of the whole site unchanged. Land falls into bands by the walk to the centre. Each band takes part of its
 * mix in order of density and the rest from the site's even mix. Pure functions.
 */
import type { Pt } from '../geometry/index.ts';
import { distanceTo, distancesFrom, snapToGraph, type Graph } from './network.ts';

/** The walk from any place to the nearest of the centres along the network, from where it meets the street (m). */
export function walkField(graph: Graph, centres: readonly Pt[]): (p: Pt) => number {
  const from = centres.map((c) => snapToGraph(graph, c)).filter((o) => o !== null).map((o) => ({ o, d: distancesFrom(graph, o) }));
  return (p) => { const s = snapToGraph(graph, p); return s ? Math.min(Infinity, ...from.map(({ o, d }) => distanceTo(graph, d, s, o) - s.offset)) : Infinity; };
}
export const walkToNearest = (graph: Graph, centres: readonly Pt[], places: readonly Pt[]): number[] => places.map(walkField(graph, centres));

export interface BandType { id: string; /** Share of homes. */ share: number; /** Street front a home takes (m). */ front: number }

/** Rounds of matching land to homes: more homes stand on a hectare of a denser band. A search setting. */
const ROUNDS = 12;

/**
 * Shares of homes for each band, nearest first. `areas`: the land in each. `step`: 0 spreads the mix evenly, 1 sorts it
 * completely. The homes of all bands together keep the shares given.
 */
export function stepMix(types: readonly BandType[], areas: readonly number[], step: number): Record<string, number>[] {
  const sum = types.reduce((s, t) => s + t.share, 0), dense = [...types].filter((t) => t.share > 0).sort((a, b) => a.front - b.front), land = areas.reduce((s, a) => s + a, 0);
  const even = Object.fromEntries(types.map((t) => [t.id, sum > 0 ? t.share / sum : 0]));
  if (!(sum > 0) || !(land > 0)) return areas.map(() => ({ ...even }));
  let homes = areas.map((a) => a / land), out = areas.map(() => ({ ...even }));
  for (let k = 0; k < ROUNDS; k++) {
    let from = 0;
    out = homes.map((h) => {
      const to = from + h, mix = Object.fromEntries(types.map((t) => [t.id, (1 - step) * even[t.id]!]));
      let at = 0;
      for (const t of dense) { const next = at + even[t.id]!; mix[t.id]! += h > 0 ? (step * Math.max(0, Math.min(to, next) - Math.max(from, at))) / h : 0; at = next; }
      from = to;
      return mix;
    });
    const n = areas.map((a, i) => a / types.reduce((s, t) => s + out[i]![t.id]! * t.front, 0)), all = n.reduce((s, x) => s + x, 0);
    homes = n.map((x) => x / all);
  }
  return out;
}

/**
 * The same with a last band beside existing houses, which takes the largest homes of the mix first. The other bands step
 * down as usual with what is left, so the whole site still keeps its shares.
 */
export function stepMixBeside(types: readonly BandType[], areas: readonly number[], beside: number, step: number): Record<string, number>[] {
  const [rest, by] = stepMix(types, [areas.reduce((s, a) => s + a, 0), beside], 1);
  return [...stepMix(types.map((t) => ({ ...t, share: rest![t.id]! })), areas, step), by!];
}
