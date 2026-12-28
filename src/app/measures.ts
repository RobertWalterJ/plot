/** The figures alternatives are compared on, from a plan already laid out (SPEC 24.1). */
import { lotMeasures, UNDECIDED, type Measures } from '../core/scenarios.ts';
import type { RoadResult } from '../generators/roads/index.ts';
import { shareNearPark } from './centres.ts';
import type { Doc } from './docmodel.ts';
import { landAccount } from './landAccount.ts';
import type { FabricResult } from './subdivide.ts';
import { undecidedHomes, yieldFromLayout } from './yieldRun.ts';

export const UNRESOLVED = 'unresolved land (m2)', STREET_LENGTH = 'street length (m)', NEAR_PARK = 'homes within the walk of a park (%)';

/** Measures of one plan. One that cannot be worked out is left out, so it shows as not known and never as none. */
export function measuresOf(doc: Doc, roads: RoadResult, fabric: FabricResult): Measures {
  const y = yieldFromLayout(doc, roads, fabric), park = shareNearPark(doc, fabric);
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
    [UNRESOLVED]: landAccount(fabric).unresolved,
    [STREET_LENGTH]: roads.metrics.roadLength,
    ...(park === null ? {} : { [NEAR_PARK]: park * 100 }),
    'road area (m2)': roads.metrics.roadArea,
    'block area (m2)': roads.metrics.blockArea,
    'parking stalls': fabric.stalls,
  };
}

/** Figures of scenarios saved from a finished plan on screen, for this visit, so a comparison does not lay them out again. */
const known = new Map<string, Measures>();
const keyOf = (s: { id: string; savedAt: string | number }) => `${s.id}@${s.savedAt}`;
export const rememberMeasures = (s: { id: string; savedAt: string | number }, m: Measures): void => { known.set(keyOf(s), m); };
export const measuresKnown = (s: { id: string; savedAt: string | number }): Measures | undefined => known.get(keyOf(s));
