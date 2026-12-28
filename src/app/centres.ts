/**
 * The neighbourhood centres of the plan on screen, and how it walks (docs/proposals/neighbourhood-structure.md).
 * Pure but for the last result kept.
 */
import { centroid, polygonArea, type Polygon, type Pt } from '../geometry/index.ts';
import { distToLine } from '../principles/curvilinear.ts';
import { centrePlaces, detours, neighbourhoodRule, walkArea, type CentrePlace } from '../principles/centres.ts';
import { walkToNearest } from '../principles/densityStep.ts';
import { roadRank } from '../principles/mainStreets.ts';
import { walkDistances } from '../principles/metrics.ts';
import { buildGraph, type Graph } from '../principles/network.ts';
import { resolveRetail, retailCapacity } from '../yield/index.ts';
import { SHOP_USES } from './brief.ts';
import { plansNeighbourhood, type NeighbourhoodDoc } from './neighbourhood.ts';
import type { Doc } from './docmodel.ts';
import { yieldFromLayout } from './yieldRun.ts';
import type { RoadResult } from '../generators/roads/index.ts';
import type { FabricResult } from './subdivide.ts';
import { walkNetwork } from './walkNetwork.ts';

type CentresDoc = NeighbourhoodDoc & Pick<Doc, 'streets' | 'accessPoints' | 'nearbyHomes' | 'nearbyShops' | 'centres'>;
type CentresFabric = Pick<FabricResult, 'lots' | 'massings' | 'placed' | 'walkways' | 'network' | 'remnants'>;

/** How near a park stands to the shops to be part of the same centre, and how near a main street a centre stands to be on it (m). Drawing tolerances. */
const BESIDE = 60, ON_STREET = 60;

const networkOf = (doc: Pick<Doc, 'streets'>, fabric: Pick<FabricResult, 'walkways' | 'network'>): Graph => buildGraph(walkNetwork(doc, fabric));
export const homePoints = (fabric: CentresFabric) => [...fabric.lots.map((l) => ({ at: centroid(l.polygon.outer), units: l.units })), ...fabric.massings.map((m) => ({ at: centroid(m.polygon.outer), units: m.units })), ...(fabric.placed ?? []).filter((b) => b.homes > 0).map((b) => ({ at: centroid(b.polygon.outer), units: b.homes }))];

export interface Centre {
  at: Pt;
  kind: CentrePlace['kind'];
  /** Homes within the walk, shop floor (m2), the park beside it (m2), and whether a main street passes it. */
  homes: number; floor: number; park: number; main: boolean;
}
export interface PlanCentres {
  centres: Centre[];
  /** Share of homes within the walk of any centre, and within the same distance in a straight line: what more direct streets could reach at most. */
  share: number; straight: number;
  goal: number; walk: number;
  /** Everyday shop floor the homes support (m2), the least a centre with shops needs, whether shops nearby are known and taken off, and whether the plan has more than that. */
  room: number; least: number; known: boolean; over: boolean;
  /** Homes on each hectare of residential land within half the walk of a centre, and beyond the walk. */
  dense: { near: number; far: number } | null;
  graph: Graph;
}

/** The centres of a site planned as a neighbourhood: null where it is not one, or has no homes. `people`: residents of the new homes. */
export function centresOf(doc: CentresDoc, fabric: CentresFabric, people: number): PlanCentres | null {
  const homes = homePoints(fabric), total = homes.reduce((s, h) => s + h.units, 0);
  if (!plansNeighbourhood(doc) || !total || !doc.streets.length) return null;
  const graph = networkOf(doc, fabric), walk = neighbourhoodRule('walk').value, placed = fabric.placed ?? [], least = resolveRetail('design.mixedUse.floor.min');
  const parks = fabric.remnants.filter((r) => r.use === 'park'), shops = placed.filter((b) => SHOP_USES.includes(b.use as never));
  const capacity = retailCapacity({ newPeople: people, areaPeople: (doc.nearbyHomes * people) / total, competing: doc.nearbyShops }).base, room = capacity.room ?? capacity.local;
  const places = centrePlaces([...shops, ...parks], neighbourhoodRule('park.min').value), at = homes.map((h) => h.at);
  const walks = places.map((c) => walkToNearest(graph, [c.at], at)), near = homes.map((_, i) => Math.min(Infinity, ...walks.map((w) => w[i]!)));
  const part = (test: (i: number) => boolean) => homes.reduce((s, h, i) => s + (test(i) ? h.units : 0), 0);
  const mains = mainLines(doc);
  const centres = places.map((c, k): Centre => {
    const edges = c.polygons.map((p) => [...p.outer, p.outer[0]!]);
    return {
      at: c.at, kind: c.kind, homes: part((i) => walks[k]![i]! <= walk), floor: shops.filter((b) => c.polygons.includes(b.polygon)).reduce((s, b) => s + b.floor, 0),
      park: parks.filter((p) => c.polygons.includes(p.polygon) || p.polygon.outer.some((q) => edges.some((e) => distToLine(q, e) < BESIDE))).reduce((s, p) => s + polygonArea(p.polygon), 0),
      main: mains.some((l) => c.polygons.some((p) => p.outer.some((q) => distToLine(q, l) < ON_STREET))),
    };
  }).sort((x, y) => y.floor - x.floor || y.homes - x.homes);
  const land = (test: (d: number) => boolean) => {
    const ls = fabric.lots.map((l) => ({ at: centroid(l.polygon.outer), units: l.units, area: l.area })), d = walkToNearest(graph, places.map((c) => c.at), ls.map((l) => l.at));
    const own = ls.filter((_, i) => test(d[i]!)), area = own.reduce((s, l) => s + l.area, 0);
    return area > 0 ? (own.reduce((s, l) => s + l.units, 0) / area) * 10_000 : null;
  };
  const core = places.length ? land((d) => d <= walk / 2) : null, edge = places.length ? land((d) => d > walk) : null;
  return {
    centres, share: part((i) => near[i]! <= walk) / total, straight: part((i) => places.some((c) => Math.hypot(c.at.x - at[i]!.x, c.at.y - at[i]!.y) <= walk)) / total,
    goal: (doc.centres.goal ?? neighbourhoodRule('share').value) / 100, walk, room, least, known: capacity.room !== null, over: centres.reduce((s, c) => s + c.floor, 0) > Math.max(room, 0) * 1.02,
    dense: core !== null && edge !== null ? { near: core, far: edge } : null, graph,
  };
}

