/**
 * Every piece of land belongs to something. Two things are never left in a plan: a lot that does not reach a street, and
 * land that is part of no lot, block, park, street or lane. A lot larger than wanted is legal, and is preferred to either.
 * Land left over joins the lots it lies against, each taking what lies straight ahead of it between its own side lines, and every lot
 * is measured again by the rules. A lot that breaks a rule is closed into a neighbour where that leaves fewer that do.
 */
import { wedgeOf } from '../generators/lots/lotForm.ts';
import { bounds, bufferLine, closestOnSegment, difference, intersection, union, labelPoint, offsetRound, pointInPolygon, polygonArea, totalArea, type Polygon, type Pt } from '../geometry/index.ts';
import { ahead, ccw, combine, crossings, cutAlong, refused, sharedLength, sharedLine, type Cell } from '../generators/lots/edit.ts';
import { undecided, type HandLots } from '../generators/lots/hand.ts';
import { DEFAULTS, fixedDepth, GROWTH, reaches } from './defaults.ts';
import { widest } from '../geometry/width.ts';
import { LotCache, type Lot } from '../generators/lots/index.ts';
import { cellsOfPlan } from './lotEdits.ts';
import { finishedPlan } from './heldDesigns.ts';
import { computeFabric, layoutRequest, type FabricResult, type PlacedLot } from './subdivide.ts';
import type { RoadResult } from '../generators/roads/index.ts';
import { PAST, pastStreets } from '../generators/lots/depth.ts';
import { noHouseFits } from './planEvaluation.ts';
import { leastPlanDepth } from '../principles/houses.ts';
import { mostGain, nearer, sizeCost, spreadOf, type Sized } from '../principles/lotSize.ts';
import { laneLimit } from '../principles/lanes.ts';
import { designDefault } from '../generators/lots/designDefaults.ts';
import { heldMixes, planTypes, type Doc } from './docmodel.ts';
import { otherBlocks } from './landAccount.ts';
import { parkAsked, yieldFromLayout } from './yieldRun.ts';
import { bestRowCut, type RowWants } from '../principles/rowCut.ts';

export interface Plan { doc: Doc; roads: RoadResult; fabric: FabricResult }
/** The project laid out, as the app lays it. */
export const planOf = (given: Doc): Plan => laidOut(given);
const laidOut = (given: Doc, store?: LotCache): Plan => { const doc: Doc = given.oneTolerance ? given : { ...given, oneTolerance: true }, { roads, request, zones } = layoutRequest(doc); return { doc: { ...doc, zones }, roads, fabric: finishedPlan(request, store) }; };

/** Pieces of land up to this (m2) are rounding between outlines, not land. */
const CRUMB = 0.5;
/** The most times one plan is measured again. */
const MOST = 120;
/** The same where one large lot is opened again. */
const AGAIN = 30;
/** A line two pieces share counts from this length (m). */
const TOUCH = 0.3;
export const unallocated = (f: Pick<FabricResult, 'remnants'>): Polygon[] => f.remnants.filter((r) => undecided(r) && polygonArea(r.polygon) > CRUMB).map((r) => r.polygon);
/** Lots with no line on a street. */
export const noStreet = (lots: readonly Pick<Lot, 'lines'>[]): number => lots.filter((l) => !l.lines.some((x) => x.role === 'front' && Math.hypot(x.a.x - x.b.x, x.a.y - x.b.y) > TOUCH)).length;
const failing = (f: Pick<FabricResult, 'lots'>) => f.lots.filter((l) => l.status === 'action' || l.violations.some((v) => !v.unconfirmed));
/** Whether a house fits, remembered by the lot's own shape and lines: one trial changes a lot or two, and the rest are asked again. */
const known = new Map<string, boolean>();
const noHouse = (l: PlacedLot): boolean => {
  const key = JSON.stringify([l.typology, l.status, l.lines.map((x) => [x.a.x, x.a.y, x.b.x, x.b.y, x.role, x.setback, x.open, x.lane ?? '']), l.envelope?.outer.map((q) => [q.x, q.y]) ?? null]); let v = known.get(key);
  if (v === undefined) { if (known.size > 20_000) known.clear(); known.set(key, (v = noHouseFits(l))); }
  return v;
};
const empty = (f: Pick<FabricResult, 'lots'>) => f.lots.filter(noHouse).length;
interface Part { r: Pt[]; /** The piece of the plan it was cut from. */ from: number }
export interface Allocated { plan: Plan; was: { land: number; failing: number }; now: { land: number; failing: number; noStreet: number }; /** Lots that took land. */ lots: number; largest: number; /** Kept blocks with no way to a street. */ landlocked?: string[]; /** What each kept block took: its area as drawn, the land it took (m2), that as a share of it, and whether it is within what it may grow. */ joined?: { id: string; use: string; area: number; took: number; share: number; within: boolean; /** Of what it took, its way to its street (m2). */ way?: number }[] }

/** The plan with a set of hand-shaped lots over it, measured by the rules without dividing anything again. */
/** The lanes and walkways of trial plans already worked out. A trial moves lots and rarely what these are read from, and working them out again was most of the time on a block with a lane. */
const worked = new LotCache(200);
/** A trial plan laid out from its project, with the blocks and lanes an earlier trial finished taken from the store. */
const tried = (doc: Doc): Plan => laidOut(doc, worked);
function over(p: Plan, hand: HandLots): FabricResult {
  const { designs: _, ...q } = layoutRequest({ ...p.doc, handLots: hand }).request, { lots, remnants, lanes, walkways, openSpace } = p.fabric;
  return computeFabric({ ...q, as: { lots, remnants, lanes, walkways, openSpace, hand: true as const } }, worked);
}

