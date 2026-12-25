/**
 * Can a vehicle be driven from one place to another inside a block? (SPEC section 6, vehicle turning check)
 *
 * The vehicle moves as in vehiclePath.ts, forward and in reverse, with its wheels turning no faster than they can. The
 * search tries short moves in order of cost, where reversing costs more than driving on and each change of direction costs
 * again (a search over positions, headings and steering angles, often called hybrid A*). The wheels stay on the pavement and
 * the body stays clear of everything solid. The body may pass over a curb where nothing stands there. A vehicle in reverse
 * keeps inside the property line. A way that is found is then driven again with less steering (turningSmooth.ts), and that
 * drive is used only where it passes every test the first one did. Pure functions.
 */
import { difference, pointInPolygon, pt, union, type Polygon, type Pt } from '../geometry/index.ts';
import { smoothDrive, type Guard, type Room } from './turningSmooth.ts';
import { bodies, fold, move, poseAt, wheels, type Pose, type Vehicle } from './vehiclePath.ts';

export interface TurnSite {
  /** Pavement the wheels may use, and what the body has to miss: buildings, walls, parked cars, trees. */
  road: readonly Polygon[]; solids: readonly Polygon[];
  /** The property line. */
  lot: Polygon;
  /** Where the pavement meets a street, and the way in. */
  gates: readonly { at: Pt; in: Pt }[];
}
export interface TurnLimits {
  /** Longest reverse (m), and how many reverse moves one visit may take. */
  reverse: number; times: number;
  /** Whether the vehicle may turn while reversing. */
  turning: boolean;
  /** m/s. */
  speed: number;
  /** Let it reverse over the property line: only to find out why nothing else works. */
  over?: true;
  /** The most moves to try, where not the usual number. */
  moves?: number;
}
export type TurnGoal =
  /** The front of the vehicle square to a point, such as the gates of an enclosure. */
  | { kind: 'face'; at: Pt; heading: Pt }
  /** The whole vehicle inside a space, facing either way along it. */
  | { kind: 'space'; space: Polygon }
  /** The front of the vehicle within a distance of a point. */
  | { kind: 'near'; at: Pt; within: number }
  /** Out to the street, going forward. */
  | { kind: 'out' };
export interface Drive { poses: Pose[]; /** The reverse moves, by length (m). */ reverses: number[]; /** Other stops in the same space, one at a time, for where this one leaves no way out: first the same stop left askew, then others the search comes to. */ others?: () => Generator<Drive> }
export interface Failed { /** The place nearest the goal the vehicle gets to. */ last: Pose | null; /** The search stopped at its limit, so a way may exist. */ limit: boolean }

/** Search settings, not standards: the grid (m), the size of a place and of a move (m), headings in a full turn, steps of the steering each side, and the most moves tried. */
const CELL = 0.25, PLACE = 0.5, MOVE = 1, SUB = 2, TURNS = 72, LEVELS = 4, MOST = 120_000;
/** The street in front of a gate that the vehicle may use: how far out and to each side (m). The turn off the street is not tested. */
const OUTSIDE = 26, HALF = 9;
/** How near a stop counts as reached: to the side and ahead (m), and off its heading (radians). */
const ASIDE = 0.5, SHORT = 1.5, SKEW = 0.09;
/** How many stops in a space are tried for a way out, and how many more moves are searched for them. */
const STOPS = 8, FURTHER = 20_000;
/** A reverse shorter than this is left out where the drive works without it (m). */
const NEEDLESS = 3.1;
/** Spacing of the points tested round a vehicle (m). */
const OUTLINE = 0.8;
const COST = { back: 2.5, change: 14, steer: 0.15, hold: 0.05, weight: 1.4 };

/** Distance to the nearest cell of the other kind, by cell (m): above zero inside, below zero outside. */
function distances(mask: Uint8Array, nx: number, ny: number): Float32Array {
  const INF = 1e12, out = new Float32Array(nx * ny);
  const pass = (inside: 0 | 1): Float64Array => {
    const d = new Float64Array(nx * ny), n = Math.max(nx, ny), f = new Float64Array(n), z = new Float64Array(n + 1), v = new Int32Array(n);
    for (let i = 0; i < d.length; i++) d[i] = mask[i] === inside ? INF : 0;
    const line = (len: number, at: (i: number) => number) => {
      for (let i = 0; i < len; i++) f[i] = d[at(i)]!;
      let k = 0; v[0] = 0; z[0] = -INF; z[1] = INF;
      for (let q = 1; q < len; q++) {
        let s = (f[q]! + q * q - (f[v[k]!]! + v[k]! * v[k]!)) / (2 * q - 2 * v[k]!);
        while (s <= z[k]!) { k--; s = (f[q]! + q * q - (f[v[k]!]! + v[k]! * v[k]!)) / (2 * q - 2 * v[k]!); }
        v[++k] = q; z[k] = s; z[k + 1] = INF;
      }
      k = 0;
      for (let q = 0; q < len; q++) { while (z[k + 1]! < q) k++; const e = q - v[k]!; d[at(q)] = e * e + f[v[k]!]!; }
    };
    for (let x = 0; x < nx; x++) line(ny, (y) => y * nx + x);
    for (let y = 0; y < ny; y++) line(nx, (x) => y * nx + x);
    return d;
  };
  const a = pass(1), b = pass(0);
  for (let i = 0; i < out.length; i++) out[i] = mask[i] ? (Math.sqrt(a[i]!) - 0.5) * CELL : -(Math.sqrt(b[i]!) - 0.5) * CELL;
  return out;
}

