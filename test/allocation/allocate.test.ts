/** Every piece of land in a plan has a use, and a kept block takes only what it may to reach its street. */
import { expect, it } from 'vitest';
import { allocate, allocateAll, laneMoved, parklandOf, planOf } from '../../src/app/allocate.ts';
import { migrateDoc } from '../../src/app/docmodel.ts';
import { bounds } from '../../src/geometry/index.ts';
import { BLOCKS, blockDoc, box } from './blocks.ts';
import { held } from './check.ts';

it('changes nothing where nothing is wrong', () => { const d = blockDoc(BLOCKS.control), a = held(d); expect(a.plan.fabric.lots.map((l) => l.polygon)).toEqual(planOf(d).fabric.lots.map((l) => l.polygon)); });
it('brings a fixed park to its street across its whole side where the land between is small', () => {
  const j = held(blockDoc(BLOCKS.park)).joined!; expect(j).toHaveLength(1); expect(j[0]!.took).toBeCloseTo(90, 0); expect(j[0]!.within).toBe(true);
}, 120_000);
it('gives a park in the middle of a block a way of its own, not the whole of its street side', () => {
  const a = held(blockDoc(BLOCKS.parkMid)), way = a.plan.fabric.remnants.find((r) => r.planned === 'p-edge')!, b = bounds(way.polygon.outer);
  expect(b.maxX - b.minX).toBeCloseTo(12.5, 1); expect(b.maxY - b.minY).toBeCloseTo(20, 1); expect(a.joined![0]!.took).toBeCloseTo(250, 0);
}, 240_000);
it('shares out the land behind a development parcel', () => { expect(held(blockDoc(BLOCKS.parcel)).joined).toEqual([]); }, 240_000);
it('gives back no plan, and says why, where land has no use within the limits', () => {
  const got = allocate(blockDoc({ id: 'tiny', ring: box(0, 0, 14, 9) })); expect('none' in got && got.land.length > 0 && /m² that no lot, park or parcel can take/.test(got.none)).toBe(true);
});
it('does not take a plan for finished where a block was given no use', () => {
  const d = blockDoc(BLOCKS.control), got = allocate({ ...d, zones: { ...d.zones, children: d.zones.children.map((c) => ({ ...c, program: undefined })) } }); expect('none' in got && got.land.length).toBeGreaterThan(0);
});
it('moves one rear lane, keeps it from the saved file, and leaves the others where they were', () => {
  const p = planOf(blockDoc(BLOCKS.pond)), l = p.fabric.lanes[0]!, d = laneMoved(p, l.id, 6)!, q = planOf(d), r = planOf(migrateDoc(JSON.parse(JSON.stringify(d)))), y = (x: typeof p) => x.fabric.lanes[0]!.centreline.map((c) => c.y);
  expect(q.fabric.lanes).toHaveLength(1); for (const [i, v] of y(q).entries()) expect(Math.abs(v - y(p)[i]!)).toBeCloseTo(6, 3); expect(r.fabric.lanes[0]!.polygon).toEqual(q.fabric.lanes[0]!.polygon);
}, 60_000);
it('names the source of the parkland a plan has to have', () => {
  const d = blockDoc(BLOCKS.park), p = planOf({ ...d, brief: [{ id: 'k', use: 'park', count: 1, area: 2000 }] } as typeof d); expect(parklandOf(p).needs).toEqual({ area: 2000, from: 'the brief' }); expect(parklandOf(planOf({ ...d, yield: { ...d.yield, parkland: { ...d.yield.parkland, policy: 'planning-act' } } })).needs!.from).toBe('the Planning Act rate');
  expect(parklandOf(planOf({ ...d, yield: { ...d.yield, parkland: { ...d.yield.parkland, policy: 'toronto' } } })).needs!.from).toBe('the municipal parkland rule');
}, 60_000);
// Until 2027-01-01 the first layout gave this parcel 45% more land. It now holds to the one tolerance from the start (SPEC 27.B2a).
it('lets a parcel take no more in the first layout than it may grow, and states what it took', () => {
  const a = allocateAll(planOf(blockDoc(BLOCKS.corner)));
  for (const j of a.joined!) { expect(j.share).toBeLessThanOrEqual(0.1 + 1e-3); expect(j.within).toBe(true); } expect(a.now.land).toBeLessThan(1);
}, 60_000);
