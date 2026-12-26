/** Where uses go (docs/proposals/neighbourhood-structure.md, step 5): beside existing houses, a school, a civic site and shops. The site is synthetic. */
import { describe, expect, it } from 'vitest';
import type { BriefItem } from '../../src/app/brief.ts';
import { designReview } from '../../src/app/designReview.ts';
import { freshDoc, migrateDoc } from '../../src/app/docmodel.ts';
import { housesLines, housesSides, markSide } from '../../src/app/siteSides.ts';
import { distToLine } from '../../src/principles/curvilinear.ts';
import { SAMPLE_SUBURB_SITE } from '../../src/app/sample.ts';
import { intersection, polygon, totalArea, type Polygon } from '../../src/geometry/index.ts';
import { placeBlocks, type BlockAsk, type BlockSite } from '../../src/principles/blocks.ts';
import { stepMixBeside } from '../../src/principles/densityStep.ts';
import { densityOf, pupils } from '../../src/yield/pupils.ts';
import { layBrief } from '../layBrief.ts';

const item = (id: string, use: BriefItem['use'], more: Partial<BriefItem> = {}): BriefItem => ({ id, use, count: 1, area: null, ...more });
const square = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }, { x: 0, y: 100 }];

describe('sides with existing houses', () => {
  it('are marked and cleared one at a time, and stay with their side as nodes move', () => {
    let doc = { boundary: square, besideHouses: markSide({ boundary: square }, 1, true) };
    doc = { ...doc, besideHouses: markSide(doc, 3, true) };
    expect(housesSides(doc)).toEqual([1, 3]);
    expect(housesLines(doc)[0]).toEqual([square[1], square[2]]);
    const moved = [{ x: 0, y: 0 }, { x: 110, y: -5 }, { x: 100, y: 100 }, { x: 0, y: 100 }];
    expect(housesSides({ ...doc, boundary: moved })).toEqual([1, 3]);
    expect(housesSides({ ...doc, besideHouses: markSide(doc, 1, false) })).toEqual([3]);
  });
  it('are kept in a saved project, and none is assumed in an older one', () => {
    expect(migrateDoc({ ...freshDoc(), besideHouses: [{ x: 1, y: 2 }, null, { x: 'a' }] } as never).besideHouses).toEqual([{ x: 1, y: 2 }]);
    const { besideHouses: _, ...old } = freshDoc();
    expect(migrateDoc(old as never).besideHouses).toEqual([]);
  });
});

const BRIEF = [item('mu', 'mixed_use', { count: 2 }), item('apt', 'apartment', { homes: 60 }), item('park', 'park'), item('civic', 'civic')];
const review = (r: ReturnType<typeof layBrief>) => (id: string) => designReview(r.doc, r.fab, r.roads.row).find((x) => x.id === id);

describe('uses on a plan', () => {
  const plain = layBrief('grid', BRIEF);
  const sides = [1, 2, 3], marks = sides.reduce((had, i) => markSide({ boundary: SAMPLE_SUBURB_SITE, besideHouses: had }, i, true), [] as { x: number; y: number }[]);
  const beside = layBrief('hierarchy', [item('apt', 'apartment', { homes: 60 })], { besideHouses: marks });
  it('puts the largest lots of the mix beside existing houses', () => {
    const lines = housesLines(beside.doc), next = beside.fab.lots.filter((l) => l.polygon.outer.some((q) => lines.some((x) => distToLine(q, x) < 1)));
    expect(next.length).toBeGreaterThan(20);
    expect(next.filter((l) => l.kind === 'detached').length / next.length).toBeGreaterThan(0.9);
    // The rest of the mix goes elsewhere on the site.
    expect(beside.fab.lots.filter((l) => l.kind !== 'detached').length).toBeGreaterThan(20);
    expect(review(beside)('houses.lots')!.ok).toBe(true);
    expect(review(beside)('houses.blocks')!.ok).toBe(true);
    expect(review(plain)('houses.blocks')).toBeUndefined();
  });
  it('puts a civic site beside the park, clear of every lot', () => {
    const at = plain.fab.placed!.find((b) => b.use === 'civic')!;
    expect(review(plain)('civic.park')!.ok).toBe(true);
    expect(totalArea(intersection([at.polygon], plain.fab.lots.map((l) => l.polygon)))).toBeLessThan(1e-3);
  });
  it('says whether the shops are on a main street and at a corner, and says nothing of a transit stop until one is marked', () => {
    expect(review(plain)('shops.street')!.ok).toBe(true);
    expect(review(plain)('shops.corner')!.ok).toBe(true);
    expect(review(plain)('shops.stop')).toBeUndefined();
  });
});

describe('pupils from new homes', () => {
  it('follow the kind of home, and are given as a range', () => {
    const p = pupils({ low: 100, medium: 100, high: 100 }, 'elementary');
    expect(p).toEqual({ least: 29, usual: 75, most: 125 });
    expect(pupils({ low: 0, medium: 0, high: 0 }, 'secondary').most).toBe(0);
    expect(['detached', 'semi-detached', 'townhouse', 'back_to_back_townhouse', 'apartment', 'mixed_use'].map(densityOf)).toEqual(['low', 'low', 'medium', 'medium', 'high', 'high']);
  });
});

describe('the search for a place', () => {
  const box = (x0: number, y0: number, x1: number, y1: number) => polygon([{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }]);
  const street = { line: [{ x: 0, y: 200 }, { x: 600, y: 200 }], width: 20, main: true };
  const at: BlockSite = { site: box(0, 0, 600, 400), streets: [street], entries: [{ x: 0, y: 200 }], free: [box(0, 0, 600, 190), box(0, 210, 600, 400)], parks: [], lotDepth: 32 };
  const west = [{ x: 0, y: 0 }, { x: 0, y: 400 }], put = (use: BlockAsk['use'], more: Partial<BlockSite> = {}, ask: Partial<BlockAsk> = {}) => placeBlocks({ ...at, ...more }, [{ item: 'a', use, area: 5000, ...ask } as BlockAsk]).placed[0]!.polygon;
  const from = (p: Polygon) => Math.min(...p.outer.map((q) => distToLine(q, west)));
  it('keeps a tall or busy block a row of lots from existing houses, unless the person placed it', () => {
    expect(from(put('apartment'))).toBeLessThan(32);
    expect(from(put('apartment', { houses: [west] }))).toBeGreaterThanOrEqual(31);
    expect(from(put('apartment', { houses: [west] }, { at: { x: 40, y: 150 } }))).toBeLessThan(32);
  });
  it('keeps the shares of the whole site when the largest homes go beside houses', () => {
    const types = [{ id: 'd', share: 40, front: 12 }, { id: 's', share: 30, front: 8 }, { id: 't', share: 30, front: 6 }], areas = [20, 30, 40], by = 15, mixes = stepMixBeside(types, areas, by, 0.7);
    const homes = [...areas, by].map((a, i) => a / types.reduce((n, t) => n + mixes[i]![t.id]! * t.front, 0)), all = homes.reduce((n, h) => n + h, 0);
    expect(mixes[3]!['d']).toBeCloseTo(1, 6);
    for (const t of types) expect(homes.reduce((n, h, i) => n + h * mixes[i]![t.id]!, 0) / all).toBeCloseTo(t.share / 100, 1);
  });
});
