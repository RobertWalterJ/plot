/**
 * Main streets from the access points (SPEC 4.4, 6.3). Before any crescent or court is placed, the streets that carry
 * traffic between the user's access points are laid out as routes:
 *
 * - every route enters square to the boundary and runs straight for a throat before it turns or meets a street;
 * - two points are joined by one continuous street: straight across, round one bend, or by two bends (a U for two
 *   points on one side);
 * - a single point gets a short stem into a loop, so homes past the stem have two ways round;
 * - every further point gets a street that meets the main street square, apart from other junctions.
 *
 * Several options are returned, best first by how well the land each side suits rows of lots; the caller lays each out
 * in full and compares them. Nothing here is a planning standard: spacing is the caller's design spacing. Pure functions.
 */
import { bounds, closestOnSegment, lineLength, polygonArea, pt, type Polygon, type Pt } from '../geometry/index.ts';
import { filletPolyline } from '../geometry/alignment.ts';
import { distanceToRing } from '../generators/roads/ends.ts';
import { slopeCost } from './streetGrade.ts';
import { isEntry } from './boundary.ts';
import {
  add, alongLine, crossesRing, distToLine, inside, junctionsOn, LINED_UP, SEARCH, sideOf, unit,
  Layout, type AccessPoint, type CurvilinearInput, type Placed,
} from './curvilinear.ts';

/** Search settings. None is a planning standard. */
export const MAIN = {
  /** Furthest a main street or a further access street may meet another street, or the boundary, off square (radians). */
  skew: Math.PI / 9,
  /** Where along the way across the site a two-bend route may turn. */
  turns: [0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8],
  /** How far before an island a route round it is already clear of it, as shares of a row of lots and half a street. */
  roundOff: [0, 0.4, 0.8],
  /** Sharpest single turn on a route (radians): more than this doubles back. */
  maxTurn: (100 * Math.PI) / 180,
  /** Spacing of junction positions tried for a further access point (m). */
  station: 4,
  /** Spacing of the depth samples beside a route (m). */
  sample: 8,
  /** A block inside a loop may squeeze its two rows by this share of their depth: less than between other streets, as nothing else gives there. */
  blockSqueeze: 0.075,
  /** Rows of blocks a loop may enclose, nearest first. */
  loopBands: 3,
  /** Cost of turning, in square lot depths per radian. */
  bendCost: 2,
  /** Cost of an entry point that cannot be joined square, in square lot depths. */
  missed: 40,
  /** Cost of leaving a higher-class outside road off the main street, in square lot depths per step of class. */
  rank: 12,
  /** Rows of lots, with their streets, that side streets reach from a main street. Land farther off than this takes a street of its own. */
  reach: 4,
  /** Spacing of the points the land out of reach is measured at, and of the places tried for the ends of a street into it (m). */
  deepStep: 20,
  deepStation: 60,
  /** Most streets laid into land out of reach, and the least of it (in square blocks) worth one. */
  deepMost: 3,
  deepLeast: 2,
  /** Where along the way across the site a route square to the site may turn, besides beside land and places it responds to. */
  squareTurns: [1 / 3, 1 / 2, 2 / 3],
} as const;

const sub = (a: Pt, b: Pt) => pt(a.x - b.x, a.y - b.y);
const len = (v: Pt) => Math.hypot(v.x, v.y);
const dot = (a: Pt, b: Pt) => a.x * b.x + a.y * b.y;
const left = (v: Pt) => pt(-v.y, v.x);
const angle = (a: Pt, b: Pt) => Math.acos(Math.max(-1, Math.min(1, dot(a, b))));

/**
 * The outside road's place in the road hierarchy, low to high. The main street joins the higher roads first, so traffic
 * bound for them does not work its way through local streets. A class not listed (a local street type of a ruleset) is local.
 */
export const EXTERNAL_CLASSES = ['local', 'collector', 'arterial'] as const;
export type ExternalClass = (typeof EXTERNAL_CLASSES)[number];
/** The outside road class a saved name means: earlier projects kept Plot's own street classes ('major-local') or finer ones ('minor-arterial'). */
export const externalClassOf = (roadClass: string): ExternalClass => EXTERNAL_CLASSES.find((c) => roadClass.toLowerCase().endsWith(c)) ?? 'local';
export const roadRank = (roadClass: string) => EXTERNAL_CLASSES.indexOf(externalClassOf(roadClass));

