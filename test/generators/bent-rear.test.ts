/** A shared rear line that bends with its block keeps the bend where a straight one would stray (SPEC 7.3). Synthetic. */
import { describe, expect, it } from 'vitest';
import { pt, polygonArea } from '../../src/geometry/index.ts';
import { straightenWalls } from '../../src/generators/lots/cells.ts';

const area = (r: { x: number; y: number }[]) => polygonArea({ outer: r, holes: [] });
// Two rows back to back in a block that bends 15 m at its middle.
const outline = [pt(0, 0), pt(100, 15), pt(200, 0), pt(200, 60), pt(100, 75), pt(0, 60)];
const front = [pt(0, 0), pt(100, 15), pt(200, 0), pt(200, 30), pt(100, 45), pt(0, 30)];
const back = [pt(0, 30), pt(100, 45), pt(200, 30), pt(200, 60), pt(100, 75), pt(0, 60)];

describe('rear line of two rows in a bent block', () => {
  it('is one straight line by default, which leaves one row shallower', () => {
    const [a, b] = straightenWalls([front, back], outline, 0.3, 1);
    expect(a!.some((p) => p.x === 100 && p.y === 45)).toBe(false);
    expect(area(a!)).toBeCloseTo(4500, 6);
    expect(area(a!) + area(b!)).toBeCloseTo(area(outline), 6);
  });
  it('keeps its bend where a straight line would stray past the limit', () => {
    const [a, b] = straightenWalls([front, back], outline, 1, 1, 1);
    expect(area(a!)).toBeCloseTo(6000, 6);
    expect(area(b!)).toBeCloseTo(6000, 6);
  });
});
