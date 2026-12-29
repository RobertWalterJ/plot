/** Getting to a plan's places along its networks, on foot and by vehicle (SPEC 25.5). Every site is invented. */
import { describe, expect, it } from 'vitest';
import { destinationRows, destinationsOf } from '../../src/app/destinations.ts';
import { pt, rect } from '../../src/geometry/index.ts';

type A = Parameters<typeof destinationsOf>;
const street = (id: string, ...p: [number, number][]) => ({ id, points: p.map(([x, y]) => pt(x, y)), roadClass: 'local' });
const roadsOf = (streets: ReturnType<typeof street>[]) => ({ roads: streets.map((s) => ({ id: s.id, centreline: s.points, width: 20 })) }) as unknown as A[1];
const home = (id: string, x: number, y: number) => ({ id, units: 1, lines: [{ role: 'front', a: pt(x - 5, y), b: pt(x + 5, y) }], polygon: rect(x - 5, y, x + 5, y + 30) });
const park = { id: 'p', use: 'park', label: 'Park', homes: 0, polygon: rect(200, 110, 260, 160) };
const plan = (o: { streets: ReturnType<typeof street>[]; walk?: [number, number][]; lots: ReturnType<typeof home>[] }) => ({ lots: o.lots, massings: [], placed: [park], lanes: [], remnants: [], walkways: o.walk ? [{ id: 'w', centreline: o.walk.map(([x, y]) => pt(x, y)) }] : [] }) as unknown as A[2];
const read = (o: Parameters<typeof plan>[0], openSpace: unknown[] = [], closures?: unknown[]) => destinationsOf({ streets: o.streets.map((s, i) => (i === 0 && closures ? { ...s, closures } : s)), accessPoints: [], openSpace } as unknown as A[0], roadsOf(o.streets), plan(o), 400)[0]!;

const top = street('top', [0, 100], [300, 100]), low = street('low', [0, 0], [300, 0]);

describe('reaching a place', () => {
  it('measures along the street and not across the land between', () => {
    const side = street('side', [0, 0], [0, 100]), d = read({ streets: [top, low, side], lots: [home('a', 230, 10)] });
    // Straight up it is 100 m to the park; by the street at the side it is about 530 m.
    expect(d.walk.cut).toBe(0); expect(d.walk.mean!).toBeGreaterThan(500); expect(d.walk.past).toBe(1);
    expect(destinationRows([d], 400)[0]!.text).toMatch(/1 home within 400 m in a straight line has a longer walk/);
  });
  it('says so where there is no route, however near the home is', () => {
    const d = read({ streets: [top, low], lots: [home('a', 230, 10), home('b', 100, 110)] });
    expect(d.walk).toMatchObject({ homes: 1, cut: 1, cutIds: ['a'] });
    expect(destinationRows([d], 400)[0]).toMatchObject({ ok: false });
  });
  it('a walkway joins the two on foot and not by vehicle', () => {
    const d = read({ streets: [top, low], walk: [[230, 0], [230, 100]], lots: [home('a', 230, 10)] });
    expect(d.walk.cut).toBe(0); expect(d.walk.mean!).toBeLessThan(120); expect(d.drive.cut).toBe(1);
  });
  it('a street closed to cars still carries people walking', () => {
    const d = read({ streets: [top], lots: [home('a', 20, 110)] }, [], [{ id: 'c', at: 0.3, open: ['walk', 'cycle'] }]);
    expect(d.walk.cut).toBe(0); expect(d.drive.cut).toBe(1);
  });
  it('a crossing of land under another\'s rule stays conditional, and one of land the person chose to keep does not', () => {
    const land = { id: 'k', use: 'conservation', source: 'user', ring: rect(0, 40, 300, 60).outer }, o = { streets: [top, low], walk: [[230, 0], [230, 100]] as [number, number][], lots: [home('a', 230, 10)] };
    const must = read(o, [{ ...land, standing: 'required' }]), chose = read(o, [{ ...land, standing: 'chosen' }]);
    expect(must.walk).toMatchObject({ cut: 0, waiting: 1 }); expect(chose.walk.waiting).toBe(0);
    expect(destinationRows([must], 400)[0]!.text).toMatch(/only if a crossing of land to keep clear is allowed/);
  });
  it('a place no line reaches is reported, not measured from the nearest street', () => {
    const d = read({ streets: [low], lots: [home('a', 230, 10)] });
    expect(d.walk.apart).toBe(true); expect(d.walk.cut).toBe(1); expect(d.walk.mean).toBeNull();
  });
});
