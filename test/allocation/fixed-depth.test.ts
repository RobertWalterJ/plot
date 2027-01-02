import { describe, expect, it } from 'vitest';
import { pastFixed, planOf } from '../../src/app/allocate.ts';
import { blockDoc, box } from './blocks.ts';

/** Invented blocks with a street on every side. Land left over in the middle used to join a lot and take it past the depth the person fixed. */
describe('land left over on a block with a fixed greatest depth', () => {
  for (const [W, D, m] of [[120, 92, 45], [120, 104, 45], [120, 116, 45], [120, 120, 45], [200, 100, 40], [200, 120, 40]] as const)
    it(`joins no lot past ${m} m on a block ${W} by ${D} m`, () => {
      const p = planOf({ ...blockDoc({ id: 'b', ring: box(0, 0, W, D) }), maxLotDepth: m, depthFixed: true });
      expect(p.fabric.lots.length).toBeGreaterThan(10); expect(pastFixed(p)).toBe(0);
    }, 120_000);
});
