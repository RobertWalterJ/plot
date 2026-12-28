/**
 * Where the land of a plan goes (SPEC 6.21): every part of the site in one class, so developable land with no lots or
 * use yet is seen as that. It is measured from what is on the plan, not from how near a street is: land beside a street
 * that takes no lot is still unresolved.
 */
import { totalArea, type Polygon } from '../geometry/index.ts';
import { PENDING } from '../generators/lots/index.ts';
import type { FabricResult } from './subdivide.ts';

export interface LandAccount {
  lots: number;
  /** Blocks for a use on the block list, but for the ones below. */
  blocks: number;
  /** Blocks held for a later phase, or with no use chosen yet. */
  later: number;
  /** Parks, ponds and open space asked for or placed for the neighbourhood. */
  open: number;
  /** Land a person or a hazard keeps open. */
  kept: number;
  /** Public walkways and rear lanes between the lots. */
  ways: number;
  /** Developable land with no lots and no use. */
  unresolved: number;
  /** The part of that Plot suggests for a small park, parkette or walkway. It is not one until the person says so. */
  suggested: number;
  /** Leftover street land still being worked on. */
  pending: number;
}

const LATER: readonly string[] = ['future', 'undecided'], OPEN: readonly string[] = ['park', 'conservation', 'landscape', 'stormwater'];

export function landAccount(fabric: Pick<FabricResult, 'lots' | 'remnants'> & Partial<Pick<FabricResult, 'walkways' | 'lanes'>>): LandAccount {
  const out: LandAccount = { lots: totalArea(fabric.lots.map((l) => l.polygon)), blocks: 0, later: 0, open: 0, kept: 0, ways: totalArea([...(fabric.walkways ?? []), ...(fabric.lanes ?? [])].flatMap((w) => w.polygon)), unresolved: 0, suggested: 0, pending: 0 };
  const into = (k: Exclude<keyof LandAccount, 'lots' | 'ways'>, p: Polygon) => { out[k] += totalArea([p]); };
  for (const r of fabric.remnants) {
    if (r.kept) into('kept', r.polygon);
    else if (r.reason === PENDING) into('pending', r.polygon);
    else if (!r.use) { into('unresolved', r.polygon); if (r.could) into('suggested', r.polygon); }
    else if (r.planned) into(LATER.includes(r.use) ? 'later' : OPEN.includes(r.use) ? 'open' : 'blocks', r.polygon);
    // Open space with no block behind it: land reserved by hand or by the style.
    else into('open', r.polygon);
  }
  return out;
}
