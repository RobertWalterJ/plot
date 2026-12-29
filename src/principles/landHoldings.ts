/**
 * Who holds each piece of a plan's land: the one list that the land check, the statistics, every land use schedule and the
 * yield's land budget read (SPEC 6.21, 26.14). Each piece is in it once, in one class. Where a plan is sound its pieces make up
 * the site exactly; whether they do is for `landCheck` to say, on the shapes.
 *
 * Only land that shuts other land out is here. What lies over it is a layer, not a holding, and is never added to it: building
 * envelopes and apartment floors, driveways, the parking inside a block, easements and keep-clear land, housing mix areas,
 * the land of a layout the person chose, phases, sidewalks and planting.
 */
import { PENDING } from '../generators/lots/index.ts';
import { polygonArea, type Polygon } from '../geometry/index.ts';

export type LandClass =
  | 'lots' /** A block that holds apartment buildings. */ | 'apartments' /** A block for another use. */ | 'blocks'
  /** Held for later, or its use not decided. */ | 'later' /** Parks, ponds and open space. */ | 'open' /** Kept open by a person or a hazard. */ | 'kept'
  | 'streets' | 'lanes' | 'walkways' /** Conveyed land, limit areas and through-ways on the survey, out of every block. */ | 'survey'
  /** No lots and no use. */ | 'unresolved' /** The same, still being worked on. */ | 'pending' /** What streets cut off, too small for a block. */ | 'offcuts';

export interface Holding {
  class: LandClass; polygon: Polygon;
  /** The list of the plan it is in, and its place there. */
  from: 'lots' | 'apartments' | 'remnants' | 'lanes' | 'walkways' | 'openSpace' | 'row' | 'offcuts' | 'excluded' | 'others'; at: number;
  use?: string;
}

/** A block of the project that is not divided into lots: parking, open space, a pond, or one with no program yet. */
export interface OtherBlock { id: string; name: string; program?: string | undefined; polygon: Polygon }
export interface LandPlan {
  lots: readonly { polygon: Polygon }[];
  remnants: readonly { polygon: Polygon; reason?: string; use?: string | undefined; planned?: string | undefined; kept?: unknown; could?: string }[];
  lanes?: readonly { polygon: readonly Polygon[] }[] | undefined;
  walkways?: readonly { polygon: readonly Polygon[] }[] | undefined;
  openSpace?: readonly Polygon[] | undefined;
  /** Apartment buildings, each with its block. A block with two is held once. Without a block they are a drawing only. */
  massings?: readonly { polygon?: Polygon; blockId?: string }[] | undefined;
  roads?: { row: readonly Polygon[]; remnants?: readonly Polygon[]; excluded?: readonly Polygon[] } | undefined;
  others?: readonly OtherBlock[] | undefined;
}

const LATER: readonly string[] = ['future', 'undecided'], OPEN: readonly string[] = ['park', 'conservation', 'landscape', 'stormwater'];
/** The class of a block by its program. One with none has no use yet, like any other undecided land. */
const PROGRAM: Record<string, LandClass> = { open_space: 'open', swm_facility: 'open', landscape: 'open', apartment_block: 'apartments', road: 'streets', road_network: 'streets', pedestrian_network: 'walkways' };

export function landHoldings(p: LandPlan): Holding[] {
  const list = (from: Holding['from'], kind: LandClass, ps: readonly Polygon[] | undefined): Holding[] => (ps ?? []).map((polygon, at) => ({ class: kind, polygon, from, at }));
  const parts = (from: 'lanes' | 'walkways', xs: readonly { polygon: readonly Polygon[] }[] | undefined): Holding[] => (xs ?? []).flatMap((x, at) => x.polygon.map((polygon) => ({ class: from, polygon, from, at })));
  const kindOf = (r: LandPlan['remnants'][number]): LandClass => (r.kept ? 'kept' : r.reason === PENDING ? 'pending' : !r.use ? 'unresolved' : r.planned ? (LATER.includes(r.use) ? 'later' : OPEN.includes(r.use) ? 'open' : 'blocks') : 'open');
  const seen = new Set<string>();
  return [
    ...list('lots', 'lots', p.lots.map((l) => l.polygon)),
    ...(p.massings ?? []).flatMap((m, at): Holding[] => { if (!m.polygon || (m.blockId !== undefined && seen.has(m.blockId))) return []; if (m.blockId !== undefined) seen.add(m.blockId); return [{ class: 'apartments', polygon: m.polygon, from: 'apartments', at }]; }),
    ...p.remnants.map((r, at): Holding => ({ class: kindOf(r), polygon: r.polygon, from: 'remnants', at, ...(r.use ? { use: r.use } : {}) })),
    ...parts('lanes', p.lanes), ...parts('walkways', p.walkways), ...list('openSpace', 'open', p.openSpace),
    ...list('row', 'streets', p.roads?.row), ...list('offcuts', 'offcuts', p.roads?.remnants), ...list('excluded', 'survey', p.roads?.excluded),
    ...(p.others ?? []).flatMap((b, at): Holding[] => (b.program === 'lot_fabric' ? [] : [{ class: b.program ? PROGRAM[b.program] ?? 'blocks' : 'unresolved', polygon: b.polygon, from: 'others', at, ...(b.program ? { use: b.program } : {}) }])),
  ];
}
/** The land in each class (m2). */
export function areasByClass(hs: readonly Holding[]): Record<LandClass, number> {
  const out: Record<LandClass, number> = { lots: 0, apartments: 0, blocks: 0, later: 0, open: 0, kept: 0, streets: 0, lanes: 0, walkways: 0, survey: 0, unresolved: 0, pending: 0, offcuts: 0 };
  for (const h of hs) out[h.class] += polygonArea(h.polygon);
  return out;
}
