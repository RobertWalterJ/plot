/**
 * Can a collection truck get in, reach every stop and leave going forward? (SPEC Phase 17)
 *
 * A truck of a given length and width is driven over the pavement a block draws: straight ahead, round curves of the
 * given radius, and straight back no farther than allowed. It never turns while reversing and never reverses onto the
 * street. One such reverse is allowed on a trip, besides the turn in the head of a T. Every move is checked against the
 * pavement, so a corner too tight for the truck stops it.
 *
 * Driven backwards, a trip out is a trip in with the truck facing the other way. So one search from the street finds
 * both: a place is served where the truck gets there facing one way and could also get there facing the other.
 *
 * The turn off the street is not tested: curbs in the right-of-way are the municipality's. Pure functions.
 */
import { polygon, pt, union, type Polygon, type Pt } from '../geometry/index.ts';

export interface TruckSize { length: number; width: number; /** Of the curve its middle follows (m). */ radius: number; /** Longest straight reverse (m). */ reverse: number }
export interface TruckQuery {
  /** Pavement kept clear for the truck: no parking spaces, no driveways of homes. */
  pavement: readonly Polygon[];
  /** Where the pavement meets a street, and the direction into the block. */
  gates: readonly { at: Pt; in: Pt }[];
  truck: TruckSize;
  /** The direction most of the pavement runs. */
  axis: Pt;
  /** Bins to be lifted: the face the truck drives up to, and its heading there. */
  bins?: readonly { at: Pt; heading: Pt }[];
  /** Places bins are carried from, and how far. */
  spots?: readonly Pt[];
  reach?: number;
  /** The heads of T turnarounds: the middle of each, the way it runs, and its length. The truck may back the length of the head. */
  turns?: readonly { at: Pt; along: Pt; head: number }[];
  /** Give every place the vehicle can be driven to, with the way in to each. For a route that need not lead out again. */
  places?: boolean;
}
export interface TruckTrip {
  bins: boolean[];
  spots: boolean[];
  /** The truck gets in at all. */
  enters: boolean;
  /** One trip to the farthest place served: in, round and out, and the ground the truck covers. */
  route: Pt[];
  swept: Polygon[];
  /** One place for each metre of the ground, where asked for. */
  places?: { at: Pt; trip: () => Pt[] }[];
}

/** Search settings, not standards: grid of the pavement and of positions (m), headings in a full turn, and how far a truck beside a stop may be from it (m). */
const CELL = 0.25, STEP = 1, BIN = 0.5, TURNS = 48, OFF = 1.5;
/** Room to spare at a corner (m), so a truck a little off its line still clears the curb. */
const SLACK = 0.75;
/** Depth and half width of street in front of a gate that the truck may use (m). */
const OUTSIDE = 16, HALF = 9;

