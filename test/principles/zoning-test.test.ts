import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { zoningTableCsv } from '../../src/io/csvExport.ts';
import { polygon, pt, type Polygon } from '../../src/geometry/index.ts';
import { apartmentBlock, apartmentParams, type ApartmentInput, type BuildingEdit } from '../../src/principles/apartmentBlock.ts';
import { apartmentZones, formLimits, picksZone, planeBack, towerAreas, townFigure } from '../../src/principles/apartmentForm.ts';
import { shopsParams } from '../../src/principles/shopsBlock.ts';
import { garageParams } from '../../src/principles/undergroundParking.ts';
import { stopWords, zoningTable, zoningTest, type TestInput } from '../../src/principles/zoningTest.ts';
import { loadRuleset, type LoadedRuleset } from '../../src/rules/index.ts';

const town = (id: string) => loadRuleset(JSON.parse(readFileSync(`rulesets/apartment-buildings/${id}.json`, 'utf8')));
const HAM = town('hamilton'), RH = town('richmond-hill'), OTT = town('ottawa');
const rect = (w: number, d: number): Polygon => polygon([pt(0, 0), pt(w, 0), pt(w, d), pt(0, d)]);
/** A lot w by d with its street along the bottom, tested on its own. */
const test = (t: LoadedRuleset | null, zone: string | null, w: number, d: number, more: Partial<TestInput> = {}, low = false) => {
  const c = [pt(0, 0), pt(w, 0), pt(w, d), pt(0, d)];
  return zoningTest({ block: rect(w, d), sides: c.map((a, i) => ({ a, b: c[(i + 1) % 4]!, street: i === 0, rear: i === 2, low: low && i === 2 })), town: t, scope: { zone, row: 26, homes: 100, low }, shopped: false, street: 3, beside: 7.5, depth: 18, each: 87.5, ...more });
};
const at = (zone: string, portionHeight: number, more = {}) => ({ zone, row: 26, height: 40, portionHeight, homes: 50, ...more });
const block = (t: LoadedRuleset, building: BuildingEdit, homes = 200, w = 120, d = 80, low: Polygon[] = []) => {
  const input: ApartmentInput = { block: rect(w, d), entries: [pt(0, -13)], streets: [{ points: [pt(-200, -13), pt(w + 200, -13)], width: 26 }], homes, shops: 0, params: apartmentParams(), shopsParams: shopsParams(), efficiency: 0.8, averageUnitArea: 70, shopShare: 0.8, town: t, below: garageParams(), building, low };
  return apartmentBlock(input);
};

