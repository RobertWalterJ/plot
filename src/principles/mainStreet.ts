/**
 * The main street block (SPEC Phase 17): the mixed use typology. It lines a main street instead of filling a pad.
 *
 * From the junction outward the front steps down: a mixed use building with shops below and homes above, then live-work
 * units. Buildings stand at the street, broken by a walkway to the parking behind. Parking and the lane are at the rear,
 * reached from the side street where there is one, and a yard keeps them off the houses behind. Facing blocks are laid
 * the same way from the same junction, so both sides of the street match.
 *
 * Every dimension comes from rulesets/plot-design-defaults/main-street.json, with its source. Pure functions.
 */
import type { WasteRoom } from './waste.ts';
import data from '../../rulesets/plot-design-defaults/main-street.json' with { type: 'json' };
import type { RowStandards } from '../generators/parking/index.ts';
import { difference, intersection, offset, polygon, polygonArea, pt, totalArea, union, type Polygon, type Pt } from '../geometry/index.ts';
import { loadRuleset, resolve, type LoadedRuleset } from '../rules/index.ts';
import type { Crossing } from './blockWalks.ts';
import { fillRows, type CellKind } from './parkingRows.ts';
import type { PlantingRoom } from './shopsBlock.ts';

export const MAIN_STREET_DEFAULTS: LoadedRuleset = loadRuleset(data);

const KEYS = ['setback.mixed', 'setback.liveWork', 'depth.mixed', 'depth.liveWork', 'width.liveWork', 'width.shop', 'length.building', 'width.passage', 'depth.parking', 'setback.rear', 'width.drive', 'spacing.drive', 'length.core', 'storeys.corner', 'storeys.mixed', 'storeys.liveWork', 'height.ground', 'height.groundLiveWork', 'front.built', 'share.shop'] as const;
export type MainStreetParams = Record<(typeof KEYS)[number], number>;
export const mainStreetParams = (rules: LoadedRuleset = MAIN_STREET_DEFAULTS): MainStreetParams =>
  Object.fromEntries(KEYS.map((k) => [k, resolve(rules, `design.mainStreet.${k}`).value])) as MainStreetParams;

/** Depth of the block, street line to the houses behind (m). */
export const mainStreetDepth = (p: MainStreetParams): number => p['setback.mixed'] + p['depth.mixed'] + p['depth.parking'] + p['setback.rear'];

export interface MainStreetBuilding {
  kind: 'mixed_use' | 'live_work';
  polygon: Polygon;
  storeys: number;
  /** Shop fronts the building has room for on the street; one for a live-work unit, which is a home with a work space and holds no shop. */
  fronts: number;
  /** Floor area of shops and services in the fronts that are open (m2). */
  shops: number;
  /** Floor area left for homes: the upper floors, and the ground floor where no shop is (m2). */
  homes: number;
  /** The part with shops at the street, where there is any. */
  front?: Polygon;
}

export interface MainStreetPlan {
  buildings: MainStreetBuilding[];
  /** The rear parking court and lane, with the driveway to it. */
  parking: Polygon[];
  /** Walkways between the buildings. */
  walkways: Polygon[];
  /** The door of each shop front and each live-work unit. */
  doors: { at: Pt; out: Pt }[];
  /** The parking behind the buildings, as one bay. */
  bays: Polygon[];
  /** Parking spaces, accessible spaces, access aisles, loading and waste, all part of `parking`. Empty where the block gives no sizes. */
  stalls: Polygon[]; accessible: Polygon[]; accessAisles: Polygon[]; loading: Polygon | null; waste: Polygon | null; /** Loading spaces past the first. */ moreLoading?: Polygon[]; /** The way through for a truck. */ collection?: WasteRoom;
  /** Marked crossings of the aisle, which are part of `parking`. */
  crossings: Crossing[];
  /** The middle of each planted island, where a tree goes. */
  islandTrees: Pt[];
  longestRun: number;
  /** Front setback, rear yard and other open land. */
  yard: Polygon[];
  /** Share of the front lined with buildings. */
  built: number;
  shops: number;
  liveWork: number;
}

