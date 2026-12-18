import { pt, type Pt } from '../geometry/index.ts';

/**
 * A circular arc from `a` to `c` that passes through `b`, as a polyline.
 * Points lie on the circle, consecutive points are at most `maxSpacing`
 * apart (chord length), and the end points are exactly `a` and `c`.
 * Collinear input (no circle) gives the straight line a to c.
 */
export function arcThrough(a: Pt, b: Pt, c: Pt, maxSpacing: number): Pt[] {
  const d = 2 * (a.x * (b.y - c.y) + b.x * (c.y - a.y) + c.x * (a.y - b.y));
  const len = Math.hypot(c.x - a.x, c.y - a.y);
  if (Math.abs(d) < 1e-9 * Math.max(1, len * len)) return [a, c];
  const a2 = a.x * a.x + a.y * a.y, b2 = b.x * b.x + b.y * b.y, c2 = c.x * c.x + c.y * c.y;
  const cx = (a2 * (b.y - c.y) + b2 * (c.y - a.y) + c2 * (a.y - b.y)) / d;
  const cy = (a2 * (c.x - b.x) + b2 * (a.x - c.x) + c2 * (b.x - a.x)) / d;
  const r = Math.hypot(a.x - cx, a.y - cy);

  const ang = (p: Pt) => Math.atan2(p.y - cy, p.x - cx);
  const TAU = Math.PI * 2;
  const mod = (x: number) => ((x % TAU) + TAU) % TAU;
  const a0 = ang(a);
  // Counter-clockwise sweep from a to c; if b is not inside it, go clockwise instead.
  const ccwToC = mod(ang(c) - a0), ccwToB = mod(ang(b) - a0);
  const sweep = ccwToB <= ccwToC ? ccwToC : ccwToC - TAU;

  // Chord length 2 r sin(step / 2) must not exceed maxSpacing.
  const maxStep = 2 * Math.asin(Math.min(1, maxSpacing / (2 * r)));
  const n = Math.max(2, Math.ceil(Math.abs(sweep) / maxStep - 1e-9));
  const out: Pt[] = [a];
  for (let i = 1; i < n; i++) {
    const t = a0 + (sweep * i) / n;
    out.push(pt(cx + r * Math.cos(t), cy + r * Math.sin(t)));
  }
  out.push(c);
  return out;
}
