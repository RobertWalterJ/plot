/** The figures alternatives are compared on, from a plan already laid out (SPEC 24.1). */
import { lotMeasures, UNDECIDED, type Measures } from '../core/scenarios.ts';
import type { RoadResult } from '../generators/roads/index.ts';
import { shareNearPark } from './centres.ts';
import { centroid, type Polygon } from '../geometry/index.ts';
import { townhouseParams } from '../principles/townhouseBlock.ts';
import { roadRank } from '../principles/mainStreets.ts';
import { destinations, farFrom } from './alternatives.ts';
import { loadCombined } from './rulesets.ts';
import { streetWidth } from './streetWidths.ts';
import { defaultPresetIds, type Doc } from './docmodel.ts';
import { evaluatePlan } from './planEvaluation.ts';
import type { FabricResult } from './subdivide.ts';
import { undecidedHomes, yieldFromLayout } from './yieldRun.ts';

export const UNRESOLVED = 'unresolved land (m2)', HELD = 'land held for later (m2)', UNPLANNED = 'open land in development blocks, not planned (m2)', IDLE = 'land in lots past the depth wanted (m2)', NO_HOUSE = 'lots no house plan fits', NO_PLAN = 'development blocks with no building arrangement', STREET_LENGTH = 'street length (m)', NEAR_PARK = 'homes within the walk of a park (%)';

export const WAYS = 'land in public rear lanes (m2)', WALK_LAND = 'land in public walkways (m2)', LANE_HOMES = 'homes with a garage on a public rear lane', OWN_LANE_HOMES = 'homes with a garage on a private lane', DRIVEWAYS = 'driveways on main streets', NEAR_HOMES = 'attached homes to a park, shops or main street (m)', KINDS = 'kinds of home in a block, on average', WALKWAYS = 'walkways between lots', TOTAL = 'homes in total';
/** A lot fronts a street this near its right-of-way (m). */
const FRONTS = 1;
/** Lots with their driveway on a street above a local one: no rear lane, and a front on it. Null where the plan has no such street. */
export function drivewaysOnMain(doc: Doc, lots: FabricResult['lots']): number | null {
  const rules = loadCombined(defaultPresetIds(doc)), main = doc.streets.filter((s) => roadRank(s.roadClass) > 0).map((s) => ({ line: [s.points], half: (streetWidth(rules, s) ?? 0) / 2 + FRONTS }));
  return main.length ? lots.filter((l) => !l.lane && l.lines.some((x) => x.role === 'front' && main.some((s) => farFrom({ x: (x.a.x + x.b.x) / 2, y: (x.a.y + x.b.y) / 2 }, s.line) <= s.half))).length : null;
}
/** Homes of a development block with their own driveways to a street above a local one. */
export function rowDrivesOnMain(doc: Doc, rows: readonly { units: readonly Polygon[]; drives?: true }[]): number {
  const own = rows.filter((r) => r.drives); if (!own.length) return 0;
  const rules = loadCombined(defaultPresetIds(doc)), main = doc.streets.filter((s) => roadRank(s.roadClass) > 0).map((s) => ({ line: [s.points], half: (streetWidth(rules, s) ?? 0) / 2 + FRONTS + townhouseParams()['depth.driveway'] }));
  return own.reduce((n, r) => n + r.units.slice(0, r.units.length / 2).filter((u) => main.some((s) => Math.min(...u.outer.map((p) => farFrom(p, s.line))) <= s.half)).length, 0);
}
/** Figures the alternatives of SPEC 24.6 set out to change: straight-line distances and counts, read from the plan. */
function waysOf(doc: Doc, fabric: FabricResult): Measures {
  const front = drivewaysOnMain(doc, fabric.lots), to = destinations(doc);
  const homes = fabric.lots.filter((l) => l.kind !== 'detached').map((l) => ({ units: l.units, far: farFrom(centroid(l.polygon.outer), to) })), units = homes.reduce((s, h) => s + h.units, 0);
  const kinds = new Map<string, Set<string>>(); for (const l of fabric.lots) kinds.set(l.blockId, (kinds.get(l.blockId) ?? new Set<string>()).add(l.typology));
  return {
    [KINDS]: kinds.size ? [...kinds.values()].reduce((s, k) => s + k.size, 0) / kinds.size : 0,
    [WALKWAYS]: fabric.walkways.length,
    ...(front !== null ? { [DRIVEWAYS]: front } : {}),
    ...(units && to.length ? { [NEAR_HOMES]: homes.reduce((s, h) => s + h.units * h.far, 0) / units } : {}),
  };
}

/** Measures of one plan. One that cannot be worked out is left out, so it shows as not known and never as none. */
export function measuresOf(doc: Doc, roads: RoadResult, fabric: FabricResult): Measures {
  const e = evaluatePlan(doc, roads, fabric), y = yieldFromLayout(doc, roads, fabric), park = shareNearPark(doc, fabric);
  const yv = (key: string, label: string): Measures => { const v = y?.byKey[key]?.value; return v === null || v === undefined || !Number.isFinite(v) ? {} : { [label]: v }; };
  return {
    ...lotMeasures(fabric),
    ...yv('units.total', 'homes in total'),
    [UNDECIDED]: undecidedHomes(fabric).length,
    ...yv('land.netDevelopableHa', 'net developable (ha)'),
    ...yv('density.netResidentialUph', 'units per net residential ha'),
    ...yv('density.grossUph', 'units per gross ha'),
    ...yv('population.total', 'population'),
    ...yv('peopleAndJobs.perGrossHa', 'people and jobs per gross ha'),
    ...yv('parkland.requiredLandM2', 'parkland to convey (m2)'),
    'apartment units': fabric.principles?.apartmentUnits ?? 0,
    [UNRESOLVED]: e.undecided.open, [HELD]: e.undecided.held, [UNPLANNED]: e.undecided.unplanned, [IDLE]: e.deep.idle, [NO_HOUSE]: e.buildings.lots, [NO_PLAN]: e.buildings.blocks.length,
    [WAYS]: e.access.publicLanes, [WALK_LAND]: e.access.walkwayLand, [LANE_HOMES]: e.access.publicLaneHomes, [OWN_LANE_HOMES]: e.access.privateLaneHomes,
    [STREET_LENGTH]: roads.metrics.roadLength,
    ...(park === null ? {} : { [NEAR_PARK]: park * 100 }),
    ...waysOf(doc, fabric),
    'road area (m2)': roads.metrics.roadArea,
    'block area (m2)': roads.metrics.blockArea,
    'parking stalls': fabric.stalls,
  };
}

/** Figures of scenarios worked out for a comparison, for this visit. One saved from a finished plan carries its own. */
const known = new Map<string, Measures>(), said = new Map<string, readonly string[]>();
type Of = { id: string; savedAt: string | number; measures?: Measures };
const keyOf = (s: Of) => `${s.id}@${s.savedAt}`;
export const rememberMeasures = (s: Of, m: Measures, notes: readonly string[] = []): void => { known.set(keyOf(s), m); said.set(keyOf(s), notes); };
export const notesKnown = (s: Of): readonly string[] => said.get(keyOf(s)) ?? [];
export const measuresKnown = (s: Of): Measures | undefined => (s.measures && IDLE in s.measures ? s.measures : known.get(keyOf(s)));
