/**
 * Street alignments: a centreline as a chain of tangents (straight lines) and
 * circular curves, each element starting where the last one ends, with the
 * same direction there (tangent continuous). Spirals can be added later as a
 * third element kind.
 *
 * Pure geometry in metres. Nothing here knows a standard: radii are inputs.
 */
import { pt, type Pt } from './index.ts';

export interface LineElement { kind: 'line'; a: Pt; b: Pt; length: number }
export interface ArcElement {
  kind: 'arc';
  a: Pt;
  b: Pt;
  centre: Pt;
  radius: number;
  /** Angle of the start point seen from the centre, radians. */
  start: number;
  /** Signed sweep: positive turns left (counter-clockwise), negative turns right. */
  sweep: number;
  length: number;
}
export type AlignmentElement = LineElement | ArcElement;
export interface Alignment { elements: AlignmentElement[] }

const TAU = Math.PI * 2;
const sub = (a: Pt, b: Pt) => pt(a.x - b.x, a.y - b.y);
const len = (v: Pt) => Math.hypot(v.x, v.y);
const unit = (v: Pt) => { const l = len(v) || 1; return pt(v.x / l, v.y / l); };
const cross = (a: Pt, b: Pt) => a.x * b.y - a.y * b.x;
const dot = (a: Pt, b: Pt) => a.x * b.x + a.y * b.y;

const line = (a: Pt, b: Pt): LineElement => ({ kind: 'line', a, b, length: len(sub(b, a)) });

function arcOf(a: Pt, b: Pt, centre: Pt, radius: number, sweep: number): ArcElement {
  return { kind: 'arc', a, b, centre, radius, start: Math.atan2(a.y - centre.y, a.x - centre.x), sweep, length: radius * Math.abs(sweep) };
}

export interface FilletResult {
  alignment: Alignment;
  /** Corners where the requested radius did not fit between its neighbours and was reduced. */
  reduced: { vertex: number; requested: number; applied: number }[];
}

/**
 * Round the corners of a sketched polyline with circular arcs of `radius`.
 * Each arc is tangent to both straight pieces. Where two corners are too
 * close for the full radius, both are reduced together so the arcs just meet.
 * The first and last points stay where they are. `radius` may be a number or
 * a function of the vertex index (for a different radius at each corner).
 */
export function fillet(points: readonly Pt[], radius: number | ((vertex: number) => number)): FilletResult {
  const P = points.filter((p, i) => i === 0 || len(sub(p, points[i - 1]!)) > 1e-9);
  const n = P.length;
  if (n < 2) return { alignment: { elements: [] }, reduced: [] };
  const rOf = (i: number) => (typeof radius === 'number' ? radius : radius(i));

  // Desired tangent length at each interior vertex: t = r tan(deflection / 2).
  const u: Pt[] = [];
  for (let i = 0; i + 1 < n; i++) u.push(unit(sub(P[i + 1]!, P[i]!)));
  const defl = new Array<number>(n).fill(0);
  const want = new Array<number>(n).fill(0);
  for (let i = 1; i < n - 1; i++) {
    const d = Math.atan2(cross(u[i - 1]!, u[i]!), dot(u[i - 1]!, u[i]!));
    defl[i] = d;
    const r = rOf(i);
    // A straight-through vertex needs no arc; a full reversal has no finite fillet.
    if (r > 0 && Math.abs(d) > 1e-9 && Math.abs(d) < Math.PI - 1e-6) want[i] = r * Math.tan(Math.abs(d) / 2);
  }
  // Fit: the two tangents on a segment must not exceed its length, so scale both together.
  const scale = new Array<number>(n).fill(1);
  for (let i = 0; i + 1 < n; i++) {
    const L = len(sub(P[i + 1]!, P[i]!));
    const a = want[i]!, b = want[i + 1]!;
    // The end segments are free at their outer end; the first and last vertex take no tangent.
    const total = a + b;
    if (total > L && total > 0) { const k = L / total; scale[i] = Math.min(scale[i]!, k); scale[i + 1] = Math.min(scale[i + 1]!, k); }
  }
  const reduced: FilletResult['reduced'] = [];
  const t = want.map((w, i) => w * scale[i]!);
  const elements: AlignmentElement[] = [];
  let cursor = P[0]!;
  for (let i = 1; i < n - 1; i++) {
    const V = P[i]!;
    // No arc (a radius of 0, or a straight-through vertex): the corner stays sharp, so the vertex is kept.
    if (t[i]! <= 1e-9) {
      if (Math.abs(defl[i]!) > 1e-9 && len(sub(V, cursor)) > 1e-9) { elements.push(line(cursor, V)); cursor = V; }
      continue;
    }
    const t1 = pt(V.x - u[i - 1]!.x * t[i]!, V.y - u[i - 1]!.y * t[i]!);
    const t2 = pt(V.x + u[i]!.x * t[i]!, V.y + u[i]!.y * t[i]!);
    const applied = t[i]! / Math.tan(Math.abs(defl[i]!) / 2);
    if (applied < rOf(i) - 1e-9) reduced.push({ vertex: i, requested: rOf(i), applied });
    if (len(sub(t1, cursor)) > 1e-9) elements.push(line(cursor, t1));
    const left = defl[i]! > 0;
    const nrm = left ? pt(-u[i - 1]!.y, u[i - 1]!.x) : pt(u[i - 1]!.y, -u[i - 1]!.x);
    const centre = pt(t1.x + nrm.x * applied, t1.y + nrm.y * applied);
    elements.push(arcOf(t1, t2, centre, applied, defl[i]!));
    cursor = t2;
  }
  const last = P[n - 1]!;
  if (len(sub(last, cursor)) > 1e-9) elements.push(line(cursor, last));
  else if (elements.length) elements[elements.length - 1] = { ...elements[elements.length - 1]!, b: last };
  if (elements.length && len(sub(elements[0]!.a, P[0]!)) <= 1e-9) elements[0] = { ...elements[0]!, a: P[0]! };
  return { alignment: { elements }, reduced };
}

