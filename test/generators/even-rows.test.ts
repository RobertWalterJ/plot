/**
 * Two rows of lots back to back share a rear line down the middle of their block (SPEC 7.3): neither row takes depth the
 * other needs for a house. The sites are synthetic.
 */
import { describe, expect, it } from 'vitest';
import { intersection, offset, polygon, totalArea } from '../../src/geometry/index.ts';
import { simplifyPartition } from '../../src/generators/lots/cells.ts';
import type { Lot } from '../../src/generators/lots/index.ts';
import { housesOf } from '../../src/principles/houses.ts';
import { MEASUREMENT_SITES } from '../measurementSites.ts';

/** Most the lots either side of a rear line may differ in depth (m): the line may leave the middle by half of it. */
const DEPTH_GAP = 6;

/** The way each lot runs back from its street. */
const inward = (l: Lot) => {
  const f = l.lines.filter((x) => x.role === 'front'), a = f[0]!.a, b = f[f.length - 1]!.b, o = l.polygon.outer;
  const c = { x: o.reduce((s, p) => s + p.x, 0) / o.length - (a.x + b.x) / 2, y: o.reduce((s, p) => s + p.y, 0) / o.length - (a.y + b.y) / 2 }, d = Math.hypot(c.x, c.y);
  return { x: c.x / d, y: c.y / d };
};

describe('rows back to back', () => {
  const { fab } = MEASUREMENT_SITES.find((s) => s.key === 'h10')!.make();
  it('are about as deep as each other', () => {
    const lots = fab.lots, way = lots.map(inward), gaps: number[] = [];
    for (let i = 0; i < lots.length; i++) for (let j = i + 1; j < lots.length; j++) {
      const a = lots[i]!, b = lots[j]!;
      if (a.blockId !== b.blockId || way[i]!.x * way[j]!.x + way[i]!.y * way[j]!.y > -0.9) continue;
      if (totalArea(intersection(offset([a.polygon], 0.5), [b.polygon])) > 1.5) gaps.push(Math.abs(a.depth - b.depth));
    }
    expect(gaps.length).toBeGreaterThan(30);
    expect(Math.max(...gaps)).toBeLessThanOrEqual(DEPTH_GAP);
  });
  it('each have room for a house', () => expect(housesOf(fab.lots).none).toEqual([]));
});

describe('a rear line right across a block', () => {
  // A block 200 m long whose middle line bows 8 m, split along it into two cells.
  const bow = Array.from({ length: 41 }, (_, i) => ({ x: 5 * i, y: 33 + 8 * Math.sin((Math.PI * i) / 40) }));
  const outline = [{ x: 0, y: 0 }, { x: 200, y: 0 }, { x: 200, y: 33 }, { x: 200, y: 66 }, { x: 0, y: 66 }, { x: 0, y: 33 }];
  const cells = [[{ x: 0, y: 0 }, { x: 200, y: 0 }, ...[...bow].reverse()], [...bow, { x: 200, y: 66 }, { x: 0, y: 66 }]];
  const cut = (across: 'middle' | 'chord') => simplifyPartition(cells, outline, 0.3, 1, Infinity, across);

  it('follows the middle, with few bends and none sharp enough to notch a lot', () => {
    const [a, b] = cut('middle') as [typeof bow, typeof bow], line = a.slice(2).reverse();
    expect(line.length).toBeGreaterThan(2);
    expect(line.length).toBeLessThan(9);
    for (const p of bow) {
      const k = line.findIndex((q) => q.x >= p.x - 1e-9), q = line[k]!, o = line[Math.max(0, k - 1)]!, y = q.x === o.x ? q.y : o.y + ((q.y - o.y) * (p.x - o.x)) / (q.x - o.x);
      expect(Math.abs(y - p.y)).toBeLessThanOrEqual(DEPTH_GAP / 2);
    }
    for (let i = 1; i + 1 < line.length; i++) {
      const [o, p, q] = [line[i - 1]!, line[i]!, line[i + 1]!];
      expect((Math.abs(Math.atan2(q.y - p.y, q.x - p.x) - Math.atan2(p.y - o.y, p.x - o.x)) * 180) / Math.PI).toBeLessThan(10);
    }
    // Still an exact partition.
    expect(totalArea(intersection([polygon(a)], [polygon(b)]))).toBeLessThan(1e-6);
    expect(totalArea([polygon(a), polygon(b)])).toBeCloseTo(200 * 66, 6);
  });
  it('is one straight line only where that is asked for', () => expect(cut('chord')[0]).toHaveLength(4));
});
