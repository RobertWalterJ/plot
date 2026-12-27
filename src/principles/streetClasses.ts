/**
 * Street classes from traffic (SPEC 6.1): which streets of a proposed network collect enough traffic to be collectors.
 *
 * The homes the site may hold are spread over its land and sent to the ways in (traffic.ts). A stretch carrying more than
 * a local street should becomes a collector, and so does the shortest stretch that joins two collectors, so none stops
 * in the middle of the site. The class changes at junctions only: a street that is a collector for part of its length is
 * cut there. Of the local streets left, those that carry others' traffic or meet a way in are links, one class from end
 * to end; the rest only serve their own houses. No street moves. Pure functions; the volumes come from rulesets.
 */
import { bounds, closestOnSegment, lineLength, pointInPolygon, pt, type Polygon, type Pt } from '../geometry/index.ts';
import { filletPolyline } from '../geometry/alignment.ts';
import type { Centreline } from '../generators/roads/index.ts';
import { distToLine, type AccessPoint } from './curvilinear.ts';
import { roadRank } from './mainStreets.ts';
import { trafficOnNetwork } from './traffic.ts';

export interface StreetLoad {
  /** Homes on each hectare of the site, and vehicle trips a day each makes. */
  homesPerHa: number;
  tripsPerHome: number;
  /** Most vehicles a day on a local street, and on a collector. */
  localMax: number;
  collectorMax: number;
  /** The local street that links others, where the standard has one between its narrowest and its collector, and the vehicles a day it starts at. */
  link?: { roadClass: string; from: number };
}

/** What the traffic asks of the network. */
export interface StreetTraffic { trips: number; /** Vehicles a day on the busiest stretch, and at the busiest way in. */ busiest: number; entry: number; /** Ways in the trips need for each to stay within a collector. */ entries: number }

/** Search settings, not standards: spacing of the homes over the land (m), how near a cut must be to the drawn line (m), and what a turn off the street costs a link (m). */
const SPREAD = 30, ON_LINE = 0.02, TURN = 80;

interface Run { line: number; edges: number[]; a: number; b: number; len: number; volume: number }