export interface MainStreetInput {
  block: Polygon;
  /** The main street beside the block. */
  street: readonly Pt[];
  /** The junction the street is busiest at: the step down starts here. */
  junction: Pt;
  /** Other streets beside the block, for the driveway. */
  others?: readonly (readonly Pt[])[];
  /** Shop fronts to open, counted from the junction; the ground floor past them is homes. Every front where left out. */
  open?: number;
  params: MainStreetParams;
  /** Sizes for the parking behind, drawn space by space; one paved court where left out. */
  court?: { rows: RowStandards; walk: number; /** Loading spaces, longest first. */ loads: readonly { length: number; width: number }[]; /** Islands, waste and the strip beside a street; none is kept where null. */ room: Pick<PlantingRoom, 'island' | 'every' | 'street' | 'waste' | 'houses'> | null };
}

const dot = (a: Pt, b: Pt) => a.x * b.x + a.y * b.y;
export const nearest = (q: Pt, line: readonly Pt[]) => {
  let best = Infinity;
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1]!, b = line[i]!, v = pt(b.x - a.x, b.y - a.y), l2 = dot(v, v), t = l2 ? Math.max(0, Math.min(1, dot(pt(q.x - a.x, q.y - a.y), v) / l2)) : 0;
    best = Math.min(best, Math.hypot(q.x - a.x - v.x * t, q.y - a.y - v.y * t));
  }
  return best;
};

/** The longest side of the block that runs beside the street: the front, from its junction end. `straight`: a front with one long side lies along that side, so a corner rounded at one end only does not turn the rows. */
export function frontOf(block: Polygon, street: readonly Pt[], junction: Pt, straight = false) {
  const o = block.outer, sides = o.map((a, i) => ({ a, b: o[(i + 1) % o.length]! })).filter((s) => Math.hypot(s.b.x - s.a.x, s.b.y - s.a.y) > 0.5);
  const away = (s: { a: Pt; b: Pt }) => Math.max(nearest(s.a, street), nearest(s.b, street));
  const close = Math.min(...sides.map(away)), row = sides.filter((s) => away(s) < close + 1.5);
  // The front may be several short sides on a gentle bend: its two ends set the line.
  const ends = row.flatMap((s) => [s.a, s.b]);
  let a = ends[0]!, b = ends[1]!;
  for (const p of ends) for (const q of ends) if (Math.hypot(p.x - q.x, p.y - q.y) > Math.hypot(a.x - b.x, a.y - b.y)) { a = p; b = q; }
  if (Math.hypot(b.x - junction.x, b.y - junction.y) < Math.hypot(a.x - junction.x, a.y - junction.y)) [a, b] = [b, a];
  if (straight) {
    const long = [...row].sort((p, q) => Math.hypot(q.b.x - q.a.x, q.b.y - q.a.y) - Math.hypot(p.b.x - p.a.x, p.b.y - p.a.y))[0]!, w = Math.hypot(long.b.x - long.a.x, long.b.y - long.a.y);
    if (w > Math.hypot(b.x - a.x, b.y - a.y) / 2) { const v = pt((long.b.x - long.a.x) / w, (long.b.y - long.a.y) / w), on = (p: Pt) => { const t = (p.x - long.a.x) * v.x + (p.y - long.a.y) * v.y; return pt(long.a.x + v.x * t, long.a.y + v.y * t); }; a = on(a); b = on(b); }
  }
  const l = Math.hypot(b.x - a.x, b.y - a.y), u = pt((b.x - a.x) / l, (b.y - a.y) / l);
  let n = pt(-u.y, u.x);
  if (o.reduce((s, p) => s + dot(pt(p.x - a.x, p.y - a.y), n), 0) < 0) n = pt(-n.x, -n.y);
  // Where the front bends inward, the line moves back to its innermost point, so a setback is kept along all of it. The
  // short sides of a rounded corner do not count.
  const y = (p: Pt) => dot(pt(p.x - a.x, p.y - a.y), n), bend = Math.max(0, ...row.filter((s) => { const w = Math.hypot(s.b.x - s.a.x, s.b.y - s.a.y); return w > 5 && Math.abs(dot(pt(s.b.x - s.a.x, s.b.y - s.a.y), u)) / w > 0.99; }).flatMap((s) => [y(s.a), y(s.b)]));
  a = pt(a.x + n.x * bend, a.y + n.y * bend);
  // On a bend the block may bulge past the line between the ends; start at its foremost point so nothing is left in front.
  return { a, u, n, length: l, lead: Math.min(...o.map((p) => dot(pt(p.x - a.x, p.y - a.y), n))) };
}