export { GROWTH };
/** The least width of a kept block's way to its street (m): a design setting. */
export const WAY = 6;
const EDGE = /-edge\d*$/, base = (id: string) => id.replace(EDGE, '');
/** A block larger than it was drawn by no more than this share has taken in rounding, not land. */
const SAME = 0.01;
/** The kept blocks of a plan: the area each was drawn with, and what it has taken since (m2), in the first layout as well as here. */
function kept(p: Plan): Map<string, { use: string; area: number; joined: number; /** Of that, its way to its street: access, not growth. */ way: number }> {
  const out = new Map<string, { use: string; area: number; joined: number; /** Of that, its way to its street: access, not growth. */ way: number }>();
  for (const r of p.fabric.remnants) if (r.use && r.planned) { const id = base(r.planned), o = out.get(id) ?? { use: r.use, area: 0, joined: 0, way: 0 }; if (EDGE.test(r.planned) && p.doc.planned.find((x) => x.id === r.planned)?.way) o.way += polygonArea(r.polygon); o[EDGE.test(r.planned) ? 'joined' : 'area'] += polygonArea(r.polygon); out.set(id, o); }
  for (const [id, o] of out) { const b = p.doc.planned.find((x) => x.id === id), drawn = b ? polygonArea({ outer: [...b.ring], holes: [] }) : 0; if (drawn && o.area > drawn * (1 + SAME)) { o.joined += o.area - drawn; o.area = drawn; } }
  return out;
}
/** The land a kept block may still take (m2), its way to its street counted. */
const ownRoom = (p: Plan, id: string, growth: number): number => { const k = kept(p).get(id); return k ? growth * k.area - k.joined : 0; };
/** The same for land that is not its way: a park takes none where the plan has more parkland than it has to, past the same share (SPEC 27.B1). */
const roomIn = (p: Plan, id: string, growth: number): number => { const own = ownRoom(p, id, growth); return kept(p).get(id)?.use === 'park' ? Math.min(own, spareFor(p, growth)) : own; };
const spares = new WeakMap<object, Map<number, number>>();
/** The parkland a plan may still add (m2). Where no figure is asked for, a park as drawn is its own requirement. */
function spareFor(p: Plan, growth: number): number {
  const of = spares.get(p.fabric) ?? new Map<number, number>(), had = of.get(growth); if (had !== undefined) return had;
  const { has, needs } = parklandOf(p), v = needs ? (1 + growth) * needs.area - has : Infinity; spares.set(p.fabric, of.set(growth, v)); return v;
}
/** New pieces of kept blocks, each written down with the block it belongs to. The block's own outline does not change. */
function joined(doc: Doc, pieces: readonly { id: string; ring: readonly Pt[] }[], way = false): Doc {
  const of = new Map(doc.planned.map((b) => [b.id, b])), used = new Set(of.keys()), out = pieces.map(({ id, ring }) => { let n = 0, name = `${id}-edge`; while (used.has(name)) name = `${id}-edge${++n}`; used.add(name); return { ...of.get(id)!, id: name, ring: [...ring], keep: true as const, ...(way ? { way: true as const } : {}) }; });
  return { ...doc, planned: [...doc.planned, ...out] };
}
const middleOf = (r: readonly Pt[]): Pt => labelPoint({ outer: [...r], holes: [] });
/** The kept block a piece of land lies along the most. */
const besideBlock = (p: Plan, s: Polygon) => p.fabric.remnants.filter((r) => r.use && r.planned).map((r) => ({ id: base(r.planned!), use: r.use!, ring: r.polygon.outer, l: sharedLength(ccw([...s.outer]), ccw([...r.polygon.outer])) })).filter((x) => x.l > TOUCH).sort((x, y) => y.l - x.l)[0];
/** Land left over beside kept blocks goes with them, the smallest pieces first, as far as each may grow. */
function joinWithin(a: Allocated, relay: Relay, growth: number, uses: (use: string) => boolean): Allocated {
  const room = new Map<string, number>(), take: { id: string; ring: readonly Pt[] }[] = [];
  for (const s of unallocated(a.plan.fabric).sort((x, y) => polygonArea(x) - polygonArea(y))) {
    const by = besideBlock(a.plan, s); if (!by || !uses(by.use)) continue; const has = room.get(by.id) ?? roomIn(a.plan, by.id, growth), size = polygonArea(s);
    if (size <= has) { room.set(by.id, has - size); take.push({ id: by.id, ring: s.outer }); }
  }
  if (!take.length) return a;
  try { const then = share(relay(joined(a.plan.doc, take)), relay); return then.now.land < a.now.land && then.now.failing <= a.now.failing && then.now.noStreet === 0 ? { ...then, was: a.was } : a; } catch { return a; }
}
/** The part of a piece that fits in an area, along a direction: from one end (0), from the other (1), or from its middle (2), which leaves the rest to both sides. */
type End = 0 | 1 | 2;
const ENDS: readonly End[] = [0, 1, 2];
function fitted(s: Polygon, u: Pt, room: number, end: End): Polygon | null {
  if (room < CRUMB) return null; if (polygonArea(s) <= room) return s;
  const at = s.outer.map((q) => q.x * u.x + q.y * u.y), off = s.outer.map((q) => q.y * u.x - q.x * u.y), a = Math.min(...at), b = Math.max(...at), c = Math.min(...off) - 1, d = Math.max(...off) + 1, q = (x: number, y: number): Pt => ({ x: u.x * x - u.y * y, y: u.y * x + u.x * y });
  const part = (v: number) => { const [f, g] = end === 0 ? [a - 1, a + v] : end === 1 ? [b - v, b + 1] : [(a + b - v) / 2, (a + b + v) / 2]; return intersection([s], [{ outer: ccw([q(f!, c), q(g!, c), q(g!, d), q(f!, d)]), holes: [] }]); };
  let lo = 0, hi = b - a; for (let i = 0; i < 40; i++) { const m = (lo + hi) / 2; if (totalArea(part(m)) <= room) lo = m; else hi = m; }
  const got = part(lo); return got.length === 1 ? got[0]! : null;
}
/** The side of a block's outline a piece of land lies along the most, as a direction. */
function along(ring: readonly Pt[], s: Polygon): Pt | null {
  const line = sharedLine(ccw([...s.outer]), ccw([...ring])); if (!line || line.length < 2) return null;
  const e = line.slice(1).map((b, i) => ({ a: line[i]!, b, l: Math.hypot(b.x - line[i]!.x, b.y - line[i]!.y) })).sort((x, y) => y.l - x.l)[0]!; return e.l > TOUCH ? { x: (e.b.x - e.a.x) / e.l, y: (e.b.y - e.a.y) / e.l } : null;
}
/** Past any block (m): the length of a construction line, not a standard. */
const FAR = 1000;
/** Other plans for land left between a kept block and a rear lane or a row, before its lots are shared out again. */
function otherPlans(p: Plan, left: readonly Polygon[], growth: number): Doc[] {
  const out: Doc[] = [];
  for (const s of left) {
    const by = besideBlock(p, s), u = by && along(by.ring, s); if (!by || !u) continue; const at = middleOf(s.outer), room = roomIn(p, by.id, growth);
    // A park takes what it may from one end of the land, and the lots beside take the rest.
    if (PARK(by.use)) for (const end of ENDS) { const g = fitted(s, u, room, end); if (g && g !== s) out.push(joined(p.doc, [{ id: by.id, ring: g.outer }])); }
    // A rear lane beside it is moved toward the block: up to it, a little short of it, and only as far as leaves what the block may take.
    for (const l of p.fabric.lanes) {
      if (!l.polygon.some((g) => sharedLength(ccw([...s.outer]), ccw([...g.outer])) > TOUCH)) continue;
      const c = l.centreline, k = c.slice(1).map((b, i) => ({ a: c[i]!, b, d: closestOnSegment(at, c[i]!, b).dist })).sort((x, y) => x.d - y.d)[0]!, len = Math.hypot(k.b.x - k.a.x, k.b.y - k.a.y), off = (q: Pt) => ((k.b.x - k.a.x) * (q.y - k.a.y) - (k.b.y - k.a.y) * (q.x - k.a.x)) / len, side = Math.sign(off(at));
      const gap = Math.min(...by.ring.map((q) => off(q) * side).filter((v) => v > 0)) - l.width / 2, least = (polygonArea(s) - Math.max(0, room)) / (polygonArea(s) / Math.max(gap, 1));
      for (const far of [...new Set([gap, gap - 1, gap - 2, least].map((v) => Math.floor(v * 100 + 1e-6) / 100))]) {
        if (far < 0.5 || far > gap) continue; const d = laneMoved(p, l.id, side * far); if (!d) continue;
        // What still lies between the block and the lane is known before a lot is drawn, so the block takes its part of it first.
        const ring = ccw([...by.ring]), n = { x: -u.y, y: u.x }, on = ring.map((q) => q.x * u.x + q.y * u.y), up = ring.map((q) => q.x * n.x + q.y * n.y), mid = (Math.min(...up) + Math.max(...up)) / 2, to = mid + Math.sign(at.x * n.x + at.y * n.y - mid) * FAR, q = (x: number, y: number): Pt => ({ x: u.x * x + n.x * y, y: u.y * x + n.y * y }), a = Math.min(...on), b = Math.max(...on);
        const strip: Polygon = { outer: ccw([q(a, mid), q(b, mid), q(b, to), q(a, to)]), holes: [] };
        const lanes = d.areaMixes[d.areaMixes.length - 1]!.arrange!.lanes.flatMap((x) => bufferLine(x.line, x.width / 2)), pocket = difference(intersection([strip], p.roads.blocks), [...lanes, ...p.fabric.remnants.filter((r) => r.use).map((r) => r.polygon)]).find((g) => sharedLength(ccw([...g.outer]), ring) > TOUCH);
        const parts = pocket ? ENDS.map((end) => fitted(pocket, u, room, end)).filter((g): g is Polygon => !!g && polygonArea(g) > CRUMB) : [];
        if (!parts.length || polygonArea(pocket!) > room) out.push(d);
        for (const g of new Set(parts)) out.push(joined(d, [{ id: by.id, ring: g.outer }]));
      }
    }
  }
  return out;
}
const PARK = (use: string) => use === 'park', ANY = () => true, LAST = new Set(['stormwater', 'school']);
const behind = new WeakMap<object, number>();
/** A lot's land that is not straight behind its own street lines (m2): what lies behind a neighbour. */
function asideOf(l: PlacedLot): number {
  let v = behind.get(l); if (v !== undefined) return v;
  const box = bounds(l.polygon.outer), far = Math.hypot(box.maxX - box.minX, box.maxY - box.minY) + 1, ring = ccw([...l.polygon.outer]);
  // Each street line carried back at right angles across the lot. Lots run counter-clockwise, so their land is on the left of a line taken that way round.
  const own = l.lines.filter((x) => x.role === 'front' || x.role === 'secondFront' || x.role === 'exteriorSide').flatMap(({ a, b }) => {
    const d = Math.hypot(b.x - a.x, b.y - a.y); if (d <= TOUCH) return []; const m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, n = { x: -(b.y - a.y) / d, y: (b.x - a.x) / d }, s = pointInPolygon({ x: m.x + n.x * 0.05, y: m.y + n.y * 0.05 }, l.polygon) ? 1 : -1, to = (q: Pt) => ({ x: q.x + n.x * s * far, y: q.y + n.y * s * far });
    return [{ outer: ccw([a, b, to(b), to(a)]), holes: [] }];
  });
  v = own.length ? totalArea(difference([{ outer: ring, holes: [] }], own)) : l.area; behind.set(l, v = v < CRUMB ? 0 : v); return v;
}
/** What a lot of its kind wants: the width the rules or the project ask for, and more where its area asks for more, by the depth it aims for. A corner lot is wider by the yard on its side street and the corner itself, as the lots are cut. */
export function wantsOf(l: PlacedLot, doc: Doc): { width: number; deep: number; /** What its corner adds to its width (m). */ corner: number; leastArea: number } {
  const t = planTypes(doc).find((x) => x.id === l.typology), deep = Math.min(doc.maxLotDepth ?? Infinity, l.lane ? laneLimit('lotDepth.target') : t?.targetDepth ?? DEFAULTS.lotDepth);
  const along = l.lines.filter((x) => x.role === 'exteriorSide'), sides = l.corner ? (along.length && !doc.bySize ? along : l.lines.filter((x) => x.role === 'exteriorSide' || x.role === 'secondFront')).map((x) => x.setback) : [], yard = Math.min(...l.lines.filter((x) => x.role === 'interiorSide').map((x) => x.setback)), corner = sides.length ? Math.max(0, Math.max(...sides) - (Number.isFinite(yard) ? yard : 0)) + designDefault('design.lot.cornerExtra') : 0;
  return { width: Math.max(l.requirements.frontage?.value ?? 0, t?.targetFrontage ?? 0), deep, corner, leastArea: l.requirements.area?.value ?? 0 };
}
const wedges = new WeakMap<object, number>(); const wedgeFor = (l: PlacedLot): number => { let v = wedges.get(l); if (v === undefined) { v = wedgeOf(l); wedges.set(l, v); } return v; };
/** A lot beside the size its kind of home wants. */
export function sizedOf(l: PlacedLot, doc: Doc): Sized {
  const w = wantsOf(l, doc); return { area: l.area, aside: asideOf(l), wedge: doc.bySize ? 0 : wedgeFor(l) + longOf(l), wanted: Math.max(1, w.deep * (w.width + w.corner), w.leastArea) };
}
/** Deeper for its front than a lot may be by Plot's own setting (`design.lot.depthToWidth`), which lots cut in rows are held to. A corner lot is not. */
export const tooDeep = (l: Pick<Lot, 'corner' | 'frontage' | 'depth'>): boolean => !l.corner && l.frontage > 0 && l.depth / l.frontage > designDefault('design.lot.depthToWidth') + 1e-3;
/** The land of a plan that lies past that depth (m2). Land, and not lots, so that one lot far past it is not taken for better than three just past it. */
const longOf = (l: Pick<Lot, 'corner' | 'frontage' | 'depth' | 'area'>): number => (tooDeep(l) ? l.area * (1 - (designDefault('design.lot.depthToWidth') * l.frontage) / l.depth) : 0);
const deeper = (f: Pick<FabricResult, 'lots'>) => Math.round(f.lots.reduce((n, l) => n + longOf(l), 0));
const outline = (l: PlacedLot) => `${l.typology}|${l.polygon.outer.map((q) => `${Math.round(q.x * 100)},${Math.round(q.y * 100)}`).sort().join(' ')}`;
/** Whether two plans have the same lots and the same lanes. */
function sameLots(a: Plan, b: Plan): boolean { const c = changedLots(a, b), lanes = (p: Plan) => JSON.stringify(p.fabric.lanes.map((l) => l.polygon)); return !c.a.length && !c.b.length && lanes(a) === lanes(b); }
/** The lots two plans of one site do not share, each beside the size it wants. A lot both have says nothing about which is better. */
export function changedLots(a: Plan, b: Plan): { a: Sized[]; b: Sized[] } {
  const only = (p: Plan, q: Plan) => { const has = new Set(q.fabric.lots.map(outline)); return p.fabric.lots.filter((l) => !has.has(outline(l))).map((l) => sizedOf(l, p.doc)); };
  return { a: only(a, b), b: only(b, a) };
}
const beyond = (l: PlacedLot, p: Plan, most: number): number => pastStreets(l, p.roads.row, most);
/** Lots with land past a depth the person fixed, but for those they drew (SPEC 27.A2). */
export const pastFixed = (p: Plan, drawn: readonly string[] = []): number => { const most = fixedDepth(p.doc); return most === null ? 0 : p.fabric.lots.filter((l) => !l.accepted && !(l.hand && drawn.includes(l.hand)) && beyond(l, p, most) > PAST).length; };
/** Which of two plans of one site is better: fewest lots past a depth the person fixed, then fewest failures (a lot that breaks a rule, has no street or holds no house, and a piece of land left), then the least land left, then the least land in lots too deep for their front, then the least land added to a pond or a school, which takes land only as a last resort (SPEC 27.B2), then the lots that differ nearer the size they want. The one comparison every choice here is made by. */
export const lessOf = (a: Allocated, b: Allocated, /** Off while land is still being placed: those steps move lot lines one at a time, and the rows are cut to the limit after them. */ slim = true): boolean => {
  const rank = (x: Allocated) => [pastFixed(x.plan), x.now.failing + x.now.noStreet + empty(x.plan.fabric) + unallocated(x.plan.fabric).length, Math.round(x.now.land), slim && x.plan.doc.bySize ? deeper(x.plan.fabric) : 0, Math.round([...kept(x.plan).values()].reduce((n, k) => n + (LAST.has(k.use) ? k.joined : 0), 0))], d = rank(a).reduce((n, v, i) => n || v - rank(b)[i]!, 0); if (d) return d < 0;
  const c = changedLots(a.plan, b.plan); return nearer(c.a, c.b);
};
/**
 * Land goes to lots first. What no lot can hold goes with the park beside it, as far as the park may grow. Past that, or beside any other
 * kept block, the rear lane along it is moved so that the lots across the lane take it. Then what is left goes with the block, within the same limit.
 */
