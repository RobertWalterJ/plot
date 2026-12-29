/** Scores that are nearly equal count as equal, whatever the last digit a browser gives them (SPEC 26.12). */
import { describe, expect, it } from 'vitest';
import { steady } from '../../src/geometry/index.ts';

describe('steady scores', () => {
  it('reads a figure the same with its last digit changed', () => {
    for (const v of [0, 0.01, 0.005, 1 / 3, 12.345, 30, 90.005, 120.5, 1e4]) for (const to of [1e-6, 0.01, 0.1]) { const near = Math.max(v, 1) * Number.EPSILON * 4; expect(steady(v + near, to), String(v)).toBe(steady(v, to)); expect(steady(v - near, to), String(v)).toBe(steady(v, to)); }
  });
  it('still tells apart what is really different', () => { expect(steady(12.4)).toBeGreaterThan(steady(12.3999)); expect(steady(90.05)).toBeGreaterThan(steady(90)); expect(steady(-1)).toBeLessThan(steady(1)); expect(steady(Infinity)).toBe(Infinity); });
});
