import { describe, expect, it } from 'vitest';
import { loadRuleset, resolve } from '../../src/rules/index.ts';
import { readJson } from '../helpers.ts';
import { gradingRules } from './layout.ts';

const files = [
  'rulesets/toronto-design-criteria-sewers-watermains/grading.json',
  'rulesets/toronto-design-criteria-sewers-watermains/stormwater.json',
  'rulesets/toronto-green-standard/water-balance.json',
  'rulesets/ontario-406-19/excess-soil.json',
];

describe('grading, stormwater and water balance rulesets', () => {
  it.each(files)('%s loads and every rule cites a page or clause', (f) => {
    const l = loadRuleset(readJson(f));
    expect(l.rules.size).toBeGreaterThan(0);
    for (const { rule } of l.rules.values()) {
      expect(rule.citation.clause.length).toBeGreaterThan(0);
      expect(rule.citation.text.length).toBeGreaterThan(20);
      expect(rule.citation.url ?? '').toMatch(/^https:/);
    }
  });

  it('cites the printed page numbers of Chapter 5 for the values in the report', () => {
    const l = gradingRules();
    const page = (id: string) => l.rules.get(id)!.rule.citation.clause;
    expect(page('grading.rearYard.slope.max')).toMatch(/p\. 184/);
    expect(page('grading.swale.slope.min')).toMatch(/p\. 185/);
    expect(page('grading.driveway.slope.max')).toMatch(/182 and 186/);
    expect(page('grading.boulevard.slope.min')).toMatch(/p\. 186/);
    expect(page('grading.basement.floor.belowRoadCentreline.max')).toMatch(/p\. 181/);
    expect(page('grading.retainingWall.exposedHeight.max')).toMatch(/p\. 187/);
    expect(page('stormwater.idf.a')).toMatch(/p\. 100/);
    expect(page('stormwater.runoff.coefficient')).toMatch(/p\. 102/);
  });

  it('holds the Toronto Chapter 5 values', () => {
    const l = gradingRules();
    const v = (id: string, ctx = {}) => resolve(l, id, ctx).value;
    expect(v('grading.rearYard.slope.max')).toBe(10);
    expect([v('grading.swale.slope.min'), v('grading.swale.slope.max')]).toEqual([2, 5]);
    expect([v('grading.swale.depth.min'), v('grading.swale.depth.side.max'), v('grading.swale.depth.rear.max')]).toEqual([0.15, 0.3, 0.4]);
    expect(v('grading.swale.sideSlope.min')).toBe(3);
    expect([v('grading.driveway.slope.min'), v('grading.driveway.slope.recommendedMax'), v('grading.driveway.slope.max')]).toEqual([2, 4, 8]);
    expect(v('grading.basement.floor.belowRoadCentreline.max')).toBe(1.7);
    expect(v('grading.swale.rearLength.max', { lotFrontage: 12 })).toBe(50);
    expect(() => v('grading.swale.rearLength.max', { lotFrontage: 15 })).toThrow(); // the limit applies to lots under 15 m wide only
    expect(v('stormwater.release.preImperviousness.threshold')).toBe(50);
    expect(v('excessSoil.registryNotice.volume.max')).toBe(2000);
  });
});