export interface Field { nx: number; ny: number; x0: number; y0: number; /** Room to the edge of the pavement, to the nearest solid, and to the property line, by cell (m). */ road: Float32Array; solid: Float32Array; lot: Float32Array; site: TurnSite; aprons: Pt[][]; /** The pavement and the street in front of the gates as drawn, where the map is too coarse to say; and the same for what is solid, with its extent. */ ground: () => Polygon[]; solids: () => { rings: Pt[][]; box: [number, number, number, number] }[] }

export function fieldOf(site: TurnSite, extra: readonly Polygon[] = []): Field {
  let ground: Polygon[] | null = null, solids: ReturnType<Field['solids']> | null = null;
  const aprons = site.gates.map(({ at, in: d }) => { const k = (u: number, v: number) => pt(at.x + d.x * u - d.y * v, at.y + d.y * u + d.x * v); return [k(0.5, -HALF), k(0.5, HALF), k(-OUTSIDE, HALF), k(-OUTSIDE, -HALF)]; });
  // The street side of a gate: the strip in front of it, without the part that reaches back into the lot.
  const every = [...site.road.flatMap((p) => p.outer), ...site.lot.outer, ...aprons.flat()], pad = 2;
  const x0 = Math.min(...every.map((p) => p.x)) - pad, y0 = Math.min(...every.map((p) => p.y)) - pad, nx = Math.ceil((Math.max(...every.map((p) => p.x)) + pad - x0) / CELL), ny = Math.ceil((Math.max(...every.map((p) => p.y)) + pad - y0) / CELL);
  const paint = (m: Uint8Array, rings: readonly (readonly Pt[])[], val: 0 | 1) => {
    const all = rings.flat(), lo = Math.max(0, Math.floor((Math.min(...all.map((p) => p.y)) - y0) / CELL)), hi = Math.min(ny - 1, Math.ceil((Math.max(...all.map((p) => p.y)) - y0) / CELL));
    for (let j = lo; j <= hi; j++) {
      const y = y0 + (j + 0.5) * CELL, xs: number[] = [];
      for (const r of rings) for (let i = 0; i < r.length; i++) { const a = r[i]!, b = r[(i + 1) % r.length]!; if (a.y > y !== b.y > y) xs.push(a.x + ((y - a.y) / (b.y - a.y)) * (b.x - a.x)); }
      xs.sort((a, b) => a - b);
      for (let k = 0; k + 1 < xs.length; k += 2) m.fill(val, j * nx + Math.max(0, Math.ceil((xs[k]! - x0) / CELL - 0.5)), j * nx + Math.max(0, Math.floor((xs[k + 1]! - x0) / CELL - 0.5) + 1));
    }
  };
  /**
   * A solid thinner than a cell can miss the middle of every cell it crosses, so each cell its outline touches is solid too,
   * unless a cell beside it already is: there the solid shows, and taking half a cell more would only narrow the way past it.
   */
  const edge = (m: Uint8Array, ring: readonly Pt[]) => {
    const cells: number[] = [];
    ring.forEach((a, i) => {
      const b = ring[(i + 1) % ring.length]!, u = (a.x - x0) / CELL, w = (a.y - y0) / CELL, du = (b.x - a.x) / CELL, dw = (b.y - a.y) / CELL;
      // The places where it passes from one cell to the next; the middle of each stretch between them names the cell.
      const at = [0, 1];
      for (const [from, by] of [[u, du], [w, dw]] as const) if (by) for (let k = Math.ceil(Math.min(from, from + by)); k <= Math.max(from, from + by); k++) at.push((k - from) / by);
      at.sort((x, y) => x - y);
      for (let k = 1; k < at.length; k++) { const t = (at[k - 1]! + at[k]!) / 2, i = Math.floor(u + t * du), j = Math.floor(w + t * dw); if (i >= 0 && j >= 0 && i < nx && j < ny) cells.push(j * nx + i); }
    });
    const lost = cells.filter((c) => { const i = c % nx; return m[c] && !(i > 0 && !m[c - 1]) && !(i < nx - 1 && !m[c + 1]) && !(c >= nx && !m[c - nx]) && !(c + nx < m.length && !m[c + nx]); });
    for (const c of lost) m[c] = 0;
  };
  const lot = new Uint8Array(nx * ny), road = new Uint8Array(nx * ny), free = new Uint8Array(nx * ny);
  paint(lot, [site.lot.outer, ...site.lot.holes], 1);
  // Beyond the property line only the street in front of a gate is open.
  for (const a of aprons) { paint(road, [a], 1); paint(free, [a], 1); }
  for (let i = 0; i < lot.length; i++) if (lot[i]) { free[i] = 1; road[i] = 0; }
  for (const p of [...site.road, ...extra]) paint(road, [p.outer, ...p.holes], 1);
  for (const p of site.solids) { paint(free, [p.outer, ...p.holes], 0); for (const o of [p.outer, ...p.holes]) edge(free, o); }
  for (const p of extra) paint(free, [p.outer, ...p.holes], 1);
  return { nx, ny, x0, y0, road: distances(road, nx, ny), solid: distances(free, nx, ny), lot: distances(lot, nx, ny), site, aprons, ground: () => (ground ??= union([...site.road, ...extra, ...difference(aprons.map((a) => ({ outer: a, holes: [] })), [site.lot])])),
    solids: () => (solids ??= (extra.length ? difference(site.solids, extra) : site.solids).map((p) => { const xs = p.outer.map((q) => q.x), ys = p.outer.map((q) => q.y); return { rings: [p.outer, ...p.holes], box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] }; })) };
}