function placed(p: Plan, relay: Relay, growth: number): Allocated {
  let best = joinWithin(share(p, relay), relay, growth, PARK); if (best.now.land < CRUMB) return best;
  for (const doc of otherPlans(best.plan, unallocated(best.plan.fabric), growth)) {
    let q: Plan; try { q = relay(doc); } catch { continue; }
    // Taken only if it comes out the same laid out from its saved form.
    const a = joinWithin(share(q, relay), relay, growth, ANY), sure = lessOf(a, best, false) ? confirmed(a, q, relay) : null; if (sure) best = { ...sure, was: best.was };
  }
  return best.now.land < CRUMB ? best : joinWithin(best, relay, growth, ANY);
}
type Relay = (doc: Doc) => Plan;
/**
 * The land shared out from two beginnings, and the better end kept. One is the plan as laid out, shared out by the size of its lots and
 * then carried on with their shape counted as well. The other is laid out with shape counted from the first cut and street corners drawn
 * even. Every step is kept only where the plan is better for it, so no plan is the worse for counting shape (SPEC 26.20).
 */
export function allocateAll(given: Plan, relay: Relay = tried, growth = GROWTH): Allocated {
  const was = { land: unallocated(given.fabric).reduce((n, x) => n + polygonArea(x), 0), failing: failing(given.fabric).length }, locked = new Set(given.doc.handLots.cells.map((c) => c.id));
  const { shapeFirst, ...plain } = given.doc, sized = { ...plain, bySize: true };
  const old = allocated(shapeFirst ? relay(sized) : { ...given, doc: { ...given.doc, bySize: true } }, relay, growth, locked), { bySize: _, ...doc } = old.plan.doc, from = { ...old, plan: { ...old.plan, doc } };
  let best = refined(from, from.plan, relay, locked);
  if (shapeFirst || wanting(given)) try {
    const a = allocated(shapeFirst ? given : relay({ ...given.doc, shapeFirst: true }), relay, growth, locked);
    if (noStreet(a.plan.fabric.lots) <= noStreet(best.plan.fabric.lots) && !lessOf(best, a)) best = a;
  } catch { /* the plan as laid out stands */ }
  return { ...best, was, largest: Math.max(0, ...best.plan.fabric.lots.map((l) => l.area)), landlocked: landlocked(best.plan).map((b) => b.id), joined: [...kept(best.plan)].filter(([, k]) => k.joined > CRUMB).map(([id, k]) => ({ id, use: k.use, area: k.area, took: k.joined, share: k.joined / k.area, within: k.joined <= growth * k.area + CRUMB && (k.use !== 'park' || k.joined - k.way < CRUMB || spareFor(best.plan, growth) > -CRUMB), ...(k.way ? { way: k.way } : {}) })) };
}
/** Whether a plan has anything a second start could put right: land left, a lot that fails, one far over the size it wants, or one nearer a triangle than a plain lot. A sound plan is left as it is. */
const wanting = (p: Plan): boolean => unallocated(p.fabric).length > 0 || failing(p.fabric).length > 0 || p.fabric.lots.some((l) => { const z = sizedOf(l, p.doc); return z.area > (1 + WORTH) * z.wanted || wedgeOf(l) > l.area * POINTED; });
/** The land a lot is short of a plain rectangle by, as a share of its own area, from which it is nearer a triangle than a plain lot: three quarters of the rectangle filled. */
const POINTED = 1 / 3;
/** One beginning taken to its end. */
function allocated(given: Plan, relay: Relay, growth: number, locked: ReadonlySet<string>): Allocated {
  const p = toStreet(given, relay, growth); let best = refined(placed(p, relay, growth), p, relay, locked);
  // The same with its rows and lanes placed to reach all of the land (SPEC 27.A2, A3). Each start is taken to its end, and the better end is kept: a better start can come to a worse one.
  // Tried where land is left, or where rear lanes may be placed and a lot is far over the size it wants.
  const far = () => p.doc.principles.lanes.on && p.fabric.lots.some((l) => { const z = sizedOf(l, p.doc); return z.area > (1 + WORTH) * z.wanted; });
  if (!p.doc.allLand && (unallocated(p.fabric).length || far())) {
    const doc = { ...p.doc, allLand: true }; let q: Plan | null = null; if (reaches(doc)) try { q = relay(doc); } catch { /* the plan as it was stands */ }
    if (q && noStreet(q.fabric.lots) === 0 && !sameLots(q, p)) { const a = refined(placed(q, relay, growth), q, relay, locked); if (lessOf(a, best)) best = a; }
  }
  return best;
}
/** The stretch a street is read by when a row is cut (m), the most lots cut again together, the most plans measured for one plan and the most in one round: search limits, not standards. */
const STRETCH = 0.5, TOGETHER = 6, CUTS = 120, ROUND = 8;
interface Front { l: PlacedLot; c: Cell; a: Pt; b: Pt }
/** The lots along each straight street line, in order. A lot on two streets is in two rows. */
function rowsOf(p: Plan, locked: ReadonlySet<string>): Front[][] {
  const cells = cellsOfPlan(p.fabric, p.doc.handLots), street = (a: Pt, b: Pt) => { const l = Math.hypot(b.x - a.x, b.y - a.y), q = { x: (a.x + b.x) / 2 + ((b.y - a.y) / l) * 0.05, y: (a.y + b.y) / 2 - ((b.x - a.x) / l) * 0.05 }; return p.roads.row.some((s) => pointInPolygon(q, s)); };
  const fronts = p.fabric.lots.flatMap((l): Front[] => {
    const c = cells.get(l.id); if (!c || l.accepted || locked.has(c.id)) return [];
    const r = ccw([...c.ring]), n = r.length, on = r.map((a, i) => { const b = r[(i + 1) % n]!; return Math.hypot(b.x - a.x, b.y - a.y) > TOUCH && street(a, b); }), out: Front[] = [];
    r.forEach((a, i) => { if (!on[i]) return; const b = r[(i + 1) % n]!, last = out[out.length - 1]; if (last && last.b === a && straight(last.a, last.b, b)) last.b = b; else out.push({ l, c, a, b }); });
    const z = out[out.length - 1]; if (out.length > 1 && z!.b === out[0]!.a && straight(z!.a, z!.b, out[0]!.b)) { out[0]!.a = z!.a; out.pop(); } return out;
  }).filter((f) => Math.hypot(f.b.x - f.a.x, f.b.y - f.a.y) > 1);
  const next = (f: Front) => fronts.find((g) => g !== f && Math.hypot(g.a.x - f.b.x, g.a.y - f.b.y) < TOUCH && straight(f.a, f.b, g.b)), after = new Map(fronts.map((f) => [f, next(f)])), led = new Set(after.values());
  return fronts.filter((f) => !led.has(f)).map((f) => { const row = [f]; for (let g = after.get(f); g && !row.includes(g); g = after.get(g)) row.push(g); return row; });
}
/**
 * A lot that runs on behind its neighbours gives up that land: each neighbour takes what lies straight behind it, between its own side
 * lines. The one rear yard of the lot comes square again, and the land is spread over the row (SPEC 27.A3).
 */
