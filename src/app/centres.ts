/**
 * The neighbourhood centres of the plan on screen, and how it walks (docs/proposals/neighbourhood-structure.md).
 * Shown on the plan; no street or lot depends on them. Pure but for the last result kept.
 */
import { centroid, polygonArea, type Polygon, type Pt } from '../geometry/index.ts';
import { distToLine } from '../principles/curvilinear.ts';
import { detours, findCentres, neighbourhoodRule, walkArea, type CentresInput, type CentresResult } from '../principles/centres.ts';
import { roadRank } from '../principles/mainStreets.ts';
import { walkDistances } from '../principles/metrics.ts';
import { buildGraph, type Graph, type NetLine } from '../principles/network.ts';
import { resolveRetail, retailCapacity } from '../yield/index.ts';
import { vehicular } from './access.ts';
import { SHOP_USES, leastStore } from './brief.ts';
import type { Doc } from './docmodel.ts';
import { yieldFromLayout } from './yieldRun.ts';
import type { RoadResult } from '../generators/roads/index.ts';
import type { FabricResult } from './subdivide.ts';

type CentresDoc = Pick<Doc, 'streets' | 'accessPoints' | 'nearbyHomes' | 'nearbyShops' | 'centres'>;
type CentresFabric = Pick<FabricResult, 'lots' | 'massings' | 'placed' | 'walkways'>;

/** Shops closer together than this are one centre (m), and how near a street line an access point counts as on it. Drawing tolerances. */
const TOGETHER = 150, ON_STREET = 15;

const networkOf = (doc: Pick<Doc, 'streets'>, fabric: Pick<FabricResult, 'walkways'>): Graph =>
  buildGraph([...doc.streets.map((s): NetLine => ({ id: s.id, points: s.points, kind: 'street' })), ...fabric.walkways.map((w): NetLine => ({ id: w.id, points: w.centreline, kind: 'walkway' }))]);
export const homePoints = (fabric: CentresFabric) => [...fabric.lots.map((l) => ({ at: centroid(l.polygon.outer), units: l.units })), ...fabric.massings.map((m) => ({ at: centroid(m.polygon.outer), units: m.units })), ...(fabric.placed ?? []).filter((b) => b.homes > 0).map((b) => ({ at: centroid(b.polygon.outer), units: b.homes }))];

/** Shops asked for as blocks, those close together taken as one place. */
function shopPlaces(fabric: CentresFabric): { at: Pt; floor: number }[] {
  const out: { at: Pt; floor: number }[] = [];
  for (const b of [...(fabric.placed ?? [])].filter((x) => SHOP_USES.includes(x.use as never) && x.floor > 0).sort((a, c) => c.floor - a.floor)) {
    const at = centroid(b.polygon.outer), by = out.find((o) => Math.hypot(o.at.x - at.x, o.at.y - at.y) < TOGETHER);
    if (by) by.floor += b.floor; else out.push({ at, floor: b.floor });
  }
  return out;
}

export interface PlanCentres extends CentresResult { room: number; /** Shops nearby are known and taken off. */ known: boolean; graph: Graph; input: CentresInput }

/** Null while switched off, or with no homes on the plan. `people`: residents of the new homes. */
export function centresOf(doc: CentresDoc, fabric: CentresFabric, people: number): PlanCentres | null {
  const homes = homePoints(fabric), total = homes.reduce((s, h) => s + h.units, 0);
  if (!doc.centres.on || !total || !doc.streets.length) return null;
  const ways = vehicular(doc.accessPoints).filter((a) => roadRank(a.externalClass) > 0), graph = networkOf(doc, fabric);
  const capacity = retailCapacity({ newPeople: people, areaPeople: (doc.nearbyHomes * people) / total, competing: doc.nearbyShops }).base, room = capacity.room ?? capacity.local;
  const input: CentresInput = {
    graph, homes, streets: doc.streets.map((s) => ({ points: s.points, busy: roadRank(s.roadClass) > 0 || ways.some((a) => distToLine(a.at, s.points) < ON_STREET) })),
    fixed: [...shopPlaces(fabric), ...(doc.centres.own ?? []).map((at) => ({ at }))], propose: doc.centres.own === null,
    shops: { room, store: leastStore(), least: resolveRetail('design.mixedUse.floor.min'), main: resolveRetail('design.mixedUse.floor.cluster') },
    shopCentres: doc.centres.shops, ...(doc.centres.goal ? { goal: doc.centres.goal / 100 } : {}),
  };
  return { ...findCentres(input), room, known: capacity.room !== null, graph, input };
}

/** The best place for one more centre beside those there now. */
export function oneMore(c: PlanCentres): Pt | null {
  const now = new Set(c.centres.map((x) => `${x.at.x},${x.at.y}`));
  const r = findCentres({ ...c.input, fixed: c.centres.map((x) => ({ at: x.at })), propose: true, add: 1 });
  return r.centres.find((x) => !now.has(`${x.at.x},${x.at.y}`))?.at ?? null;
}

export const walkAreas = (c: PlanCentres): [Pt, Pt][] => c.centres.flatMap((x) => walkArea(c.graph, x.at, c.walk));

const pct = (v: number) => `${Math.round(v * 100)}%`;
const m2 = (v: number) => `${Math.round(v).toLocaleString('en-CA')} m\u00b2`;

