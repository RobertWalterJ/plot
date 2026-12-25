/**
 * The green route (docs/proposals/neighbourhood-structure.md step 3): one connected way on foot joining the parks, the
 * pond, schools, the centre and the trail entrances at the site edge. It runs through parks and along paths where it can
 * and quiet streets where it cannot. The nearest place not yet joined is joined next. Pure functions.
 */
import { closestOnSegment, type Polygon, type Pt } from '../geometry/index.ts';
import { buildGraph, type NetLine } from './network.ts';

export interface RouteStop { id: string; label: string; /** Its land, or a point on the site edge. */ polygon?: Polygon; at?: Pt; /** Its own paths on the network, where it has them: anywhere on them will do. */ on?: readonly Pt[] }
export type RouteKind = 'path' | 'street' | 'main';
export interface GreenRoute {
  parts: { points: Pt[]; kind: RouteKind; /** The street it runs along. */ street?: string }[];
  /** Length (m) by where it runs. */
  length: Record<RouteKind, number>;
  joined: string[];
  /** Stops the network does not reach. */
  missed: string[];
}

/** How much longer a way may be to stay in parks and off main streets: metres on each count as this many. Search settings. */
const COST: Record<RouteKind, number> = { path: 0.6, street: 1, main: 1.5 };

export function greenRoute(lines: readonly NetLine[], stops: readonly RouteStop[], isMain: (id: string) => boolean): GreenRoute | null {
  if (stops.length < 2 || !lines.length) return null;
  // A short way in from every line beside a stop, so each is reached where it opens onto the network.
  const doors: { stop: number; at: Pt }[] = [], extra: NetLine[] = [];
  stops.forEach((s, k) => {
    const door = (p: Pt, most: number) => {
      let best: { at: Pt; d: number } | null = null;
      for (const l of lines) for (let i = 1; i < l.points.length; i++) { const c = closestOnSegment(p, l.points[i - 1]!, l.points[i]!); if (!best || c.dist < best.d) best = { at: c.pt, d: c.dist }; }
      if (!best || best.d > most) return;
      if (best.d > 0.05) extra.push({ id: `door-${k}-${extra.length}`, points: [p, best.at], kind: 'walkway' });
      doors.push({ stop: k, at: best.d > 0.05 ? p : best.at });
    };
    if (s.at) door(s.at, DOOR);
    if (s.on?.length) { for (const p of s.on) doors.push({ stop: k, at: p }); return; }
    for (const [i, a] of (s.polygon?.outer ?? []).entries()) { const b = s.polygon!.outer[(i + 1) % s.polygon!.outer.length]!; if (Math.hypot(b.x - a.x, b.y - a.y) >= SIDE) door({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, DOOR); }
  });
  const g = buildGraph([...lines, ...extra]), kindOf = new Map<string, RouteKind>(lines.map((l) => [l.id, l.kind === 'walkway' ? 'path' : isMain(l.id) ? 'main' : 'street']));
  const steps: { to: number; edge: number; cost: number }[][] = g.nodes.map(() => []);
  g.edges.forEach((e, i) => { const c = e.len * COST[kindOf.get(e.line) ?? 'path']; steps[e.a]!.push({ to: e.b, edge: i, cost: c }); steps[e.b]!.push({ to: e.a, edge: i, cost: c }); });
  const node = (p: Pt) => { let b = 0; g.nodes.forEach((n, i) => { if (Math.hypot(n.x - p.x, n.y - p.y) < Math.hypot(g.nodes[b]!.x - p.x, g.nodes[b]!.y - p.y)) b = i; }); return b; };
  const at = stops.map((_, k) => new Set(doors.filter((d) => d.stop === k).map((d) => node(d.at))));

  /** The cheapest way from any of these places to a stop not joined yet. */
  const reach = (from: Iterable<number>, open: ReadonlySet<number>) => {
    const cost = new Float64Array(g.nodes.length).fill(Infinity), by = new Int32Array(g.nodes.length).fill(-1), done = new Uint8Array(g.nodes.length), queue: number[] = [];
    for (const n of from) { cost[n] = 0; queue.push(n); }
    while (queue.length) {
      let q = 0;
      for (let i = 1; i < queue.length; i++) if (cost[queue[i]!]! < cost[queue[q]!]!) q = i;
      const n = queue.splice(q, 1)[0]!;
      if (done[n]) continue;
      done[n] = 1;
      const hit = [...open].find((k) => at[k]!.has(n));
      if (hit !== undefined) { const way: number[] = []; let c = n; while (by[c]! >= 0) { const e = by[c]!; way.push(e); c = g.edges[e]!.a === c ? g.edges[e]!.b : g.edges[e]!.a; } return { stop: hit, edges: way, cost: cost[n]!, ends: [n, c] }; }
      for (const s of steps[n]!) if (cost[n]! + s.cost < cost[s.to]!) { cost[s.to] = cost[n]! + s.cost; by[s.to] = s.edge; queue.push(s.to); }
    }
    return null;
  };

  const used = new Set<number>(), joined: number[] = [], open = new Set(stops.map((_, k) => k).filter((k) => at[k]!.size)), start = [...open][0];
  if (start === undefined) return null;
  open.delete(start); joined.push(start);
  // Every door of the first stop starts the search; from then on the route goes on only from itself.
  let on = new Set(at[start]);
  while (open.size) {
    const r = reach(on, open);
    if (!r) break;
    if (joined.length === 1) on = new Set();
    for (const e of r.edges) { used.add(e); on.add(g.edges[e]!.a); on.add(g.edges[e]!.b); }
    for (const n of r.ends) on.add(n);
    open.delete(r.stop); joined.push(r.stop);
  }
  const length: Record<RouteKind, number> = { path: 0, street: 0, main: 0 }, parts: GreenRoute['parts'] = [];
  for (const i of used) {
    const e = g.edges[i]!, door = e.line.startsWith('door-');
    // The last few metres to a place are drawn, and counted with the paths.
    const kind = door ? 'path' : kindOf.get(e.line)!;
    length[kind] += e.len;
    parts.push({ points: [g.nodes[e.a]!, g.nodes[e.b]!], kind, ...(kind === 'path' ? {} : { street: e.line }) });
  }
  return { parts: chained(parts), length, joined: joined.map((k) => stops[k]!.id), missed: stops.filter((_, k) => !joined.includes(k)).map((s) => s.id) };
}
/** Farthest a place on a stop's edge is from the line it opens onto, and the least side that has one (m). Drawing tolerances. */
const DOOR = 30, SIDE = 12;

/** Pieces of one kind, and on one street, that meet end to end, as single lines. */
function chained(parts: GreenRoute['parts']): GreenRoute['parts'] {
  const key = (p: Pt) => `${p.x.toFixed(3)},${p.y.toFixed(3)}`, legs = new Map<string, number>(), out = parts.map((p) => ({ ...p, points: [...p.points] }));
  for (const p of parts) for (const q of [p.points[0]!, p.points[1]!]) legs.set(key(q), (legs.get(key(q)) ?? 0) + 1);
  for (let i = 0; i < out.length; i++) for (let again = true; again;) {
    again = false;
    for (let j = i + 1; j < out.length; j++) {
      const a = out[i]!, b = out[j]!;
      if (a.kind !== b.kind || a.street !== b.street) continue;
      for (const [ra, rb] of [[false, false], [false, true], [true, false], [true, true]] as const) {
        const x = ra ? [...a.points].reverse() : a.points, y = rb ? [...b.points].reverse() : b.points, k = key(y[0]!);
        if (key(x[x.length - 1]!) !== k || legs.get(k) !== 2) continue;
        a.points = [...x, ...y.slice(1)]; out.splice(j, 1); again = true; break;
      }
      if (again) break;
    }
  }
  return out;
}
