/**
 * Site services of a laid-out block, checked (SPEC Phase 17): a fire route to every entrance, a place for a transformer,
 * where waste enclosures and loading spaces stand, and the size and frontage of a school site.
 *
 * Values come from the municipality chosen (rulesets/site-services), then from what the person set, then from the
 * suggestions in rulesets/plot-design-defaults/site-services.json. Fire routes also keep to the Ontario Building Code
 * (rulesets/ontario-building-code), and the stricter figure wins. Only the code or a by-law in force can fail a plan; a
 * guideline is a warning; a value under appeal or not found is a note. Pure functions.
 */
import data from '../../rulesets/plot-design-defaults/site-services.json' with { type: 'json' };
import code from '../../rulesets/ontario-building-code/fire-routes.json' with { type: 'json' };
import caps from '../../rulesets/ontario-20-98/school-sites.json' with { type: 'json' };
import { bufferLine, difference, intersection, offset, pointInPolygon, polygonArea, pt, totalArea, union, type Polygon, type Pt } from '../geometry/index.ts';
import { loadRuleset, resolveIfApplicable, type LoadedRuleset } from '../rules/index.ts';
import type { BesideStreet } from './mainStreet.ts';
import { nearest } from './mainStreet.ts';
import { cornerRadius, truckTrip } from './truckRoute.ts';
import type { WasteRoom } from './waste.ts';
import type { WasteCheck } from './wasteChecks.ts';

export const SERVICE_DEFAULTS: LoadedRuleset = loadRuleset(data);
const CAPS: LoadedRuleset = loadRuleset(caps);
/** What the Ontario Building Code asks of a fire route, in every municipality. */
export const FIRE_CODE: LoadedRuleset = loadRuleset(code);
const CODE = (k: 'storeys' | 'area') => FIRE_CODE.rules.get(`services.fire.${k}`)!.rule.value!;

export const SERVICE_KEYS = ['fire.width', 'fire.radius', 'fire.clear', 'fire.faceMin', 'fire.faceMax', 'fire.deadEnd', 'fire.turnHead', 'fire.turnCircle', 'fire.slopeChange', 'fire.walk', 'fire.hydrant', 'fire.truck.length', 'fire.truck.width', 'transformer.size', 'transformer.door', 'transformer.side', 'transformer.tree', 'transformer.road', 'school.elementary.area', 'school.elementary.frontage', 'school.secondary.area', 'school.secondary.frontage', 'road.tree'] as const;
export type ServiceKey = (typeof SERVICE_KEYS)[number];
export type ServiceValues = Partial<Record<ServiceKey, number>>;
export interface ServiceRules {
  value: Record<ServiceKey, number>;
  /** Whose value it is: the Building Code's, the municipality's, the person's, or Plot's suggestion. */
  source: Record<ServiceKey, { text: string; url?: string; basis: 'code' | 'guideline' | 'set' | 'suggestion' }>;
  town: LoadedRuleset | null;
}
export function serviceRules(town: LoadedRuleset | null = null, own: ServiceValues = {}): ServiceRules {
  const value = {} as ServiceRules['value'], source = {} as ServiceRules['source'];
  for (const k of SERVICE_KEYS) {
    const theirs = town?.rules.get(`services.${k}`)?.rule, r = theirs ?? SERVICE_DEFAULTS.rules.get(`design.services.${k}`)!.rule, set = theirs ? undefined : own[k];
    // The Province sets the least; a figure that asks for no more than the code is the code's.
    const law = FIRE_CODE.rules.get(`services.${k}`)?.rule, ours = theirs?.value ?? set, stricter = law && ours !== undefined && (law.comparator === 'min' ? ours > law.value! : ours < law.value!);
    if (law && !stricter) { value[k] = law.value!; source[k] = { text: `${law.citation.document}, ${law.citation.clause}`, ...(law.citation.url ? { url: law.citation.url } : {}), basis: 'code' }; continue; }
    value[k] = set ?? r.value!;
    source[k] = set !== undefined ? { text: 'Set in this project', basis: 'set' } : { text: r.citation.document === 'Plot design default' ? r.citation.document : `${r.citation.document}, ${r.citation.clause}`, ...(r.citation.url ? { url: r.citation.url } : {}), basis: theirs ? 'guideline' : 'suggestion' };
  }
  return { value, source, town };
}

