/**
 * Preferred locations: the starred points a person puts on the plan to say about where a park, a school, the mixed-use
 * centre or another use should go (SPEC 24). A star is a general position, not a shape: Plot puts the block on the best
 * land near it. Pure.
 */
import { centroid, pointInPolygon, polygon, type Pt } from '../geometry/index.ts';
import { BLOCK_USES, type BlockAsk, type BlockUse } from '../principles/blocks.ts';
import { cleanMark, type Marked } from './decisionMarks.ts';
import { BLOCK_LABELS, SHOP_USES, type BriefItem, type PlannedBlock } from './brief.ts';

export interface PlanPoint extends Marked { id: string; use: BlockUse; at: Pt; /** The person's own name for it. */ name?: string }

/** Uses that can be starred: all but land set aside for later. */
export const POINT_USES: readonly BlockUse[] = BLOCK_USES.filter((u) => u !== 'future' && u !== 'undecided');
export const pointLabel = (p: Pick<PlanPoint, 'use' | 'name'>): string => p.name || (p.use === 'mixed_use' ? 'Mixed-use centre' : BLOCK_LABELS[p.use]);

/** Shops and mixed use both make a centre, so a star for one is answered by the other. */
export const pointFamily = (u: BlockUse): string => (SHOP_USES.includes(u) ? 'shops' : u);

export function sanitisePoints(v: unknown): PlanPoint[] {
  return (Array.isArray(v) ? v : []).filter((p) => p && POINT_USES.includes(p.use) && Number.isFinite(p.at?.x) && Number.isFinite(p.at?.y))
    .map((p) => ({ id: String(p.id), use: p.use, at: { x: p.at.x, y: p.at.y }, ...(typeof p.name === 'string' && p.name.trim() ? { name: p.name.trim().slice(0, 60) } : {}), ...cleanMark(p) }));
}

type Kept = Pick<PlannedBlock, 'use' | 'ring' | 'item' | 'keep'>;
/** The stars still to be answered: one inside a block that stays where it is has its block already. */
export const openPoints = (points: readonly PlanPoint[], planned: readonly Kept[]): PlanPoint[] =>
  points.filter((p) => !planned.some((b) => b.keep && pointFamily(b.use) === pointFamily(p.use) && pointInPolygon(p.at, polygon([...b.ring]))));

/** The uses starred more often than the block list has blocks for: each needs one more. A centre is one line of the list, however many blocks face each other in it. */
export function pointsWithoutBlocks(points: readonly PlanPoint[], brief: readonly BriefItem[], planned: readonly Kept[]): BlockUse[] {
  const left = new Map<string, number>();
  for (const b of brief) {
    const stay = planned.filter((p) => p.keep && p.item === b.id).length, n = SHOP_USES.includes(b.use) ? Number(b.count > stay) : Math.max(0, b.count - stay);
    left.set(pointFamily(b.use), (left.get(pointFamily(b.use)) ?? 0) + n);
  }
  return openPoints(points, planned).flatMap((p) => { const f = pointFamily(p.use), n = left.get(f) ?? 0; left.set(f, n - 1); return n > 0 ? [] : [p.use]; });
}

/** Send blocks to the stars for their use, in the order of both lists, so the first park star takes the main park. A block the person gave a place of its own keeps it. */
export function toPoints(asks: readonly BlockAsk[], points: readonly PlanPoint[], planned: readonly Kept[]): BlockAsk[] {
  const out = [...asks], used = new Set<number>();
  for (const p of openPoints(points, planned)) {
    const fits = (exact: boolean) => out.findIndex((a, i) => !used.has(i) && !a.at && (exact ? a.use === p.use : pointFamily(a.use) === pointFamily(p.use)));
    const at = fits(true) >= 0 ? fits(true) : fits(false);
    if (at < 0) continue;
    // Blocks of one centre go to its star together.
    const mates = SHOP_USES.includes(out[at]!.use) ? out.flatMap((a, i) => (a.item === out[at]!.item && !a.at ? [i] : [])) : [at];
    for (const i of mates) { used.add(i); out[i] = { ...out[i]!, at: p.at }; }
  }
  return out;
}

/** How far the nearest block that answers each star stands from it (m): 0 where the star is in the block, null where there is none. */
export function pointResults(points: readonly PlanPoint[], planned: readonly Kept[]): Map<string, number | null> {
  const free = new Set(planned.map((_, i) => i));
  return new Map(points.map((p) => {
    let best: { i: number; d: number } | null = null;
    for (const i of free) {
      const b = planned[i]!;
      if (pointFamily(b.use) !== pointFamily(p.use)) continue;
      const c = centroid(b.ring), d = pointInPolygon(p.at, polygon([...b.ring])) ? 0 : Math.hypot(c.x - p.at.x, c.y - p.at.y);
      if (!best || d < best.d) best = { i, d };
    }
    if (best) free.delete(best.i);
    return [p.id, best?.d ?? null];
  }));
}
