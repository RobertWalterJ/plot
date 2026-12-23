/**
 * Measuring on the plan, in every view: a run of points gives lengths and
 * bearings, and closing it gives an area. Points snap to what is drawn.
 * Pure functions; the canvas and the readout share them.
 */
import { closestOnSegment, polygonArea, type Pt } from '../geometry/index.ts';
import { azimuthDeg, distance, formatQuadrant } from '../drafting/cogo.ts';
import type { Drawing } from '../drafting/drawing.ts';
import { snapToSegments } from './streets.ts';

/** `closed`: the points ring an area. `done`: finished, and shown until the next click or Esc. */
export interface MeasureState { points: Pt[]; closed: boolean; done: boolean }
export const newMeasure = (points: Pt[] = []): MeasureState => ({ points, closed: false, done: false });

export type SnapKind = 'corner' | 'square' | 'line' | 'none';
export interface MeasureSnap { pt: Pt; kind: SnapKind }
export type Segment = readonly [Pt, Pt];

/** The edges of rings, as segments to snap to. */
export const ringSegments = (rings: readonly (readonly Pt[])[]): Segment[] =>
  rings.flatMap((r) => r.map((a, i) => [a, r[(i + 1) % r.length]!] as const));

/** The lines of a drafted plan, as segments to snap to. Text is left out. */
export function drawingSegments(d: Drawing): Segment[] {
  const out: Segment[] = [];
  for (const e of d.entities) {
    if (e.kind === 'line') out.push([e.a, e.b]);
    else if (e.kind === 'polyline') for (let i = 0; i + (e.closed ? 0 : 1) < e.points.length; i++) out.push([e.points[i]!, e.points[(i + 1) % e.points.length]!]);
  }
  return out;
}

/** The nearest corner within `tol` metres, then the point square to `from` on a line, then the nearest point on a line. */
export function measureSnap(p: Pt, segs: readonly Segment[], tol: number, from?: Pt): MeasureSnap {
  let best: Pt | null = null, bestD = tol;
  const near: Segment[] = [];
  for (const s of segs) {
    for (const c of s) { const d = distance(c, p); if (d <= bestD) { best = c; bestD = d; } }
    if (closestOnSegment(p, s[0], s[1]).dist <= tol) near.push(s);
  }
  if (best) return { pt: best, kind: 'corner' };
  if (from) {
    for (const [a, b] of near) {
      const l2 = (b.x - a.x) ** 2 + (b.y - a.y) ** 2;
      if (l2 === 0) continue;
      const t = ((from.x - a.x) * (b.x - a.x) + (from.y - a.y) * (b.y - a.y)) / l2;
      const foot = { x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y) };
      if (t >= 0 && t <= 1 && distance(foot, p) <= tol && distance(foot, from) > tol) return { pt: foot, kind: 'square' };
    }
  }
  const on = snapToSegments(p, near, tol);
  return on ? { pt: on, kind: 'line' } : { pt: p, kind: 'none' };
}

export interface MeasureResult { lengths: number[]; total: number; bearing: string | null; area: number | null }

/** Lengths of each leg, their total (the perimeter when closed), the bearing of a single line and the area of a closed run. */
export function measureResult(m: Pick<MeasureState, 'points' | 'closed'>): MeasureResult {
  const p = m.points, n = p.length, lengths: number[] = [];
  for (let i = 0; i + (m.closed ? 0 : 1) < n; i++) lengths.push(distance(p[i]!, p[(i + 1) % n]!));
  return {
    lengths, total: lengths.reduce((a, b) => a + b, 0),
    bearing: n === 2 && lengths[0]! > 0 ? formatQuadrant(azimuthDeg(p[0]!, p[1]!)) : null,
    area: m.closed && n >= 3 ? polygonArea({ outer: p, holes: [] }) : null,
  };
}

const commas = (s: string) => s.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
export const metres = (v: number): string => `${v.toFixed(2)} m`;
/** Square metres, with hectares once it is a block or more. */
export const areaText = (v: number): string => `${commas(v.toFixed(0))} m\u00b2${v >= 5000 ? ` (${(v / 10_000).toFixed(2)} ha)` : ''}`;

/** The measurement in words, as shown and as copied. */
export function measureText(m: Pick<MeasureState, 'points' | 'closed'>): string {
  const r = measureResult(m);
  if (r.area !== null) return `Area ${areaText(r.area)}, perimeter ${metres(r.total)}`;
  if (!r.lengths.length) return '';
  return r.lengths.length === 1 ? `${metres(r.total)}${r.bearing ? `, ${r.bearing}` : ''}` : `${metres(r.total)} in ${r.lengths.length} legs`;
}