/** Points on the outline of each body and its wheels, from the middle of the rear wheels or the hitch, so a place is tested without drawing the vehicle. */
interface Print {
  body: Float64Array; wheels: Float64Array;
  /** Its outline and a line just inside it, no wider apart than a cell. */
  skin: Float64Array;
  /** Circles that fit inside it, by middle and radius, so what stands under the vehicle is found and not only what its outline meets. */
  under: Float64Array;
  /** For each of the circles along its middle: how far from there the farthest ground is that it answers for. */
  reach: Float64Array;
  /** Its four corners. */
  box: Float64Array;
}
const printOf = (rings: Pt[], step: number): number[] => rings.flatMap((a, i) => { const b = rings[(i + 1) % rings.length]!, n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / step)); return Array.from({ length: n }, (_, k) => [a.x + ((b.x - a.x) * k) / n, a.y + ((b.y - a.y) * k) / n]).flat(); });
/** What tells whether anything solid stands under a body: `skin`, `under` and `reach` of a print, for a rectangle along x. */
function inside(ring: readonly Pt[]): Pick<Print, 'skin' | 'under' | 'reach' | 'box'> {
  const xs = ring.map((p) => p.x), ys = ring.map((p) => p.y), a = Math.min(...xs), b = Math.max(...xs), c = Math.min(...ys), d = Math.max(...ys), half = Math.min(b - a, d - c) / 2, mid = (c + d) / 2;
  const box = (by: number) => [pt(a + by, c + by), pt(b - by, c + by), pt(b - by, d - by), pt(a + by, d - by)], n = Math.max(1, Math.ceil((b - a - 2 * half) / PLACE)), under: number[] = [], reach: number[] = [];
  for (let i = 0; i <= n; i++) { under.push(a + half + ((b - a - 2 * half) * i) / n, mid, half); reach.push(i && i < n ? Math.hypot(half, PLACE / 2) : half * Math.SQRT2); }
  return { box: Float64Array.from(box(0).flatMap((p) => [p.x, p.y])), skin: Float64Array.from([...printOf(box(0), CELL), ...printOf(box(CELL), CELL)]), under: Float64Array.from(under), reach: Float64Array.from(reach) };
}
const printsOf = (v: Vehicle, step: number): Print[] => { const o = poseAt(pt(0, 0), 0), hitch = v.trailer?.hitch ?? 0; return bodies(v, o).map((r, i) => { const back = (q: readonly Pt[]) => q.map((c) => pt(c.x + (i ? hitch : 0), c.y)); const ring = back(r); return { body: Float64Array.from(printOf(ring, step)), ...inside(ring), wheels: Float64Array.from(back(wheels(v, o)[i]!).flatMap((c) => [c.x, c.y])) }; }); };
/** The least of a map under some points of a vehicle, stopping early once below `floor`. */
function least(f: Field, m: Float32Array, pts: Float64Array, x: number, y: number, h: number, floor: number): number {
  const c = Math.cos(h) / CELL, s = Math.sin(h) / CELL, u = (x - f.x0) / CELL, w = (y - f.y0) / CELL;
  let low = Infinity;
  for (let k = 0; k < pts.length; k += 2) { const i = Math.floor(u + pts[k]! * c - pts[k + 1]! * s), j = Math.floor(w + pts[k]! * s + pts[k + 1]! * c), d = i < 0 || j < 0 || i >= f.nx || j >= f.ny ? -99 : m[j * f.nx + i]!; if (d < low) { low = d; if (low < floor) return low; } }
  return low;
}

