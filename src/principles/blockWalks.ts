/**
 * Walking routes inside a laid-out block (SPEC Phase 17): what is joined to the public sidewalk, and what is not.
 *
 * Each layout draws its own walks. This checks them the same way for every kind of block: a door, an accessible space or
 * a bay of parking counts only where an unbroken walk, crossings included, leads from it to a street beside the block.
 * It also joins a public walkway that ends at the block to the walks inside. Pure functions.
 */
import { difference, intersection, offset, polygon, polygonArea, pt, totalArea, union, type Polygon, type Pt } from '../geometry/index.ts';
import type { BesideStreet } from './mainStreet.ts';

/** A marked crossing of a drive or aisle: the ground it takes, which is part of the paved area, and the way people walk. */
export interface Crossing { polygon: Polygon; from: Pt; to: Pt; width: number }

export interface WalkReport {
  /** Front doors: how many there are, and how many an unbroken walk reaches. */
  doors: { total: number; reached: number; /** Doors whose only way out is along a shared lane or driveway. */ overLane: number };
  accessible: { total: number; reached: number };
  bays: { total: number; reached: number };
  /** Public walkways that end at the block. */
  links: { total: number; reached: number };
  crossings: number;
  /** What is not joined, in plain words. Empty where everything is. */
  gaps: string[];
}

export interface WalkInput {
  block: Polygon;
  streets: readonly BesideStreet[];
  walkways: readonly Polygon[];
  crossings?: readonly Crossing[];
  doors: readonly Pt[];
  accessible?: readonly Polygon[];
  /** Each bay of parking: an aisle with the rows that open on it. */
  bays?: readonly Polygon[];
  /** Lanes and driveways people also walk on, in a townhouse block. */
  shared?: readonly Polygon[];
  links?: readonly Pt[];
}

/** Drawing tolerance (m), not a standard: pieces this close are joined. */
export const NEAR = 0.15;
const square = (p: Pt, r: number) => polygon([pt(p.x - r, p.y - r), pt(p.x + r, p.y - r), pt(p.x + r, p.y + r), pt(p.x - r, p.y + r)]);
const touches = (a: readonly Polygon[], b: readonly Polygon[]) => a.length > 0 && b.length > 0 && totalArea(intersection([...a], [...b])) > 1e-4;
const distance = (q: Pt, line: readonly Pt[]) => {
  let best = Infinity;
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1]!, b = line[i]!, vx = b.x - a.x, vy = b.y - a.y, l2 = vx * vx + vy * vy, t = l2 ? Math.max(0, Math.min(1, ((q.x - a.x) * vx + (q.y - a.y) * vy) / l2)) : 0;
    best = Math.min(best, Math.hypot(q.x - a.x - vx * t, q.y - a.y - vy * t));
  }
  return best;
};

/** The land just outside the sides of a block that are on a street. */
function streetEdge(block: Polygon, streets: readonly BesideStreet[]): Polygon[] {
  const o = block.outer;
  return o.flatMap((a, i) => {
    const b = o[(i + 1) % o.length]!, l = Math.hypot(b.x - a.x, b.y - a.y), m = pt((a.x + b.x) / 2, (a.y + b.y) / 2);
    if (l < 0.01 || !streets.some((s) => distance(m, s.points) < s.width / 2 + 1.5)) return [];
    const nx = ((b.y - a.y) / l) * NEAR, ny = (-(b.x - a.x) / l) * NEAR;
    return [polygon([pt(a.x + nx, a.y + ny), pt(b.x + nx, b.y + ny), pt(b.x - nx, b.y - ny), pt(a.x - nx, a.y - ny)])];
  });
}

