import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  analyseDrainage, d8Directions, downstream, findDepressions, flowAccumulation, flowPath, makeGrid, priorityFlood, type Grid,
} from '../../src/terrain/index.ts';

const gridOf = (nx: number, ny: number, f: (i: number, j: number) => number): Grid => {
  const g = makeGrid({ minX: 0, minY: 0, maxX: nx, maxY: ny }, 1);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) g.z[j * nx + i] = f(i, j);
  return g;
};

describe('Priority-Flood and D8', () => {
  const bowl = gridOf(21, 21, (i, j) => 100 + 0.5 * (Math.abs(i - 10) + Math.abs(j - 10)) - 3 + 3 * (i === 0 || j === 0 || i === 20 || j === 20 ? 1 : 0));

  it('finds and measures a closed depression', () => {
    const d = analyseDrainage(bowl, { minDepressionDepth: 0.001 });
    expect(d.depressions).toHaveLength(1);
    const dep = d.depressions[0]!;
    expect(dep.maxDepth).toBeGreaterThan(1);
    expect(dep.volume).toBeGreaterThan(10);
    expect(dep.pit.x).toBeCloseTo(10.5, 6);
  });

  it('treats an inlet at the bottom as a drain, not a depression', () => {
    const lowest = 10 * 21 + 10;
    const d = analyseDrainage(bowl, { outlets: [lowest], minDepressionDepth: 0.001 });
    expect(d.depressions).toHaveLength(0);
    expect(d.outletOf[0]).toBeDefined();
    expect(d.outletOf[11 * 21 + 11]).toBe(lowest);
  });

  it('follows the flow path downhill to the edge', () => {
    const slope = gridOf(30, 10, (i) => 100 - 0.1 * i);
    const d = analyseDrainage(slope);
    const path = flowPath(slope, d.direction, { x: 1.5, y: 5.5 });
    expect(path.at(-1)!.x).toBeGreaterThan(28);
    for (let k = 1; k < path.length; k++) expect(path[k]!.x).toBeGreaterThanOrEqual(path[k - 1]!.x);
  });

  it('leaves no interior sink, every path ends at an outlet and accumulation is conserved (property)', async () => {
    await fc.assert(fc.property(
      fc.integer({ min: 5, max: 24 }), fc.integer({ min: 5, max: 24 }), fc.integer(),
      (nx, ny, seed) => {
        let s = (seed >>> 0) || 1;
        const rnd = () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
        const g = gridOf(nx, ny, () => Math.round(rnd() * 20) / 4); // plenty of flats and ties
        // Some no-data cells in the middle.
        for (let k = 0; k < 3; k++) g.z[(1 + Math.floor(rnd() * (ny - 2))) * nx + 1 + Math.floor(rnd() * (nx - 2))] = NaN;
        const f = priorityFlood(g);
        const dir = d8Directions(g, f);
        let valid = 0;
        for (let c = 0; c < g.z.length; c++) {
          if (Number.isNaN(g.z[c]!)) continue;
          valid++;
          expect(f.filled[c]!).toBeGreaterThanOrEqual(g.z[c]! - 1e-12);
          if (f.outlet[c]) { expect(dir[c]).toBe(-1); continue; }
          // Interior cell: a strictly lower neighbour exists (no sink).
          expect(dir[c]).toBeGreaterThanOrEqual(0);
          const t = downstream(g, dir, c);
          expect(f.filled[t]!).toBeLessThan(f.filled[c]!);
          // And following directions reaches an outlet.
          let k = c, steps = 0;
          while (!f.outlet[k] && steps++ <= g.z.length) k = downstream(g, dir, k);
          expect(f.outlet[k]).toBe(1);
        }
        const acc = flowAccumulation(g, dir, f.order);
        let atOutlets = 0;
        for (let c = 0; c < g.z.length; c++) if (f.outlet[c]) atOutlets += acc[c]!;
        expect(atOutlets).toBe(valid);
        // Depressions are exactly the filled cells.
        for (const dep of findDepressions(g, f, 1e-9)) for (const c of dep.cells) expect(f.filled[c]! - g.z[c]!).toBeGreaterThan(0);
      },
    ), { numRuns: 80 });
  });
});
