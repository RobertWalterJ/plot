/**
 * Places a stormwater pond could go, and what is known about each (SPEC 6.18). Every measure is of the ground and the
 * plan as they are: no pond is sized or graded here, and no place is scored or called the best. Pure: no app state.
 */
import { bounds, centroid, closestOnSegment, difference, intersection, offset, pointInPolygon, polygon, polygonArea, totalArea, type Polygon, type Pt, type Ring } from '../geometry/index.ts';
import { cellX, cellY, type Grid } from '../terrain/grid.ts';
import { analyseDrainage, downstream } from '../terrain/hydrology.ts';

/** Search settings. None is a planning standard. */
export const PLACES = {
  /** How far apart the places tried are (m), and the angles tried at each, from the nearest side of the site. */
  step: 10, turns: 4,
  /** Most new places offered beside the ponds the plan has. */
  most: 3,
  /** Two places sharing this much of their land are one. */
  same: 0.4,
  /** Land outside the open land that is read as none (m2). */
  slip: 1,
  /** A street within this of the pond's land is beside it (m). */
  beside: 2,
} as const;

const shut = (r: Ring): Pt[] => [...r, r[0]!];
const toLine = (p: Pt, line: readonly Pt[]) => { let d = Infinity; for (let i = 0; i + 1 < line.length; i++) d = Math.min(d, closestOnSegment(p, line[i]!, line[i + 1]!).dist); return d; };
const box = (c: Pt, w: number, l: number, a: number): Ring => [[-l, -w], [l, -w], [l, w], [-l, w]].map(([x, y]) => ({ x: c.x + (x! * Math.cos(a) - y! * Math.sin(a)) / 2, y: c.y + (x! * Math.sin(a) + y! * Math.cos(a)) / 2 }));

/** The place nearest `at` where land of these sides lies wholly on open land. Null where there is no such place. */
export function placeNear(at: Pt, sides: { width: number; length: number }, open: readonly Polygon[], site: Ring): Ring | null {
  if (!open.length || !(sides.width > 0)) return null;
  const b = bounds(open.flatMap((p) => p.outer)), centres: { p: Pt; d: number }[] = [];
  // Counted from the site's own corner, so the same site always gives the same places.
  for (let y = b.minY; y <= b.maxY; y += PLACES.step) for (let x = b.minX; x <= b.maxX; x += PLACES.step) centres.push({ p: { x, y }, d: Math.hypot(x - at.x, y - at.y) });
  centres.push({ p: at, d: 0 });
  centres.sort((m, n) => m.d - n.d || m.p.x - n.p.x || m.p.y - n.p.y);
  const edge = shut(site), on = (p: Pt) => open.some((q) => pointInPolygon(p, q));
  let turn = 0, near = Infinity;
  for (let i = 0; i + 1 < edge.length; i++) { const d = closestOnSegment(at, edge[i]!, edge[i + 1]!).dist; if (d < near) { near = d; turn = Math.atan2(edge[i + 1]!.y - edge[i]!.y, edge[i + 1]!.x - edge[i]!.x); } }
  for (const { p } of centres) {
    if (!on(p)) continue;
    for (let k = 0; k < PLACES.turns; k++) {
      // Along the side and square to it before the angles between.
      const r = box(p, sides.width, sides.length, turn + ([0, 2, 1, 3][k]! * Math.PI) / PLACES.turns);
      if (r.every(on) && totalArea(difference([polygon(r)], [...open])) <= PLACES.slip) return r;
    }
  }
  return null;
}

/** The ground of a site, read once for all the places compared. */
export interface PondGround { grid: Grid; inside: Uint8Array; order: number[]; direction: Int8Array }
export function pondGround(grid: Grid, site: Polygon): PondGround {
  const inside = new Uint8Array(grid.z.length), order: number[] = [];
  for (let c = 0; c < grid.z.length; c++) if (!Number.isNaN(grid.z[c]!) && pointInPolygon({ x: cellX(grid, c % grid.nx), y: cellY(grid, Math.floor(c / grid.nx)) }, site)) { inside[c] = 1; order.push(c); }
  return { grid, inside, order, direction: analyseDrainage(grid).direction };
}

export interface GroundAt {
  /** Mean level of the place, and how far the ground rises across it (m). */
  level: number; range: number;
  /** Land of the site whose water crosses the place or falls on it, on the ground as it is (m2). */
  drains: number;
}
/** What the ground says at a place. Null where it has no levels there. */
export function groundAt(g: PondGround, ring: Ring): GroundAt | null {
  const { grid, inside, order, direction } = g, area = polygon(ring), hit = new Int8Array(grid.z.length).fill(-1), b = bounds([...ring]), h = grid.cell;
  let n = 0, sum = 0, lo = Infinity, hi = -Infinity;
  for (const c of order) {
    const p = { x: cellX(grid, c % grid.nx), y: cellY(grid, Math.floor(c / grid.nx)) };
    if (p.x < b.minX - h || p.x > b.maxX + h || p.y < b.minY - h || p.y > b.maxY + h || !pointInPolygon(p, area)) continue;
    const z = grid.z[c]!; hit[c] = 1; n++; sum += z; lo = Math.min(lo, z); hi = Math.max(hi, z);
  }
  // Levels over only part of a place would describe that part.
  if (n * h * h < 0.9 * polygonArea(area)) return null;
  let drains = 0;
  for (const start of order) {
    const path: number[] = [];
    let c = start;
    while (hit[c]! < 0) { path.push(c); const next = downstream(grid, direction, c); if (next < 0 || !inside[next]) { hit[c] = 0; break; } c = next; }
    for (const p of path) hit[p] = hit[c]!;
    if (hit[start] === 1) drains += h * h;
  }
  return { level: sum / n, range: hi - lo, drains };
}

/** Share of a place on some land. */
export const shareOn = (ring: Ring, land: readonly Polygon[]) => (land.length ? totalArea(intersection([polygon(ring)], [...land])) / polygonArea(polygon(ring)) : 0);
/** How far a place is from some land (m): 0 where they touch or overlap, null where there is none. */
export function gapTo(ring: Ring, land: readonly Polygon[]): number | null {
  if (!land.length) return null;
  if (shareOn(ring, land) > 0) return 0;
  const edge = shut(ring);
  return Math.min(...land.flatMap((p) => [p.outer, ...p.holes]).flatMap((r) => [...r.map((q) => toLine(q, edge)), ...ring.map((q) => toLine(q, shut(r)))]));
}
/** Length of a place's edge with a street beside it (m). */
export function streetBeside(ring: Ring, row: readonly Polygon[]): number {
  const own = polygon(ring), strip = difference(offset([own], PLACES.beside), [own]);
  return row.length ? totalArea(intersection(strip, [...row])) / PLACES.beside : 0;
}
export const samePlace = (a: Ring, b: Ring) => Math.max(shareOn(a, [polygon(b)]), shareOn(b, [polygon(a)])) > PLACES.same;
export const middle = (r: Ring): Pt => centroid(r);