/** A distance read from the map can be out by about this much: half a cell for the solid and most of one for the point (m). */
const ROUGH = 0.3;
/** Distance from a point to the nearest side of a ring (m). */
function toRing(p: Pt, r: readonly Pt[]): number {
  let least = Infinity;
  for (let i = 0; i < r.length; i++) { const a = r[i]!, b = r[(i + 1) % r.length]!, ux = b.x - a.x, uy = b.y - a.y, t = Math.max(0, Math.min(1, ((p.x - a.x) * ux + (p.y - a.y) * uy) / (ux * ux + uy * uy || 1))); least = Math.min(least, Math.hypot(a.x + t * ux - p.x, a.y + t * uy - p.y)); }
  return least;
}
/** Whether every wheel is on the pavement with `gap` to spare. Where the map says just not, the pavement as drawn decides. */
function onGround(f: Field, q: Print, x: number, y: number, h: number, gap: number): boolean {
  const low = least(f, f.road, q.wheels, x, y, h, gap - ROUGH);
  if (low >= gap || low < gap - ROUGH) return low >= gap;
  const c = Math.cos(h), s = Math.sin(h);
  for (let k = 0; k < q.wheels.length; k += 2) {
    const p = pt(x + q.wheels[k]! * c - q.wheels[k + 1]! * s, y + q.wheels[k]! * s + q.wheels[k + 1]! * c);
    if (least(f, f.road, q.wheels.subarray(k, k + 2), x, y, h, gap) >= gap) continue;
    const on = f.ground().some((g) => pointInPolygon(p, g)), edge = gap ? Math.min(...f.ground().flatMap((g) => [g.outer, ...g.holes]).map((r) => toRing(p, r))) : 0;
    if (gap < 0 ? !on && edge > -gap : !on || edge < gap) return false;
  }
  return true;
}
/** Whether two shapes keep at least `gap` between them, and neither stands in the other. */
function apart(body: readonly Pt[], rings: readonly Pt[][], gap: number): boolean {
  if (pointInPolygon(body[0]!, { outer: rings[0]!, holes: rings.slice(1) }) || pointInPolygon(rings[0]![0]!, { outer: [...body], holes: [] })) return false;
  const side = (a: Pt, b: Pt, p: Pt) => (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
  for (const r of rings) {
    for (let i = 0; i < r.length; i++) { const a = r[i]!, b = r[(i + 1) % r.length]!; for (let k = 0; k < 4; k++) { const c = body[k]!, d = body[(k + 1) % 4]!; if (side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0) return false; } }
    // The nearest places of two outlines that do not cross are at a corner of one of them.
    if (gap > 0 && (body.some((p) => toRing(p, r) < gap) || r.some((p) => toRing(p, body) < gap))) return false;
  }
  return true;
}
/** Whether a body stands clear of everything solid by `gap`, under it as well as round it. */
function clearOf(f: Field, q: Print, x: number, y: number, h: number, gap: number): boolean {
  const c = Math.cos(h), s = Math.sin(h);
  let open = true;
  for (let k = 0, n = 0; k < q.under.length; k += 3, n++) {
    const i = Math.floor((x + q.under[k]! * c - q.under[k + 1]! * s - f.x0) / CELL), j = Math.floor((y + q.under[k]! * s + q.under[k + 1]! * c - f.y0) / CELL), d = i < 0 || j < 0 || i >= f.nx || j >= f.ny ? -99 : f.solid[j * f.nx + i]!;
    if (d < q.under[k + 2]! - ROUGH) return false;
    if (d < q.reach[n]! + gap + 2 * CELL) open = false;
  }
  // Nothing solid near any part of it: no need to look at its outline.
  if (open) return true;
  const low = least(f, f.solid, q.skin, x, y, h, gap - ROUGH);
  if (low >= gap || low < gap - ROUGH || gap < 0) return low >= gap;
  // The map says just not: the shapes as drawn decide.
  const body = [0, 2, 4, 6].map((k) => pt(x + q.box[k]! * c - q.box[k + 1]! * s, y + q.box[k]! * s + q.box[k + 1]! * c)), xs = body.map((p) => p.x), ys = body.map((p) => p.y);
  const x0 = Math.min(...xs) - gap, x1 = Math.max(...xs) + gap, y0 = Math.min(...ys) - gap, y1 = Math.max(...ys) + gap;
  return f.solids().every(({ rings, box }) => box[0] > x1 || box[2] < x0 || box[1] > y1 || box[3] < y0 || apart(body, rings, gap));
}

/** Room at any point between cells, with its slope. */
const roomAt = (f: Field, m: Float32Array): Room => (x, y, out) => {
  const u = Math.max(0, Math.min(f.nx - 1.001, (x - f.x0) / CELL - 0.5)), w = Math.max(0, Math.min(f.ny - 1.001, (y - f.y0) / CELL - 0.5)), i = Math.floor(u), j = Math.floor(w), a = u - i, b = w - j, k = j * f.nx + i;
  const p = m[k]!, q = m[k + 1]!, r = m[k + f.nx]!, s = m[k + f.nx + 1]!;
  out[0] = p * (1 - a) * (1 - b) + q * a * (1 - b) + r * (1 - a) * b + s * a * b; out[1] = ((q - p) * (1 - b) + (s - r) * b) / CELL; out[2] = ((r - p) * (1 - a) + (s - q) * a) / CELL;
};

/** Each wheel with a point just ahead of it and behind it, so a corner of the curb is not missed between two places. */
const longer = (w: Float64Array): Float64Array => Float64Array.from([0, 0.3, -0.3].flatMap((d) => Array.from(w, (x, i) => (i % 2 ? x : x + d))));
/** Room round a vehicle at one place (m), read between cells: from its wheels to the edge of the pavement, from its body to the nearest solid, and from its body to the property line. */
export const roomer = (f: Field, v: Vehicle): ((p: Pose) => { wheels: number; body: number; lot: number }) => {
  const prints = printsOf(v, OUTLINE / 2), hitch = v.trailer?.hitch ?? 0, got = new Float64Array(3), maps = { road: roomAt(f, f.road), solid: roomAt(f, f.solid), lot: roomAt(f, f.lot) };
  const low = (m: Room, k: 'body' | 'wheels' | 'skin', p: Pose) => {
    let least = Infinity;
    prints.forEach((q, n) => { const h = n ? p.tail : p.h, x = n ? p.x - Math.cos(p.h) * hitch : p.x, y = n ? p.y - Math.sin(p.h) * hitch : p.y, c = Math.cos(h), s = Math.sin(h), o = q[k]; for (let i = 0; i < o.length; i += 2) { m(x + o[i]! * c - o[i + 1]! * s, y + o[i]! * s + o[i + 1]! * c, got); if (got[0]! < least) least = got[0]!; }
      // What stands well inside it, too small to meet a line of points.
      if (k === 'skin') for (let i = 0; i < q.under.length; i += 3) { m(x + q.under[i]! * c - q.under[i + 1]! * s, y + q.under[i]! * s + q.under[i + 1]! * c, got); const d = got[0]! - q.under[i + 2]!; if (d < -ROUGH && d < least) least = d; } });
    return least;
  };
  return (p) => ({ wheels: low(maps.road, 'wheels', p), body: low(maps.solid, 'skin', p), lot: low(maps.lot, 'body', p) });
};

/** Distance to the goal over the pavement, by coarse cell (m). */
function guide(f: Field, ends: readonly Pt[]): (x: number, y: number) => number {
  const S = 4, nx = Math.ceil(f.nx / S), ny = Math.ceil(f.ny / S), d = new Float32Array(nx * ny).fill(Infinity), open = (i: number, j: number) => { const k = Math.min(f.ny - 1, j * S + 2) * f.nx + Math.min(f.nx - 1, i * S + 2); return f.road[k]! > -CELL * S && f.solid[k]! > -CELL * S; };
  const buckets: number[][] = [[]];
  const put = (i: number, j: number, c: number) => { if (i < 0 || j < 0 || i >= nx || j >= ny) return; const k = j * nx + i; if (c >= d[k]! || !open(i, j)) return; d[k] = c; (buckets[Math.floor(c)] ??= []).push(k); };
  for (const e of ends) for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) put(Math.floor((e.x - f.x0) / CELL / S) + a, Math.floor((e.y - f.y0) / CELL / S) + b, Math.hypot(a, b));
  for (let c = 0; c < buckets.length; c++) for (const k of buckets[c] ?? []) { if (Math.floor(d[k]!) !== c) continue; const i = k % nx, j = (k - i) / nx; for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) if (a || b) put(i + a, j + b, d[k]! + Math.hypot(a, b) * CELL * S); }
  return (x, y) => { const i = Math.floor((x - f.x0) / CELL / S), j = Math.floor((y - f.y0) / CELL / S); return i < 0 || j < 0 || i >= nx || j >= ny ? Infinity : d[j * nx + i]!; };
}

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
/** Where a vehicle coming in from each gate may start: straight in line with it, a little to each side. */
export const startsAt = (v: Vehicle, site: TurnSite): Pose[] => site.gates.flatMap((g) => [0, 0.6, -0.6, 1.2, -1.2].map((s) => poseAt(pt(g.at.x - g.in.x * (v.wheelbase + v.front + 1) - g.in.y * s, g.at.y - g.in.y * (v.wheelbase + v.front + 1) + g.in.x * s), Math.atan2(g.in.y, g.in.x))));

