/** Other streets for the whole site, chosen by the blocks and lots they make (SPEC 26.18). The site is invented: the one that keeps 5,109 m2 with no use on the streets first proposed (hidden-corners.test.ts). */
import { beforeAll, describe, expect, it } from 'vitest';
import { intersection, polygon, polygonArea, pt, totalArea } from '../../src/geometry/index.ts';
import { blocksWithProgram, migrateDoc, type Doc } from '../../src/app/docmodel.ts';
import { closeCall, fullLook, planOrder, promising, quickLook, STREET_TRIES, type PlanOption } from '../../src/app/planOptions.ts';
import { faultsOnPlan } from '../../src/app/landAccount.ts';
import { layoutOf, layoutRequest } from '../../src/app/subdivide.ts';
import { layoutStreets } from '../fabricChecks.ts';
import { steadySite } from '../steady.ts';

const SITE = [pt(-1, -29), pt(329, 1), pt(324, 234), pt(3, 241)], on = (id: string, a: number, b: number, t: number) => ({ id, at: pt(SITE[a]!.x + (SITE[b]!.x - SITE[a]!.x) * t, SITE[a]!.y + (SITE[b]!.y - SITE[a]!.y) * t), externalClass: 'local', movement: 'full' });
const first = (): Doc => { const s = layoutStreets(SITE, 'propose', 'curvilinear', 'hierarchy', [on('n', 2, 3, 0.48), on('s', 0, 1, 0.56)] as never, { lead: 'main' }), d = migrateDoc({ ...s.doc, mode: 'subdivision' } as never); return { ...d, zones: blocksWithProgram(d.zones, d.boundary, layoutRequest(d).roads.blocks) }; };
const without = (o: PlanOption, k: 'now' | 'then') => o[k].idle + o[k].undecided, shallow = STREET_TRIES.find((t) => t.id === 'shallow')!;

describe('streets chosen by the blocks they make', () => {
  let d: Doc, sub: ReturnType<typeof layoutOf>, o: PlanOption;
  beforeAll(() => { d = first(); sub = layoutOf(d); const q = quickLook(d, shallow)!; o = fullLook(d, sub, shallow, q.patch) as PlanOption; }, 120_000);
  it('finds a use for the land left over, with no more lots short of a rule or without a house', () => {
    expect('why' in o).toBe(false); expect(without(o, 'now')).toBeGreaterThan(4_000); expect(without(o, 'then')).toBeLessThan(without(o, 'now') / 2);
    expect(o.then.short).toBeLessThanOrEqual(o.now.short); expect(o.then.noHouse).toBeLessThanOrEqual(o.now.noHouse);
  });
  it('is the plan that was shown, once taken up and laid out afresh from the project alone', () => {
    const next = { ...d, ...o.taken.patch } as Doc, again = layoutOf(migrateDoc(JSON.parse(JSON.stringify(next))));
    expect(again.fabric.lots.map((l) => [l.typology, l.polygon.outer])).toEqual(o.taken.fabric.lots.map((l) => [l.typology, l.polygon.outer])); expect(faultsOnPlan(next, again.roads, again.fabric).faults).toEqual([]);
  }, 60_000);
  it('leaves the project it was read from as it was', () => { const q = quickLook(d, null)!; expect(q.patch).toEqual({}); expect(q.swing).toBeGreaterThanOrEqual(0); }, 60_000);
});

describe('what is worth laying out in full', () => {
  const q = (id: string, waste: number, mark = id) => ({ try: { id, title: id, change: '' }, patch: {}, waste, lots: 0, mark });
  it('is only what leaves clearly less land without a use, the least first, no streets twice and no more than three', () => {
    expect(promising(q('now', 5000), [q('a', 4900), q('b', 1000), q('c', 900), q('d', 900, 'c'), q('e', 100, 'now'), q('f', 2000), q('g', 3000)]).map((x) => x.try.id)).toEqual(['c', 'b', 'f']);
    expect(promising(q('now', 150), [q('a', 0)])).toEqual([]);
    // Land held for later, or a large block with nothing planned on it yet, does not hide what the streets do for the rest.
    expect(promising({ ...q('now', 100_000), loose: 6000 }, [q('a', 98_000), q('b', 99_500)]).map((x) => x.try.id)).toEqual(['a']);
  });
  it('is put in order by decisions kept, then lots that do not work, then land, and never by lots', () => {
    const f = { short: 0, noHouse: 0, deepByChoice: 0, idle: 0, undecided: 0, lots: 100, homes: 100, sound: 100, street: 0, streetLength: 0, laneHomes: 0, walkways: 0, blocks: 1, mixGap: 0 }, x = (id: string, then: object, undoes: string[] = []) => ({ id, now: f, then: { ...f, ...then }, undoes, fit: [] }) as unknown as PlanOption;
    expect(planOrder([x('undoes', {}, ['a']), x('short', { short: 2, lots: 200 }), x('idle', { idle: 900, lots: 150 }), x('best', { idle: 100, lots: 90 })]).map((o) => o.id)).toEqual(['best', 'idle', 'short', 'undoes']);
  });
});

describe('a gain set beside chance', () => {
  it('is called close where the site a hair different gives or takes as much, and only there', () => {
    const o = (gain: number, swing: number) => ({ now: { idle: 0, undecided: 3000 }, then: { idle: 0, undecided: 3000 - gain }, swing }) as unknown as PlanOption;
    expect(closeCall(o(500, 1300))).toBe(true); expect(closeCall(o(2900, 1300))).toBe(false); expect(closeCall(o(500, 0))).toBe(false);
  });
});

describe('what the person fixed', () => {
  it('stays on every set of streets', () => {
    const d = { ...steadySite('fixed'), accessPoints: [{ id: 'a', at: pt(0, 120), externalClass: 'major-local', movement: 'full' }] } as Doc, held = d.streets.map((s) => [s.id, s.points]), blocks = d.planned.map((p) => [p.id, p.ring] as const);
    let read = 0; for (const t of STREET_TRIES) {
      const q = quickLook(d, t); if (!q) continue; read++; const next = { ...d, ...q.patch }, { roads } = layoutRequest(next);
      for (const [id, points] of held) expect(next.streets.find((x) => x.id === id)?.points, t.id).toEqual(points);
      for (const [id, ring] of blocks) { expect(next.planned.find((b) => b.id === id)?.ring, t.id).toEqual(ring); expect(totalArea(intersection(roads.row, [polygon([...ring])])), t.id).toBeLessThan(1e-3 * polygonArea(polygon([...ring]))); }
    }
    expect(read).toBeGreaterThan(1);
  }, 120_000);
});
