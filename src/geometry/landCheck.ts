/**
 * Whether pieces of land make up a site exactly (SPEC 26.14): no two over each other, none of the site left out, none
 * beyond it. The three are measured apart, on the shapes themselves. A total that balances proves none of them: an
 * overlap and a gap of one size cancel. Pure functions; nothing is mended here.
 */
import { bounds, difference, intersection, polygonArea, totalArea, union, type Polygon } from './index.ts';

/**
 * The widest strip that rounding can leave (m). Every boolean operation puts coordinates on a grid of a millionth of a
 * metre, so one moves a line by at most 0.7 of a millionth, and a shape that has been through a few dozen of them by under
 * a hundredth of a millimetre each side. A strip is judged by its width, not its area: rounding along a kilometre of street
 * and a real hole can have the same area, never the same width. What is wider than this is a real error, however small.
 */
export const ROUNDING_WIDTH = 2e-5;

export interface LandPiece { /** What it is called on the plan. */ name: string; polygon: Polygon }
export type LandFaultKind = 'overlap' | 'gap' | 'outside' | 'crossed';
export interface LandFault { kind: LandFaultKind; polygon: Polygon; area: number; /** Twice the area over the outline (m). */ width: number; /** The pieces it concerns, by place in the list. */ of: number[] }
export interface LandCheck {
  /** Real errors, the largest of each kind first. Empty where the pieces make up the land exactly. */
  faults: LandFault[];
  /** What rounding left: strips, their area in all (m2) and the widest (m). Reported so the limit can be seen to hold. */
  rounding: { strips: number; area: number; width: number };
}

const outline = (p: Polygon) => [p.outer, ...p.holes].reduce((s, r) => s + r.reduce((l, a, i) => { const b = r[(i + 1) % r.length]!; return l + Math.hypot(b.x - a.x, b.y - a.y); }, 0), 0);
/** How wide a strip is, taken over its length (m): twice its area over its outline. */
export const stripWidth = (p: Polygon): number => { const l = outline(p); return l > 0 ? (2 * polygonArea(p)) / l : 0; };

const ORDER: readonly LandFaultKind[] = ['crossed', 'overlap', 'outside', 'gap'];

export function landCheck(site: readonly Polygon[], pieces: readonly LandPiece[]): LandCheck {
  const faults: LandFault[] = [], rounding = { strips: 0, area: 0, width: 0 };
  const note = (kind: LandFaultKind, ps: readonly Polygon[], of: number[]) => { for (const polygon of ps) {
    const area = polygonArea(polygon), width = stripWidth(polygon);
    if (width > ROUNDING_WIDTH) faults.push({ kind, polygon, area, width, of });
    else { rounding.strips++; rounding.area += Math.max(0, area); rounding.width = Math.max(rounding.width, width); }
  } };
  const all = pieces.map((p) => p.polygon), box = all.map((p) => (p.outer.length ? bounds(p.outer) : null));
  // An outline that crosses itself encloses other land than its area says.
  all.forEach((p, i) => { const own = union([p]); if (Math.abs(totalArea(own) - polygonArea(p)) > ROUNDING_WIDTH * outline(p)) faults.push({ kind: 'crossed', polygon: p, area: Math.abs(totalArea(own) - polygonArea(p)), width: stripWidth(p), of: [i] }); });
  // Each pair whose boxes meet, found by sweeping from the left.
  const order = all.map((_, i) => i).filter((i) => box[i]).sort((a, b) => box[a]!.minX - box[b]!.minX || a - b);
  let open: number[] = [];
  for (const i of order) {
    const b = box[i]!; open = open.filter((k) => box[k]!.maxX > b.minX);
    for (const k of open) if (box[k]!.minY < b.maxY && box[k]!.maxY > b.minY) note('overlap', intersection([all[k]!], [all[i]!]), [k, i].sort((x, y) => x - y));
    open.push(i);
  }
  note('gap', difference(site, all), []);
  for (const polygon of difference(all, site)) note('outside', [polygon], stripWidth(polygon) > ROUNDING_WIDTH ? all.flatMap((p, i) => (totalArea(intersection([p], [polygon])) > 0 ? [i] : [])) : []);
  faults.sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind) || b.area - a.area);
  return { faults, rounding };
}