/** The curb radius that lets a fire route turn from one lane to another at its full width (m). */
export const fireCorner = (r: ServiceRules, lane: number): number => cornerRadius({ length: 0, width: r.value['fire.width'], radius: r.value['fire.radius'], reverse: 0 }, lane, lane, 0);

/** A pad-mounted transformer: its base, the space kept clear round it, and the way its door faces. */
export interface TransformerSpot { pad: Polygon; clear: Polygon; door: Pt }

export type ServiceItem = 'fire' | 'fireFace' | 'fireEnd' | 'fireTurn' | 'fireRows' | 'fireSlab' | 'laneWay' | 'fireClear' | 'transformer' | 'enclosureYard' | 'enclosureHomes' | 'enclosureLine' | 'enclosureRoof' | 'loadingYard' | 'schoolArea' | 'schoolFrontage' | 'schoolPark' | 'schoolFunded';
export interface ServiceCheck extends Omit<WasteCheck, 'item' | 'basis'> { item: ServiceItem; basis: WasteCheck['basis'] | 'code' | 'suggestion' | 'set' }
export interface BlockServices {
  /** The fire route inside the block; empty where the public streets serve every entrance. */
  fireRoute: Polygon[];
  /** The middle of it. */
  fireLines: Pt[][];
  transformer: TransformerSpot | null;
  checks: ServiceCheck[];
}

const n1 = (v: number) => v.toLocaleString('en-CA', { maximumFractionDigits: 1 }), plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const cited = (r: ServiceRules, k: ServiceKey) => { const s = r.source[k]; return { basis: s.basis, source: s.text, ...(s.url ? { url: s.url } : {}) }; };

/** Room to either side of the band in the search (m): the search moves on a grid, so it cannot follow the middle of a lane exactly. And how finely a line of sight is tested (m). */
const PLAY = 0.25, LOOK = 0.5;
/** Hairline seams between pieces of pavement are closed when the route is drawn (m). */
const SEAM = 0.05;
/** Pavement each side of a street's middle where no cross-section was found, as a share of the right-of-way. Only to measure from the curb, not a standard. */
const PAVED = 0.45;

export interface FireQuery {
  doors: readonly { at: Pt }[];
  bodies: readonly Polygon[];
  streets: readonly BesideStreet[];
  /** The lanes and aisles, or null where the block is laid out without vehicle access. */
  room: Pick<WasteRoom, 'pavement' | 'gates' | 'turns' | 'axis'> | null;
  /** Rows of townhouses are measured along the walk to the entrance; other buildings from the building face. */
  rows: boolean;
  /** The longest lane with one way out, where the layout knows it (m). */
  deadEnd?: number;
  /** Storeys of the buildings, where the layout knows them. */
  storeys?: number;
}

/** Pavement width of a street of this right-of-way in the municipality's cross-sections, or null where none was found. */
export const pavementOf = (r: ServiceRules, row: number): number | null => sectionOf(r, row)?.pavement ?? null;

/** A building's corners, and the building a little smaller, so a way along its wall is not a way through it. */
interface Body { corners: readonly Pt[]; core: Polygon[] }
function reachOf(d: Pt, body: Body | undefined, to: (p: Pt) => { d: number; at: Pt }): number {
  const straight = to(d), l = Math.hypot(straight.at.x - d.x, straight.at.y - d.y), blocked = (a: Pt, b: Pt) => { if (!body) return false; const m = Math.hypot(b.x - a.x, b.y - a.y); for (let s = LOOK; s < m - LOOK; s += LOOK) if (body.core.some((k) => pointInPolygon(pt(a.x + ((b.x - a.x) * s) / m, a.y + ((b.y - a.y) * s) / m), k))) return true; return false; };
  if (!l || !blocked(d, straight.at)) return straight.d;
  // Round the end of the building.
  return Math.min(...body!.corners.map((c) => (blocked(d, c) ? Infinity : Math.hypot(c.x - d.x, c.y - d.y) + to(c).d)), Infinity);
}

