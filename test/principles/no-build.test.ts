/** Streets keep off no-build land in every layout style (SPEC 6.3, 21.12, 21.13). Invented areas on the synthetic 10 ha site. */
import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import { filletPolyline } from '../../src/geometry/alignment.ts';
import { bufferLine, intersection, polygon, pt, rect, totalArea, union, type Polygon } from '../../src/geometry/index.ts';
import { proposeStreetLayout, type LayoutStyle, type StreetLayout } from '../../src/principles/hierarchy.ts';
import { findPattern, LAYOUT_DEFAULTS } from '../../src/principles/presets.ts';
import { constraintInputs } from '../../src/survey/checks.ts';
import { newSurveyState } from '../../src/survey/state.ts';
import type { SurveyConstraint } from '../../src/survey/types.ts';
import { solverAccess } from '../../src/app/access.ts';
import { DEFAULTS } from '../../src/app/defaults.ts';
import { curvedStreets } from '../../src/app/pattern.ts';
import { generateRoads } from '../../src/generators/roads/index.ts';
import { loadRuleset } from '../../src/rules/index.ts';
import { SAMPLE_SUBDIVISION_ACCESS, SAMPLE_SUBDIVISION_SITE } from '../../src/app/sample.ts';
import { readJson } from '../helpers.ts';

const STYLES: LayoutStyle[] = ['hierarchy', 'grid', 'cluster'];
const site = polygon([...SAMPLE_SUBDIVISION_SITE]), c = findPattern('curvilinear')!.curve!;
const X = Math.max(...site.outer.map((p) => p.x)), Y = Math.max(...site.outer.map((p) => p.y));
const lay = (style: LayoutStyle, noBuild: Polygon[]) => proposeStreetLayout({
  site, accessPoints: solverAccess(SAMPLE_SUBDIVISION_ACCESS, SAMPLE_SUBDIVISION_SITE),
  collector: { roadClass: 'major-local', width: 20, minRadius: c.minRadius.collector }, local: { roadClass: 'minor-local', width: 16.5, minRadius: c.minRadius.local },
  lotDepth: DEFAULTS.lotDepth, spacing: c.spacing, courtLength: c.courtLength, bulbRadius: 15.25, sway: c.sway, style, junctionSpacing: LAYOUT_DEFAULTS.junctionSpacing,
  grid: { ...LAYOUT_DEFAULTS.grid }, cluster: { ...LAYOUT_DEFAULTS.cluster }, noBuild, features: noBuild,
});
/** Right-of-way over the areas (m2). */
const over = (r: StreetLayout, areas: Polygon[]) => totalArea(intersection(union(r.centrelines.flatMap((x) => bufferLine(filletPolyline(x.points, x.corner ?? 0), (x.roadClass === 'major-local' ? 20 : 16.5) / 2))), areas));

