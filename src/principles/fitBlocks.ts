/**
 * Kept blocks and the streets round them, fitted to each other (SPEC 6.8). The streets are laid round the blocks as they
 * are. Where that makes streets meet badly, or leaves land beside a block too thin for a lot, the block gives a little:
 * it is squared to the grid, its middle and its size kept, and takes in the thin land up to the streets.
 *
 * Pure functions. The values in FIT are search settings.
 */
import { bounds, bufferLine, centroid, difference, intersection, offset, polygon, polygonArea, pt, rotatePt, totalArea, union, type Polygon, type Pt } from '../geometry/index.ts';
import { filletPolyline } from '../geometry/alignment.ts';
import { SEARCH } from './curvilinear.ts';
import { gridBearing, type StreetLayoutInput } from './hierarchy.ts';
import { layoutAroundKept, type KeptInput, type KeptLayout } from './keptStreets.ts';
import { badMeetings } from './streetMeetings.ts';

export const FIT = {
  /** Thin land beside a block, as a share of its size, before a squared one is tried instead. */
  thin: 0.05,
  /** A block that would lose more than this share of its size by moving clear of the site edge stays as it is. */
  keep: 0.75,
  /** Smaller changes to a block than this are left out (m2). */
  least: 5,
  /** A shape offered for a block is plain while this little of what would close it into a convex one is missing, as a share of its size. */
  hollow: 0.02, /** A point of a suggested outline that changes its area by less than this is left out (m2). */ plain: 0.5,
} as const;

export interface FittedLayout extends KeptLayout {
  /** The kept blocks as laid out, in the order given. */
  kept: Polygon[];
  /** Which of them changed shape. */
  changed: boolean[];
  /** A shape for a block that must stay as it is, that would let the streets meet better: for the person to accept or not. */
  offers: ({ ring: Polygon; bad: [number, number] } | null)[];
}

const largest = (p: readonly Polygon[]) => [...p].sort((a, b) => polygonArea(b) - polygonArea(a))[0];

/** The streets of a layout with their widths, for the meetings test. */
function linesOf(r: KeptLayout, input: StreetLayoutInput, kept: KeptInput) {
  const width = (k: string) => [input.collector, input.local, ...(input.link ? [input.link] : [])].find((c) => c.roadClass === k)?.width ?? input.local.width;
  return [
    ...[...kept.streets, ...(kept.others ?? [])].map((s, i) => ({ id: `K${i}`, points: s.points, shape: filletPolyline([...s.points], s.corner ?? 0), width: s.width })),
    ...r.centrelines.map((c) => ({ id: c.id, points: c.points, shape: filletPolyline([...c.points], c.corner ?? 0), width: width(c.roadClass) })),
  ];
}

/** The block squared to the grid at one bearing: a rectangle of its size and proportions about its middle, clear of the row of lots and the street round the edge. */
export function squared(block: Polygon, site: Polygon, bearing: number, room: number): Polygon {
  const turn = (p: Polygon, a: number) => polygon(p.outer.map((q) => rotatePt(q, a)));
  const own = turn(block, -bearing), b = bounds(own.outer), c = centroid(own.outer), area = polygonArea(block);
  const k = Math.sqrt(area / ((b.maxX - b.minX) * (b.maxY - b.minY))), w = (b.maxX - b.minX) * k, h = (b.maxY - b.minY) * k;
  const clear = largest(offset([turn(site, -bearing)], -room));
  if (!clear) return block;
  const e = bounds(clear.outer), into = (x: number, half: number, lo: number, hi: number) => (hi - lo < 2 * half ? (lo + hi) / 2 : Math.min(hi - half, Math.max(lo + half, x)));
  const x = into(c.x, w / 2, e.minX, e.maxX), y = into(c.y, h / 2, e.minY, e.maxY);
  const box = polygon([pt(x - w / 2, y - h / 2), pt(x + w / 2, y - h / 2), pt(x + w / 2, y + h / 2), pt(x - w / 2, y + h / 2)]);
  const fits = largest(intersection([box], [clear]));
  return fits && polygonArea(fits) >= FIT.keep * area ? turn(fits, bearing) : block;
}

