/**
 * Amenity space for the homes on a lot (SPEC Phase 17): what the municipality asks for indoors and outdoors, and a room
 * beside a shared terrace on the roof of a lower floor, or in a building of its own.
 *
 * Each rate depends on the municipality, zone, kind of home and number of homes (rulesets/amenity). There is no rate for
 * all: where none was found the result says so. A rate the person enters is used in its place, with the
 * municipality's figure still shown. Pure functions.
 */
import data from '../../rulesets/plot-design-defaults/amenity.json' with { type: 'json' };
import { difference, intersection, offset, pointInPolygon, polygon, polygonArea, pt, totalArea, union, type Polygon, type Pt } from '../geometry/index.ts';
import { loadRuleset, resolveIfApplicable, type LoadedRuleset, type Violation } from '../rules/index.ts';
import { boxArea, type Box, type Tier } from './apartmentForm.ts';
import { nearest } from './mainStreet.ts';
import type { FloorPlan, HomeBox } from './apartmentFloor.ts';
import { planCheck, ruleRow, type Level, type LimitRow, type PlanCheck } from './limits.ts';

export const AMENITY_DEFAULTS: LoadedRuleset = loadRuleset(data);
export const amenityRow = (k: string): LimitRow => ruleRow(AMENITY_DEFAULTS, `design.amenity.${k}`);
const of = (k: string) => amenityRow(k).value;

export type HomeKind = 'apartment' | 'condo_townhouse' | 'stacked_townhouse' | 'back_to_back_townhouse';
export const AMENITY_PLACES = ['roof', 'ground', 'building'] as const;
export type AmenityPlace = (typeof AMENITY_PLACES)[number];
/** What the person sets: where the rooms go, and rates of their own (m2 a home). */
export interface AmenityEdit { place?: AmenityPlace; indoor?: number; outdoor?: number }
export interface AmenityTown { name: string; rules: LoadedRuleset | null }
/** An area asked for, whose figure it is, and whether it is in force. */
export interface Asked { area: number; row: LimitRow; law: boolean }
export interface AmenityQuery {
  town: AmenityTown | null;
  /** Homes on the lot by kind. */
  parts: readonly { kind: HomeKind; homes: number }[];
  /** Homes in the other parts of a block with a mix: they count toward the fewest homes, and toward one rate for the whole lot. */
  elsewhere?: readonly { kind: HomeKind; homes: number }[];
  zone: string | null; lot: number; storeys: number;
  edit?: AmenityEdit;
}
export interface AmenityNeed {
  /** Whether a rate was found, does not apply to this few homes, is counted with the apartments on the lot, or was not found. */
  state: 'asked' | 'none' | 'counted' | 'not-found';
  /** Fewest homes the rate applies to, where the municipality says. */
  from: number | null;
  homes: number;
  total: Asked | null; indoor: Asked | null; outdoor: Asked | null;
  /** Outdoor space that has to join an indoor room, and private space beside the shared (m2 a home). */
  together: Asked | null; own: Asked | null;
  /** Outdoor space that has to be at the ground. */
  ground: Asked | null;
  /** Whether indoor space counts here. */
  indoorCounts: boolean;
  /** What the drawing aims for (m2): the person's own rates, else the municipality's. */
  aim: { indoor: number; outdoor: number };
  /** Which of the two the person set. */
  set: { indoor: boolean; outdoor: boolean };
}