describe('zoning figures read from the by-laws', () => {
  it('applies the greater Hamilton R4 yards only above 14 m, at the side and the rear', () => {
    expect([14, 14.1].map((h) => townFigure(HAM, 'setback.side', at('R4', h))!.value)).toEqual([7.5, 10]);
    expect([14, 14.1].map((h) => townFigure(HAM, 'setback.rear', at('R4', h))!.value)).toEqual([7.5, 10]);
    expect([14, 14.1].map((h) => townFigure(HAM, 'setback.rear', at('R4a', h))!.value)).toEqual([10, 14]);
  });
  it('makes a mixed-use yard grow with height beside lower homes only', () => {
    expect(townFigure(HAM, 'setback.rear', at('C5', 21, { low: true }))!.value).toBeCloseTo(17.5);
    expect(townFigure(HAM, 'setback.rear', at('C5', 21))!.value).toBe(7.5);
    expect(townFigure(HAM, 'setback.rear', at('C4', 39, { low: true }))!.value).toBe(20);
    expect(townFigure(HAM, 'setback.side', at('TOC4', 23, { low: true }))!.value).toBe(29.5);
  });
  it('never picks a mapped zone by itself', () => {
    expect(apartmentZones(HAM).filter((z) => picksZone(HAM, z))).toEqual(['R3', 'R4', 'R4a']);
    for (const t of [RH, OTT]) expect(apartmentZones(t).some((z) => picksZone(t, z))).toBe(false);
  });
  it('uses the tower rules of the municipality first: by-law, guideline, draft and appeal kept apart', () => {
    const r = formLimits(RH, { zone: 'RHC', row: 36, height: 60, portionHeight: 60, homes: 200 });
    expect(r).toMatchObject({ tall: true, lotLine: { value: 12.5, basis: 'by-law' }, apart: { value: 25, basis: 'guideline' }, plate: { value: 850, basis: 'by-law' } });
    expect(formLimits(RH, { zone: 'RHC', row: 36, height: 24, portionHeight: 24, homes: 200 }).tall).toBe(false);
    expect(towerAreas(OTT)).toEqual(['A', 'B', 'C', 'D', 'E', 'F']);
    const o = (area?: string) => formLimits(OTT, { zone: 'N6D', row: 26, height: 45, portionHeight: 45, homes: 200, ...(area ? { area } : {}) });
    expect(o('A')).toMatchObject({ apart: { value: 15, basis: 'by-law' }, lotLine: { value: 7.5, basis: 'by-law' } });
    // One area's figure is under appeal, and only that one is held back from failing a design.
    expect(o('B').lotLine).toMatchObject({ value: 10, basis: 'draft', source: expect.stringContaining('under appeal') });
    // Not found for Area D, so a guideline stands in, and says so.
    expect(o('D').lotLine.basis).toBe('guideline');
    expect(o().apart.basis).toBe('guideline');
    expect(townFigure(OTT, 'height.max', at('N4B', 10))).toMatchObject({ value: 14.5, basis: 'draft', source: expect.stringContaining('under appeal') });
    expect(townFigure(OTT, 'setback.street', at('N4B', 10))).toMatchObject({ value: 4.5, basis: 'by-law' });
    expect(townFigure(OTT, 'setback.rear', at('N5D', 20))).toMatchObject({ value: 7.5, basis: 'draft' });
    expect(townFigure(OTT, 'building.width', at('N5E', 20))).toMatchObject({ value: 22, basis: 'by-law' });
  });
  it('lets 15 m stand in the Richmond Hill plane, then measures it from 10 m up', () => {
    const f = formLimits(RH, { zone: 'RHC', row: 36, height: 60, portionHeight: 60, homes: 200 });
    expect([15, 18, 40].map((t) => Number(planeBack(f, t).toFixed(3)))).toEqual([0, 8, 30]);
  });
});

describe('the zoning test', () => {
  it('stops at the height of the zone on a deep lot', () => {
    const t = test(HAM, 'R4', 100, 60);
    expect(t).toMatchObject({ storeys: 7, stop: { kind: 'height', needs: 24, figure: { value: 22 } }, gain: { storeys: 0 } });
    expect(stopWords(t)).toBe('Height, at most 22 m. 7 storeys fit under it; the next would need 24 m. One more metre would add nothing.');
    expect(test(null, null, 100, 60, { own: { height: { value: 26, ruleId: 'x', basis: 'set', source: '' } } }).gain).toMatchObject({ storeys: 1 });
  });
  it('names the rear yard on a shallow lot, and what a metre less would give', () => {
    // 26 m deep in R4: 14 m is left up to 14 m high; above it the rear yard is 10 m and 11.5 m is left, short of 12 m.
    const t = test(HAM, 'R4', 100, 26);
    expect(t).toMatchObject({ storeys: 4, stop: { kind: 'rear', figure: { value: 10, basis: 'by-law' } }, gain: { step: 'one metre less', storeys: 3 } });
  });
  it('names the angular plane beside lower homes', () => {
    const t = test(RH, 'RHC', 100, 45, { own: { height: { value: 60, ruleId: 'x', basis: 'set', source: '' } } }, true);
    expect(t.stop).toMatchObject({ kind: 'plane', most: true });
    expect(test(RH, 'RHC', 100, 45, { own: { height: { value: 60, ruleId: 'x', basis: 'set', source: '' } } }).storeys).toBeGreaterThan(t.storeys);
  });
  it('names the floor space ratio where it runs out first', () => {
    const t = test(town('kitchener'), 'RES-6', 100, 40);
    expect(t).toMatchObject({ stop: { kind: 'fsr' }, floor: 8000 });
    expect(t.gain!.floor).toBeCloseTo(400);
  });
  it('keeps guidance out of the zoning limit and reports it apart', () => {
    // Toronto's RA zone has no height in the by-law read; the mid-rise guideline stops at the width of the street.
    const t = test(town('toronto'), 'RA', 120, 80);
    expect(t.stop!.figure.basis).toBe('by-law');
    expect(t.guidance).toMatchObject({ storeys: 8, stop: { kind: 'height', figure: { basis: 'guideline' } } });
    expect(test(HAM, 'R4', 100, 60).guidance).toBeNull();
  });
  it('gives rules in force an answer of their own, and those under appeal another', () => {
    // Ottawa N4B: the 14.5 m height is under appeal; its street yard is in force.
    const t = test(OTT, 'N4B', 100, 60);
    expect(t.stop?.figure.basis).not.toBe('draft');
    expect(t.waiting).toEqual(expect.arrayContaining([expect.objectContaining({ label: 'Height', figure: expect.objectContaining({ value: 14.5, basis: 'draft' }) })]));
    expect(t.draft).toMatchObject({ storeys: 4, stop: { kind: 'height', figure: { value: 14.5, basis: 'draft' } } });
    expect(t.storeys).toBeGreaterThan(4);
    // The person's own height stands in for the one under appeal.
    expect(test(OTT, 'N4B', 100, 60, { own: { height: { value: 12, ruleId: 'x', basis: 'set', source: '' } } })).toMatchObject({ draft: null, stop: { kind: 'height', figure: { basis: 'set' } } });
    expect(test(HAM, 'R4', 100, 60)).toMatchObject({ draft: null, waiting: [] });
  });
  it('says so where no storey fits', () => expect(stopWords(test(HAM, 'R4', 100, 20))).toMatch(/No storey fits/));
});