function handedOn(c: Cell, fs: readonly Front[], two: Pt[][], key: string, fronts: ReadonlyMap<Cell, Front[]>, sizes: ReadonlyMap<Cell, Sized>, /** A lot beside it on the street that no house fits, which joins what the lot keeps. */ bare?: Front): { gain: number; fixes: number; key: string; used: Set<string>; cells: () => Cell[] | null }[] {
  const [keep, give] = [0, 1].map((k) => [two[k]!, two[1 - k]!] as const).find(([a, b]) => fs.some((f) => inFront(a, f).long > 1) && !fs.some((f) => inFront(b, f).long > TOUCH)) ?? []; if (!keep || !give) return [];
  const takes = new Map<Cell, Pt[]>(), area = (r: readonly Pt[]) => polygonArea({ outer: [...r], holes: [] }); let land = [ccw([...give])];
  for (let i = 0; i < 40 && land.length; i++) {
    const o = land.shift()!, by = [...fronts.keys()].filter((x) => x !== c && x !== bare?.c).map((x) => ({ x, r: takes.get(x) ?? ccw([...x.ring]) })).map((x) => ({ ...x, l: sharedLength(x.r, o) })).filter((x) => x.l > TOUCH).sort((x, y) => y.l - x.l)[0], line = by && sharedLine(by.r, o); if (!by || !line) return [];
    const got = ahead(by.r, o, line), j = combine([{ ...by.x, ring: by.r }, { id: 'land', ring: ccw([...got.front]), typology: null }]); if (refused(j)) return []; takes.set(by.x, ccw([...j.cells[0]!.ring])); land = [...got.rest.map((r) => ccw([...r])).filter((r) => area(r) > 1e-3), ...land];
  }
  if (land.length || !takes.size) return [];
  let own: Pt[] = keep; if (bare) { const j = combine([{ ...c, ring: ccw([...keep]) }, bare.c]); if (refused(j)) return []; own = ccw([...j.cells[0]!.ring]); }
  const z = sizes.get(c)!, before = [z, ...(bare ? [sizes.get(bare.c)!] : []), ...[...takes.keys()].map((x) => sizes.get(x)!)], after = [{ area: area(own), wanted: z.wanted }, ...[...takes].map(([x, r]) => ({ area: area(r), wanted: sizes.get(x)!.wanted }))], gain = spreadOf(before).cost - spreadOf(after).cost, fixes = [fs[0]!.l, ...(bare ? [bare.l] : [])].filter(noHouse).length; if (!fixes && gain < WORTH * z.wanted) return [];
  const made = (r: Pt[], f: readonly Front[]) => cellAt(r, f.map((x) => inFront(r, x)).sort((x, y) => y.long - x.long)[0]!.at, f[0]!.l.typology);
  return [{ gain, fixes, key: `behind|${outline(fs[0]!.l)}|${[...(bare ? [bare.l] : []), ...[...takes.keys()].map((x) => fronts.get(x)![0]!.l)].map(outline).join('/')}|${key}`, used: new Set([c.id, ...(bare ? [bare.c.id] : []), ...[...takes.keys()].map((x) => x.id)]), cells: () => [made(own, fs), ...[...takes].map(([x, r]) => made(r, fronts.get(x)!))] }];
}
const byLot = (fs: readonly Front[]): Map<Cell, Front[]> => { const m = new Map<Cell, Front[]>(); for (const f of fs) m.set(f.c, [...(m.get(f.c) ?? []), f]); return m; };
const cellAt = (ring: Pt[], q: Pt, typology: string): Cell => ({ id: `row-${Math.round(q.x * 10)}-${Math.round(q.y * 10)}`, ring, typology, front: q });
/** The longest stretch of a street front that lies along an outline, and its middle. */
function inFront(r: readonly Pt[], f: Front): { long: number; at: Pt } {
  const l = Math.hypot(f.b.x - f.a.x, f.b.y - f.a.y), u = { x: (f.b.x - f.a.x) / l, y: (f.b.y - f.a.y) / l }, t = (q: Pt) => (q.x - f.a.x) * u.x + (q.y - f.a.y) * u.y, off = (q: Pt) => Math.abs((q.y - f.a.y) * u.x - (q.x - f.a.x) * u.y); let long = 0, at = f.a;
  r.forEach((a, i) => { const b = r[(i + 1) % r.length]!; if (off(a) > TOUCH || off(b) > TOUCH) return; const x = Math.max(0, Math.min(t(a), t(b))), y = Math.min(l, Math.max(t(a), t(b))); if (y - x > long) { long = y - x; at = { x: f.a.x + (u.x * (x + y)) / 2, y: f.a.y + (u.y * (x + y)) / 2 }; } }); return { long, at };
}
/** An outline without the places it runs out along a line and back again, which hold no land. */
function withoutSpikes(r: readonly Pt[]): Pt[] {
  const o = [...r]; for (let i = 0, same = 0; o.length > 2 && same < o.length;) {
    const n = o.length, a = o[(i + n - 1) % n]!, b = o[i % n]!, c = o[(i + 1) % n]!, l = Math.hypot(b.x - a.x, b.y - a.y), m = Math.hypot(c.x - b.x, c.y - b.y);
    if (l < 1e-6 || m < 1e-6 || ((b.x - a.x) * (c.x - b.x) + (b.y - a.y) * (c.y - b.y)) / (l * m) < -1 + 1e-9) { o.splice(i % n, 1); same = 0; i = (i + o.length - 1) % o.length; } else { same++; i = (i + 1) % n; }
  } return o;
}
/** An outline cut in two from each of its inward corners, straight on along either side that meets there. */
function turns(ring: Pt[]): [Pt[][], string][] {
  const n = ring.length, out: [Pt[][], string][] = [];
  // Points along a straight side are no corners.
  const bent = ring.filter((c, i) => !straight(ring[(i + n - 1) % n]!, c, ring[(i + 1) % n]!));
  bent.forEach((c, i) => {
    const a = bent[(i + bent.length - 1) % bent.length]!, b = bent[(i + 1) % bent.length]!, l = Math.hypot(c.x - a.x, c.y - a.y), m = Math.hypot(b.x - c.x, b.y - c.y); if (l < 2 || m < 2 || ((c.x - a.x) * (b.y - c.y) - (c.y - a.y) * (b.x - c.x)) / (l * m) > -0.5) return;
    for (const d of [{ x: (c.x - a.x) / l, y: (c.y - a.y) / l }, { x: (c.x - b.x) / m, y: (c.y - b.y) / m }]) {
      const hit = crossings(ring, c, { x: c.x + d.x * FAR, y: c.y + d.y * FAR }).find((q) => q.t > 1), two = hit && cutAlong(ring, [c, hit.p]); if (two) out.push([two.map((r) => ccw([...r])), `${c.x.toFixed(1)},${c.y.toFixed(1)}>${hit.p.x.toFixed(1)},${hit.p.y.toFixed(1)}`]);
    }
  });
  // Two parts of a lot that meet only along a line with no width between them are two pieces, whatever its outline says.
  const seen = new Set<number>(), size = (r: readonly Pt[]) => polygonArea({ outer: ccw([...r]), holes: [] }); ring.forEach((c, i) => ring.forEach((a, j) => {
    if (j === i || (j + 1) % n === i || (i + 1) % n === j) return; const b = ring[(j + 1) % n]!, q = closestOnSegment(c, a, b); if (q.dist > TOUCH) return;
    const go = (from: number, to: number) => { const o: Pt[] = []; for (let k = from; ; k = (k + 1) % n) { o.push(ring[k]!); if (k === to) return o; } }, two = [withoutSpikes([...go(i, j), q.pt]), withoutSpikes([q.pt, ...go((j + 1) % n, i)])]; if (two.some((r) => r.length < 3)) return; const [x, y] = two.map(size) as [number, number], k = Math.round(Math.min(x, y)); if (k < 5 || seen.has(k)) return; seen.add(k); out.push([two.map((r) => ccw([...r])), `pinch ${c.x.toFixed(1)},${c.y.toFixed(1)}`]);
  })); return out;
}
/** Whether a third place is straight on from two, to within what two outlines of one line can differ by. */
const straight = (a: Pt, b: Pt, c: Pt): boolean => { const l = Math.hypot(b.x - a.x, b.y - a.y), m = Math.hypot(c.x - b.x, c.y - b.y); return ((b.x - a.x) * (c.x - b.x) + (b.y - a.y) * (c.y - b.y)) / (l * m) > 0.99995; };
/**
 * Rows cut again at the widths that suit their lots best (SPEC 27.A4a). One lot too wide is divided, a lot no house fits or one too deep for
 * its front is cut again with the lots beside it, and uneven lots are evened out. Each run of neighbours on one straight street line is read
 * as a depth behind each stretch of it, and the best cut is found exactly (`bestRowCut`). The most promising are measured by the rules and
 * with the house plans, and one is kept only where the plan comes out better by the one comparison.
 */
export function recutRows(from: Allocated, { locked, less, tried }: { locked: ReadonlySet<string>; less: (a: Allocated, b: Allocated) => boolean; tried: Set<string> }): Allocated {
  let best = from, runs = 0; const ratio = designDefault('design.lot.depthToWidth'), types = planTypes(from.plan.doc).map((t) => t.id);
  for (let again = true; again && runs < CUTS;) {
    again = false; const p = best.plan, quick = measured(p), own = p.doc.handLots, rows = rowsOf(p, locked), ways: { gain: number; fixes: number; key: string; used: Set<string>; cells: () => Cell[] | null }[] = [];
    for (const row of rows) for (let i = 0; i < row.length; i++) for (let j = i; j < Math.min(row.length, i + TOGETHER); j++) {
      const part = row.slice(i, j + 1), ls = part.map((f) => f.l), first = ls[0]!; if (!!ls[j - i]!.lane !== !!first.lane) break;
      if (new Set(ls).size < ls.length) break; const bad = ls.filter((l) => noHouse(l) || tooDeep(l) || l.status === 'action').length, mixed = ls.some((l) => l.typology !== first.typology); if (mixed && !bad) continue;
      const ring = part.length === 1 ? ccw([...part[0]!.c.ring]) : (() => { const m = combine(part.map((f) => f.c)); return refused(m) ? null : ccw([...m.cells[0]!.ring]); })(); if (!ring) break;
      const a = part[0]!.a, b = part[j - i]!.b, len = Math.hypot(b.x - a.x, b.y - a.y), u = { x: (b.x - a.x) / len, y: (b.y - a.y) / len }, n = Math.max(1, Math.round(len / STRETCH)), step = len / n, place = (s: number, t: number): Pt => ({ x: a.x + u.x * s - u.y * t, y: a.y + u.y * s + u.x * t });
      const back = (s: number) => crossings(ring, place(s, 0), place(s, FAR)).find((c) => c.t > TOUCH) ?? null, depths = Array.from({ length: n }, (_, k) => back((k + 0.5) * step)?.t ?? 0);
      const now = spreadOf(ls.map((l) => sizedOf(l, p.doc))).cost, road = (q: Pt) => p.roads.row.some((s) => pointInPolygon(q, s)), ends = [road(place(-8, 10)), road(place(len + 8, 10))] as const;
      // Lots that stand keep their kind, but where a semi or a town is far over the size it wants a single is tried in its place: of two lots too large, the single is the better (SPEC 27.I). Where one holds no house or breaks a rule, the other kinds the plan is made of are tried as well: a lone townhouse lot may hold a detached house.
      for (const t of bad ? types : !p.doc.bySize && first.typology !== 'detached' && types.includes('detached') && ls.some((l) => { const z = sizedOf(l, p.doc); return z.area > (1 + WORTH) * z.wanted; }) ? [first.typology, 'detached'] : [first.typology]) {
        const like = ls.filter((l) => l.typology === t), one = like.find((l) => !l.corner) ?? like[0] ?? p.fabric.lots.find((l) => l.typology === t && !l.corner && !!l.lane === !!first.lane); if (!one) continue;
        const want = wantsOf(one, p.doc), more = Math.max(wantsOf({ ...one, corner: true }, p.doc).corner, ...like.map((l) => wantsOf(l, p.doc).corner)), set = (l: PlacedLot, role: string) => Math.max(0, ...l.lines.filter((x) => x.role === role).map((x) => x.setback));
        const plans = leastPlanDepth(one.kind, !!one.lane); if (plans === null) continue;
        const w: RowWants = { wanted: Math.max(want.deep * want.width, want.leastArea, 1), leastArea: want.leastArea, leastWidth: want.width, leastDepth: plans + Math.min(...(like.length ? like : [one]).map((l) => set(l, 'front') + set(l, 'rear'))), ratio, corner: [ends[0] ? more : null, ends[1] ? more : null] };
        // Where a lot holds no house now, the land its house stands on is asked to be deeper too: the plans that fit may need more than the least.
        // Beside land too shallow for a house, the rear yard turns the corner: how much of it the deep part needs depends on the house, so a few widths are tried.
        const shallow = !p.doc.bySize && depths.some((d) => d < w.leastDepth), turned = shallow ? [0.5, 0.75, 1].map((k) => ({ ...w, turn: k * set(one, 'rear') })) : [];
        for (const w1 of bad ? [w, ...(shallow ? turned : [{ ...w, turn: set(one, 'rear') }]), { ...w, leastDepth: w.leastDepth + 4 }] : [w, ...turned]) {
          const cut = bestRowCut(depths, step, w1), gain = now - cut.cost, fixes = bad - cut.fails; if (fixes < 0 || (!fixes && gain < WORTH * w.wanted) || (ls.length === 1 && !cut.at.length && t === first.typology)) continue;
          ways.push({ gain, fixes, key: `${ls.map(outline).join('/')}|${t}|${cut.at.map((x) => x.toFixed(2)).join()}`, used: new Set(part.map((f) => f.c.id)), cells: () => {
            const out: Pt[][] = []; let rest = ring;
            for (const s of cut.at) { const hit = back(s); if (!hit) return null; const two = cutAlong(rest, [place(s, 0), hit.p]); if (!two) return null; const k = pointInPolygon(place(s - 0.1, 0.1), { outer: ccw([...two[0]]), holes: [] }) ? 0 : 1; out.push(ccw([...two[k]!])); rest = ccw([...two[1 - k]!]); }
            const at = [0, ...cut.at, len]; return [...out, rest].map((r, k) => cellAt(r, place((at[k]! + at[k + 1]!) / 2, 0), t));
          } });
        }
      }
    }
    // A lot that wraps round a corner of something else and has more than one street front is divided at that corner, where each part keeps a front.
    const fronts = byLot(rows.flat()), sizes = new Map([...fronts].map(([c, fs]) => [c, sizedOf(fs[0]!.l, p.doc)]));
    for (const row of rows) row.forEach((f, i) => { if (noHouse(f.l)) for (const g of [row[i - 1], row[i + 1]]) if (g && g.c !== f.c && !noHouse(g.l)) for (const [two, key] of turns(ccw([...g.c.ring]))) ways.push(...handedOn(g.c, fronts.get(g.c)!, two, key, fronts, sizes, f)); });
    for (const [c, fs] of fronts) {
      const z = sizes.get(c)!; if (!((z.aside ?? 0) < CRUMB)) for (const [two, key] of turns(ccw([...c.ring]))) ways.push(...handedOn(c, fs, two, key, fronts, sizes));
      if (z.area < 2 * z.wanted) continue;
      // A lot that runs from one street to another is divided between them, each part keeping the street at its own end.
      const half = fs.length > 1 && !p.doc.bySize ? halves(ccw([...c.ring])) : [], through: [Pt[][], string][] = half.length === 2 ? [[half, 'between']] : [];
      for (const [two, key] of [...turns(ccw([...c.ring])), ...through]) {
        const at = two.map((r) => { const on = fs.map((f) => inFront(r, f)).sort((x, y) => y.long - x.long), ends = on.filter((x) => x.long > WAY); return (key === 'between' && ends.length > 1 ? ends[ends.length - 1] : on[0])!; }); if (at.some((x) => x.long < 1)) continue;
        const cost = two.reduce((n, r) => n + (polygonArea({ outer: r, holes: [] }) - z.wanted) ** 2 / z.wanted, 0), gain = sizeCost(z) - cost; if (gain < WORTH * z.wanted) continue;
        ways.push({ gain, fixes: 0, key: `${outline(fs[0]!.l)}|${key}`, used: new Set([c.id]), cells: () => two.map((r, k) => cellAt(r, at[k]!.at, fs[0]!.l.typology)) });
      }
    }
    ways.sort((x, y) => Math.sign(y.fixes) - Math.sign(x.fixes) || y.gain - x.gain);
    // The best few are measured and the best of those is kept, so that one repair does not use up land a better one needs.
    let next: Allocated | null = null, seen = 0; const good: string[] = [];
    for (const way of ways) {
      if (runs >= CUTS || (next && seen >= ROUND)) break; if (tried.has(way.key)) continue; tried.add(way.key); const cells = way.cells(); if (!cells) continue; runs++; seen++;
      let plan: Plan; try { plan = quick({ ...p.doc, handLots: { base: [...(p.fabric.hand?.base ?? own.base)], cells: [...own.cells.filter((c) => !way.used.has(c.id)), ...cells] } }); } catch { continue; }
      const a: Allocated = { ...best, plan, now: { land: unallocated(plan.fabric).reduce((n, x) => n + polygonArea(x), 0), failing: failing(plan.fabric).length, noStreet: noStreet(plan.fabric.lots) }, lots: best.lots + cells.length };
      // A change that leaves the worst of its lots further off than before has to bring enough for it.
      const c = changedLots(plan, best.plan), worth = spreadOf(c.a).worst <= spreadOf(c.b).worst + 1e-3 || way.fixes > 0 || deeper(plan.fabric) < deeper(best.plan.fabric) || spreadOf(c.b).cost - spreadOf(c.a).cost >= WORTH * Math.min(...c.b.map((x) => x.wanted), Infinity);
      if (worth && a.now.failing <= best.now.failing && less(a, next ?? best)) { next = a; good.push(way.key); }
    }
    if (next) { best = next; again = true; for (const k of good) tried.delete(k); }
  }
  return best;
}
/**
 * A plan with its land placed, its large lots shared out, and then its rows cut again, twice over where the cuts leave more to share. Every
 * step is kept only where the plan is better for it, so the end is never worse than the start. It comes out the same from its saved form.
 */
