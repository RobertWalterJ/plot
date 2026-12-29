/** Work a street search does once (SPEC 14, speed): the answers are the ones it would work out again. */
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { distanceToRing } from '../../src/generators/roads/ends.ts';
import { filletPolyline } from '../../src/geometry/alignment.ts';
import { closestOnSegment, pt } from '../../src/geometry/index.ts';
import { distToLine, roundedLine } from '../../src/principles/curvilinear.ts';

const at = fc.tuple(fc.integer({ min: 0, max: 4000 }), fc.integer({ min: 0, max: 4000 })).map(([x, y]) => pt(x / 8, y / 8));
const line = fc.array(at, { minLength: 2, maxLength: 8 });

describe('a street worked out once', () => {
  it('is rounded as it would be again, and is one line for one street', async () => {
    await fc.assert(fc.property(line, fc.constantFrom(0, 12, 60), (points, corner) => {
      expect(roundedLine(points, corner)).toEqual(filletPolyline([...points], corner));
      expect(roundedLine(points.map((p) => ({ ...p })), corner)).toBe(roundedLine(points, corner));
    }), { numRuns: 200 });
  });
  it('is as far from a place as its nearest stretch, and so is a ring', async () => {
    await fc.assert(fc.property(at, line, (p, l) => {
      const far = (closed: boolean) => Math.min(...l.slice(0, closed ? l.length : -1).map((a, i) => closestOnSegment(p, a, l[(i + 1) % l.length]!).dist));
      expect(distToLine(p, l)).toBeCloseTo(far(false), 9);
      expect(distanceToRing(p, l)).toBeCloseTo(far(true), 9);
    }), { numRuns: 400 });
  });
});
