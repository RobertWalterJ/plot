/** Side lot lines drawn back to the true rear boundary, so the lots of a row use the land behind them up (SPEC 7.3). */
import { describe, expect, it } from 'vitest';
import { intersection, polygon, polygonArea, pt, totalArea } from '../../src/geometry/index.ts';
import { generateLots, type Typology } from '../../src/generators/lots/index.ts';
import { validityFaults } from '../../src/generators/lots/validity.ts';
import { combineRulesets, loadRuleset } from '../../src/rules/index.ts';
import { SAMPLE_SUBURB_ACCESS, SAMPLE_SUBURB_SITE, SAMPLE_SUBDIVISION_ACCESS, SAMPLE_SUBDIVISION_SITE } from '../../src/app/sample.ts';
import { layoutStreets } from '../fabricChecks.ts';
import { readJson } from '../helpers.ts';

const rules = combineRulesets(loadRuleset(readJson('rulesets/toronto-569-2013/residential-zones.json')), loadRuleset(readJson('rulesets/toronto-dips/local-streets.json')));
const typologies: Typology[] = [{ id: 'detached', kind: 'detached', zone: 'RD', share: 100 }];

describe('lots divided to the true rear boundary', () => {
  // Synthetic blocks whose back comes to a corner off centre: square side lines left 187 and 115 m² behind the lots.
  for (const { ring, lots } of [
    { ring: [[0, 0], [68, 0], [68, 31], [21, 77], [0, 29]], lots: 5 },
    { ring: [[0, 0], [59, 0], [59, 32], [37, 73], [0, 38]], lots: 3 },
  ]) {
    it(`leaves no land behind the lots of a ${ring[1]![0]} m block with a corner at its back, and loses no lot`, () => {
      const w = ring[1]![0]!, block = polygon(ring.map(([x, y]) => pt(x!, y!)));
      const row = [polygon([pt(-50, -18), pt(w + 50, -18), pt(w + 50, 0), pt(-50, 0)])];
      const r = generateLots({ blocks: [block], row, typologies, mixBasis: 'units', rules, mode: 'as-of-right', maxLotDepth: 45, lotDepth: 32 });
      const shapes = r.lots.map((l) => l.polygon);
      expect(r.lots.length).toBeGreaterThanOrEqual(lots);
      expect(r.remnants).toEqual([]);
      expect(validityFaults({ lots: r.lots, remnants: r.remnants, row })).toEqual([]);
      for (let i = 0; i < shapes.length; i++) for (let j = i + 1; j < shapes.length; j++) expect(totalArea(intersection([shapes[i]!], [shapes[j]!]))).toBeLessThan(1e-6);
      // Points on a slanted boundary are rounded to the boolean lattice, as in the finished layouts of phase3.test.ts.
      expect(Math.abs(totalArea(shapes) - polygonArea(block))).toBeLessThan(1e-3);
    });
  }
});

describe('cluster nodes beside the site edge', () => {
  const kept = (site: typeof SAMPLE_SUBURB_SITE, access: typeof SAMPLE_SUBURB_ACCESS, x: number, y: number) => {
    const at = [polygon([pt(x - 1, y - 1), pt(x + 1, y - 1), pt(x + 1, y + 1), pt(x - 1, y + 1)])];
    return layoutStreets(site, 'propose', 'curvilinear', 'cluster', access).doc.openSpace.reduce((s, o) => s + totalArea(intersection([polygon([...o.ring])], at)), 0) / 4;
  };
  it('take a thin strip of green in where that takes the step out of the line behind the lots', () => {
    expect(kept(SAMPLE_SUBURB_SITE, SAMPLE_SUBURB_ACCESS, 446, 135)).toBeCloseTo(0, 6);
  });
  it('leave a strip that would only move the step', () => {
    expect(kept(SAMPLE_SUBDIVISION_SITE, SAMPLE_SUBDIVISION_ACCESS, 5, 65)).toBeCloseTo(1, 6);
  });
});