/** The walks, crossings included, that lead to a street. */
export function publicWalks(q: Pick<WalkInput, 'block' | 'streets' | 'walkways' | 'crossings'>): Polygon[] {
  const all = [...q.walkways, ...(q.crossings ?? []).map((c) => c.polygon)];
  if (!all.length) return [];
  const edge = streetEdge(q.block, q.streets);
  return union(offset(all, NEAR)).filter((w) => touches([w], edge));
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function walkReport(q: WalkInput): WalkReport {
  const net = publicWalks(q), bays = q.bays ?? [], accessible = q.accessible ?? [], links = q.links ?? [];
  const doors = { total: q.doors.length, reached: 0, overLane: 0 };
  for (const d of q.doors) if (touches([square(d, 2 * NEAR)], net)) doors.reached++; else if (q.shared?.length && touches([square(d, 2 * NEAR)], [...q.shared])) doors.overLane++;
  const by = (ps: readonly Polygon[]) => ps.filter((p) => touches(offset([p], NEAR), net)).length;
  const r: WalkReport = {
    doors, accessible: { total: accessible.length, reached: by(accessible) }, bays: { total: bays.length, reached: by(bays) },
    links: { total: links.length, reached: links.filter((p) => touches([square(p, 1)], net)).length }, crossings: q.crossings?.length ?? 0, gaps: [],
  };
  const missing = doors.total - doors.reached - doors.overLane;
  if (missing) r.gaps.push(`${plural(missing, 'entrance has', 'entrances have')} no walk to the street.`);
  if (r.accessible.reached < r.accessible.total) r.gaps.push(`${plural(r.accessible.total - r.accessible.reached, 'accessible space is', 'accessible spaces are')} not on a walk to the street.`);
  if (r.bays.reached < r.bays.total) r.gaps.push(`${plural(r.bays.total - r.bays.reached, 'parking area has', 'parking areas have')} no walk to the buildings.`);
  if (r.links.reached < r.links.total) r.gaps.push(`${plural(r.links.total - r.links.reached, 'public walkway stops', 'public walkways stop')} at the block.`);
  return r;
}

/** The bars of a marked crossing, across the way people walk. A drawing symbol, not a pavement marking design. */
export function crossingBars(c: Crossing): Polygon[] {
  const l = Math.hypot(c.to.x - c.from.x, c.to.y - c.from.y), u = pt((c.to.x - c.from.x) / (l || 1), (c.to.y - c.from.y) / (l || 1)), h = c.width / 2, n = Math.max(1, Math.round(l / 1.2)), bar = l / n / 2;
  const at = (s: number, t: number) => pt(c.from.x + u.x * s - u.y * t, c.from.y + u.y * s + u.x * t);
  return Array.from({ length: n }, (_, i) => { const s = (i + 0.25) * 2 * bar; return polygon([at(s, -h), at(s + bar, -h), at(s + bar, h), at(s, h)]); });
}

/** A straight walk of a width between two points. */
export function strip(a: Pt, b: Pt, width: number): Polygon {
  const l = Math.hypot(b.x - a.x, b.y - a.y) || 1, nx = (-(b.y - a.y) / l) * (width / 2), ny = ((b.x - a.x) / l) * (width / 2);
  return polygon([pt(a.x + nx, a.y + ny), pt(a.x - nx, a.y - ny), pt(b.x - nx, b.y - ny), pt(b.x + nx, b.y + ny)]);
}

/** Join public walkways that end at a block to the walks inside it, each by the shortest straight walk clear of buildings, spaces and paving. */
export function joinLinks<T extends { walkways: Polygon[]; yard: Polygon[]; green?: Polygon[]; crossings?: Crossing[] }>(plan: T, q: Pick<WalkInput, 'block' | 'streets'> & { links: readonly Pt[]; width: number }): T {
  let out = plan;
  for (const p of q.links) {
    const net = publicWalks({ ...q, walkways: out.walkways, crossings: out.crossings });
    if (!net.length || touches([square(p, 1)], net)) continue;
    const ends = net.flatMap((w) => w.outer.flatMap((a, i) => { const b = w.outer[(i + 1) % w.outer.length]!, n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 2)); return Array.from({ length: n }, (_, k) => pt(a.x + ((b.x - a.x) * k) / n, a.y + ((b.y - a.y) * k) / n)); }))
      .sort((a, b) => Math.hypot(a.x - p.x, a.y - p.y) - Math.hypot(b.x - p.x, b.y - p.y));
    for (const e of ends) {
      const inside = intersection([strip(p, e, q.width)], [q.block]), free = [...out.yard, ...(out.green ?? []), ...out.walkways];
      if (!inside.length || totalArea(difference(inside, free)) > 1e-3) continue;
      const own = difference(inside, out.walkways).filter((x) => polygonArea(x) > 1e-3);
      out = { ...out, walkways: [...out.walkways, ...own], yard: difference(out.yard, own), ...(out.green ? { green: difference(out.green, own) } : {}) };
      break;
    }
  }
  return out;
}