export function truckTrip(q: TruckQuery): TruckTrip {
  const { truck: t, axis } = q, bins = q.bins ?? [], spots = q.spots ?? [], none = { bins: bins.map(() => false), spots: spots.map(() => false), enters: false, route: [], swept: [] };
  if (!q.pavement.length || !q.gates.length) return none;
  const o = q.gates[0]!.at, local = (p: Pt) => pt((p.x - o.x) * axis.x + (p.y - o.y) * axis.y, -(p.x - o.x) * axis.y + (p.y - o.y) * axis.x), world = (x: number, y: number) => pt(o.x + axis.x * x - axis.y * y, o.y + axis.y * x + axis.x * y);
  const turnOf = (d: Pt) => { const x = d.x * axis.x + d.y * axis.y, y = -d.x * axis.y + d.y * axis.x; return ((Math.round((Math.atan2(y, x) / (2 * Math.PI)) * TURNS) % TURNS) + TURNS) % TURNS; };
  const cos = Array.from({ length: TURNS }, (_, h) => Math.cos((h / TURNS) * 2 * Math.PI)), sin = Array.from({ length: TURNS }, (_, h) => Math.sin((h / TURNS) * 2 * Math.PI));

  // The pavement, and the street in front of each gate, as a grid.
  const aprons = q.gates.map(({ at, in: d }) => { const a = local(at), c = pt(d.x * axis.x + d.y * axis.y, -d.x * axis.y + d.y * axis.x), n = pt(-c.y, c.x), k = (u: number, v: number) => pt(a.x + c.x * u + n.x * v, a.y + c.y * u + n.y * v); return [k(CELL, -HALF), k(CELL, HALF), k(-OUTSIDE, HALF), k(-OUTSIDE, -HALF)]; });
  const rings = [...q.pavement.map((p) => [p.outer, ...p.holes].map((r) => r.map(local))), ...aprons.map((r) => [r])];
  const every = rings.flatMap((r) => r[0]!), x0 = Math.min(...every.map((p) => p.x)) - 1, y0 = Math.min(...every.map((p) => p.y)) - 1;
  const nx = Math.ceil((Math.max(...every.map((p) => p.x)) + 1 - x0) / CELL), ny = Math.ceil((Math.max(...every.map((p) => p.y)) + 1 - y0) / CELL), free = new Uint8Array(nx * ny);
  for (const ring of rings) for (let j = 0; j < ny; j++) {
    const y = y0 + (j + 0.5) * CELL, xs: number[] = [];
    for (const r of ring) for (let i = 0; i < r.length; i++) { const a = r[i]!, b = r[(i + 1) % r.length]!; if (a.y > y !== b.y > y) xs.push(a.x + ((y - a.y) / (b.y - a.y)) * (b.x - a.x)); }
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) free.fill(1, j * nx + Math.max(0, Math.ceil((xs[k]! - x0) / CELL - 0.5)), j * nx + Math.max(0, Math.floor((xs[k + 1]! - x0) / CELL - 0.5) + 1));
  }

  // The truck's outline, turned to each heading. Points stand a metre apart or less, half a cell inside.
  const L = t.length / 2 - CELL / 2, W = t.width / 2 - CELL / 2, along = Math.ceil(2 * L), wide = Math.ceil(2 * W), edge: Pt[] = [];
  for (let i = 0; i <= along; i++) { const x = -L + (2 * L * i) / along; edge.push(pt(x, -W), pt(x, W)); }
  for (let i = 1; i < wide; i++) { const y = -W + (2 * W * i) / wide; edge.push(pt(L, y), pt(-L, y)); }
  const outline = cos.map((c, h) => Float64Array.from(edge.flatMap((p) => [(p.x * c - p.y * sin[h]!) / CELL, (p.x * sin[h]! + p.y * c) / CELL])));
  const fits = (x: number, y: number, h: number) => {
    const a = outline[h]!, u = (x - x0) / CELL, v = (y - y0) / CELL;
    for (let k = 0; k < a.length; k += 2) { const i = Math.floor(u + a[k]!), j = Math.floor(v + a[k + 1]!); if (i < 0 || j < 0 || i >= nx || j >= ny || !free[j * nx + i]) return false; }
    return true;
  };

  // Every position the truck can be driven to from the street. `came` is 1 with no reverse on the way, 2 with one.
  const mx = Math.ceil((nx * CELL) / BIN), my = Math.ceil((ny * CELL) / BIN), came = new Uint8Array(mx * my * TURNS), from = new Int32Array(came.length).fill(-1), px = new Float32Array(came.length), py = new Float32Array(came.length);
  const key = (x: number, y: number, h: number) => (Math.floor((y - y0) / BIN) * mx + Math.floor((x - x0) / BIN)) * TURNS + h;
  const queue: number[] = [];
  const reach = (x: number, y: number, h: number, parent: number, how: 1 | 2) => {
    const k = key(x, y, h);
    if (came[k]) return;
    from[k] = parent; px[k] = x; py[k] = y; came[k] = how; queue.push(k);
  };
  const turn = (2 * Math.PI) / TURNS, chord = 2 * t.radius * Math.sin(turn / 2), quarter = TURNS / 4, back = Math.floor(t.reverse / STEP + 1e-6), heads = (q.turns ?? []).map((s) => ({ at: local(s.at), u: pt(s.along.x * axis.x + s.along.y * axis.y, -s.along.x * axis.y + s.along.y * axis.x), h: turnOf(s.along) % (TURNS / 2), long: s.head }));
  for (const g of q.gates) { const a = local(g.at), h = turnOf(g.in); for (let s = -1; s <= 1; s += 0.5) { const x = a.x - cos[h]! * (t.length / 2 + 1) - sin[h]! * s, y = a.y - sin[h]! * (t.length / 2 + 1) + cos[h]! * s; if (fits(x, y, h)) reach(x, y, h, -1, 1); } }
  const inside = (x: number, y: number) => q.gates.every((g) => { const a = local(g.at), d = pt(g.in.x * axis.x + g.in.y * axis.y, -g.in.x * axis.y + g.in.y * axis.x), u = (x - a.x) * d.x + (y - a.y) * d.y, v = -(x - a.x) * d.y + (y - a.y) * d.x; return Math.abs(v) > HALF || u >= t.length / 2 || u < -OUTSIDE; });
  /** Straight back from a position, along the pavement, and never out over the lot line. */
  const reverse = (k: number, most: number, how: 1 | 2) => { const h = k % TURNS; for (let b = 1; b <= most; b++) { const u = px[k]! - cos[h]! * b * STEP, v = py[k]! - sin[h]! * b * STEP; if (!fits(u, v, h) || !inside(u, v)) return; reach(u, v, h, k, how); } };
  let n = 0;
  const drive = (how: 1 | 2) => {
    for (; n < queue.length; n++) {
      const k = queue[n]!, h = k % TURNS, x = px[k]!, y = py[k]!, ax = x + cos[h]! * STEP, ay = y + sin[h]! * STEP;
      if (fits(ax, ay, h)) reach(ax, ay, h, k, how);
      for (const s of [1, -1]) {
        const a = ((h + s / 2) / TURNS) * 2 * Math.PI, g = (h + s + TURNS) % TURNS, u = x + Math.cos(a) * chord, v = y + Math.sin(a) * chord;
        if (fits(u, v, g)) reach(u, v, g, k, how);
      }
      for (const s of heads) if (h % (TURNS / 2) === s.h) { const u = (x - s.at.x) * s.u.x + (y - s.at.y) * s.u.y, v = (y - s.at.y) * s.u.x - (x - s.at.x) * s.u.y; if (Math.abs(v) < OFF && Math.abs(u) < s.long / 2) reverse(k, Math.floor(s.long / STEP), how); }
    }
  };
  drive(1);
  for (const k of queue.slice()) if ((k % TURNS) % quarter === 0) reverse(k, back, 2);
  drive(2);

  const trip = (k: number) => { const list: number[] = []; for (let c = k; c >= 0 && list.length < 5000; c = from[c]!) list.push(c); return list.reverse(); };
  if (q.places) {
    const seen = new Set<string>(), places: NonNullable<TruckTrip['places']> = [];
    // The search is breadth first, so the first way to a place is the shortest.
    for (const k of queue) { const x = px[k]!, y = py[k]!, id = `${Math.round(x)},${Math.round(y)}`; if (seen.has(id) || !inside(x, y)) continue; seen.add(id); places.push({ at: world(x, y), trip: () => eased(trip(k).map((j) => world(px[j]!, py[j]!))) }); }
    return { ...none, enters: places.length > 0, places };
  }

  const half = TURNS / 2;
  /** The same place facing the other way, where the truck can be driven to it: its way out. */
  const out = (k: number) => {
    const g = ((k % TURNS) + half) % TURNS, c = (k - (k % TURNS)) / TURNS, i = c % mx, j = (c - i) / mx;
    for (const [di, dj] of NEAR) { const u = i + di, v = j + dj; if (u < 0 || v < 0 || u >= mx || v >= my) continue; const m = (v * mx + u) * TURNS + g; if (came[m] && (came[k] === 1 || came[m] === 1)) return m; }
    return -1;
  };
  const good: { k: number; m: number }[] = [];
  let enters = false;
  for (const k of new Set(queue)) { if (!enters && inside(px[k]!, py[k]!)) enters = true; const m = out(k); if (m >= 0) good.push({ k, m }); }

  /** The best place to stand for each stop. */
  const at: ({ k: number; m: number } | null)[] = [
    ...bins.map((b) => { const p = local(b.at), h = turnOf(b.heading), x = p.x - cos[h]! * (t.length / 2), y = p.y - sin[h]! * (t.length / 2); return good.find((s) => s.k % TURNS === h && Math.hypot(px[s.k]! - x, py[s.k]! - y) < OFF) ?? null; }),
    ...spots.map((s) => {
      const p = local(s);
      return good.find(({ k }) => { const h = k % TURNS, dx = p.x - px[k]!, dy = p.y - py[k]!, u = Math.abs(dx * cos[h]! + dy * sin[h]!) - t.length / 2, v = Math.abs(dy * cos[h]! - dx * sin[h]!) - t.width / 2; return Math.hypot(Math.max(0, u), Math.max(0, v)) <= (q.reach ?? 0) + 1e-6; }) ?? null;
    }),
  ];
  // The trip drawn is the one to the bins, or else to the stop farthest in.
  const served = at.filter((s): s is { k: number; m: number } => !!s), show = bins.length && at[0] ? at[0] : served.map((s) => ({ s, n: trip(s.k).length + trip(s.m).length })).sort((a, b) => b.n - a.n)[0]?.s ?? null;
  const route: Pt[] = [], shapes: Polygon[] = [];
  if (show) {
    // A reverse is one move of the search: its path is filled in between.
    const poses = [...trip(show.k), ...trip(show.m).reverse()].map((k) => ({ x: px[k]!, y: py[k]!, h: k % TURNS }));
    poses.forEach((p, i) => {
      const n = poses[i + 1], steps = n ? Math.max(1, Math.round(Math.hypot(n.x - p.x, n.y - p.y) / 2)) : 1;
      route.push(world(p.x, p.y));
      for (let s = 0; s < steps; s++) { const x = n ? p.x + ((n.x - p.x) * s) / steps : p.x, y = n ? p.y + ((n.y - p.y) * s) / steps : p.y, c = cos[p.h]!, d = sin[p.h]!, a = t.length / 2, b = t.width / 2; shapes.push(polygon([[a, b], [-a, b], [-a, -b], [a, -b]].map(([u, v]) => world(x + u! * c - v! * d, y + u! * d + v! * c)))); }
    });
  }
  return { bins: at.slice(0, bins.length).map(Boolean), spots: at.slice(bins.length).map(Boolean), enters, route: eased(route), swept: shapes.length ? union(shapes) : [] };
}
const NEAR = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]] as const;