/** An entry point on the boundary and the direction square into the site from it. */
export interface Entry { at: Pt; n: Pt; access: AccessPoint }

/** The entry points, snapped to the outer boundary, each with its inward normal. */
export function entriesOf(input: Pick<CurvilinearInput, 'site' | 'accessPoints'>): Entry[] {
  const ring = input.site.outer;
  return (input.accessPoints ?? []).filter(isEntry).map((access) => {
    let best = { d: Infinity, at: access.at, n: pt(0, 1) };
    ring.forEach((a, i) => {
      const b = ring[(i + 1) % ring.length]!, c = closestOnSegment(access.at, a, b);
      if (c.dist >= best.d || len(sub(b, a)) < 1e-9) return;
      const n = left(unit(sub(b, a)));
      best = { d: c.dist, at: c.pt, n: inside(ring, add(c.pt, n, 1e-3), 0) ? n : pt(-n.x, -n.y) };
    });
    return { at: best.at, n: best.n, access };
  });
}

/** The street's straight stretch at an access point: half the design junction spacing. */
export const throatOf = (input: Pick<CurvilinearInput, 'junctionSpacing' | 'collector'>) => (input.junctionSpacing ?? 2 * input.collector.width) / 2;

/** Distance along a ray to the site edge. */
function rayOut(input: CurvilinearInput, at: Pt, n: Pt): number {
  let best = Infinity;
  for (const ring of [input.site.outer, ...input.site.holes]) for (let i = 0; i < ring.length; i++) {
    const a = ring[i]!, e = sub(ring[(i + 1) % ring.length]!, a), den = n.x * e.y - n.y * e.x;
    if (Math.abs(den) < 1e-12) continue;
    const t = ((a.x - at.x) * e.y - (a.y - at.y) * e.x) / den, u = ((a.x - at.x) * n.y - (a.y - at.y) * n.x) / den;
    if (t > 1e-3 && u >= 0 && u <= 1) best = Math.min(best, t);
  }
  return best;
}

/** Where two lines (point and direction) meet, as distances along each; null when near parallel. */
function meet(p: Pt, n: Pt, q: Pt, m: Pt): { s: number; t: number } | null {
  const den = n.x * m.y - n.y * m.x;
  if (Math.abs(den) < 0.17) return null;
  const e = sub(q, p);
  return { s: (e.x * m.y - e.y * m.x) / den, t: (e.x * n.y - e.y * n.x) / den };
}

/** Distance from a point to a piece of land, 0 inside it. */
const toLand = (c: Polygon, p: Pt) => (inside(c, p, 0) ? 0 : distanceToRing(p, c.outer));

/**
 * Does a route hold together: inside the site, with a row of lots (squeezed a little at most) or nothing between it and
 * the edge away from its ends on the boundary, no turn that doubles back, and no stretch folded onto another?
 */
function routeOk(input: CurvilinearInput, shape: readonly Pt[], width: number, open: readonly Pt[], throat: number, close = false): boolean {
  const room = width / 2 + input.lotDepth * (1 - SEARCH.squeeze), total = lineLength(shape);
  for (let i = 0; i + 1 < shape.length; i++) if (crossesRing(i ? shape[i]! : add(shape[0]!, unit(sub(shape[1]!, shape[0]!)), 1e-3), i + 2 < shape.length ? shape[i + 1]! : add(shape[i + 1]!, unit(sub(shape[i]!, shape[i + 1]!)), 1e-3), input.site)) return false;
  for (let s = SEARCH.sample; s < total; s += SEARCH.sample) {
    const q = alongLine(shape, s).at;
    const by = open.filter((o) => len(sub(o, q)) < Math.max(throat, 1.5 * room));
    // Close to an access point the room for lots does not count, but the street itself still keeps off the land, unless the access point is beside it.
    if (by.length) { if (input.clear?.some((c) => toLand(c, q) < width / 2 && by.every((o) => toLand(c, o) >= width / 2))) return false; continue; }
    // `close`: beside land no street may enter, the street may run along it with no lots between.
    if (!inside(input.site, q, room) && !(close && inside(input.site, q, width / 2) && !input.clear!.some((c) => toLand(c, q) < width / 2) && distanceToRing(q, input.site.outer) >= room)) return false;
  }
  return true;
}

