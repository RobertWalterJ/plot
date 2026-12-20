/**
 * The block depth advisory (SPEC 7.3, `design.block.depth`): whole lot depths between streets. Synthetic rectangles:
 * a street along y = 0 with a 16.5 m right-of-way, and either a second street parallel to it or the site boundary behind.
 */
import { describe, expect, it } from 'vitest';
import { pt, rect } from '../../src/geometry/index.ts';
import { blockDepthChecks } from '../../src/generators/lots/blockDepth.ts';
import { designDefault } from '../../src/generators/lots/designDefaults.ts';

const W = 16.5, H = W / 2, TARGET = 32, MAX = 45;
const streetA = { id: 'A', points: [pt(-50, 0), pt(250, 0)] };
const rowA = rect(-50, -H, 250, H);
/** Two parallel streets with a block `depth` deep between them. */
const between = (depth: number) => {
  const y = H + depth + H;
  return blockDepthChecks({
    blocks: [{ id: 'B1', polygon: rect(0, H, 200, H + depth) }],
    streets: [streetA, { id: 'B', points: [pt(-50, y), pt(250, y)] }],
    row: [rowA, rect(-50, y - H, 250, y + H)], targetDepth: TARGET, maxDepth: MAX,
  });
};
/** One street, the site boundary `depth` behind it. */
const backed = (depth: number) => blockDepthChecks({
  blocks: [{ id: 'B1', polygon: rect(0, H, 200, H + depth) }], streets: [streetA], row: [rowA], targetDepth: TARGET, maxDepth: MAX,
});

describe('block depth advisory', () => {
  it('passes two lot depths between parallel streets and one lot depth to the boundary', () => {
    expect(between(2 * TARGET)).toEqual([]);
    expect(backed(TARGET)).toEqual([]);
    expect(backed(MAX)).toEqual([]);
  });

  it('reports a block too shallow for two lots between streets, with the shift that fixes it', () => {
    const v = between(40);
    expect(v.length).toBe(2); // one per street: either could move
    for (const x of v) {
      expect(x.ruleId).toBe('design.block.depth');
      expect(x.required).toBeCloseTo(2 * TARGET, 6);
      expect(x.provided).toBeCloseTo(40, 0);
      expect(x.delta).toBeCloseTo(x.provided - x.required, 9);
      expect(x.comparator).toBe('min');
      expect(x.citation.clause).toContain('Plot design default');
      expect(x.title).toMatch(/Moving the street about 2\d\.\d m away from the block/);
    }
    expect(v.map((x) => x.geometryRef).sort()).toEqual(['B1:A', 'B1:B']);
  });

  it('reports land deeper than the maximum lot depth to the boundary, and stays quiet within the tolerance', () => {
    const v = backed(60);
    expect(v).toHaveLength(1);
    expect(v[0]!.required).toBe(MAX);
    expect(v[0]!.comparator).toBe('max');
    expect(backed(TARGET - designDefault('design.block.depthTolerance') + 0.5)).toEqual([]);
  });
});