export function checkFire(q: FireQuery, r: ServiceRules): Pick<BlockServices, 'fireRoute' | 'fireLines' | 'checks'> {
  const v = r.value, checks: ServiceCheck[] = [], most = v[q.rows ? 'fire.walk' : 'fire.faceMax'], key: ServiceKey = q.rows ? 'fire.walk' : 'fire.faceMax', where = q.rows ? 'walking distance' : 'distance';
  if (!q.doors.length) return { fireRoute: [], fireLines: [], checks };
  // The code asks for a route to a building over three storeys or over 600 m2; for others its figures are only a suggestion.
  const over = q.bodies.map((b) => (q.storeys ?? 0) > CODE('storeys') || polygonArea(b) > CODE('area')), applies = over.some(Boolean);
  const cite = (k: ServiceKey) => { const c = cited(r, k); return c.basis === 'code' && !applies ? { ...c, basis: 'suggestion' as const } : c; };
  const fails = (k: ServiceKey, bad: boolean, provided: number, count = false): Pick<ServiceCheck, 'violation'> => { const rule = FIRE_CODE.rules.get(`services.${k}`)?.rule; return bad && applies && r.source[k].basis === 'code' && rule ? { violation: count ? { ruleId: rule.id, citation: rule.citation, comparator: 'max', unit: 'count', required: 0, provided, delta: provided } : { ruleId: rule.id, citation: rule.citation, comparator: rule.comparator, unit: rule.unit, required: rule.value!, provided, delta: provided - rule.value! } } : {}; };
  const add = (c: ServiceCheck) => checks.push(c), shapes = q.bodies.map((b): Body => ({ corners: b.outer, core: offset([b], -LOOK) })), bodyOf = q.doors.map((d) => shapes[q.bodies.findIndex((b) => nearest(d.at, [...b.outer, b.outer[0]!]) < 0.1)]);
  const curb = (p: Pt) => { let best = { d: Infinity, at: p }; for (const s of q.streets) { const half = (pavementOf(r, s.width) ?? s.width * PAVED) / 2; s.points.forEach((a, i) => { const b = s.points[i + 1]; if (!b) return; const l2 = (b.x - a.x) ** 2 + (b.y - a.y) ** 2 || 1, t = Math.max(0, Math.min(1, ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / l2)), at = pt(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t), d = Math.max(0, Math.hypot(p.x - at.x, p.y - at.y) - half); if (d < best.d) best = { d, at }; }); } return best; };
  const byStreet = q.doors.map((d, i) => reachOf(d.at, bodyOf[i], curb)), inner = q.doors.map((_, i) => i).filter((i) => byStreet[i]! > most + 1e-6), farStreet = Math.max(0, ...byStreet.filter((d) => d <= most + 1e-6));
  const hydrant = `A hydrant is needed within ${n1(v['fire.hydrant'])} m of each building; hydrants are not on the plan.`, note = (): ServiceCheck => ({ item: 'fireClear', label: 'Fire route clearance and hydrants', ...cite('fire.clear'), status: 'note', text: `Not assessed. ${n1(v['fire.clear'])} m vertical clearance and no more than ${n1(v['fire.slopeChange'])}% change in grade over 15 m along the route. ${hydrant}` });
  // A long row counts as one building unless firewalls divide it, and its entrances are then held to the distance of any other.
  const rowsNear = (to: (p: Pt) => number) => {
    const rows = over.filter(Boolean).length, most15 = v['fire.faceMax'];
    if (!rows) return;
    const far15 = q.doors.filter((d) => over[q.bodies.findIndex((b) => nearest(d.at, [...b.outer, b.outer[0]!]) < 0.1)] && to(d.at) > most15 + 1e-6).length;
    add({ item: 'fireRows', label: 'Rows over 600 m\u00b2 in building area', ...cite('fire.faceMax'), status: far15 ? 'below' : 'meets', text: far15 ? `${plural(rows, 'row is', 'rows are')} over ${CODE('area')} m\u00b2, and ${plural(far15, 'entrance is', 'entrances are')} more than ${n1(most15)} m from a fire route. Firewalls that divide a row into smaller buildings, or shorter rows, would answer this.` : `${plural(rows, 'row is', 'rows are')} over ${CODE('area')} m\u00b2, with every entrance within ${n1(most15)} m of a fire route.` });
  };
  if (!inner.length) {
    add({ item: 'fire', label: 'Fire route', ...cite(key), status: 'meets', text: `The public street serves every entrance: at most ${n1(farStreet)} m ${where} from the curb, ${n1(most)} m maximum.` });
    if (q.rows) rowsNear((p) => curb(p).d);
    add(note());
    return { fireRoute: [], fireLines: [], checks };
  }
  if (!q.room?.pavement.length) {
    add({ item: 'fire', label: 'Fire route', ...cite(key), status: 'below', text: `${plural(inner.length, 'entrance is', 'entrances are')} more than ${n1(most)} m from the public street, and the block has no route a fire truck can use.`, ...fails(key, true, inner.length, true) });
    return { fireRoute: [], fireLines: [], checks };
  }
  const W = v['fire.width'], drive = truckTrip({ pavement: q.room.pavement, gates: q.room.gates, truck: { length: 1, width: W - 2 * PLAY, radius: v['fire.radius'], reverse: 0 }, axis: q.room.axis, places: true });
  const places = drive.places ?? [], near = (p: Pt) => { let k = -1, d = Infinity; places.forEach((x, i) => { const e = (x.at.x - p.x) ** 2 + (x.at.y - p.y) ** 2; if (e < d) { d = e; k = i; } }); return { k, d: Math.max(0, Math.sqrt(d) - W / 2), at: k < 0 ? p : places[k]!.at }; };
  const got = inner.map((i) => { const c = near(q.doors[i]!.at); return { i, k: c.k, d: reachOf(q.doors[i]!.at, bodyOf[i], near) }; }), miss = got.filter((g) => g.d > most + 1e-6), far = Math.max(0, ...got.filter((g) => g.d <= most + 1e-6).map((g) => g.d));
  const size = `A ${n1(W)} m wide route with a ${n1(v['fire.radius'])} m centreline radius`;
  add({ item: 'fire', label: 'Fire route', ...cite(key), status: miss.length ? 'below' : 'meets', text: miss.length ? `${size} leaves ${plural(miss.length, 'entrance', 'entrances')} of ${q.doors.length} beyond the ${n1(most)} m maximum ${where}.` : `${size} serves every entrance the public street does not: at most ${n1(far)} m ${where}, ${n1(most)} m maximum.`, ...fails(key, miss.length > 0, miss.length, true) });
  const lines = [...new Set(got.filter((g) => g.d <= most + 1e-6 && g.k >= 0).map((g) => g.k))].map((k) => places[k]!.trip());
  // Ways to different entrances run a little apart on the same lane, so the route is the pavement round them, out to the curb where lanes meet.
  const strips = lines.flatMap((l) => (l.length > 1 ? bufferLine(l, W / 2) : []));
  const band = strips.length ? offset(offset(intersection(offset(union(strips), (Math.SQRT2 - 1) * (v['fire.radius'] - W / 2)), q.room.pavement), SEAM), -SEAM).filter((p) => polygonArea(p) > W * W) : [];
  if (band.length) {
    // The face with the entrances counts: a drive may pass closer to the end of a building.
    const least = Math.min(...inner.flatMap((i) => band.map((b) => (pointInPolygon(q.doors[i]!.at, b) ? 0 : nearest(q.doors[i]!.at, [...b.outer, b.outer[0]!])))));
    add({ item: 'fireFace', label: 'Fire route setback from entrances', ...cite('fire.faceMin'), status: least >= v['fire.faceMin'] - 0.05 ? 'meets' : 'below', text: `${n1(least)} m provided, ${n1(v['fire.faceMin'])} m minimum.`, ...fails('fire.faceMin', least < v['fire.faceMin'] - 0.05, least) });
    // A route that loops, or has a second way out, has no dead end.
    // Pieces of one drive can lie a hair apart, or not, by how the block is turned on the sheet: they are one drive.
    const paved = offset(offset(q.room.pavement, SEAM), -SEAM), round = paved.some((p) => p.holes.length) || paved.some((p) => q.room!.gates.filter((g) => nearest(g.at, [...p.outer, p.outer[0]!]) < 1).length > 1);
    // With one way in, the dead end runs from the public street. A T on the way lets a truck turn, and then only the lane past it counts.
    const along = (l: readonly Pt[], from = 0) => l.reduce((s, p, i) => (i > from ? s + Math.hypot(p.x - l[i - 1]!.x, p.y - l[i - 1]!.y) : s), 0), tees = q.room.turns.filter((t) => t.length >= v['fire.turnHead'] - 0.05);
    const whole = round ? q.deadEnd ?? 0 : Math.max(...lines.map((l) => along(l))), after = (l: readonly Pt[]) => along(l, Math.max(0, ...tees.map((t) => { let k = 0, d = W; l.forEach((p, i) => { const e = Math.hypot(p.x - t.at.x, p.y - t.at.y); if (e < d) { d = e; k = i; } }); return k; })));
    const past = round ? whole : Math.max(...lines.map(after)), head = Math.max(0, ...q.room.turns.map((t) => t.length)), most = v['fire.deadEnd'], long = whole > most + 0.5, turned = tees.length > 0, need = `a T with a ${n1(v['fire.turnHead'])} m head or a circle ${n1(v['fire.turnCircle'])} m across`;
    add({ item: 'fireEnd', label: 'Fire route dead end', ...cite('fire.deadEnd'), status: long && !(turned && past <= most + 0.5) ? 'below' : 'meets', text: whole < 1 ? 'None: the route has a second way out.' : !long ? `${Math.round(whole)} m, no turnaround needed up to ${n1(most)} m.` : turned ? `${Math.round(whole)} m from the public street, with a turnaround: a T with a ${n1(v['fire.turnHead'])} m head. ${Math.round(past)} m beyond a turnaround, ${n1(most)} m maximum.` : `${Math.round(whole)} m long. Over ${n1(most)} m a turnaround is needed: ${need}. ${turned ? `One is provided, ${Math.round(past)} m from the end.` : head ? `The T provided has a ${n1(head)} m head.` : 'None is provided.'}`, ...fails('fire.deadEnd', long && !(turned && past <= most + 0.5), turned ? past : whole) });
    if (long && turned) {
      const L = v['fire.truck.length'], B = v['fire.truck.width'], ends = lines.map((l) => l.at(-1)!), trip = truckTrip({ pavement: q.room.pavement, gates: q.room.gates, truck: { length: L, width: B, radius: v['fire.radius'], reverse: 0 }, axis: q.room.axis, spots: ends, reach: W, turns: tees.map((t) => ({ at: t.at, along: t.along, head: t.length })) }), out = trip.spots.every(Boolean);
      add({ item: 'fireTurn', label: 'Fire truck turnaround', ...cite('fire.truck.length'), status: out ? 'meets' : 'below', text: `A ${n1(L)} x ${B.toFixed(2)} m fire truck ${out ? 'turns and exits in forward motion' : 'cannot turn and exit in forward motion'}. No standard gives the size of the turnaround: confirm it with the fire department.` });
    }
  }
  if (q.rows) rowsNear((p) => Math.min(curb(p).d, band.length ? near(p).d : Infinity));
  add(note());
  return { fireRoute: band, fireLines: lines, checks };
}