/** How badly the land each side of a route suits rows of lots, in square metres: strips too shallow or between row counts. */
function misfit(input: CurvilinearInput, streets: readonly Placed[]): number {
  const d = input.lotDepth, w = input.local.width, max = Math.max(d, input.maxLotDepth ?? d), sq = d * (1 - SEARCH.squeeze);
  const bad = (D: number) => {
    let gap = Infinity;
    for (let k = 0; k < 8; k++) { const lo = k * (2 * sq + w) + sq, hi = k * (2 * max + w) + max; gap = Math.min(gap, D < lo ? lo - D : D > hi ? D - hi : 0); }
    return gap;
  };
  let cost = 0;
  streets.forEach((p) => {
    const total = lineLength(p.shape);
    for (let s = MAIN.sample; s < total; s += MAIN.sample) {
      const { at, dir } = alongLine(p.shape, s);
      for (const n of [left(dir), pt(dir.y, -dir.x)]) cost += bad(rayOut(input, at, n) - p.width / 2) * MAIN.sample;
    }
  });
  return cost + SEARCH.worth * d * streets.reduce((s, p) => s + lineLength(p.shape), 0);
}

/** A through street as a placed street. */
function street(input: CurvilinearInput, points: Pt[], main: boolean, id: string, parent = -1): Placed {
  const spec = main ? input.collector : input.local;
  return { line: { id, points, roadClass: spec.roadClass, corner: spec.minRadius }, shape: filletPolyline(points, spec.minRadius), width: spec.width, bulb: null, parent, side: 0 };
}

const turnsOk = (points: readonly Pt[]) => points.every((p, i) => i === 0 || i === points.length - 1 || angle(unit(sub(p, points[i - 1]!)), unit(sub(points[i + 1]!, p))) <= MAIN.maxTurn);

/** Every route between two entry points that enters square, or near it, at both. */
function routesBetween(input: CurvilinearInput, a: Entry, b: Entry): Pt[][] {
  const throat = throatOf(input), chord = unit(sub(b.at, a.at)), out: Pt[][] = [];
  if (angle(chord, a.n) <= MAIN.skew && angle(pt(-chord.x, -chord.y), b.n) <= MAIN.skew) out.push([a.at, b.at]);
  const x = meet(a.at, a.n, b.at, b.n);
  if (x && x.s >= throat && x.t >= throat) out.push([a.at, add(a.at, a.n, x.s), b.at]);
  const A = rayOut(input, a.at, a.n), B = rayOut(input, b.at, b.n);
  for (const s of MAIN.turns) for (const t of MAIN.turns) {
    if (s * A < throat || t * B < throat) continue;
    const p = add(a.at, a.n, s * A), q = add(b.at, b.n, t * B);
    if (len(sub(q, p)) < throat) continue;
    out.push([a.at, p, q, b.at]);
  }
  return [...out, ...routesRound(input, a, b)].filter(turnsOk);
}

/**
 * Routes that bend round land inside the site no street may enter (a park, a no-build area), either side of it: in
 * square from the first point, out past the island a row of lots away, and back in square to the second.
 */
function routesRound(input: CurvilinearInput, a: Entry, b: Entry): Pt[][] {
  const throat = throatOf(input), u = unit(sub(b.at, a.at)), v = left(u), room = input.collector.width / 2 + input.lotDepth, out: Pt[][] = [];
  const at = (x: number, y: number) => add(add(a.at, u, x), v, y);
  for (const hole of input.site.holes) {
    // Land no street may enter is gone round where the straight way passes too close to it as well.
    const near = !!input.clear?.length && hole.some((q) => distToLine(q, [a.at, b.at]) < room), crossed = crossesRing(a.at, b.at, hole);
    if (!crossed && !near) continue;
    const xs = hole.map((q) => dot(sub(q, a.at), u)), ys = hole.map((q) => dot(sub(q, a.at), v));
    const x0 = Math.min(...xs), x1 = Math.max(...xs);
    for (const y of [Math.max(...ys) + room, Math.min(...ys) - room]) for (const early of MAIN.roundOff) {
      const p = add(a.at, a.n, throat), q = add(b.at, b.n, throat), first = at(x0 - early * room, y), last = at(x1 + early * room, y);
      if (dot(sub(first, p), u) > 0 && dot(sub(q, last), u) > 0) out.push([a.at, p, first, last, q, b.at]);
    }
    // Too close to an entrance to get past before it: off to one side at half a right angle, as soon as the street is in.
    if (input.clear?.length) for (const y of [Math.max(...ys) + room, Math.min(...ys) - room]) {
      const p = add(a.at, a.n, throat), q = add(b.at, b.n, throat), px = dot(sub(p, a.at), u), qx = dot(sub(q, a.at), u), dy = (r: Pt) => Math.abs(y - dot(sub(r, a.at), v));
      if (qx - dy(q) > px + dy(p)) out.push([a.at, p, at(px + dy(p), y), at(qx - dy(q), y), q, b.at]);
    }
  }
  return out;
}

