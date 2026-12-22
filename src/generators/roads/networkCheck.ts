/**
 * Measures of the finished street network (SPEC section 14, Phase 14, streets and courts): how streets meet, how far
 * apart junctions stand, the tightest curve of each street, and how far a dead end is from a second way out.
 *
 * Report only. It holds no limits: a limit is a standard and comes from a ruleset (`road.intersection.angle.min` and
 * the others in OPTIONAL_STANDARDS). It reads the streets as drawn, after corners are rounded and ends are snapped, so
 * what a proposer meant to do and what it drew can be told apart. Pure function.
 */
import { closestOnSegment, SAME_PLACE, type Pt } from '../../geometry/index.ts';

export interface NetworkStreet { id: string; centreline: readonly Pt[]; width: number; minRadius: number | null }

/** A place where two or more streets meet. */
export interface NetworkNode {
  at: Pt;
  ids: string[];
  /** Street legs that leave the place: two for a street passing through, one for a street ending there. */
  legs: number;
  /** Smallest angle between two legs, degrees: 90 for a square T, null where fewer than three legs meet. */
  angle: number | null;
}

/** Two junctions next to each other along one street. */
export interface JunctionGap {
  street: string;
  from: Pt;
  to: Pt;
  /** Distance along the street between them, m. */
  distance: number;
  /** Side streets leave on opposite sides: a jog for anyone going across, when the distance is short. */
  opposite: boolean;
  /** The distance is under the street's own right-of-way width, so the two junctions run into each other. */
  overlapping: boolean;
}

/** A dead end, and the way back to the nearest place with a second way out. */
export interface DeadEnd {
  street: string;
  at: Pt;
  /**
   * Distance along the streets to the nearest place with two ways round, m: on a loop, or on a way between two exits.
   * Null when there is none, or when no way out of the site reaches the dead end.
   */
  length: number | null;
  /** The same to the nearest place with ways to two different exits that share no street, m. Null when there is none. */
  toTwoExits: number | null;
}

export interface NetworkReport {
  nodes: NetworkNode[];
  gaps: JunctionGap[];
  deadEnds: DeadEnd[];
  /** Streets no exit reaches, whole or in part. Empty when no exits are given. */
  unreached: string[];
  /** Length of street that is the only way to what lies beyond it, each stretch counted once, m. */
  oneWayIn: number;
  /** The tightest curve of each street that has one, m. */
  curves: { street: string; radius: number }[];
}

/** How far along a leg its direction is read (m), so a sampled curve is read past its first chord. A measuring setting. */
const LEG_READ = 5;

const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);
const lengthOf = (l: readonly Pt[]) => l.slice(1).reduce((s, p, i) => s + dist(l[i]!, p), 0);

/** Station of the point on a line nearest `p`, and how far off it is. */
function locate(line: readonly Pt[], p: Pt): { s: number; off: number } {
  let best = { s: 0, off: Infinity }, run = 0;
  for (let i = 0; i + 1 < line.length; i++) {
    const c = closestOnSegment(p, line[i]!, line[i + 1]!);
    if (c.dist < best.off) best = { s: run + dist(line[i]!, c.pt), off: c.dist };
    run += dist(line[i]!, line[i + 1]!);
  }
  return best;
}

/** Point at a station of a line, held to its ends. */
function pointAt(line: readonly Pt[], s: number): Pt {
  let run = 0;
  for (let i = 0; i + 1 < line.length; i++) {
    const a = line[i]!, b = line[i + 1]!, d = dist(a, b);
    if (s <= run + d && d > 0) { const t = Math.max(0, (s - run) / d); return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }; }
    run += d;
  }
  return line[line.length - 1]!;
}

/** Where two lines cross inside both. */
function crossings(a: readonly Pt[], b: readonly Pt[]): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i + 1 < a.length; i++) for (let j = 0; j + 1 < b.length; j++) {
    const p = a[i]!, q = b[j]!, rx = a[i + 1]!.x - p.x, ry = a[i + 1]!.y - p.y, sx = b[j + 1]!.x - q.x, sy = b[j + 1]!.y - q.y;
    const den = rx * sy - ry * sx;
    if (Math.abs(den) < 1e-12) continue;
    const t = ((q.x - p.x) * sy - (q.y - p.y) * sx) / den, u = ((q.x - p.x) * ry - (q.y - p.y) * rx) / den;
    if (t >= 0 && t <= 1 && u >= 0 && u <= 1) out.push({ x: p.x + t * rx, y: p.y + t * ry });
  }
  return out;
}