/** Which yard a pad stands in: between the building and the main street, or between it and a side street. */
export function yardOf(pad: Polygon, bodies: readonly Polygon[], streets: readonly BesideStreet[], block: Polygon): 'front' | 'flankage' | null {
  const c = pt(pad.outer.reduce((s, p) => s + p.x, 0) / pad.outer.length, pad.outer.reduce((s, p) => s + p.y, 0) / pad.outer.length), beside = streets.filter((s) => block.outer.some((a, i) => { const b = block.outer[(i + 1) % block.outer.length]!; return Math.hypot(b.x - a.x, b.y - a.y) > 6 && nearest(pt((a.x + b.x) / 2, (a.y + b.y) / 2), s.points) < s.width / 2 + 1.5; }));
  const face = (s: BesideStreet) => Math.min(...bodies.flatMap((b) => b.outer.map((p) => nearest(p, s.points)))), before = (s: BesideStreet) => nearest(c, s.points) < face(s) - 1e-6;
  const way = (s: BesideStreet) => { let k = 0, d = Infinity; s.points.forEach((a, i) => { const b = s.points[i + 1]; if (b) { const e = nearest(c, [a, b]); if (e < d) { d = e; k = i; } } }); return Math.atan2(s.points[k + 1]!.y - s.points[k]!.y, s.points[k + 1]!.x - s.points[k]!.x); };
  const main = [...beside].sort((a, b) => b.width - a.width || face(a) - face(b))[0];
  if (!main) return null;
  if (before(main)) return 'front';
  return beside.some((s) => s !== main && Math.abs(Math.sin(way(s) - way(main))) > Math.SQRT1_2 && before(s)) ? 'flankage' : null;
}