describe('no-build land', () => {
  for (const style of STYLES) {
    it(`takes no street of the ${style} style, wherever it lies`, async () => {
      await fc.assert(fc.property(fc.double({ min: 0, max: 0.8, noNaN: true }), fc.double({ min: 0, max: 0.8, noNaN: true }), fc.double({ min: 0.08, max: 0.35, noNaN: true }), fc.double({ min: 0.08, max: 0.35, noNaN: true }), (x, y, w, h) => {
        const area = rect(x * X, y * Y, Math.min(X, (x + w) * X), Math.min(Y, (y + h) * Y));
        const r = lay(style, [area]);
        expect(over(r, [area])).toBeLessThan(0.01);
        expect(r.centrelines.length > 0 || r.notes.length > 0).toBe(true);
      }), { numRuns: 25, seed: 7 });
    }, 120_000);
    it(`that splits the site gives each part its own ${style} streets`, () => {
      const band = polygon([pt(X * 0.45, -5), pt(X * 0.52, -5), pt(X * 0.62, Y + 5), pt(X * 0.55, Y + 5)]);
      const r = lay(style, [band]), xs = r.centrelines.flatMap((s) => s.points.map((p) => p.x));
      expect(over(r, [band])).toBeLessThan(0.01);
      expect(Math.min(...xs)).toBeLessThan(X * 0.2);
      expect(Math.max(...xs)).toBeGreaterThan(X * 0.8);
      expect(new Set(r.centrelines.map((s) => s.id)).size).toBe(r.centrelines.length);
    }, 60_000);
  }
  it('says so where a part has no access point', () => {
    const r = lay('hierarchy', [rect(-5, Y * 0.75, X + 5, Y * 0.8)]);
    expect(r.notes.some((n) => n.includes('cut off by no-build land'))).toBe(true);
    expect(Math.max(...r.centrelines.flatMap((s) => s.points.map((p) => p.y)))).toBeLessThan(Y * 0.75);
  }, 60_000);
  it('is the limit-line areas of a survey, not its easements or widenings', () => {
    const at = (kind: SurveyConstraint['kind'], k: number) => ({ id: kind, kind, label: kind, confidence: 'high', defaultStatus: 'respect', source: { texts: [] }, geometry: { type: 'polygon', polygon: rect(k * 20, 0, k * 20 + 10, 10) } }) as unknown as SurveyConstraint;
    const g = constraintInputs(newSurveyState('invented', 'dxf', [at('limit-line', 0), at('easement', 1), at('road-widening', 2)]));
    expect(g.noStreets).toEqual([rect(0, 0, 10, 10)]);
    expect(g.holes.length).toBe(2);
  });
  it('takes no rounded street corner either', () => {
    // Two streets drawn right along the land, meeting at its corner. (The grid laid out here did that until 2026-12-27; it now stays a row of lots off.)
    const area = rect(X * 0.4, Y * 0.4, X * 0.6, Y * 0.62), rules = loadRuleset(readJson('rulesets/toronto-dips/local-streets.json')), half = 16.5 / 2;
    const centrelines = [{ id: 'a', points: [pt(0, Y * 0.4 - half), pt(X, Y * 0.4 - half)], roadClass: 'minor-local' }, { id: 'b', points: [pt(X * 0.4 - half, 0), pt(X * 0.4 - half, Y)], roadClass: 'minor-local' }];
    const over = (keepOut: Polygon[]) => totalArea(intersection(generateRoads({ site, centrelines, rules, exclusions: [area], keepOut }).row, [area]));
    expect(over([])).toBeGreaterThan(1);
    expect(over([area])).toBeLessThan(0.01);
  }, 60_000);
  it('stops a drawn local street at its end, says so, and leaves one that crosses, runs beside it or is of a higher class', () => {
    const rules = loadRuleset(readJson('rulesets/toronto-dips/local-streets.json')), land = [rect(0, 0, 3, Y)], box = polygon([pt(0, 0), pt(X, 0), pt(X, Y), pt(0, Y)]);
    const run = (points: ReturnType<typeof pt>[], area: Polygon[], classes = ['minor-local']) => { const r = generateRoads({ site: box, centrelines: [{ id: 's', points, roadClass: 'minor-local' }], rules, keepOut: area, stopAt: { land: area, classes } }); return { r, over: totalArea(intersection(r.row, area)) }; };
    const ends = run([pt(0, Y / 2), pt(X, Y / 2)], land);
    expect(ends.over).toBeLessThan(1e-4);
    expect(ends.r.stopped).toEqual([{ roadId: 's', at: pt(0, Y / 2), area: expect.closeTo(3 * ends.r.roads[0]!.width, 3) }]);
    expect(ends.r.notes.join(' ')).toMatch(/Needs a decision: street s is drawn to its end across land to keep clear/);
    // Every square metre is still street, block or left over.
    expect(Math.abs(totalArea([...ends.r.row, ...ends.r.blocks, ...ends.r.remnants]) - totalArea([box]))).toBeLessThan(1e-3);
    for (const x of [run([pt(0, Y / 2), pt(X, Y / 2)], [rect(X * 0.4, 0, X * 0.4 + 3, Y)]), run([pt(0, Y / 2), pt(X, Y / 2)], [rect(0, Y / 2 + 6, X, Y)]), run([pt(0, Y / 2), pt(X, Y / 2)], land, ['major-local'])]) {
      expect(x.over).toBeGreaterThan(1);
      expect(x.r.stopped).toBeUndefined();
    }
  });
  it('reaches the street proposal from the project, for a survey area and for open space the person drew', () => {
    const area = rect(X * 0.4, Y * 0.4, X * 0.6, Y * 0.6), rules = loadRuleset(readJson('rulesets/toronto-dips/local-streets.json'));
    const limit = { id: 'l', kind: 'limit-line', label: 'Top of bank', confidence: 'high', defaultStatus: 'respect', source: { texts: [] }, geometry: { type: 'polygon', polygon: area } } as unknown as SurveyConstraint;
    const doc = { boundary: [...SAMPLE_SUBDIVISION_SITE], streets: [], accessPoints: SAMPLE_SUBDIVISION_ACCESS };
    const run = (extra: object) => curvedStreets({ ...doc, ...extra } as never, findPattern('curvilinear')!, rules, ['major-local', 'minor-local']).streets;
    const covered = (streets: ReturnType<typeof run>) => totalArea(intersection(union(streets.flatMap((x) => bufferLine(filletPolyline(x.points, x.corner ?? 0), 8))), [area]));
    expect(covered(run({}))).toBeGreaterThan(100);
    for (const extra of [{ survey: newSurveyState('invented', 'dxf', [limit]) }, { openSpace: [{ id: 'o', ring: area.outer, use: 'conservation', source: 'user' }] }]) {
      const streets = run(extra);
      expect(streets.length).toBeGreaterThan(1);
      expect(covered(streets)).toBeLessThan(0.01);
    }
  }, 60_000);
});