function refined(from: Allocated, p: Plan, relay: Relay, locked: ReadonlySet<string>): Allocated {
  const tried = new Set<string>(), steps = [from], passed: Pt[] = []; let best = from;
  for (let round = 0; round < 2; round++) {
    passed.length = 0;
    // A lot far from the size it wants, beside lots that could take some of its land, is opened again and shared out afresh, one at a time. It is kept where the lots it touches come out nearer the size they want and nothing is lost.
    for (let i = 0; i < 10 && passed.length < IDLE; i++) {
      const open = worthOpening(best.plan).find((w) => !passed.some((q) => pointInPolygon(q, w.lot.polygon))); if (!open) break;
      const at = middleOf(open.lot.polygon.outer), a = openedAgain(best.plan, relay, at, open.gain);
      if (a && a.now.land < Math.max(CRUMB, best.now.land + CRUMB) && a.now.failing <= best.now.failing && a.now.noStreet === 0 && empty(a.plan.fabric) <= empty(best.plan.fabric) && lessOf(a, best, round > 0) && a.plan.fabric.lots.length >= best.plan.fabric.lots.length) { passed.length = 0; best = { ...a, lots: best.lots + a.lots }; steps.push(best); }
      else passed.push(at);
    }
    const cut = recutRows(best, { locked, less: lessOf, tried }); if (cut === best) break; best = cut; steps.push(cut);
  }
  // The last step that comes out the same when the plan is laid out from its saved form.
  let sure: Allocated | null = null; while (!sure && steps.length) sure = confirmed(steps.pop()!, p, relay);
  return sure ?? { ...from, plan: p, now: { land: unallocated(p.fabric).reduce((n, x) => n + polygonArea(x), 0), failing: failing(p.fabric).length, noStreet: noStreet(p.fabric.lots) }, lots: 0 };
}
/** A lot is opened again where sharing its land could bring it and the lots beside it this much nearer the size they want, as a share of the size it wants: a design setting, not a standard. */
const WORTH = 0.5;
/** The most lots opened one after another with nothing gained before the rest are left as they are. */
const IDLE = 4;
/** The lots worth opening again, the most to gain first. */
export function worthOpening(p: Plan): { lot: PlacedLot; gain: number }[] {
  const all = p.fabric.lots.map((lot) => ({ lot, size: sizedOf(lot, p.doc), ring: ccw([...lot.polygon.outer]), box: bounds(lot.polygon.outer) })), near = (a: (typeof all)[0], b: (typeof all)[0]) => a.box.minX < b.box.maxX + 1 && b.box.minX < a.box.maxX + 1 && a.box.minY < b.box.maxY + 1 && b.box.minY < a.box.maxY + 1;
  return all.filter((a) => a.size.area > a.size.wanted).map((a) => ({ lot: a.lot, wanted: a.size.wanted, gain: mostGain(a.size, all.filter((b) => b !== a && near(a, b) && sharedLength(a.ring, b.ring) > TOUCH).map((b) => b.size)) })).filter((x) => x.gain > WORTH * x.wanted).sort((x, y) => y.gain - x.gain);
}
function openedAgain(p: Plan, relay: (doc: Plan['doc']) => Plan, at: Pt, gain: number): Allocated | null {
  const cell = [...cellsOfPlan(p.fabric, p.doc.handLots).values()].find((c) => c.typology !== null && pointInPolygon(at, { outer: ccw(c.ring), holes: [] })); if (!cell) return null;
  const r = ccw(cell.ring), ways = [facets(r).flatMap((x) => atDepth(x, p)), atDepth(r, p).flatMap((x) => facets(x)), facets(r), facets(r, 24, true), facets(r).flatMap(halves), halves(r)].map((x) => x.map((q): Part => ({ r: q, from: -1 })));
  const quick = measured(p), cost = (f: FabricResult) => spreadOf(f.lots.map((l) => sizedOf(l, p.doc))).cost, given = cost(p.fabric); let best: Allocated | null = null;
  // Enough ways once one gives half of all that sharing could.
  for (const w of ways) { const a = oneRear(shareOut(p, quick, w, [], cell), p, quick); if (a.now.land < CRUMB && a.now.noStreet === 0 && (!best || lessOf(a, best, false))) best = a; if (best && best.now.failing <= failing(p.fabric).length && cost(best.plan.fabric) < given - gain / 2) break; }
  return best;
}
/** Blocks the plan keeps (a park, a school, a parcel) with no line on a street, their own or of a piece of the same block between. */
export function landlocked(p: Plan): { id: string; polygon: Polygon }[] {
  const own = p.fabric.remnants.filter((r) => r.use && r.planned), on = (q: Polygon) => streetLine(ccw([...q.outer]), p) !== null;
  return own.filter((r) => !EDGE.test(r.planned!) && !on(r.polygon) && !own.some((e) => EDGE.test(e.planned!) && base(e.planned!) === r.planned && on(e.polygon))).map((r) => ({ id: r.planned!, polygon: r.polygon }));
}
/**
 * A kept block that stands back from its street by less than the depth of a lot is brought to it by a way of its own, a piece of the same
 * block: along the side nearest a street, as wide as the block may grow and no wider than the side, from one end or the other. Its outline
 * does not change. The end is the one that leaves the least land over.
 */