export interface YardQuery { block: Polygon; bodies: readonly Polygon[]; streets: readonly BesideStreet[]; enclosures: readonly Polygon[]; loading: readonly Polygon[]; /** Land with homes near by. */ near: readonly Polygon[]; shared: boolean }
export function checkYards(q: YardQuery, r: ServiceRules): ServiceCheck[] {
  const out: ServiceCheck[] = [], rule = (id: string) => r.town?.rules.get(`services.${id}`)?.rule, law = (s: string) => s === 'transcribed' || s === 'verified';
  for (const [item, label, pads, id] of [['enclosureYard', 'Waste enclosure location', q.enclosures, 'enclosure'], ['loadingYard', 'Loading space location', q.loading, 'loading']] as const) {
    if (!pads.length) continue;
    const front = rule(`${id}.front`), side = rule(`${id}.flankage`), at = pads.map((p) => yardOf(p, q.bodies, q.streets, q.block)), bad = at.filter((y) => (y === 'front' && front) || (y === 'flankage' && side)).length, what = id === 'loading' ? plural(bad, 'loading space', 'loading spaces') : plural(bad, 'waste enclosure', 'waste enclosures');
    const where = at.includes('front') ? 'in the front yard' : at.includes('flankage') ? 'in the flankage yard' : 'behind or beside the building, clear of the front yard';
    if (!front) { out.push({ item, label, basis: 'none', source: 'No rule found', status: 'note', text: `${where[0]!.toUpperCase()}${where.slice(1)}. ${r.town ? 'No rule was found for this municipality.' : 'Select a municipality to check against its by-law.'}` }); continue; }
    const hard = law(front.status), c = front.citation, base = { item, label, source: `${c.document}, ${c.clause}`, ...(c.url ? { url: c.url } : {}) };
    if (!hard) { out.push({ ...base, basis: 'draft', status: 'note', text: `${where[0]!.toUpperCase()}${where.slice(1)}. The rule is not confirmed as in force: ${c.text}` }); continue; }
    out.push({ ...base, basis: 'by-law', status: bad ? 'below' : 'meets', text: bad ? `${what} ${where}, where the by-law allows none.` : `${where[0]!.toUpperCase()}${where.slice(1)}.`, ...(bad ? { violation: { ruleId: front.id, citation: c, comparator: 'max' as const, unit: 'count' as const, required: 0, provided: bad, delta: bad } } : {}) });
  }
  const line = rule('enclosure.lotLine');
  const edges = [...q.block.outer, q.block.outer[0]!], measured = (item: ServiceItem, label: string, r1: NonNullable<ReturnType<typeof rule>>, d: number) => out.push({ item, label, basis: 'by-law', source: `${r1.citation.document}, ${r1.citation.clause}`, ...(r1.citation.url ? { url: r1.citation.url } : {}), status: d < r1.value! - 0.005 ? 'below' : 'meets', text: `${n1(d)} m provided. At least ${n1(r1.value!)} m is required.`, ...(d < r1.value! - 0.005 ? { violation: { ruleId: r1.id, citation: r1.citation, comparator: 'min' as const, unit: 'm' as const, required: r1.value!, provided: d, delta: d - r1.value! } } : {}) });
  if (line && law(line.status) && q.enclosures.length) measured('enclosureLine', 'Waste enclosure setback from the lot lines', line, Math.min(...q.enclosures.flatMap((e) => e.outer.map((p) => nearest(p, edges)))));
  const homes = rule('enclosure.homes'), roof = rule('enclosure.roof');
  if (homes && q.enclosures.length && q.near.length) { const d = Math.min(...q.enclosures.flatMap((e) => q.near.map((h) => Math.min(...e.outer.map((p) => (pointInPolygon(p, h) ? 0 : nearest(p, [...h.outer, h.outer[0]!]))), ...h.outer.map((p) => nearest(p, [...e.outer, e.outer[0]!])))))); if (law(homes.status)) measured('enclosureHomes', 'Waste enclosure setback from residential lots', homes, d); else out.push({ item: 'enclosureHomes', label: 'Waste enclosure setback from residential lots', basis: 'draft', source: `${homes.citation.document}, ${homes.citation.clause}`, ...(homes.citation.url ? { url: homes.citation.url } : {}), status: 'note', text: `${n1(d)} m provided. ${n1(homes.value!)} m is proposed but not in force.` }); }
  if (roof && q.enclosures.length && q.shared) out.push({ item: 'enclosureRoof', label: 'Waste enclosure roof', basis: 'by-law', source: `${roof.citation.document}, ${roof.citation.clause}`, ...(roof.citation.url ? { url: roof.citation.url } : {}), status: 'note', text: 'A full enclosure with a roof or lid is required. The plan does not show roofs.' });
  return out;
}