/** Lay a main street block out: buildings to the street, parking and lane behind. Null where the block is too short or shallow. */
export function mainStreetBlock(input: MainStreetInput, reserve = 0): MainStreetPlan | null {
  const { block, params: p } = input, f = frontOf(block, input.street, input.junction), length = f.length - reserve;
  const rect = (x0: number, x1: number, y0: number, y1: number) => {
    const q = (x: number, y: number) => pt(f.a.x + f.u.x * x + f.n.x * y, f.a.y + f.u.y * x + f.n.y * y);
    return polygon([q(x0, y0), q(x1, y0), q(x1, y1), q(x0, y1)]);
  };
  const inside = (r: Polygon) => intersection([r], [block]), inside2 = (rs: Polygon[]) => intersection(union(rs), [block]);
  const world = (x: number, y: number) => pt(f.a.x + f.u.x * x + f.n.x * y, f.a.y + f.u.y * x + f.n.y * y), centroidOf = (r: Polygon) => pt(r.outer.reduce((s, q) => s + q.x, 0) / r.outer.length, r.outer.reduce((s, q) => s + q.y, 0) / r.outer.length);
  /** Where the passages to the parking start. */
  const ways: number[] = [];
  const xs = block.outer.map((q) => dot(pt(q.x - f.a.x, q.y - f.a.y), f.u)), far = Math.max(...xs), near = Math.min(...xs);
  const back = p['setback.mixed'] + p['depth.mixed'], court = back + p['depth.parking'];
  // Buildings keep a little inside the sides, which may lean where the side street does.
  const whole = (r: Polygon) => { const c = inside(r); return c.length === 1 && polygonArea(c[0]!) > 0.98 * polygonArea(r) ? c[0]! : null; };
  const trim = (x0: number, x1: number, y0: number, y1: number, least: number) => {
    for (let a = x0, b = x1; b - a >= least;) {
      const hit = whole(rect(a, b, y0, y1));
      if (hit) return { a, b, polygon: hit };
      // Give up half a metre at whichever end is outside the block.
      if (!whole(rect(a, a + least, y0, y1))) a += 0.5; else b -= 0.5;
    }
    return null;
  };

  // The driveway: off a side street where the parking court reaches one, otherwise through the front, clear of the junction.
  const sideStreet = (x: number) => { const q = pt(f.a.x + f.u.x * x + f.n.x * (back + court) / 2, f.a.y + f.u.y * x + f.n.y * (back + court) / 2); return (input.others ?? []).some((o) => nearest(q, o) < 16); };
  const fromSide = sideStreet(near) || sideStreet(far);
  const drive = p['width.drive'], unit = p['width.liveWork'];
  const buildings: MainStreetBuilding[] = [], walkways: Polygon[] = [], doors: MainStreetPlan['doors'] = [];
  /** The ground between a building and the street is paved, and each front has its door on it. */
  const forecourt = (a: number, b: number, y: number, n: number) => {
    walkways.push(...inside(rect(a, b, f.lead - 1, y)));
    for (let i = 0; i < n; i++) { const x = a + ((b - a) * (i + 0.5)) / n; doors.push({ at: pt(f.a.x + f.u.x * x + f.n.x * y, f.a.y + f.u.y * x + f.n.y * y), out: pt(-f.n.x, -f.n.y) }); }
  };
  let x = 0, driveAt: number | null = null, first = true, left = input.open ?? Infinity;
  // The shops start where the first building fits: a block may run out to a point at the junction.
  let passages = 0, last = 0, start = 0;
  while (x < length - unit) {
    if (!fromSide && driveAt === null && x >= p['spacing.drive']) { driveAt = x; x += drive; last = x; continue; }
    // A stretch too short for anything past it takes the rest, so no gap is left at the end.
    const core = Math.min(start + p['length.core'], length);
    if (x < core && core - x >= 2 * p['width.shop']) {
      const to = Math.min(x + p['length.building'], length - core < 2 * unit ? length : core);
      const t = trim(x, to, p['setback.mixed'], back, 2 * p['width.shop']);
      if (t) {
        const area = polygonArea(t.polygon), storeys = first ? p['storeys.corner'] : p['storeys.mixed'];
        const fronts = Math.floor((t.b - t.a) / p['width.shop']), open = Math.min(left, fronts), share = open / fronts;
        const front = share < 1 ? intersection([rect(t.a, t.a + (t.b - t.a) * share, p['setback.mixed'], back)], [t.polygon])[0] : t.polygon;
        left -= open;
        buildings.push({ kind: 'mixed_use', polygon: t.polygon, storeys, fronts, shops: area * p['share.shop'] * share, homes: area * (storeys - share), ...(open && front ? { front } : {}) });
        forecourt(t.a, t.b, p['setback.mixed'], fronts);
        first = false;
        last = t.b;
      } else if (first) start = to;
      x = to;
    } else {
      // A row of live-work units, broken where a building would be.
      const n = Math.min(Math.floor((length - x + 1e-6) / unit), Math.floor(p['length.building'] / unit));
      if (n < 1) break;
      const t = trim(x, x + n * unit, p['setback.liveWork'], p['setback.liveWork'] + p['depth.liveWork'], unit), k = t ? Math.floor((t.b - t.a + 1e-6) / unit) : 0;
      for (let i = 0; i < k; i++) {
        const c = whole(rect(t!.a + i * unit, t!.a + (i + 1) * unit, p['setback.liveWork'], p['setback.liveWork'] + p['depth.liveWork']));
        if (c) forecourt(t!.a + i * unit, t!.a + (i + 1) * unit, p['setback.liveWork'], 1);
        if (c) buildings.push({ kind: 'live_work', polygon: c, storeys: p['storeys.liveWork'], fronts: 1, shops: 0, homes: polygonArea(c) * p['storeys.liveWork'], front: c });
      }
      if (k) last = t!.a + k * unit;
      x += n * unit;
    }
    // A walkway to the parking, where more follows.
    if (length - x > unit + p['width.passage']) {
      if (!fromSide && driveAt === null && x >= p['spacing.drive']) continue;
      walkways.push(...inside(rect(x, x + p['width.passage'], f.lead, back)));
      ways.push(x);
      x += p['width.passage']; passages++;
    }
  }
  // Where the buildings would close the whole front, the last one gives up room for a walk to the parking behind.
  const pass = reserve ? inside(rect(last, last + p['width.passage'], f.lead, back)) : [];
  if (reserve) { walkways.push(...pass); ways.push(last); }
  else if (!passages) { const open = mainStreetBlock(input, p['width.passage']); if (open) return open; }
  if (!buildings.length) return null;
  /** The parking behind: a walk along the buildings, then two rows on one aisle, with a walk through the near row in line with a passage. */
  function spaces(c: NonNullable<MainStreetInput['court']>) {
    const dockLong = c.loads.reduce((s, l) => s + l.length, 0), q = c.rows, room = c.room, hedge = Math.max(3, room?.houses ?? 0), deepest = Math.max(...block.outer.map((v) => dot(pt(v.x - f.a.x, v.y - f.a.y), f.n))), need = 2 * q.length + q.aisle;
    // The walk comes out of the rear yard, which keeps its planted strip.
    const w = back + c.walk + need + hedge <= deepest ? c.walk : 0, y0 = back + w, a0 = y0 + q.length, a1 = a0 + q.aisle;
    const edge = (x: number) => (sideStreet(x) ? room?.street ?? 0 : hedge), t = trim(near + edge(near), far - edge(far), y0, a1 + q.length, dockLong + 2 * q.width);
    if (!t) return null;
    const std = room ? { ...q, islandWidth: Math.max(q.islandWidth, room.island), islandEvery: Math.min(...[q.islandEvery, room.every].filter((n) => n > 0), 1e6) } : q;
    const lx1 = t.b, lx0 = lx1 - dockLong, bin = room?.waste ?? 0;
    // A walk through the near row, at the passage nearest the middle of the lot.
    const middle = (t.a + t.b) / 2, at = [...ways].sort((m, n) => Math.abs(m - middle) - Math.abs(n - middle)).find((m) => m >= t.a && m + c.walk <= lx0 - bin);
    const gaps = [...(at !== undefined ? [{ lo: at, hi: at + c.walk }] : []), ...(driveAt !== null ? [{ lo: driveAt - (w ? 0 : c.walk), hi: driveAt + drive }] : [])];
    const filled = fillRows([{ lo: t.a, hi: lx0 - bin, gaps }, { lo: t.a, hi: t.b }], std);
    const cells = filled.flatMap((row, i) => row.map((k) => ({ kind: k.kind, x0: k.lo, x1: k.hi, polygon: rect(k.lo, k.hi, i ? a1 : y0, i ? a1 + q.length : a0) }))).filter((k) => totalArea(intersection([k.polygon], [block])) > polygonArea(k.polygon) - 0.05);
    const of = (...k: CellKind[]) => cells.filter((z) => k.includes(z.kind)).map((z) => z.polygon), docks = c.loads.map((l, i) => { const x = lx1 - c.loads.slice(0, i).reduce((s, k) => s + k.length, 0); return rect(x - l.length, x, a0 - l.width, a0); }), waste = bin ? rect(lx0 - bin, lx0, y0, a0) : null;
    const aisle = rect(sideStreet(near) ? near - 1 : t.a, sideStreet(far) ? far + 1 : t.b, a0, a1), stalls = of('space', 'accessible'), accessAisles = of('access-aisle');
    const crossings: Crossing[] = at === undefined ? [] : [{ polygon: rect(at, at + c.walk, a0, a1), from: world(at + c.walk / 2, a0), to: world(at + c.walk / 2, a1), width: c.walk }];
    // Where the drive comes through the front, the walk along the buildings crosses it.
    if (w && driveAt !== null) crossings.push({ polygon: rect(driveAt, driveAt + drive, back, y0), from: world(driveAt, back + w / 2), to: world(driveAt + drive, back + w / 2), width: w });
    const last = cells.reduce((m, k) => Math.max(m, k.x1), t.a);
    let run = 0, longest = 0, x = -Infinity;
    for (const k of cells) { run = k.kind === 'island' ? 0 : (Math.abs(k.x0 - x) < 0.01 ? run : 0) + (k.kind === 'access-aisle' ? 0 : 1); x = k.x1; longest = Math.max(longest, run); }
    return {
      y0, stalls, accessible: of('accessible'), accessAisles, loading: docks[0] ?? null, moreLoading: docks.slice(1), waste, crossings, longestRun: longest, islandTrees: cells.filter((k) => k.kind === 'island').map((k) => centroidOf(k.polygon)),
      paved: inside2([aisle, ...stalls, ...accessAisles, ...docks, ...(waste ? [waste] : []), ...(driveAt !== null ? [rect(driveAt, driveAt + drive, back, a0)] : [])]),
      // The aisle and the drive to it, where a truck comes in and goes out, and the pad it stops beside.
      room: {
        homes: [], shared: 0, enclosures: [], turns: [], axis: f.u, width: driveAt !== null ? Math.min(drive, q.aisle) : q.aisle, pavement: inside2([aisle, ...(driveAt !== null ? [rect(driveAt, driveAt + drive, f.lead - 1, a1)] : [])]),
        gates: [...(driveAt !== null ? [{ at: world(driveAt + drive / 2, 0), in: f.n }] : []), ...(sideStreet(near) ? [{ at: world(near, (a0 + a1) / 2), in: f.u }] : []), ...(sideStreet(far) ? [{ at: world(far, (a0 + a1) / 2), in: pt(-f.u.x, -f.u.y) }] : [])],
      } satisfies WasteRoom,
      walks: inside2([...(w ? [rect(Math.min(t.a, ...ways), Math.max(last, t.b, ...ways.map((m) => m + p['width.passage'])), back, y0)] : []), ...(at !== undefined ? [rect(at, at + c.walk, y0, a0)] : [])]),
    };
  }
  const bodies = buildings.map((b) => b.polygon);
  let parking = inside(rect(near - 1, far + 1, back, court));
  // A strip between the parking and a side lot line that is not a street, for planting and a fence.
  if (!sideStreet(far)) parking = difference(parking, [rect(far - 3, far + 1, back, court)]);
  if (!sideStreet(near)) parking = difference(parking, [rect(near - 1, near + 3, back, court)]);
  const drawn = input.court ? spaces(input.court) : null;
  if (drawn) { parking = drawn.paved; walkways.push(...difference(drawn.walks, [...bodies, ...drawn.paved, ...walkways])); }
  if (driveAt !== null) parking = drawn ? union([...parking, ...inside(rect(driveAt, driveAt + drive, f.lead, drawn.y0))]) : [...parking, ...inside(rect(driveAt, driveAt + drive, f.lead, back))];
  const yard = difference([block], [...bodies, ...parking, ...walkways]);
  const lined = buildings.reduce((s, b) => s + polygonArea(b.polygon) / (b.kind === 'mixed_use' ? p['depth.mixed'] : p['depth.liveWork']), 0);
  return { buildings, parking, walkways, doors, stalls: drawn?.stalls ?? [], accessible: drawn?.accessible ?? [], accessAisles: drawn?.accessAisles ?? [], loading: drawn?.loading ?? null, waste: drawn?.waste ?? null, ...(drawn?.moreLoading.length ? { moreLoading: drawn.moreLoading } : {}), ...(drawn ? { collection: drawn.room } : {}), crossings: drawn?.crossings ?? [], islandTrees: drawn?.islandTrees ?? [], longestRun: drawn?.longestRun ?? 0, bays: difference(parking, driveAt !== null ? [rect(driveAt, driveAt + drive, f.lead - 1, back)] : []).filter((q) => polygonArea(q) > 1), yard, built: Math.min(1, lined / f.length), shops: buildings.reduce((s, b) => s + b.shops, 0), liveWork: buildings.filter((b) => b.kind === 'live_work').length };
}