function toStreet(p: Plan, relay: Relay, growth: number): Plan {
  for (const { id, polygon } of landlocked(p)) {
    const r = ccw([...polygon.outer]), most = 0.8 * DEFAULTS.lotDepth, rings = p.roads.row.flatMap((s) => [s.outer, ...s.holes]);
    const sides = r.flatMap((a, i) => {
      const b = r[(i + 1) % r.length]!, l = Math.hypot(b.x - a.x, b.y - a.y), u = { x: (b.x - a.x) / l, y: (b.y - a.y) / l }, reach = (s: number) => { const q = { x: a.x + u.x * s, y: a.y + u.y * s }; return Math.min(...rings.flatMap((g) => crossings([...g], q, { x: q.x + u.y * most, y: q.y - u.x * most })).filter((c) => c.t > 1e-6 && c.t <= most).map((c) => c.t)); };
      const back = reach(l / 2); return l >= WAY && Number.isFinite(back) ? [{ a, u, l, back }] : [];
    }).sort((x, y) => x.back - y.back || y.l - x.l), room = ownRoom(p, id, growth), plans: Plan[] = [];
    for (const s of sides.slice(0, 1)) {
      const wide = Math.min(s.l, Math.max(WAY, room / s.back)), from = s.l - wide < WAY ? [0] : [0, s.l - wide], w = s.l - wide < WAY && s.l * s.back <= room * 1.05 ? s.l : wide;
      for (const at of from) {
        const q = (v: number, d: number): Pt => ({ x: s.a.x + s.u.x * v + s.u.y * d, y: s.a.y + s.u.y * v - s.u.x * d }), way: Polygon = { outer: ccw([q(at, 0), q(at + w, 0), q(at + w, s.back + 1 + w), q(at, s.back + 1 + w)]), holes: [] };
        const land = difference(intersection([way], p.roads.blocks), p.fabric.remnants.filter((x) => x.use).map((x) => x.polygon)).filter((x) => polygonArea(x) > CRUMB && sharedLength(ccw([...x.outer]), r) > TOUCH); if (!land.length) continue;
        // The block itself is held where it stands, so that its way still meets it.
        const own = p.fabric.remnants.find((x) => x.planned === id && x.use)!.polygon.outer, doc = { ...p.doc, planned: p.doc.planned.map((b) => (b.id === id && !b.keep ? { ...b, ring: [...own], keep: true as const } : b)) };
        try { const t = relay(joined(doc, land.map((x) => ({ id, ring: x.outer })), true)); if (landlocked(t).length < landlocked(p).length) plans.push(t); } catch { /* This end cannot be laid out. */ }
      }
    }
    const open = (t: Plan) => totalArea(unallocated(t.fabric)); p = plans.sort((x, y) => failing(x.fabric).length - failing(y.fabric).length || open(x) - open(y))[0] ?? p;
  }
  return p;
}
/** The ways of sharing are measured over the plan as it stands; the one chosen is laid out from its saved form, and kept only if it comes out as measured. */
const measured = (p: Plan) => (doc: Plan['doc']): Plan => ({ doc, roads: p.roads, fabric: over({ ...p, doc }, doc.handLots) });
function confirmed(a: Allocated, p: Plan, relay: (doc: Plan['doc']) => Plan): Allocated | null {
  if (a.plan === p) return a;
  let plan: Plan; try { plan = relay(a.plan.doc); } catch { return null; }
  const land = unallocated(plan.fabric).reduce((n, x) => n + polygonArea(x), 0), bad = failing(plan.fabric).length, none = noStreet(plan.fabric.lots);
  return Math.abs(land - a.now.land) < 1 && bad <= a.now.failing && none <= a.now.noStreet && empty(plan.fabric) <= empty(a.plan.fabric) ? { ...a, plan, now: { land, failing: bad, noStreet: none } } : null;
}
function share(p: Plan, relay: (doc: Plan['doc']) => Plan): Allocated {
  return shared(p, measured(p));
}
function shared(p: Plan, relay: (doc: Plan['doc']) => Plan): Allocated {
  const less = (x: Allocated, y: Allocated) => lessOf(x, y, false);
  const plain = [...cellsOfPlan(p.fabric, p.doc.handLots).values()].filter((c) => c.typology === null).map((c, from): Part => ({ r: ccw(c.ring), from }));
  // Land that runs all the way round a kept block is cut along the block's own sides first: Plot's row cutter and lot tools pass over a piece with a hole in it.
  const round = p.fabric.remnants.filter((r) => undecided(r) && r.polygon.holes.length).flatMap((r, i) => simple(r.polygon).map((x): Part => ({ r: ccw([...x.outer]), from: plain.length + i }))), whole = [...plain, ...round];
  const parts = whole.flatMap((x) => facets(x.r).map((r): Part => ({ r, from: x.from })));
  let best = shareOut(p, relay, parts); if (best.now.land < CRUMB) return houses(best, p, relay, parts, less);
  // A piece that stayed, joined to a piece beside it: the two together may make a shape a lot can take.
  const stuck = parts.map((x, i) => ({ x, i })).filter(({ x }) => unallocated(best.plan.fabric).some((u) => pointInPolygon(middleOf(x.r), u)));
  const ways: Part[][] = stuck.flatMap(({ x, i }) => parts.map((y, j) => ({ y, j, l: j === i || y.from !== x.from ? 0 : sharedLength(ccw([...x.r]), ccw([...y.r])) })).filter((o) => o.l > TOUCH).sort((a, b) => b.l - a.l).slice(0, 3).flatMap(({ y, j }) => { const m = combine([{ id: 'a', ring: x.r, typology: null }, { id: 'b', ring: y.r, typology: null }]); return refused(m) ? [] : [[...parts.filter((_, k) => k !== i && k !== j), { r: ccw([...m.cells[0]!.ring]), from: x.from }]]; }));
  ways.push(parts.flatMap((x) => halves(x.r).map((r) => ({ r, from: x.from }))));
  for (const w of ways.slice(-5)) { const a = shareOut(p, relay, w); if (less(a, best)) best = a; }
  if (best.now.land >= CRUMB) { const a = shareOut(p, relay, whole); if (less(a, best)) best = a; }
  return houses(best, p, relay, parts, less);
}
/** Where a lot that took land lost its house by it, the land is offered to its other neighbours instead, a few times. */
function houses(from: Allocated, p: Plan, relay: (doc: Plan['doc']) => Plan, parts: readonly Part[], less: (a: Allocated, b: Allocated) => boolean): Allocated {
  let best = oneRear(from, p, relay); const least = empty(p.fabric), avoid: Pt[] = [];
  for (let i = 0; i < 4 && empty(best.plan.fabric) > least; i++) {
    const was = p.fabric.lots.filter((l) => !noHouse(l)), lost = best.plan.fabric.lots.filter((l) => noHouse(l)).flatMap((l) => was.filter((w) => pointInPolygon(middleOf(w.polygon.outer), l.polygon))).map((w) => middleOf(w.polygon.outer)).filter((q) => !avoid.some((x) => Math.hypot(x.x - q.x, x.y - q.y) < 0.1));
    if (!lost.length) break; avoid.push(...lost);
    for (const way of [parts, parts.flatMap((x) => halves(x.r).map((r) => ({ r, from: x.from })))]) { const a = oneRear(shareOut(p, relay, way, avoid), p, relay); if (less(a, best)) best = a; if (empty(best.plan.fabric) <= least) break; }
  }
  return best;
}
/** On a lot with a jog in its back, only the line farthest from the street is its rear lot line; the others are side lines. Written as lot line roles, which the person sees and can change, and only where a lot that took land has no house without it. */
function oneRear(from: Allocated, p: Plan, relay: (doc: Plan['doc']) => Plan): Allocated {
  if (empty(from.plan.fabric) <= empty(p.fabric)) return from;
  const roles = from.plan.fabric.lots.filter((l) => noHouse(l) && l.hand).flatMap((l) => {
    const front = l.lines.filter((x) => x.role === 'front').sort((a, b) => Math.hypot(b.b.x - b.a.x, b.b.y - b.a.y) - Math.hypot(a.b.x - a.a.x, a.b.y - a.a.y))[0]; if (!front) return [];
    const mid = (x: { a: Pt; b: Pt }) => ({ x: (x.a.x + x.b.x) / 2, y: (x.a.y + x.b.y) / 2 }), m = mid(front), w = Math.hypot(front.b.x - front.a.x, front.b.y - front.a.y), back = (x: { a: Pt; b: Pt }) => Math.abs((mid(x).y - m.y) * (front.b.x - front.a.x) - (mid(x).x - m.x) * (front.b.y - front.a.y)) / w;
    const rear = l.lines.filter((x) => x.role === 'rear'), far = Math.max(0, ...rear.map(back)); return rear.filter((x) => back(x) < far - TOUCH).map((x) => ({ lot: l.id, at: mid(x), role: 'interiorSide' as const, inside: middleOf(l.polygon.outer) }));
  });
  if (!roles.length) return from;
  let plan: Plan; try { plan = relay({ ...from.plan.doc, lotLineRoles: [...from.plan.doc.lotLineRoles, ...roles] }); } catch { return from; }
  const land = unallocated(plan.fabric).reduce((n, x) => n + polygonArea(x), 0), bad = failing(plan.fabric).length, none = noStreet(plan.fabric.lots);
  return empty(plan.fabric) < empty(from.plan.fabric) && land <= from.now.land + CRUMB && bad <= from.now.failing && !none ? { ...from, plan, now: { land, failing: bad, noStreet: none } } : from;
}
function shareOut(p: Plan, relay: (doc: Plan['doc']) => Plan, given: readonly Part[], avoid: readonly Pt[] = [], free?: Cell): Allocated {
  const most = free ? AGAIN : MOST;
  const start = p.fabric, sum = (f: FabricResult) => unallocated(f).reduce((n, x) => n + polygonArea(x), 0), was = { land: sum(start), failing: failing(start).length };
  const done = (plan: Plan, changed: number, largest: number): Allocated => ({ plan, was, now: { land: sum(plan.fabric), failing: failing(plan.fabric).length, noStreet: noStreet(plan.fabric.lots) }, lots: changed, largest });
  if (!was.land && !was.failing && !free) return done(p, 0, 0);
  const own = p.doc.handLots, base = start.hand?.base ?? [], first = cellsOfPlan(start, own), kinds = [...first.values()];
  let cells = kinds.filter((c) => c.typology !== null && c.id !== free?.id), best = start, runs = 0;
  let land: Part[] = [...given];
  let touched = new Set<string>(), opened = new Set<number>(free ? [-1] : []); const gone = new Set<string>(free ? [free.id] : []), banned = new Set<string>(), area = (r: readonly Pt[]) => polygonArea({ outer: [...r], holes: [] });
  const keyOf = (c: Cell, r: readonly Pt[]) => `${c.id}|${Math.round(area(c.ring))}|${r.length}|${Math.round(area(r) * 10)}|${Math.round(r[0]!.x)}|${Math.round(r[0]!.y)}`;
  // Land that part of has gone to a lot is written down with it: edited pieces have to cover whole pieces of the plan.
  const handOf = (list: readonly Cell[], t: ReadonlySet<string>, open: readonly Part[], of: ReadonlySet<number>): HandLots => ({ base: [...base], cells: [...own.cells.filter((c) => !t.has(c.id) && !gone.has(c.id)), ...list.filter((c) => t.has(c.id)).map((c, i) => ({ ...c, id: own.cells.some((x) => x.id === c.id) ? c.id : `all-${i}-${c.id}` })), ...open.filter((o) => of.has(o.from)).map((o, i) => ({ id: `rest-${i}`, ring: [...o.r], typology: null }))] });
  // Measured once as hand-shaped lots with nothing moved: a row of too few towns counts once in a plan and once a lot here, and each trial is compared with this.
  if (free) { try { best = over(p, handOf(cells, touched, land, opened)); } catch { return done(p, 0, 0); } }
  const still = free ? undefined : cells.find((c) => failing(start).some((l) => first.get(l.id) === c)) ?? cells[0]; if (still) { try { const f = over(p, handOf(cells, new Set([still.id]), land, new Set(land.map((o) => o.from)))); if (f.lots.length === start.lots.length) best = f; } catch { /* the plan's own count stays */ } }
  const asGiven = best;
  // A lot that breaks a rule, made a lot of its own kind or closed into the lot beside it: before the land is shared out, and once more after.
  const repair = () => {
  let tries = 0;
  for (const bad of failing(best).map((l) => first.get(l.id)?.id ?? l.hand).filter((x): x is string => !!x)) {
    const me = cells.find((c) => c.id === bad); if (!me) continue;
    // A home of a row too short for a row, as a lot of its own, before it is closed into another.
    if (me.typology !== 'detached' && tries++ < most) {
      const next = cells.map((x) => (x === me ? { ...x, typology: 'detached' as const } : x)), t = new Set([...touched, me.id]); let f: FabricResult | null = null; try { f = over(p, handOf(next, t, land, opened)); } catch { f = null; }
      if (f && failing(f).length < failing(best).length && noStreet(f.lots) <= noStreet(best.lots) && sum(f) <= sum(best) + CRUMB && empty(f) <= empty(best)) { best = f; cells = next; touched = t; continue; }
    }
    for (const c of cells.filter((x) => x !== me).map((x) => ({ x, l: sharedLength(ccw(x.ring), ccw(me.ring)) })).filter((x) => x.l > TOUCH).sort((a, b) => b.l - a.l)) {
      if (tries++ >= most) break; const joined = combine([c.x, { ...me, typology: null }]); if (refused(joined)) continue;
      const next = cells.filter((x) => x !== me).map((x) => (x === c.x ? { ...x, ring: joined.cells[0]!.ring } : x)), t = new Set([...touched, c.x.id]); let f: FabricResult | null = null; try { f = over(p, handOf(next, t, land, opened)); } catch { f = null; }
      if (!f || failing(f).length >= failing(best).length || noStreet(f.lots) > noStreet(best.lots) || sum(f) > sum(best) + CRUMB) continue;
      best = f; cells = next; touched = t; gone.add(me.id); break;
    }
  }
  };
  repair();
  // Land with a street of its own becomes lots of its own, at the width the plan's lots have, then fewer and wider.
  const usual = widthOf(start), kind = start.lots.some((l) => l.typology === 'detached') || !start.lots.length ? 'detached' as const : start.lots[0]!.typology;
  if (usual) for (const o of [...land]) {
    const line = streetLine(o.r, p); if (!line) continue; const long = Math.hypot(line.b.x - line.a.x, line.b.y - line.a.y), full = Math.max(1, Math.floor(long / usual));
    for (const n of new Set([full, full - 1, Math.ceil(full / 2), 1].filter((x) => x > 0))) {
      const mine = slices(o.r, line, n); if (!mine || runs >= most) break;
      const next = [...cells, ...mine.map((r, i): Cell => ({ id: `new-${o.from}-${Math.round(r[0]!.x * 10)}-${Math.round(r[0]!.y * 10)}-${i}`, ring: r, typology: kind }))], t = new Set([...touched, ...next.slice(cells.length).map((c) => c.id)]), of = new Set([...opened, o.from]), open = land.filter((x) => x !== o);
      runs++; let f: FabricResult | null = null; try { f = over(p, handOf(next, t, open, of)); } catch { f = null; }
      if (!f || f.lots.length !== best.lots.length + n || sum(f) > sum(best) - 1 || noStreet(f.lots) > noStreet(best.lots) || failing(f).length > failing(best).length || empty(f) > empty(best)) continue;
      best = f; cells = next; touched = t; opened = of; land = open; break;
    }
  }
  // Lots a house fits first; only for what is left then, a lot too large for any house plan rather than land that belongs to nothing.
  for (const any of [false, true]) {
    banned.clear();
    while (land.length && runs < most) {
      const moves = land.flatMap((o) => cells.filter((c) => !avoid.some((q) => pointInPolygon(q, { outer: ccw(c.ring), holes: [] }))).flatMap((c) => {
        const line = sharedLine(ccw(c.ring), o.r); if (!line) return []; const l = sharedLength(ccw(c.ring), o.r); if (l <= TOUCH) return [];
        const x = ahead(ccw(c.ring), o.r, line); return [{ o, c, l, take: x.front, rest: x.rest, whole: 0 }, ...(x.rest.length ? [{ o, c, l, take: o.r, rest: [] as Pt[][], whole: 1 }] : [])];
      })).filter((m) => area(m.take) > 1e-3 && !banned.has(keyOf(m.c, m.take)))
        // What lies straight ahead of a lot before a whole piece, along the line it shares most of, and to the smaller lot.
        .sort((x, y) => x.whole - y.whole || (area(x.c.ring) + area(x.take)) / x.l - (area(y.c.ring) + area(y.take)) / y.l);
      const m = moves[0]; if (!m) break;
      const joined = combine([m.c, { id: 'land', ring: ccw([...m.take]), typology: null }]); if (refused(joined)) { banned.add(keyOf(m.c, m.take)); continue; }
      const next = cells.map((c) => (c === m.c ? { ...m.c, ring: joined.cells[0]!.ring } : c)), t = new Set([...touched, m.c.id]), of = new Set([...opened, m.o.from]), open = [...land.filter((x) => x !== m.o), ...m.rest.map((r) => ({ r: ccw([...r]), from: m.o.from }))];
      runs++; let f: FabricResult | null = null; try { f = over(p, handOf(next, t, open, of)); } catch { f = null; }
      // It is kept if every lot still reaches a street, no more of them break a rule, and the land did not come loose elsewhere.
      if (!f || f.lots.length !== best.lots.length || sum(f) > sum(best) + 1e-3 || noStreet(f.lots) > noStreet(best.lots) || failing(f).length > failing(best).length || (!any && empty(f) > empty(best))) { banned.add(keyOf(m.c, m.take)); continue; }
      best = f; cells = next; touched = t; opened = of; land = open;
    }
  }
  // Land that only lots too narrow for it lie beside: a semi or a town becomes a single to take it, by itself or joined with the one beside it.
  if (!p.doc.bySize && planTypes(p.doc).some((t) => t.id === 'detached')) for (let on = true; on && land.length && runs < most;) {
    on = false;
    const moves = land.flatMap((o) => [...new Set([...halves(o.r), o.r])].flatMap((take) => cells.filter((c) => c.typology !== 'detached' && sharedLength(ccw(c.ring), take) > TOUCH).flatMap((c) => [[c], ...cells.filter((x) => x !== c && x.typology === c.typology && sharedLength(ccw(x.ring), ccw(c.ring)) > WAY).map((x) => [c, x])].map((cs) => ({ o, take, cs, size: area(take) })))));
    for (const m of moves.sort((x, y) => x.size - y.size || x.cs.length - y.cs.length)) {
      if (runs >= most) break; const rest = m.take === m.o.r ? [] : halves(m.o.r).filter((r) => Math.abs(polygonArea({ outer: r, holes: [] }) - m.size) > 1e-6 || !pointInPolygon(middleOf(m.take), { outer: r, holes: [] }));
      const joined = combine([...m.cs, { id: 'land', ring: ccw([...m.take]), typology: null }]); if (refused(joined)) continue;
      const made: Cell = { ...m.cs[0]!, ring: joined.cells[0]!.ring, typology: 'detached' }, next = cells.filter((c) => !m.cs.includes(c) || c === m.cs[0]).map((c) => (c === m.cs[0] ? made : c)), t = new Set([...touched, made.id]), of = new Set([...opened, m.o.from]), open = [...land.filter((x) => x !== m.o), ...rest.map((r) => ({ r: ccw([...r]), from: m.o.from }))], fewer = m.cs[1]; if (fewer) gone.add(fewer.id);
      runs++; let f: FabricResult | null = null; try { f = over(p, handOf(next, t, open, of)); } catch { f = null; }
      if (!f || f.lots.length !== best.lots.length - (m.cs.length - 1) || sum(f) > sum(best) - 1 || noStreet(f.lots) > noStreet(best.lots) || failing(f).length > failing(best).length || empty(f) > empty(best)) { if (fewer) gone.delete(fewer.id); continue; }
      best = f; cells = next; touched = t; opened = of; land = open; on = true; break;
    }
  }
  repair();
  if (best === asGiven) return done(p, 0, 0);
  // What is kept is the project laid out from its saved form, and only if it comes out as measured.
  const plan = relay({ ...p.doc, handLots: handOf(cells, touched, land, opened) }), same = Math.abs(sum(plan.fabric) - sum(best)) < 1 && failing(plan.fabric).length <= failing(best).length && noStreet(plan.fabric.lots) === 0;
  return same ? done(plan, touched.size, Math.max(0, ...cells.filter((c) => touched.has(c.id)).map((c) => area(c.ring)))) : done(p, 0, 0);
}
/** A piece divided at its inner corners, the shortest cut first, until none is left: strips and corners that can go to different lots. */
function facets(ring: Pt[], left = 24, longest = false): Pt[][] {
  const n = ring.length, cuts: { a: Pt; b: Pt; l: number }[] = [];
  for (let i = 0; i < n; i++) {
    const a = ring[(i + n - 1) % n]!, v = ring[i]!, b = ring[(i + 1) % n]!, x = (v.x - a.x) * (b.y - v.y) - (v.y - a.y) * (b.x - v.x);
    if (x > -0.1 * Math.hypot(v.x - a.x, v.y - a.y) * Math.hypot(b.x - v.x, b.y - v.y)) continue;
    for (const from of [a, b]) { const on = { x: 2 * v.x - from.x, y: 2 * v.y - from.y }, hit = crossings(ring, v, on).find((c) => c.t > 1e-3); if (hit && pointInPolygon({ x: (v.x + hit.p.x) / 2, y: (v.y + hit.p.y) / 2 }, { outer: ring, holes: [] })) cuts.push({ a: v, b: hit.p, l: Math.hypot(hit.p.x - v.x, hit.p.y - v.y) }); }
  }
  for (const c of cuts.sort((p, q) => (longest ? q.l - p.l : p.l - q.l))) { const parts = left > 0 ? cutAlong(ring, [c.a, c.b]) : null; if (parts && parts.every((r) => polygonArea({ outer: r, holes: [] }) > 1e-3)) return parts.flatMap((r) => facets(ccw(r), left - 6, longest)); }
  return [ring];
}
/** A piece longer than it is deep, cut across the middle of its longest line. */
function halves(r: Pt[]): Pt[][] {
  const n = r.length, k = r.map((a, i) => ({ i, l: Math.hypot(r[(i + 1) % n]!.x - a.x, r[(i + 1) % n]!.y - a.y) })).sort((a, b) => b.l - a.l)[0]!, a = r[k.i]!, b = r[(k.i + 1) % n]!, size = polygonArea({ outer: r, holes: [] });
  if (size < 200 || size / k.l > k.l) return [r];
  const m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, on = { x: m.x - (b.y - a.y), y: m.y + (b.x - a.x) }, hit = crossings(r, m, on).find((c) => c.t > 1e-3), parts = hit ? cutAlong(r, [m, hit.p]) : null;
  return parts ? parts.map((x) => ccw(x)) : [r];
}
/** The usual width of the plan's lots (m), the middle one. */
const widthOf = (f: Pick<FabricResult, 'lots'>): number => { const w = f.lots.filter((l) => l.typology === 'detached').map((l) => l.frontage).sort((a, b) => a - b); return w[w.length >> 1] ?? 0; };
/** The longest straight line a piece has along a street. */
function streetLine(r: readonly Pt[], p: Plan): { a: Pt; b: Pt } | null {
  let best: { a: Pt; b: Pt } | null = null, most = 0;
  r.forEach((a, i) => { const b = r[(i + 1) % r.length]!, l = Math.hypot(b.x - a.x, b.y - a.y); if (l <= Math.max(most, TOUCH)) return; const out = { x: (a.x + b.x) / 2 + ((b.y - a.y) / l) * 0.05, y: (a.y + b.y) / 2 - ((b.x - a.x) / l) * 0.05 }; if (p.roads.row.some((s) => pointInPolygon(out, s))) { best = { a, b }; most = l; } });
  return best;
}
/** A piece cut square to its street into so many parts of one width. */
function slices(r: Pt[], line: { a: Pt; b: Pt }, n: number): Pt[][] | null {
  const l = Math.hypot(line.b.x - line.a.x, line.b.y - line.a.y), u = { x: (line.b.x - line.a.x) / l, y: (line.b.y - line.a.y) / l }, at = r.map((q) => (q.x - line.a.x) * u.x + (q.y - line.a.y) * u.y), lo = Math.min(...at), hi = Math.max(...at);
  let rest: Pt[][] = [r]; const far = 1e4;
  for (let i = 1; i < n; i++) {
    const s = lo + ((hi - lo) * i) / n, m = { x: line.a.x + u.x * s, y: line.a.y + u.y * s }, last = rest.pop()!, a = { x: m.x + u.y * far, y: m.y - u.x * far }, b = { x: m.x - u.y * far, y: m.y + u.x * far };
    const hits = crossings(last, a, b); if (hits.length !== 2) return null; const parts = cutAlong(last, [hits[0]!.p, hits[1]!.p]); if (!parts || parts.length !== 2) return null;
    const mid = (x: readonly Pt[]) => { const c = middleOf(x); return (c.x - line.a.x) * u.x + (c.y - line.a.y) * u.y; }; rest.push(...[...parts].map((x) => ccw(x)).sort((x, y) => mid(x) - mid(y)));
  }
  return rest;
}
/** A piece with holes, cut along the longest side of a hole and again until no part has one. */
function simple(q: Polygon, left = 8): Polygon[] {
  const h = q.holes[0]; if (!h || !left) return [q];
  const e = h.map((a, i) => ({ a, b: h[(i + 1) % h.length]! })).sort((x, y) => Math.hypot(y.b.x - y.a.x, y.b.y - y.a.y) - Math.hypot(x.b.x - x.a.x, x.b.y - x.a.y))[0]!, l = Math.hypot(e.b.x - e.a.x, e.b.y - e.a.y), u = { x: (e.b.x - e.a.x) / l, y: (e.b.y - e.a.y) / l };
  const box = bounds(q.outer), far = 2 * Math.hypot(box.maxX - box.minX, box.maxY - box.minY), at = (s: number, t: number): Pt => ({ x: e.a.x + u.x * s - u.y * t, y: e.a.y + u.y * s + u.x * t });
  return [far, -far].flatMap((t) => intersection([q], [{ outer: ccw([at(-far, 0), at(far, 0), at(far, t), at(-far, t)]), holes: [] }])).filter((x) => polygonArea(x) > 1e-3).flatMap((x) => simple(x, left - 1));
}
/** A piece on a street kept to the wanted depth there, and what lies behind that. */
function atDepth(r: Pt[], p: Plan): Pt[][] {
  const line = streetLine(r, p), most = p.doc.maxLotDepth ?? DEFAULTS.maxLotDepth; if (!line) return [r];
  const l = Math.hypot(line.b.x - line.a.x, line.b.y - line.a.y), u = { x: (line.b.x - line.a.x) / l, y: (line.b.y - line.a.y) / l }, m = { x: line.a.x - u.y * most, y: line.a.y + u.x * most }, far = 1e4;
  const hits = crossings(r, { x: m.x - u.x * far, y: m.y - u.y * far }, { x: m.x + u.x * far, y: m.y + u.y * far }); if (hits.length !== 2) return [r];
  const parts = cutAlong(r, [hits[0]!.p, hits[1]!.p]); return parts ? parts.map((x) => ccw(x)) : [r];
}

