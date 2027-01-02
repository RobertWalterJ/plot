/**
 * How far back from its street a lot runs, and the land it has past the depth wanted (SPEC 26.16). A lot's `depth` is read
 * square to its front, near it, so a lot that turns behind its neighbours reads as shallow as they are. This is read from the
 * lot's own outline, and is the one measure of it: the note on a lot, the account of the land and a redesign all use it.
 */
import { closestOnSegment, difference, offsetRound, polygon, totalArea, type Polygon, type Pt } from '../../geometry/index.ts';
import type { Lot } from './index.ts';

type Of = Pick<Lot, 'polygon' | 'lines'>;
/** Half the width given to a front line so that it can be offset as a shape (m), and the error allowed in the arc of that offset (m): measuring tolerances. */
const HAIR = 0.001, ARC = 0.05;
const fronts = (l: Of) => l.lines.filter((x) => x.role === 'front');
/** The farthest any corner of the lot is from its front line (m), or null where it has none. */
export function reachOf(l: Of): number | null {
  const f = fronts(l); if (!f.length) return null;
  return Math.max(0, ...l.polygon.outer.map((p) => Math.min(...f.map((x) => closestOnSegment(p, x.a, x.b).dist))));
}
/** The land of a lot farther than `most` from its front line. */
export function landPast(l: Of, most: number): Polygon[] {
  const reach = reachOf(l); if (reach === null || !Number.isFinite(most) || reach <= most + ARC) return [];
  const near = fronts(l).flatMap(({ a, b }): Polygon[] => {
    const n = Math.hypot(b.x - a.x, b.y - a.y); if (n < HAIR) return [];
    const ux = ((b.x - a.x) / n) * HAIR, uy = ((b.y - a.y) / n) * HAIR, at = (p: Pt, s: number): Pt => ({ x: p.x - s * uy, y: p.y + s * ux });
    return offsetRound([polygon([at(a, -1), at(b, -1), at(b, 1), at(a, 1)])], most, ARC);
  });
  return near.length ? difference([l.polygon], near) : [];
}
export const pastArea = (l: Of, most: number): number => totalArea(landPast(l, most));
/** The land within a depth of any street, worked out once for the streets of a layout. */
const reached = new WeakMap<readonly Polygon[], { most: number; land: Polygon[] }>();
function nearStreets(row: readonly Polygon[], most: number): Polygon[] {
  const had = reached.get(row); if (had && had.most === most) return had.land;
  const land = offsetRound([...row], most + ARC, ARC); reached.set(row, { most, land }); return land;
}
/** The land of a lot farther than a depth from its own front and from every street (m2). A lot wider at the back than its front line is not deeper for it. */
export function pastStreets(l: Of, row: readonly Polygon[], most: number): number {
  const past = landPast(l, most); return totalArea(past) > PAST ? totalArea(difference(past, nearStreets(row, most))) : 0;
}
const edges = new WeakMap<readonly Polygon[], [Pt, Pt][]>();
/** Whether every corner of an outline is within a depth of one straight edge of a street. All of its land is then, so none of it can be past that depth: a quick answer for most lots, before its front is known. */
export function besideStreet(p: Polygon, row: readonly Polygon[], most: number): boolean {
  let all = edges.get(row); if (!all) edges.set(row, all = row.flatMap((r) => [r.outer, ...r.holes]).flatMap((ring) => ring.map((a, i): [Pt, Pt] => [a, ring[(i + 1) % ring.length]!])));
  return all.some(([a, b]) => p.outer.every((q) => closestOnSegment(q, a, b).dist <= most));
}
/** Land past a fixed depth smaller than this is the error of the measure and not land (m2). */
export const PAST = 1;