interface Beside { cell: Polygon; near: Polygon[] }

/** The land beside a block that is too thin for a row of lots, and the area between streets it lies in. */
function thinBeside(block: Polygon, open: readonly Polygon[], half: number): Beside | null {
  const cell = largest(open.filter((p) => totalArea(intersection([p], [block])) > 0.5 * polygonArea(block)));
  if (!cell) return null;
  const rest = difference([cell], [block]);
  return { cell, near: difference(rest, offset(offset(rest, -half), half)).filter((p) => polygonArea(p) > FIT.least && totalArea(intersection(offset([p], 0.1), [block])) > 0.1) };
}

/** The block with that land, where it makes a clean shape, and without the corners a street curves across. */
function filled(block: Polygon, { cell, near }: Beside): Polygon {
  const all = largest(offset(offset(union([...offset([block], 0.01), ...offset(near, 0.01)]), -2), 2));
  const inCell = all && largest(intersection([all], [cell]));
  return inCell && !inCell.holes.length && polygonArea(inCell) > polygonArea(block) + FIT.least && !notched(inCell.outer) ? inCell : largest(intersection([block], [cell])) ?? block;
}

/** The shape a block would have with the land beside it that is too thin for a row of lots, or null where there is little of it or the shape would not be a plain one. */
export function takingIn(block: Polygon, open: readonly Polygon[], row: number, least: number): Polygon | null {
  const cell = largest(open.filter((p) => totalArea(intersection([p], [block])) > 0.5 * polygonArea(block)));
  if (!cell) return null;
  // Side by side: where less than a row lies between a side and what stops the land there, the side moves out to it.
  let to = block;
  for (let i = 0, n = to.outer.length; i < n; i++) {
    const a = to.outer[i]!, b = to.outer[(i + 1) % to.outer.length]!, w = Math.hypot(b.x - a.x, b.y - a.y);
    if (w < row) continue;
    const out = pt((b.y - a.y) / w, -(b.x - a.x) / w), at = (p: Pt, d: number) => pt(p.x + out.x * d, p.y + out.y * d);
    const strip = intersection([polygon([a, b, at(b, row), at(a, row)])], [cell]), area = totalArea(strip);
    // Land a full row deep along most of the side is left for lots.
    if (area < FIT.least || area > 0.9 * row * w) continue;
    const next = largest(offset(offset(union([...offset([to], 0.01), ...offset(strip, 0.01)]), -0.5), 0.49)), kept = next && largest(intersection([next], [cell]));
    if (kept && !kept.holes.length && hollow(kept.outer) < FIT.hollow * polygonArea(kept) && totalArea(difference([block], [kept])) < FIT.least && polygonArea(kept) > polygonArea(to) + FIT.least) { to = kept; n = to.outer.length; i = -1; if (to.outer.length > 60) break; }
  }
  return polygonArea(to) >= polygonArea(block) + least ? plain(to, block, cell) : null;
}

/** A shape without the points that make almost no difference to it, still over the whole block and inside the cell. */
function plain(shape: Polygon, block: Polygon, cell: Polygon): Polygon {
  let ring = shape.outer;
  const least = (at: number) => { const n = ring.length, p = ring[(at + n - 1) % n]!, q = ring[at]!, r = ring[(at + 1) % n]!; return Math.abs((q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x)) / 2; };
  for (let i = 0; i < ring.length && ring.length > 3;) {
    const next = polygon(ring.filter((_, k) => k !== i));
    if (least(i) < FIT.plain && totalArea(difference([block], [next])) < 0.05 && totalArea(difference([next], [cell])) < 0.05) { ring = next.outer; i = 0; } else i++;
  }
  return polygon([...ring]);
}