/** What is asked of the homes on a lot. */
export function amenityNeed(q: AmenityQuery): AmenityNeed {
  const rules = q.town?.rules ?? null, rest = q.elsewhere ?? [], sumOf = (l: AmenityQuery['parts']) => l.reduce((s, p) => s + p.homes, 0), here = sumOf(q.parts), all = here + sumOf(rest), at = (id: string, kind: HomeKind, homes: number) => (rules?.rules.has(`amenity.${id}`) ? resolveIfApplicable(rules, `amenity.${id}`, { type: kind, zone: q.zone ?? '', homes, all, lot: q.lot, storeys: q.storeys }) : null);
  // Where one rate covers every home on the lot, the other homes are counted with the apartments.
  const flat = (l: AmenityQuery['parts']) => l.some((p) => p.kind === 'apartment' && p.homes > 0), whole = (flat(q.parts) || flat(rest)) && at('whole', 'apartment', all)?.value === 1, joined = whole && flat(q.parts), elsewhere = whole && !joined, parts = elsewhere ? [] : joined ? [{ kind: 'apartment' as const, homes: all }] : q.parts.filter((p) => p.homes > 0);
  const row = (id: string, r: NonNullable<ReturnType<typeof at>>): Omit<Asked, 'area'> => {
    const c = r.citation, law = /By-law/.test(c.document) && (r.status === 'transcribed' || r.status === 'verified');
    return { law, row: { value: r.value, ruleId: `amenity.${id}`, basis: law ? 'by-law' : 'guideline', source: `${c.document}, ${c.clause}`, confirm: '', ...(c.url ? { url: c.url } : {}) } };
  };
  const froms = parts.map((p) => at('from', p.kind, p.homes)), applies = (i: number) => !froms[i] || all >= froms[i]!.value;
  /** Each kind of home has its own rate; they add up. */
  const sum = (id: string): Asked | null => {
    const found = parts.flatMap((p, i) => { const r = applies(i) ? at(id, p.kind, p.homes) : null; return r ? [{ area: r.value, ...row(id, r) }] : []; });
    return found.length ? { ...found[0]!, area: found.reduce((s, f) => s + f.area, 0), law: found.every((f) => f.law) } : null;
  };
  const total = sum('total'), indoor = sum('indoor'), outdoor = sum('outdoor'), found = total ?? indoor ?? outdoor, few = froms.find((f, i) => f && !applies(i));
  const counts = !parts.some((p) => at('indoorCounts', p.kind, p.homes)?.value === 0), homes = Math.max(joined ? all : here, 1), own = q.edit ?? {}, start = !found && !few && !elsewhere && flat(q.parts) ? here * of('start.outdoor') : 0;
  // Where only an outdoor least is given, the rest of the total is drawn indoors. Where neither is, it is all drawn outdoors.
  const inside = own.indoor !== undefined ? own.indoor * homes : indoor ? indoor.area : total && outdoor && counts ? total.area - outdoor.area : 0;
  const outside = own.outdoor !== undefined ? own.outdoor * homes : Math.max(start, outdoor?.area ?? 0, total ? total.area - (counts ? inside : 0) : 0, 0);
  return {
    state: elsewhere ? 'counted' : found ? 'asked' : few ? 'none' : 'not-found', from: froms.find((f) => f)?.value ?? null, homes, total, indoor, outdoor, together: sum('together'), own: sum('private'), ground: sum('ground'), indoorCounts: counts,
    aim: { indoor: inside, outdoor: outside }, set: { indoor: own.indoor !== undefined, outdoor: own.outdoor !== undefined },
  };
}

/** How far a shared terrace stands in from the roof edge: the municipality's figure, else Plot's suggestion. */
export function edgeOf(q: Pick<AmenityQuery, 'town' | 'zone' | 'storeys'>, kind: HomeKind = 'apartment'): LimitRow {
  const id = 'amenity.edge', r = q.town?.rules?.rules.has(id) ? resolveIfApplicable(q.town.rules, id, { type: kind, zone: q.zone ?? '', homes: 0, all: 0, lot: 0, storeys: q.storeys }) : null;
  return r ? { value: r.value, ruleId: id, basis: /By-law/.test(r.citation.document) ? 'by-law' : 'guideline', source: `${r.citation.document}, ${r.citation.clause}`, confirm: '', ...(r.citation.url ? { url: r.citation.url } : {}) } : amenityRow('edge');
}

/** A shared room with the outdoor space it opens on. Boxes are in the frame of the front street. */
export interface RoofAmenity {
  building: number; level: number;
  room: Box[]; roomArea: number;
  terrace: Polygon; terraceArea: number;
  /** The doors from the room to the terrace: where each is, and the way out. */
  doors: { at: Pt; out: Pt }[];
  /** From the nearest lifts to the room (m), and homes the room takes the place of. */
  lifts: number; homes: number;
}