/** The streets of the highest class drawn, where there is more than one class. */
export function mainLines(doc: Pick<Doc, 'streets'>): Pt[][] {
  const count = new Map<string, number>(), rank = (c: string) => roadRank(c) * 10 + (/^major/.test(c) ? 1 : 0);
  for (const s of doc.streets) count.set(s.roadClass, rank(s.roadClass));
  const top = Math.max(...count.values());
  return [...count.values()].some((v) => v < top) ? doc.streets.filter((s) => count.get(s.roadClass) === top).map((s) => s.points) : [];
}

export const walkAreas = (c: PlanCentres): [Pt, Pt][] => c.centres.flatMap((x) => walkArea(c.graph, x.at, c.walk));

const pct = (v: number) => `${Math.round(v * 100)}%`;
const m2 = (v: number) => `${Math.round(v).toLocaleString('en-CA')} m\u00b2`;
const ha = (v: number) => `${(v / 10_000).toFixed(1)} ha`;

const NAMES: Record<Centre['kind'], string> = { mixed_use: 'Mixed-use centre', commercial: 'Shops', park: 'Main park' };
/** A centre is called what it is. */
export const centreName = (c: Pick<Centre, 'kind'>): string => NAMES[c.kind];

/** What stands at a centre, in a line. */
export function centreHolds(c: Centre): string {
  return [`${c.homes.toLocaleString('en-CA')} homes within the walk`, ...(c.floor > 0 ? [`${m2(c.floor)} of shops`] : []), ...(c.park > 0 ? [c.kind === 'park' ? ha(c.park) : `a ${ha(c.park)} park beside it`] : []), ...(c.main ? ['on a main street'] : [])].join(', ');
}

/** What decides the centres, and what holds the share of homes near one back: shops first, then streets, then how far apart homes are. */
export function centreReasons(c: PlanCentres): { id: 'none' | 'shops' | 'over' | 'streets' | 'spread' | 'dense'; text: string }[] {
  const support = `The homes support about ${m2(c.room)} of everyday shops${c.known ? '' : ', before counting shops nearby'}`;
  if (!c.centres.length) return [{ id: 'none', text: 'The plan has no centre: no shops, mixed use or main park for homes and streets to gather around.' }];
  const out: ReturnType<typeof centreReasons> = [];
  if (c.dense) out.push({ id: 'dense', text: `House lots hold ${Math.round(c.dense.near)} homes a hectare within ${c.walk / 2} m of the centre and ${Math.round(c.dense.far)} beyond ${c.walk} m.` });
  out.push({ id: 'shops', text: c.room < c.least ? `${support}, less than the ${m2(c.least)} a centre with shops needs.` : `${support}.` });
  if (c.over) out.push({ id: 'over', text: 'The centres have more shops than the homes support, so they would rely on people from outside.' });
  if (c.share < c.goal) {
    if (c.straight - c.share >= 0.05) out.push({ id: 'streets', text: `Another ${pct(c.straight - c.share)} of homes are within ${c.walk} m in a straight line, but the walk along the streets is longer. More direct streets or paths would help.` });
    if (c.straight < c.goal) out.push({ id: 'spread', text: `${pct(1 - c.straight)} of homes are more than ${c.walk} m away even in a straight line.` });
  }
  return out;
}

export interface WalkRow { id: string; label: string; value: string; ok: boolean | null; note?: string }