/** The land missing between a ring and the convex shape round it (m2). */
function hollow(ring: readonly Pt[]): number {
  const p = [...ring].sort((a, b) => a.x - b.x || a.y - b.y), half = (l: readonly Pt[]) => l.reduce<Pt[]>((h, q) => { while (h.length > 1 && (h[h.length - 1]!.x - h[h.length - 2]!.x) * (q.y - h[h.length - 2]!.y) - (h[h.length - 1]!.y - h[h.length - 2]!.y) * (q.x - h[h.length - 2]!.x) <= 0) h.pop(); h.push(q); return h; }, []);
  return polygonArea(polygon([...half(p).slice(0, -1), ...half([...p].reverse()).slice(0, -1)])) - polygonArea(polygon([...ring]));
}

/** Does a ring turn inward anywhere? */
function notched(ring: readonly Pt[]): boolean {
  const n = ring.length, turns = ring.map((q, i) => { const p = ring[(i + n - 1) % n]!, r = ring[(i + 1) % n]!, u = { x: q.x - p.x, y: q.y - p.y }, v = { x: r.x - q.x, y: r.y - q.y }; return Math.atan2(u.x * v.y - u.y * v.x, u.x * v.x + u.y * v.y); });
  return turns.some((t) => t > 0.05) && turns.some((t) => t < -0.05);
}

/** `exact`: blocks whose outline is fixed. They are never changed; what would help is offered. `sized`: blocks that take in no land. */
export function layoutFittingBlocks(input: StreetLayoutInput, kept: KeptInput, minAngle: number, exact: readonly boolean[] = [], sized: readonly boolean[] = []): FittedLayout {
  const half = (input.lotDepth * (1 - SEARCH.squeeze)) / 2, blocks = [...kept.blocks];
  const inArea = (r: KeptLayout, b: Polygon) => !r.area || totalArea(intersection([r.area], [b])) > 0;
  const lay = (now: Polygon[]) => {
    const r = layoutAroundKept(input, { ...kept, blocks: now }), lines = linesOf(r, input, kept), rows = union(lines.flatMap((l) => bufferLine(l.shape, l.width / 2)));
    const open = difference([input.site], [...rows, ...(input.noBuild ?? []), ...(input.reserved ?? []), ...(r.blocks ?? []).map((b) => b.polygon)]);
    const beside = now.map((b, i) => (inArea(r, b) ? thinBeside(b, difference(open, now.filter((_, j) => j !== i)), half) : null));
    const thin = beside.reduce((s, x, i) => Math.max(s, x ? totalArea(x.near) / polygonArea(blocks[i]!) : 0), 0);
    return { r, bad: badMeetings(lines, minAngle).length, thin, now, beside };
  };
  const first = lay(blocks);
  let best = first, wish: ReturnType<typeof lay> | null = null;
  if (blocks.length && first.r.centrelines.length && (first.bad || first.thin > FIT.thin)) {
    const a = gridBearing(input.site, input.grid!, input.accessPoints), room = input.lotDepth + input.local.width;
    const square = (all: boolean) => blocks.map((b, i) => (inArea(first.r, b) && (all || !exact[i]) ? squared(b, input.site, a, room) : b));
    const better = (x: ReturnType<typeof lay>, y: ReturnType<typeof lay>) => x.r.centrelines.length > 0 && (x.bad < y.bad || (x.bad === y.bad && x.thin < y.thin));
    if (blocks.some((_, i) => !exact[i])) { const next = lay(square(false)); if (better(next, first)) best = next; }
    // A fixed shape is worth asking about only where streets meet badly because of it.
    if (exact.some(Boolean) && best.bad) { const next = lay(square(true)); if (next.r.centrelines.length && next.bad < best.bad) wish = next; }
  }
  // A squared block takes in what thin land is left beside it. One that keeps its own shape keeps it exactly.
  const done = best === first ? blocks : best.now.map((b, i) => (best.beside[i] && !exact[i] && !sized[i] ? filled(b, best.beside[i]!) : b));
  const moved = (b: Polygon, i: number) => totalArea(difference([b], [blocks[i]!])) + totalArea(difference([blocks[i]!], [b])) > FIT.least;
  return { ...best.r, kept: done, changed: done.map(moved), offers: blocks.map((_, i) => (wish && exact[i] && moved(wish.now[i]!, i) ? { ring: wish.now[i]!, bad: [best.bad, wish.bad] } : null)) };
}
