/**
 * Who may pass along a street (SPEC 6.15). A street's land, lots and lanes are one thing and the movement allowed on it
 * is another: a closure stops some people at one place on a street and moves nothing. Each kind of movement is read on
 * its own network, so closing a street to cars says nothing about walking, and the other way round.
 *
 * Results are distances and routes. They are not a forecast of traffic, of how many people walk, or of safety. Pure
 * functions; the values below are drawing tolerances, not standards.
 */
import { closestOnSegment, lineLength, pt, type Pt } from '../geometry/index.ts';
import { buildGraph, distancesFrom, distanceTo, snapToGraph, type Graph, type NetLine, type Snap } from './network.ts';

export const MODES = ['car', 'emergency', 'service', 'cycle', 'walk'] as const;
export type Mode = (typeof MODES)[number];

/** A place on a street where only some may pass. */
export interface Closure { id: string; /** How far along the street, as a share of its length. */ at: number; open: Mode[] }
export interface MoveLine extends NetLine { closures?: readonly Closure[]; /** One of the plan's main streets. */ main?: boolean }

/** Half the gap left in a line where it is closed (m), how near an access point stands to a street to be on it, and a difference in length worth reporting. */
const GAP = 0.5, JOINED = 1, SAME = 1;

export function cleanClosures(raw: unknown): Closure[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((x, i): Closure[] => {
    const c = x as Partial<Closure> | null;
    if (!c || typeof c.at !== 'number' || !Number.isFinite(c.at) || c.at < 0 || c.at > 1 || !Array.isArray(c.open)) return [];
    return [{ id: String(c.id ?? `c${i + 1}`), at: c.at, open: MODES.filter((m) => c.open!.includes(m)) }];
  });
}

/** The point a length along a line, and the part of the line on each side of it. */
export function cutLine(points: readonly Pt[], s: number): { at: Pt; before: Pt[]; after: Pt[] } {
  let left = Math.max(0, s);
  for (let i = 0; i + 1 < points.length; i++) {
    const a = points[i]!, b = points[i + 1]!, l = Math.hypot(b.x - a.x, b.y - a.y);
    if (left <= l || i + 2 === points.length) {
      const t = l ? Math.min(1, left / l) : 0, at = pt(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t);
      return { at, before: [...points.slice(0, i + 1), at], after: [at, ...points.slice(i + 1)] };
    }
    left -= l;
  }
  return { at: points[0]!, before: [...points], after: [] };
}
export const closureAt = (points: readonly Pt[], c: Pick<Closure, 'at'>): Pt => cutLine(points, c.at * lineLength([...points])).at;

/** The network one kind of movement has: each street broken where that movement may not pass. Parts keep the street's id. */
export function linesFor<T extends MoveLine>(lines: readonly T[], mode: Mode): T[] {
  return lines.flatMap((l) => {
    const shut = (l.closures ?? []).filter((c) => !c.open.includes(mode)).map((c) => c.at).sort((a, b) => a - b);
    if (!shut.length) return [l];
    const long = lineLength(l.points), out: T[] = [];
    let from = 0;
    const part = (a: number, b: number) => { if (b - a > GAP) out.push({ ...l, points: cutLine(cutLine(l.points, b).before, a).after }); };
    for (const t of shut) { part(from, t * long - GAP); from = t * long + GAP; }
    part(from, long);
    return out;
  });
}

/** The middle of a street's longest stretch between junctions, as a share of its length: where a new closure starts. */
export function clearStretch(line: NetLine, lines: readonly NetLine[]): number {
  const long = lineLength(line.points), g = buildGraph([line, ...lines.filter((l) => l.id !== line.id)]), on = new Set<number>(), others = new Set<number>();
  for (const e of g.edges) for (const n of [e.a, e.b]) (e.line === line.id ? on : others).add(n);
  const along = (p: Pt) => { let s = 0, best = { d: Infinity, s: 0 }; for (let i = 0; i + 1 < line.points.length; i++) { const a = line.points[i]!, b = line.points[i + 1]!, l = Math.hypot(b.x - a.x, b.y - a.y), c = closestOnSegment(p, a, b); if (c.dist < best.d) best = { d: c.dist, s: s + c.t * l }; s += l; } return best.s; };
  const stops = [0, ...[...on].filter((n) => others.has(n)).map((n) => along(g.nodes[n]!)), long].sort((a, b) => a - b);
  let best = { l: -1, at: 0.5 };
  for (let i = 1; i < stops.length; i++) { const l = stops[i]! - stops[i - 1]!; if (l > best.l + 1e-6) best = { l, at: (stops[i]! + stops[i - 1]!) / 2 / long }; }
  return long ? best.at : 0.5;
}

export interface Home { id: string; at: Pt; units: number }
export interface WayIn { id: string; at: Pt }
export interface MovementInput {
  /** Streets and rear lanes, for vehicles and cycling. */
  streets: readonly MoveLine[];
  /** Walkways and paths. Whether cycling is allowed on them is not known, so only walking uses them. */
  paths: readonly NetLine[];
  homes: readonly Home[];
  /** Ways in for vehicles, and those for people on foot and cycling. */
  vehicles: readonly WayIn[]; people: readonly WayIn[];
}

