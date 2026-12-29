/**
 * A block for one use shaped with the street block it is in (SPEC 26.11). Where the person has settled what a block is for
 * and where it goes, and not its exact outline, its edges can follow the streets and the rows of lots beside it. Three ways:
 * it fills the street block; it takes in the strips beside it that are too thin for a row; or rows of lots stand on some of
 * the streets and it has the rest. The last uses the same outlines as a new development block (blockComposition.ts).
 *
 * Land is not given to a block to be rid of it: each is a proposal with its area now and then, and none is made unasked.
 * Pure functions.
 */
import { centroid, despike, difference, intersection, offset, pointInPolygon, polygon, polygonArea, totalArea, union, type Polygon } from '../geometry/index.ts';
import { developmentPlans, type CompositionInput } from './blockComposition.ts';

export interface FitWay { kind: 'whole' | 'strips' | 'rows'; land: Polygon; /** Streets that keep a row of lots, of how many. */ kept: number; sides: number }
export interface BlockFitInput extends Omit<CompositionInput, 'land'> {
  own: Polygon;
  /** Land in the street block with something else on it that stays: other blocks, land kept open. */
  shut: readonly Polygon[];
}
export const BLOCK_FIT = {
  /** Two outlines that differ by less than this are one (m2), and a gap this wide is a matter of drawing and not of land (m). Drawing tolerances. */
  same: 1, hair: 0.05,
  /** The least of its present land a block keeps and is still where it was: a design setting, not a standard. */
  place: 0.5,
} as const;

/** The land a block could stand on: its street block, less what else stays there, in the one piece that holds its middle. */
export function envelopeOf(q: Pick<BlockFitInput, 'block' | 'own' | 'shut'>): Polygon | null {
  const free = q.shut.length ? difference([q.block], [...q.shut]) : [q.block];
  return [...free].sort((a, b) => totalArea(intersection([b], [q.own])) - totalArea(intersection([a], [q.own])))[0] ?? null;
}

/** Outlines for the block, each holding the middle of it as it is and lying in its street block. */
export function blockFits(q: BlockFitInput): FitWay[] {
  const room = envelopeOf(q), out: FitWay[] = []; if (!room) return out;
  const mid = centroid(q.own.outer), own = intersection([q.own], [room]);
  const add = (w: FitWay) => {
    const land = { outer: despike(w.land).outer, holes: [] }, size = polygonArea(land);
    if (w.land.holes.length || !pointInPolygon(mid, land) || Math.abs(size - totalArea(intersection([land], own))) + Math.abs(totalArea(own) - totalArea(intersection([land], own))) < BLOCK_FIT.same) return;
    if (!out.some((o) => Math.abs(polygonArea(o.land) - size) < BLOCK_FIT.same && totalArea(intersection([o.land], [land])) > size - BLOCK_FIT.same)) out.push({ ...w, land });
  };
  const plans = developmentPlans({ ...q, land: [room], near: q.own }), sides = plans[0]?.sides ?? 0;
  add({ kind: 'whole', land: room, kept: 0, sides });
  // What is beside it and thinner than the shallowest row holds no lot, so it is the block's or nobody's.
  const half = q.depth.least / 2, free = difference([room], own), thin = free.flatMap((p) => difference([p], offset(offset([p], -half), half + BLOCK_FIT.hair))), near = offset(own, q.depth.least);
  const taken = union(thin).filter((p) => polygonArea(p) >= BLOCK_FIT.hair && totalArea(difference([p], near)) < BLOCK_FIT.same && totalArea(intersection([p], offset(own, BLOCK_FIT.hair))) > 0);
  if (taken.length) for (const land of intersection(offset(offset(union([...own, ...taken]), BLOCK_FIT.hair), -BLOCK_FIT.hair), [room]).filter((p) => pointInPolygon(mid, p))) add({ kind: 'strips', land, kept: 0, sides });
  for (const p of plans) if (p.kept) add({ kind: 'rows', land: p.land, kept: p.kept, sides: p.sides });
  return out;
}

/** How much of the land a block has stays in it with another outline (share), and how far its middle moves (m). */
export const staysPut = (had: Polygon, land: Polygon) => { const a = centroid(had.outer), b = centroid(land.outer); return { share: totalArea(intersection([had], [land])) / (polygonArea(had) || 1), moves: Math.hypot(a.x - b.x, a.y - b.y) }; };
/** The share of its street block that a block fills. */
export const fills = (q: Pick<BlockFitInput, 'block' | 'own' | 'shut'>): number => { const room = envelopeOf(q); return room ? Math.min(1, totalArea(intersection([room], [q.own])) / (polygonArea(room) || 1)) : 0; };
export const ringOf = (r: Polygon['outer']): Polygon => polygon([...r]);