export function driveTo(f: Field, v: Vehicle, from: readonly Pose[], goal: TurnGoal, lim: TurnLimits, gap: number): Drive | Failed {
  const nose = v.wheelbase + v.front, tip = (p: Pose) => pt(p.x + Math.cos(p.h) * nose, p.y + Math.sin(p.h) * nose), mid = (r: readonly Pt[]) => pt(r.reduce((s, q) => s + q.x, 0) / r.length, r.reduce((s, q) => s + q.y, 0) / r.length);
  const ends = goal.kind === 'out' ? f.site.gates.map((g) => pt(g.at.x - g.in.x * 3, g.at.y - g.in.y * 3)) : goal.kind === 'space' ? [mid(goal.space.outer)] : [goal.at], far = guide(f, ends);
  const grown = goal.kind === 'space' ? fieldOfSpace(goal.space) : null;
  const there = (p: Pose, back: boolean): boolean => {
    // Let go over the line, the vehicle is out once its rear wheels are in the street, whichever way it faces.
    if (goal.kind === 'out' && lim.over) return f.site.gates.some((g) => { const u = (p.x - g.at.x) * g.in.x + (p.y - g.at.y) * g.in.y; return u < -v.wheelbase - v.front && u > -OUTSIDE && Math.abs(-(p.x - g.at.x) * g.in.y + (p.y - g.at.y) * g.in.x) < HALF; });
    if (goal.kind === 'out') { if (back) return false; return f.site.gates.some((g) => { const u = (p.x - g.at.x) * g.in.x + (p.y - g.at.y) * g.in.y, w = -(p.x - g.at.x) * g.in.y + (p.y - g.at.y) * g.in.x; return u < 1 && u > -OUTSIDE && Math.abs(w) < HALF && -(Math.cos(p.h) * g.in.x + Math.sin(p.h) * g.in.y) > 0.9; }); }
    const t = tip(p);
    if (goal.kind === 'near') return Math.hypot(t.x - goal.at.x, t.y - goal.at.y) <= goal.within;
    if (goal.kind === 'face') { const dx = goal.at.x - t.x, dy = goal.at.y - t.y, a = dx * goal.heading.x + dy * goal.heading.y, b = -dx * goal.heading.y + dy * goal.heading.x; return a > -0.25 && a < SHORT && Math.abs(b) < ASIDE && Math.abs(wrap(p.h - Math.atan2(goal.heading.y, goal.heading.x))) < SKEW; }
    return grown!(bodies(v, p));
  };
  const lead = (p: Pose) => (goal.kind === 'space' ? far(p.x + (Math.cos(p.h) * v.wheelbase) / 2, p.y + (Math.sin(p.h) * v.wheelbase) / 2) : goal.kind === 'out' ? far(p.x, p.y) : far(tip(p).x, tip(p).y));

  const pose: Pose[] = [], parent: number[] = [], level: number[] = [], dir: number[] = [], cost: number[] = [], run: number[] = [], times: number[] = [], seen = new Map<number, number>(), heap: number[] = [], rank: number[] = [];
  const up = (i: number) => { while (i > 0) { const q = (i - 1) >> 1; if (rank[heap[q]!]! <= rank[heap[i]!]!) break; [heap[q], heap[i]] = [heap[i]!, heap[q]!]; i = q; } };
  const down = () => { let i = 0; for (;;) { let m = i; for (const c of [2 * i + 1, 2 * i + 2]) if (c < heap.length && rank[heap[c]!]! < rank[heap[m]!]!) m = c; if (m === i) return; [heap[m], heap[i]] = [heap[i]!, heap[m]!]; i = m; } };
  const add = (p: Pose, par: number, lev: number, d: number, c: number, r: number, t: number) => { const h = lead(p); if (!Number.isFinite(h)) return; pose.push(p); parent.push(par); level.push(lev); dir.push(d); cost.push(c); run.push(r); times.push(t); rank.push(c + COST.weight * h); heap.push(pose.length - 1); up(heap.length - 1); };
  const prints = printsOf(v, OUTLINE), hitch = v.trailer?.hitch ?? 0;
  const ok = (p: Pose, back: boolean) => prints.every((q, i) => { const h = i ? p.tail : p.h, x = i ? p.x - Math.cos(p.h) * hitch : p.x, y = i ? p.y - Math.sin(p.h) * hitch : p.y; return onGround(f, q, x, y, h, gap) && clearOf(f, q, x, y, h, gap) && (!back || !!lim.over || least(f, f.lot, q.body, x, y, h, 0) >= 0); });
  // Steering counts as straight, slight or hard, the same on both sides, so easing the wheel either way is always a new place to go on from.
  const W = Math.ceil((f.nx * CELL) / PLACE), key = (p: Pose, lev: number, d: number) => { const h = ((Math.round((p.h / (2 * Math.PI)) * TURNS) % TURNS) + TURNS) % TURNS, i = Math.floor((p.x - f.x0) / PLACE), j = Math.floor((p.y - f.y0) / PLACE), t = v.trailer ? Math.round(wrap(p.h - p.tail) / 0.12) + 16 : 0; return ((((j * W + i) * TURNS + h) * 5 + Math.sign(lev) * Math.ceil(Math.abs(lev) / 2) + 2) * 2 + d) * 32 + t; };
  const lock = (v.steer * Math.PI) / 180;
  const known = (k: number, t: number, r: number) => { const was = seen.get(k); return was !== undefined && Math.floor(was / 1000) <= t && was % 1000 <= r + 2; };
  for (const p of from) if (ok(p, false)) add(p, -1, Math.round((p.steer / lock) * LEVELS), 0, 0, 0, 0);
  /** The same drive with less steering, where it stays within every limit. */
  const steady = (d: Drive, dirs: number[], askew = false): Drive => {
    let best = eased(d, dirs, askew);
    // A reverse that has shrunk to a short one goes, where the drive works without it: a driver would not make it.
    for (let again = !!best; best && again; ) {
      again = false;
      const w: { drive: Drive; dirs: number[] } = best, ends = w.dirs.flatMap((x, i) => (x < 0 && w.dirs[i + 1] !== -1 ? [i + 1] : [])), cuts = ends.map((e, k) => ({ e, from: w.dirs.lastIndexOf(1, e - 1) + 1, l: w.drive.reverses[k]! })).filter((c) => c.l < NEEDLESS && c.from > 0 && c.e < w.dirs.length).sort((x, y) => x.l - y.l);
      for (const c of cuts) {
        const less = eased({ poses: [...w.drive.poses.slice(0, c.from + 1), ...w.drive.poses.slice(c.e + 1)], reverses: [] }, w.dirs.filter((_, i) => i < c.from || i >= c.e), askew);
        if (less) { best = less; again = true; break; }
      }
    }
    return best ? best.drive : d;
  };
  const eased = (d: Drive, dirs: number[], askew: boolean): { drive: Drive; dirs: number[] } | null => {
    const last = d.poses.at(-1)!, gate = goal.kind === 'out' && !lim.over ? f.site.gates.reduce((a, b) => (Math.hypot(a.at.x - last.x, a.at.y - last.y) < Math.hypot(b.at.x - last.x, b.at.y - last.y) ? a : b)) : null;
    // It stops square to its place and in the middle of it, with the wheels straight, where that can be done.
    const line = goal.kind === 'face' ? { at: goal.at, h: Math.atan2(goal.heading.y, goal.heading.x) } : goal.kind === 'space' ? alongSpace(goal.space, last.h) : null;
    const off = line ? (last.x - line.at.x) * -Math.sin(line.h) + (last.y - line.at.y) * Math.cos(line.h) : 0;
    const square = gate ? { ...last, h: Math.atan2(-gate.in.y, -gate.in.x) } : line ? { ...last, x: last.x + off * Math.sin(line.h), y: last.y - off * Math.cos(line.h), h: line.h } : null;
    const room = roomer(f, v), guards: Guard[] = prints.flatMap((q, i) => [{ pts: longer(q.wheels), room: roomAt(f, f.road), trailer: i > 0, back: false, gap }, { pts: q.body, room: roomAt(f, f.solid), trailer: i > 0, back: false, gap }, ...(lim.over ? [] : [{ pts: q.body, room: roomAt(f, f.lot), trailer: i > 0, back: true, gap: 0 }])]);
    for (const end of square && !askew ? [square, last] : [last]) {
      const w = smoothDrive(v, { poses: d.poses, dirs }, end, guards, lim.speed, { reverse: lim.reverse, straight: !lim.turning, square: end === square });
      if (!w || !(goal.kind === 'near' ? Math.hypot(tip(w.poses.at(-1)!).x - goal.at.x, tip(w.poses.at(-1)!).y - goal.at.y) <= goal.within + 0.05 : there(w.poses.at(-1)!, w.dirs.at(-1)! < 0))) continue;
      const { poses } = w;
      const reverses: number[] = [];
      let fine = true;
      for (let i = 1; i < poses.length && fine; i++) {
        const back = w.dirs[i - 1]! < 0, a = poses[i - 1]!, b = poses[i]!;
        if (back) { const l = Math.hypot(b.x - a.x, b.y - a.y); if (w.dirs[i - 2]! < 0) reverses[reverses.length - 1]! += l; else reverses.push(l); }
        const r = room(b);
        // With no room asked for, nothing may touch: the same test as the search.
        fine = (gap !== 0 || ok(b, back)) && r.wheels > gap - 0.03 && r.body > gap - 0.03 && (!back || !!lim.over || r.lot > -0.01) && fold(v, b) <= (v.trailer?.fold ?? 90) && !(back && !lim.turning && Math.abs(b.steer) > 0.03);
      }
      if (fine && reverses.every((r) => r <= lim.reverse + 1e-6)) return { drive: { poses, reverses }, dirs: w.dirs };
    }
    return null;
  };
  let near = -1, best = Infinity, tried = 0;
  const search = (most: number): { raw: Drive; dirs: number[] } | null => { while (heap.length) {
    const n = heap[0]!, last = heap.pop()!; if (heap.length) { heap[0] = last; down(); }
    const p = pose[n]!, k = key(p, level[n]!, dir[n]!);
    // A place is tried again only with fewer reverses used, or with more left of the one being made.
    if (known(k, times[n]!, run[n]!)) continue;
    { const was = seen.get(k); seen.set(k, was === undefined ? times[n]! * 1000 + run[n]! : Math.min(Math.floor(was / 1000), times[n]!) * 1000 + Math.min(was % 1000, run[n]!)); }
    const h = lead(p); if (h < best) { best = h; near = n; }
    if (parent[n]! >= 0 && there(p, dir[n] === 1)) {
      const list: number[] = []; for (let c = n; c >= 0; c = parent[c]!) list.push(c); list.reverse();
      const reverses: number[] = [], out: Pose[] = [pose[list[0]!]!];
      for (let i = 1; i < list.length; i++) { const a = list[i]!; let q = pose[list[i - 1]!]!; for (let s = 0; s < 4; s++) { q = move(v, q, ((dir[a] ? -1 : 1) * MOVE) / 4, (level[a]! / LEVELS) * lock, lim.speed); out.push(q); } out[out.length - 1] = pose[a]!; if (dir[a]) { if (dir[list[i - 1]!] && i > 1) reverses[reverses.length - 1]! += MOVE; else reverses.push(MOVE); } }
      const dirs = list.slice(1).flatMap((a) => Array.from({ length: 4 }, () => (dir[a] ? -1 : 1))), raw = { poses: out, reverses };
      return { raw, dirs };
    }
    if (++tried > most) return null;
    for (const d of [0, 1]) {
      const change = d !== dir[n] && parent[n]! >= 0, r = d ? (change || !dir[n] ? MOVE : run[n]! + MOVE) : 0, t = times[n]! + (d && !dir[n] ? 1 : 0);
      if (d && (r > lim.reverse + 1e-6 || t > lim.times)) continue;
      for (const s of [0, 1, -1]) {
        const lev = level[n]! + s; if (Math.abs(lev) > LEVELS || (d && !lim.turning && (lev || Math.abs(p.steer) > 0.02))) continue;
        let q = p, fine = true;
        // Checked twice a metre along the way, at the size the drawing is made from.
        for (let i = 0; i < SUB && fine; i++) { for (let j = 0; j < 4 / SUB; j++) q = move(v, q, ((d ? -1 : 1) * MOVE) / 4, (lev / LEVELS) * lock, lim.speed); fine = ok(q, d === 1) && fold(v, q) <= (v.trailer?.fold ?? 90); }
        if (!fine || known(key(q, lev, d), t, r)) continue;
        add(q, n, lev, d, cost[n]! + MOVE * (d ? COST.back : 1) + (change ? COST.change : 0) + Math.abs(s) * COST.steer + Math.abs(lev) * COST.hold, r, t);
      }
    }
  }
  return null; };
  const cap = lim.moves ?? MOST, first = search(cap);
  if (!first) return { last: near >= 0 ? pose[near]! : null, limit: tried > cap };
  const done = steady(first.raw, first.dirs);
  if (goal.kind !== 'space') return done;
  return { ...done, others: function* () {
    yield steady(first.raw, first.dirs, true);
    const been = [first.raw.poses.at(-1)!], until = tried + FURTHER;
    while (been.length < STOPS) {
      const more = search(until); if (!more) return;
      const p = more.raw.poses.at(-1)!;
      if (been.some((q) => Math.hypot(p.x - q.x, p.y - q.y) < 0.7 && Math.cos(p.h - q.h) > 0.9985)) continue;
      been.push(p); yield steady(more.raw, more.dirs); yield steady(more.raw, more.dirs, true);
    }
  } };
}
/** The middle of a space and the way along it nearest a heading. */
function alongSpace(space: Polygon, h: number): { at: Pt; h: number } {
  const o = space.outer, long = o.map((a, i) => { const b = o[(i + 1) % o.length]!; return { l: Math.hypot(b.x - a.x, b.y - a.y), h: Math.atan2(b.y - a.y, b.x - a.x) }; }).reduce((a, b) => (b.l > a.l ? b : a)).h;
  return { at: pt(o.reduce((s, p) => s + p.x, 0) / o.length, o.reduce((s, p) => s + p.y, 0) / o.length), h: Math.cos(long - h) < 0 ? long + Math.PI : long };
}
/** Whether every corner of a vehicle stands inside a space, less a hand's width. */
function fieldOfSpace(space: Polygon): (rings: Pt[][]) => boolean {
  const o = space.outer, edges = o.map((a, i) => { const b = o[(i + 1) % o.length]!, l = Math.hypot(b.x - a.x, b.y - a.y) || 1; return { a, n: { x: -(b.y - a.y) / l, y: (b.x - a.x) / l } }; });
  const ccw = o.reduce((s, a, i) => { const b = o[(i + 1) % o.length]!; return s + a.x * b.y - b.x * a.y; }, 0) > 0 ? 1 : -1;
  return (rings) => rings.every((r) => r.every((q) => edges.every((e) => ccw * ((q.x - e.a.x) * e.n.x + (q.y - e.a.y) * e.n.y) > -0.25)));
}
export const drove = (d: Drive | Failed): d is Drive => 'poses' in d;