export interface ModeResult {
  mode: Mode;
  /** Homes with no route to a way in, with the closures and without them, and where they are. */
  cut: number; cutBefore: number; cutIds: string[];
  /** Mean distance from a home to its nearest way in (m), over the homes that have a route both ways: the same homes and ways in for each. */
  before: number | null; after: number | null;
}
/** The shortest route between two ways in, over every street and over the main streets alone; null where there is none. */
export interface Pair { a: string; b: string; all: number | null; main: number | null }
export interface MovementResult {
  modes: ModeResult[];
  /** For cars: with the closures, and without them. */
  pairs: Pair[]; pairsBefore: Pair[];
  /** For each closure, who cannot pass and how far the street runs back to a junction or a way in on each side, or null where it does not reach one. */
  closures: { street: string; id: string; at: Pt; shut: Mode[]; back: [number | null, number | null]; /** It stands on a junction, so it does not say which street is closed. */ junction: boolean }[];
}

/** A local route saves something over the main streets. */
export const shorter = (p: Pair): boolean => p.all !== null && p.main !== null && p.all < p.main - SAME;

const finite = (v: number) => (Number.isFinite(v) ? v : null);

function reach(lines: readonly NetLine[], homes: readonly Home[], ways: readonly WayIn[]): number[] {
  const g = buildGraph(lines);
  const from = ways.flatMap((w) => { const s = snapToGraph(g, w.at); return s && s.offset <= JOINED ? [{ s, d: distancesFrom(g, s) }] : []; });
  return homes.map((h) => { const s = snapToGraph(g, h.at); return s ? Math.min(Infinity, ...from.map((f) => distanceTo(g, f.d, s, f.s))) - s.offset : Infinity; });
}

function pairsOf(lines: readonly MoveLine[], ways: readonly WayIn[]): Pair[] {
  const read = (g: Graph) => {
    const on = ways.map((w): { s: Snap; d: Float64Array } | null => { const s = snapToGraph(g, w.at); return s && s.offset <= JOINED ? { s, d: distancesFrom(g, s) } : null; });
    return (i: number, j: number) => { const a = on[i], b = on[j]; return a && b ? finite(distanceTo(g, a.d, b.s, a.s)) : null; };
  };
  const all = read(buildGraph(lines)), main = read(buildGraph(lines.filter((l) => l.main)));
  return ways.flatMap((a, i) => ways.slice(i + 1).map((b, k) => ({ a: a.id, b: b.id, all: all(i, i + 1 + k), main: main(i, i + 1 + k) })));
}

export function movement(input: MovementInput): MovementResult {
  const { streets, paths, homes } = input, open = streets.map(({ closures: _, ...l }): MoveLine => l);
  const uses = (mode: Mode) => (l: readonly MoveLine[]): NetLine[] => (mode === 'walk' ? [...linesFor(l, mode), ...paths] : linesFor(l, mode));
  // Homes join the street they stand on once, on the whole network, so a closure cannot move where a trip starts.
  const joined = (lines: readonly NetLine[]) => { const g = buildGraph(lines); return homes.map((h) => ({ ...h, at: snapToGraph(g, h.at)?.at ?? h.at })); };
  const modes = MODES.map((mode): ModeResult => {
    const ways = mode === 'walk' || mode === 'cycle' ? input.people : input.vehicles, at = joined(uses(mode)(open));
    const was = reach(uses(mode)(open), at, ways), now = streets.some((l) => l.closures?.some((c) => !c.open.includes(mode))) ? reach(uses(mode)(streets), at, ways) : was;
    const count = (d: readonly number[]) => homes.reduce((s, h, i) => s + (Number.isFinite(d[i]!) ? 0 : h.units), 0);
    let units = 0, a = 0, b = 0;
    homes.forEach((h, i) => { if (Number.isFinite(was[i]!) && Number.isFinite(now[i]!)) { units += h.units; a += h.units * was[i]!; b += h.units * now[i]!; } });
    return { mode, cut: count(now), cutBefore: count(was), cutIds: homes.filter((_, i) => !Number.isFinite(now[i]!)).map((h) => h.id), before: units ? a / units : null, after: units ? b / units : null };
  });

  const whole = buildGraph(open), out = (g: Graph, i: number) => input.vehicles.some((w) => Math.hypot(w.at.x - g.nodes[i]!.x, w.at.y - g.nodes[i]!.y) <= JOINED);
  const closures = streets.flatMap((l) => (l.closures ?? []).map((c): MovementResult['closures'][number] => {
    const at = closureAt(l.points, c), shut = MODES.filter((m) => !c.open.includes(m)), meets = (g: Graph, i: number) => new Set(g.edges.filter((e) => e.a === i || e.b === i).map((e) => e.line)).size > 1;
    // Closed to this one movement alone, so the length is to the nearest junction and not to another closure.
    const g = buildGraph(linesFor([...open.filter((o) => o.id !== l.id), { ...l, closures: [{ ...c, open: [] }] }], 'car')), s = c.at * lineLength(l.points);
    const back = [s - GAP, s + GAP].map((x) => {
      const end = cutLine(l.points, x).at, on = snapToGraph(g, end);
      if (!on || on.offset > 0.01) return null;
      const d = distancesFrom(g, on);
      return finite(GAP + Math.min(Infinity, ...g.nodes.flatMap((_, i) => (meets(g, i) || out(g, i) ? [d[i]!] : []))));
    }) as [number | null, number | null];
    return { street: l.id, id: c.id, at, shut, back, junction: whole.nodes.some((n, i) => Math.hypot(n.x - at.x, n.y - at.y) < 2 * GAP && meets(whole, i)) };
  }));
  return { modes, pairs: pairsOf(linesFor(streets, 'car'), input.vehicles), pairsBefore: pairsOf(open, input.vehicles), closures };
}
