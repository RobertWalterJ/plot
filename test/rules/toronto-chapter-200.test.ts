import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import { resolve, resolveIfApplicable, RuleNotApplicable, type OverrideLayer } from '../../src/rules/index.ts';
import { toronto } from '../helpers.ts';

const t = toronto();

describe('Phase 0 acceptance', () => {
  it('answers "aisle width required for 60 degree, one-way" with its citation', () => {
    const req = resolve(t, 'parking.driveAisle.width', { stallAngle: 60, aisleDirection: 'one-way' });
    expect(req.value).toBe(5.5);
    expect(req.unit).toBe('m');
    expect(req.comparator).toBe('min');
    expect(req.citation.clause).toBe('200.5.1(3)(B)');
    expect(req.citation.text).toMatch(/50 to less than 70 degrees.*5\.5 metres/);
  });
});

describe('Toronto drive aisles, 200.5.1(3)', () => {
  it.each([
    [90, 6.0, '200.5.1(3)(A)'],
    [70, 6.0, '200.5.1(3)(A)'],
    [69.9, 5.5, '200.5.1(3)(B)'],
    [50, 5.5, '200.5.1(3)(B)'],
    [49.9, 4.0, '200.5.1(3)(C)'],
    [45, 4.0, '200.5.1(3)(C)'],
    [0, 4.0, '200.5.1(3)(C)'],
  ])('%s degrees needs %s m (%s)', (stallAngle, width, clause) => {
    const req = resolve(t, 'parking.driveAisle.width', { stallAngle });
    expect(req.value).toBe(width);
    expect(req.citation.clause).toBe(clause);
  });

  it('has no answer outside 0 to 90 degrees', () => {
    expect(() => resolve(t, 'parking.driveAisle.width', { stallAngle: 95 })).toThrow(RuleNotApplicable);
  });

  it('never needs a narrower aisle for a steeper angle (property)', async () => {
    await fc.assert(
      fc.property(fc.double({ min: 0, max: 90, noNaN: true }), fc.double({ min: 0, max: 90, noNaN: true }), (a, b) => {
        const [lo, hi] = a <= b ? [a, b] : [b, a];
        const wLo = resolve(t, 'parking.driveAisle.width', { stallAngle: lo }).value;
        const wHi = resolve(t, 'parking.driveAisle.width', { stallAngle: hi }).value;
        expect(wHi).toBeGreaterThanOrEqual(wLo);
      }),
    );
  });
});

describe('Toronto parking space dimensions, 200.5.1.10(2)', () => {
  const width = (ctx: { parallel: boolean; aisleWidth: number; obstructedSides: number }) => resolve(t, 'parking.space.width', ctx);

  it('standard space: 5.6 x 2.6 m, plus 0.3 m per obstructed side', () => {
    expect(resolve(t, 'parking.space.length', { parallel: false }).value).toBe(5.6);
    expect(width({ parallel: false, aisleWidth: 6.0, obstructedSides: 0 }).value).toBeCloseTo(2.6, 12);
    expect(width({ parallel: false, aisleWidth: 6.0, obstructedSides: 1 }).value).toBeCloseTo(2.9, 12);
    expect(width({ parallel: false, aisleWidth: 6.0, obstructedSides: 2 }).value).toBeCloseTo(3.2, 12);
    expect(width({ parallel: false, aisleWidth: 6.0, obstructedSides: 0 }).citation.clause).toBe('200.5.1.10(2)(A)(ii),(iv)');
  });

  it('off an aisle under 6.0 m: 2.9 m, plus 0.3 m once if either side is obstructed', () => {
    const w0 = width({ parallel: false, aisleWidth: 5.5, obstructedSides: 0 });
    expect(w0.value).toBeCloseTo(2.9, 12);
    expect(w0.citation.clause).toBe('200.5.1.10(2)(B)(ii),(iv)');
    expect(width({ parallel: false, aisleWidth: 5.5, obstructedSides: 1 }).value).toBeCloseTo(3.2, 12);
    expect(width({ parallel: false, aisleWidth: 5.5, obstructedSides: 2 }).value).toBeCloseTo(3.2, 12);
  });

  it('parallel space: 6.7 x 2.6 m', () => {
    expect(resolve(t, 'parking.space.length', { parallel: true }).value).toBe(6.7);
    expect(width({ parallel: true, aisleWidth: 4.0, obstructedSides: 0 }).value).toBeCloseTo(2.6, 12);
  });

  it('maximums and vertical clearance', () => {
    expect(resolve(t, 'parking.space.length.max', { parallel: false }).value).toBe(6.0);
    expect(resolve(t, 'parking.space.width.max').value).toBe(3.2);
    expect(resolve(t, 'parking.space.length.max', { parallel: false }).comparator).toBe('max');
    expect(resolve(t, 'parking.space.verticalClearance').value).toBe(2.0);
  });

  it('a 60 degree layout pairs a 5.5 m aisle with 2.9 m spaces', () => {
    const aisle = resolve(t, 'parking.driveAisle.width', { stallAngle: 60 }).value;
    expect(width({ parallel: false, aisleWidth: aisle, obstructedSides: 0 }).value).toBeCloseTo(2.9, 12);
  });
});

