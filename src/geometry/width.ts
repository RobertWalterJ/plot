/**
 * How wide a piece of land is at its widest place, and whether anything of it is more than rounding (SPEC 26.14).
 *
 * The width at a place is that of the largest circle that fits there. Twice the area over the outline is not it: that is an
 * average, and a pocket a person could stand in, at the end of a hair 600 m long, averages out to a hair. Land is therefore
 * tried with a circle: trimmed all round by half a width, what is left is every place at least that wide. Pure functions.
 */
import { bounds, intersection, offset, offsetRound, polygonArea, type Polygon } from './index.ts';

/**
 * The widest that rounding can leave (m). Every boolean operation puts coordinates on a grid of a millionth of a metre, so one
 * moves a line by at most 0.7 of a millionth, and a shape that has been through a dozen of them by under a hundredth of a
 * millimetre each side. Between two lines each that far out, or in the corner where several meet, however sharp, no circle
 * wider than twice that fits. Rounding along a kilometre of street and a real hole can have the same area, and the same width
 * on average, but not the same widest place. What is wider than this somewhere is a real error, however small.
 */
export const ROUNDING_WIDTH = 2e-5;

/**
 * The smallest piece of land the generators carry on with (m2): a square millimetre. Smaller ones, the corner a line cuts off
 * where it passes within a hair of another, are dropped as they arise. That is a choice, not rounding: such a piece can be a tenth
 * of a millimetre wide. The land check still finds and counts each one; it is only not held against a layout (`worsened`).
 */
export const DROPPED = 1e-6;

/** Shapes are enlarged for the trial, so that the grid of the polygon library is a thousandth of what is being told apart. */
const UP = 1024;
const scaled = (p: Polygon, by: number, x: number, y: number): Polygon => { const f = (r: Polygon['outer']) => r.map((q) => ({ x: (q.x + x) * by, y: (q.y + y) * by })); return { outer: f(p.outer), holes: p.holes.map(f) }; };
/** The places a circle this wide fits, as the land its middle can be on, enlarged and moved to the corner of its box. */
const middles = (p: Polygon, width: number): { at: Polygon[]; x: number; y: number } => {
  if (p.outer.length < 3) return { at: [], x: 0, y: 0 };
  const b = bounds(p.outer), r = (width / 2) * UP;
  return { at: b.maxX - b.minX < width || b.maxY - b.minY < width ? [] : offsetRound([scaled(p, UP, -b.minX, -b.minY)], -r, r / 1000), x: b.minX, y: b.minY };
};
/** The area of a piece (m2) read from the corner of its box. Read from map coordinates, millions of metres out, the sums round to half a thousandth of a square metre: more than all of what is measured here. */
export const areaHere = (p: Polygon): number => { if (p.outer.length < 3) return 0; const b = bounds(p.outer); return polygonArea(scaled(p, 1, -b.minX, -b.minY)); };
const outline = (p: Polygon) => [p.outer, ...p.holes].reduce((s, r) => s + r.reduce((l, a, i) => { const b = r[(i + 1) % r.length]!; return l + Math.hypot(b.x - a.x, b.y - a.y); }, 0), 0);
/** The average width: never more than the widest place where the land has no hole in it, so a quick yes. */
const average = (p: Polygon) => { const l = outline(p); return l > 0 ? (2 * areaHere(p)) / l : 0; };

/** Whether no place on it is as wide as this: a line, not land. */
export const isLine = (p: Polygon, width: number = ROUNDING_WIDTH): boolean => p.outer.length < 3 || ((p.holes.length > 0 || average(p) <= width * 1.01) && !middles(p, width).at.length);

/** The width of its widest place (m), to a hundredth part. Nothing is told apart below a tenth of the polygon library's grid. */
export function widest(p: Polygon): number {
  if (p.outer.length < 3) return 0;
  const b = bounds(p.outer); let lo = Math.max(1e-7, p.holes.length ? 0 : average(p) * 0.99), hi = Math.min(b.maxX - b.minX, b.maxY - b.minY);
  if (!(hi > lo)) return Math.max(0, hi);
  // The first tries go by doublings from the average, which is close for a strip.
  for (let w = lo * 2; w < hi; w *= 2) { if (middles(p, w).at.length) lo = w; else { hi = w; break; } }
  while (hi / lo > 1.01) { const w = Math.sqrt(lo * hi); if (middles(p, w).at.length) lo = w; else hi = w; }
  return lo;
}

/** The parts of it that are wider than this, each by itself, without the hair that joins them; and the area of that hair. */
export function widePlaces(p: Polygon, width: number = ROUNDING_WIDTH): { places: Polygon[]; hair: number } {
  const area = Math.max(0, areaHere(p)), { at, x, y } = middles(p, width);
  if (!at.length) return { places: [], hair: area };
  const found = intersection(offset(at, width * UP).map((q) => scaled(scaled(q, 1 / UP, 0, 0), 1, x, y)), [p]).filter((q) => !isLine(q, width / 2)), hair = area - found.reduce((n, q) => n + areaHere(q), 0);
  // All of it: the outline as it was, not as it comes back from the trial.
  return found.length === 1 && hair < width * width ? { places: [p], hair: 0 } : { places: found, hair: Math.max(0, hair) };
}
