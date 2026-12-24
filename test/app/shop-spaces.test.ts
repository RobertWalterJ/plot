import { describe, expect, it } from 'vitest';
import { polygon, pt } from '../../src/geometry/index.ts';
import { migrateDoc } from '../../src/app/docmodel.ts';
import { shopSpaces } from '../../src/app/shopSpaces.ts';
import type { PlacedBrief } from '../../src/app/subdivide.ts';

const box = (w: number, d: number) => polygon([pt(0, 0), pt(w, 0), pt(w, d), pt(0, d)]);
const block = (more: object) => ({ id: 'b', floor: 0, homes: 0, ...more }) as unknown as PlacedBrief;

describe('shop spaces on the plan', () => {
  it('counts one for each building, and shares the block\'s shop floor by size', () => {
    const flats = { buildings: [{ polygon: box(40, 20), front: box(30, 10) }, { polygon: box(40, 20), front: box(10, 10) }, { polygon: box(40, 20) }] };
    expect(shopSpaces([block({ floor: 320, flats })]).map(Math.round)).toEqual([240, 80]);
    expect(shopSpaces([block({ floor: 680, shops: { buildings: [{ polygon: box(40, 17) }] } })])).toEqual([680]);
    expect(shopSpaces([block({ floor: 400, plan: { buildings: [{ shops: 250 }, { shops: 0 }, { shops: 150 }] } })])).toEqual([250, 150]);
    expect(shopSpaces([block({ flats })])).toEqual([]);
  });
  it('keeps the shares in the project, and drops ones that make no sense', () => {
    expect([migrateDoc({}).shopShare, migrateDoc({}).shopTrade]).toEqual([null, null]);
    expect([migrateDoc({ shopShare: 40, shopTrade: 0 }).shopShare, migrateDoc({ shopShare: 40, shopTrade: 0 }).shopTrade]).toEqual([40, 0]);
    expect([migrateDoc({ shopShare: 140 }).shopShare, migrateDoc({ shopTrade: 100 }).shopTrade]).toEqual([null, null]);
  });
});
