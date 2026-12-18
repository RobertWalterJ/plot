import { describe, expect, it } from 'vitest';
import { buildReliefSchedule, check, reliefScheduleCsv, resolve, resolveParameter, type Violation } from '../../src/rules/index.ts';
import { toronto } from '../helpers.ts';

const t = toronto();
const aisle60 = resolve(t, 'parking.driveAisle.width', { stallAngle: 60 });
const maxWidth = resolve(t, 'parking.space.width.max');

describe('check', () => {
  it('passes compliant values, including within floating-point tolerance', () => {
    expect(check(aisle60, 5.5, 'aisle-1')).toBeNull();
    expect(check(aisle60, 5.5 - 1e-12, 'aisle-1')).toBeNull();
    expect(check(maxWidth, 3.2, 'space-1')).toBeNull();
  });

  it('returns a complete violation for a shortfall', () => {
    const v = check(aisle60, 5.0, 'aisle-1')!;
    expect(v).toMatchObject({
      ruleId: 'parking.driveAisle.width',
      required: 5.5,
      provided: 5.0,
      geometryRef: 'aisle-1',
      comparator: 'min',
      unit: 'm',
    });
    expect(v.delta).toBeCloseTo(-0.5, 12);
    expect(v.citation.clause).toBe('200.5.1(3)(B)');
  });

  it('flags an excess against a max rule with a positive delta', () => {
    const v = check(maxWidth, 3.5, 'space-9')!;
    expect(v.delta).toBeCloseTo(0.3, 12);
  });
});

describe('compliance modes', () => {
  it('as-of-right ignores requests', () => {
    expect(resolveParameter(aisle60, 5.0, 'as-of-right', 'a')).toEqual({ value: 5.5, clamped: false, violation: null });
  });

  it('flex accepts values within the rule and clamps the rest', () => {
    expect(resolveParameter(aisle60, 6.5, 'flex', 'a')).toEqual({ value: 6.5, clamped: false, violation: null });
    expect(resolveParameter(aisle60, 5.0, 'flex', 'a')).toEqual({ value: 5.5, clamped: true, violation: null });
    expect(resolveParameter(maxWidth, 3.6, 'flex', 'a').value).toBe(3.2);
  });

  it('relief uses the request and logs the violation', () => {
    const r = resolveParameter(aisle60, 5.0, 'relief', 'aisle-3');
    expect(r.value).toBe(5.0);
    expect(r.violation?.geometryRef).toBe('aisle-3');
    expect(resolveParameter(aisle60, 6.0, 'relief', 'aisle-3').violation).toBeNull();
  });
});

describe('relief schedule', () => {
  const violations: Violation[] = [
    check(aisle60, 5.3, 'aisle-1')!, // 3.6% short
    check(aisle60, 4.5, 'aisle-2')!, // 18.2% short
    check(maxWidth, 3.3, 'space-7')!, // 3.1% over
  ];

  it('splits minor variance candidates from rezoning by user thresholds', () => {
    const s = buildReliefSchedule(violations, { default: { percent: 10 } });
    expect(s.minorVariance.map((e) => e.geometryRef)).toEqual(['aisle-1', 'space-7']);
    expect(s.rezoning.map((e) => e.geometryRef)).toEqual(['aisle-2']);
    expect(s.rezoning[0]!.deltaPercent).toBeCloseTo(18.18, 2);
  });

  it('honours per-rule and absolute thresholds', () => {
    const s = buildReliefSchedule(violations, { default: { percent: 1 }, byRule: { 'parking.driveAisle.width': { absolute: 1.0 } } });
    expect(s.minorVariance.map((e) => e.geometryRef)).toEqual(['aisle-1', 'aisle-2']);
    expect(s.rezoning.map((e) => e.geometryRef)).toEqual(['space-7']);
  });

  it('summarises by rule with the worst delta', () => {
    const s = buildReliefSchedule(violations, { default: { percent: 10 } });
    const aisle = s.summary.find((r) => r.ruleId === 'parking.driveAisle.width')!;
    expect(aisle.count).toBe(2);
    expect(aisle.worstDelta).toBeCloseTo(-1.0, 12);
    expect(aisle.clause).toBe('200.5.1(3)(B)');
  });

  it('exports CSV with one row per deviation', () => {
    const csv = reliefScheduleCsv(buildReliefSchedule(violations, { default: { percent: 10 } }));
    const lines = csv.trim().split('\n');
    expect(lines).toHaveLength(4);
    expect(lines[0]).toMatch(/^category,geometry,rule,clause/);
    expect(lines[1]).toMatch(/^minor-variance,aisle-1,parking.driveAisle.width,200.5.1\(3\)\(B\)/);
  });
});
