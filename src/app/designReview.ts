/**
 * The design review (SPEC Phase 17): municipal design guidance the plan is held against, each item with the guide it comes
 * from (rulesets/plot-design-defaults/design-review.json). It is advice on any site, never a violation. Pure: no browser APIs.
 */
import data from '../../rulesets/plot-design-defaults/design-review.json' with { type: 'json' };
import { centroid, offset, pointInPolygon, type Polygon, type Pt, polygonArea } from '../geometry/index.ts';
import { sharedBoundary } from '../generators/parks/access.ts';
import { housesOf, repeated } from '../principles/houses.ts';
import { distToLine } from '../principles/curvilinear.ts';
import { walkDistances } from '../principles/metrics.ts';
import { buildGraph } from '../principles/network.ts';
import { loadRuleset, resolve, type Citation } from '../rules/index.ts';
import type { Doc } from './docmodel.ts';
import type { FabricResult } from './subdivide.ts';
import { walkNetwork } from './walkNetwork.ts';
import { projectTown } from './rulesets.ts';
import { townParks } from './townParks.ts';
import { neighbourhoodRule } from '../principles/centres.ts';
import { parkTypeOf } from '../principles/parkTypes.ts';

const RULES = loadRuleset(data);
export interface ReviewItem { id: string; ok: boolean; text: string; source: Citation }

type ReviewDoc = Pick<Doc, 'streets' | 'accessPoints'> & Partial<Pick<Doc, 'principles' | 'zoningId'>>;
type ReviewFabric = Pick<FabricResult, 'lots' | 'massings' | 'placed' | 'walkways' | 'network' | 'remnants' | 'openSpace'> & Partial<Pick<FabricResult, 'lanes'>>;

/** Spacing of the points tested along an edge, how near a street line counts as on it, and the least length that counts as a frontage (m). Drawing tolerances, not standards. */
const STEP = 4, ON = 0.5, LEAST = 12;

/** Points along the outline of a block, with the side each is on. A side runs on through bends too slight to be a corner. */
function edgePoints(p: Polygon): { at: Pt; side: number; length: number }[] {
  const o = p.outer, n = o.length, out: { at: Pt; side: number; length: number }[] = [];
  const dir = (i: number) => { const a = o[i % n]!, b = o[(i + 1) % n]!; return Math.atan2(b.y - a.y, b.x - a.x); };
  const turn = (i: number) => Math.abs(Math.atan2(Math.sin(dir(i) - dir(i + n - 1)), Math.cos(dir(i) - dir(i + n - 1))));
  const first = Math.max(0, o.findIndex((_, i) => turn(i) > Math.PI / 6));
  let side = 0;
  for (let k = 0; k < n; k++) {
    const i = (first + k) % n, a = o[i]!, b = o[(i + 1) % n]!, l = Math.hypot(b.x - a.x, b.y - a.y), m = Math.max(1, Math.round(l / STEP));
    if (k && turn(i) > Math.PI / 6) side++;
    for (let j = 0; j < m; j++) { const t = (j + 0.5) / m; out.push({ at: { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }, side, length: l / m }); }
  }
  return out;
}

/** How a block meets the streets: the length on each street, and whether its longest side is on one. */
export function streetEdges(p: Polygon, streets: readonly { id: string; points: readonly Pt[] }[], row: readonly Polygon[]): { lengths: number[]; longest: boolean } {
  const near = offset([...row], ON), pts = edgePoints(p), by = new Map<string, number>(), sides = new Map<number, { all: number; on: number }>();
  for (const q of pts) {
    const s = sides.get(q.side) ?? { all: 0, on: 0 };
    s.all += q.length;
    if (near.some((r) => pointInPolygon(q.at, r))) {
      s.on += q.length;
      const street = [...streets].map((x) => ({ id: x.id, d: distToLine(q.at, x.points) })).sort((a, b) => a.d - b.d)[0];
      if (street) by.set(street.id, (by.get(street.id) ?? 0) + q.length);
    }
    sides.set(q.side, s);
  }
  // Opposite sides of a square block are as long as each other: either will do.
  const most = Math.max(0, ...[...sides.values()].map((s) => s.all)), longest = [...sides.values()].some((s) => s.all >= 0.9 * most && s.on > s.all / 2);
  return { lengths: [...by.values()].filter((l) => l >= LEAST), longest };
}

