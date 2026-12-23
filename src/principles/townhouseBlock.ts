/**
 * The inside of a townhouse block (SPEC Phase 17): condominium, stacked or back-to-back rows on a private lane.
 *
 * The first row faces the street with its garages on the lane behind, so no driveway crosses the public sidewalk. Rows
 * then alternate: garages face each other over a lane, front doors face each other over a green. A row at the back faces
 * a street where there is one, or keeps a rear yard and has its doors on the lane. A sidewalk runs along each lane and out to the street. A back-to-back
 * building in a shallow block faces the street on one side and a lane on the other. Lanes run out to a side street, or meet one drive from the front.
 * Visitor parking and a shared green take homes out of an inside row, never the row on the street.
 *
 * Every dimension comes from rulesets/plot-design-defaults/townhouse-block.json, with its source. Pure functions.
 */
import data from '../../rulesets/plot-design-defaults/townhouse-block.json' with { type: 'json' };
import { difference, intersection, offset, polygon, polygonArea, pt, totalArea, union, type Polygon, type Pt } from '../geometry/index.ts';
import { loadRuleset, resolve, type LoadedRuleset } from '../rules/index.ts';
import type { Crossing } from './blockWalks.ts';
import { frontOf, nearest, type BesideStreet } from './mainStreet.ts';

export const TOWNHOUSE_DEFAULTS: LoadedRuleset = loadRuleset(data);

export type TownhouseForm = 'condoTownhouse' | 'stackedTownhouse' | 'backToBackTownhouse';
const FORMS: Partial<Record<string, TownhouseForm>> = { condo_townhouse: 'condoTownhouse', stacked_townhouse: 'stackedTownhouse', back_to_back_townhouse: 'backToBackTownhouse' };
export const townhouseForm = (use: string): TownhouseForm | null => FORMS[use] ?? null;

const KEYS = ['setback.front', 'setback.corner', 'setback.rear', 'distance.facing', 'distance.end', 'length.row', 'units.row', 'units.rowMin', 'width.condoTownhouse', 'width.stackedTownhouse', 'width.backToBackTownhouse', 'depth.condoTownhouse', 'depth.stackedTownhouse', 'depth.backToBackTownhouse', 'homes.stackedTownhouse', 'depth.driveway', 'width.driveway', 'width.lane', 'width.laneWalk', 'length.deadEnd', 'strip', 'visitor', 'stall.width', 'stall.length', 'amenity', 'width.path'] as const;
export type TownhouseParams = Record<(typeof KEYS)[number], number>;
export const townhouseParams = (rules: LoadedRuleset = TOWNHOUSE_DEFAULTS): TownhouseParams =>
  Object.fromEntries(KEYS.map((k) => [k, resolve(rules, `design.townhouse.${k}`).value])) as TownhouseParams;

/** The kind of home in a row, where a block holds more than one: ordinary townhouses or stacked ones. */
export type RowForm = 'condoTownhouse' | 'stackedTownhouse';
/** How much of the rows take one form: a share (0 to 1) of the homes or of the length of the rows, or a number of homes. */
export interface RowMix { basis: 'homes' | 'frontage' | 'count'; form: RowForm; amount: number }

export interface TownhouseRow { polygon: Polygon; /** Ordinary or stacked homes; left out for a back-to-back building. */ form?: RowForm; /** One for each width of the row, or two back to back. */ units: Polygon[]; homes: number; /** True for the row on the public street. */ street: boolean; /** Homes on both faces, sharing the wall between. */ backToBack?: true; /** The front door of each home at the ground: a point on the face, and the way out of it. */ doors: { at: Pt; out: Pt }[] }

export interface TownhousePlan {
  rows: TownhouseRow[];
  /** Lanes, the drive from the street, driveways and visitor spaces. */
  parking: Polygon[];
  walkways: Polygon[];
  /** Marked crossings of the lanes, which are part of `parking`. */
  crossings: Crossing[];
  /** The visitor spaces, which are part of `parking`. */
  stalls: Polygon[];
  /** Widths to dimension on a site plan: across each lane, and across each green between facing fronts. */
  widths: { a: Pt; b: Pt }[];
  /** The shared green. */
  green: Polygon[];
  /** Setbacks, rear yards and other open land. */
  yard: Polygon[];
  homes: number;
  visitors: number;
  visitorsNeeded: number;
  greenArea: number;
  greenNeeded: number;
  /** The longest stretch of lane with one way out (m). */
  deadEnd: number;
  /** What the layout does not meet, in plain words. */
  notes: string[];
}

