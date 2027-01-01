/** A depth the person fixed is kept exactly, parks are held to the parkland the plan needs, and blocks take no more land in the first layout than anywhere else (SPEC 27.A2, B1, B2a). */
import { describe, expect, it } from 'vitest';
import { allocate, pastFixed, parklandOf, planOf } from '../../src/app/allocate.ts';
import { fixedDepth, GROWTH, reaches } from '../../src/app/defaults.ts';
import { freshDoc, migrateDoc, type Doc } from '../../src/app/docmodel.ts';
import { polygonArea } from '../../src/geometry/index.ts';
import { noHouseFits } from '../../src/app/planEvaluation.ts';
import { BLOCKS, blockDoc, box } from './blocks.ts';

const fixed = (d: Doc, m: number): Doc => ({ ...d, maxLotDepth: m, depthFixed: true }), saved = (d: Doc) => migrateDoc(JSON.parse(JSON.stringify(d)));
describe('a greatest lot depth', () => {
  it('is fixed only where the person says so, at any figure', () => {
    const d = freshDoc(); expect(fixedDepth(d)).toBeNull(); expect(fixedDepth(fixed(d, 45))).toBe(45); expect(fixedDepth(saved(fixed(d, 45)))).toBe(45); expect(reaches({ ...fixed(d, 45), allLand: true })).toBe(false);
    // A project saved before this could be said: another figure is one the person set, and the usual one is not.
    expect(fixedDepth({ maxLotDepth: 40 })).toBe(40); expect(fixedDepth({ maxLotDepth: 45 })).toBeNull(); expect(fixedDepth({ maxLotDepth: 40, depthFixed: false })).toBeNull(); expect(fixedDepth({ maxLotDepth: null, depthFixed: true })).toBeNull();
  });
  for (const m of [45, 40]) for (const [D, lanes] of [[106, false], [106, true], [136, true], [84, true]] as const) it(`of ${m} m is passed by no lot on a block ${D} m deep${lanes ? ' with rear lanes' : ''}`, () => {
    const p = planOf(fixed(blockDoc({ id: 'b', ring: box(0, 0, 200, D), ...(lanes ? { lanes: true as const } : {}) }), m)); expect(p.fabric.lots.length).toBeGreaterThan(10); expect(pastFixed(p)).toBe(0); expect(Math.max(...p.fabric.lots.map((l) => l.depth))).toBeLessThanOrEqual(m + 0.05);
  }, 60_000);
  it('gives back no plan, and says what land is out of reach, rather than pass it', () => {
    const d = fixed(blockDoc({ id: 'b', ring: box(0, 0, 200, 106) }), 45), got = allocate(d); if (!('none' in got)) { expect(pastFixed(got.plan.plan)).toBe(0); throw new Error('The land behind the rows is 16 m deep and has no street, so a plan that uses it has lots past 45 m.'); }
    expect(got.none).toMatch(/m² that no lot, park or parcel can take/); expect(got.none).not.toMatch(/deeper than/);
  }, 240_000);
});
describe('a park', () => {
  const ask = (d: Doc, area: number): Doc => ({ ...d, brief: d.brief.map((b) => (b.use === 'park' ? { ...b, area } : b)) });
  const took = (d: Doc) => { const g = allocate(d); if ('none' in g) throw new Error(g.none); return { p: g.plan.plan, j: g.plan.joined!.find((x) => x.use === 'park') }; };
  it('takes no land where the plan has more parkland than it needs', () => {
    const d = blockDoc(BLOCKS.uneven), { p, j } = took(d), k = parklandOf(p); expect(k.has).toBeGreaterThan((1 + GROWTH) * k.needs!.area); expect(j).toBeUndefined();
  }, 1_200_000);
  it('still gets its way to a street, and that is said apart from growth', () => {
    const { j } = took(blockDoc(BLOCKS.park)); expect(j!.way).toBeCloseTo(90, 0); expect(j!.took - j!.way!).toBeLessThan(1); expect(j!.within).toBe(true);
  }, 240_000);
  it('is measured against what the brief asks for first', () => expect(parklandOf(planOf(ask(blockDoc(BLOCKS.park), 2500))).needs).toEqual({ area: 2500, from: 'the brief' }), 60_000);
});
describe('the first layout', () => {
  for (const k of ['corner', 'parcel', 'uneven'] as const) it(`lets a block take no more than the one tolerance (${k})`, () => {
    const d = blockDoc(BLOCKS[k]), p = planOf(d); for (const b of d.planned) { const now = p.fabric.remnants.filter((r) => r.planned === b.id).reduce((n, r) => n + polygonArea(r.polygon), 0); expect(now / polygonArea({ outer: [...b.ring], holes: [] })).toBeLessThanOrEqual(1 + GROWTH + 1e-3); }
  }, 60_000);
});
it('holds a house on the end lot of a row with a rear lane along its side', () => {
  const f = (x: number) => 86 + (4 * x) / 204, d = blockDoc({ id: 'side', lanes: true, ring: [[0, 0], [204, 0], [204, 90], [0, 86]], planned: [{ id: 'p', use: 'park', ring: [[40, 46], [100, 46], [100, f(100)], [40, f(40)]] }, { id: 'm', use: 'condo_townhouse', loose: true, ring: [[112, 46], [176, 46], [176, f(176)], [112, f(112)]] }] });
  const g = allocate(d); expect('none' in g ? g.none : g.plan.plan.fabric.lots.filter(noHouseFits)).toEqual([]);
}, 240_000);