/** `exits`: where the network joins a street outside the site (access points and future connections): each is a way out. */
export function checkNetwork(streets: readonly NetworkStreet[], exits: readonly Pt[] = []): NetworkReport {
  const list = streets.filter((s) => s.centreline.length >= 2 && lengthOf(s.centreline) > SAME_PLACE);
  // Places: street ends, crossings, and exits on a street.
  const places: Pt[] = [];
  const place = (p: Pt) => {
    const k = places.findIndex((q) => dist(p, q) < SAME_PLACE);
    if (k >= 0) return k;
    places.push(p);
    return places.length - 1;
  };
  for (const s of list) { place(s.centreline[0]!); place(s.centreline[s.centreline.length - 1]!); }
  for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) for (const p of crossings(list[i]!.centreline, list[j]!.centreline)) place(p);
  const out = new Set(exits.filter((e) => list.some((s) => locate(s.centreline, e).off < 1)).map(place));

  // Each street cut at the places on it.
  const legs: { at: number; street: number; dir: Pt; key: string }[] = [];
  const edges: { a: number; b: number; length: number }[] = [];
  const stops = list.map((s, k) => {
    const total = lengthOf(s.centreline);
    const on = places.map((p, i) => ({ i, ...locate(s.centreline, p) })).filter((x) => x.off < SAME_PLACE || (out.has(x.i) && x.off < 1)).sort((a, b) => a.s - b.s);
    // A street that ends where it began holds that place twice.
    if (on.length && total - on[on.length - 1]!.s > SAME_PLACE) on.push({ i: place(s.centreline[s.centreline.length - 1]!), s: total, off: 0 });
    for (const [n, x] of on.entries()) {
      const read = (to: number): Pt => { const p = pointAt(s.centreline, x.s), q = pointAt(s.centreline, to), d = dist(p, q) || 1; return { x: (q.x - p.x) / d, y: (q.y - p.y) / d }; };
      if (n > 0) { legs.push({ at: x.i, street: k, dir: read(Math.max(on[n - 1]!.s, x.s - LEG_READ)), key: `${k}:${n - 1}` }); edges.push({ a: on[n - 1]!.i, b: x.i, length: x.s - on[n - 1]!.s }); }
      if (n + 1 < on.length) legs.push({ at: x.i, street: k, dir: read(Math.min(on[n + 1]!.s, x.s + LEG_READ)), key: `${k}:${n}` });
    }
    return on;
  });

  const deg = (u: Pt, v: Pt) => Math.abs(Math.atan2(u.x * v.y - u.y * v.x, u.x * v.x + u.y * v.y)) * (180 / Math.PI);
  const nodes: NetworkNode[] = [];
  const isJunction = new Set<number>();
  places.forEach((at, i) => {
    const here = legs.filter((l) => l.at === i);
    const ids = [...new Set(here.map((l) => list[l.street]!.id))];
    if (ids.length < 2) return;
    let angle: number | null = null;
    if (here.length >= 3) {
      isJunction.add(i);
      for (let a = 0; a < here.length; a++) for (let b = a + 1; b < here.length; b++) angle = Math.min(angle ?? 180, deg(here[a]!.dir, here[b]!.dir));
    }
    nodes.push({ at, ids, legs: here.length, angle });
  });

  // Neighbouring junctions along each street, and the side their other streets leave on.
  const gaps: JunctionGap[] = [];
  list.forEach((s, k) => {
    const on = stops[k]!.filter((x) => isJunction.has(x.i));
    const sides = (x: { i: number; s: number }) => {
      const a = pointAt(s.centreline, x.s - LEG_READ), b = pointAt(s.centreline, x.s + LEG_READ);
      return new Set(legs.filter((l) => l.at === x.i && l.street !== k).map((l) => Math.sign((b.x - a.x) * l.dir.y - (b.y - a.y) * l.dir.x)));
    };
    for (let n = 1; n < on.length; n++) {
      const p = on[n - 1]!, q = on[n]!, distance = q.s - p.s;
      if (distance <= SAME_PLACE) continue;
      const sp = sides(p), sq = sides(q);
      gaps.push({ street: s.id, from: places[p.i]!, to: places[q.i]!, distance, overlapping: distance < s.width, opposite: (sp.has(1) && sq.has(-1)) || (sp.has(-1) && sq.has(1)) });
    }
  });

  // A place has two ways out when it lies on a loop or on a way between two exits. All exits are one place outside, so
  // both are the same: it lies on an edge the network can lose without falling apart. An edge that cannot be lost is a bridge.
  const OUT = places.length, n = places.length + 1;
  const all = [...edges, ...[...out].map((i) => ({ a: i, b: OUT, length: 0 }))];
  const adj: { to: number; e: number }[][] = Array.from({ length: n }, () => []);
  all.forEach((e, i) => { adj[e.a]!.push({ to: e.b, e: i }); adj[e.b]!.push({ to: e.a, e: i }); });
  const seen = new Array<number>(n).fill(-1), low = new Array<number>(n).fill(0), bridge = new Set<number>();
  let clock = 0;
  const walk = (v: number, via: number) => {
    seen[v] = low[v] = clock++;
    for (const { to, e } of adj[v]!) {
      if (e === via) continue;
      if (seen[to]! >= 0) low[v] = Math.min(low[v]!, seen[to]!);
      else { walk(to, e); low[v] = Math.min(low[v]!, low[to]!); if (low[to]! > seen[v]!) bridge.add(e); }
    }
  };
  for (let v = 0; v < n; v++) if (seen[v]! < 0) walk(v, -1);
  // Everything joined to a set of places by the edges allowed.
  const joined = (from: readonly number[], use: (e: number) => boolean) => {
    const got = new Set(from), next = [...from];
    for (let v = next.pop(); v !== undefined; v = next.pop()) for (const { to, e } of adj[v]!) if (!got.has(to) && use(e)) { got.add(to); next.push(to); }
    return got;
  };
  // A loop nothing outside reaches gives nobody a way out, so only streets an exit reaches count.
  const reached = out.size ? joined([OUT], () => true) : new Set(places.keys());
  /** Distance along the streets from the nearest of these places to every other, not by way of the outside. */
  const from = (start: Iterable<number>): number[] => {
    const way = new Array<number>(n).fill(Infinity), todo = [...start];
    for (const v of todo) way[v] = 0;
    while (todo.length) {
      const v = todo.splice(todo.reduce((m, x, i) => (way[x]! < way[todo[m]!]! ? i : m), 0), 1)[0]!;
      if (v === OUT) continue;
      for (const { to, e } of adj[v]!) { const d = way[v]! + all[e]!.length; if (to !== OUT && d < way[to]! - 1e-9) { way[to] = d; todo.push(to); } }
    }
    return way;
  };
  const safe = new Set<number>();
  all.forEach((e, i) => { if (!bridge.has(i)) for (const v of [e.a, e.b]) if (v !== OUT && reached.has(v)) safe.add(v); });
  const way = from(safe), two = from([...joined([OUT], (e) => !bridge.has(e))].filter((v) => v !== OUT));
  const known = (d: number) => (Number.isFinite(d) ? d : null);
  const deadEnds: DeadEnd[] = [];
  places.forEach((at, i) => {
    const here = legs.filter((l) => l.at === i);
    if (here.length === 1 && !out.has(i)) deadEnds.push({ street: list[here[0]!.street]!.id, at, length: known(way[i]!), toTwoExits: known(two[i]!) });
  });

  const unreached = list.filter((_, k) => stops[k]!.some((x) => !reached.has(x.i))).map((s) => s.id);
  const oneWayIn = edges.reduce((s, e, i) => s + (bridge.has(i) ? e.length : 0), 0);
  return { nodes, gaps, deadEnds, unreached, oneWayIn, curves: list.flatMap((s) => (s.minRadius === null ? [] : [{ street: s.id, radius: s.minRadius }])) };
}