export interface TownhouseInput { block: Polygon; form: TownhouseForm; streets: readonly BesideStreet[]; params: TownhouseParams; /** Ordinary and stacked rows on the same lanes; `form` is then condoTownhouse. */ mix?: RowMix; /** The street the rows face; the widest beside the block where left out. */ front?: BesideStreet }

interface Span { a: number; b: number }
interface Box { x0: number; x1: number; y0: number; y1: number }
interface Band { y: number; depth: number; /** Lanes the garages open to, by index. */ lanes: number[]; double: boolean; /** Depth of rear yard behind it. */ yard: number; /** Homes facing the street have their own driveways to it. */ drives?: boolean }
interface Stack { bands: Band[]; lanes: number[]; greens: { y0: number; y1: number }[] }

/** Drawing tolerance (m), not a standard. */
const HAIR = 0.01;

/** Take spans out of a span. */
const cut = (s: Span, out: readonly Span[]): Span[] => out.reduce<Span[]>((r, o) => r.flatMap((x) => (o.b <= x.a || o.a >= x.b ? [x] : [{ a: x.a, b: o.a }, { a: o.b, b: x.b }].filter((y) => y.b - y.a > 1e-6))), [s]);

/** Rows, lanes and greens from the street back, as many as the depth takes. The depth left over widens one green, or the rear yard. */
function stack(depth: number, form: TownhouseForm, p: TownhouseParams, rear: number, rearStreet: boolean): Stack | null {
  const back = form === 'backToBackTownhouse', d = back ? p['depth.condoTownhouse'] : p[`depth.${form}`], a = p['depth.driveway'], lane = p['width.lane'] + p['width.laneWalk'], facing = p['distance.facing'];
  const pair = 2 * d + 2 * a + lane, front = p['setback.front'];
  const bands: Band[] = [], lanes: number[] = [], greens: Stack['greens'] = [];
  const row = (y: number, on: number[], yard = 0, double = false) => bands.push({ y, depth: double ? p['depth.backToBackTownhouse'] : d, lanes: on, double, yard });
  // A back-to-back building between two lanes is a step more than the pair of single rows.
  const step = 2 * a + p['depth.backToBackTownhouse'] + lane;
  if (depth >= front + pair + rear + (back ? step - 1e-6 : 0)) {
    if (back) {
      const n = Math.floor((depth - front - pair - rear + 1e-6) / step);
      row(front, [0]);
      lanes.push(front + d + a);
      for (let i = 0; i < n; i++) { const y = lanes[i]! + lane + a; row(y, [i, i + 1], 0, true); lanes.push(y + p['depth.backToBackTownhouse'] + a); }
      const y = lanes[n]! + lane + a;
      row(y, [n], rear);
      greens.push({ y0: y + d, y1: depth });
      return { bands, lanes, greens };
    }
    const n = Math.floor((depth - front - rear + facing + 1e-6) / (pair + facing));
    let left = depth - front - rear - n * pair - (n - 1) * facing;
    // One more row fits with its lane at the back, against other land.
    const more = !rearStreet && left + rear >= facing + d + a + lane + p.strip;
    if (more) left += rear - facing - d - a - lane - p.strip;
    let y = front;
    for (let i = 0; i < n; i++) {
      row(y, [lanes.length]); lanes.push(y + d + a); y += d + 2 * a + lane;
      const last = i === n - 1 && !more;
      row(y, [lanes.length - 1], last ? rear : 0); y += d;
      if (!last) { const extra = i === 0 ? left : 0; greens.push({ y0: y, y1: y + facing + extra }); y += facing + extra; }
    }
    if (more) { row(y, [lanes.length]); lanes.push(y + d + a); } else if (n === 1) greens.push({ y0: y, y1: depth });
    return { bands, lanes, greens };
  }
  if (back) {
    // Too shallow for a building between two lanes: one side faces the street with its own driveways, the other a lane.
    const deep = p['depth.backToBackTownhouse'], end = 2 * a + deep + lane;
    if (depth >= end + p.strip) {
      bands.push({ y: a, depth: deep, lanes: [0], double: true, yard: 0, drives: true });
      lanes.push(2 * a + deep);
      if (depth >= end + a + d + rear) { row(end + a, [0], rear); greens.push({ y0: end + a + d, y1: depth }); } else greens.push({ y0: end, y1: depth });
      return { bands, lanes, greens };
    }
  }
  // One row on the street, its lane behind.
  if (depth < front + d + a + lane + p.strip) return null;
  row(front, [0]); lanes.push(front + d + a);
  greens.push({ y0: front + d + a + lane, y1: depth });
  return { bands, lanes, greens };
}

