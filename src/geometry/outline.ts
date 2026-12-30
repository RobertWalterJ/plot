/**
 * Whether an outline can be used as land, and if not, what is wrong with it in words a person can act on (SPEC 26.14). One
 * test for every outline that comes in: drawn, dragged, typed, imported or opened from a file. It mends nothing. An outline
 * wound either way, with a corner given twice, or pinched together at one corner is sound. Pure functions.
 */
import { misread, polygon, totalArea, union, type Pt } from './index.ts';
import { widePlaces } from './width.ts';

/** Furthest a coordinate may lie from the origin (m): past the largest northing or easting of the projected systems plans are drawn in. */
export const FURTHEST = 2.1e7;
/** Furthest a site may reach across (m). A site is a few hundred metres to a few kilometres; one past this was drawn in other units, and laying it out would run the browser out of memory. */
export const WIDEST_SITE = 10_000;

export type OutlineProblemKind = 'number' | 'corners' | 'far' | 'size' | 'crossed' | 'flat';
export interface OutlineProblem { kind: OutlineProblemKind; text: string; /** Where to look, if there is a place. */ at?: Pt }

const isNumber = (p: Pt | null | undefined): p is Pt => typeof p?.x === 'number' && typeof p.y === 'number' && Number.isFinite(p.x) && Number.isFinite(p.y);
/** The first point that has no position, counted from 1, or 0 where all have one. */
export const unplaced = (points: readonly unknown[]): number => points.findIndex((p) => !isNumber(p as Pt)) + 1;
const km = (m: number) => `${Math.round(m / 1000).toLocaleString('en-CA')} km`;

/** What is wrong with where a line or an outline lies, whatever its shape. */
export function placeProblem(points: readonly unknown[], name: string, part = 'corner'): OutlineProblem | null {
  const n = unplaced(points);
  if (n) return { kind: 'number', text: `${name} has no position for ${part} ${n}.` };
  const ps = points as readonly Pt[], xs = ps.map((p) => p.x), ys = ps.map((p) => p.y), across = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
  if (ps.some((p) => Math.abs(p.x) > FURTHEST || Math.abs(p.y) > FURTHEST)) return { kind: 'far', text: `${name} lies outside any map coordinate system. Check its coordinate system and units: Plot works in metres.` };
  return across > WIDEST_SITE ? { kind: 'size', text: `${name} is ${km(across)} across, and Plot works on sites up to ${km(WIDEST_SITE)}. Check its units: Plot works in metres.` } : null;
}

/** Where two sides of an outline cross, the first such pair, with the corners they run between counted from 1. */
function crossing(ring: readonly Pt[]): { a: number; b: number; at: Pt } | null {
  const n = ring.length, turn = (p: Pt, q: Pt, r: Pt) => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
  for (let i = 0; i < n; i++) for (let j = i + 2; j < n; j++) {
    if (i === 0 && j === n - 1) continue;
    const a = ring[i]!, b = ring[i + 1]!, c = ring[j]!, d = ring[(j + 1) % n]!, s = turn(c, d, a), t = turn(c, d, b);
    if (s * t < 0 && turn(a, b, c) * turn(a, b, d) < 0) { const k = s / (s - t); return { a: i + 1, b: j + 1, at: { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k } }; }
  }
  return null;
}

/** What is wrong with an outline, or null where it is one piece of land gone round once. */
export function outlineProblem(ring: readonly Pt[], name = 'The site outline'): OutlineProblem | null {
  if (ring.length < 3) return { kind: 'corners', text: `${name} needs at least three corners.` };
  const place = placeProblem(ring, name); if (place) return place;
  // The land it goes round twice or the wrong way, by the same reading as the land check, so the two agree on every outline.
  const p = polygon([...ring]), twice = misread(p).flatMap((x) => widePlaces(x).places);
  if (twice.length) {
    const x = crossing(ring), side = (i: number) => `the side from corner ${i} to corner ${(i % ring.length) + 1}`;
    return x ? { kind: 'crossed', at: x.at, text: `${name} crosses itself: ${side(x.a)} crosses ${side(x.b)}. Move or remove a corner so that no two sides cross.` }
      : { kind: 'crossed', at: twice[0]!.outer[0]!, text: `${name} goes round some of its land twice. Move or remove a corner so that it goes round once.` };
  }
  return totalArea(union([p])) > 0 ? null : { kind: 'flat', text: `${name} has no land inside it: its corners lie on one line.` };
}

/** Stops a layout before it starts where the site is not sound, with the reason. A site not drawn yet is left to the caller. */
export function requireSound(ring: readonly Pt[]): void {
  const p = ring.length ? outlineProblem(ring) : null;
  if (p) throw new UnsoundOutline(p);
}
/** Thrown in place of a plan. Its message is for the person as it stands. */
export class UnsoundOutline extends Error {
  readonly problem: OutlineProblem;
  constructor(problem: OutlineProblem) { super(problem.text); this.name = 'UnsoundOutline'; this.problem = problem; }
}
