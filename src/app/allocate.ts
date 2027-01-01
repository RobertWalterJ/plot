/**
 * Every piece of land belongs to something. Two things are never left in a plan: a lot that does not reach a street, and
 * land that is part of no lot, block, park, street or lane. A lot larger than wanted is legal, and is preferred to either.
 * Land left over joins the lots it lies against, each taking what lies straight ahead of it between its own side lines, and every lot
 * is measured again by the rules. A lot that breaks a rule is closed into a neighbour where that leaves fewer that do.
 */
import { bounds, bufferLine, closestOnSegment, difference, intersection, union, labelPoint, pointInPolygon, polygonArea, totalArea, type Polygon, type Pt } from '../geometry/index.ts';
import { ahead, ccw, combine, crossings, cutAlong, refused, sharedLength, sharedLine, type Cell } from '../generators/lots/edit.ts';
import { undecided, type HandLots } from '../generators/lots/hand.ts';
import { DEFAULTS, reaches } from './defaults.ts';
import { widest } from '../geometry/width.ts';
import type { Lot } from '../generators/lots/index.ts';
import { cellsOfPlan } from './lotEdits.ts';
import { finishedPlan } from './heldDesigns.ts';
import { computeFabric, layoutRequest, type FabricResult, type PlacedLot } from './subdivide.ts';
import type { RoadResult } from '../generators/roads/index.ts';
import { noHouseFits } from './planEvaluation.ts';
import { mostGain, nearer, spreadOf, type Sized } from '../principles/lotSize.ts';
import { laneLimit } from '../principles/lanes.ts';
import { designDefault } from '../generators/lots/designDefaults.ts';
import { heldMixes, planTypes, type Doc } from './docmodel.ts';
import { otherBlocks } from './landAccount.ts';
import { yieldFromLayout } from './yieldRun.ts';

export interface Plan { doc: Doc; roads: RoadResult; fabric: FabricResult }
/** The project laid out, as the app lays it. */
export const planOf = (doc: Doc): Plan => { const { roads, request, zones } = layoutRequest(doc); return { doc: { ...doc, zones }, roads, fabric: finishedPlan(request) }; };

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
export interface Allocated { plan: Plan; was: { land: number; failing: number }; now: { land: number; failing: number; noStreet: number }; /** Lots that took land. */ lots: number; largest: number; /** Kept blocks with no way to a street. */ landlocked?: string[]; /** What each kept block took: its area as drawn, the land it took (m2), that as a share of it, and whether it is within what it may grow. */ joined?: { id: string; use: string; area: number; took: number; share: number; within: boolean }[] }

/** The plan with a set of hand-shaped lots over it, measured by the rules without dividing anything again. */
function over(p: Plan, hand: HandLots): FabricResult {
  const { designs: _, ...q } = layoutRequest({ ...p.doc, handLots: hand }).request, { lots, remnants, lanes, walkways, openSpace } = p.fabric;
  return computeFabric({ ...q, as: { lots, remnants, lanes, walkways, openSpace, hand: true as const } });
}