/** The project with one rear lane moved square to itself, still joined at both ends to the street or lane it was joined to. Every other lane of its land stays, run to it where it met it. Null where it cannot be drawn. */
export function laneMoved(p: Plan, id: string, by: number): Doc | null {
  const lane = p.fabric.lanes.find((l) => l.id === id); if (!lane) return null; const at = lane.polygon[0] && middleOf(lane.polygon[0].outer); if (!at) return null;
  const land = difference(p.roads.blocks, p.fabric.remnants.filter((r) => r.use).map((r) => r.polygon)).find((g) => pointInPolygon(at, g)); if (!land) return null;
  const own = p.fabric.lanes.filter((l) => l.polygon.some((g) => pointInPolygon(middleOf(g.outer), land))), line = lane.centreline, n = line.length, len = (a: Pt, b: Pt) => Math.hypot(b.x - a.x, b.y - a.y);
  // Each stretch moved the same distance, meeting its neighbours where the moved stretches cross.
  const on = line.slice(1).map((b, i) => { const a = line[i]!, l = len(a, b), o = { x: (-(b.y - a.y) / l) * by, y: ((b.x - a.x) / l) * by }; return [{ x: a.x + o.x, y: a.y + o.y }, { x: b.x + o.x, y: b.y + o.y }] as const; });
  const moved = [on[0]![0], ...on.slice(1).map((s, i) => meet(on[i]!, s) ?? s[0]), on[n - 2]![1]], far = lane.width;
  const joins = (q: Pt) => own.find((l) => l !== lane && l.polygon.some((g) => near(q, g.outer) < l.width));
  const end = (i: 0 | 1): Pt | null => {
    const q = i ? moved[n - 1]! : moved[0]!, before = i ? moved[n - 2]! : moved[1]!, l = len(before, q), u = { x: (q.x - before.x) / l, y: (q.y - before.y) / l }, other = joins(i ? line[n - 1]! : line[0]!);
    if (other) { const c = other.centreline, k = c.slice(1).map((b, j) => meet([before, q], [c[j]!, b])).filter((x): x is Pt => !!x).sort((x, y) => len(x, q) - len(y, q))[0]; return k ?? null; }
    const hit = crossings(land.outer, before, q).filter((c) => c.t > 0).sort((x, y) => Math.abs(x.t - l) - Math.abs(y.t - l))[0]; return hit ? { x: hit.p.x + u.x * far, y: hit.p.y + u.y * far } : null;
  };
  const a = end(0), b = end(1); if (!a || !b) return null; const run = [a, ...moved.slice(1, -1), b];
  // A lane that met this one is run to where it now is.
  const rest = own.filter((l) => l !== lane).map((l) => { const c = [...l.centreline]; for (const i of [0, c.length - 1]) if (lane.polygon.some((g) => near(c[i]!, g.outer) < lane.width)) { const k = run.slice(1).map((y, j) => meet([c[i ? i - 1 : 1]!, c[i]!], [run[j]!, y])).filter((x): x is Pt => !!x).sort((x, y) => len(x, c[i]!) - len(y, c[i]!))[0]; if (k) c[i] = k; } else { const o = c[i ? i - 1 : 1]!, l0 = len(o, c[i]!); c[i] = { x: c[i]!.x + ((c[i]!.x - o.x) / l0) * l.width, y: c[i]!.y + ((c[i]!.y - o.y) / l0) * l.width }; } return { line: c, width: l.width }; });
  const lanes = [{ line: run, width: lane.width }, ...rest], cells = difference([land], lanes.flatMap((l) => bufferLine(l.line, l.width / 2))).filter((g) => polygonArea(g) > CRUMB).flatMap((g) => simple(g)).map((g) => [...g.outer]);
  const mid = middleOf(land.outer), here = heldMixes(p.doc).find((m) => pointInPolygon(m.at, land)), street = here?.street ?? [...p.doc.streets].map((s) => ({ id: s.id, d: near(mid, s.points) })).sort((x, y) => x.d - y.d)[0]?.id; if (!street) return null;
  const mix = here?.mix ?? { basis: p.doc.lotMix.mixBasis === 'frontage' ? 'frontage' as const : 'homes' as const, parts: Object.fromEntries(p.doc.lotMix.typologies.filter((x) => x.share > 0).map((x) => [x.id, x.share])) };
  return { ...p.doc, handLots: { cells: p.doc.handLots.cells.filter((c) => !pointInPolygon(middleOf(c.ring), land)), base: p.doc.handLots.base }, areaMixes: [...p.doc.areaMixes.filter((m) => !pointInPolygon(m.at, land)), { at: mid, mix, street, arrange: { cells, lanes } }] };
}
const near = (q: Pt, r: readonly Pt[]) => Math.min(...r.map((a, i) => closestOnSegment(q, a, r[(i + 1) % r.length]!).dist));
/** Where the lines through two stretches cross. */
function meet([a, b]: readonly [Pt, Pt], [c, e]: readonly [Pt, Pt]): Pt | null { const d = (b.x - a.x) * (e.y - c.y) - (b.y - a.y) * (e.x - c.x); if (Math.abs(d) < 1e-9) return null; const t = ((c.x - a.x) * (e.y - c.y) - (c.y - a.y) * (e.x - c.x)) / d; return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }; }