/** A street beside a block: its line and right-of-way width. */
export interface BesideStreet {
  points: readonly Pt[]; width: number;
  /** From the street line to the curb, on the narrower side (m), and whether it is an arterial: null where its class is not known. */
  curb?: { boulevard: number; arterial: boolean | null };
}

/** A block fronts a street it lies along for at least this share of its longest street side: a search setting. */
const FRONT_SHARE = 0.25;
/**
 * Lay a block out on the widest street beside it. The front steps down from the site entry nearest the block, so blocks
 * facing each other across the street match. Null where no street passes the block.
 */
export function mainStreetOn(block: Polygon, streets: readonly BesideStreet[], entries: readonly Pt[], params: MainStreetParams, open?: number, court?: MainStreetInput['court']): MainStreetPlan | null {
  const o = block.outer, c = pt(o.reduce((s, q) => s + q.x, 0) / o.length, o.reduce((s, q) => s + q.y, 0) / o.length);
  // A side is on a street when its middle is at the street line.
  const beside = streets.filter((s) => o.some((a, i) => { const b = o[(i + 1) % o.length]!; return Math.hypot(b.x - a.x, b.y - a.y) > params['width.shop'] && nearest(pt((a.x + b.x) / 2, (a.y + b.y) / 2), s.points) < s.width / 2 + 1.5; }));
  // A street met only round a corner is not the front, however wide it is.
  const lies = (t: BesideStreet) => o.reduce((sum, a, i) => { const b = o[(i + 1) % o.length]!; return nearest(pt((a.x + b.x) / 2, (a.y + b.y) / 2), t.points) < t.width / 2 + 1.5 ? sum + Math.hypot(b.x - a.x, b.y - a.y) : sum; }, 0);
  const most = Math.max(0, ...beside.map(lies)), front = beside.filter((t) => lies(t) >= most * FRONT_SHARE).sort((a, b) => b.width - a.width || nearest(c, a.points) - nearest(c, b.points))[0];
  if (!front) return null;
  // A street side that bends can leave one short piece as the only straight front. Buildings on that alone would leave the
  // rest of the street empty, so the block is not laid out rather than drawn with a building or two.
  if (frontOf(block, front.points, front.points[0]!).length < lies(front) / 2) return null;
  const junction = [...entries].sort((a, b) => Math.hypot(a.x - c.x, a.y - c.y) - Math.hypot(b.x - c.x, b.y - c.y))[0] ?? front.points[0]!;
  return mainStreetBlock({ block, street: front.points, junction, others: beside.filter((s) => s !== front).map((s) => s.points), params, ...(open !== undefined ? { open } : {}), ...(court ? { court } : {}) });
}

/** Shop floor of each front a plan has open, from the junction outward (m2). */
export const shopFronts = (plan: MainStreetPlan): number[] => plan.buildings.flatMap((b) => (b.shops > 0 ? Array.from({ length: b.fronts }, () => b.shops / b.fronts) : []));

/** Area of the block no part of the plan accounts for, and area counted twice (m2): both are zero in a sound plan. */
export function mainStreetFaults(block: Polygon, plan: MainStreetPlan): { gap: number; overlap: number } {
  const all = [...plan.buildings.map((b) => b.polygon), ...plan.parking, ...plan.walkways, ...plan.yard];
  return { gap: totalArea(difference([block], offset(all, 0))), overlap: all.reduce((s, q) => s + polygonArea(q), 0) - polygonArea(block) };
}