describe('Toronto accessible parking, 200.15', () => {
  it('dimensions default to the By-law 579-2017 version, flagged as under appeal', () => {
    const w = resolve(t, 'parking.accessible.width', { parallel: false });
    expect(w.value).toBe(3.4);
    expect(w.status).toBe('under-appeal');
    expect(w.citation.clause).toMatch(/579-2017/);
    expect(resolve(t, 'parking.accessible.barrierFreeAisle.width').value).toBe(1.5);
    expect(resolve(t, 'parking.accessible.length', { parallel: true }).value).toBe(7.1);
    expect(resolve(t, 'parking.accessible.verticalClearance').value).toBe(2.1);
  });

  const share = (use: string, parkingZone: string, spacesProvided: number) =>
    resolve(t, 'parking.accessible.count.shareOfProvided', { use, parkingZone, spacesProvided }).value;

  it('percentage tests round up, 200.15.10.5(1)(A) to (E)', () => {
    expect(share('other', 'none', 1)).toBe(1);
    expect(share('other', 'none', 20)).toBe(1);
    expect(share('other', 'none', 21)).toBe(2);
    expect(share('other', 'none', 60)).toBe(3);
    expect(share('medical', 'none', 41)).toBe(5);
    expect(share('residential', 'A', 100)).toBe(7);
    expect(share('residential', 'B', 100)).toBe(5);
    expect(share('residential', 'none', 101)).toBe(6);
  });

  it('no residential accessible space below 5 spaces', () => {
    expect(share('residential', 'none', 4)).toBe(0);
    expect(share('residential', 'none', 5)).toBe(1);
  });

  it('table rates round up', () => {
    expect(resolve(t, 'parking.accessible.count.apartmentResident', { dwellingUnits: 100, parkingZone: 'A' }).value).toBe(2);
    expect(resolve(t, 'parking.accessible.count.apartmentResident', { dwellingUnits: 100, parkingZone: 'B' }).value).toBe(3);
    expect(resolve(t, 'parking.accessible.count.apartmentResident', { dwellingUnits: 41, parkingZone: 'B' }).value).toBe(2);
  });

  it('"each additional 100 square metres" is pro rata, then rounded up', () => {
    const tier = (gfa: number) => resolve(t, 'parking.accessible.count.tier2And4', { gfa }).value;
    expect(tier(400)).toBe(1);
    expect(tier(500)).toBe(1);
    expect(tier(1150)).toBe(2); // 1 + 0.05 x 6.5 = 1.325
    expect(tier(2500)).toBe(2); // 1 + 0.05 x 20 = 2.0 exactly
    expect(tier(2501)).toBe(3);
  });
});

describe('options and readings', () => {
  it('the earlier accessible text can be selected', () => {
    const settings = { accessibleStandard: 'pre-579-2017' };
    expect(resolve(t, 'parking.accessible.width', { parallel: false }, { settings }).value).toBe(3.9);
    expect(resolve(t, 'parking.accessible.barrierFreeAisle.width', {}, { settings }).value).toBe(0);
  });

  it('rejects a setting that is not one of the choices', () => {
    expect(() => resolve(t, 'parking.accessible.width', { parallel: false }, { settings: { accessibleStandard: 'nope' } })).toThrow(/not one of/);
  });

  it('the 6.0 m maximum length does not apply to parallel spaces', () => {
    expect(resolveIfApplicable(t, 'parking.space.length.max', { parallel: true })).toBeNull();
    expect(resolveIfApplicable(t, 'parking.space.length.max', { parallel: false })?.value).toBe(6.0);
  });

  it('EV outlets: surface lots excluded by default, included by setting', () => {
    const ev = (inBuilding: boolean, settings = {}) =>
      resolve(t, 'parking.ev.energizedShare', { residentialDwellingSpace: false, inBuilding }, { settings }).value;
    expect(ev(true)).toBe(25);
    expect(ev(false)).toBe(0);
    expect(ev(false, { evSurfaceParking: 'include-surface' })).toBe(25);
    expect(resolve(t, 'parking.ev.energizedShare', { residentialDwellingSpace: true, inBuilding: false }).value).toBe(100);
  });
});

describe('override layers', () => {
  const layers: OverrideLayer[] = [
    { name: 'project', values: { 'parking.driveAisle.width': 6.5, 'parking.space.width.max': 3.0 } },
    { name: 'zone:B3', values: { 'parking.driveAisle.width': 7.0 } },
  ];

  it('later layers win, and the requirement names its source', () => {
    const aisle = resolve(t, 'parking.driveAisle.width', { stallAngle: 90 }, { overrides: layers });
    expect(aisle.value).toBe(7.0);
    expect(aisle.overriddenBy).toBe('zone:B3');
    expect(resolve(t, 'parking.space.width.max', {}, { overrides: layers }).overriddenBy).toBe('project');
  });

  it('rules no layer touches come from the ruleset', () => {
    const r = resolve(t, 'parking.space.verticalClearance', {}, { overrides: layers });
    expect(r.value).toBe(2.0);
    expect(r.overriddenBy).toBeUndefined();
  });
});
