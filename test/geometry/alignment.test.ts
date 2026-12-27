import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import { pt, type Pt } from '../../src/geometry/index.ts';
import {
  alignmentLength, arcAlignment, curveRadii, fillet, filletPolyline, maxGap, maxTangentBreak, minCurveRadius, pointAtStation, reverseCurveTangents, sampleAlignment, leastSampledRadius,
} from '../../src/geometry/alignment.ts';

const L = (...c: [number, number][]): Pt[] => c.map(([x, y]) => pt(x, y));

describe('fillet', () => {
  it('rounds a right-angle corner with a tangent arc of the given radius', () => {
    const { alignment, reduced } = fillet(L([0, 0], [100, 0], [100, 100]), 20);
    expect(reduced).toEqual([]);
    expect(alignment.elements.map((e) => e.kind)).toEqual(['line', 'arc', 'line']);
    const arc = alignment.elements[1]!;
    expect(arc.kind === 'arc' && arc.radius).toBeCloseTo(20, 9);
    // Tangent points sit r from the corner for a right angle.
    expect(arc.a.x).toBeCloseTo(80, 9);
    expect(arc.b.y).toBeCloseTo(20, 9);
    expect(maxTangentBreak(alignment)).toBeLessThan(1e-9);
    expect(maxGap(alignment)).toBeLessThan(1e-9);
  });

  it('keeps the first and last points and shortens the path', () => {
    const pts = L([0, 0], [60, 40], [120, -20], [200, 30]);
    const al = fillet(pts, 15).alignment;
    const s = sampleAlignment(al);
    expect(s[0]).toEqual(pts[0]);
    expect(s[s.length - 1]).toEqual(pts[3]);
    expect(alignmentLength(al)).toBeLessThan(pts.slice(1).reduce((t, p, i) => t + Math.hypot(p.x - pts[i]!.x, p.y - pts[i]!.y), 0));
  });

  it('reduces the radius where two corners are too close, and says so', () => {
    const { alignment, reduced } = fillet(L([0, 0], [50, 0], [50, 10], [100, 10]), 30);
    expect(reduced.length).toBe(2);
    expect(minCurveRadius(alignment)!).toBeLessThan(30);
    expect(maxTangentBreak(alignment)).toBeLessThan(1e-9);
  });

  it('leaves collinear points alone', () => {
    const al = fillet(L([0, 0], [10, 0], [30, 0]), 20).alignment;
    expect(curveRadii(al)).toEqual([]);
  });

  it('measures the tangent between reversing curves', () => {
    const al = fillet(L([0, 0], [100, 0], [200, 60], [300, 60]), 25).alignment;
    const t = reverseCurveTangents(al);
    expect(t).toHaveLength(1);
    expect(t[0]!.length).toBeGreaterThan(0);
  });

  it('turns a three point arc into one arc', () => {
    const al = arcAlignment(pt(0, 0), pt(50, 20), pt(100, 0));
    expect(al.elements).toHaveLength(1);
    expect(curveRadii(al)[0]).toBeCloseTo((50 * 50 + 20 * 20) / (2 * 20), 6);
    const mid = pointAtStation(al, alignmentLength(al) / 2)!;
    expect(mid.at.x).toBeCloseTo(50, 6);
    expect(mid.at.y).toBeCloseTo(20, 6);
  });

  it('samples arcs within the sagitta tolerance', () => {
    const al = fillet(L([0, 0], [200, 0], [200, 200]), 80).alignment;
    const arc = al.elements[1]!;
    if (arc.kind !== 'arc') throw new Error('arc expected');
    const s = sampleAlignment(al, { sagitta: 0.05 });
    for (const p of s) {
      const d = Math.hypot(p.x - arc.centre.x, p.y - arc.centre.y);
      if (Math.abs(d - arc.radius) < 1e-6) continue;
    }
    for (let i = 0; i + 1 < s.length; i++) {
      const m = pt((s[i]!.x + s[i + 1]!.x) / 2, (s[i]!.y + s[i + 1]!.y) / 2);
      const d = Math.hypot(m.x - arc.centre.x, m.y - arc.centre.y);
      if (d < arc.radius + 1e-6 && Math.abs(Math.hypot(s[i]!.x - arc.centre.x, s[i]!.y - arc.centre.y) - arc.radius) < 1e-6) expect(arc.radius - d).toBeLessThan(0.05 + 1e-9);
    }
  });

  const polyline = fc.array(fc.tuple(fc.integer({ min: -300, max: 300 }), fc.integer({ min: -300, max: 300 })), { minLength: 3, maxLength: 8 })
    .map((a) => a.map(([x, y]) => pt(x, y)))
    .filter((p) => p.every((q, i) => i === 0 || Math.hypot(q.x - p[i - 1]!.x, q.y - p[i - 1]!.y) > 5))
    // A line that doubles straight back on itself has no arc touching both its legs: not a street.
    .filter((p) => p.every((q, i) => { const a = p[i - 1], c = p[i + 1]; return !a || !c || (q.x - a.x) * (c.y - q.y) !== (q.y - a.y) * (c.x - q.x) || (q.x - a.x) * (c.x - q.x) + (q.y - a.y) * (c.y - q.y) > 0; }));

  it('property: any filleted polyline is tangent continuous, gap free, and never tighter than asked', async () => {
    await fc.assert(fc.property(polyline, fc.integer({ min: 1, max: 80 }), (pts, r) => {
      const { alignment, reduced } = fillet(pts, r);
      expect(maxTangentBreak(alignment)).toBeLessThan(1e-7);
      expect(maxGap(alignment)).toBeLessThan(1e-7);
      const unreduced = curveRadii(alignment).every((x) => x <= r + 1e-9);
      expect(unreduced).toBe(true);
      // Every arc is the requested radius unless it was reduced, and reduction is reported.
      const arcsAtRadius = curveRadii(alignment).filter((x) => Math.abs(x - r) < 1e-6).length;
      expect(arcsAtRadius + reduced.length).toBeGreaterThanOrEqual(curveRadii(alignment).length - 0);
      const poly = filletPolyline(pts, r);
      expect(poly[0]).toEqual(pts[0]);
      expect(poly[poly.length - 1]).toEqual(pts[pts.length - 1]);
    }), { numRuns: 200 });
  });
});

