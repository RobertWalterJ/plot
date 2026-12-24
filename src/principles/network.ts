/**
 * Pedestrian network (SPEC section 9): a graph built from street centrelines
 * (sidewalks follow streets) and walkway centrelines, with shortest-path
 * walking distances. Metrics use network distance, never straight lines.
 */
import { closestOnSegment, pt, SAME_PLACE, type Pt } from '../geometry/index.ts';

export interface NetLine { id: string; points: Pt[]; kind: 'street' | 'walkway'; /** Right-of-way width (m), for a street. */ width?: number; /** The street line to the curb, and its class (`BesideStreet`). */ curb?: { boulevard: number; arterial: boolean | null } }

export interface Graph {
  nodes: Pt[];
  /** Adjacency: node index -> [neighbour, length]. */
  adj: [number, number][][];
  /** Every edge once, for snapping. */
  edges: { a: number; b: number; len: number; line: string }[];
}

/** Build the graph, splitting lines where they cross or where one ends on another. */
export function buildGraph(lines: readonly NetLine[]): Graph {
  // Collect split parameters per segment: crossings and T-junctions.
  const segs: { a: Pt; b: Pt; line: string; cuts: number[] }[] = [];
  for (const l of lines) for (let i = 0; i + 1 < l.points.length; i++) segs.push({ a: l.points[i]!, b: l.points[i + 1]!, line: l.id, cuts: [0, 1] });
  for (let i = 0; i < segs.length; i++) for (let j = i + 1; j < segs.length; j++) {
    const s = segs[i]!, t = segs[j]!;
    const x = cross(s.a, s.b, t.a, t.b);
    if (x) { s.cuts.push(x[0]); t.cuts.push(x[1]); continue; }
    // T-junctions within the drawing tolerance: an end of one segment lying on the other.
    for (const [p, on, self, end] of [[t.a, s, t, 0], [t.b, s, t, 1], [s.a, t, s, 0], [s.b, t, s, 1]] as const) {
      const c = closestOnSegment(p, on.a, on.b);
      if (c.dist < SAME_PLACE && c.t > 1e-9 && c.t < 1 - 1e-9) { on.cuts.push(c.t); void self; void end; }
    }
  }
  const nodes: Pt[] = [];
  // Places by square of the tolerance: one within it is in the point's own square or one beside it.
  const index = new Map<string, number[]>();
  const node = (p: Pt) => {
    const cx = Math.floor(p.x / SAME_PLACE), cy = Math.floor(p.y / SAME_PLACE);
    for (let x = cx - 1; x <= cx + 1; x++) for (let y = cy - 1; y <= cy + 1; y++) for (const i of index.get(`${x},${y}`) ?? []) if (Math.hypot(nodes[i]!.x - p.x, nodes[i]!.y - p.y) < SAME_PLACE) return i;
    const k = `${cx},${cy}`;
    index.set(k, [...(index.get(k) ?? []), nodes.length]);
    return nodes.push(p) - 1;
  };
  const adj: [number, number][][] = [];
  const edges: Graph['edges'] = [];
  for (const s of segs) {
    const ts = [...new Set(s.cuts.map((t) => +t.toFixed(9)))].sort((a, b) => a - b);
    for (let k = 0; k + 1 < ts.length; k++) {
      const p = lerp(s.a, s.b, ts[k]!), q = lerp(s.a, s.b, ts[k + 1]!);
      const a = node(p), b = node(q);
      const len = Math.hypot(q.x - p.x, q.y - p.y);
      if (a === b || len < 1e-9) continue;
      (adj[a] ??= []).push([b, len]);
      (adj[b] ??= []).push([a, len]);
      edges.push({ a, b, len, line: s.line });
    }
  }
  for (let i = 0; i < nodes.length; i++) adj[i] ??= [];
  return { nodes, adj, edges };
}

const lerp = (a: Pt, b: Pt, t: number) => pt(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t);

function cross(a: Pt, b: Pt, c: Pt, d: Pt): [number, number] | null {
  const r = pt(b.x - a.x, b.y - a.y), s = pt(d.x - c.x, d.y - c.y);
  const den = r.x * s.y - r.y * s.x;
  if (Math.abs(den) < 1e-12) return null;
  const t = ((c.x - a.x) * s.y - (c.y - a.y) * s.x) / den;
  const u = ((c.x - a.x) * r.y - (c.y - a.y) * r.x) / den;
  return t > 1e-9 && t < 1 - 1e-9 && u > 1e-9 && u < 1 - 1e-9 ? [t, u] : null;
}

/** Where a point joins the network: the nearest point on any edge, with the walk to it. */
export interface Snap { edge: number; t: number; offset: number; at: Pt }

export function snapToGraph(g: Graph, p: Pt): Snap | null {
  let best: Snap | null = null;
  g.edges.forEach((e, i) => {
    const c = closestOnSegment(p, g.nodes[e.a]!, g.nodes[e.b]!);
    if (!best || c.dist < best.offset) best = { edge: i, t: c.t, offset: c.dist, at: c.pt };
  });
  return best;
}

/** Network distance from a snapped origin to every node (Dijkstra with a binary heap). */
export function distancesFrom(g: Graph, origin: Snap): Float64Array {
  const dist = new Float64Array(g.nodes.length).fill(Infinity);
  const e = g.edges[origin.edge]!;
  const heap: [number, number][] = [];
  const push = (n: number, d: number) => {
    if (d >= dist[n]!) return;
    dist[n] = d;
    heap.push([d, n]);
    let i = heap.length - 1;
    while (i > 0) { const p = (i - 1) >> 1; if (heap[p]![0] <= heap[i]![0]) break; [heap[p], heap[i]] = [heap[i]!, heap[p]!]; i = p; }
  };
  const pop = (): [number, number] | undefined => {
    const top = heap[0];
    const last = heap.pop();
    if (heap.length && last) {
      heap[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1, r = l + 1;
        let m = i;
        if (l < heap.length && heap[l]![0] < heap[m]![0]) m = l;
        if (r < heap.length && heap[r]![0] < heap[m]![0]) m = r;
        if (m === i) break;
        [heap[m], heap[i]] = [heap[i]!, heap[m]!];
        i = m;
      }
    }
    return top;
  };
  push(e.a, origin.offset + e.len * origin.t);
  push(e.b, origin.offset + e.len * (1 - origin.t));
  for (let cur = pop(); cur; cur = pop()) {
    const [d, n] = cur;
    if (d > dist[n]!) continue;
    for (const [m, len] of g.adj[n]!) push(m, d + len);
  }
  return dist;
}

/** Walking distance from the origin's node distances to a snapped destination. */
export function distanceTo(g: Graph, dist: Float64Array, dest: Snap, origin?: Snap): number {
  const e = g.edges[dest.edge]!;
  let d = Math.min(dist[e.a]! + e.len * dest.t, dist[e.b]! + e.len * (1 - dest.t)) + dest.offset;
  if (origin && origin.edge === dest.edge) d = Math.min(d, origin.offset + Math.abs(origin.t - dest.t) * e.len + dest.offset);
  return d;
}

/** Junctions where three or more network edges meet. */
export const intersections = (g: Graph) => g.adj.filter((a) => a.length >= 3).length;