/** The depths rows of a form fill with nothing left over, between a street and other land, smallest first (m). */
export function townhouseDepths(form: TownhouseForm, p: TownhouseParams, most = 5): number[] {
  const back = form === 'backToBackTownhouse', d = back ? p['depth.condoTownhouse'] : p[`depth.${form}`], a = p['depth.driveway'], lane = p['width.lane'] + p['width.laneWalk'];
  const pair = p['setback.front'] + 2 * d + 2 * a + lane, one = d + a + lane;
  const out: number[] = [];
  // A back-to-back building faces the street on one side in a shallow block; in a deep one it stands between two lanes.
  if (back) { const end = 2 * a + p['depth.backToBackTownhouse'] + lane; out.push(end + p.strip, end + a + d + p['setback.rear']); }
  for (let i = back ? 1 : 0; out.length < most; i++) {
    if (back) out.push(pair + p['setback.rear'] + i * (2 * a + p['depth.backToBackTownhouse'] + lane));
    else { const y = pair + i * (2 * d + 2 * a + lane + p['distance.facing']); out.push(y + p['setback.rear'], y + p['distance.facing'] + one + p.strip); }
  }
  return out.slice(0, most);
}

/** A row this much too long still fits (m): the geometry library rounds to a millionth, which a turned block meets several times over. */
const FITS = 1e-5;
/** Homes for each width of a row. */
const perForm = (kind: RowForm, p: TownhouseParams) => (kind === 'stackedTownhouse' ? p['homes.stackedTownhouse'] : 1);
const ROW_FORMS = ['condoTownhouse', 'stackedTownhouse'] as const;
const mostIn = (kind: RowForm, p: TownhouseParams) => Math.min(p['units.row'], Math.floor((p['length.row'] + 1e-6) / p[`width.${kind}`]));

/** A run of land for a row, and how many buildings stand on it. */
interface Run { i: number; x: Span; k: number }
/** Buildings a run takes where forms are mixed: two at least where they fit, so both kinds can stand on it. */
function buildingsIn(x: Span, p: TownhouseParams): number {
  const long = x.b - x.a, end = p['distance.end'], least = p['units.rowMin'] * Math.max(...ROW_FORMS.map((k) => p[`width.${k}`])), most = Math.min(...ROW_FORMS.map((k) => mostIn(k, p) * p[`width.${k}`]));
  const room = Math.floor((long + end + 1e-6) / (least + end));
  return room < 1 ? 0 : Math.min(room, Math.max(2, Math.ceil((long + end - 1e-6) / (most + end))));
}

/** Which buildings are stacked, so the block comes as near what was asked as whole buildings allow. The row on the street is stacked first. */
function chooseForms(runs: readonly Run[], mix: RowMix, p: TownhouseParams) {
  type Option = { buildings: { m: number; uw: number; form: RowForm }[]; homes: number; stacked: number; long: number; stackedLong: number; order: number };
  const options = runs.map((r): Option[] => Array.from({ length: 2 ** r.k }, (_, bits) => {
    const list = Array.from({ length: r.k }, (_, j) => { const form = ROW_FORMS[(bits >> j) & 1]!; return { m: p['units.rowMin'], uw: p[`width.${form}`], form, most: mostIn(form, p) }; });
    const used = () => list.reduce((t, b) => t + b.m * b.uw, 0) + (r.k - 1) * p['distance.end'];
    // One home at a time, to the building with most room left.
    for (;;) { const left = r.x.b - r.x.a - used() + FITS, b = list.filter((q) => q.m < q.most && q.uw <= left).sort((x, y) => x.m / x.most - y.m / y.most)[0]; if (!b) break; b.m++; }
    const sum = (f: (b: (typeof list)[number]) => number, only = false) => list.reduce((t, b) => t + (only && b.form !== 'stackedTownhouse' ? 0 : f(b)), 0), homes = (b: (typeof list)[number]) => b.m * perForm(b.form, p), long = (b: (typeof list)[number]) => b.m * b.uw;
    return { buildings: list.map(({ m, uw, form }) => ({ m, uw, form })), homes: sum(homes), stacked: sum(homes, true), long: sum(long), stackedLong: sum(long, true), order: r.i * sum(homes, true) + list.filter((b, j) => j > 0 && b.form !== list[j - 1]!.form).length };
  }));
  const pick = options.map(() => 0);
  const score = () => {
    const at = options.map((o, i) => o[pick[i]!]!), t = (f: (o: Option) => number) => at.reduce((x, o) => x + f(o), 0), homes = t((o) => o.homes), stacked = t((o) => o.stacked);
    const long = t((o) => o.long), stackedLong = t((o) => o.stackedLong), own = mix.form === 'stackedTownhouse' ? stacked : homes - stacked, ownLong = mix.form === 'stackedTownhouse' ? stackedLong : long - stackedLong;
    const gap = Math.abs((mix.basis === 'count' ? own - mix.amount : mix.basis === 'homes' ? own - mix.amount * homes : ((ownLong - mix.amount * long) / long) * homes) / homes);
    return gap - 1e-4 * homes / runs.length + 1e-6 * t((o) => o.order);
  };
  for (let best = Infinity, better = true, n = 0; better && n < 8; n++) {
    better = false;
    options.forEach((o, i) => { let keep = pick[i]!; o.forEach((_, k) => { pick[i] = k; const v = score(); if (v < best - 1e-12) { best = v; keep = k; better = true; } }); pick[i] = keep; });
  }
  return runs.map((r, i) => ({ i: r.i, x: r.x, buildings: options[i]![pick[i]!]!.buildings }));
}