/**
 * Cross streets inside a loop, evenly spaced so every block between them holds two rows of lots: straight on from the
 * entrance, or across it. Each meets the loop square, and lines up with or stands the design spacing from the entrance.
 */
function rungsOf(input: CurvilinearInput, a: Entry, near: number, far: number, w1: number, w2: number): Placed[][] {
  const { lotDepth: d, local } = input, max = Math.max(d, input.maxLotDepth ?? d), t = left(a.n), out: Placed[][] = [];
  const lo = 2 * d * (1 - MAIN.blockSqueeze) + local.width, hi = 2 * max + local.width;
  const at = (x: number, y: number) => add(add(a.at, a.n, y), t, x);
  for (const along of [true, false]) {
    const from = along ? -w2 : near, span = along ? w1 + w2 : far - near;
    for (let m = Math.max(1, Math.ceil(span / hi) - 1); span / (m + 1) >= lo; m++) {
      const pitch = span / (m + 1);
      if (pitch > hi) continue;
      const places = Array.from({ length: m }, (_, i) => from + pitch * (i + 1));
      if (along && places.some((x) => Math.abs(x) > LINED_UP && Math.abs(x) < (input.junctionSpacing ?? 0))) continue;
      out.push(places.map((v) => street(input, along ? [at(v, near), at(v, far)] : [at(-w2, v), at(w1, v)], false, 'X', 1)));
      break;
    }
  }
  return out;
}

/** A single entry's stem and loop: the loop in two pieces that meet end to end on its far side. */
function loopsFrom(input: CurvilinearInput, a: Entry): Placed[][] {
  const { lotDepth: d, local } = input, max = Math.max(d, input.maxLotDepth ?? d);
  const row = local.width / 2 + d, t = left(a.n), out: Placed[][] = [];
  const deep = rayOut(input, a.at, a.n);
  for (const near of [row, row + (max - d)]) {
    if (near < throatOf(input) || near + input.lotDepth > deep) continue;
    const foot = add(a.at, a.n, near);
    for (let k = 1; k <= MAIN.loopBands + 1; k++) {
      // Each block inside may be a little shallower or deeper than two lot depths, so the loop stretches to leave one
      // row behind its far side where it can. The last option runs it back to that row whatever that leaves inside.
      const blocks = (depth: number) => near + k * (2 * depth + local.width), want = deep - row;
      const far = k <= MAIN.loopBands ? Math.min(blocks(max), Math.max(blocks(d * (1 - MAIN.blockSqueeze)), want)) : want;
      if (far - near < 2 * d * (1 - SEARCH.squeeze) + local.width || far + row > deep + 1) continue;
      const wide = (dir: Pt) => Math.min(...[near, (near + far) / 2, far].map((s) => rayOut(input, add(a.at, a.n, s), dir))) - row;
      const back = pt(-t.x, -t.y), Wt = wide(t), Wb = wide(back);
      // An entrance near a corner: the way in runs straight on as the loop's end, and the loop lies to its roomier side.
      const ends: [number, number][] = Wt >= d && Wb >= d ? [[Wt, Wb]] : Wt >= 2 * d && Wb >= d * -SEARCH.squeeze ? [[Wt, 0]] : Wb >= 2 * d && Wt >= d * -SEARCH.squeeze ? [[0, Wb]] : [];
      if (!ends.length) continue;
      const [w1, w2] = ends[0]!;
      // The two pieces meet on the far side, midway between the loop's ends.
      const middle = add(add(a.at, a.n, far), t, (w1 - w2) / 2);
      const side = (dir: Pt, W0: number) => {
        for (let W = W0; W0 === 0 || W >= d; W -= SEARCH.sample) {
          const corner = add(add(a.at, a.n, far), dir, W);
          const p = street(input, W0 === 0 ? [foot, corner, middle] : [foot, add(foot, dir, W), corner, middle], false, 'X', 0);
          if (len(sub(middle, corner)) > SEARCH.sample && routeOk(input, p.shape, local.width, [], 0)) return p;
          if (W0 === 0) return null;
        }
        return null;
      };
      const l = side(t, w1), r = side(back, w2);
      if (!l || !r) continue;
      // Where the way in runs straight on into the loop it is one street, so it keeps one width: a step in the street line
      // away from a junction would skew the lots beside it.
      const stem = street(input, [a.at, foot], w1 > 0 && w2 > 0, 'C1');
      out.push([stem, l, r]);
      for (const rungs of rungsOf(input, a, near, far, w1, w2)) out.push([stem, l, r, ...rungs]);
    }
  }
  return out;
}

