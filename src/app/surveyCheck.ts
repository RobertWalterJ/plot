/**
 * Survey constraint checks wired to the app: collect the layout elements the
 * check reads (lots, apartment envelopes, parking stalls and aisles, street
 * rights-of-way) and run the pure check in src/survey.
 */
import type { ParkingLayout } from '../generators/parking/types.ts';
import type { RoadResult } from '../generators/roads/index.ts';
import { checkSurvey, type CheckElement, type SurveyCheck } from '../survey/checks.ts';
import type { SurveyReviewState } from '../survey/types.ts';
import type { FabricResult } from './subdivide.ts';

function parkingElements(layout: ParkingLayout, prefix: string): CheckElement[] {
  return [
    ...layout.stalls.map((s): CheckElement => ({ id: s.id, kind: 'parking', label: `Stall ${s.id}`, polygon: { outer: s.ring, holes: [] } })),
    ...layout.aisles.map((p, i): CheckElement => ({ id: `${prefix}aisle-${i + 1}`, kind: 'parking', label: `Parking aisle ${i + 1}`, polygon: p })),
  ];
}

export function surveyElements(roads: RoadResult | undefined, fabric: FabricResult | undefined, layout: ParkingLayout | null | undefined, names: ReadonlyMap<string, string> = new Map()): CheckElement[] {
  const out: CheckElement[] = [];
  if (layout) out.push(...parkingElements(layout, ''));
  if (fabric) {
    out.push(...fabric.lots.map((l): CheckElement => ({ id: l.id, kind: 'lot', label: `Lot ${l.id}`, polygon: l.polygon })));
    out.push(...fabric.massings.map((m): CheckElement => ({ id: m.id, kind: 'building', label: `Apartment ${m.id}`, polygon: m.polygon })));
    for (const b of fabric.parking) if (b.layout) out.push(...parkingElements(b.layout, `${b.blockId}-`));
  }
  if (roads) for (const r of roads.roads) r.row.forEach((p, i) => out.push({ id: `street-${r.id}-${i + 1}`, kind: 'street', label: names.get(r.id) ?? `Street ${r.id}`, polygon: p }));
  return out;
}

export function runSurveyCheck(survey: SurveyReviewState | null, roads: RoadResult | undefined, fabric: FabricResult | undefined, layout: ParkingLayout | null | undefined, names?: ReadonlyMap<string, string>): SurveyCheck {
  return checkSurvey(survey, surveyElements(roads, fabric, layout, names));
}
