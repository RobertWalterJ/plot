/** One reading of a plan (SPEC 26.16): what each of its five kinds counts, and that every view of a plan takes its figures from it. Invented sites. */
import { describe, expect, it } from 'vitest';
import { polygon, polygonArea, pt, type Polygon, type Pt } from '../../src/geometry/index.ts';
import { landPast, reachOf } from '../../src/generators/lots/depth.ts';
import type { Lot } from '../../src/generators/lots/index.ts';
import { deepLot, evaluatePlan, openMatters, withoutUse } from '../../src/app/planEvaluation.ts';
import { lotTableCsv } from '../../src/io/csvExport.ts';
import { freshDoc } from '../../src/app/docmodel.ts';
import type { FabricResult } from '../../src/app/subdivide.ts';

const line = (a: Pt, b: Pt, role: string) => ({ a, b, role, auto: role, setback: 0, open: false });
const lotOf = (id: number, ring: Pt[], front = 1, more: Partial<Lot> = {}): Lot => ({ id: `L${id}`, number: id, block: 0, typology: 'd', kind: 'detached', zone: 'RD', polygon: polygon(ring), envelope: polygon([pt(ring[0]!.x + 1, 7), pt(ring[0]!.x + 11, 7), pt(ring[0]!.x + 11, 23), pt(ring[0]!.x + 1, 23)]), lines: ring.map((a, i) => line(a, ring[(i + 1) % ring.length]!, i < front ? 'front' : 'side')), frontage: 12, depth: 30, area: polygonArea(polygon(ring)), corner: false, units: 1, merged: false, status: 'pass', violations: [], requirements: { area: { ruleId: 'lot.area.min', value: 300, comparator: 'min' } }, ...more } as unknown as Lot);
const box = (x: number, w: number, d: number): Pt[] => [pt(x, 0), pt(x + w, 0), pt(x + w, d), pt(x, d)];
const road: Polygon = polygon([pt(-50, -20), pt(300, -20), pt(300, 0), pt(-50, 0)]);
const planOf = (lots: Lot[], remnants: FabricResult['remnants'] = [], more = {}) => ({ lots, remnants, ...more }) as unknown as FabricResult;
const doc = { ...freshDoc(), maxLotDepth: 45 }, roads = { row: [road] };

describe('land past the depth wanted', () => {
  it('is none for a lot within it, however wide', () => { expect(landPast(lotOf(1, box(0, 40, 45)), 45)).toEqual([]); });
  it('is what lies behind it', () => { const l = lotOf(1, box(0, 12, 70)); expect(reachOf(l)).toBeCloseTo(Math.hypot(0, 70)); expect(landPast(l, 45).reduce((s, p) => s + polygonArea(p), 0)).toBeCloseTo(12 * 25, 0); });
  it('finds land a lot turns to take behind its neighbour, which its depth near the front does not show', () => {
    const l = lotOf(1, [pt(0, 0), pt(12, 0), pt(12, 40), pt(60, 40), pt(60, 70), pt(0, 70)], 1, { depth: 40 }), past = landPast(l, 45).reduce((s, p) => s + polygonArea(p), 0);
    expect(past).toBeGreaterThan(1500); expect(past).toBeLessThan(polygonArea(l.polygon));
  });
  it('is measured from every front line of a lot on a bend', () => { const l = lotOf(1, [pt(0, 0), pt(10, 0), pt(20, 4), pt(20, 48), pt(0, 44)], 2); expect(landPast(l, 45)).toEqual([]); });
});