/**
 * A street from a further entry point to the streets already laid: square into the site, at most two bends, meeting
 * the other street square, and lined up with or at least the design spacing from every other junction there.
 */
export function joinEntry(L: Layout, e: Entry): Placed | null {
  const { input } = L, throat = throatOf(input), spacing = input.junctionSpacing ?? 0;
  let best: { cost: number; p: Placed } | null = null;
  L.placed.forEach((par, pi) => {
    const total = lineLength(par.shape), at = junctionsOn(L, pi);
    const straight = stationOnRay(par.shape, e);
    const stations = [...(straight === null ? [] : [straight]), ...at.map((j) => stationOf(par.shape, j.at))];
    for (let s = throat; s <= total - throat; s += MAIN.station) stations.push(s);
    for (const s of stations) {
      const { at: q, dir } = alongLine(par.shape, s), toward = sub(e.at, q);
      const m = dot(left(dir), toward) >= 0 ? left(dir) : pt(dir.y, -dir.x);
      if (s < throat || s > total - throat) continue;
      const side = sideOf(par.shape, add(q, m, 1));
      let crossing = false;
      if (at.some((j) => { const g = len(sub(j.at, q)); if (g <= LINED_UP && j.side !== side) { crossing = true; return false; } return g < spacing || g <= LINED_UP; })) continue;
      const paths: Pt[][] = [];
      const c = unit(toward);
      if (angle(c, m) <= MAIN.skew && angle(pt(-c.x, -c.y), e.n) <= MAIN.skew) paths.push([e.at, q]);
      const x = meet(e.at, e.n, q, m);
      if (x && x.s >= throat && x.t >= throat) paths.push([e.at, add(e.at, e.n, x.s), q]);
      for (const f of [0.3, 0.5, 0.7]) {
        const reach = Math.max(2 * throat, dot(sub(q, e.at), e.n)), p1 = add(e.at, e.n, Math.max(throat, f * reach)), p2 = add(q, m, Math.max(throat, (1 - f) * reach));
        if (len(sub(p1, p2)) > throat) paths.push([e.at, p1, p2, q]);
      }
      for (const points of paths) {
        if (!turnsOk(points)) continue;
        const p = street(input, points, false, 'T', pi);
        // A bend costs a throat of street and a crossing a full spacing: a straight T wins where it fits.
        const cost = lineLength(p.shape) + throat * (points.length - 2) + (crossing ? 2 * throat : 0);
        if (best && cost >= best.cost) continue;
        if (!routeOk(input, p.shape, p.width, [e.at, q], throat)) continue;
        if (L.placed.some((o, k) => k !== pi && p.shape.some((v) => distToLine(v, o.shape) < (o.width + p.width) / 2 + input.lotDepth && !(k !== pi && distToLine(q, o.shape) < o.width)))) continue;
        best = { cost, p };
      }
    }
  });
  return (best as { p: Placed } | null)?.p ?? null;
}