const n0 = (v: number) => Math.round(v).toLocaleString('en-CA');
const plural = (n: number, one: string, many = `${one}s`) => `${n0(n)} ${n === 1 ? one : many}`;

/** Lots by number, the first few and how many more. */
const numbersOf = (lots: ReviewFabric['lots'], ids: readonly string[], most = 6): string => { const n = lots.filter((l) => ids.includes(l.id)).map((l) => l.number); return `${n.slice(0, most).join(', ')}${n.length > most ? ` and ${n.length - most} more` : ''}`; };

export function designReview(doc: ReviewDoc, fabric: ReviewFabric, row: readonly Polygon[]): ReviewItem[] {
  const out: ReviewItem[] = [], rule = (id: string) => resolve(RULES, `design.review.${id}`);
  const say = (id: string, ok: boolean, text: string) => out.push({ id, ok, text, source: rule(id).citation });
  const placed = fabric.placed ?? [], ponds = placed.filter((b) => b.use === 'stormwater'), schools = placed.filter((b) => b.use === 'school');
  const parks = [...fabric.remnants.filter((r) => r.use === 'park').map((r) => r.polygon), ...fabric.openSpace];
  const homes = [...fabric.lots.map((l) => ({ at: centroid(l.polygon.outer), units: l.units })), ...fabric.massings.map((m) => ({ at: centroid(m.polygon.outer), units: m.units })), ...placed.filter((b) => b.homes > 0).map((b) => ({ at: centroid(b.polygon.outer), units: b.homes }))];
  const total = homes.reduce((s, h) => s + h.units, 0);
  if (!total) return [];

  const ways = doc.accessPoints.filter((a) => (a.movement === 'full' || a.movement === 'right-in-right-out')).length, most = rule('access.homes').value;
  if (ways === 1) say('access.homes', total <= most, total <= most ? `${n0(total)} homes use the one way in, within ${most}.` : `${n0(total)} homes use the one way in. Hamilton asks for a second above ${most}; an emergency access does not count.`);

  const lines = walkNetwork(doc, fabric);
  if (!parks.length) say('park.walk', false, 'The plan has no park. Add one to the block list, or say where the nearest one is.');
  else {
    const met = parks.map((p) => streetEdges(p, doc.streets, row)), short = met.filter((m) => m.lengths.length < rule('park.streets').value && !m.longest).length;
    say('park.streets', !short, short ? `${short} of ${plural(parks.length, 'park')} front${short === 1 ? 's' : ''} only one street and not along the longest side, or no street.` : `${parks.length === 1 ? 'The park fronts' : `All ${parks.length} parks front`} two streets, or one along the longest side.`);
    if (lines.length) {
      const graph = buildGraph(lines), usual = rule('park.walk').value, at = homes.map((h) => h.at), best = homes.map(() => Infinity);
      // A park is reached at its edge: a few points round it stand for the outline.
      // Each park serves the walk its municipality gives its type. Odd pieces of green are not the park people walk to where there is a real one.
      const types = townParks(projectTown(doc)).types, real = parks.filter((p) => polygonArea(p) >= neighbourhoodRule('park.min').value), used = (real.length ? real : parks).map((p) => ({ p, type: parkTypeOf(types, polygonArea(p)) }));
      const walks = [...new Set(used.map((u) => u.type?.walk ?? usual))], own = used.find((u) => u.type?.walk != null)?.type;
      for (const { p, type } of used) { const w = type?.walk ?? usual, e = edgePoints(p), gap = Math.max(1, Math.floor(e.length / 6)); for (let i = 0; i < e.length; i += gap) walkDistances(graph, e[i]!.at, at).forEach((d, k) => { if (d - w < best[k]!) best[k] = d - w; }); }
      const far = homes.reduce((s, h, i) => s + (best[i]! > 0 ? h.units : 0), 0);
      const text = walks.length === 1 ? (far ? `${n0(far)} of ${n0(total)} homes are more than a ${walks[0]} m walk from a park.` : `Every home is within a ${walks[0]} m walk of a park.`) : far ? `${n0(far)} of ${n0(total)} homes are farther from every park than the walk set for its type.` : 'Every home is within the walk set for a park of its type.';
      out.push({ id: 'park.walk', ok: !far, text, source: own?.source ?? rule('park.walk').citation });
    }
  }

  const freehold = fabric.lots.filter((l) => l.status !== 'action');
  if (freehold.length) {
    const h = housesOf(fabric.lots), held = new Set(freehold.map((l) => l.id)), name = (ids: string[]) => numbersOf(fabric.lots, ids);
    const none = h.none.filter((id) => held.has(id)), apart = h.apart.filter((id) => held.has(id));
    say('lots.house', !none.length, none.length ? `No house plan fits ${plural(none.length, 'lot')}: ${name(none)}.` : 'Every lot takes a house plan inside its yards.');
    const short = h.short.filter((id) => held.has(id));
    if (short.length) say('lots.house', false, `${plural(short.length, 'shallow lot')} ${short.length === 1 ? 'takes' : 'take'} only a short house, less deep than any plan measured: ${name(short)}.`);
    const few = h.few.filter((id) => held.has(id) && !short.includes(id)), again = repeated(h.houses).filter((id) => held.has(id)), plans = new Set(h.houses.map((x) => x.model)).size;
    if (few.length) say('lots.house', false, `${plural(few.length, 'lot')} ${few.length === 1 ? 'takes' : 'take'} only one house plan, which leaves a builder no choice: ${name(few)}.`);
    if (again.length) say('lots.house', false, `The same house would repeat too often on ${plural(again.length, 'lot')}: ${name(again)}.`);
    if (h.houses.length) say('lots.house', true, `${plural(h.houses.length, 'house')} from ${plural(plans, 'plan')}.`);
    if (apart.length) say('lots.house', false, `${plural(apart.length, 'attached home')} cannot share a whole wall, because the side lot lines are not parallel: ${name(apart)}.`);
  }

  if (fabric.lanes?.length) {
    const served = new Set(fabric.lanes.map((l) => l.zone)), there = fabric.lots.filter((l) => served.has(l.blockId)), off = there.filter((l) => !l.lane);
    say('lots.lane', !off.length, off.length ? `${plural(off.length, 'lot')} in a lane block ${off.length === 1 ? 'does' : 'do'} not reach the lane, so ${off.length === 1 ? 'its driveway crosses' : 'their driveways cross'} the street front: ${off.slice(0, 6).map((l) => l.number).join(', ')}${off.length > 6 ? ` and ${off.length - 6} more` : ''}.` : `${plural(there.length, 'home')} on ${plural(fabric.lanes.length, 'rear lane')}: every garage opens on the lane, and no driveway crosses the street front there.`);
  }

  const green = [...parks, ...ponds.map((b) => b.polygon)];
  if (green.length) {
    const near = offset(green, ON), on = (l: ReviewFabric['lots'][number]) => l.lines.some((x) => x.role === 'rear' && near.some((g) => pointInPolygon({ x: (x.a.x + x.b.x) / 2, y: (x.a.y + x.b.y) / 2 }, g)));
    const backing = fabric.lots.filter(on), backs = backing.length;
    say('lots.onPark', !backs, backs ? `${plural(backs, 'lot backs', 'lots back')} onto a park or pond: ${numbersOf(fabric.lots, backing.map((l) => l.id), 40)}. A street along the edge keeps it public and overlooked.` : 'No lot backs onto a park or pond.');
  }
  for (const b of ponds) {
    const m = streetEdges(b.polygon, doc.streets, row), open = parks.filter((p) => sharedBoundary(b.polygon, [p]) >= LEAST).length, faces = m.lengths.length + open, widest = Math.max(0, ...m.lengths);
    say('pond.frontages', faces >= rule('pond.frontages').value, `The pond has ${plural(faces, 'public frontage')} on streets or parks; Brampton asks for ${rule('pond.frontages').value}.`);
    const need = rule('pond.opening').value;
    say('pond.opening', widest >= need, `The pond opens onto a street for about ${n0(widest)} m; Brampton asks for ${need} m.`);
  }
  for (const b of schools) {
    const m = streetEdges(b.polygon, doc.streets, row), widest = Math.max(0, ...m.lengths), need = rule('school.frontage').value, beside = parks.some((p) => sharedBoundary(b.polygon, [p]) >= LEAST);
    say('school.frontage', widest >= need, `The school fronts a street for about ${n0(widest)} m; the York Region public board asks for ${need} m.`);
    say('school.park', beside, beside ? 'The school is beside a park, so the two can share land.' : 'The school is not beside a park. Beside one, the two can share land.');
  }
  return out;
}
