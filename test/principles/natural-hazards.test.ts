/** Natural hazards and heritage: distances by source, the land kept clear, and banks read from the ground. Every shape here is invented. */
import { describe, expect, it } from 'vitest';
import { intersection, polygon, polygonArea, rect, totalArea, difference, type Pt } from '../../src/geometry/index.ts';
import { banksFromGround, hazardKindOf, hazardPlan, hazardSetback, sanitiseHazards, studyDistance, type HazardFeature, type HazardKind } from '../../src/principles/naturalHazards.ts';
import { loadTown } from '../../src/app/rulesets.ts';
import { makeGrid } from '../../src/terrain/index.ts';

const site = rect(0, 0, 400, 300).outer, town = loadTown('grand-valley', 'hazards')!;
const box = (x0: number, y0: number, x1: number, y1: number) => rect(x0, y0, x1, y1).outer;
const f = (kind: HazardKind, shape: { ring?: Pt[]; line?: Pt[] }, more: Partial<HazardFeature> = {}): HazardFeature => ({ id: `${kind}-${Math.round((shape.ring ?? shape.line)![0]!.x)}`, kind, source: 'test', by: 'person', ...shape, ...more });
const creek = [{ x: -50, y: 150 }, { x: 450, y: 150 }];

describe('setbacks from natural hazards and heritage', () => {
  it('applies a policy in force, holds a draft back, and says when nothing was found', () => {
    expect(hazardSetback('bank', town)).toMatchObject({ value: 30, from: 'rule' });
    expect(hazardSetback('wetland', town)).toMatchObject({ value: null, from: 'draft', pending: 30 });
    expect(hazardSetback('wetland', town, { wetland: 30 })).toMatchObject({ value: 30, from: 'person' });
    expect(hazardSetback('habitat', town)).toEqual({ value: null, from: 'none' });
    expect(hazardSetback('bank', null)).toEqual({ value: null, from: 'none' });
    expect(studyDistance(town)?.value).toBe(120);
    expect(studyDistance(null)).toBeNull();
  });
  it('keeps the feature and its setback, and leaves the rest without a gap or an overlap', () => {
    const p = hazardPlan(site, [f('bank', { ring: box(-20, 140, 420, 160) })], town);
    expect(totalArea(p.keep)).toBeGreaterThan(400 * 80 - 0.1);
    expect(totalArea(p.keep)).toBeLessThan(400 * 80 + 2 * 400 * 0.06);
    expect(p.left).toHaveLength(2);
    expect(totalArea(p.keep) + totalArea(p.left)).toBeCloseTo(polygonArea(polygon(site)), 1);
    expect(totalArea(intersection(p.keep, p.left))).toBeLessThan(0.01);
    // Permit land is the 15 m of the regulation, not the 30 m of the plan.
    expect(totalArea(p.permit)).toBeCloseTo(400 * 50, -1);
  });
  it('never keeps less than the features and their setbacks ask', () => {
    const wavy = Array.from({ length: 21 }, (_, i) => ({ x: i * 20, y: 150 + 25 * Math.sin(i * 1.3) }));
    const all = [f('watercourse', { line: wavy }), f('floodplain', { ring: box(100, 100, 260, 180) }), f('wetland', { ring: box(330, 20, 380, 60) })], p = hazardPlan(site, all, town, { wetland: 30 });
    for (const i of p.items) expect(totalArea(difference(i.keep, p.keep))).toBeLessThan(5);
  });
  it('fills a notch no lot fits in, joins a strip along the edge, and leaves no hairline', () => {
    const p = hazardPlan(site, [f('habitat', { ring: [...box(0, 0, 400, 50)].slice(0, 2).concat([{ x: 400, y: 50 }, { x: 208, y: 50 }, { x: 208, y: 20 }, { x: 200, y: 20 }, { x: 200, y: 50 }, { x: 0, y: 50 }]) }), f('habitat', { ring: box(12, 100, 60, 200) })], null);
    expect(totalArea(intersection(p.keep, [rect(201, 21, 207, 49)]))).toBeCloseTo(6 * 28, 0);
    expect(totalArea(intersection(p.keep, [rect(0, 105, 12, 195)]))).toBeCloseTo(12 * 90, 0);
    expect(p.keep.every((q) => polygonArea(q) > 100)).toBe(true);
  });
  it('takes no land for a permit area, a wellhead area or a feature set aside', () => {
    const p = hazardPlan(site, [f('regulated', { ring: box(0, 0, 400, 100) }), f('wellhead', { ring: box(0, 0, 400, 300) }), f('bank', { ring: box(0, 200, 400, 220) }, { off: true })], town);
    expect(p.keep).toHaveLength(0);
    expect(totalArea(p.permit)).toBeCloseTo(40000, 0);
    expect(totalArea(p.left)).toBeCloseTo(120000, 0);
  });
  it('measures from the bank, not the line, where a bank is entered', () => {
    const line = f('watercourse', { line: creek }), bank = f('bank', { ring: box(-20, 120, 420, 180) });
    expect(totalArea(hazardPlan(site, [line], town).keep)).toBeCloseTo(400 * 62, -2);
    expect(totalArea(hazardPlan(site, [line, bank], town).keep)).toBeCloseTo(400 * 120, -2);
  });
  it('reads a channel with steep sides from the ground, and nothing on even ground', () => {
    const g = makeGrid({ minX: 0, minY: 0, maxX: 400, maxY: 300 }, 2), flat = makeGrid({ minX: 0, minY: 0, maxX: 400, maxY: 300 }, 2);
    // A bed 6 m wide, 3 m down, with sides at 50%.
    for (let j = 0; j < g.ny; j++) for (let i = 0; i < g.nx; i++) { const y = g.y0 + j * g.cell, d = Math.abs(y - 150); g.z[j * g.nx + i] = 100 - Math.max(0, Math.min(3, (9 - d) * 0.5)); flat.z[j * g.nx + i] = 100 - y * 0.02; }
    const [bank, ...more] = banksFromGround(g, [creek], 0.25);
    expect(more).toHaveLength(0);
    const ys = bank!.outer.map((p) => p.y);
    expect(Math.min(...ys)).toBeGreaterThan(137); expect(Math.min(...ys)).toBeLessThan(143);
    expect(Math.max(...ys)).toBeGreaterThan(157); expect(Math.max(...ys)).toBeLessThan(163);
    expect(banksFromGround(flat, [creek], 0.25)).toEqual([]);
  });
  it('tells a layer by its name and does not guess', () => {
    expect(['Regulatory_Floodplain', 'Regulation_Limit', 'Wetland', 'River_Slopes_Erosion_Allowance', 'Watercourse', 'WHPA zones', 'Layer 7'].map((n) => hazardKindOf(n))).toEqual(['floodplain', 'regulated', 'wetland', 'slope', 'watercourse', 'wellhead', null]);
    expect(hazardKindOf('Watercourse', { TYPE: 'Ditch' })).toBe('drain');
    expect(hazardKindOf('Wetlands', { SIG: 'Provincially Significant' })).toBe('wetlandSignificant');
  });
  it('drops what is malformed in a saved project', () => {
    expect(sanitiseHazards(null)).toEqual({ features: [], distances: {} });
    expect(sanitiseHazards({ features: [{ id: 'a', kind: 'swamp', ring: site }, { id: 'b', kind: 'wetland', ring: [{ x: 1, y: NaN }] }, f('wetland', { ring: site })], distances: { wetland: -3, bank: 20 } })).toMatchObject({ features: [{ kind: 'wetland' }], distances: { bank: 20 } });
  });
});
