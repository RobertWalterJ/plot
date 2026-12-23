/**
 * The ground of a park (SPEC Phase 17). It follows the land as it is, and changes only what it must:
 *
 * - it meets each street and lot line at the level finished there, and the land beside it as it is;
 * - the open middle is no steeper than people can play on;
 * - every part falls to a street, to lower ground beside the park, or to a catch basin, and away from the yards beside it;
 * - it is raised or lowered as a whole until its own cut fills its own fill, the earth in its berms included.
 *
 * Preliminary, like the rest of the grading: a P.Eng. designs the final surface. Numbers are adjustable defaults from
 * rulesets/plot-design-defaults/park-grading.json, each with its source. Pure functions.
 */
import data from '../../rulesets/plot-design-defaults/park-grading.json' with { type: 'json' };
import { bounds, offset, pointInPolygon, polygonArea, type Polygon, type Pt } from '../geometry/index.ts';
import { loadRuleset, resolve, type LoadedRuleset } from '../rules/index.ts';
import { buildTin, contourLevels, tinContours, type ContourLine } from '../terrain/tin.ts';
import type { Pt3 } from '../terrain/types.ts';

export const PARK_GRADE_DEFAULTS: LoadedRuleset = loadRuleset(data);
const KEYS = ['slope.least', 'slope.mowed', 'slope.open', 'lot.fall', 'basin.fill', 'contour'] as const;
export type ParkGradeParams = Record<(typeof KEYS)[number], number>;
export const parkGradeParams = (rules: LoadedRuleset = PARK_GRADE_DEFAULTS): ParkGradeParams => Object.fromEntries(KEYS.map((k) => [k, resolve(rules, `design.parkGrade.${k}`).value])) as ParkGradeParams;

/** A low berm: its foot, a ring at each contour above it, and the line of its top. */
export interface GradingBerm { base: Polygon; contours: readonly Polygon[]; height: number; crest: readonly Pt[] }
export interface GradingPark { id: string; polygon: Polygon; /** The open middle, kept gentle; blank leaves the whole park to follow the land. */ open?: readonly Polygon[]; berms?: readonly GradingBerm[]; /** Height between two of a berm's rings (m). */ bermStep?: number }

/** What stands beside the park at a point of its edge, and the level there. */
export interface ParkEdge { z: number; kind: 'street' | 'lot' | 'ground' | 'pin' }

export interface ParkGrading {
  id: string;
  /** m2 */
  area: number;
  /** m3, berms included; read from the same surfaces as the site's cut and fill. */
  cut: number;
  fill: number;
  /** Earth in the berms (m3), part of the fill. */
  bermEarth: number;
  /** Fall across the open middle, least and most, and the steepest anywhere but on a berm (percent). */
  open: { least: number; most: number } | null;
  steepest: number;
  basins: Pt3[];
  /** Where its water goes. */
  drains: 'edges' | 'basins' | 'both';
  /** Length of lot line that water still runs toward (m). */
  towardLots: number;
  contours: ContourLine[];
  /** Levels to write on the plan: about every 15 m, and the top of each berm. */
  spots: (Pt3 & { kind: 'park' | 'berm top' })[];
  /** What the land did not allow, in plain words. */
  notes: string[];
}

export interface ParkSurface { points: Pt3[]; breaklines: Pt3[][]; basins: Pt3[]; report: ParkGrading }

export interface ParkGradeInput { park: GradingPark; edge: (p: Pt) => ParkEdge; ground: (x: number, y: number) => number; params?: ParkGradeParams; /** Levels the person has set inside the park. */ pins?: readonly Pt3[]; /** Fill obtained for each unit of cut. */ fillPerCut?: number; /** Least distance between two points of the surface (m). */ spacing: number }

/** Search limits, not standards: points in a park's surface, catch basins in it, how far it is moved to balance (m) and in how many halvings. */
const MOST_POINTS = 1600, MOST_BASINS = 12, MOVE = 1.5, HALVINGS = 9;

