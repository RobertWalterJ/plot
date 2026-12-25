/**
 * The part of a large shape that can matter near a place. A street network has thousands of corners, and a lot only
 * reads the few beside it: measuring each lot against the whole network made every lot slower the larger the site.
 *
 * A run of a ring's corners that all lie beyond one side of a box is replaced by its first and last corner. The ring
 * then winds round every point inside the box exactly as before, and its edges inside the box are the same edges, so
 * a point test in the box, or an overlap with a shape in the box, gives the same answer.
 */
import { bounds, type Polygon, type Pt } from './index.ts';

export interface Box { minX: number; minY: number; maxX: number; maxY: number }

export function trimRing(ring: readonly Pt[], box: Box): Pt[] {
  const side = (p: Pt) => (p.x < box.minX ? 1 : 0) | (p.x > box.maxX ? 2 : 0) | (p.y < box.minY ? 4 : 0) | (p.y > box.maxY ? 8 : 0);
  const out: Pt[] = [];
  let shared = 0, run = 0;
  for (const p of ring) {
    const s = side(p), both = run ? shared & s : 0;
    if (both) {
      if (run >= 2) out[out.length - 1] = p; else out.push(p);
      shared = both; run++;
    } else { out.push(p); shared = s; run = 1; }
  }
  return out;
}

/** Size of the squares the kept parts are filed by (m), and the least corners worth trimming: search settings. */
const TILE = 20, WORTH = 48;
const tiles = new WeakMap<readonly Polygon[], { corners: number; boxes: Box[]; parts: Map<string, readonly Polygon[]> }>();

/** The polygons trimmed to what matters within a box. The list must not be changed afterwards: its parts are kept by it. */
export function nearby(polys: readonly Polygon[], box: Box): readonly Polygon[] {
  let t = tiles.get(polys);
  if (!t) tiles.set(polys, t = { corners: polys.reduce((s, p) => s + p.outer.length + p.holes.reduce((h, r) => h + r.length, 0), 0), boxes: polys.map((p) => bounds(p.outer)), parts: new Map() });
  if (t.corners < WORTH) return polys;
  const x0 = Math.floor(box.minX / TILE), y0 = Math.floor(box.minY / TILE), x1 = Math.floor(box.maxX / TILE), y1 = Math.floor(box.maxY / TILE);
  const key = `${x0},${y0},${x1},${y1}`, had = t.parts.get(key);
  if (had) return had;
  // Half a tile more than the squares, so nothing on the edge of a square is cut fine.
  const m = TILE / 2, b: Box = { minX: x0 * TILE - m, minY: y0 * TILE - m, maxX: (x1 + 1) * TILE + m, maxY: (y1 + 1) * TILE + m };
  const part = polys.filter((_, i) => { const q = t.boxes[i]!; return q.maxX >= b.minX && q.minX <= b.maxX && q.maxY >= b.minY && q.minY <= b.maxY; })
    .map((p) => ({ outer: trimRing(p.outer, b), holes: p.holes.map((h) => trimRing(h, b)) }));
  t.parts.set(key, part);
  return part;
}
