/**
 * Where the land of a plan goes (SPEC 6.21): every part of the site in one class, so developable land with no lots or
 * use yet is seen as that. It is measured from what is on the plan, not from how near a street is: land beside a street
 * that takes no lot is still unresolved.
 */
import { labelPoint, polygon, polygonArea, type Polygon, type Pt } from '../geometry/index.ts';
import { landCheck, type LandCheck, type LandFaultKind, type LandPiece } from '../geometry/landCheck.ts';
import type { RoadResult } from '../generators/roads/index.ts';
import { areasByClass, landHoldings, type Holding, type LandPlan, type OtherBlock } from '../principles/landHoldings.ts';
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
  /** Blocks with apartment buildings. */
  apartments: number;
  /** Streets, where the plan's streets are given. */
  streets: number;
  /** Conveyed land and the like that the survey takes out of every block. */
  survey: number;
  /** What the streets cut off, too small for a block. */
  offcuts: number;
}

type Laid = Pick<FabricResult, 'lots' | 'remnants'> & Partial<Pick<FabricResult, 'walkways' | 'lanes' | 'openSpace' | 'massings'>>;
type Roads = Pick<RoadResult, 'row' | 'remnants' | 'excluded'>;
/** The blocks of a project that no lots are cut from. */
export const otherBlocks = (doc: Doc): OtherBlock[] => blockJobsOf(doc).filter((b) => b.program !== 'lot_fabric').map(({ id, name, program, polygon }) => ({ id, name, program, polygon }));
/** Everything that holds land on the plan of a project, once each. */
export const landPlanOf = (doc: Doc, roads: Roads, f: Laid): LandPlan => ({ ...f, roads, others: otherBlocks(doc) });

/** The land in each class. With the streets and the project's other blocks (`landPlanOf`), the classes add up to the site. */
export function landAccount(plan: LandPlan): LandAccount {
  const all = landHoldings(plan), { lanes, walkways, ...a } = areasByClass(all);
  return { ...a, ways: lanes + walkways, suggested: all.reduce((s, h) => s + (h.class === 'unresolved' && h.from === 'remnants' && plan.remnants[h.at]!.could ? polygonArea(h.polygon) : 0), 0) };
}

/** A strip narrower than this is not listed by itself (m): plans give a distance to the centimetre, so it cannot be drawn or measured on one. It is still an error, and is still counted. */
const LISTED = 0.01;
export interface PlanFault { kind: LandFaultKind; title: string; area: number; at: Pt; ring: Pt[] }
export interface PlanFaults { /** Errors a person can see and act on. */ faults: PlanFault[]; /** Real errors too thin to draw: how many, and their area in all (m2). */ thin: { count: number; area: number }; rounding: LandCheck['rounding'] }
const LANDS: Record<string, string> = { landscape: 'Landscape land', conservation: 'Land kept open', walkway: 'Walkway' };
/** Every piece of land on the plan by its name, and by what sort it is: a planned block is a sort of its own. */
export function landOf(doc: Doc, roads: Roads, f: Laid): LandPiece[] {
  const plan = landPlanOf(doc, roads, f), name: Record<Holding['from'], (at: number) => string> = {
    lots: (i) => `Lot ${f.lots[i]!.number}`, apartments: (i) => `Apartments ${f.massings![i]!.id}`, lanes: () => 'Rear lane', walkways: () => 'Walkway', openSpace: () => 'Open space',
    row: () => 'Street', offcuts: () => 'Sliver beside a street', excluded: () => 'Land left out by the survey', others: (i) => plan.others![i]!.name,
    remnants: (i) => { const use = f.remnants[i]!.use; return use ? BLOCK_LABELS[use as BlockUse] ?? LANDS[use] ?? use : 'Undecided land'; },
  };
  return landHoldings(plan).map((h) => ({ name: name[h.from](h.at), polygon: h.polygon, sort: (h.from === 'remnants' && (f.remnants[h.at]!.planned ?? h.use)) || h.class }));
}
/** Where to look. An outline that is not a shape may have no corner that can be read. */
const placeOf = (p: Polygon): Pick<PlanFault, 'at' | 'ring'> => { const ring = p.outer.filter((q) => Number.isFinite(q?.x) && Number.isFinite(q?.y)); return { at: ring.length ? labelPoint({ outer: ring, holes: ring.length === p.outer.length ? p.holes : [] }) : { x: 0, y: 0 }, ring }; };
/**
 * Whether the land of a plan is all there, once (SPEC 26.14). Read from the plan on show, so it holds for one just laid out,
 * one put together from two, one edited by hand and one opened from a file. It mends nothing: what is wrong is named for the person.
 */
export function faultsOnPlan(doc: Doc, roads: Roads, f: Laid): PlanFaults {
  const pieces = landOf(doc, roads, f), c = landCheck([polygon([...doc.boundary])], pieces), shown = (x: LandCheck['faults'][number]) => x.kind === 'broken' || x.width >= LISTED, seen = c.faults.filter(shown), thin = c.faults.filter((x) => !shown(x));
  const title = (x: LandCheck['faults'][number]) => { const n = x.of.map((i) => pieces[i]!.name); return x.kind === 'overlap' ? `${n[0]} and ${n[1]} overlap` : x.kind === 'outside' ? `${n.join(' and ')}: outside the site` : x.kind === 'broken' ? `${n[0] ?? 'The site'}: its outline is not a shape` : x.kind === 'crossed' ? `${n[0] ?? 'The site'}: its outline crosses itself` : 'Land left out of the plan'; };
  return { faults: seen.map((x) => ({ kind: x.kind, title: title(x), area: x.area, ...placeOf(x.polygon) })), thin: { count: thin.length, area: thin.reduce((s, x) => s + x.area, 0) }, rounding: c.rounding };
}