/** Points round the outline of a block or park: it is reached at its edge. */
export function edgeOf(p: Polygon): Pt[] {
  const o = p.outer, gap = Math.max(20, Math.sqrt(polygonArea(p)) / 2);
  return o.flatMap((a, i) => { const b = o[(i + 1) % o.length]!, n = Math.max(1, Math.round(Math.hypot(b.x - a.x, b.y - a.y) / gap)); return Array.from({ length: n }, (_, k) => ({ x: a.x + ((b.x - a.x) * k) / n, y: a.y + ((b.y - a.y) * k) / n })); });
}

/** The share of homes whose walk to the nearest of some points is within a distance (m). */
function shareNear(graph: Graph, homes: readonly { at: Pt; units: number }[], targets: readonly Pt[], walk: number): number {
  const best = homes.map(() => Infinity), at = homes.map((h) => h.at), total = homes.reduce((s, h) => s + h.units, 0);
  for (const t of targets) walkDistances(graph, t, at).forEach((d, i) => { if (d < best[i]!) best[i] = d; });
  return homes.reduce((s, h, i) => s + (best[i]! <= walk ? h.units : 0), 0) / total;
}
const parkEdges = (f: Pick<FabricResult, 'remnants' | 'openSpace'>): Pt[] => [...f.remnants.filter((r) => r.use === 'park').map((r) => r.polygon), ...f.openSpace].flatMap(edgeOf);

/** The share of homes within the walk of a park, along streets and paths. None where there are no homes or no streets to walk; zero where there is no park. */
export function shareNearPark(doc: Pick<Doc, 'streets' | 'principles'>, fabric: CentresFabric & Pick<FabricResult, 'remnants' | 'openSpace'>): number | null {
  const homes = homePoints(fabric);
  return !homes.some((h) => h.units > 0) || !doc.streets.length ? null : shareNear(networkOf(doc, fabric), homes, parkEdges(fabric), neighbourhoodRule('walk').value);
}

/** How the plan walks: measures only, each with its own limit where one was found. */
export function walkScore(doc: Pick<Doc, 'streets' | 'principles'>, fabric: CentresFabric & Pick<FabricResult, 'remnants' | 'openSpace'>, courts: readonly { centre: Pt; radius: number }[], centres: PlanCentres | null): WalkRow[] {
  const homes = homePoints(fabric), total = homes.reduce((s, h) => s + h.units, 0);
  if (!total || !doc.streets.length) return [];
  const graph = centres?.graph ?? networkOf(doc, fabric), walk = neighbourhoodRule('walk').value, at = homes.map((h) => h.at);
  const near = (targets: readonly Pt[]) => shareNear(graph, homes, targets, walk);
  const placed = fabric.placed ?? [], of = (use: (u: string) => boolean) => placed.filter((b) => use(b.use)).flatMap((b) => edgeOf(b.polygon));
  const parks = parkEdges(fabric), station = doc.principles.tod.station;
  const row = (id: string, label: string, targets: readonly Pt[], none: string): WalkRow => (targets.length ? { id, label, value: pct(near(targets)), ok: null } : { id, label, value: none, ok: null });
  const rows: WalkRow[] = [];
  if (centres?.centres.length) rows.push({ id: 'centre', label: 'A centre', value: pct(centres.share), ok: centres.share >= centres.goal, note: `Goal ${pct(centres.goal)}.` });
  rows.push(row('park', 'A park', parks, 'None on the plan'), row('shops', 'Shops', of((u) => SHOP_USES.includes(u as never)), 'None on the plan'), row('stop', 'A transit stop', station ? [station] : [], 'None marked'), row('school', 'A school', of((u) => u === 'school'), 'None on the plan'));
  const d = detours(graph, at);
  if (d) rows.push({ id: 'detour', label: 'Typical walk against a straight line', value: `${d.typical.toFixed(2)} times`, ok: d.typical <= d.limit, note: `Suggested limit ${d.limit}. Cornell in Markham measures 1.37.` }, { id: 'detour-over', label: `Trips over ${d.limit} times`, value: pct(d.over), ok: null });
  if (courts.length) {
    const open = courts.filter((c) => fabric.walkways.some((w) => distToLine(c.centre, w.centreline) < c.radius + 2)).length;
    rows.push({ id: 'courts', label: 'Turning circles with a path through', value: `${open} of ${courts.length}`, ok: open === courts.length });
  }
  return rows;
}

let last: { doc: CentresDoc; fabric: CentresFabric; out: PlanCentres | null } | null = null;
/** The centres of the project on screen, worked out once for everything that shows them. */
export function planCentres(doc: Doc, roads: RoadResult | null | undefined, fabric: FabricResult | null | undefined): PlanCentres | null {
  if (doc.mode !== 'subdivision' || !fabric || !roads || !plansNeighbourhood(doc)) return null;
  if (last && last.fabric === fabric && (['streets', 'accessPoints', 'nearbyHomes', 'nearbyShops', 'centres', 'boundary'] as const).every((k) => last!.doc[k] === doc[k])) return last.out;
  let people = 0;
  try { people = yieldFromLayout(doc, roads, fabric)?.byKey['population.total']?.value ?? 0; } catch { /* no population figures for this layout: no shops are assumed */ }
  last = { doc, fabric, out: centresOf(doc, fabric, people) };
  return last.out;
}