describe('a block tested against its zone', () => {
  it('meets every by-law rule it is drawn to, with the yards measured', () => {
    for (const [t, zone] of [[HAM, 'R4'], [HAM, 'R4a'], [HAM, 'C5'], [HAM, 'TOC4'], [RH, 'RHC'], [town('vaughan'), 'RM3']] as const) {
      const p = block(t, { zone, ...(t === RH ? { height: 90 } : {}) }, 300)!;
      expect(p.zone).toBe(zone);
      expect(p.checks.filter((c) => c.status === 'below' && c.basis === 'by-law').map((c) => `${zone} ${c.item} ${c.text}`)).toEqual([]);
      expect(p.checks.map((c) => c.item)).toEqual(expect.arrayContaining(['rear', 'side']));
    }
  }, 60000);
  it('fails storeys above the zone, and asks for what is on a map', () => {
    const p = block(HAM, { zone: 'R4', storeys: 9 })!;
    expect(p.checks.find((c) => c.item === 'height')).toMatchObject({ status: 'below', required: 22, provided: 27 });
    expect(block(HAM, { zone: 'D1' })!.checks.find((c) => c.item === 'askHeight')).toMatchObject({ status: 'ask', required: null });
    expect(block(RH, {})!.checks.some((c) => c.item === 'askZone')).toBe(true);
    expect(block(OTT, { zone: 'N6D', height: 60 }, 400)!.checks.some((c) => c.item === 'askArea')).toBe(true);
  }, 60000);
  it('measures towers against the lot lines and each other', () => {
    const p = block(RH, { zone: 'RHC', height: 90, storeys: 20 }, 900, 220, 90)!, of = (i: string) => p.checks.find((c) => c.item === i);
    expect(of('towerLine')).toMatchObject({ status: 'meets', required: 12.5, basis: 'by-law' });
    expect(of('towerApart')).toMatchObject({ status: 'meets', required: 25, basis: 'guideline' });
  }, 60000);
  it('exports each rule with what is required, proposed and the difference', () => {
    const p = block(HAM, { zone: 'R4', storeys: 9 })!, rows = zoningTable(p.checks), h = rows.find((r) => r.rule === 'Height')!;
    expect(h).toMatchObject({ required: 'at most 22', proposed: '27', unit: 'm', result: 'Does not meet', difference: '5', whose: 'By-law' });
    expect(rows.findIndex((r) => r.whose === 'By-law')).toBeLessThan(rows.findIndex((r) => r.whose.startsWith('Guideline')) === -1 ? Infinity : rows.findIndex((r) => r.whose.startsWith('Guideline')));
    const ask = zoningTable(block(HAM, { zone: 'D1' })!.checks).find((r) => r.result === 'Not tested')!;
    expect([ask.required, ask.proposed, ask.difference]).toEqual(['not found', '', '']);
    const text = zoningTableCsv('Block 1', p.zone, rows).split('\r\n');
    expect(text[0]).toBe('block,zone,rule,required,proposed,unit,result,difference,whose_rule,source,link');
    expect(text.length).toBe(rows.length + 2);
  }, 60000);
});
