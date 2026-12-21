/**
 * The whole-run cutter on real blocks (docs/proposals/decision.md, Step 1; runDP.ts): with `runCutter` set, the lots
 * and the land left over still partition each block (no gap or overlap beyond the clipper lattice bound) and every lot
 * passes the gate. Random four-sided blocks on one street.
 */
import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import { difference, intersection, offset, polygon, polygonArea, pt, union, type Polygon } from '../../src/geometry/index.ts';
import { generateLots, type Typology } from '../../src/generators/lots/index.ts';
import { lotFaults } from '../../src/generators/lots/validity.ts';
import { combineRulesets, loadRuleset } from '../../src/rules/index.ts';
import { readJson } from '../helpers.ts';

/**
 * Gap and overlap tolerance (m²): the clipper lattice bound of test/generators/lotCutter.test.ts, for the reason given
 * there. The split-at-the-middle cutter differs from the block by the same few 1e-6 m² on these blocks.
 */
const TOL = 1e-4;
const area = (ps: Polygon[]) => ps.reduce((t, p) => t + polygonArea(p), 0);

describe('property: the whole-run cutter partitions blocks into lots that pass', () => {
  const rules = combineRulesets(loadRuleset(readJson('rulesets/toronto-569-2013/residential-zones.json')), loadRuleset(readJson('rulesets/toronto-dips/local-streets.json')));
  const mix: Typology[] = [{ id: 'detached', kind: 'detached', zone: 'RD', share: 60 }, { id: 'semi', kind: 'semi-detached', zone: 'RS', share: 40 }];
  it('lots and leftover partition the block; every lot passes the gate', async () => {
    const skew = fc.integer({ min: -25, max: 25 });
    await fc.assert(fc.property(fc.integer({ min: 40, max: 200 }), fc.integer({ min: 30, max: 50 }), skew, skew, (w, d, sw, se) => {
      const block = polygon([pt(0, 0), pt(w, 0), pt(w + se, d), pt(sw, d)]);
      const row = [polygon([pt(-50, -18), pt(w + 50, -18), pt(w + 50, 0), pt(-50, 0)])];
      const res = generateLots({ blocks: [block], row, typologies: mix, mixBasis: 'units', rules, mode: 'as-of-right', runCutter: true });
      const pieces = [...res.lots.map((l) => l.polygon), ...res.remnants.map((r) => r.polygon)];
      expect(Math.abs(area(pieces) - polygonArea(block))).toBeLessThan(TOL);
      expect(area(difference([block], union(pieces)))).toBeLessThan(TOL);
      for (const l of res.lots) expect(lotFaults(l as never, row), l.id).toEqual([]);
      // Only a lot with the frontage and area of two is marked as one whose split the gate refused.
      for (const l of res.lots.filter((x) => x.splitRefused)) {
        expect(l.frontage, l.id).toBeGreaterThanOrEqual(2 * l.requirements.frontage!.value - 1e-9);
        expect(l.area, l.id).toBeGreaterThanOrEqual(2 * l.requirements.area!.value - 1e-9);
      }
    }), { numRuns: 30, seed: 7 });
  }, 300_000);
});

describe('property: keepGroups leaves no semi-detached lot without its pair', () => {
  const rules = combineRulesets(loadRuleset(readJson('rulesets/toronto-569-2013/residential-zones.json')), loadRuleset(readJson('rulesets/toronto-dips/local-streets.json')));
  const mix: Typology[] = [{ id: 'detached', kind: 'detached', zone: 'RD', share: 50 }, { id: 'semi', kind: 'semi-detached', zone: 'RS', share: 50 }];
  /** Two lots share a side line when a thin buffer of one overlaps the other by more than a sliver. */
  const sides = (a: Polygon, b: Polygon) => area(intersection(offset([a], 0.05), [b])) > 0.05;
  it('lots and leftover partition the block; every lot passes or is held for action; every other semi lot has a semi neighbour', async () => {
    const skew = fc.integer({ min: -25, max: 25 });
    await fc.assert(fc.property(fc.integer({ min: 40, max: 200 }), fc.integer({ min: 30, max: 50 }), skew, skew, fc.boolean(), (w, d, sw, se, run) => {
      const block = polygon([pt(0, 0), pt(w, 0), pt(w + se, d), pt(sw, d)]);
      const row = [polygon([pt(-50, -18), pt(w + 50, -18), pt(w + 50, 0), pt(-50, 0)])];
      const res = generateLots({ blocks: [block], row, typologies: mix, mixBasis: 'units', rules, mode: 'as-of-right', runCutter: run, keepGroups: true });
      const pieces = [...res.lots.map((l) => l.polygon), ...res.remnants.map((r) => r.polygon)];
      expect(Math.abs(area(pieces) - polygonArea(block))).toBeLessThan(TOL);
      expect(area(difference([block], union(pieces)))).toBeLessThan(TOL);
      // A lot none of the fixes could make whole is kept for the person's action: it carries the group violation, and
      // the gate faults it for that alone.
      for (const l of res.lots) {
        if (l.status !== 'action') { expect(lotFaults(l as never, row), l.id).toEqual([]); continue; }
        expect(l.violations.some((v) => v.ruleId === 'lot.group.units' && v.provided < v.required && v.geometryRef === l.id), l.id).toBe(true);
        expect(lotFaults(l as never, row).map((f) => [f.kind, f.detail]), l.id).toEqual([['lot-rule', 'lot.group.units']]);
      }
      const semis = res.lots.filter((l) => l.kind === 'semi-detached');
      for (const l of semis.filter((x) => x.status !== 'action')) expect(semis.some((m) => m !== l && sides(l.polygon, m.polygon)), l.id).toBe(true);
    }), { numRuns: 20, seed: 11 });
  }, 300_000);
});
