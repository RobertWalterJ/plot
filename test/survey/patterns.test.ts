/**
 * Survey pattern fixes (SPEC 21.14, Phase 7) and the later additions from the document study. Each fix has a
 * test, with false positives beside it. Every identifier is invented (AB000001, 99R-00001, PIN 00000-0001).
 * Fixture: fixtures/survey-title-synthetic.dxf (scripts/make-survey-fixture.ts).
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { titleDxfText } from '../../scripts/make-survey-fixture.ts';
import { readSurveyEntities, reviewSurvey, type SurveyConstraint, type SurveyEntity } from '../../src/survey/index.ts';
import { readLabelAttributes } from '../../src/survey/attributes.ts';
import {
  AREA_PATTERN, LAYER_RULES, METRES_PATTERN, PART_PATTERN, TEXT_RULES, measuredDistance, partNumbers, pointCodeMeaning, readInstruments, readPlans,
  readProvenanceLegend, stripProvenance,
} from '../../src/survey/patterns.ts';
import { parseDetail } from '../../src/survey/review.ts';
import { firstMatch } from '../../src/survey/text.ts';
import { readPnezdCsv } from '../../src/terrain/csvSurvey.ts';
import { root } from '../helpers.ts';

const kindOf = (s: string) => firstMatch(TEXT_RULES, s.toUpperCase());
const layerKind = (s: string) => firstMatch(LAYER_RULES, s.toUpperCase())?.kind ?? null;
const poly = (layer: string, pts: [number, number][], closed = false): SurveyEntity => ({ type: 'polyline', layer, points: pts.map(([x, y]) => ({ x, y })), closed });
const text = (layer: string, x: number, y: number, s: string): SurveyEntity => ({ type: 'text', layer, text: s, position: { x, y } });
const strip = (layer: string, x0: number, y0: number, x1: number, y1: number) => poly(layer, [[x0, y0], [x1, y0], [x1, y1], [x0, y1]], true);

describe('1. reserves: tract names are not 0.3 m reserves', () => {
  it('accepts the reserve forms surveyors write', () => {
    for (const s of ['0.3 m RESERVE', '(0.30M RESERVE)', 'ONE FOOT RESERVE', 'BLOCK 9 (0.3 M RES.)', 'RESERVE']) expect(kindOf(s)?.kind, s).toBe('reserve');
  });
  it('rejects tract names and a reserve fund', () => {
    for (const s of ['ADJOINING INDIAN RESERVE NO. 00', 'NATURE RESERVE', 'CROWN RESERVE', 'RESERVE FUND CONTRIBUTION']) expect(kindOf(s)?.kind, s).not.toBe('reserve');
  });
  it('reads a reserve layer only where the word stands on its own', () => {
    expect(layerKind('RESERVE-03M')).toBe('reserve');
    expect(layerKind('0.3M-RES')).toBe('reserve');
    expect(layerKind('INDIAN-RESERVE')).toBeNull();
    expect(layerKind('RESERVED-AREA')).toBeNull();
  });
  it('drops a tract name in a title block even on its own line', () => {
    const r = reviewSurvey({ entities: [strip('PROP', 0, 0, 50, 50), text('TITLE', 5, 60, 'INDIAN RESERVE NO. 00'), text('SURV-TEXT', 10, 10, 'INDIAN RESERVE')] });
    expect(r.constraints.filter((c) => c.kind === 'reserve')).toEqual([]);
  });
});

describe('2. instruments without the word INST., and lists', () => {
  it('reads "AS IN", "T/W" and "TOGETHER WITH"', () => {
    expect(readInstruments('S/T EASEMENT AS IN AB000001')).toEqual(['AB000001']);
    expect(readInstruments('T/W 000004')).toEqual(['000004']);
    expect(readInstruments('TOGETHER WITH 000004')).toEqual(['000004']);
  });
  it('never reads a free-standing number as an instrument', () => {
    expect(readInstruments('LOT 12 PLAN 645')).toEqual([]);
    expect(readInstruments('DWG NO. AB000009')).toEqual([]);
  });
  it('reads plural lists with "&", "and" and commas (A1)', () => {
    expect(readInstruments('INST. NOS. AB000001 & AB000002')).toEqual(['AB000001', 'AB000002']);
    expect(readInstruments('INSTRUMENTS AB000001, AB000002 AND AB000003')).toEqual(['AB000001', 'AB000002', 'AB000003']);
    expect(readInstruments('NOS. AB000001')).toEqual([]);
    expect(readInstruments('INST. NO. TEST-0001')).toEqual(['TEST-0001']);
  });
  it('does not take a plan number in a list as an instrument', () => {
    expect(readInstruments('INST. NO. AB000001, 99R-00001')).toEqual(['AB000001']);
  });
});

describe('3. PIN', () => {
  it('reads the PIN with variable spacing, spaced digits and its suffix', () => {
    expect(readLabelAttributes('PIN 00000-0001 (LT)').pin).toEqual({ pin: '00000-0001', suffix: 'LT' });
    expect(readLabelAttributes('PIN 0 0 0 0 0 - 0 0 0 1(R)').pin).toEqual({ pin: '00000-0001', suffix: 'R' });
    expect(readLabelAttributes('PIN NO. 00000 - 0001 (LTC)').pin).toEqual({ pin: '00000-0001', suffix: 'LTC' });
    expect(readLabelAttributes('PIN 00000-0001').pin).toEqual({ pin: '00000-0001' });
  });
});

describe('4. plan numbers', () => {
  it('reads reference plans with or without a hyphen or space, keeping the written form', () => {
    expect(readPlans('PLAN 66R00001')[0]).toMatchObject({ written: '66R00001', key: 'R:66:1' });
    expect(readPlans('9R 1234')[0]).toMatchObject({ written: '9R 1234', key: 'R:9:1234' });
    expect(readPlans('66R-00001')[0]!.key).toBe(readPlans('66R1')[0]!.key);
  });
  it('reads registered plans, including 4M-, 43M-, 61M- and unhyphenated forms (A4)', () => {
    expect(readPlans('PLAN M-001')[0]).toMatchObject({ kind: 'registered', key: 'M::1' });
    expect(readPlans('REGISTERED PLAN 99M-001')[0]).toMatchObject({ kind: 'registered', key: 'M:99:1' });
    expect(readPlans('43M1234')[0]).toMatchObject({ kind: 'registered', key: 'M:43:1234' });
    expect(readPlans('4M-00001')[0]).toMatchObject({ kind: 'registered', key: 'M:4:1' });
    expect(readPlans('61M-0002')[0]).toMatchObject({ kind: 'registered', key: 'M:61:2' });
    expect(readPlans('PLAN 645')[0]).toMatchObject({ kind: 'registered', written: '645' });
  });
  it('does not read a width or a decimal as a plan', () => {
    expect(readPlans('6.0M WIDE')).toEqual([]);
    expect(readPlans('3.0 M 1234')).toEqual([]);
  });
  it('keeps a part on an adjoining plan out of this survey (A4)', () => {
    const r = reviewSurvey({ entities: [strip('EASEMENT', 0, 0, 6, 40), text('SURV-TEXT', 3, 20, 'EASEMENT'), text('SURV-TEXT', 8, 20, 'PART 7, PLAN 99R-00001')] });
    expect(r.constraints[0]!.source.part).toBeUndefined();
    expect(r.adjoining).toEqual(['PART 7, PLAN 99R-00001']);
    const own = reviewSurvey({ ownPlan: '99R-00001', entities: [strip('EASEMENT', 0, 0, 6, 40), text('SURV-TEXT', 3, 20, 'EASEMENT'), text('SURV-TEXT', 8, 20, 'PART 7, PLAN 99R-00001')] });
    expect(own.constraints[0]!.source.part).toBe('7');
  });
});

describe('5. parts never swallow plan digits', () => {
  it('stops before a plan number', () => {
    expect(PART_PATTERN.exec('PART 1, 99R-00001')![1]).toBe('1');
    expect(partNumbers(PART_PATTERN.exec('PARTS 1, 3 AND 4 ON PLAN 66R-00001')![1]!)).toEqual(['1', '3', '4']);
    expect(PART_PATTERN.exec('PART 2, 43M1234')![1]).toBe('2');
  });
  it('does not read "PART OF LOT" as a part (false positive)', () => {
    expect(PART_PATTERN.exec('PART OF LOT 12, CONCESSION 1')).toBeNull();
  });
});

describe('6. missing kinds and phrases', () => {
  it.each([
    ['CLOSED BY BY-LAW 000-00 AS IN INST. AB000001', 'right-of-way', 'closed-road'],
    ['DEDICATED AS PUBLIC HIGHWAY BY BY-LAW 000-00', 'right-of-way', 'public-highway'],
    ['ESTABLISHED AS PUBLIC HIGHWAY', 'right-of-way', 'public-highway'],
    ['PUBLIC ROAD BY REGISTERED PLAN 99M-001', 'right-of-way', 'public-highway'],
    ['ROAD BY ORDER-IN-COUNCIL', 'right-of-way', 'public-highway'],
    ['ORIGINAL ROAD ALLOWANCE BETWEEN LOTS 1 AND 2', 'right-of-way', 'original-road-allowance'],
    ['UNOPENED ROAD ALLOWANCE', 'right-of-way', 'unopened-road-allowance'],
    ['RIGHT TO ENTER AS IN AB000001', 'easement', 'right-to-enter'],
    ['DAYLIGHT TRIANGLE', 'road-widening', 'daylight-triangle'],
    ['SIGHT TRIANGLE', 'road-widening', 'daylight-triangle'],
    ['CORNER ROUNDING', 'road-widening', 'daylight-triangle'],
    ['PROPOSED WIDENING', 'road-widening', undefined],
  ])('%s', (s, kind, sub) => {
    const r = kindOf(s);
    expect(r?.kind).toBe(kind);
    expect(r?.subKind).toBe(sub);
  });
  it('sets in gross on an easement in gross', () => {
    expect(readLabelAttributes('HYDRO EASEMENT IN GROSS AS IN AB000003').inGross).toBe(true);
  });
  it('gives road status notes (A7)', () => {
    expect(readLabelAttributes('PUBLIC ROAD BY REGISTERED PLAN 99M-001').roadStatus).toBe('public road by registered plan 99m-001');
    expect(readLabelAttributes('ROAD BY ORDER-IN-COUNCIL').roadStatus).toBe('by order-in-council');
    expect(readLabelAttributes('UNOPENED ROAD ALLOWANCE').roadStatus).toBe('unopened road allowance');
  });
});

describe('7. base information is not a new widening', () => {
  it.each(['WIDENING BY DEPOSITED PLAN 99R-00003', 'DEDICATED BY REGISTERED PLAN 99M-001', 'ROAD WIDENING AS IN INST. AB000001'])('%s', (s) => {
    expect(readLabelAttributes(s).conveyedBase).toBe(true);
    expect(readLabelAttributes(s).role).toBe('conveyed-adjoining');
  });
  it('a plain widening is not base information', () => {
    expect(readLabelAttributes('ROAD WIDENING PART 1 ON PLAN 66R-00001').conveyedBase).toBe(false);
  });
});

describe('8. direction', () => {
  it('reads burdens and benefits', () => {
    expect(readLabelAttributes('S/T EASEMENT AS IN AB000001').role).toBe('burden');
    expect(readLabelAttributes('SUBJECT TO AN EASEMENT').role).toBe('burden');
    expect(readLabelAttributes('T/W RIGHT OF WAY AS IN AB000002').role).toBe('benefit');
    expect(readLabelAttributes('TOGETHER WITH AN EASEMENT').role).toBe('benefit');
    expect(readLabelAttributes('EASEMENT').role).toBeUndefined();
  });
});

describe('9. width and purpose', () => {
  it('reads the width and the purpose words', () => {
    const a = readLabelAttributes('6.0 M WIDE GRANULAR SERVICE EASEMENT');
    expect(a.width).toBe(6);
    expect(a.purposes).toEqual(['service']);
    expect(readLabelAttributes('3.0 M WIDE STORM AND SANITARY EASEMENT').purposes).toEqual(['storm', 'sanitary']);
    expect(readLabelAttributes('OVERLAND FLOW EASEMENT').purposes).toEqual(['overland flow']);
  });
});

describe('10. lifecycle words', () => {
  it.each([
    ['EX. EASEMENT', 'existing'], ['EXISTING EASEMENT', 'existing'], ['PROPOSED EASEMENT', 'proposed'], ['FUTURE WIDENING', 'proposed'],
    ['EASEMENT REMOVED', 'removed'], ['EASEMENT RETAINED', 'existing'], ['EASEMENT TO BE RELEASED', 'to-release'], ['ABANDONED EASEMENT', 'removed'],
    ['DISCHARGED', 'removed'], ['CONVEYED', 'existing'], ['GRANTED', 'existing'], ['REGISTERED EASEMENT', 'existing'], ['RELOCATED EASEMENT', 'to-relocate'], ['DELETED', 'removed'],
  ])('%s is %s', (s, life) => {
    expect(readLabelAttributes(s).lifecycle).toBe(life);
  });
  it('"REGISTERED PLAN" is not a lifecycle word', () => {
    expect(readLabelAttributes('LOT 1, REGISTERED PLAN 99M-001').lifecycle).toBeUndefined();
  });
});

describe('11. false positives', () => {
  it('ignores an easement named only to say it is not shown', () => {
    const r = reviewSurvey({ entities: [strip('PROP', 0, 0, 50, 50), poly('LINES', [[10, 0], [10, 50]]), text('SURV-NOTES', 11, 20, 'EASEMENTS, IF ANY, ARE NOT SHOWN')] });
    expect(r.constraints).toEqual([]);
  });
  it('ignores plan-shaped numbers in a title block', () => {
    const r = reviewSurvey({ entities: [strip('EASEMENT', 0, 0, 6, 40), text('TITLE', 3, 20, 'DWG NO. 99R-00345')] });
    expect(r.constraints[0]!.source.plan).toBeUndefined();
  });
});

describe('A3. fence offsets as a number and letter, and on line', () => {
  it('reads bare offsets and on-line', () => {
    expect(parseDetail('0.07S')).toEqual({ subject: 'FENCE', distance: 0.07, direction: 'S' });
    expect(parseDetail('0.12 N')).toEqual({ subject: 'FENCE', distance: 0.12, direction: 'N' });
    expect(parseDetail('FENCE 0.07S')).toEqual({ subject: 'FENCE', distance: 0.07, direction: 'S' });
    expect(parseDetail('FENCE ON LINE')).toEqual({ subject: 'FENCE', distance: 0, direction: 'ON LINE' });
    expect(parseDetail('on-line'.toUpperCase())).toEqual({ subject: 'FENCE', distance: 0, direction: 'ON LINE' });
    expect(parseDetail('FENCE 0.4 m N OF LINE')).toEqual({ subject: 'FENCE', distance: 0.4, direction: 'N' });
  });
  it('ties a bare offset only to a fence line, never to another shape', () => {
    const near = reviewSurvey({ entities: [poly('FENCE', [[0, 0], [0, 30]]), text('SURV-TEXT', 1, 15, '0.07S')] });
    expect(near.constraints[0]).toMatchObject({ kind: 'encroachment', encroachment: { distance: 0.07, direction: 'S' } });
    const away = reviewSurvey({ entities: [poly('LINES', [[0, 0], [0, 30]]), text('SURV-TEXT', 1, 15, '0.07S')] });
    expect(away.constraints).toEqual([]);
  });
});

describe('A5. area units', () => {
  it('reads m², m2, sq.m. and sq. m. as areas, never as distances', () => {
    for (const s of ['AREA 125.4 M²', 'AREA 125.4 M2', 'AREA 125.4 SQ.M.', 'AREA 125.4 SQ. M.']) {
      expect(Number(AREA_PATTERN.exec(s)![1]), s).toBe(125.4);
      expect(METRES_PATTERN.exec(s), s).toBeNull();
    }
    expect(Number(METRES_PATTERN.exec('0.3 M RESERVE')![1])).toBe(0.3);
    expect(readLabelAttributes('EASEMENT AREA 42.0 M2').area).toBe(42);
  });
});

describe('A6. limit lines: setback, buffer, wetland, meander belt', () => {
  it.each([['SETBACK LINE', 'setback'], ['10 M BUFFER', 'buffer'], ['TOP OF SLOPE BUFFER', 'buffer'], ['WETLAND LIMIT', 'wetland'], ['MEANDER BELT', 'meander-belt']])('%s', (s, sub) => {
    expect(kindOf(s)).toMatchObject({ kind: 'limit-line', subKind: sub });
  });
  it('reports the line only, never a width from the label', () => {
    const r = reviewSurvey({ entities: [poly('LIMITS', [[0, 0], [50, 10]]), text('SURV-TEXT', 20, 5, '10 M BUFFER')] });
    expect(r.constraints[0]).toMatchObject({ kind: 'limit-line', subKind: 'buffer' });
    expect(r.constraints[0]!.geometry).toEqual({ type: 'line', points: [{ x: 0, y: 0 }, { x: 50, y: 10 }] });
  });
});

describe('A8. provenance tags', () => {
  it('strips them and prefers the measured value', () => {
    expect(stripProvenance('30.48 (P1) 30.50 (P1&MEAS)')).toBe('30.48 30.50');
    expect(measuredDistance('30.48 (P1) 30.50 (P1&MEAS)')).toBe(30.5);
    expect(measuredDistance('30.48 (P3&SET)')).toBe(30.48);
    expect(readLabelAttributes('6.00 (P1) 6.02 (P1&MEAS) WIDE EASEMENT').width).toBe(6.02);
    expect(readProvenanceLegend(['P1 DENOTES PLAN 99R-00001 P2 DENOTES INST. AB000001'])).toEqual({ P1: 'PLAN 99R-00001', P2: 'INST. AB000001' });
  });
});

describe('A9. HP and LP by sheet type', () => {
  it('are high and low points on a grading plan, poles on a survey or topo', () => {
    expect(pointCodeMeaning('HP', 'grading')).toEqual({ meaning: 'high point', grading: true });
    expect(pointCodeMeaning('LP', 'grading')).toEqual({ meaning: 'low point', grading: true });
    expect(pointCodeMeaning('HP', 'topo')).toEqual({ meaning: 'hydro pole', grading: false });
    expect(pointCodeMeaning('lp', 'survey')).toEqual({ meaning: 'lamp pole', grading: false });
    expect(pointCodeMeaning('GR', 'topo')).toBeNull();
  });
  it('a topo CSV keeps HP and LP out of the ground surface', () => {
    const s = readPnezdCsv('1,100,100,50.0,GR\n2,110,100,51.0,HP\n3,120,100,52.0,LP\n4,100,110,50.5,GR');
    expect(s.points.length).toBe(2);
    expect(s.structures.map((x) => x.kind)).toEqual(expect.arrayContaining(['hydro pole', 'lamp pole']));
  });
});

describe('the title fixture', () => {
  const fixture = readFileSync(root + 'fixtures/survey-title-synthetic.dxf', 'utf8');
  const r = reviewSurvey({ entities: readSurveyEntities(fixture).entities });
  const find = (f: (c: SurveyConstraint) => boolean) => r.constraints.filter(f);

  it('is the output of the generator script', () => {
    expect(fixture).toBe(titleDxfText());
  });
  it('links Parts 2 and 4 to both instruments of the schedule note by part number (A2)', () => {
    const parts = find((c) => c.kind === 'easement' && !!c.source.part).sort((a, b) => a.source.part!.localeCompare(b.source.part!));
    expect(parts.map((c) => c.source.part)).toEqual(['2', '4']);
    for (const c of parts) {
      expect(c.instruments ?? [c.source.instrument]).toEqual(['AB000001', 'AB000002']);
      expect(c.role).toBe('burden');
      expect(c.geometry?.type).toBe('polygon');
    }
  });
  it('reads the easement in gross with its purpose and instrument', () => {
    expect(find((c) => c.inGross === true)[0]).toMatchObject({ kind: 'easement', source: { instrument: 'AB000003' }, statedPurpose: ['hydro'] });
  });
  it('reads the daylight triangle, the proposed widening and the widening already conveyed', () => {
    expect(find((c) => c.subKind === 'daylight-triangle')).toHaveLength(1);
    expect(find((c) => c.kind === 'road-widening' && c.lifecycle === 'proposed')).toHaveLength(1);
    const base = find((c) => c.role === 'conveyed-adjoining')[0]!;
    expect(base.kind).toBe('road-widening');
    expect(base.label).toMatch(/already conveyed/);
  });
  it('reads the fence offset and the wetland limit', () => {
    expect(find((c) => c.kind === 'encroachment')[0]!.encroachment).toEqual({ subject: 'FENCE', distance: 0.07, direction: 'E' });
    expect(find((c) => c.subKind === 'wetland')).toHaveLength(1);
  });
  it('makes no reserve from the tract name or the reserve fund, and nothing from the notes', () => {
    expect(find((c) => c.kind === 'reserve')).toEqual([]);
    expect(r.constraints).toHaveLength(8);
    expect(r.adjoining).toEqual(['PART 7, PLAN 99R-00001']);
  });
});
