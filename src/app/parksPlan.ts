/**
 * The parks of the plan on screen and the green route joining them (docs/proposals/neighbourhood-structure.md step 3):
 * each park's type in its municipality, how much of its edge is on streets, who can walk to it, and the parkland given
 * against the parkland required. Pure but for the last result kept.
 */
import { usable } from './access.ts';
import { pointInPolygon, polygonArea, type Polygon } from '../geometry/index.ts';
import { neighbourhoodRule } from '../principles/centres.ts';
import { walkToNearest } from '../principles/densityStep.ts';
import { distToLine } from '../principles/curvilinear.ts';
import { greenRoute, type GreenRoute, type RouteStop } from '../principles/greenRoute.ts';
import { buildGraph } from '../principles/network.ts';
import { parkTypeOf, type ParkType } from '../principles/parkTypes.ts';
import type { RoadResult } from '../generators/roads/index.ts';
import { SHOP_USES } from './brief.ts';
import { edgeOf, homePoints } from './centres.ts';
import { streetEdges } from './designReview.ts';
import type { Doc } from './docmodel.ts';
import { plansNeighbourhood } from './neighbourhood.ts';
import { mainStreetsOf, type FabricResult } from './subdivide.ts';
import { projectTown } from './rulesets.ts';
import type { StreetWay } from './streetModel.ts';
import { townParks, type TownParks } from './townParks.ts';
import { walkNetwork } from './walkNetwork.ts';
import { yieldFromLayout } from './yieldRun.ts';

export interface PlanPark { polygon: Polygon; area: number; type: ParkType | null; /** Share of its edge on streets. */ edge: number }
export interface PlanParks {
  parks: PlanPark[];
  /** Pieces of open land too small to be proposed as a park, and their area (m2). */
  small: { count: number; area: number };
  town: TownParks;
  /** Share of homes within its municipality's walk of a park, that walk where all parks share one (m), and whether the municipality gives it. */
  share: number; /** Homes farther than that. */ beyond: number; walk: number | null; /** The walk used where the municipality gives none (m). */ usual: number; ownWalk: boolean;
  /** Parkland on the plan and required (m2). */
  given: number; required: number;
  route: GreenRoute | null;
  /** Where a walking and cycling path is wanted: the green route, and the whole of each main street. */
  ways: StreetWay[];
  /** Places the route could not reach, by name. */
  missed: string[];
  /** Walkways through blocks, and the trails round ponds: how many, and how long (m). */
  walkways: { count: number; length: number }; pondTrail: number;
}

const lengthOf = (l: readonly { x: number; y: number }[]) => l.reduce((s, p, i) => s + (i ? Math.hypot(p.x - l[i - 1]!.x, p.y - l[i - 1]!.y) : 0), 0);

type ParksDoc = Pick<Doc, 'streets' | 'accessPoints' | 'principles' | 'zoningId'>;