/** Lay a townhouse block out on the widest street beside it. Null where no street passes it or no row fits. */
export function townhouseBlock(input: TownhouseInput): TownhousePlan | null {
  const { block, form, params: p } = input, o = block.outer;
  const mid = (a: Pt, b: Pt) => pt((a.x + b.x) / 2, (a.y + b.y) / 2);
  const on = (s: BesideStreet, q: Pt) => nearest(q, s.points) < s.width / 2 + 1.5;
  const beside = input.streets.filter((s) => o.some((a, i) => { const b = o[(i + 1) % o.length]!; return Math.hypot(b.x - a.x, b.y - a.y) > p['width.condoTownhouse'] && on(s, mid(a, b)); }));
  const c = pt(o.reduce((s, q) => s + q.x, 0) / o.length, o.reduce((s, q) => s + q.y, 0) / o.length);
  const front = input.front ?? [...beside].sort((a, b) => b.width - a.width || nearest(c, a.points) - nearest(c, b.points))[0];
  if (!front) return null;
  const f = frontOf(block, front.points, front.points[0]!);
  const world = (x: number, y: number) => pt(f.a.x + f.u.x * x + f.n.x * y, f.a.y + f.u.y * x + f.n.y * y);
  const local = (q: Pt) => pt((q.x - f.a.x) * f.u.x + (q.y - f.a.y) * f.u.y, (q.x - f.a.x) * f.n.x + (q.y - f.a.y) * f.n.y);
  const rect = (x0: number, x1: number, y0: number, y1: number) => polygon([world(x0, y0), world(x1, y0), world(x1, y1), world(x0, y1)]);
  const flat = o.map(local), near = Math.min(...flat.map((q) => q.x)), far = Math.max(...flat.map((q) => q.x)), deep = Math.max(...flat.map((q) => q.y));
  const street = (x0: number, x1: number, y0: number, y1: number) => { const q = [world(x0, y0), world(x1, y1)] as const; return beside.some((s) => on(s, mid(q[0], q[1]))); };

  // Which sides are on a street: the back at its middle, the ends at each lane.
  const spanAt = (y0: number, y1: number, land: readonly Polygon[]): Span[] => {
    // Every x where the whole band is on the land.
    // A hair inside the band, so a line the band stands exactly on does not count as off the land.
    const off = difference([rect(near - 1, far + 1, y0 + HAIR, y1 - HAIR)], land).map((q) => { const xs = q.outer.map((v) => local(v).x); return { a: Math.min(...xs), b: Math.max(...xs) }; });
    return cut({ a: near - 1, b: far + 1 }, off);
  };
  const longest = (s: readonly Span[]) => [...s].sort((a, b) => b.b - b.a - (a.b - a.a))[0];
  const across = longest(spanAt(p['setback.front'], p['setback.front'] + p[`depth.${form === 'backToBackTownhouse' ? 'condoTownhouse' : form}`], [block]));
  if (!across) return null;
  const centre = (across.a + across.b) / 2, column = intersection([rect(centre - 0.5, centre + 0.5, -5, deep + 5)], [block]);
  const depth = Math.max(...column.flatMap((q) => q.outer.map((v) => local(v).y)), 0);
  const rearStreet = street(centre, centre, depth, depth);
  const keep = rearStreet ? p['setback.front'] : p['setback.rear'], s = stack(depth, form, p, keep, rearStreet);
  if (!s) return null;

  // The sidewalk is on the street side of each lane; `lane` is the two together.
  const walk = p['width.laneWalk'], lane = p['width.lane'] + walk, half = p['width.lane'] / 2, mid0 = walk + half, end = p['distance.end'];
  const laneSpan = s.lanes.map((y) => longest(spanAt(y, y + lane, [block])));
  const open = s.lanes.map((y, i) => { const l = laneSpan[i]; return l ? { a: street(l.a, l.a, y + mid0, y + mid0), b: street(l.b, l.b, y + mid0, y + mid0) } : { a: false, b: false }; });
  // A drive from the front where a lane has no side street, or runs too far from the one it has.
  const needs = s.lanes.some((_, i) => { const l = laneSpan[i], q = open[i]!; return !l || (!q.a && !q.b) || (q.a !== q.b && l.b - l.a > p['length.deadEnd']); });
  const drive: Span | null = needs ? { a: centre - half, b: centre + half } : null;
  const driveEnd = s.lanes[s.lanes.length - 1]! + lane;

  // Homes keep clear of the lot lines: more beside a street than beside a neighbour.
  const sides = o.flatMap((a, i) => { const b = o[(i + 1) % o.length]!; return beside.some((r) => r !== front && on(r, mid(a, b))) ? [[a, b] as const] : []; });
  const strips = sides.map(([a, b]) => { const l = Math.hypot(b.x - a.x, b.y - a.y) || 1, nx = ((b.y - a.y) / l) * p['setback.corner'], ny = (-(b.x - a.x) / l) * p['setback.corner']; return polygon([pt(a.x + nx, a.y + ny), pt(b.x + nx, b.y + ny), pt(b.x - nx, b.y - ny), pt(a.x - nx, a.y - ny)]); });
  const inset = offset([block], -end);
  const buildable = strips.length && !rearStreet ? difference(inset, strips) : inset;

  const mix = form === 'condoTownhouse' ? input.mix : undefined;
  const w = p[`width.${form}`], perWidth = form === 'stackedTownhouse' ? p['homes.stackedTownhouse'] : 1;
  // The rows the bay comes out of: those facing the first green, one then the other, so it opens to one larger green.
  const common = s.bands.length > 1 ? 1 : 0, second = s.bands[2] && form !== 'backToBackTownhouse' ? 2 : s.bands[2]?.double ? 2 : common;
  /** A path between two buildings of a row, from the street or the green in front to the walk on the lane behind. */
  const way = (band: Band, i: number, x: number): Box => {
    const ys = band.lanes.map((l) => s.lanes[l]!), ends = [band.y, band.y + band.depth, ...ys, ...ys.map((y) => y + walk), ...(i === 0 ? [f.lead - 1] : [])];
    for (const g of s.greens) if (g.y1 < depth - 1 && (Math.abs(g.y1 - band.y) < HAIR || Math.abs(g.y0 - band.y - band.depth) < HAIR)) ends.push((g.y0 + g.y1) / 2);
    if (rearStreet && i === s.bands.length - 1) ends.push(deep + 1);
    return { x0: x - p['width.path'] / 2, x1: x + p['width.path'] / 2, y0: Math.min(...ends), y1: Math.max(...ends) };
  };
  const build = (bays: ReadonlyMap<number, Span>) => {
    const rows: TownhouseRow[] = [], pads: Polygon[] = [], gaps: Box[] = [], fronts: Polygon[] = [];
    const pw = p['width.path'];
    const taken: Span[][] = s.lanes.map(() => []);
    const lanePart: (Span | null)[] = s.lanes.map(() => null);
    /** The buildings of one run of a band, end to end. */
    const emit = (i: number, x: Span, list: readonly { m: number; uw: number; form?: RowForm }[]) => {
      const band = s.bands[i]!, first = !band.double && s.lanes[band.lanes[0]!]! > band.y, onLane = band.yard > 0 && !rearStreet;
      // Start at the end nearest the drive, so what is left over is at the lot line.
      const total = list.reduce((t, b) => t + b.m * b.uw, 0) + (list.length - 1) * end;
      let at = drive && x.a < centre ? x.b - total : x.a;
      list.forEach(({ m, uw, form: kind }, j) => {
        // A shallower building keeps the line of front doors; its driveways are that much longer.
        const deepRow = kind ? p[`depth.${kind}`] : band.depth, y0 = first ? band.y : band.y + band.depth - deepRow, y1 = y0 + deepRow;
        const half = deepRow / (band.double ? 2 : 1), units = Array.from({ length: m * (band.double ? 2 : 1) }, (_, k) => { const q = k % m, y = y0 + (k >= m ? half : 0); return rect(at + q * uw, at + (q + 1) * uw, y, y + half); });
        // Doors face the street or the green; a row with private yards behind it has them on the lane, beside the garage.
        const faces = band.double ? [-1, 1] : [first || onLane ? -1 : 1];
        const doors = units.slice(0, m).flatMap((_, q) => faces.map((k) => { const x = at + (q + 0.5) * uw, y = k < 0 ? y0 : y1; return { at: world(x, y), out: pt(f.n.x * k, f.n.y * k) }; }));
        // A walk from each door to the street or to the path along the green; a door on a lane opens to the driveway.
        for (const k of faces) {
          const y = k < 0 ? band.y : band.y + band.depth, g = s.greens.find((q) => Math.abs((k < 0 ? q.y1 : q.y0) - y) < HAIR && q.y1 < depth - 1);
          const to = k < 0 && i === 0 ? f.lead - 1 : g ? (g.y0 + g.y1) / 2 : k > 0 && rearStreet && i === s.bands.length - 1 ? deep + 1 : null;
          if (to !== null) for (let q = 0; q < m; q++) { const x = at + (q + 0.5) * uw; fronts.push(rect(x - pw / 2, x + pw / 2, Math.min(y, to), Math.max(y, to))); }
        }
        rows.push({ polygon: rect(at, at + m * uw, y0, y1), units, homes: m * (band.double ? 2 : kind ? perForm(kind, p) : perWidth), street: i === 0, ...(band.double ? {} : { form: kind ?? (form === 'stackedTownhouse' ? form : 'condoTownhouse') }), ...(band.double ? { backToBack: true } : {}), doors });
        for (const li of band.lanes) {
          const ly = s.lanes[li]!, above = ly > band.y, a0 = above ? y1 : ly + lane, a1 = above ? ly : y0;
          for (let q = 0; q < m; q++) { const cx = at + (q + 0.5) * uw; pads.push(rect(cx - p['width.driveway'] / 2, cx + p['width.driveway'] / 2, a0, a1)); }
          taken[li]!.push({ a: at, b: at + m * uw, ...{ above } } as Span & { above: boolean });
          const was = lanePart[li];
          lanePart[li] = { a: Math.min(was?.a ?? Infinity, at), b: Math.max(was?.b ?? -Infinity, at + m * uw) };
        }
        if (band.drives) for (let q = 0; q < m; q++) { const cx = at + (q + 0.5) * uw; pads.push(rect(cx - p['width.driveway'] / 2, cx + p['width.driveway'] / 2, f.lead - 1, band.y)); }
        at += m * uw;
        if (j < list.length - 1) { gaps.push(way(band, i, at + end / 2)); at += end; }
      });
    };
    const runs: Run[] = [];
    s.bands.forEach((band, i) => {
      const block0 = [...(drive ? [{ a: drive.a - end, b: drive.b + end }] : []), ...(bays.has(i) ? [bays.get(i)!] : [])];
      const spans = spanAt(band.y, band.y + band.depth, buildable).flatMap((x) => cut(x, block0));
      // A rear yard has to be there behind the row.
      const held = band.yard ? spans.flatMap((x) => { const ok = spanAt(band.y, band.y + band.depth + band.yard - 0.01, [block]); return ok.map((k) => ({ a: Math.max(k.a, x.a), b: Math.min(k.b, x.b) })).filter((k) => k.b > k.a); }) : spans;
      const uw = band.double || form !== 'backToBackTownhouse' ? w : p['width.condoTownhouse'];
      const most = Math.min(p['units.row'], Math.floor((p['length.row'] + 1e-6) / uw));
      for (const x of held) {
        if (mix) { const forms = buildingsIn(x, p); if (forms) runs.push({ i, x, k: forms }); continue; }
        let k = 1, n = 0;
        for (; k < 50; k++) { n = Math.floor((x.b - x.a - (k - 1) * end + FITS) / uw); if (n <= k * most) break; }
        if (n < p['units.rowMin']) continue;
        let given = 0;
        emit(i, x, Array.from({ length: k }, (_, j) => { const m = Math.round(((j + 1) * n) / k) - given; given += m; return { m, uw }; }));
      }
    });
    if (mix) for (const r of chooseForms(runs, mix, p)) emit(r.i, r.x, r.buildings);
    if (!rows.length) return null;
    const homes = rows.reduce((t, r) => t + r.homes, 0);
    // Lanes reach the homes on them, the drive, and any side street.
    const lanes = s.lanes.flatMap((y, i) => {
      const l = laneSpan[i], part = lanePart[i];
      if (!l) return [];
      let a = part?.a ?? Infinity, b = part?.b ?? -Infinity;
      if (drive) { a = Math.min(a, drive.a); b = Math.max(b, drive.b); }
      for (const [k, bay] of bays) if (s.bands[k]!.lanes.includes(i)) { a = Math.min(a, bay.a); b = Math.max(b, bay.b); }
      if (!(b > a)) return [];
      if (open[i]!.a) a = l.a - 5; else a = Math.max(a, l.a);
      if (open[i]!.b) b = l.b + 5; else b = Math.min(b, l.b);
      return [{ i, y, a, b }];
    });
    const needed = Math.ceil(homes * p.visitor - 1e-9), stalls: Polygon[] = [], sw = p['stall.width'], sl = p['stall.length'];
    // Visitor spaces in any stretch of lane with no home on it, the shared bay first.
    const places = lanes.flatMap(({ i, y, a, b }) => [true, false].flatMap((above) => {
      const y0 = above ? y - sl : y + lane, y1 = y0 + sl;
      const homesHere = (taken[i] as (Span & { above: boolean })[]).filter((t) => t.above === above).map((t) => ({ a: t.a - 1, b: t.b + 1 }));
      const keep = [...homesHere, ...(drive ? [{ a: drive.a - Math.max(walk, 1.5), b: drive.b + 1.5 }] : [])];
      return spanAt(y0, y1, offset([block], -1.5)).flatMap((x) => cut({ a: Math.max(x.a, a + (open[i]!.a ? 8 : 0)), b: Math.min(x.b, b - (open[i]!.b ? 8 : 0)) }, keep)).filter((x) => x.b - x.a >= 2 * sw).map((x) => ({ ...x, y0, y1, inBay: [...bays].some(([k, bay]) => s.bands[k]!.lanes.includes(i) && x.b > bay.a && x.a < bay.b) }));
    })).sort((x, y) => Number(y.inBay) - Number(x.inBay) || y.b - y.a - (x.b - x.a));
    for (const x of places) for (let v = x.a; v + sw <= x.b + 1e-6 && stalls.length < needed; v += sw) stalls.push(rect(v, v + sw, x.y0, x.y1));
    const paved = intersection(union([...lanes.map((l) => rect(l.a, l.b, l.y + walk, l.y + lane)), ...(drive ? [rect(drive.a, drive.b, f.lead - 1, driveEnd)] : []), ...pads, ...stalls]), [block]);
    const bodies = rows.map((r) => r.polygon);
    // The shared green: between facing fronts and behind the visitor spaces, not the private yards at the back.
    const inner = s.greens.filter((g) => g.y1 < depth - 1), pad = p['depth.driveway'], last = s.bands[s.bands.length - 1]!;
    const zone = [
      ...inner.map((g) => rect(near - 1, far + 1, g.y0, g.y1)),
      ...[...bays].map(([k, bay]) => { const at = s.bands[k]!; return rect(bay.a, bay.b, at.y - (at.double || k === common ? pad : 0), at.double || k !== common ? at.y + at.depth + pad : inner.length ? at.y + at.depth : depth); }),
      // Land past the private yards of the last row is shared, where it is deep enough to use.
      ...(s.lanes[s.lanes.length - 1]! < last.y && depth - last.y - last.depth - keep > pad ? [rect(near - 1, far + 1, last.y + last.depth + keep, deep + 1)] : []),
      ...(s.bands.length === 1 ? s.greens.map((g) => rect(near - 1, far + 1, g.y0, g.y1)) : []),
    ];
    const paths = [...gaps.map((q) => rect(q.x0, q.x1, q.y0, q.y1)), ...fronts, ...lanes.map((l) => rect(l.a, l.b, l.y, l.y + walk)), ...(drive ? [rect(drive.a - walk, drive.a, f.lead - 1, driveEnd)] : []), ...inner.map((g) => rect(near - 1, far + 1, (g.y0 + g.y1) / 2 - p['width.path'] / 2, (g.y0 + g.y1) / 2 + p['width.path'] / 2))];
    const walkways = difference(intersection(paths, [block]), [...bodies, ...paved]);
    // Where a path crosses a lane, or the walk on a lane crosses the drive, the crossing is marked on the paving.
    const over = (x0: number, x1: number, y0: number, y1: number, along: boolean): Crossing[] => {
      const polygon = rect(x0, x1, y0, y1);
      if (totalArea(intersection([polygon], [block])) < 0.98 * polygonArea(polygon)) return [];
      return [{ polygon, from: along ? world(x0, (y0 + y1) / 2) : world((x0 + x1) / 2, y0), to: along ? world(x1, (y0 + y1) / 2) : world((x0 + x1) / 2, y1), width: along ? y1 - y0 : x1 - x0 }];
    };
    const crossings = lanes.flatMap((l) => [
      ...gaps.filter((q) => q.y0 < l.y + walk && q.y1 > l.y + lane && q.x0 > l.a && q.x1 < l.b).flatMap((q) => over(q.x0, q.x1, l.y + walk, l.y + lane, false)),
      ...(drive ? [...(l.y + lane < driveEnd - 1 ? over(drive.a - walk, drive.a, l.y + walk, l.y + lane, false) : []), ...(l.b > drive.b + 1 && l.a < drive.a ? over(drive.a, drive.b, l.y, l.y + walk, true) : [])] : []),
    ]);
    // The path along a green goes on across the drive.
    if (drive) for (const g of s.greens) if (g.y1 < depth - 1 && g.y1 < driveEnd) crossings.push(...over(drive.a, drive.b, (g.y0 + g.y1) / 2 - pw / 2, (g.y0 + g.y1) / 2 + pw / 2, true));
    const green = zone.length ? difference(intersection(union(zone), [block]), [...bodies, ...paved, ...walkways]) : [];
    const greenArea = totalArea(green);
    const dead = Math.max(0, ...lanes.map((l) => { const q = open[l.i]!, outs = [...(q.a ? [l.a] : []), ...(q.b ? [l.b] : []), ...(drive ? [centre] : [])]; return outs.length ? Math.max(q.a ? 0 : Math.min(...outs) - l.a, q.b ? 0 : l.b - Math.max(...outs)) : l.b - l.a; }));
    const across1 = (x: number, y0: number, y1: number) => ({ a: world(x, y0), b: world(x, y1) });
    const widths = [...lanes.map((l) => across1((l.a + l.b) / 2 + (l.b - l.a) * 0.3, l.y + walk, l.y + lane)), ...inner.map((g) => across1(centre + (across.b - across.a) * 0.3, g.y0, g.y1))];
    return { rows, paved, stalls, widths, walkways, crossings, green, homes, visitors: stalls.length, needed, greenArea, greenNeeded: homes * p.amenity, dead };
  };

  // The bay grows a home at a time, from the drive or the middle, until the spaces and the green are there.
  let best = build(new Map());
  if (!best) return null;
  const short = (b: NonNullable<ReturnType<typeof build>>) => b.visitors < b.needed || b.greenArea < b.greenNeeded;
  const bay = (n: number): Span => (drive ? { a: drive.b, b: drive.b + end + n * w } : { a: centre - (n * w) / 2, b: centre + (n * w) / 2 });
  for (let n = 1; short(best) && n * w <= across.b - across.a; n++) {
    // Shared between the two rows once one has given up two homes or more.
    const split = second !== common && n > 3, next = build(split ? new Map([[common, bay(Math.ceil(n / 2))], [second, bay(Math.floor(n / 2))]]) : new Map([[common, bay(n)]]));
    if (!next) break;
    // Homes are not given up for nothing.
    if (next.visitors - next.needed > best.visitors - best.needed || next.greenArea > best.greenArea + 1 || next.homes >= best.homes) best = next;
  }
  const notes: string[] = [];
  if (s.bands[0]!.drives) notes.push(`Homes on the street have driveways to it. On a busy road make the block at least ${Math.ceil(townhouseDepths(form, p, 3)[2]!)} m deep, so every driveway is on a lane.`);
  if (best.visitors < best.needed) notes.push(`${best.visitors} of ${best.needed} visitor spaces fit.`);
  if (best.greenArea < best.greenNeeded) notes.push(`Shared green is ${Math.round(best.greenArea)} m\u00b2 of ${Math.round(best.greenNeeded)} m\u00b2.`);
  if (best.dead > p['length.deadEnd']) notes.push(`A lane runs ${Math.round(best.dead)} m with one way out: a turnaround is needed past ${p['length.deadEnd']} m.`);
  if (form === 'backToBackTownhouse' && !best.rows.some((r) => r.backToBack)) notes.push(`The block is too shallow for a back-to-back building: it needs about ${Math.ceil(townhouseDepths(form, p, 1)[0]!)} m.`);
  const yard = difference([block], [...best.rows.map((r) => r.polygon), ...best.paved, ...best.walkways, ...best.green]);
  return { rows: best.rows, parking: best.paved, stalls: best.stalls, widths: best.widths, walkways: best.walkways, crossings: best.crossings, green: best.green, yard, homes: best.homes, visitors: best.visitors, visitorsNeeded: best.needed, greenArea: best.greenArea, greenNeeded: best.greenNeeded, deadEnd: best.dead, notes };
}

/** Area of the block no part of the plan accounts for, and area counted twice (m2): both are zero in a sound plan. */
export function townhouseFaults(block: Polygon, plan: TownhousePlan): { gap: number; overlap: number } {
  const all = [...plan.rows.map((r) => r.polygon), ...plan.parking, ...plan.walkways, ...plan.green, ...plan.yard];
  return { gap: totalArea(difference([block], all)), overlap: all.reduce((s, q) => s + polygonArea(q), 0) - polygonArea(block) };
}