export const checkTransformer = (spot: TransformerSpot | null, r: ServiceRules): ServiceCheck => {
  const v = r.value, s = v['transformer.size'], need = `${n1(s)} x ${n1(s)} m base, ${n1(v['transformer.door'])} m clear at the door and ${n1(v['transformer.side'])} m on the other sides`;
  return { item: 'transformer', label: 'Transformer', ...cited(r, 'transformer.door'), status: spot ? 'meets' : 'below', text: spot ? `Space provided: ${need}. The serving utility decides the number, size and location.` : `No space found for one: ${need}, within ${n1(v['transformer.road'])} m of a driveway or street.` };
};

export type SchoolLevel = 'elementary' | 'secondary';
export interface SchoolQuery { level: SchoolLevel; /** Of the site (m2). */ area: number; /** Longest frontage on one street (m). */ frontage: number; students: number; besidePark: boolean }
export function checkSchool(q: SchoolQuery, r: ServiceRules): ServiceCheck[] {
  const a: ServiceKey = `school.${q.level}.area`, f: ServiceKey = `school.${q.level}.frontage`, ha = q.area / 10000, h2 = (x: number) => x.toLocaleString('en-CA', { maximumFractionDigits: 2 });
  const out: ServiceCheck[] = [
    { item: 'schoolArea', label: 'School site area', ...cited(r, a), status: ha >= r.value[a] - 0.005 ? 'meets' : 'below', text: `${h2(ha)} ha provided, ${h2(r.value[a])} ha minimum. The school board sets the size.` },
    { item: 'schoolFrontage', label: 'School street frontage', ...cited(r, f), status: q.frontage >= r.value[f] - 0.5 ? 'meets' : 'below', text: `About ${Math.round(q.frontage)} m on one street, ${n1(r.value[f])} m minimum.` },
    { item: 'schoolPark', label: 'School beside a park', basis: 'suggestion', source: 'City of Ottawa, Building Better and Smarter Suburbs (2015)', status: q.besidePark ? 'meets' : 'below', text: q.besidePark ? 'Beside a park, so the two can share land.' : 'Not beside a park. Beside one, the two can share land.' },
  ];
  const cap = q.students ? resolveIfApplicable(CAPS, 'school.funded.area', { level: q.level, students: q.students }) : null, c = CAPS.rules.get('school.funded.area')!.rule.citation;
  out.push({ item: 'schoolFunded', label: 'Area funded by development charges', basis: 'none', source: c.document, ...(c.url ? { url: c.url } : {}), status: 'note', text: cap ? `Up to ${h2(cap.value)} ha for ${q.students} students. A funding limit, not a limit on the site.` : 'Enter the number of students to see the largest site education development charges can fund.' });
  return out;
}