/** How much a kept block may grow to take land nothing else can, as a share of its area: a design setting for the person to change, not a standard. */
export const GROWTH = 0.1;
/** The least width of a kept block's way to its street (m): a design setting. */
export const WAY = 6;
const EDGE = /-edge\d*$/, base = (id: string) => id.replace(EDGE, '');
/** A block larger than it was drawn by no more than this share has taken in rounding, not land. */
const SAME = 0.01;
/** The kept blocks of a plan: the area each was drawn with, and what it has taken since (m2), in the first layout as well as here. */
function kept(p: Plan): Map<string, { use: string; area: number; joined: number }> {
  const out = new Map<string, { use: string; area: number; joined: number }>();
  for (const r of p.fabric.remnants) if (r.use && r.planned) { const id = base(r.planned), o = out.get(id) ?? { use: r.use, area: 0, joined: 0 }; o[EDGE.test(r.planned) ? 'joined' : 'area'] += polygonArea(r.polygon); out.set(id, o); }
  for (const [id, o] of out) { const b = p.doc.planned.find((x) => x.id === id), drawn = b ? polygonArea({ outer: [...b.ring], holes: [] }) : 0; if (drawn && o.area > drawn * (1 + SAME)) { o.joined += o.area - drawn; o.area = drawn; } }
  return out;
}
const roomIn = (p: Plan, id: string, growth: number): number => { const k = kept(p).get(id); return k ? growth * k.area - k.joined : 0; };
/** New pieces of kept blocks, each written down with the block it belongs to. The block's own outline does not change. */
function joined(doc: Doc, pieces: readonly { id: string; ring: readonly Pt[] }[]): Doc {
  const of = new Map(doc.planned.map((b) => [b.id, b])), used = new Set(of.keys()), out = pieces.map(({ id, ring }) => { let n = 0, name = `${id}-edge`; while (used.has(name)) name = `${id}-edge${++n}`; used.add(name); return { ...of.get(id)!, id: name, ring: [...ring], keep: true as const }; });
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
/** A lot beside the size its kind of home wants: the width the rules or the project ask for, and more where its area asks for more, by the depth it aims for. A corner lot is wider by the yard on its side street and the corner itself, as the lots are cut. */
export function sizedOf(l: PlacedLot, doc: Doc): Sized {
  const t = planTypes(doc).find((x) => x.id === l.typology), deep = Math.min(doc.maxLotDepth ?? Infinity, l.lane ? laneLimit('lotDepth.target') : t?.targetDepth ?? DEFAULTS.lotDepth), least = l.requirements.area?.value ?? 0;
  const sides = l.corner ? l.lines.filter((x) => x.role === 'exteriorSide' || x.role === 'secondFront').map((x) => x.setback) : [], yard = Math.min(...l.lines.filter((x) => x.role === 'interiorSide').map((x) => x.setback)), corner = sides.length ? Math.max(0, Math.max(...sides) - (Number.isFinite(yard) ? yard : 0)) + designDefault('design.lot.cornerExtra') : 0;
  return { area: l.area, aside: asideOf(l), wanted: Math.max(1, deep * (Math.max(l.requirements.frontage?.value ?? 0, t?.targetFrontage ?? 0) + corner), least) };
}
const outline = (l: PlacedLot) => `${l.typology}|${l.polygon.outer.map((q) => `${Math.round(q.x * 100)},${Math.round(q.y * 100)}`).sort().join(' ')}`;
/** The lots two plans of one site do not share, each beside the size it wants. A lot both have says nothing about which is better. */
export function changedLots(a: Plan, b: Plan): { a: Sized[]; b: Sized[] } {
  const only = (p: Plan, q: Plan) => { const has = new Set(q.fabric.lots.map(outline)); return p.fabric.lots.filter((l) => !has.has(outline(l))).map((l) => sizedOf(l, p.doc)); };
  return { a: only(a, b), b: only(b, a) };
}
/** Which of two plans of one site is better: fewest lots that break a rule, then the least land left, then the fewest lots no house fits, then the least land added to a pond or a school, which takes land only as a last resort (SPEC 27.B2), then the lots that differ nearer the size they want. The one comparison every choice here is made by. */
const lessOf = (a: Allocated, b: Allocated): boolean => {
  const rank = (x: Allocated) => [x.now.failing + x.now.noStreet, Math.round(x.now.land), empty(x.plan.fabric), Math.round([...kept(x.plan).values()].reduce((n, k) => n + (LAST.has(k.use) ? k.joined : 0), 0))], d = rank(a).reduce((n, v, i) => n || v - rank(b)[i]!, 0); if (d) return d < 0;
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
    const a = joinWithin(share(q, relay), relay, growth, ANY), sure = lessOf(a, best) ? confirmed(a, q, relay) : null; if (sure) best = { ...sure, was: best.was };
  }
  return best.now.land < CRUMB ? best : joinWithin(best, relay, growth, ANY);
}
type Relay = (doc: Doc) => Plan;
export function allocateAll(given: Plan, relay: Relay = planOf, growth = GROWTH): Allocated {
  const p = toStreet(given, relay, growth), was = { land: unallocated(given.fabric).reduce((n, x) => n + polygonArea(x), 0), failing: failing(given.fabric).length };
  let best = placed(p, relay, growth);
  // The same with its rows and lanes placed to reach all of the land (SPEC 27.A2, A3), kept where that comes out better. Tried where land is left, or where rear lanes may be placed and a lot is far over the size it wants.
  const far = () => p.doc.principles.lanes.on && p.fabric.lots.some((l) => { const z = sizedOf(l, p.doc); return z.area > (1 + WORTH) * z.wanted; });
  if (!p.doc.allLand && (unallocated(p.fabric).length || far())) {
    const doc = { ...p.doc, allLand: true }; let q: Plan | null = null; if (reaches(doc)) try { q = relay(doc); } catch { /* the plan as it was stands */ }
    if (q && noStreet(q.fabric.lots) === 0) { const a = placed(q, relay, growth), sure = lessOf(a, best) ? confirmed(a, q, relay) : null; if (sure) best = { ...sure, was: best.was }; }
  }
  const passed: Pt[] = [], steps = [best];
  // A lot far from the size it wants, beside lots that could take some of its land, is opened again and shared out afresh, one at a time. It is kept where the lots it touches come out nearer the size they want and nothing is lost.
  for (let i = 0; i < 10 && passed.length < IDLE; i++) {
    const open = worthOpening(best.plan).find((w) => !passed.some((q) => pointInPolygon(q, w.lot.polygon))); if (!open) break;
    const at = middleOf(open.lot.polygon.outer), a = openedAgain(best.plan, relay, at, open.gain);
    if (a && a.now.land < Math.max(CRUMB, best.now.land + CRUMB) && a.now.failing <= best.now.failing && a.now.noStreet === 0 && empty(a.plan.fabric) <= empty(best.plan.fabric) && lessOf(a, best) && a.plan.fabric.lots.length >= best.plan.fabric.lots.length) { passed.length = 0; best = { ...a, was, lots: best.lots + a.lots, }; steps.push(best); }
    else passed.push(at);
  }
  // The last step that comes out the same when the plan is laid out from its saved form.
  let sure: Allocated | null = null; while (!sure && steps.length) sure = confirmed(steps.pop()!, p, relay);
  best = sure ?? { ...best, plan: p, now: { land: unallocated(p.fabric).reduce((n, x) => n + polygonArea(x), 0), failing: failing(p.fabric).length, noStreet: noStreet(p.fabric.lots) }, lots: 0 };
  return { ...best, was, largest: Math.max(0, ...best.plan.fabric.lots.map((l) => l.area)), landlocked: landlocked(best.plan).map((b) => b.id), joined: [...kept(best.plan)].filter(([, k]) => k.joined > CRUMB).map(([id, k]) => ({ id, use: k.use, area: k.area, took: k.joined, share: k.joined / k.area, within: k.joined <= growth * k.area + CRUMB })) };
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
  for (const w of ways) { const a = oneRear(shareOut(p, quick, w, [], cell), p, quick); if (a.now.land < CRUMB && a.now.noStreet === 0 && (!best || lessOf(a, best))) best = a; if (best && best.now.failing <= failing(p.fabric).length && cost(best.plan.fabric) < given - gain / 2) break; }
  return best;
}
/** Blocks the plan keeps (a park, a school, a parcel) with no line on a street, their own or of a piece of the same block between. */
export function landlocked(p: Plan): { id: string; polygon: Polygon }[] {
  const own = p.fabric.remnants.filter((r) => r.use && r.planned), on = (q: Polygon) => streetLine(ccw([...q.outer]), p) !== null;
  return own.filter((r) => !/-edge\d*$/.test(r.planned!) && !on(r.polygon) && !own.some((e) => e.planned!.startsWith(`${r.planned}-edge`) && on(e.polygon))).map((r) => ({ id: r.planned!, polygon: r.polygon }));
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
    }).sort((x, y) => x.back - y.back || y.l - x.l), room = roomIn(p, id, growth), plans: Plan[] = [];
    for (const s of sides.slice(0, 1)) {
      const wide = Math.min(s.l, Math.max(WAY, room / s.back)), from = s.l - wide < WAY ? [0] : [0, s.l - wide], w = s.l - wide < WAY && s.l * s.back <= room * 1.05 ? s.l : wide;
      for (const at of from) {
        const q = (v: number, d: number): Pt => ({ x: s.a.x + s.u.x * v + s.u.y * d, y: s.a.y + s.u.y * v - s.u.x * d }), way: Polygon = { outer: ccw([q(at, 0), q(at + w, 0), q(at + w, s.back + 1 + w), q(at, s.back + 1 + w)]), holes: [] };
        const land = difference(intersection([way], p.roads.blocks), p.fabric.remnants.filter((x) => x.use).map((x) => x.polygon)).filter((x) => polygonArea(x) > CRUMB && sharedLength(ccw([...x.outer]), r) > TOUCH); if (!land.length) continue;
        // The block itself is held where it stands, so that its way still meets it.
        const own = p.fabric.remnants.find((x) => x.planned === id && x.use)!.polygon.outer, doc = { ...p.doc, planned: p.doc.planned.map((b) => (b.id === id && !b.keep ? { ...b, ring: [...own], keep: true as const } : b)) };
        try { const t = relay(joined(doc, land.map((x) => ({ id, ring: x.outer })))); if (landlocked(t).length < landlocked(p).length) plans.push(t); } catch { /* This end cannot be laid out. */ }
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
  const less = lessOf;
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
/**
 * A project laid out with every piece of its land in use, or why there is no such plan and where the land is. A plan with land that
 * belongs to nothing, a lot with no street, a lot that breaks a rule or a kept block cut off from its street is not given back as a plan.
 */
export function allocate(doc: Doc, growth = GROWTH): { plan: Allocated } | { none: string; land: Polygon[] } {
  const a = allocateAll(planOf(doc), planOf, growth), land = [...unallocated(a.plan.fabric), ...unread(a.plan)], bad = failing(a.plan.fabric).length, cut = a.landlocked ?? [];
  const none = [land.length ? `${Math.round(totalArea(land)).toLocaleString('en-CA')} m² that no lot, park or parcel can take within its limits` : '', a.now.noStreet ? `${a.now.noStreet} lots with no street` : '', bad ? `${bad} lots that break a rule` : '', cut.length ? `${cut.length} blocks with no way to a street` : ''].filter(Boolean);
  return none.length ? { none: `No plan was found that uses all of this land: ${none.join('; ')}.`, land } : { plan: a };
}
/**
 * The parkland of a plan beside what it has to have, and who says so: the person's brief, or else the municipal rule the project
 * uses, or else the Planning Act rate, for the homes in the plan. Null need where none gives a figure.
 */
export function parklandOf(p: Plan): { has: number; needs: { area: number; from: string } | null } {
  const has = p.fabric.remnants.filter((r) => r.use === 'park').reduce((n, r) => n + polygonArea(r.polygon), 0), asked = p.doc.brief.filter((b) => b.use === 'park' && (b.least ?? b.area)).reduce((n, b) => n + (b.least ?? b.area)! * b.count, 0);
  if (asked) return { has, needs: { area: asked, from: 'the brief' } };
  const m = yieldFromLayout(p.doc, p.roads, p.fabric)?.byKey['parkland.requiredLandM2']; return { has, needs: m?.value ? { area: m.value, from: p.doc.yield.parkland.policy === 'toronto' ? 'the municipal parkland rule' : 'the Planning Act rate' } : null };
}