/** The circular arc from a through b to c as an alignment (a straight line when the three points are collinear). */
export function arcAlignment(a: Pt, b: Pt, c: Pt): Alignment {
  const d = 2 * (a.x * (b.y - c.y) + b.x * (c.y - a.y) + c.x * (a.y - b.y));
  const l = len(sub(c, a));
  if (Math.abs(d) < 1e-9 * Math.max(1, l * l)) return { elements: [line(a, c)] };
  const a2 = a.x * a.x + a.y * a.y, b2 = b.x * b.x + b.y * b.y, c2 = c.x * c.x + c.y * c.y;
  const centre = pt((a2 * (b.y - c.y) + b2 * (c.y - a.y) + c2 * (a.y - b.y)) / d, (a2 * (c.x - b.x) + b2 * (a.x - c.x) + c2 * (b.x - a.x)) / d);
  const r = len(sub(a, centre));
  const ang = (p: Pt) => Math.atan2(p.y - centre.y, p.x - centre.x);
  const mod = (x: number) => ((x % TAU) + TAU) % TAU;
  const ccwToC = mod(ang(c) - ang(a)), ccwToB = mod(ang(b) - ang(a));
  return { elements: [arcOf(a, c, centre, r, ccwToB <= ccwToC ? ccwToC : ccwToC - TAU)] };
}

export interface SampleOptions {
  /** Largest gap between a chord and its arc (m). A drawing tolerance, not a standard. */
  sagitta?: number;
  /** Longest chord on an arc (m). */
  maxChord?: number;
}
export const SAMPLE_DEFAULTS = { sagitta: 0.05, maxChord: 8 } as const;

/** Points along an arc from `a`, including both ends, spaced so chords stay within the tolerance. */
function sampleArc(e: ArcElement, o: Required<SampleOptions>): Pt[] {
  const stepSag = 2 * Math.acos(Math.max(-1, 1 - o.sagitta / e.radius));
  const stepChord = 2 * Math.asin(Math.min(1, o.maxChord / (2 * e.radius)));
  const step = Math.max(1e-3, Math.min(stepSag, stepChord));
  const n = Math.max(1, Math.ceil(Math.abs(e.sweep) / step - 1e-9));
  const out: Pt[] = [e.a];
  for (let i = 1; i < n; i++) {
    const a = e.start + (e.sweep * i) / n;
    out.push(pt(e.centre.x + e.radius * Math.cos(a), e.centre.y + e.radius * Math.sin(a)));
  }
  out.push(e.b);
  return out;
}

/** A polyline for generators that take polylines. Lines contribute their end points only; arcs are sampled. */
export function sampleAlignment(al: Alignment, options: SampleOptions = {}): Pt[] {
  const o = { ...SAMPLE_DEFAULTS, ...options };
  const out: Pt[] = [];
  for (const e of al.elements) {
    const pts = e.kind === 'line' ? [e.a, e.b] : sampleArc(e, o);
    out.push(...(out.length ? pts.slice(1) : pts));
  }
  return out;
}

/** Round a polyline's corners and return it as a polyline again. */
export const filletPolyline = (points: readonly Pt[], radius: number, options?: SampleOptions): Pt[] =>
  sampleAlignment(fillet(points, radius).alignment, options);

export const alignmentLength = (al: Alignment) => al.elements.reduce((s, e) => s + e.length, 0);

