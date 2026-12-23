/**
 * The siting plan of one lot (SPEC 7.6): its house label and the distances a house siting plan gives, measured from the
 * lot lines by their role. Pure.
 */
import type { Pt } from '../geometry/index.ts';
import type { House, HouseLot } from './houses.ts';

export type SitingId = 'porch' | 'wall' | 'garage' | 'yard' | 'left' | 'right' | 'rear';
/** A distance between the house and a lot line, with the two points it was measured between. `required` is the by-law yard there. */
export interface SitingMeasure { id: SitingId; title: string; value: number; from: Pt; to: Pt; required?: number }

/** `Lot 34 | 9.5-1 | Elev B | REV | 2-car R | 9.5 x 15.2`: plan, front, mirrored or not, garage and size. */
export const houseLabel = (h: House, number: number): string =>
  [`Lot ${number}`, h.model, `Elev ${h.elevation}`, ...(h.garageSide === 'right' ? ['REV'] : []), `${h.cars}-car ${h.access === 'lane' ? 'lane ' : ''}${h.garageSide === 'left' ? 'L' : 'R'}`, `${h.width.toFixed(1)} x ${h.depth.toFixed(1)}`].join(' | ');

const nearest = (p: Pt, a: Pt, b: Pt): Pt => {
  const dx = b.x - a.x, dy = b.y - a.y, t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
  return { x: a.x + dx * t, y: a.y + dy * t };
};
/** The shortest way from an outline to some lines: at a corner of one or the other. */
function gap(ring: readonly Pt[], lines: readonly { a: Pt; b: Pt; setback: number }[]): { value: number; from: Pt; to: Pt; setback: number } | null {
  let best: { value: number; from: Pt; to: Pt; setback: number } | null = null, setback = 0;
  const take = (from: Pt, to: Pt) => { const value = Math.hypot(to.x - from.x, to.y - from.y); if (!best || value < best.value - 1e-9) best = { value, from, to, setback }; };
  for (const l of lines) { setback = l.setback; ring.forEach((p, i) => {
    const q = ring[(i + 1) % ring.length]!;
    take(p, nearest(p, l.a, l.b));
    // From the middle of a wall too, so a parallel wall is measured where a reader looks for it.
    const m = { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 };
    take(m, nearest(m, l.a, l.b));
    for (const e of [l.a, l.b]) take(nearest(e, p, q), e);
  }); }
  return best;
}

export function sitingMeasures(lot: HouseLot, h: House): SitingMeasure[] {
  const right = { x: -h.facing.y, y: h.facing.x }, o = lot.polygon.outer, mid = { x: o.reduce((s, p) => s + p.x, 0) / o.length, y: o.reduce((s, p) => s + p.y, 0) / o.length };
  const across = (p: Pt) => (p.x - mid.x) * right.x + (p.y - mid.y) * right.y, centre = (h.footprint.outer.reduce((s, p) => s + across(p), 0)) / h.footprint.outer.length;
  const front = lot.lines.filter((l) => l.role === 'front'), rear = lot.lines.filter((l) => l.role === 'rear'), sides = lot.lines.filter((l) => l.role === 'interiorSide' || l.role === 'exteriorSide' || l.role === 'secondFront');
  const on = (s: 1 | -1) => sides.filter((l) => (across({ x: (l.a.x + l.b.x) / 2, y: (l.a.y + l.b.y) / 2 }) - centre) * s > 0);
  const out: SitingMeasure[] = [];
  const add = (id: SitingId, title: string, ring: readonly Pt[], lines: readonly { a: Pt; b: Pt; setback: number }[]) => {
    const g = gap(ring, lines);
    if (!g) return;
    const { setback, ...rest } = g;
    // The yard of the line it was measured to: one side can hold a side line and the rounded corner of two streets.
    out.push({ id, title, ...rest, ...(id === 'garage' || id === 'yard' ? {} : { required: setback }) });
  };
  if (h.entrance === 'front') add('porch', 'Front lot line to porch', h.porch.outer, front);
  add('wall', 'Front lot line to house', h.footprint.outer, front);
  if (h.access === 'street') add('garage', 'Front lot line to garage door', h.garage.outer, front);
  else {
    // On a lane the garage stands behind the yard and opens straight onto the lane.
    add('garage', 'Lane to garage door', h.garage.outer, lot.lines.filter((l) => l.lane));
    add('yard', 'House to garage', h.footprint.outer, h.garage.outer.map((a, i) => ({ a, b: h.garage.outer[(i + 1) % h.garage.outer.length]!, setback: 0 })));
  }
  // Left and right as seen from the street.
  add('left', 'Left side', h.footprint.outer, on(-1));
  add('right', 'Right side', h.footprint.outer, on(1));
  add('rear', 'Rear yard', h.footprint.outer, rear);
  return out;
}