const ringOf = (b: Box): Polygon => polygon([pt(b.x0, b.y0), pt(b.x1, b.y0), pt(b.x1, b.y1), pt(b.x0, b.y1)]);
/** Land at least this wide everywhere (m). */
const wideAs = (land: readonly Polygon[], w: number) => intersection(offset(offset(land, -w / 2 + 1e-3), w / 2 - 1e-3), land);
/** How close two walls are to share a door (m), and the least length of wall to put one in. */
const TOUCH = 0.15, DOOR_WALL = 1.5;
const partsOf = (h: HomeBox): Box[] => [{ x0: h.x0, x1: h.x1, y0: h.y0, y1: h.y1 }, ...(h.more ?? [])];
/** The length of wall some boxes share with open land. */
const shared = (boxes: readonly Box[], land: readonly Polygon[]) => (land.length ? totalArea(intersection(difference(offset(boxes.map(ringOf), TOUCH), boxes.map(ringOf)), land)) / TOUCH : 0);
/** Whether two homes stand against each other for more than a corner. */
const beside = (a: Box, b: Box) => { const x = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0), y = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0); return (Math.abs(x) < 0.01 && y > 1) || (Math.abs(y) < 0.01 && x > 1); };

/** The places in a wall of the room where a door to the terrace fits: one, or two well apart where the room needs them. */
function terraceDoors(room: readonly Box[], terrace: Polygon, count: number): RoofAmenity['doors'] {
  const all: { at: Pt; out: Pt }[] = [];
  for (const b of room) for (const [a, z, out] of [[pt(b.x0, b.y0), pt(b.x1, b.y0), pt(0, -1)], [pt(b.x1, b.y0), pt(b.x1, b.y1), pt(1, 0)], [pt(b.x0, b.y1), pt(b.x1, b.y1), pt(0, 1)], [pt(b.x0, b.y0), pt(b.x0, b.y1), pt(-1, 0)]] as const) {
    const l = Math.hypot(z.x - a.x, z.y - a.y), open: number[] = [];
    for (let d = 1; d <= l - 1; d += 0.5) { const p = pt(a.x + ((z.x - a.x) * d) / l, a.y + ((z.y - a.y) * d) / l); if ([-0.8, 0, 0.8].every((k) => pointInPolygon(pt(p.x + ((z.x - a.x) / l) * k + out.x * TOUCH, p.y + ((z.y - a.y) / l) * k + out.y * TOUCH), terrace))) open.push(d); }
    const at = (d: number) => all.push({ at: pt(a.x + ((z.x - a.x) * d) / l, a.y + ((z.y - a.y) * d) / l), out });
    if (open.length) { at(open[Math.floor(open.length / 2)]!); if (open.length > 4) { at(open[0]!); at(open.at(-1)!); } }
  }
  if (!all.length) return [];
  if (count < 2) return [all[0]!];
  let best = [all[0]!], far = 2;
  for (const p of all) for (const o of all) { const d = Math.hypot(p.at.x - o.at.x, p.at.y - o.at.y); if (d > far) { far = d; best = [p, o]; } }
  return best;
}

/**
 * The amenity room beside the best shared terrace: on the first floor above a roof left by a base or a step-back, in
 * place of the homes that face it. Null where no roof is wide enough once its edge and the homes beside it are kept
 * clear. The room is as many whole homes as the area asked for takes.
 */