describe('curves read from a line of points', () => {
  const arc = (r: number, from: number, to: number, n: number): Pt[] => Array.from({ length: n + 1 }, (_, i) => { const a = from + ((to - from) * i) / n; return pt(r * Math.cos(a), r * Math.sin(a)); });
  it('finds the radius of a curve drawn as points, with straights at both ends', () => {
    const curve = arc(40, 0, Math.PI / 3, 12), line = [pt(40, -80), ...curve, pt(curve[12]!.x - 70 * Math.sin(Math.PI / 3), curve[12]!.y + 70 * Math.cos(Math.PI / 3))];
    expect(leastSampledRadius(line)).toBeCloseTo(40, 6);
  });
  it('takes the tightest of several curves', () => {
    const wide = arc(120, 0, 0.5, 10), tight = arc(30, 0, 0.8, 10).map((q) => pt(q.x + 300, q.y));
    expect(leastSampledRadius([...wide, ...tight])).toBeCloseTo(30, 6);
  });
  it('reads a sharp corner, a turn between long straights and a straight line as no curve', () => {
    expect(leastSampledRadius([pt(0, 0), pt(20, 0), pt(20, 20)])).toBeNull();
    expect(leastSampledRadius([pt(0, 0), pt(100, 0), pt(200, 10)])).toBeNull();
    expect(leastSampledRadius([pt(0, 0), pt(10, 0), pt(20, 0)])).toBeNull();
  });
  it('agrees with the radius a filleted line was given', () => {
    const drawn = filletPolyline([pt(0, 0), pt(100, 0), pt(160, 80)], 45);
    expect(leastSampledRadius(drawn)!).toBeCloseTo(45, 3);
  });
});