export function parksOfPlan(doc: ParksDoc, fabric: FabricResult, roads: Pick<RoadResult, 'roads' | 'row'>, required: number): PlanParks {
  const town = townParks(projectTown(doc)), least = neighbourhoodRule('park.min').value, open = fabric.remnants.filter((r) => r.use === 'park').map((r) => r.polygon);
  const parks = open.filter((p) => polygonArea(p) >= least).map((polygon): PlanPark => {
    const area = polygonArea(polygon), o = polygon.outer, around = o.reduce((s, a, i) => { const b = o[(i + 1) % o.length]!; return s + Math.hypot(b.x - a.x, b.y - a.y); }, 0);
    return { polygon, area, type: parkTypeOf(town.types, area), edge: Math.min(1, streetEdges(polygon, roads.roads.map((r) => ({ id: r.id, points: r.centreline })), roads.row).lengths.reduce((s, l) => s + l, 0) / around) };
  }).sort((a, b) => b.area - a.area);
  const small = open.filter((p) => polygonArea(p) < least), lines = walkNetwork(doc, fabric), homes = homePoints(fabric), total = homes.reduce((s, h) => s + h.units, 0);
  // Each park serves the homes within the walk its municipality gives its type; the walk to a centre stands in where it gives none.
  const usual = neighbourhoodRule('walk').value, walkOf = (p: PlanPark) => p.type?.walk ?? usual, walks = [...new Set(parks.map(walkOf))];
  let share = 0;
  if (total && parks.length && lines.length) {
    const graph = buildGraph(lines), served = homes.map(() => false);
    for (const w of walks) walkToNearest(graph, parks.filter((p) => walkOf(p) === w).flatMap((p) => edgeOf(p.polygon)), homes.map((h) => h.at)).forEach((d, i) => { if (d <= w) served[i] = true; });
    share = homes.reduce((s, h, i) => s + (served[i] ? h.units : 0), 0) / total;
  }
  const placed = fabric.placed ?? [], shops = placed.filter((b) => SHOP_USES.includes(b.use as never)), of = (use: string, name: string): RouteStop[] => { const all = placed.filter((b) => b.use === use); return all.map((b, i) => ({ id: b.id, label: all.length > 1 ? `${name} ${i + 1}` : name, polygon: b.polygon })); };
  const stops: RouteStop[] = [
    ...parks.map((p, i) => ({ id: `park-${i}`, label: parks.length > 1 ? `Park ${i + 1}` : 'The park', polygon: p.polygon })), ...of('stormwater', 'Stormwater pond'), ...of('school', 'School'), ...of('civic', 'Civic site'),
    ...(shops[0] ? [{ id: 'centre', label: 'The centre', polygon: shops[0].polygon }] : []),
    ...usable(doc.accessPoints).filter((a) => a.movement === 'pedestrian').map((a, i) => ({ id: a.id, label: `Pedestrian access ${i + 1}`, at: a.at })),
  ];
  const wide = new Set(mainStreetsOf(roads).map((m) => m.points)), mains = new Set(roads.roads.filter((r) => wide.has(r.centreline)).map((r) => r.id));
  // A park with paths is reached at them, wherever the route comes in; other places at the middle of a side.
  const pathNodes = (p: Polygon) => lines.filter((l) => l.kind === 'walkway').flatMap((l) => l.points).filter((q) => pointInPolygon(q, p) && distToLine(q, [...p.outer, p.outer[0]!]) > 1);
  for (const s of stops) if (s.polygon) { const on = pathNodes(s.polygon); if (on.length) s.on = on; }
  const route = parks.length ? greenRoute(lines, stops, (id) => mains.has(id)) : null;
  return {
    parks, small: { count: small.length, area: small.reduce((s, p) => s + polygonArea(p), 0) }, town, share, beyond: Math.round(total * (1 - share)), walk: walks.length === 1 ? walks[0]! : null, usual, ownWalk: parks.every((p) => p.type?.walk != null),
    given: open.reduce((s, p) => s + polygonArea(p), 0), required, route, ways: [...(route?.parts ?? []), ...roads.roads.filter((r) => mains.has(r.id)).map((r) => ({ points: r.centreline, street: r.id }))], missed: route ? stops.filter((s) => route.missed.includes(s.id)).map((s) => s.label) : [], walkways: { count: fabric.walkways.length, length: fabric.walkways.reduce((s, w) => s + lengthOf(w.centreline), 0) }, pondTrail: lines.filter((l) => l.id.startsWith('pond-path-')).reduce((s, l) => s + lengthOf(l.points), 0),
  };
}

let last: { doc: Doc; fabric: FabricResult; out: PlanParks } | null = null;
/** A park's size as shown, the same on the plan and in the panel. */
export const parkHa = (m2: number) => `${(m2 / 10_000).toFixed(m2 < 10_000 ? 2 : 1)} ha`;

/** The parks of the project on screen, where it is planned as a neighbourhood. */
export function planParks(doc: Doc, roads: RoadResult | null | undefined, fabric: FabricResult | null | undefined): PlanParks | null {
  if (doc.mode !== 'subdivision' || !fabric || !roads || !plansNeighbourhood(doc)) return null;
  if (last && last.fabric === fabric && (['streets', 'accessPoints', 'principles', 'zoningId', 'yield', 'boundary', 'centres'] as const).every((k) => last!.doc[k] === doc[k])) return last.out;
  let required = 0;
  try { required = yieldFromLayout(doc, roads, fabric)?.byKey['parkland.requiredLandM2']?.value ?? 0; } catch { /* no parkland figures for this layout */ }
  last = { doc, fabric, out: parksOfPlan(doc, fabric, roads, required) };
  return last.out;
}
