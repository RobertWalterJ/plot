import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { difference, intersection, offset, pointInPolygon, polygon, polygonArea, pt, totalArea, type Pt } from '../../src/geometry/index.ts';
import { apart, bermAt, gridScore, hull, plantGroups, plantParams, type GroupsInput } from '../../src/principles/plantGroups.ts';
import { plantPark } from '../../src/principles/parkPlanting.ts';

const P = plantParams(), box = (w: number, d: number, x = 0, y = 0) => polygon([pt(x, y), pt(x + w, y), pt(x + w, y + d), pt(x, y + d)]);
const lattice = (n: number, s: number): Pt[] => Array.from({ length: n * n }, (_, i) => pt((i % n) * s, Math.floor(i / n) * s));
const any: GroupsInput['place'] = () => ({ rank: 0, main: 'large', second: 'small' });

describe('planting in groups', () => {
  it('scores a grid near 1, a row at 1, and too few trees to tell at 0', () => {
    expect(gridScore(lattice(5, 8))).toBeGreaterThan(0.95);
    expect(gridScore(Array.from({ length: 8 }, (_, i) => pt(i * 7, 0)))).toBe(1);
    expect(gridScore(lattice(2, 8))).toBe(0);
    // A grid whose trees are each moved a little is still a grid.
    expect(gridScore(lattice(5, 8).map((q, i) => pt(q.x + ((i * 7) % 3) * 0.1, q.y + ((i * 5) % 3) * 0.1)))).toBeGreaterThan(0.9);
  });

  it('never repeats itself above the limit, keeps every spacing, and plants uneven numbers', () => {
    return fc.assert(fc.property(fc.integer({ min: 12, max: 90 }), fc.integer({ min: 3, max: 60 }), fc.integer({ min: -500, max: 500 }), (w, d, x) => {
      const land = box(w, d, x, x / 2), groups = plantGroups({ area: [land], trees: [], place: any, between: 17, params: P }), all = groups.flat();
      expect(gridScore(all)).toBeLessThanOrEqual(P['grid.most']);
      for (const [i, t] of all.entries()) { expect(pointInPolygon(t, land)).toBe(true); for (const u of all.slice(0, i)) expect(Math.hypot(t.x - u.x, t.y - u.y)).toBeGreaterThan(apart(P, t.kind, u.kind) - 1e-6); }
      expect(Math.max(0, ...groups.map((g) => g.length))).toBeLessThanOrEqual(7);
    }), { numRuns: 60 });
  }, 60_000);

  it('gives the same planting for the same land, and an edit leaves what is far from it alone', () => {
    const plan = (w: number) => plantGroups({ area: [box(w, 24)], trees: [], place: any, between: 20, params: P }).flat(), a = plan(200), b = plan(206);
    expect(plan(200)).toEqual(a);
    const far = a.filter((t) => t.x < 100);
    expect(far.length).toBeGreaterThan(8);
    expect(far.filter((t) => b.some((u) => Math.hypot(t.x - u.x, t.y - u.y) < 1e-9)).length / far.length).toBeGreaterThan(0.8);
  });

  it('holds a berm to its slope and height, on the land, and draws none where there is no room', () => {
    const land = [box(60, 14)], b = bermAt(pt(30, 7), pt(1, 0), land, P)!;
    expect(b.height).toBeCloseTo(P['berm.height']);
    expect(totalArea(difference([b.base], land))).toBeLessThan(1e-3);
    for (const [i, c] of b.contours.slice(1).entries()) {
      // One contour up is never nearer than the slope allows.
      expect(totalArea(difference(offset([c], P['berm.contour'] * P['berm.slope'] - 0.06), [b.contours[i]!]))).toBeLessThan(0.05);
    }
    expect(b.volume).toBeGreaterThan(0);
    expect(b.volume).toBeLessThan(polygonArea(b.base) * b.height);
    expect(bermAt(pt(30, 1), pt(1, 0), [box(60, 2.5)], P)).toBeNull();
  });

  it('finds a hull', () => expect(hull([pt(0, 0), pt(2, 0), pt(1, 1), pt(2, 2), pt(0, 2)])).toHaveLength(4));
});

describe('planting a park', () => {
  const streets = [{ points: [pt(-200, -10), pt(400, -10)], width: 20 }, { points: [pt(-9, -200), pt(-9, 400)], width: 18 }];
  it.each([[30, 40], [60, 70], [100, 80], [130, 120], [220, 180]])('groups trees round the edge and leaves the middle open: %i x %i', (w, d) => {
    const park = box(w, d), r = plantPark({ park, streets });
    expect(r.trees.length).toBeGreaterThan(2);
    expect(gridScore(r.trees)).toBeLessThanOrEqual(P['grid.most']);
    expect(r.trees.every((t) => pointInPolygon(t, park) && Math.hypot(t.x, t.y) >= P['corner.clear'] - 1e-6)).toBe(true);
    expect(totalArea(difference(r.beds, [park]))).toBeLessThan(1e-3);
    expect(totalArea(difference(r.berms.map((b) => b.base), [park]))).toBeLessThan(1e-3);
    if (w >= 100) expect(r.trees.filter((t) => pointInPolygon(t, box(w - 60, d - 60, 30, 30)))).toEqual([]);
    if (w >= 60) { const share = r.trees.filter((t) => t.kind === 'evergreen').length / r.trees.length; expect(share).toBeGreaterThan(0.1); expect(share).toBeLessThan(0.45); }
  });
  it('keeps paths and play clear', () => {
    const keep = [box(100, 4, 0, 38)], r = plantPark({ park: box(100, 80), streets, keep });
    expect(r.trees.some((t) => pointInPolygon(t, keep[0]!))).toBe(false);
    expect(totalArea(intersection([...r.beds, ...r.berms.map((b) => b.base)], keep))).toBeLessThan(1e-3);
  });
});