/** Land of the site that no street, lot, block, lane or path of the plan covers and no list of the plan names. */
export function unread(p: Plan): Polygon[] {
  const f = p.fabric, all = union([...p.roads.row, ...p.roads.excluded, ...f.lots.map((l) => l.polygon), ...f.remnants.map((r) => r.polygon), ...f.lanes.flatMap((l) => l.polygon), ...f.walkways.flatMap((w) => w.polygon), ...f.openSpace, ...otherBlocks(p.doc).filter((b) => b.program).map((b) => b.polygon)]);
  return difference([{ outer: [...p.doc.boundary], holes: [] }], all).filter((g) => polygonArea(g) > CRUMB);
}
export interface LargeLot { id: string; area: number; wanted: number; why: string }
/** Each lot more than half as large again as it wants to be, and why it is not divided (SPEC 27.A4a). */
export function largeLots(p: Plan): LargeLot[] {
  const fronts = rowsOf(p, new Set()).flat(), ratio = designDefault('design.lot.depthToWidth'), m = (x: number) => `${x.toFixed(1)} m`;
  return p.fabric.lots.flatMap((l) => {
    const z = sizedOf(l, p.doc); if (z.area <= (1 + WORTH) * z.wanted) return [];
    const w = wantsOf(l, p.doc), wide = Math.max(0, ...fronts.filter((f) => f.l === l).map((f) => Math.hypot(f.b.x - f.a.x, f.b.y - f.a.y))), need = 2 * w.width + w.corner;
    const why = l.accepted ? 'The planner accepted it.' : wide < need ? `Its longest straight street front is ${m(wide)}. Two lots need ${m(need)}.` : !l.corner && l.depth / (wide / 2) > ratio ? `Two lots on its ${m(wide)} front would be ${m(l.depth)} deep, more than ${ratio} times their width.` : 'Its front is wide enough for two, but no division was found where each part holds a house, meets the rules and comes nearer the size wanted.';
    return [{ id: l.id, area: l.area, wanted: z.wanted, why }];
  });
}
/**
 * A project laid out with every piece of its land in use, or why there is no such plan and where the land is. A plan with land that
 * belongs to nothing, a lot with no street, a lot that breaks a rule, a lot no house fits or a kept block cut off from its street is not given back as a plan.
 */
export function allocate(doc: Doc, growth = GROWTH): { plan: Allocated } | { none: string; land: Polygon[] } {
  const a = allocateAll(planOf(doc), planOf, growth), land = [...unallocated(a.plan.fabric), ...unread(a.plan)], bad = failing(a.plan.fabric).length, bare = empty(a.plan.fabric), deep = pastFixed(a.plan, doc.handLots.cells.map((c) => c.id)), cut = a.landlocked ?? [];
  const none = [land.length ? `${Math.round(totalArea(land)).toLocaleString('en-CA')} m² that no lot, park or parcel can take within its limits` : '', a.now.noStreet ? `${a.now.noStreet} lots with no street` : '', bad ? `${bad} lots that break a rule` : '', bare ? `${bare} lots that no house fits` : '', deep ? `${deep} lots deeper than the ${fixedDepth(doc)} m you fixed` : '', cut.length ? `${cut.length} blocks with no way to a street` : ''].filter(Boolean);
  return none.length ? { none: `No plan was found that uses all of this land: ${none.join('; ')}.`, land } : { plan: a };
}
/**
 * The parkland of a plan beside what it has to have, and who says so: the person's brief, or else the municipal rule the project
 * uses, or else the Planning Act rate, for the homes in the plan. Null need where none gives a figure.
 */
export function parklandOf(p: Plan): { has: number; needs: { area: number; from: string } | null } {
  const has = p.fabric.remnants.filter((r) => r.use === 'park').reduce((n, r) => n + polygonArea(r.polygon), 0), asked = parkAsked(p.doc.brief);
  if (asked) return { has, needs: { area: asked, from: 'the brief' } };
  const m = yieldFromLayout(p.doc, p.roads, p.fabric)?.byKey['parkland.requiredLandM2']; return { has, needs: m?.value ? { area: m.value, from: p.doc.yield.parkland.policy === 'toronto' ? 'the municipal parkland rule' : 'the Planning Act rate' } : null };
}