/** Every entry point not already on a street end joined square where it can be; returns how many could not. */
export function joinEntries(L: Layout, entries: readonly Entry[]): number {
  let missed = 0;
  for (const e of entries) {
    if (L.placed.some((p) => [p.shape[0]!, p.shape[p.shape.length - 1]!].some((q) => len(sub(q, e.at)) < 1))) continue;
    const p = joinEntry(L, e);
    if (p) L.push(p); else missed++;
  }
  return missed;
}

function stationOf(line: readonly Pt[], p: Pt): number {
  let best = { d: Infinity, s: 0 }, run = 0;
  for (let i = 0; i + 1 < line.length; i++) {
    const c = closestOnSegment(p, line[i]!, line[i + 1]!);
    if (c.dist < best.d) best = { d: c.dist, s: run + len(sub(c.pt, line[i]!)) };
    run += len(sub(line[i + 1]!, line[i]!));
  }
  return best.s;
}

/** Where the straight line in from an entry point meets a street, as a station along the street. */
function stationOnRay(line: readonly Pt[], e: Entry): number | null {
  let run = 0;
  for (let i = 0; i + 1 < line.length; i++) {
    const a = line[i]!, v = sub(line[i + 1]!, a), l = len(v), den = e.n.x * v.y - e.n.y * v.x;
    if (Math.abs(den) > 1e-9) {
      const w = sub(a, e.at), t = (w.x * v.y - w.y * v.x) / den, u = (w.x * e.n.y - w.y * e.n.x) / den;
      if (t > 0 && u >= 0 && u <= 1) return run + u * l;
    }
    run += l;
  }
  return null;
}

/** Turning on the way costs like street length: a main street reads as one street, and lots inside a bend are irregular. */
function bends(shape: readonly Pt[]): number {
  let t = 0;
  for (let i = 1; i + 1 < shape.length; i++) t += angle(unit(sub(shape[i]!, shape[i - 1]!)), unit(sub(shape[i + 1]!, shape[i]!)));
  return t;
}

/**
 * Main street options for the site's access points, best first, each with every further entry point it can join square
 * already joined. The whole set is judged together, so the pair of points the main street joins is the pair that leaves
 * the best network, not the shortest street.
 */
export function mainStreets(input: CurvilinearInput, count: number): Placed[][] {
  const all = entriesOf(input);
  const full = all.filter((e) => e.access.movement === 'full');
  const ends = full.length ? full : all;
  if (!ends.length) return [];
  const throat = throatOf(input), d = input.lotDepth;
  const same = (a: readonly Placed[], b: readonly Placed[]) => a.length === b.length && a.every((s, i) => b[i]!.shape.every((q) => distToLine(q, s.shape) < d));
  const pick = <T extends { cost: number; streets: Placed[] }>(list: T[], n: number): T[] => {
    const out: T[] = [];
    // Near copies of a better option add nothing: options stand a lot depth apart somewhere.
    for (const o of list.sort((x, y) => x.cost - y.cost)) { if (out.length === n) break; if (!out.some((p) => same(p.streets, o.streets))) out.push(o); }
    return out;
  };
  const costOf = (streets: Placed[]) => misfit(input, streets) + MAIN.bendCost * d * d * streets.reduce((s, p) => s + bends(p.shape), 0) + d * slopeCost(streets, input.ground);
  const groups: { cost: number; streets: Placed[] }[][] = [];
  if (ends.length === 1) groups.push(loopsFrom(input, ends[0]!).map((streets) => ({ cost: costOf(streets), streets })));
  for (let i = 0; i < ends.length; i++) for (let j = i + 1; j < ends.length; j++) {
    const a = ends[i]!, b = ends[j]!, group: { cost: number; streets: Placed[] }[] = [];
    // Room for a row of lots between the street and kept land first; right beside it only where nothing else gets by.
    for (const close of input.clear?.length ? [false, true] : [false]) if (!group.length) for (const points of routesBetween(input, a, b)) {
      const p = street(input, points, true, 'C1');
      if (routeOk(input, p.shape, p.width, [a.at, b.at], throat, close)) group.push({ cost: costOf([p]), streets: [p] });
    }
    groups.push(pick(group, count));
  }
  const options = groups.flatMap((g) => pick(g, count)).map(({ streets }) => {
    const L = new Layout(input);
    for (const p of streets) L.push(p);
    const missed = joinEntries(L, all);
    // A point left for the binding step to connect any way it can is the worst outcome.
    return { cost: costOf(L.placed) + (missed * MAIN.missed + classShort(streets[0]!.shape, all) * MAIN.rank) * d * d, streets: [...L.placed] };
  });
  return pick(options, count).map((o) => o.streets);
}

