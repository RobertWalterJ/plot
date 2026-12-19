/** A simple hand-made layout on the synthetic site: one east-west street with lots on both sides. */
import { combineRulesets, loadRuleset } from '../../src/rules/index.ts';
import { polygon, pt, rect, type Polygon } from '../../src/geometry/index.ts';
import { SITE } from '../../scripts/synthetic-terrain.ts';
import type { GradingLayout, GradingLot } from '../../src/grading/index.ts';
import { readJson } from '../helpers.ts';

export const gradingRules = () => combineRulesets(
  loadRuleset(readJson('rulesets/toronto-design-criteria-sewers-watermains/grading.json')),
  loadRuleset(readJson('rulesets/toronto-design-criteria-sewers-watermains/stormwater.json')),
  loadRuleset(readJson('rulesets/toronto-green-standard/water-balance.json')),
  loadRuleset(readJson('rulesets/ontario-406-19/excess-soil.json')),
);

export function streetLayout(opts: { frontage?: number; depth?: number; lotsPerSide?: number; x0?: number } = {}): GradingLayout & { site: Polygon } {
  const frontage = opts.frontage ?? 12, depth = opts.depth ?? 30, n = opts.lotsPerSide ?? 24;
  const x0 = opts.x0 ?? SITE.x0 + 60;
  const yRoad = SITE.y0 + 150;
  const x1 = x0 + n * frontage;
  const row = rect(x0, yRoad - 10, x1, yRoad + 10);
  const lots: GradingLot[] = [];
  for (let i = 0; i < n; i++) {
    const a = x0 + i * frontage, b = a + frontage;
    // South side: front on the street (north edge), rear to the south.
    lots.push({
      id: `S${i + 1}`, kind: 'detached', frontage,
      polygon: rect(a, yRoad - 10 - depth, b, yRoad - 10),
      envelope: rect(a + 1.2, yRoad - 10 - depth + 7.5, b - 1.2, yRoad - 10 - 6),
    });
    lots.push({
      id: `N${i + 1}`, kind: 'detached', frontage,
      polygon: rect(a, yRoad + 10, b, yRoad + 10 + depth),
      envelope: rect(a + 1.2, yRoad + 10 + 6, b - 1.2, yRoad + 10 + depth - 7.5),
    });
  }
  return {
    lots, row: [row], site: polygon([pt(SITE.x0, SITE.y0), pt(SITE.x0 + SITE.width, SITE.y0), pt(SITE.x0 + SITE.width, SITE.y0 + SITE.height), pt(SITE.x0, SITE.y0 + SITE.height)]),
    roads: [{ id: 'R1', roadClass: 'minor-local', centreline: [pt(x0, yRoad), pt(x1, yRoad)], width: 20 }],
  };
}