describe('the five kinds', () => {
  const deep = lotOf(2, box(20, 12, 75)), short = lotOf(3, box(40, 12, 30), 1, { status: 'relief', violations: [{ ruleId: 'lot.frontage.min', title: 'Lot frontage' }, { ruleId: 'lot.area.min', title: 'Lot area', unconfirmed: true }] } as unknown as Partial<Lot>), none = lotOf(4, box(60, 12, 30), 1, { envelope: null }), good = lotOf(1, box(0, 12, 30));
  const e = evaluatePlan(doc, roads, planOf([good, deep, short, none], [{ polygon: polygon(box(100, 50, 100)), reason: '' }, { polygon: polygon(box(200, 20, 20)), reason: '', use: 'future' }]));
  it('keeps a missed rule, a lot no house fits, an idle back and undecided land apart', () => {
    expect(e.rules).toEqual({ lots: 1, missed: [{ ruleId: 'lot.frontage.min', title: 'Lot frontage', lots: 1 }] });
    expect(e.buildings.lots).toBe(1); expect(e.deep.lots.map((d) => d.number)).toEqual([2]); expect(e.deep.idle).toBeCloseTo(360, 0); expect(e.deep.chosen).toBe(0);
    expect(e.undecided.open).toBeCloseTo(5000, 3); expect(e.undecided.held).toBeCloseTo(400, 3); expect(e.sound).toBe(2);
  });
  it('says how much undecided land no street reaches', () => { expect(e.undecided.beyond).toBeCloseTo(50 * 55, 0); });
  it('does not call a deep lot wrong: it meets the rules, takes a house, and has room for one more', () => { expect(e.deep.lots[0]).toMatchObject({ room: 1, chosen: false }); expect(e.rules.missed.some((m) => /depth/i.test(m.ruleId))).toBe(false); });
  it.each([['cut by hand', { hand: 'h1' }, doc], ['taken on as it is', { accepted: '2026-12-30' }, doc], ['with no limit set', {}, { ...doc, maxLotDepth: null }]] as const)('reads a deep lot %s as chosen, and no longer as land with no use', (_, more, d) => {
    const x = evaluatePlan(d, roads, planOf([lotOf(1, box(0, 12, 75), 1, more)])); expect(x.deep.idle).toBe(0); expect(x.deep.chosen).toBeCloseTo(360, 0); expect(withoutUse(x)).toBe(0); expect(openMatters(x)).toEqual([]);
  });
  it('reads a deep lot in a layout that was taken up as chosen', () => { const x = evaluatePlan(doc, roads, planOf([deep], [], { designs: [{ id: 'd1', land: [polygon(box(0, 60, 80))] }] })); expect(x.deep.chosen).toBeGreaterThan(0); expect(x.deep.idle).toBe(0); });
});

describe('land cannot be hidden', () => {
  // The same 12 by 30 m at the back of a lot: left over, put in the lot, or held for later.
  const back = polygon([pt(0, 45), pt(12, 45), pt(12, 75), pt(0, 75)]), front = lotOf(1, box(0, 12, 45));
  const ways = { 'left over': planOf([front], [{ polygon: back, reason: '' }]), 'in the lot': planOf([lotOf(1, box(0, 12, 75))]), 'held for later': planOf([front], [{ polygon: back, reason: '', use: 'future' }]), 'in a block with no building on it': planOf([front], [], { placed: [{ id: 'b', use: 'condo_townhouse', label: 'Townhouse block', polygon: back, homes: 9 }] }) };
  it.each(Object.entries(ways))('%s, it is the same land with no use', (_, f) => { expect(withoutUse(evaluatePlan(doc, roads, f))).toBeCloseTo(360, 0); });
  it('counts no homes for a block with no buildings drawn, and names it', () => { const e = evaluatePlan(doc, roads, ways['in a block with no building on it']); expect(e.homes).toBe(1); expect(e.buildings.blocks).toEqual(['Townhouse block']); expect(openMatters(e).join(' ')).toMatch(/No building arrangement yet: Townhouse block/); });
});

it('gives the lot table the land of each lot past the depth wanted', () => {
  const l = lotOf(7, box(0, 12, 75)), d = deepLot(l as FabricResult['lots'][number], doc)!, rows = lotTableCsv([l], new Map([[d.id, d.past]])).trim().split('\r\n'); expect(rows[0]).toMatch(/,status,past_depth_m2,to_review$/); expect(rows[1]).toMatch(/,pass,36\d\.\d\d,$|,pass,359\.\d\d,$/);
});