/**
 * Main streets that respond to the site and not only to the line between two ways in: every leg runs square to the
 * edges the ways in stand on, so the land between the street and those edges stays even. They turn part way across, a
 * row of lots clear of land in the way, or beside a place the person marked. Extra options beside mainStreets, which
 * joins the ways in as directly as it can.
 */
export function squareMains(input: CurvilinearInput, count: number, places: readonly Pt[] = []): Placed[][] {
  const all = entriesOf(input), full = all.filter((e) => e.access.movement === 'full'), ends = full.length ? full : all, throat = throatOf(input), d = input.lotDepth, room = input.collector.width / 2 + d;
  const found: { cost: number; streets: Placed[] }[] = [];
  for (const a of ends) for (const b of ends) {
    if (a === b) continue;
    const n = a.n, m = left(n), to = sub(b.at, a.at), x1 = dot(to, m), y1 = dot(to, n), deep = rayOut(input, a.at, n);
    const stops = (axis: Pt, span: number) => [...MAIN.squareTurns.map((t) => t * span), ...input.site.holes.flatMap((h) => { const v = h.map((q) => dot(sub(q, a.at), axis)); return [Math.min(...v) - room, Math.max(...v) + room]; }), ...places.flatMap((q) => { const v = dot(sub(q, a.at), axis); return [v - room, v + room]; })];
    const at = (x: number, y: number) => add(add(a.at, n, y), m, x), facing = Math.abs(dot(b.n, n)) > Math.cos(MAIN.skew), across = Math.abs(dot(b.n, m)) > Math.cos(MAIN.skew);
    const routes: Pt[][] = [];
    for (const y of stops(n, Math.max(y1, deep))) {
      if (y < throat || y > deep - throat) continue;
      // The far way in is on a side facing this one, or on the same side: one leg across.
      if (facing) routes.push([a.at, at(0, y), at(x1, y), b.at]);
      // It is on a side square to this one: across, then on to the line it enters by.
      if (across) for (const x of stops(m, x1)) routes.push([a.at, at(0, y), at(x, y), at(x, y1), b.at]);
    }
    for (const points of routes) {
      const legs = points.slice(1).map((q, i) => len(sub(q, points[i]!)));
      if (legs.some((l) => l < throat) || !turnsOk(points)) continue;
      const p = street(input, points, true, 'C1');
      if (!routeOk(input, p.shape, p.width, [a.at, b.at], throat)) continue;
      found.push({ cost: misfit(input, [p]) + MAIN.bendCost * d * d * bends(p.shape) + d * slopeCost([p], input.ground), streets: [p] });
    }
  }
  const out: Placed[][] = [], same = (p: Placed, q: Placed) => p.shape.every((x) => distToLine(x, q.shape) < d) && q.shape.every((x) => distToLine(x, p.shape) < d);
  for (const { streets } of found.sort((x, y) => x.cost - y.cost)) {
    if (out.length === count) break;
    if (out.some((o) => same(o[0]!, streets[0]!))) continue;
    const L = new Layout(input);
    L.push(streets[0]!);
    if (joinEntries(L, all)) continue;
    out.push([...L.placed]);
  }
  return out;
}

/**
 * Through streets for land no entrance faces: where part of a site lies farther from every main street than side streets
 * reach, a street leaves a main street, runs through that land and returns to one, so its homes have two ways out.
 */
