/** The rear line and the rear lane stand where both rows are the same percentage off the depth they aim for, and rows reach all of the land (SPEC 27.A2, A3). */
import { describe, expect, it } from 'vitest';
import { allocateAll, planOf, unallocated } from '../../src/app/allocate.ts';
import { reaches } from '../../src/app/defaults.ts';
import { migrateDoc, type Doc } from '../../src/app/docmodel.ts';
import { bounds, totalArea } from '../../src/geometry/index.ts';
import { blockDoc, box, type Case } from './blocks.ts';

const deep = (D: number, more: Partial<Case> = {}) => blockDoc({ id: 'b', ring: box(0, 0, 200, D), lanes: true, ...more });
/** How far the long rear lane stands from the block's two long sides (m). */
const lane = (d: Doc): { south: number; north: number } => {
  const p = planOf(d), b = bounds(p.roads.blocks[0]!.outer), c = p.fabric.lanes.map((l) => ({ w: l.width, x: bounds(l.polygon.flatMap((g) => g.outer)) })).sort((x, y) => y.x.maxX - y.x.minX - (x.x.maxX - x.x.minX))[0]!;
  return { south: c.x.minY - b.minY, north: b.maxY - c.x.maxY };
};
const all = (d: Doc): Doc => ({ ...d, allLand: true }), left = (d: Doc) => totalArea(unallocated(planOf(d).fabric));

describe('a rear lane with the same kind of lot on both sides', () => {
  for (const D of [100, 106]) it(`stands in the middle of a block ${D} m deep`, () => { const a = lane(all(deep(D))); expect(a.south).toBeCloseTo((D - 6) / 2, 0); expect(Math.abs(a.south - a.north)).toBeLessThan(0.5); });
  it('is placed there by the step that allocates the land, and comes out the same from the saved project', () => {
    const a = allocateAll(planOf(deep(106))), at = lane(a.plan.doc); expect(a.now).toEqual({ land: 0, failing: 0, noStreet: 0 }); expect(Math.abs(at.south - at.north)).toBeLessThan(0.5);
    expect(planOf(migrateDoc(JSON.parse(JSON.stringify(a.plan.doc)))).fabric.lots.map((l) => l.polygon)).toEqual(a.plan.fabric.lots.map((l) => l.polygon));
  }, 120_000);
  it('is not placed past the usual depth in an ordinary layout', () => expect(planOf(deep(106)).fabric.lanes).toEqual([]));
});
describe('rows that reach all of the land', () => {
  for (const D of [128, 136]) it(`leave nothing on a block ${D} m deep with rear lanes`, () => { expect(left(deep(D))).toBeGreaterThan(200); expect(left(all(deep(D)))).toBeLessThan(1); }, 120_000);
  it('stop at a greatest depth the person fixed', () => {
    const d = { ...all(deep(136)), maxLotDepth: 40 }; expect(reaches(d)).toBe(false); expect(Math.max(...planOf(d).fabric.lots.map((l) => l.depth))).toBeLessThanOrEqual(40 * 1.5 + 0.5); expect(left(d)).toBeGreaterThan(200);
  }, 120_000);
  it('are saved with the project', () => { const d = migrateDoc(JSON.parse(JSON.stringify(all(deep(106))))); expect(d.allLand).toBe(true); expect(lane(d)).toEqual(lane(all(deep(106)))); });
});
describe('the same block placed another way', () => {
  const size = (d: Doc) => { const f = planOf(d).fabric; return { lots: f.lots.length, left: Math.round(totalArea(unallocated(f))), areas: f.lots.map((l) => Math.round(l.area)).sort((a, b) => a - b) }; };
  const about = (a: number): [number, number][] => box(0, 0, 200, 106).map(([x, y]) => [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a)]), mirror = (r: readonly (readonly [number, number])[]) => r.map(([x, y]): [number, number] => [-x, y]).reverse(), was = size(all(deep(106)));
  const same = (d: Doc) => { const s = size(all(d)); expect(s.lots).toBe(was.lots); expect(s.left).toBe(was.left); s.areas.forEach((a, i) => expect(Math.abs(a - was.areas[i]!)).toBeLessThan(6)); };
  it('turned a quarter', () => same(deep(106, { ring: about(Math.PI / 2) })));
  it('turned 17 degrees', () => same(deep(106, { ring: about((17 * Math.PI) / 180) })));
  it('mirrored', () => same(deep(106, { ring: mirror(box(0, 0, 200, 106)) })));
  it('moved 1 cm on one side: the lane holds its place', () => { const a = lane(all(deep(106))), b = lane(all(deep(106, { ring: box(0, 0, 200, 106.01) }))); expect(Math.abs(a.south - b.south)).toBeLessThan(0.05); expect(Math.abs(a.north - b.north)).toBeLessThan(0.05); });
  // How a row is cut along its street still turns on a centimetre of depth, in ordinary layouts too (SPEC 27.G).
  it.fails('moved 1 cm on one side: the same lots (not met now)', () => same(deep(106, { ring: box(0, 0, 200, 106.01) })));
});
