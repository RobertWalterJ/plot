import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import { pt } from '../../src/geometry/index.ts';
import {
  azimuthDeg, canonicalAzimuth, fitCurve, formatDistance, formatQuadrant, labelLine, placeAlong, quadrant, readableRotation, toDms, turnDeg,
} from '../../src/drafting/cogo.ts';

describe('grid bearings', () => {
  it('measures azimuth from grid north, clockwise', () => {
    expect(azimuthDeg(pt(0, 0), pt(0, 10))).toBeCloseTo(0, 9);
    expect(azimuthDeg(pt(0, 0), pt(10, 0))).toBeCloseTo(90, 9);
    expect(azimuthDeg(pt(0, 0), pt(0, -10))).toBeCloseTo(180, 9);
    expect(azimuthDeg(pt(0, 0), pt(-10, 0))).toBeCloseTo(270, 9);
  });

  it('writes quadrant bearings the survey way', () => {
    expect(quadrant(30)).toEqual({ ns: 'N', ew: 'E', angle: 30 });
    expect(quadrant(150)).toEqual({ ns: 'S', ew: 'E', angle: 30 });
    expect(quadrant(210)).toEqual({ ns: 'S', ew: 'W', angle: 30 });
    expect(quadrant(330)).toEqual({ ns: 'N', ew: 'W', angle: 30 });
    expect(formatQuadrant(72 + 15 / 60 + 30 / 3600)).toBe('N 72\u00b015\'30" E');
    expect(formatQuadrant(360 - (17 + 45 / 60 + 20 / 3600))).toBe('N 17\u00b045\'20" W');
    expect(formatQuadrant(90)).toBe('N 90\u00b000\'00" E');
    expect(formatQuadrant(0)).toBe('N 0\u00b000\'00" E');
  });

  it('rounds seconds to the step and carries into minutes and degrees', () => {
    expect(toDms(10 + 59 / 60 + 59.7 / 3600)).toEqual({ deg: 11, min: 0, sec: 0 });
    expect(toDms(10 + 12 / 60 + 33 / 3600, 5)).toEqual({ deg: 10, min: 12, sec: 35 });
    expect(formatQuadrant(89 + 59 / 60 + 59.7 / 3600)).toBe('N 90\u00b000\'00" E');
  });

  it('prints the northward direction of a line, the same from either end', () => {
    const a = pt(0, 0), b = pt(10, -10);
    expect(formatQuadrant(canonicalAzimuth(a, b).az)).toBe(formatQuadrant(canonicalAzimuth(b, a).az));
    expect(canonicalAzimuth(a, b).reversed).toBe(true);
    expect(formatQuadrant(canonicalAzimuth(pt(0, 0), pt(-5, 0)).az)).toBe('N 90\u00b000\'00" E');
    expect(formatDistance(12.3456)).toBe('12.35');
  });
});

describe('label placement', () => {
  it('never reads upside down, for any line direction', async () => {
    await fc.assert(fc.property(fc.double({ min: -100, max: 100, noNaN: true }), fc.double({ min: -100, max: 100, noNaN: true }), fc.boolean(), (dx, dy, above) => {
      fc.pre(Math.hypot(dx, dy) > 0.1);
      const p = placeAlong(pt(5, 5), pt(5 + dx, 5 + dy), { side: above ? 'above' : 'below', gap: 0.5, height: 1 });
      expect(p.rotation).toBeGreaterThan(-90 - 1e-9);
      expect(p.rotation).toBeLessThanOrEqual(90 + 1e-9);
      expect(readableRotation(p.rotation)).toBeCloseTo(p.rotation, 9);
    }), { numRuns: 100 });
  });

  it('puts the bearing above the line and the distance below it, parallel to the line', () => {
    const l = labelLine(pt(0, 0), pt(20, 0), { gap: 0.5, height: 2 });
    expect(l.bearingAt.rotation).toBeCloseTo(0, 9);
    expect(l.bearingAt.at.y).toBeCloseTo(0.5, 9);
    expect(l.distanceAt.at.y).toBeCloseTo(-2.5, 9);
    expect(l.distance).toBe('20.00');
    // A line running the other way gets the same labels on the same sides of the text.
    const r = labelLine(pt(20, 0), pt(0, 0), { gap: 0.5, height: 2 });
    expect(r.bearingAt.at.y).toBeCloseTo(0.5, 9);
    expect(r.bearing).toBe(l.bearing);
  });

  it('keeps text readable on a line running down and to the left', () => {
    const p = placeAlong(pt(0, 0), pt(-10, -10), { side: 'above', gap: 1, height: 1 });
    expect(p.rotation).toBeCloseTo(45, 9);
    expect(p.up.y).toBeGreaterThan(0);
  });
});

describe('curve fit', () => {
  const arc = (r: number, deltaDeg: number, n: number) => Array.from({ length: n + 1 }, (_, i) => {
    const a = ((deltaDeg * i) / n * Math.PI) / 180;
    return pt(r * Math.cos(a), r * Math.sin(a));
  });

  it('fits a circle through a chain of vertices and reports radius, arc, chord and chord bearing', () => {
    const f = fitCurve(arc(100, 30, 6))!;
    expect(f.radius).toBeCloseTo(100, 6);
    expect(f.delta).toBeCloseTo(30, 6);
    expect(f.arcLength).toBeCloseTo((100 * 30 * Math.PI) / 180, 6);
    expect(f.chordLength).toBeCloseTo(2 * 100 * Math.sin((15 * Math.PI) / 180), 6);
    expect(f.direction).toBe('left');
    expect(f.maxDeviation).toBeLessThan(1e-9);
  });

  it('rejects straight chains, S-bends and polylines that are not circular', () => {
    expect(fitCurve([pt(0, 0), pt(5, 0), pt(10, 0)])).toBeNull();
    expect(fitCurve([pt(0, 0), pt(5, 1), pt(10, 0), pt(15, 1)])).toBeNull();
    expect(fitCurve([pt(0, 0), pt(10, 2), pt(14, 10), pt(15, 30)])).toBeNull();
    expect(fitCurve([pt(0, 0), pt(1, 1)])).toBeNull();
  });

  it('turns are signed left positive', () => {
    expect(turnDeg(pt(0, 0), pt(1, 0), pt(1, 1))).toBeCloseTo(90, 9);
    expect(turnDeg(pt(0, 0), pt(1, 0), pt(1, -1))).toBeCloseTo(-90, 9);
  });
});