export function roofAmenity(q: { floors: readonly FloorPlan[]; stacks: readonly (readonly Tier[])[]; indoor: number; outdoor: number; edge: number }): RoofAmenity | null {
  if (q.indoor <= 0) return null;
  const least = of('width'), buffer = of('buffer');
  let best: RoofAmenity | null = null, score = -Infinity;
  for (const f of q.floors) {
    if (f.from < 2) continue;
    const at = (k: number) => q.stacks[f.building]!.filter((t) => t.from <= k && t.to >= k).map((t) => ringOf(t.box)), below = union(at(f.from - 1)), on = union(at(f.from)), roof = difference(below, on);
    if (totalArea(roof) < least * least) continue;
    const open = intersection(roof, offset(below, -q.edge));
    if (!wideAs(open, least).length) continue;
    const facing = f.homes.filter((h) => shared(partsOf(h), open) >= DOOR_WALL), tried = new Set<string>();
    for (const first of facing) {
      const group = [first], area = () => group.reduce((s, h) => s + partsOf(h).reduce((a, b) => a + boxArea(b), 0), 0);
      while (area() < q.indoor) {
        const next = facing.filter((h) => !group.includes(h) && group.some((g) => beside(g, h))).sort((a, b) => boxArea(b) - boxArea(a))[0];
        if (!next) break;
        group.push(next);
      }
      const key = group.map((h) => f.homes.indexOf(h)).sort((a, b) => a - b).join();
      if (tried.has(key) || group.length >= f.homes.length) continue;
      tried.add(key);
      const room = group.flatMap(partsOf), others = f.homes.filter((h) => !group.includes(h)).flatMap(partsOf).map(ringOf);
      // The homes that stay keep a planted strip outside their windows.
      const piece = wideAs(others.length ? difference(open, offset(others, buffer)) : open, least).filter((p) => shared(room, [p]) >= DOOR_WALL).sort((a, b) => polygonArea(b) - polygonArea(a))[0];
      if (!piece || polygonArea(piece) < least * least) continue;
      const outside = polygonArea(piece), inside = area(), lift = f.lifts.length ? Math.min(...f.lifts.map((l) => Math.min(...room.map((b) => Math.hypot(Math.max(b.x0 - l.x, 0, l.x - b.x1), Math.max(b.y0 - l.y, 0, l.y - b.y1)))))) : 0;
      const doors = terraceDoors(room, piece, inside / of('people.space') > of('people.room') ? 2 : 1);
      if (!doors.length) continue;
      const s = Math.min(inside, q.indoor) + Math.min(outside, q.outdoor) - 0.2 * Math.max(0, inside - q.indoor) - 0.1 * lift;
      if (s > score) { score = s; best = { building: f.building, level: f.from, room, roomArea: inside, terrace: piece, terraceArea: outside, doors, lifts: lift, homes: group.length }; }
    }
  }
  return best;
}

/** The floors with the amenity room in place: its floor is drawn on its own, without the homes it took. */
export function withRoom(floors: readonly FloorPlan[], r: RoofAmenity): FloorPlan[] {
  const isRoom = (h: HomeBox) => r.room.some((b) => Math.abs(b.x0 - h.x0) < 1e-6 && Math.abs(b.x1 - h.x1) < 1e-6 && Math.abs(b.y0 - h.y0) < 1e-6 && Math.abs(b.y1 - h.y1) < 1e-6);
  return floors.flatMap((f) => (f.building !== r.building || f.from !== r.level ? [f] : [{ ...f, to: f.from, homes: f.homes.filter((h) => !isRoom(h)), amenity: r.room }, ...(f.to > f.from ? [{ ...f, from: f.from + 1 }] : [])]));
}

/** A one-storey building with the shared rooms, the walk to it, and the middle of the side its outdoor space is on. */
export interface AmenityBuilding { polygon: Polygon; area: number; door: { at: Pt; out: Pt }; walk: Polygon[]; garden: { at: Pt; out: Pt } }
/**
 * A place for a shared amenity building: in open ground clear of the other buildings, nearest the middle of the
 * entrances, with a straight walk to the nearest path. Null where the open ground does not hold it.
 */
