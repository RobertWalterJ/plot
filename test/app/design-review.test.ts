import { describe, expect, it } from 'vitest';
import { designReview, streetEdges } from '../../src/app/designReview.ts';
import { polygon, pt, type Polygon } from '../../src/geometry/index.ts';

const box = (x0: number, y0: number, x1: number, y1: number): Polygon => polygon([pt(x0, y0), pt(x1, y0), pt(x1, y1), pt(x0, y1)]);
// Two streets crossing at the origin, 20 m wide.
const streets = [{ id: 'a', points: [pt(-600, 0), pt(600, 0)], roadClass: 'local' }, { id: 'b', points: [pt(0, -10), pt(0, 400)], roadClass: 'local' }] as never[];
const row = [polygon([pt(-600, -10), pt(600, -10), pt(600, 10), pt(10, 10), pt(10, 400), pt(-10, 400), pt(-10, 10), pt(-600, 10)])];
const way = (id: string, movement = 'full') => ({ id, at: pt(0, 0), movement, externalClass: 'local' }) as never;
const lot = (p: Polygon, units: number, rear: [ReturnType<typeof pt>, ReturnType<typeof pt>]) => ({ id: '1', number: 12, polygon: p, units, lines: [{ a: rear[0], b: rear[1], role: 'rear' }] });
const run = (o: { lots?: unknown[]; parks?: Polygon[]; placed?: unknown[]; access?: never[] }) => designReview(
  { streets, accessPoints: o.access ?? [way('1'), way('2')] },
  { lots: o.lots ?? [lot(box(20, -40, 30, -10), 1, [pt(20, -40), pt(30, -40)])], massings: [], walkways: [], openSpace: [], remnants: (o.parks ?? []).map((p) => ({ polygon: p, reason: '', use: 'park' })), placed: o.placed ?? [] } as never, row);
const item = (r: ReturnType<typeof run>, id: string) => r.find((x) => x.id === id);

describe('design review', () => {
  it('reads how a block meets the streets', () => {
    const corner = streetEdges(box(10, 10, 60, 90), streets, row);
    expect(corner.lengths).toHaveLength(2);
    expect(corner.longest).toBe(true);
    const narrow = streetEdges(box(100, 10, 140, 110), streets, row);
    expect(narrow.lengths).toHaveLength(1);
    expect(narrow.longest).toBe(false);
  });

  it('asks for a second way in above the homes one can serve, and does not count an emergency access', () => {
    const many = [lot(box(20, -40, 30, -10), 101, [pt(20, -40), pt(30, -40)])];
    expect(item(run({ lots: many, access: [way('1'), way('2', 'emergency')] }), 'access.homes')!.ok).toBe(false);
    expect(item(run({ access: [way('1')] }), 'access.homes')!.ok).toBe(true);
    expect(item(run({ lots: many }), 'access.homes')).toBeUndefined();
  });

  it('checks park frontage, the walk to a park, and lots that back onto one', () => {
    expect(item(run({}), 'park.walk')!.ok).toBe(false);
    const good = run({ parks: [box(10, 10, 60, 90)] });
    expect(good.filter((x) => !x.ok && x.id !== 'lots.house')).toEqual([]);
    const far = run({ parks: [box(500, 10, 540, 110)] });
    expect(item(far, 'park.walk')!.ok).toBe(false);
    expect(item(far, 'park.streets')!.ok).toBe(false);
    const backs = run({ parks: [box(20, -90, 60, -40)] });
    expect(item(backs, 'lots.onPark')!.ok).toBe(false);
    // The lots are named, so each can be found on the plan.
    expect(item(backs, 'lots.onPark')!.text).toMatch(/pond: 12\. /);
  });

  it('asks for a school on two streets, and a main street where there is one', () => {
    const at = (p: Polygon) => run({ placed: [{ id: 's', use: 'school', polygon: p }] });
    expect(item(at(box(10, 10, 60, 90)), 'school.streets')!.ok).toBe(true);
    expect(item(at(box(100, 10, 240, 110)), 'school.streets')!.ok).toBe(false);
  });

  it('names the lots no house plan fits', () => {
    const r = item(run({ lots: [{ ...lot(box(20, -20, 26, -10), 1, [pt(20, -20), pt(26, -20)]), id: 'x', number: 7, kind: 'detached', frontage: 6, status: 'pass' }] }), 'lots.house')!;
    expect(r.ok).toBe(false);
    expect(r.text).toContain('1 lot: 7');
  });

  it('checks a pond for public frontage and a school for a street and a park beside it', () => {
    const block = (use: string, polygon: Polygon) => ({ id: use, use, label: use, polygon, homes: 0, floor: 0, students: 0, trips: 0, estimated: false });
    const r = run({ parks: [box(10, 10, 60, 90)], placed: [block('stormwater', box(60, 10, 130, 90)), block('school', box(200, 10, 230, 200))] });
    expect(item(r, 'pond.frontages')!.ok).toBe(true);
    expect(item(r, 'pond.opening')!.ok).toBe(true);
    expect(item(r, 'school.frontage')!.ok).toBe(false);
    expect(item(r, 'school.park')!.ok).toBe(false);
    for (const x of r) expect(x.source.text.length).toBeGreaterThan(20);
  });
});
