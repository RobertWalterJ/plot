import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import { MIX_SHARES, mixShares, type MixBlock, type MixKind } from '../../src/principles/mixShares.ts';

const kinds: MixKind[] = [{ id: 'detached', share: 60, front: 12 }, { id: 'semi', share: 30, front: 7.5 }, { id: 'town', share: 10, front: 6, row: 3 }];
const block = (id: string, front: number, straight = front / 4, more: Partial<MixBlock> = {}): MixBlock => ({ id, front, straight, ...more });

describe('each block given its share of the housing mix before lots are cut (SPEC Phase 14, trial)', () => {
  it('gives every block shares that add up, and the site its own mix by frontage', () => {
    const blocks = [block('a', 900), block('b', 420), block('c', 260), block('d', 610), block('e', 330)], got = mixShares(blocks, kinds, false), all = blocks.reduce((s, b) => s + b.front, 0), whole = 60 * 12 + 30 * 7.5 + 10 * 6;
    for (const b of blocks) expect(Object.values(got.get(b.id)!).reduce((s, v) => s + v, 0)).toBeCloseTo(1, 9);
    for (const k of kinds) expect(Math.abs(blocks.reduce((s, b) => s + b.front * got.get(b.id)![k.id]!, 0) / all - (k.share * k.front) / whole)).toBeLessThan(0.04);
  });
  it('puts rows of townhouses only where a side is straight enough, and narrow lots toward the centre', () => {
    const got = mixShares([block('short', 400, 15, { centre: 1 }), block('near', 400, 100, { centre: 1 }), block('edge', 400, 100, { centre: 0 })], kinds, false);
    expect(got.get('short')!.town).toBe(0);
    expect(got.get('near')!.town! + got.get('near')!.semi!).toBeGreaterThan(got.get('edge')!.town! + got.get('edge')!.semi!);
  });
  it('keeps shares given before to the letter, so an edit to one block leaves the others as they were', () => {
    const blocks = [block('a', 900), block('b', 420), block('c', 260)], was = mixShares(blocks, kinds, false), now = mixShares([{ ...blocks[0]!, given: was.get('a')! }, { ...blocks[1]!, front: 380 }, { ...blocks[2]!, given: was.get('c')! }], kinds, false);
    expect(now.get('a')).toBe(was.get('a'));
    expect(now.get('c')).toBe(was.get('c'));
  });
  it('is the same every time, and adds up whatever the blocks (property)', async () => {
    await fc.assert(fc.property(fc.array(fc.tuple(fc.double({ min: 0, max: 1500, noNaN: true }), fc.double({ min: 0, max: 1, noNaN: true }), fc.option(fc.double({ min: 0, max: 1, noNaN: true }))), { minLength: 1, maxLength: 12 }), (xs) => {
      const blocks = xs.map(([f, s, c], i) => block(`b${i}`, f, f * s, c === null ? {} : { centre: c })), got = mixShares(blocks, kinds, false);
      expect([...mixShares(blocks, kinds, false)]).toEqual([...got]);
      for (const b of blocks) { const v = Object.values(got.get(b.id)!); expect(v.reduce((s, x) => s + x, 0)).toBeCloseTo(1, 6); for (const x of v) { expect(x).toBeGreaterThanOrEqual(0); expect(Math.abs(x / MIX_SHARES.whole - Math.round(x / MIX_SHARES.whole))).toBeLessThan(1e-6); } }
    }));
  });
});