export const centreName = (c: CentresResult, i: number): string => (c.centres[i]!.floor <= 0 ? 'Local square' : i === 0 ? 'Main centre' : 'Centre');

/** What decides the centres, and what holds the share of homes near one back: shops first, then streets, then how far apart homes are. */
export function centreReasons(c: PlanCentres): { id: 'none' | 'shops' | 'over' | 'streets' | 'spread'; text: string }[] {
  const support = `The homes support about ${m2(c.room)} of everyday shops${c.known ? '' : ', before counting shops nearby'}`, least = m2(c.input.shops.least);
  if (!c.centres.length && !c.input.propose) return [{ id: 'none', text: `No centres on the plan. ${support}.` }];
  if (!c.centres.length) return [{ id: 'none', text: `${support}. A centre needs about ${least}, and one walk covers most of this site, so it is part of a larger neighbourhood. Look for the shops, parks and transit stops around it.` }];
  const out: ReturnType<typeof centreReasons> = [], set = c.input.shopCentres !== null && c.input.shopCentres !== undefined, asked = c.centres.some((x) => x.block), n = c.centres.filter((x) => x.floor > 0).length;
  out.push({ id: 'shops', text: set || asked ? `${support}.` : c.room < c.input.shops.least ? `${support}, less than the ${least} a centre with shops needs.` : `${support}, enough for ${n === 1 ? 'one centre' : `${n} centres`} with shops.${n < c.centres.length ? ' The other places are squares without shops.' : ''}` });
  if (c.over) out.push({ id: 'over', text: 'The centres have more shops than the homes support, so they would rely on people from outside.' });
  if (c.share < c.goal) {
    if (c.straight - c.share >= 0.05) out.push({ id: 'streets', text: `Another ${pct(c.straight - c.share)} of homes are within ${c.walk} m in a straight line, but the walk along the streets is longer. More direct streets or paths would help.` });
    if (c.straight < c.goal) out.push({ id: 'spread', text: `${pct(1 - c.straight)} of homes are more than ${c.walk} m away even in a straight line. More homes close to a centre would raise the share without another centre.` });
  }
  return out;
}

export interface WalkRow { id: string; label: string; value: string; ok: boolean | null; note?: string }

/** Points round the outline of a block or park: it is reached at its edge. */
function edgeOf(p: Polygon): Pt[] {
  const o = p.outer, gap = Math.max(20, Math.sqrt(polygonArea(p)) / 2);
  return o.flatMap((a, i) => { const b = o[(i + 1) % o.length]!, n = Math.max(1, Math.round(Math.hypot(b.x - a.x, b.y - a.y) / gap)); return Array.from({ length: n }, (_, k) => ({ x: a.x + ((b.x - a.x) * k) / n, y: a.y + ((b.y - a.y) * k) / n })); });
}

/** How the plan walks: measures only, each with its own limit where one was found. */
export function walkScore(doc: Pick<Doc, 'streets' | 'principles'>, fabric: CentresFabric & Pick<FabricResult, 'remnants' | 'openSpace'>, courts: readonly { centre: Pt; radius: number }[], centres: PlanCentres | null): WalkRow[] {
  const homes = homePoints(fabric), total = homes.reduce((s, h) => s + h.units, 0);
  if (!total || !doc.streets.length) return [];
  const graph = centres?.graph ?? networkOf(doc, fabric), walk = neighbourhoodRule('walk').value, at = homes.map((h) => h.at);
  const near = (targets: readonly Pt[]) => { const best = homes.map(() => Infinity); for (const t of targets) walkDistances(graph, t, at).forEach((d, i) => { if (d < best[i]!) best[i] = d; }); return homes.reduce((s, h, i) => s + (best[i]! <= walk ? h.units : 0), 0) / total; };
  const placed = fabric.placed ?? [], of = (use: (u: string) => boolean) => placed.filter((b) => use(b.use)).flatMap((b) => edgeOf(b.polygon));
  const parks = [...fabric.remnants.filter((r) => r.use === 'park').map((r) => r.polygon), ...fabric.openSpace].flatMap(edgeOf), station = doc.principles.tod.station;
  const row = (id: string, label: string, targets: readonly Pt[], none: string): WalkRow => (targets.length ? { id, label, value: pct(near(targets)), ok: null } : { id, label, value: none, ok: null });
  const rows: WalkRow[] = [];
  if (centres?.centres.length) rows.push({ id: 'centre', label: 'A centre or square', value: pct(centres.share), ok: centres.share >= centres.goal, note: `Goal ${pct(centres.goal)}.` });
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
  if (doc.mode !== 'subdivision' || !fabric || !roads || !doc.centres.on) return null;
  if (last && last.fabric === fabric && (['streets', 'accessPoints', 'nearbyHomes', 'nearbyShops', 'centres'] as const).every((k) => last!.doc[k] === doc[k])) return last.out;
  let people = 0;
  try { people = yieldFromLayout(doc, roads, fabric)?.byKey['population.total']?.value ?? 0; } catch { /* no population figures for this layout: no shops are assumed */ }
  last = { doc, fabric, out: centresOf(doc, fabric, people) };
  return last.out;
}
