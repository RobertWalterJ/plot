import { describe, expect, it } from 'vitest';
import { mixedUseCheck } from '../../src/app/mixedUse.ts';
import { migrateDoc } from '../../src/app/docmodel.ts';
import { SAMPLE_SUBURB_ACCESS, SAMPLE_SUBURB_SITE } from '../../src/app/sample.ts';
import type { YieldResult } from '../../src/yield/index.ts';
import { layoutStreets } from '../fabricChecks.ts';

/** One street 1 km long from a collector at its west end, 400 homes spread evenly along it. */
const street = [{ x: 0, y: 0 }, { x: 1000, y: 0 }];
const access = (externalClass: string) => [{ id: 'a', at: { x: 0, y: 0 }, externalClass, movement: 'full' as const }];
const plan = (more: object = {}) => migrateDoc({ boundary: [{ x: 0, y: -100 }, { x: 1000, y: -100 }, { x: 1000, y: 100 }, { x: 0, y: 100 }], streets: [{ id: 's', roadClass: 'local', points: street }], accessPoints: access('collector'), ...more });
const lots = Array.from({ length: 100 }, (_, i) => ({ polygon: { outer: [{ x: i * 10, y: -10 }, { x: i * 10 + 10, y: -10 }, { x: i * 10 + 10, y: 10 }, { x: i * 10, y: 10 }], holes: [] }, units: 4 }));
const fabric = { lots, massings: [], walkways: [] } as unknown as Parameters<typeof mixedUseCheck>[1];
const yields = (homes: number, people: number) => ({ byKey: { 'units.total': { value: homes }, 'population.total': { value: people } } }) as unknown as YieldResult;
const run = (more: object = {}, y = yields(400, 1000)) => mixedUseCheck(plan(more), fabric, y)!;
const pass = (r: ReturnType<typeof run>, test: string) => r.tests.find((t) => t.test === test)!.pass;

describe('the mixed use check on a plan', () => {
  it('counts homes within the walk along streets, from the way in', () => {
    const r = run({ nearbyShops: 0 });
    // Lots every 10 m: the 40 whose middles are within 400 m, 4 homes each.
    expect(r.tests.find((t) => t.test === 'access')!.text).toMatch(/^160 new homes are within a 400 m walk/);
    expect(pass(r, 'frontage')).toBe(true);
    expect(r.tests.find((t) => t.test === 'frontage')!.text).toContain('the main street in from the collector');
    expect(r.pass).toBe(true);
  });
  it('a local road outside is no frontage for shops, and a station is', () => {
    expect(pass(run({ accessPoints: access('local') }), 'frontage')).toBe(false);
    const tod = plan().principles.tod;
    expect(pass(run({ accessPoints: access('local'), principles: { tod: { ...tod, station: { x: 500, y: 0 } } } }), 'frontage')).toBe(true);
  });
  it('homes nearby count at the lower rate of the surrounding community', () => {
    const none = run().capacity.base, near = run({ nearbyHomes: 400 }).capacity.base;
    expect(near.localOwn).toBeCloseTo(none.localOwn, 9);
    expect(near.local - none.local).toBeGreaterThan(0);
    expect(near.local - none.local).toBeLessThan(none.local);
  });
  it('is not known until the person enters the shops nearby, and an old project opens that way', () => {
    expect(plan().nearbyShops).toBeNull();
    expect(plan({ nearbyShops: 0 }).nearbyShops).toBe(0);
    expect(run().pass).toBe(false);
  });
  it('has nothing to say with no homes', () => expect(mixedUseCheck(plan(), fabric, null)).toBeNull());
});

describe('clustering lots, concentrating density and mixing uses are separate choices', () => {
  it('clustering the lots adds no shops, apartments or density gradient', () => {
    for (const style of ['hierarchy', 'cluster'] as const) {
      const { doc } = layoutStreets([...SAMPLE_SUBURB_SITE], 'propose', 'curvilinear', style, SAMPLE_SUBURB_ACCESS);
      expect([doc.brief, doc.planned, doc.principles.tod.on], style).toEqual([[], [], false]);
    }
  }, 60_000);
});