export function intoDeepLand(input: CurvilinearInput, streets: Placed[]): Placed[] {
  const d = input.lotDepth, w = input.local.width, block = (2 * d + w) ** 2, reach = MAIN.reach * d + (MAIN.reach / 2) * w, step = MAIN.deepStep;
  if (polygonArea(input.site) < reach * reach) return streets;
  const box = bounds(input.site.outer), land: Pt[] = [];
  for (let x = box.minX + step / 2; x < box.maxX; x += step) for (let y = box.minY + step / 2; y < box.maxY; y += step) { const p = pt(x, y); if (inside(input.site, p, d / 2)) land.push(p); }
  const L = new Layout(input), throat = throatOf(input), spacing = Math.max(input.junctionSpacing ?? 0, L.gap), apart = 2 * d * (1 - SEARCH.squeeze) + w;
  for (const p of streets) L.push(p);
  for (let k = 0; k < MAIN.deepMost; k++) {
    const far = land.filter((p) => L.placed.every((s) => distToLine(p, s.shape) > reach));
    if (far.length * step * step < MAIN.deepLeast * block) break;
    // Places a street can leave a main street from, square to it on the side the land lies.
    const ends: (Entry & { pi: number })[] = [], near = (p: Pt) => Math.min(...far.map((q) => len(sub(p, q))));
    L.placed.forEach((par, pi) => {
      const total = lineLength(par.shape), had = junctionsOn(L, pi);
      for (let s = Math.max(throat, d + par.width / 2); s <= total - throat; s += MAIN.deepStation) {
        const { at, dir } = alongLine(par.shape, s);
        if (had.some((j) => len(sub(j.at, at)) < spacing)) continue;
        for (const n of [left(dir), pt(dir.y, -dir.x)]) if (near(add(at, n, reach)) < near(add(at, n, -reach))) ends.push({ at, n, access: input.accessPoints![0]!, pi });
      }
    });
    let best: { net: number; p: Placed } | null = null;
    for (let i = 0; i < ends.length; i++) for (let j = i + 1; j < ends.length; j++) {
      const a = ends[i]!, b = ends[j]!;
      if (len(sub(a.at, b.at)) < Math.max(spacing, apart)) continue;
      for (const points of routesBetween(input, a, b)) {
        const p = street(input, points, false, 'T', a.pi), total = lineLength(p.shape);
        const net = far.filter((q) => distToLine(q, p.shape) <= reach).length * step * step - SEARCH.worth * d * total - MAIN.bendCost * d * d * bends(p.shape);
        if (net <= (best?.net ?? 0) || !routeOk(input, p.shape, p.width, [a.at, b.at], throat)) continue;
        // Clear of the other streets by two rows of lots, but for where it leaves them.
        const clear = (at: Pt, s: number) => L.placed.every((o, k) => { const off = distToLine(at, o.shape); return off >= apart - w + (w + o.width) / 2 || (k === a.pi && off >= s * 0.9) || (k === b.pi && off >= (total - s) * 0.9); });
        let ok = true;
        for (let s = MAIN.sample; s < total && ok; s += MAIN.sample) ok = clear(alongLine(p.shape, s).at, s);
        if (ok) best = { net, p };
      }
    }
    if (!best) break;
    L.push(best.p);
  }
  return [...L.placed];
}

/**
 * How far a main street falls short of joining the two highest classes of outside road the site can use (0 when it
 * does): the busier roads belong on the main street, so their traffic stays off the side streets.
 */
export function classShort(shape: readonly Pt[], entries: readonly Entry[]): number {
  const full = entries.filter((e) => e.access.movement === 'full'), rank = (e: Entry) => roadRank(e.access.externalClass);
  const use = full.length ? full : entries, top = use.map(rank).sort((a, b) => b - a);
  if (use.length < 2) return 0;
  const got = use.filter((e) => [shape[0]!, shape[shape.length - 1]!].some((q) => len(sub(q, e.at)) < 1)).reduce((s, e) => s + rank(e), 0);
  return Math.max(0, top[0]! + top[1]! - got);
}

/** Is a street end square to the site boundary, within the skew a main street allows? Used to screen other proposals. */
export function entersSquare(shape: readonly Pt[], entries: readonly Entry[]): boolean {
  const n = shape.length;
  if (n < 2) return false;
  return ([[shape[0]!, alongLine(shape, MAIN.sample).at], [shape[n - 1]!, alongLine(shape, lineLength(shape) - MAIN.sample).at]] as const).every(([end, next]) => {
    const e = entries.find((x) => len(sub(x.at, end)) < 1);
    return !e || angle(unit(sub(next, end)), e.n) <= MAIN.skew + 1e-6;
  });
}
