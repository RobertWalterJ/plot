/**
 * Assisted street proposals (SPEC section 6.2): a grid of centrelines across
 * the site at the spacing and angle the user or a pattern preset gives. Each
 * line ends exactly on the site edge so the road generator snaps it there.
 * The user then edits the proposal like any sketched street. Pure function.
 */
import { bounds, pt, rotatePt, type Polygon, type Pt } from '../geometry/index.ts';
import type { Centreline } from '../generators/roads/index.ts';

export interface GridInput {
  site: Polygon;
  /** Centreline spacing along x and y in the grid's own frame (m). 0 or less for no lines that way. */
  spacing: [number, number];
  /** Grid rotation, degrees counter-clockwise. */
  angle?: number;
  roadClass: string;
  /** Lines closer than this to the site edge are left out (m). Defaults to half the spacing. */
  edgeClearance?: [number, number];
}

export function proposeGrid(input: GridInput): Centreline[] {
  const a = ((input.angle ?? 0) * Math.PI) / 180;
  const o = pt(0, 0);
  const local = input.site.outer.map((p) => rotatePt(p, -a, o));
  const bb = bounds(local);
  const out: Centreline[] = [];
  const axis = (k: 0 | 1) => {
    const s = input.spacing[k];
    if (!(s > 0)) return;
    const clear = input.edgeClearance?.[k] ?? s / 2;
    const lo = k === 0 ? bb.minX : bb.minY, hi = k === 0 ? bb.maxX : bb.maxY;
    const span = hi - lo;
    const count = Math.floor((span - 2 * clear) / s + 1e-9) + 1;
    if (count < 1) return;
    // Centre the grid on the site.
    const start = lo + (span - (count - 1) * s) / 2;
    for (let i = 0; i < count; i++) {
      const c = start + i * s;
      const p0 = k === 0 ? pt(c, bb.minY - 1) : pt(bb.minX - 1, c);
      const p1 = k === 0 ? pt(c, bb.maxY + 1) : pt(bb.maxX + 1, c);
      for (const [u, v] of clipLine(local, p0, p1)) {
        out.push({ id: `G${k === 0 ? 'x' : 'y'}${i + 1}${out.length ? `-${out.length + 1}` : ''}`, points: [rotatePt(u, a, o), rotatePt(v, a, o)], roadClass: input.roadClass });
      }
    }
  };
  axis(1);
  axis(0);
  return out.map((c, i) => ({ ...c, id: `G${i + 1}` }));
}

/** The pieces of segment p0-p1 inside a ring. */
function clipLine(ring: readonly Pt[], p0: Pt, p1: Pt): [Pt, Pt][] {
  const d = pt(p1.x - p0.x, p1.y - p0.y);
  const ts: number[] = [];
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i]!, b = ring[(i + 1) % ring.length]!;
    const e = pt(b.x - a.x, b.y - a.y);
    const den = d.x * e.y - d.y * e.x;
    if (Math.abs(den) < 1e-12) continue;
    const t = ((a.x - p0.x) * e.y - (a.y - p0.y) * e.x) / den;
    const u = ((a.x - p0.x) * d.y - (a.y - p0.y) * d.x) / den;
    if (u >= 0 && u < 1 && t >= 0 && t <= 1) ts.push(t);
  }
  ts.sort((x, y) => x - y);
  const out: [Pt, Pt][] = [];
  for (let i = 0; i + 1 < ts.length; i += 2) {
    const s = ts[i]!, e = ts[i + 1]!;
    if (e - s < 1e-9) continue;
    out.push([pt(p0.x + d.x * s, p0.y + d.y * s), pt(p0.x + d.x * e, p0.y + d.y * e)]);
  }
  return out;
}