/** Direction (unit vector) of an element at its start or end. */
export function elementTangent(e: AlignmentElement, at: 'start' | 'end'): Pt {
  if (e.kind === 'line') return unit(sub(e.b, e.a));
  const ang = e.start + (at === 'end' ? e.sweep : 0);
  const s = Math.sign(e.sweep) || 1;
  return pt(-Math.sin(ang) * s, Math.cos(ang) * s);
}

/** The largest direction change, in radians, where one element meets the next. Zero for a tangent-continuous chain. */
export function maxTangentBreak(al: Alignment): number {
  let worst = 0;
  for (let i = 0; i + 1 < al.elements.length; i++) {
    const a = elementTangent(al.elements[i]!, 'end'), b = elementTangent(al.elements[i + 1]!, 'start');
    worst = Math.max(worst, Math.abs(Math.atan2(cross(a, b), dot(a, b))));
  }
  return worst;
}

/** The largest gap between the end of one element and the start of the next (m). */
export function maxGap(al: Alignment): number {
  let worst = 0;
  for (let i = 0; i + 1 < al.elements.length; i++) worst = Math.max(worst, len(sub(al.elements[i]!.b, al.elements[i + 1]!.a)));
  return worst;
}

/** Radii of the curves, in order. */
export const curveRadii = (al: Alignment): number[] => al.elements.flatMap((e) => (e.kind === 'arc' ? [e.radius] : []));

/** Smallest curve radius, or null when the alignment is straight. */
export function minCurveRadius(al: Alignment): number | null {
  const r = curveRadii(al);
  return r.length ? Math.min(...r) : null;
}

/**
 * Lengths of the tangent (straight) between each pair of reversing curves,
 * where one curve turns left and the next right, or the reverse. Curves that
 * meet directly give 0. Compound curves (the same way) are not reversing.
 */
export function reverseCurveTangents(al: Alignment): { between: [number, number]; length: number }[] {
  const out: { between: [number, number]; length: number }[] = [];
  let prev: { index: number; sign: number } | null = null;
  let straight = 0;
  al.elements.forEach((e, i) => {
    if (e.kind === 'line') { straight += e.length; return; }
    const sign = Math.sign(e.sweep);
    if (prev && prev.sign !== sign) out.push({ between: [prev.index, i], length: straight });
    prev = { index: i, sign };
    straight = 0;
  });
  return out;
}

/** The point and unit direction at a distance along the alignment (clamped to its ends). */
export function pointAtStation(al: Alignment, s: number): { at: Pt; dir: Pt } | null {
  if (!al.elements.length) return null;
  let rest = Math.max(0, s);
  for (let i = 0; i < al.elements.length; i++) {
    const e = al.elements[i]!;
    if (rest <= e.length || i === al.elements.length - 1) {
      const f = e.length > 0 ? Math.min(1, rest / e.length) : 0;
      if (e.kind === 'line') return { at: pt(e.a.x + (e.b.x - e.a.x) * f, e.a.y + (e.b.y - e.a.y) * f), dir: unit(sub(e.b, e.a)) };
      const ang = e.start + e.sweep * f;
      const sg = Math.sign(e.sweep) || 1;
      return { at: pt(e.centre.x + e.radius * Math.cos(ang), e.centre.y + e.radius * Math.sin(ang)), dir: pt(-Math.sin(ang) * sg, Math.cos(ang) * sg) };
    }
    rest -= e.length;
  }
  return null;
}

/** Drawing tolerances for reading curves from a line of points: a vertex is on a curve where it turns no more than this (radians) between two steps no longer than this (m). */
export const SAMPLED = { turn: Math.PI / 6, step: 30 } as const;

/**
 * The smallest radius of the curves in a line given point by point, or null where it has none. A curve drawn as points
 * turns a little at each of them, and the circle through three neighbours is the curve; a sharp corner, or a turn
 * between long straights, is a corner and not a curve. For streets stored as points, so that their curves are held to
 * the same standard as curves stored by radius.
 */
export function leastSampledRadius(points: readonly Pt[]): number | null {
  let least: number | null = null;
  for (let i = 1; i + 1 < points.length; i++) {
    const a = points[i - 1]!, b = points[i]!, c = points[i + 1]!, u = sub(b, a), v = sub(c, b), l1 = len(u), l2 = len(v), twice = Math.abs(cross(u, v));
    if (twice < 1e-9 || l1 > SAMPLED.step || l2 > SAMPLED.step || Math.abs(Math.atan2(cross(u, v), dot(u, v))) > SAMPLED.turn) continue;
    const r = (l1 * l2 * len(sub(c, a))) / (2 * twice);
    if (least === null || r < least) least = r;
  }
  return least;
}