/**
 * How far to round the corner between two lanes that meet square, so the truck's own curve fits (m): the radius of a curb
 * from each side of the corner. The truck starts and ends the curve against the far curb of each lane.
 */
export function cornerRadius(t: TruckSize, laneA: number, laneB = laneA, slack = SLACK): number {
  const outer = Math.hypot(t.radius + t.width / 2, t.length / 2), inner = t.radius - t.width / 2, a = outer + slack - laneA, b = outer + slack - laneB;
  if (a <= slack || b <= slack) return 0;
  // Pavement is needed from where the inside of the truck's path leaves each lane; a curb of radius r clears the corner by r(sqrt 2 - 1).
  const deep = Math.hypot(a, b) - inner;
  return deep <= 0 ? 0 : deep / (Math.SQRT2 - 1);
}

/** The route as a line to draw: the search moves on a grid, so small wobbles are averaged out. Ends, jumps and the points where the truck reverses stay. */
function eased(route: readonly Pt[]): Pt[] {
  const fixed = route.map((p, i) => {
    const a = route[i - 1], b = route[i + 1];
    if (!a || !b) return true;
    const u = { x: p.x - a.x, y: p.y - a.y }, v = { x: b.x - p.x, y: b.y - p.y };
    return u.x * v.x + u.y * v.y <= 0 || Math.hypot(u.x, u.y) > 3 * STEP || Math.hypot(v.x, v.y) > 3 * STEP;
  });
  return route.map((p, i) => {
    let n = 0;
    while (n < 4 && !fixed[i - n] && !fixed[i + n]) n++;
    const near = route.slice(i - n, i + n + 1);
    return n ? { x: near.reduce((s, q) => s + q.x, 0) / near.length, y: near.reduce((s, q) => s + q.y, 0) / near.length } : p;
  });
}