/** The cross-section a municipality draws for a right-of-way of this width: pavement, and the boulevard on each side. */
export interface RoadSection { pavement: number; side: number; wide: number; source: string; url?: string }
export function sectionOf(r: ServiceRules, row: number): RoadSection | null {
  const at = { row: Math.round(row * 100) / 100 }, get = (k: string) => (r.town?.rules.has(`services.road.${k}`) ? resolveIfApplicable(r.town, `services.road.${k}`, at) : null), p = get('pavement'), s = get('side'), w = get('wide');
  return p && s && w ? { pavement: p.value, side: s.value, wide: w.value, source: `${p.citation.document}, ${p.citation.clause}`, ...(p.citation.url ? { url: p.citation.url } : {}) } : null;
}

/** The services of the parts of one block as one: a part short of a rule speaks for the block. */
export function joinServices(parts: readonly Pick<BlockServices, 'fireRoute' | 'fireLines' | 'checks'>[], transformer: TransformerSpot | null): BlockServices {
  const all = parts.flatMap((p) => p.checks);
  return { fireRoute: parts.flatMap((p) => p.fireRoute), fireLines: parts.flatMap((p) => p.fireLines), transformer, checks: [...new Set(all.map((c) => c.item))].map((i) => { const own = all.filter((c) => c.item === i); return own.find((c) => c.status === 'below') ?? own.find((c) => c.status === 'meets') ?? own[0]!; }) };
}