/** Grade one park. Null where it is too small to hold a surface of its own. */
export function gradePark({ park, edge, ground, params: p = parkGradeParams(), pins = [], fillPerCut = 1, spacing }: ParkGradeInput): ParkSurface | null {
  const poly = park.polygon, area = polygonArea(poly), step = Math.max(spacing, Math.sqrt(area / MOST_POINTS)), b = bounds(poly.outer), berms = park.berms ?? [], open = park.open ?? [];
  const least = p['slope.least'] / 100, mowed = p['slope.mowed'] / 100, gentle = p['slope.open'] / 100;

  const rim: (Pt3 & { kind: ParkEdge['kind'] })[] = [], rings: Pt3[][] = [], own: Pt3[][] = [];
  for (const ring of [poly.outer, ...poly.holes]) {
    const line: Pt3[] = [];
    ring.forEach((a, i) => {
      const c = ring[(i + 1) % ring.length]!, n = Math.max(1, Math.ceil(Math.hypot(c.x - a.x, c.y - a.y) / step));
      for (let k = 0; k < n; k++) { const q = { x: a.x + ((c.x - a.x) * k) / n, y: a.y + ((c.y - a.y) * k) / n }, e = edge(q); if (Number.isFinite(e.z)) { rim.push({ ...q, z: e.z, kind: e.kind }); line.push({ ...q, z: e.z }); } }
    });
    if (line.length < 3) continue;
    rings.push([...line, line[0]!]);
    // The lots' own design already draws the lines they share with the park.
    const from = rim.length - line.length;
    line.forEach((q, i) => { const j = (i + 1) % line.length; if (rim[from + i]!.kind !== 'lot' || rim[from + j]!.kind !== 'lot') own.push([q, line[j]!]); });
  }
  for (const q of pins) if (pointInPolygon(q, poly)) rim.push({ x: q.x, y: q.y, z: q.z, kind: 'pin' });
  const inner = offset([poly], -0.6 * step), nx = Math.floor((b.maxX - b.minX) / step) + 1, ny = Math.floor((b.maxY - b.minY) / step) + 1;
  const at = new Int32Array(nx * ny).fill(-1), cells: { x: number; y: number; i: number; j: number; ground: number; open: boolean; berm: boolean }[] = [];
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const q = { x: b.minX + (i + 0.5) * step, y: b.minY + (j + 0.5) * step }, g = ground(q.x, q.y);
    if (!Number.isFinite(g) || !inner.some((r) => pointInPolygon(q, r))) continue;
    at[j * nx + i] = cells.length;
    cells.push({ ...q, i, j, ground: g, open: open.some((r) => pointInPolygon(q, r)), berm: berms.some((m) => pointInPolygon(q, m.base)) });
  }
  const n = cells.length;
  if (n < 4 || rim.length < 3) return null;
  const dist = (a: Pt, c: Pt) => Math.hypot(a.x - c.x, a.y - c.y);

  // The land as it is, with the open middle eased to a gentle slope: midway between the lowest gentle surface above the
  // land and the highest below it, so it cuts about as much as it fills. Round it, slopes stay mowable.
  const base = Float64Array.from(cells, (c) => c.ground), middle = cells.flatMap((c, k) => (c.open ? [k] : []));
  if (middle.length) {
    const eased = middle.map((k) => { let hi = -Infinity, lo = Infinity; for (const m of middle) { const d = gentle * dist(cells[k]!, cells[m]!); hi = Math.max(hi, cells[m]!.ground - d); lo = Math.min(lo, cells[m]!.ground + d); } return (hi + lo) / 2; });
    middle.forEach((k, m) => { base[k] = eased[m]!; });
    cells.forEach((c, k) => { if (c.open) return; let hi = Infinity, lo = -Infinity; for (const m of middle) { const d = mowed * dist(c, cells[m]!); hi = Math.min(hi, base[m]! + d); lo = Math.max(lo, base[m]! - d); } base[k] = Math.min(Math.max(c.ground, lo), hi); });
  }
  // How high and low each point may be for the edges to be met: falling away from a lot line first, then no steeper than mowed.
  const top = new Float64Array(n).fill(Infinity), low = new Float64Array(n).fill(-Infinity);
  cells.forEach((c, k) => { for (const e of rim) { const d = dist(c, e), away = e.kind === 'lot' ? Math.min(d, p['lot.fall']) : 0; top[k] = Math.min(top[k]!, e.z - least * away + mowed * (d - away)); low[k] = Math.max(low[k]!, e.z - mowed * d); } });
  let clash = false;
  const held = (move: number) => Float64Array.from(cells, (_, k) => { if (low[k]! > top[k]!) { clash = true; return (low[k]! + top[k]!) / 2; } return Math.min(Math.max(base[k]! + move, low[k]!), top[k]!); });

  // Edges water may leave by: the street, and land beside the park that is lower.
  const outs = rim.filter((e) => {
    if (e.kind === 'pin') return false;
    if (e.kind !== 'ground') return e.kind === 'street';
    return [0, 1, 2, 3, 4, 5, 6, 7].some((k) => { const q = { x: e.x + 3 * Math.cos((k * Math.PI) / 4), y: e.y + 3 * Math.sin((k * Math.PI) / 4) }; return !pointInPolygon(q, poly) && ground(q.x, q.y) < e.z - 3 * least; });
  });
  const beside: { k: number; z: number; d: number }[] = [];
  cells.forEach((c, k) => { for (const e of outs) { const d = dist(c, e); if (d < 1.6 * step) beside.push({ k, z: e.z, d }); } });

  /** A catch basin sits in a shallow dish, so the ground beside it keeps its level. */
  const dished = (want: Float64Array, basins: readonly number[]) => (basins.length ? Float64Array.from(cells, (c, k) => basins.reduce((v, s) => Math.min(v, want[s]! - p['basin.fill'] + gentle * dist(c, cells[s]!)), want[k]!)) : want);
  /** The level beside a lot line that water must stay below. */
  const yard = Float64Array.from(cells, (c) => rim.reduce((v, e) => (e.kind === 'lot' && dist(c, e) <= p['lot.fall'] + step ? Math.min(v, e.z) : v), Infinity));
  /** How far a point stands above what is wanted: raised past the limit, or above the yard beside it. Infinite where no outlet is reached. */
  const over = (z: Float64Array, want: Float64Array, k: number) => (cells[k]!.berm ? 0 : z[k] === Infinity ? Infinity : Math.max(z[k]! - want[k]! - p['basin.fill'], z[k]! - Math.max(yard[k]!, want[k]!)));
  /** The lowest surface no lower than `want` that falls to an outlet everywhere, by the shortest way round the berms. */
  const drained = (level: Float64Array, basins: readonly number[]) => {
    const want = dished(level, basins);
    const z = new Float64Array(n).fill(Infinity), done = new Uint8Array(n), heap: [number, number][] = [];
    const push = (v: number, k: number) => { if (v >= z[k]!) return; z[k] = v; let i = heap.length; heap.push([v, k]); while (i) { const u = (i - 1) >> 1; if (heap[u]![0] <= heap[i]![0]) break; [heap[u], heap[i]] = [heap[i]!, heap[u]!]; i = u; } };
    const pop = () => { const first = heap[0]!, last = heap.pop()!; if (heap.length) { heap[0] = last; for (let i = 0; ;) { let m = i; for (const c of [2 * i + 1, 2 * i + 2]) if (c < heap.length && heap[c]![0] < heap[m]![0]) m = c; if (m === i) break; [heap[m], heap[i]] = [heap[i]!, heap[m]!]; i = m; } } return first; };
    for (const s of beside) if (!cells[s.k]!.berm) push(Math.max(want[s.k]!, s.z + least * s.d), s.k);
    for (const k of basins) push(want[k]!, k);
    while (heap.length) {
      const [v, k] = pop();
      if (done[k]) continue;
      done[k] = 1;
      const c = cells[k]!;
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
        const i = c.i + di, j = c.j + dj, m = (di || dj) && i >= 0 && j >= 0 && i < nx && j < ny ? at[j * nx + i]! : -1;
        if (m >= 0 && !done[m] && !cells[m]!.berm) push(Math.max(want[m]!, v + least * step * Math.hypot(di, dj)), m);
      }
    }
    return z;
  };
  /** Add catch basins where land is cut off from every outlet, or would be raised too far to reach one. */
  const withBasins = (want: Float64Array, basins: number[]) => {
    for (;;) {
      const z = drained(want, basins);
      let worst = -1, raise = 1e-6;
      cells.forEach((c, k) => { if (c.berm) return; const r = over(z, want, k); if (r === Infinity ? raise !== Infinity || want[k]! < want[worst]! : r > raise) { worst = k; raise = r; } });
      if (worst < 0 || (basins.length >= MOST_BASINS && raise !== Infinity)) return z;
      basins.push(worst);
    }
  };
  const earth = berms.map((m) => bermVolume(m, park.bermStep ?? p.contour)), bermEarth = earth.reduce((s, v) => s + v, 0);
  /** Ground under a berm follows the finished ground round it. */
  const under = (z: Float64Array, want: Float64Array) => { cells.forEach((c, k) => { if (c.berm) z[k] = want[k]!; }); return z; };
  const spare = (z: Float64Array) => { let cut = 0, fill = bermEarth; cells.forEach((c, k) => { const d = (z[k]! - c.ground) * step * step; if (d > 0) fill += d; else cut -= d; }); return fill - cut * fillPerCut; };
  const basins: number[] = [];
  withBasins(held(0), basins);
  const surface = (move: number) => { const want = held(move); return under(drained(want, basins), want); };
  let lo = -MOVE, hi = MOVE;
  for (let k = 0; k < HALVINGS; k++) { const m = (lo + hi) / 2; if (spare(surface(m)) > 0) hi = m; else lo = m; }
  const want = held((lo + hi) / 2), z = under(withBasins(want, basins), want);
  // A basin the moved surface no longer needs is left out.
  for (const k of [...basins]) { const rest = basins.filter((q) => q !== k), t = drained(want, rest); if (cells.every((_, m) => over(t, want, m) <= 1e-6)) { basins.splice(basins.indexOf(k), 1); z.set(under(t, want)); } }

  const level = (q: Pt) => { let sum = 0, weight = 0; cells.forEach((c, k) => { const d = dist(c, q); if (d < 2.2 * step) { const w = 1 / (d + 1e-3); sum += w * z[k]!; weight += w; } }); return weight ? sum / weight : ground(q.x, q.y); };
  const points: Pt3[] = cells.flatMap((c, k) => (c.berm ? [] : [{ x: c.x, y: c.y, z: z[k]! }])), breaklines: Pt3[][] = [];
  for (const m of berms) {
    m.contours.forEach((ring, k) => { const line = ring.outer.map((q) => ({ ...q, z: level(q) + k * (park.bermStep ?? p.contour) })); points.push(...line); breaklines.push([...line, line[0]!]); });
    const crest = m.crest.map((q) => ({ ...q, z: level(q) + m.height })); points.push(...crest); breaklines.push(crest);
  }
  const local = buildTin({ points: [...points, ...rim.map(({ x, y, z: v }) => ({ x, y, z: v }))], breaklines: [...breaklines, ...rings] });

  let steepest = 0, reached = 0;
  const falls: number[] = [];
  cells.forEach((c, k) => {
    if (c.berm) return;
    const fall = (di: number, dj: number) => { const i = c.i + di, j = c.j + dj, m = i < nx && j < ny ? at[j * nx + i]! : -1; return m < 0 || cells[m]!.berm ? null : (z[m]! - z[k]!) / step; };
    const gx = fall(1, 0), gy = fall(0, 1);
    if (gx === null || gy === null) return;
    const s = 100 * Math.hypot(gx, gy);
    steepest = Math.max(steepest, s);
    if (c.open && cells[at[c.j * nx + c.i + 1]!]!.open && cells[at[(c.j + 1) * nx + c.i]!]!.open) falls.push(s);
  });
  falls.sort((a, c) => a - c);
  const lots = rim.filter((e) => e.kind === 'lot');
  for (const e of lots) { let near = Infinity, v = -Infinity; cells.forEach((c, k) => { const d = dist(c, e); if (!c.berm && d < near) { near = d; v = z[k]!; } }); if (v > e.z + 0.01) reached += step; }
  const every = Math.max(1, Math.round(15 / step));
  const viaEdges = beside.length > 0;
  const notes = [
    ...(steepest > p['slope.mowed'] + 0.5 || clash ? [`Part of it is steeper than ${p['slope.mowed']}%, the most for mowed grass: the levels round the park are too far apart for its width.`] : []),
    ...(reached > 0 ? [`Water runs toward ${Math.round(reached)} m of lot line. A swale or a drain along it is needed.`] : []),
  ];
  return {
    points: [...points, ...rim.flatMap((e) => (e.kind === 'pin' ? [{ x: e.x, y: e.y, z: e.z }] : []))], breaklines: [...own, ...breaklines], basins: basins.map((k) => ({ x: cells[k]!.x, y: cells[k]!.y, z: z[k]! })),
    report: {
      id: park.id, area, cut: 0, fill: 0, bermEarth, open: falls.length ? { least: falls[Math.floor(falls.length * 0.05)]!, most: falls[Math.floor(falls.length * 0.95)]! } : null, steepest,
      basins: basins.map((k) => ({ x: cells[k]!.x, y: cells[k]!.y, z: z[k]! })), drains: !basins.length ? 'edges' : viaEdges ? 'both' : 'basins', towardLots: reached,
      spots: [
        ...cells.flatMap((c, k) => (c.i % every === every >> 1 && c.j % every === every >> 1 && !c.berm ? [{ x: c.x, y: c.y, z: z[k]!, kind: 'park' as const }] : [])),
        ...berms.map((m) => { const q = m.crest[m.crest.length >> 1]!; return { x: q.x, y: q.y, z: level(q) + m.height, kind: 'berm top' as const }; }),
      ],
      contours: inside(tinContours(local, contourLevels(local, p.contour)), poly), notes,
    },
  };
}

/** Earth in a berm (m3): the area at each ring, averaged up to the line of its top. */
function bermVolume(m: GradingBerm, step: number): number {
  const areas = m.contours.map((c) => polygonArea(c)), last = (areas.length - 1) * step;
  return areas.slice(1).reduce((s, a, i) => s + ((a + areas[i]!) / 2) * step, 0) + (areas[areas.length - 1]! / 2) * Math.max(0, m.height - last);
}

/** The parts of each line that are inside the park. */
function inside(lines: readonly ContourLine[], poly: Polygon): ContourLine[] {
  return lines.flatMap((l) => {
    const out: ContourLine[] = [], v = l.closed ? [...l.points, l.points[0]!] : l.points;
    let run: Pt[] = [];
    const end = () => { if (run.length > 1) out.push({ elevation: l.elevation, points: run, closed: false }); run = []; };
    for (let i = 0; i + 1 < v.length; i++) { const a = v[i]!, c = v[i + 1]!; if (pointInPolygon({ x: (a.x + c.x) / 2, y: (a.y + c.y) / 2 }, poly)) { if (!run.length) run.push(a); run.push(c); } else end(); }
    end();
    return out;
  });
}
