import { describe, expect, it } from 'vitest';
import { pointInPolygon, polygon, polygonArea, pt } from '../../src/geometry/index.ts';
import { SLOPE_BREAKS, cellX, cellY, makeGrid, readSite, type Grid } from '../../src/terrain/index.ts';
import { streetGrade } from '../../src/principles/streetGrade.ts';

/** Synthetic ground: levels from a formula on a 2 m grid, 40 m past a 400 x 300 m site. */
const ground = (f: (x: number, y: number) => number): Grid => {
  const g = makeGrid({ minX: -40, minY: -40, maxX: 440, maxY: 340 }, 2);
  for (let j = 0; j < g.ny; j++) for (let i = 0; i < g.nx; i++) g.z[j * g.nx + i] = f(cellX(g, i), cellY(g, j));
  return g;
};
const SITE = polygon([pt(0, 0), pt(400, 0), pt(400, 300), pt(0, 300)]);
const OPTS = { breaks: SLOPE_BREAKS, minSteepArea: 400, evenOver: 70, maxGrade: 0.05 };

describe('reading a site before streets (SPEC Phase 16)', () => {
  it('puts a plain slope in one class, says which way it falls and finds the low corner', () => {
    // Falls 3% to the south and 1% to the west.
    const r = readSite(ground((x, y) => 100 + 0.03 * y + 0.01 * x), SITE, OPTS)!;
    expect(r.covered).toBeCloseTo(1, 2);
    expect(r.classes[1]! / r.area).toBeCloseTo(1, 6);
    expect(r.meanSlope).toBeCloseTo(Math.hypot(0.03, 0.01), 6);
    expect(r.fall!.bearing).toBeCloseTo(180 + (Math.atan2(1, 3) * 180) / Math.PI, 4);
    expect(Math.hypot(r.low.at.x, r.low.at.y)).toBeLessThan(3);
    expect(Math.hypot(r.high.at.x - 400, r.high.at.y - 300)).toBeLessThan(3);
    expect(r.steep).toHaveLength(0);
    expect(r.earth.cut).toBeLessThan(1e-3);
  });

  it('flags a steep bank as one piece, of about its real area', () => {
    // Level, a 30 m wide bank at 20%, level again.
    const r = readSite(ground((x) => 100 + 0.2 * Math.min(30, Math.max(0, x - 200)) + 0.001 * x), SITE, OPTS)!;
    expect(r.steep).toHaveLength(1);
    expect(polygonArea(r.steep[0]!) / (30 * 300)).toBeGreaterThan(0.9);
    expect(polygonArea(r.steep[0]!) / (30 * 300)).toBeLessThan(1.15);
    expect(pointInPolygon(pt(215, 150), r.steep[0]!)).toBe(true);
    expect(r.earth.cut).toBeGreaterThan(500);
    expect(r.earth.cut).toBeCloseTo(r.earth.fill, 3);
  });

  it('finds where a valley drains out, with the land behind it', () => {
    const r = readSite(ground((x, y) => 100 + 0.04 * Math.abs(x - 150) + 0.02 * y), SITE, OPTS)!;
    expect(Math.hypot(r.outlets[0]!.at.x - 150, r.outlets[0]!.at.y)).toBeLessThan(8);
    expect(r.outlets[0]!.drains / r.area).toBeGreaterThan(0.6);
  });

  it('adds up: classes make the area, outlets drain no more than the site', () => {
    const r = readSite(ground((x, y) => 100 + 3 * Math.sin(x / 50) * Math.cos(y / 40)), SITE, OPTS)!;
    expect(r.classes.reduce((a, b) => a + b, 0)).toBeCloseTo(r.area, 6);
    expect(r.outlets.reduce((a, b) => a + b.drains, 0)).toBeLessThanOrEqual(r.area + 1e-6);
  });

  it('says nothing where there are no levels under the site', () => {
    expect(readSite(ground(() => NaN), SITE, OPTS)).toBeNull();
  });
});

describe('street grades on existing ground', () => {
  const g = { grid: ground((_, y) => 100 + 0.08 * y), maxGrade: { local: 0.05 } };
  it('is steep straight up the slope, level along it, and in between across it', () => {
    const up = streetGrade([pt(200, 20), pt(200, 280)], 'local', g), along = streetGrade([pt(20, 150), pt(380, 150)], 'local', g), across = streetGrade([pt(100, 50), pt(273.2, 150)], 'local', g);
    expect(up.max).toBeCloseTo(0.08, 6); expect(up.steep).toBeCloseTo(up.length, 6); expect(up.over).toBeCloseTo(260 * 0.6, 3);
    expect(along.max).toBeCloseTo(0, 6); expect(along.over).toBe(0);
    expect(across.max).toBeCloseTo(0.04, 3); expect(across.steep).toBe(0);
  });
  it('has no opinion past the ground or on a class with no limit', () => {
    expect(streetGrade([pt(900, 0), pt(900, 100)], 'local', g).length).toBe(0);
    expect(streetGrade([pt(200, 20), pt(200, 280)], 'other', g).over).toBe(0);
  });
});
