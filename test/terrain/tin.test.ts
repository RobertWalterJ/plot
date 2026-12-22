import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { buildTin, contourLevels, elevationAt, makeGrid, sampleTinToGrid, slopeAspect, tinContours, tinToGrid, longTriangles } from '../../src/terrain/index.ts';

const edges = (t: { triangles: Uint32Array }) => {
  const s = new Set<string>();
  for (let k = 0; k < t.triangles.length; k += 3) for (let e = 0; e < 3; e++) {
    const a = t.triangles[k + e]!, b = t.triangles[k + (e + 1) % 3]!;
    s.add(a < b ? `${a}:${b}` : `${b}:${a}`);
  }
  return s;
};

describe('TIN', () => {
  it('interpolates every input point exactly (property)', async () => {
    await fc.assert(fc.property(
      fc.uniqueArray(fc.tuple(fc.integer({ min: 0, max: 400 }), fc.integer({ min: 0, max: 400 })), { minLength: 5, maxLength: 60, selector: ([x, y]) => `${x},${y}` }),
      fc.array(fc.double({ min: 70, max: 450, noNaN: true }), { minLength: 60, maxLength: 60 }),
      (xy, zs) => {
        const pts = [{ x: 0, y: 0, z: 100 }, { x: 500, y: 0, z: 101 }, { x: 0, y: 500, z: 102 }, ...xy.map(([x, y], i) => ({ x: x / 4, y: y / 4, z: zs[i]! }))];
        const t = buildTin({ points: pts });
        for (const p of pts) expect(elevationAt(t, p.x, p.y)).toBeCloseTo(t.z[t.x.findIndex((x, i) => x === p.x && t.y[i] === p.y)]!, 9);
        // And the stored elevation is the input's, unless another point shared its position.
        for (const p of pts) {
          if (pts.filter((q) => q.x === p.x && q.y === p.y).length > 1) continue;
          const i = t.x.findIndex((x, k) => x === p.x && t.y[k] === p.y);
          expect(t.z[i]).toBe(p.z);
        }
      },
    ), { numRuns: 60 });
  });

  it('reproduces a plane anywhere inside the hull', () => {
    const pts = [];
    for (let x = 0; x <= 100; x += 10) for (let y = 0; y <= 100; y += 10) pts.push({ x, y, z: 100 + 0.02 * x - 0.01 * y });
    const t = buildTin({ points: pts });
    for (const [x, y] of [[13.7, 44.2], [99.9, 0.1], [50, 50], [3, 97]]) expect(elevationAt(t, x!, y!)).toBeCloseTo(100 + 0.02 * x! - 0.01 * y!, 9);
    expect(elevationAt(t, 150, 50)).toBeNaN();
  });

  it('forces breaklines into the triangulation', () => {
    const pts = [];
    for (let x = 0; x <= 40; x += 10) for (let y = 0; y <= 40; y += 10) pts.push({ x, y, z: 100 });
    // A diagonal that the Delaunay edge set does not contain.
    const line = [{ x: 0, y: 0, z: 100 }, { x: 40, y: 25, z: 101 }];
    const t = buildTin({ points: pts, breaklines: [line] });
    expect(t.constraints.length).toBeGreaterThan(0);
    const e = edges(t);
    for (const [a, b] of t.constraints) expect(e.has(a < b ? `${a}:${b}` : `${b}:${a}`)).toBe(true);
    expect(elevationAt(t, 20, 12.5)).toBeCloseTo(100.5, 9);
  });

  it('skips a crossing breakline with a warning instead of failing', () => {
    const pts = [];
    for (let x = 0; x <= 40; x += 10) for (let y = 0; y <= 40; y += 10) pts.push({ x, y, z: 100 });
    const t = buildTin({ points: pts, breaklines: [[{ x: 0, y: 0, z: 100 }, { x: 40, y: 35, z: 100 }], [{ x: 0, y: 35, z: 100 }, { x: 40, y: 0, z: 100 }]] });
    expect(t.warnings.some((w) => w.code === 'constraint-skipped')).toBe(true);
  });

  it('lets a breakline vertex override a spot height at the same place', () => {
    const t = buildTin({ points: [{ x: 0, y: 0, z: 1 }, { x: 10, y: 0, z: 1 }, { x: 0, y: 10, z: 1 }, { x: 10, y: 10, z: 1 }], breaklines: [[{ x: 0, y: 0, z: 5 }, { x: 10, y: 0, z: 5 }]] });
    expect(elevationAt(t, 0, 0)).toBe(5);
    expect(t.warnings.some((w) => w.code === 'duplicate-position')).toBe(true);
  });

  it('needs three points in a plane to start', () => {
    expect(() => buildTin({ points: [{ x: 0, y: 0, z: 1 }, { x: 1, y: 1, z: 1 }, { x: 2, y: 2, z: 1 }] })).toThrow();
  });

  it('draws contour lines along a plane and flags long triangles', () => {
    const pts = [];
    for (let x = 0; x <= 100; x += 10) for (let y = 0; y <= 100; y += 10) pts.push({ x, y, z: 100 + 0.1 * x });
    const t = buildTin({ points: pts });
    const levels = contourLevels(t, 2, 100);
    expect(levels[0]).toBe(100);
    const lines = tinContours(t, [105]);
    expect(lines).toHaveLength(1);
    for (const p of lines[0]!.points) expect(p.x).toBeCloseTo(50, 9);
    expect(lines[0]!.closed).toBe(false);
    expect(longTriangles(t, 5).count).toBeGreaterThan(0);
    expect(longTriangles(t, 50).count).toBe(0);
  });

  it('closes contour rings around a hill', () => {
    const pts = [];
    for (let x = 0; x <= 100; x += 10) for (let y = 0; y <= 100; y += 10) pts.push({ x, y, z: 100 + 10 * Math.exp(-(((x - 50) ** 2 + (y - 50) ** 2) / 600)) });
    const t = buildTin({ points: pts });
    const rings = tinContours(t, [105]);
    expect(rings).toHaveLength(1);
    expect(rings[0]!.closed).toBe(true);
  });
});

describe('grids from a TIN', () => {
  const pts = [];
  for (let x = 0; x <= 100; x += 10) for (let y = 0; y <= 100; y += 10) pts.push({ x, y, z: 100 + 0.02 * x });
  const t = buildTin({ points: pts });

  it('samples the surface and leaves cells outside the TIN empty', () => {
    const g = sampleTinToGrid(t, makeGrid({ minX: -20, minY: 0, maxX: 120, maxY: 100 }, 2));
    expect(g.z.some((v) => Number.isNaN(v))).toBe(true);
    const i = Math.round((50 - g.x0) / 2), j = Math.round((50 - g.y0) / 2);
    expect(g.z[j * g.nx + i]).toBeCloseTo(100 + 0.02 * (g.x0 + i * 2), 9);
  });

  it('gives slope and the downhill direction', () => {
    const g = tinToGrid(t, 2);
    const { slope, aspect } = slopeAspect(g);
    const c = Math.floor(g.ny / 2) * g.nx + Math.floor(g.nx / 2);
    expect(slope[c]).toBeCloseTo(0.02, 6);
    expect(aspect[c]).toBeCloseTo(270, 3); // rising to the east, so water runs west
  });
});