/** Where a transformer can stand in the open land of a block, nearest a drive or street and away from entrances and the main front. */
export interface SpotQuery {
  block: Polygon; yard: readonly Polygon[]; paving: readonly Polygon[]; streets: readonly BesideStreet[];
  /** What may not stand in the clear space: buildings, parking spaces, loading, enclosures. */
  solid: readonly Polygon[];
  doors: readonly { at: Pt }[];
  u: Pt; n: Pt;
}
/** Spacing of the places tried (m), a search setting. */
const GRID = 1;
export function transformerSpot(q: SpotQuery, r: Pick<ServiceRules, 'value'>): TransformerSpot | null {
  const v = r.value, half = v['transformer.size'] / 2, door = v['transformer.door'], side = v['transformer.side'], ring = (p: Polygon) => [...p.outer, p.outer[0]!];
  const boxes = q.yard.map((y) => { const xs = y.outer.map((p) => p.x), ys = y.outer.map((p) => p.y); return { y, x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) }; });
  const beside = q.streets.filter((s) => q.block.outer.some((p) => nearest(p, s.points) < s.width / 2 + 1.5)), main = [...beside].sort((a, b) => b.width - a.width)[0], face = main ? Math.min(...q.solid.flatMap((b) => b.outer.map((p) => nearest(p, main.points)))) : 0;
  const tries: { c: Pt; d: Pt; score: number }[] = [];
  for (const { y, x0, x1, y0, y1 } of boxes) for (let x = x0 + half; x <= x1 - half + 1e-9; x += GRID) for (let z = y0 + half; z <= y1 - half + 1e-9; z += GRID) {
    const c = pt(x, z);
    if (!pointInPolygon(c, y) || nearest(c, ring(y)) < half - 1e-6) continue;
    // Within reach of pavement a heavy truck can use: a drive, or the lot line at a street.
    const drive = Math.min(...q.paving.map((p) => nearest(c, ring(p))), Infinity), street = Math.min(...beside.map((s) => Math.max(0, nearest(c, s.points) - s.width / 2)), Infinity), gap = Math.min(drive, street) - half;
    if (gap > v['transformer.road'] || q.doors.some((d) => Math.hypot(d.at.x - c.x, d.at.y - c.y) < half + door)) continue;
    const front = main && nearest(c, main.points) < face ? 40 : 0, away = Math.min(20, ...q.doors.map((d) => Math.hypot(d.at.x - c.x, d.at.y - c.y)));
    for (const d of [q.u, pt(-q.u.x, -q.u.y), q.n, pt(-q.n.x, -q.n.y)]) tries.push({ c, d, score: front - away + gap });
  }
  tries.sort((a, b) => a.score - b.score);
  const row = beside.flatMap((s) => bufferLine(s.points, s.width / 2 + 0.05)), land = [q.block, ...row];
  const box = (c: Pt, d: Pt, before: number, behind: number, w: number) => { const e = pt(-d.y, d.x), k = (a: number, b: number) => pt(c.x + d.x * a + e.x * b, c.y + d.y * a + e.y * b); return polygonOf([k(-behind, -w), k(before, -w), k(before, w), k(-behind, w)]); };
  for (const { c, d } of tries) {
    const clear = box(c, d, half + door, half + side, half + side);
    if (q.solid.some((s) => s.outer.some((p) => pointInPolygon(p, clear)) || clear.outer.some((p) => pointInPolygon(p, s)))) continue;
    const pad = box(c, d, half, half, half);
    if (totalArea(difference([pad], q.yard)) > 1e-3 || totalArea(intersection([clear], q.solid)) > 1e-3 || totalArea(difference([clear], land)) > 1e-3) continue;
    return { pad, clear, door: d };
  }
  return null;
}
const polygonOf = (outer: Pt[]): Polygon => ({ outer, holes: [] });