export function classByTraffic<C extends Centreline>(input: { site: Polygon; /** Land with no homes on it, such as land kept open. */ empty?: readonly Polygon[]; lines: readonly C[]; access: readonly AccessPoint[]; collector: string; load: StreetLoad; /** Streets that keep their class whatever they carry. */ fixed?: ReadonlySet<string> }): { lines: C[]; traffic: StreetTraffic; /** Fixed local streets carrying more than a local street should. */ heavy: string[] } {
  const { site, access, load } = input, lines = [...input.lines], b = bounds(site.outer), homes: { at: Pt; units: number }[] = [];
  for (let x = b.minX + SPREAD / 2; x < b.maxX; x += SPREAD) for (let y = b.minY + SPREAD / 2; y < b.maxY; y += SPREAD) if (pointInPolygon(pt(x, y), site) && !input.empty?.some((p) => pointInPolygon(pt(x, y), p))) homes.push({ at: pt(x, y), units: (load.homesPerHa * SPREAD * SPREAD) / 10_000 });
  const drawn = lines.map((l) => filletPolyline([...l.points], l.corner ?? 0));
  const t = trafficOnNetwork({ streets: drawn.map((points, i) => ({ id: String(i), points, kind: 'street' as const })), homes, access, tripsPerHome: load.tripsPerHome }), g = t.graph;
  const trips = homes.reduce((s, h) => s + h.units, 0) * load.tripsPerHome;
  const traffic: StreetTraffic = { trips, busiest: Math.max(0, ...t.edges), entry: Math.max(0, ...t.access.map((x) => x.volume)), entries: Math.ceil(trips / load.collectorMax) };

  // Stretches between junctions: places where another street meets.
  const meets = g.nodes.map(() => new Set<string>());
  for (const e of g.edges) { meets[e.a]!.add(e.line); meets[e.b]!.add(e.line); }
  const runs: Run[] = [];
  g.edges.forEach((e, i) => {
    const last = runs[runs.length - 1], line = Number(e.line);
    if (last && last.line === line && last.b === e.a && meets[e.a]!.size < 2) { last.edges.push(i); last.b = e.b; last.len += e.len; last.volume = Math.max(last.volume, t.edges[i]!); }
    else runs.push({ line, edges: [i], a: e.a, b: e.b, len: e.len, volume: t.edges[i]! });
  });
  const held = (r: Run) => !!input.fixed?.has(lines[r.line]!.id), given = (r: Run) => lines[r.line]!.roadClass === input.collector || (held(r) && roadRank(lines[r.line]!.roadClass) > 0);
  const open = (r: Run) => !held(r) && !lines[r.line]!.futureConnection && !lines[r.line]!.culDeSac;
  const busy = new Set(runs.filter((r) => given(r) || (open(r) && r.volume > load.localMax)));
  const at = g.nodes.map(() => [] as Run[]);
  for (const r of runs) { at[r.a]!.push(r); at[r.b]!.push(r); }

  /** The collectors as groups that touch. */
  const groups = (): Set<Run>[] => {
    const left = new Set(busy), out: Set<Run>[] = [];
    while (left.size) {
      const first = left.values().next().value!, group = new Set([first]), todo = [first];
      left.delete(first);
      while (todo.length) { const r = todo.pop()!; for (const n of [r.a, r.b]) for (const o of at[n]!) if (left.has(o)) { left.delete(o); group.add(o); todo.push(o); } }
      out.push(group);
    }
    return out;
  };
  /** Makes the shortest way from some collectors to one of the places a collector, keeping to as few streets as it can. False where there is none. */
  const join = (from: Iterable<Run>, starts: ReadonlySet<number> | null, others: ReadonlySet<number>): boolean => {
    const best = new Map<Run, { cost: number; via: Run | null; end: number }>(), done = new Set<Run>();
    const reach = (r: Run, start: number, cost: number, via: Run | null) => { if (!open(r) || busy.has(r)) return; const c = cost + r.len; if (c < (best.get(r)?.cost ?? Infinity)) best.set(r, { cost: c, via, end: r.a === start ? r.b : r.a }); };
    const lead = new Map<number, Set<number>>();
    for (const r of from) for (const n of [r.a, r.b]) if (!starts || starts.has(n)) lead.set(n, (lead.get(n) ?? new Set()).add(r.line));
    for (const [n, on] of lead) for (const r of at[n]!) reach(r, n, on.has(r.line) ? 0 : TURN, null);
    let hit: Run | null = null;
    while (!hit) {
      const next = [...best].filter(([r]) => !done.has(r)).sort((x, y) => x[1].cost - y[1].cost)[0];
      if (!next) break;
      const [r, way] = next;
      done.add(r);
      if (others.has(way.end)) { hit = r; break; }
      for (const o of at[way.end]!) if (o !== r) reach(o, way.end, way.cost + (o.line === r.line ? 0 : TURN), r);
    }
    if (!hit) return false;
    for (let r: Run | null = hit; r; r = best.get(r)!.via) busy.add(r);
    return true;
  };
  for (let all = groups(); all.length > 1; all = groups()) {
    const from = all.sort((x, y) => x.size - y.size)[0]!;
    if (!join(from, null, new Set(all.slice(1).flatMap((s) => [...s].flatMap((r) => [r.a, r.b]))))) break;
  }
  // A collector that stops short of a way in goes on to it.
  const entries = new Set(t.at.flatMap((x) => [g.edges[x.edge]!.a, g.edges[x.edge]!.b].filter((n) => at[n]!.length === 1)));
  const ends = [...busy].flatMap((r) => [r.a, r.b].filter((n) => !entries.has(n) && at[n]!.filter((o) => busy.has(o)).length === 1).map((n) => ({ r, n })));
  for (const { r, n } of ends) if (at[n]!.filter((o) => busy.has(o)).length === 1) join([r], new Set([n]), entries);
  const out: C[] = [];
  /** The class of a stretch that stays local. */
  const localOf = (l: C, part: readonly Run[]) => (load.link && !l.culDeSac && !l.futureConnection && part.some((r) => r.volume > load.link!.from || entries.has(r.a) || entries.has(r.b)) ? load.link.roadClass : l.roadClass);
  lines.forEach((l, i) => {
    const own = runs.filter((r) => r.line === i);
    if (l.roadClass === input.collector || input.fixed?.has(l.id)) { out.push(l); return; }
    if (!own.some((r) => busy.has(r))) { const roadClass = localOf(l, own); out.push(roadClass === l.roadClass ? l : { ...l, roadClass }); return; }
    // Where the class changes, where the line can be cut without moving it.
    const cuts: Pt[] = [], kinds = [busy.has(own[0]!)], parts: Run[][] = [[]];
    own.forEach((r, k) => {
      if (!k || busy.has(r) === kinds[kinds.length - 1]) { parts[parts.length - 1]!.push(r); return; }
      const p = g.nodes[r.a]!;
      if (distToLine(p, l.points) > ON_LINE) { kinds[kinds.length - 1] = true; parts[parts.length - 1]!.push(r); return; }
      cuts.push(p); kinds.push(busy.has(r)); parts.push([r]);
    });
    const pieces = cutAt(l.points, cuts), whole = lineLength(drawn[i]!), kept = pieces.length === kinds.length && Math.abs(pieces.reduce((s, q) => s + lineLength(filletPolyline(q, l.corner ?? 0)), 0) - whole) < 0.01;
    if (!kept) { out.push({ ...l, roadClass: input.collector }); return; }
    pieces.forEach((points, k) => out.push({ ...l, id: pieces.length > 1 ? `${l.id}.${k + 1}` : l.id, points, roadClass: kinds[k] ? input.collector : localOf(l, parts[k]!) }));
  });
  return { lines: out, traffic, heavy: [...new Set(runs.filter((r) => held(r) && !given(r) && r.volume > load.localMax).map((r) => lines[r.line]!.id))] };
}

/** A line cut at places on it, in order along it. */
function cutAt(points: readonly Pt[], cuts: readonly Pt[]): Pt[][] {
  const out: Pt[][] = [[points[0]!]];
  let left = [...cuts];
  for (let i = 0; i + 1 < points.length; i++) {
    const a = points[i]!, b = points[i + 1]!;
    while (left.length) {
      const c = closestOnSegment(left[0]!, a, b);
      if (c.dist > ON_LINE) break;
      const p = left[0]!;
      left = left.slice(1);
      if (Math.hypot(p.x - a.x, p.y - a.y) < ON_LINE && out[out.length - 1]!.length === 1) continue;
      out[out.length - 1]!.push(p); out.push([p]);
    }
    const last = out[out.length - 1]!, q = last[last.length - 1]!;
    if (Math.hypot(b.x - q.x, b.y - q.y) > ON_LINE) last.push(b);
  }
  return out.filter((q) => q.length > 1);
}