export function amenityBuilding(q: { yard: readonly Polygon[]; green?: readonly Polygon[]; bodies: readonly Polygon[]; walkways: readonly Polygon[]; /** Shared lanes that do for a walk where no walk is near. */ lanes?: readonly Polygon[]; doors: readonly Pt[]; area: number; u: Pt; walk: number; /** Lines of the streets around: it stands no nearer to one than the buildings do. */ streets?: readonly (readonly Pt[])[] }): AmenityBuilding | null {
  if (q.area <= 0 || !q.doors.length) return null;
  const n = pt(-q.u.y, q.u.x), ground = union([...q.yard, ...(q.green ?? [])]), room = difference(offset(ground, -1), offset([...q.bodies], of('apart')));
  const mid = pt(q.doors.reduce((s, d) => s + d.x, 0) / q.doors.length, q.doors.reduce((s, d) => s + d.y, 0) / q.doors.length), reach = offset(union([...ground, ...q.walkways, ...(q.lanes ?? [])]), 0.02);
  const boxAt = (c: Pt, a: number, b: number) => polygon([[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => pt(c.x + (q.u.x * a * i!) / 2 + (n.x * b * j!) / 2, c.y + (q.u.y * a * i!) / 2 + (n.y * b * j!) / 2)));
  const holds = (land: readonly Polygon[], p: Polygon) => totalArea(difference([p], land)) < 0.01;
  const spots: { c: Pt; a: number; b: number; far: number }[] = [], short = of('side');
  for (const piece of room) {
    if (polygonArea(piece) < q.area) continue;
    const xs = piece.outer.map((v) => v.x), ys = piece.outer.map((v) => v.y);
    for (const ratio of [1.5, 1, 2.5]) for (const turned of [false, true]) {
      const deep = Math.sqrt(q.area / ratio), a = turned ? deep : deep * ratio, b = turned ? deep * ratio : deep;
      if (deep < short) continue;
      for (let x = Math.min(...xs); x < Math.max(...xs); x += 2) for (let y = Math.min(...ys); y < Math.max(...ys); y += 2) { const c = pt(x, y); if (pointInPolygon(c, piece)) spots.push({ c, a, b, far: Math.hypot(x - mid.x, y - mid.y) }); }
    }
  }
  spots.sort((x, y) => x.far - y.far);
  const toStreet = (vs: readonly Pt[]) => Math.min(Infinity, ...(q.streets ?? []).filter((s) => s.length > 1).flatMap((s) => vs.map((v) => nearest(v, s)))), line = q.streets?.length ? toStreet(q.bodies.flatMap((b) => b.outer)) : 0;
  for (const paths of [q.walkways, ...(q.lanes?.length ? [q.lanes] : [])]) for (const s of spots) {
    const body = boxAt(s.c, s.a, s.b);
    if (!body.outer.every((v) => room.some((p) => pointInPolygon(v, p)) && toStreet([v]) >= line - 1e-6) || !holds(room, body)) continue;
    // The door is on the side with the shortest straight walk to a path; the garden is on the other side.
    let way: { d: number; out: Pt; at: Pt; walk: Polygon } | null = null;
    for (const [dir, half, wide] of [[q.u, s.a / 2, n], [pt(-q.u.x, -q.u.y), s.a / 2, n], [n, s.b / 2, q.u], [pt(-n.x, -n.y), s.b / 2, q.u]] as const) {
      const at = pt(s.c.x + dir.x * half, s.c.y + dir.y * half);
      for (let d = 0.5; d < 40 && (!way || d < way.d); d += 0.5) {
        const tip = pt(at.x + dir.x * d, at.y + dir.y * d);
        if (!paths.some((w) => pointInPolygon(tip, w))) continue;
        const k = q.walk / 2, strip = polygon([pt(at.x + wide.x * k, at.y + wide.y * k), pt(tip.x + wide.x * k, tip.y + wide.y * k), pt(tip.x - wide.x * k, tip.y - wide.y * k), pt(at.x - wide.x * k, at.y - wide.y * k)]);
        if (holds(reach, strip)) way = { d, out: dir, at, walk: strip };
        break;
      }
    }
    if (!way) continue;
    const half = Math.abs(way.out.x * q.u.x + way.out.y * q.u.y) > 0.5 ? s.a / 2 : s.b / 2;
    return { polygon: body, area: q.area, door: { at: way.at, out: way.out }, walk: difference([way.walk], [...q.walkways, ...(q.lanes ?? [])]), garden: { at: pt(s.c.x - way.out.x * half, s.c.y - way.out.y * half), out: pt(-way.out.x, -way.out.y) } };
  }
  return null;
}

/** What the block has, once its rooms and its shared ground are drawn. */
export interface AmenityMade {
  indoor: number; /** Shared terraces, and shared space at the ground (m2). */ terrace: number; ground: number;
  place: AmenityPlace | null;
  /** Indoor space above the ground, beside a terrace (m2), and the size of an amenity building no open ground holds. */
  above?: number; noRoom?: number;
  /** Outdoor space joined to an indoor room (m2). */
  joined: number;
  /** From the lifts to the room, and from the farthest entrance to a shared building (m). */
  lifts?: number; walk?: number;
  /** The largest room and terrace (m2). */
  room: number; roof: number; doors: number;
  edge?: LimitRow;
}
const n0 = (v: number) => Math.round(v).toLocaleString('en-CA'), n1 = (v: number) => v.toLocaleString('en-CA', { maximumFractionDigits: 1 });
const PLACE_TEXT: Record<AmenityPlace, string> = { roof: 'beside a roof terrace', ground: 'on the ground floor', building: 'in a shared amenity building' };

/** Each amenity figure against what is there. Areas a by-law in force asks for can stop a plan; a guideline or a by-law under appeal warns. */
export function amenityChecks(need: AmenityNeed, got: AmenityMade, town: string | null): PlanCheck[] {
  const out: PlanCheck[] = [], mine: LimitRow = { value: 0, basis: 'suggestion', source: '', ruleId: 'design.amenity.set', confirm: '' }, whole = got.terrace + got.ground, counted = whole + (need.indoorCounts ? got.indoor : 0);
  const area = (item: string, label: string, a: Asked | null, have: number, more = '') => { if (!a) return; const ok = have >= a.area - 0.5; out.push(planCheck(item, label, ok ? 'fine' : a.law ? 'stop' : 'warn', a.row, `${n0(have)} m\u00b2 for ${need.homes} homes; at least ${n0(a.area)} m\u00b2.${more}`)); };
  if (need.state === 'not-found') out.push({ ...planCheck('rate', 'Amenity rate', 'ask', mine, `${town ? `${town}, for this kind of home and zone: not found.` : 'Choose a municipality to look its rate up.'} Enter your own rate to hold the plan to one.${need.aim.outdoor > 0 && !need.set.outdoor ? ` Shared outdoor space is drawn at ${n1(need.aim.outdoor / need.homes)} m\u00b2 a home to start, an example from Clarington\u2019s guideline.` : ''}`), basis: 'none' as PlanCheck['basis'] });
  if (need.state === 'none') out.push({ ...planCheck('rate', 'Amenity rate', 'fine', mine, `None is asked for under ${need.from} homes.`), basis: 'guideline', source: town ?? '' });
  if (need.state === 'counted') out.push({ ...planCheck('rate', 'Amenity rate', 'fine', mine, 'These homes are counted with the apartments on the lot.'), basis: 'by-law', source: town ?? '' });
  area('total', 'Amenity space', need.total, counted, need.indoorCounts ? ` ${n0(got.indoor)} m\u00b2 indoors and ${n0(whole)} m\u00b2 outdoors.` : ' Indoor space does not count here.');
  area('indoor', 'Indoor amenity space', need.indoor, got.indoor);
  area('outdoor', 'Outdoor amenity space', need.outdoor, whole);
  area('ground', 'Outdoor amenity space at the ground', need.ground, got.ground);
  for (const [k, have] of [['indoor', got.indoor], ['outdoor', whole]] as const) if (need.set[k]) out.push({ ...planCheck(`set-${k}`, `Your ${k} rate`, have >= need.aim[k] - 0.5 ? 'fine' : 'warn', mine, `${n0(have)} m\u00b2 of ${n0(need.aim[k])} m\u00b2, at ${n1(need.aim[k] / need.homes)} m\u00b2 a home.`), basis: 'set' as PlanCheck['basis'] });
  if (need.own) out.push(planCheck('private', 'Private outdoor space', 'ask', need.own.row, `${n1(need.own.row.value)} m\u00b2 a home on balconies, patios or yards. It is not measured here.`));
  if (got.indoor > 0) {
    if (need.together) area('together', 'Outdoor space joined to the indoor room', need.together, got.joined);
    else out.push(planCheck('together', 'Outdoor space beside the indoor room', got.joined > 0 ? 'fine' : 'warn', amenityRow('buffer'), got.joined > 0 ? `${n0(got.joined)} m\u00b2 opens from the room.` : 'The outdoor space is not beside the indoor room.'));
  } else if (need.together) area('together', 'Outdoor space joined to the indoor room', need.together, 0);
  if (got.noRoom) out.push(planCheck('noRoom', 'Shared amenity building', 'warn', amenityRow('apart'), `No open ground on a walk holds a building of ${n0(got.noRoom)} m\u00b2, clear of the other buildings and the parking. Put the rooms in the building, or parking underground.`));
  if (got.edge && got.terrace > 0) out.push(planCheck('edge', 'Terrace from the roof edge', 'fine', got.edge, `Set in ${n1(got.edge.value)} m.${got.edge.basis === 'suggestion' && town ? ` Figure for ${town}: not found.` : ''}`));
  const far = (item: string, label: string, key: string, d: number | undefined) => { if (d === undefined) return; const r = amenityRow(key); out.push(planCheck(item, label, d <= r.value + 0.05 ? 'fine' : 'warn', r, `${n0(d)} m; ${n0(r.value)} m or less is a good target.`)); };
  far('lifts', 'Lifts to the amenity room', 'lifts', got.lifts); far('walk', 'Farthest entrance to the amenity building', 'walk', got.walk);
  const people = (a: number) => Math.floor(a / of('people.space'));
  if (people(got.room) > of('people.room')) out.push(planCheck('people', 'Doors of the amenity room', 'ask', amenityRow('people.room'), `${n0(got.room)} m\u00b2 holds about ${people(got.room)} people at tables, so it needs two doors. ${got.doors} drawn. Confirm with a Building Code consultant.`));
  if (people(got.roof) > of('people.roof')) out.push(planCheck('roofExits', 'Ways off the roof terrace', 'ask', amenityRow('people.roof'), `${n0(got.roof)} m\u00b2 holds about ${people(got.roof)} people at tables, so it needs two separate ways out. Limit the number of people or add a stair. Confirm with a Building Code consultant.`));
  return out;
}
/** Where the rooms are, in words. */
export function placeText(m: AmenityMade, hall = 0): string {
  const at: [number, AmenityPlace][] = [[m.above ?? 0, 'roof'], [m.indoor - (m.above ?? 0) - hall, 'ground'], [hall, 'building']], used = at.filter(([a]) => a > 0.5);
  return used.map(([a, p]) => `${n0(a)} m\u00b2 ${PLACE_TEXT[p]}`).join(', ') || 'None drawn';
}

/** Areas short of a by-law in force, for the list of rules the plan breaks. */
export function amenityViolations(need: AmenityNeed, checks: readonly PlanCheck[], rules: LoadedRuleset | null, block: { id: string; label: string }, got: AmenityMade): Violation[] {
  const have: Record<string, number> = { total: got.terrace + got.ground + (need.indoorCounts ? got.indoor : 0), indoor: got.indoor, outdoor: got.terrace + got.ground, together: got.joined };
  return (['total', 'indoor', 'outdoor', 'together'] as const).flatMap((k) => {
    const a = need[k], rule = rules?.rules.get(`amenity.${k}`)?.rule;
    if (!a || !rule || checks.find((c) => c.item === k)?.level !== ('stop' as Level)) return [];
    return [{ ruleId: rule.id, title: `${block.label}: ${rule.title.toLowerCase()} is below the by-law`, citation: rule.citation, comparator: 'min' as const, unit: 'm2' as const, required: a.area, provided: have[k]!, delta: have[k]! - a.area, geometryRef: block.id }];
  });
}
