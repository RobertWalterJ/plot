import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { stepMix, walkToNearest } from '../../src/principles/densityStep.ts';
import { buildGraph } from '../../src/principles/network.ts';

const TYPES = [{ id: 'detached', share: 60, front: 12 }, { id: 'semi', share: 30, front: 9 }, { id: 'town', share: 10, front: 6 }];
const homes = (mix: Record<string, number>, area: number, types = TYPES) => area / types.reduce((s, t) => s + mix[t.id]! * t.front, 0);

describe('density step from a centre', () => {
  it('puts the narrow homes nearest and the wide ones farthest', () => {
    const [near, , far] = stepMix(TYPES, [1, 2, 7], 1);
    expect(near!.town).toBeGreaterThan(0.5);
    expect(near!.detached).toBeCloseTo(0, 6);
    expect(far!.town).toBeCloseTo(0, 6);
  });
  it('is the even mix with no step', () => {
    for (const m of stepMix(TYPES, [1, 2, 7], 0)) { expect(m.detached).toBeCloseTo(0.6, 9); expect(m.town).toBeCloseTo(0.1, 9); }
  });
  it('keeps the shares of the whole site for any mix, land and step', async () => {
    const n = fc.integer({ min: 1, max: 100 });
    await fc.assert(fc.property(fc.tuple(n, n, n), fc.tuple(n, n, n), fc.integer({ min: 0, max: 10 }), (shares, areas, s) => {
      const types = TYPES.map((t, i) => ({ ...t, share: shares[i]! })), all = shares[0] + shares[1] + shares[2], mixes = stepMix(types, areas, s / 10), h = mixes.map((m, i) => homes(m, areas[i]!, types)), total = h.reduce((a, b) => a + b, 0);
      mixes.forEach((m) => expect(Object.values(m).reduce((a, b) => a + b, 0)).toBeCloseTo(1, 6));
      types.forEach((t) => expect(Math.abs(mixes.reduce((a, m, i) => a + m[t.id]! * h[i]!, 0) / total - t.share / all)).toBeLessThan(0.005));
    }), { numRuns: 200 });
  });
  it('measures the walk along streets to the nearest centre', () => {
    const g = buildGraph([{ id: 'l', points: [{ x: 0, y: 0 }, { x: 300, y: 0 }, { x: 300, y: 400 }], kind: 'street' }]);
    expect(walkToNearest(g, [{ x: 0, y: 0 }], [{ x: 300, y: 400 }, { x: 100, y: 20 }]).map(Math.round)).toEqual([700, 100]);
  });
});
