/**
 * Where the land of a plan goes (SPEC 6.21): every part of the site in one class, so developable land with no lots or
 * use yet is seen as that. It is measured from what is on the plan, not from how near a street is: land beside a street
 * that takes no lot is still unresolved.
 */
import { labelPoint, polygon, totalArea, type Polygon, type Pt } from '../geometry/index.ts';
import { landCheck, type LandCheck, type LandFaultKind, type LandPiece } from '../geometry/landCheck.ts';
import type { RoadResult } from '../generators/roads/index.ts';
import { PENDING } from '../generators/lots/index.ts';
import { BLOCK_LABELS } from './brief.ts';
import type { BlockUse } from '../principles/blocks.ts';
import type { Doc } from './docmodel.ts';
import { blockJobsOf, type FabricResult } from './subdivide.ts';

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

/** A strip narrower than this is not listed by itself (m): plans give a distance to the centimetre, so it cannot be drawn or measured on one. It is still an error, and is still counted. */
const LISTED = 0.01;
export interface PlanFault { kind: LandFaultKind; title: string; area: number; at: Pt; ring: Pt[] }
export interface PlanFaults { /** Errors a person can see and act on. */ faults: PlanFault[]; /** Real errors too thin to draw: how many, and their area in all (m2). */ thin: { count: number; area: number }; rounding: LandCheck['rounding'] }
const LANDS: Record<string, string> = { landscape: 'Landscape land', conservation: 'Land kept open', walkway: 'Walkway' };
/** Every piece of land on the plan by its name: what the schedule adds up. */
export function landOf(doc: Doc, roads: Pick<RoadResult, 'row' | 'remnants' | 'excluded'>, f: Pick<FabricResult, 'lots' | 'remnants' | 'lanes' | 'walkways' | 'openSpace' | 'massings'>): LandPiece[] {
  const as = (name: string) => (polygon: Polygon): LandPiece => ({ name, polygon });
  return [
    ...f.lots.map((l) => ({ name: `Lot ${l.number}`, polygon: l.polygon })), ...f.massings.map((m) => ({ name: `Apartments ${m.id}`, polygon: m.polygon })),
    ...f.remnants.map((r) => ({ name: r.use ? BLOCK_LABELS[r.use as BlockUse] ?? LANDS[r.use] ?? r.use : 'Undecided land', polygon: r.polygon })),
    ...f.lanes.flatMap((l) => l.polygon.map(as('Rear lane'))), ...f.walkways.flatMap((w) => w.polygon.map(as('Walkway'))), ...f.openSpace.map(as('Open space')),
    ...roads.row.map(as('Street')), ...roads.remnants.map(as('Sliver beside a street')), ...roads.excluded.map(as('Land left out by the survey')),
    ...blockJobsOf(doc).filter((b) => b.program !== 'lot_fabric').map((b) => ({ name: b.name, polygon: b.polygon })),
  ];
}
/**
 * Whether the land of a plan is all there, once (SPEC 26.14). Read from the plan on show, so it holds for one just laid out,
 * one put together from two, one edited by hand and one opened from a file. It mends nothing: what is wrong is named for the person.
 */
export function faultsOnPlan(doc: Doc, roads: Parameters<typeof landOf>[1], f: Parameters<typeof landOf>[2]): PlanFaults {
  const pieces = landOf(doc, roads, f), c = landCheck([polygon([...doc.boundary])], pieces), seen = c.faults.filter((x) => x.width >= LISTED), thin = c.faults.filter((x) => x.width < LISTED);
  const title = (x: LandCheck['faults'][number]) => { const n = x.of.map((i) => pieces[i]!.name); return x.kind === 'overlap' ? `${n[0]} and ${n[1]} overlap` : x.kind === 'outside' ? `${n.join(' and ')}: outside the site` : x.kind === 'crossed' ? `${n[0]}: its outline crosses itself` : 'Land left out of the plan'; };
  return { faults: seen.map((x) => ({ kind: x.kind, title: title(x), area: x.area, at: labelPoint(x.polygon), ring: x.polygon.outer })), thin: { count: thin.length, area: thin.reduce((s, x) => s + x.area, 0) }, rounding: c.rounding };
}
