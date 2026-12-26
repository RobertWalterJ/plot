/** What land taken from maps brings that drawn test sites do not (SPEC 6.4): ragged natural edges, slivers, deep land no road faces. Invented sites. */
import { describe, expect, it } from 'vitest';
import { bufferLine, intersection, lineLength, polygon, pt, rect, totalArea, type Pt } from '../../src/geometry/index.ts';
import { gridBearing, proposeStreetLayout, type LayoutStyle, type StreetLayoutInput } from '../../src/principles/hierarchy.ts';
import { distToLine } from '../../src/principles/curvilinear.ts';
import { DEFAULTS } from '../../src/app/defaults.ts';
import { findPattern, LAYOUT_DEFAULTS } from '../../src/principles/presets.ts';
import { freshDoc } from '../../src/app/docmodel.ts';
import { homesPerHa, neighbourhoodNeeds, planArea } from '../../src/app/neighbourhood.ts';
import { loadCombined, PRESETS } from '../../src/app/rulesets.ts';

const c = findPattern('curvilinear')!.curve!;
const at = (x: number, y: number, id: string) => ({ id, at: pt(x, y), externalClass: 'local', movement: 'full' as const });
const base = (site: Pt[], style: LayoutStyle, access: ReturnType<typeof at>[], more: Partial<StreetLayoutInput> = {}): StreetLayoutInput => ({
  site: polygon(site), accessPoints: access, collector: { roadClass: 'collector', width: 26, minRadius: c.minRadius.collector }, local: { roadClass: 'local', width: 20, minRadius: c.minRadius.local },
  lotDepth: DEFAULTS.lotDepth, spacing: c.spacing, courtLength: c.courtLength, bulbRadius: 0, sway: c.sway, style, junctionSpacing: LAYOUT_DEFAULTS.junctionSpacing, grid: { ...LAYOUT_DEFAULTS.grid }, cluster: { ...LAYOUT_DEFAULTS.cluster }, ...more,
});

describe('land from the map', () => {
  it('stands a grid parallel to the property line, wherever the ways in are', () => {
    const turn = (p: Pt) => pt(p.x * Math.cos(0.1234) - p.y * Math.sin(0.1234), p.x * Math.sin(0.1234) + p.y * Math.cos(0.1234));
    const site = [pt(0, 0), pt(900, 0), pt(900, 500), pt(0, 500)].map(turn);
    expect(gridBearing(polygon(site), LAYOUT_DEFAULTS.grid, [at(0, 60, '1'), at(900, 400, '2')])).toBeCloseTo(0.1234, 9);
  });
  it('stands a grid along the line between the ways in where the property lines run different ways', () => {
    const site = polygon([pt(0, 40), pt(160, 0), pt(340, 20), pt(460, 90), pt(440, 260), pt(300, 180), pt(140, 200), pt(20, 260)]);
    expect(gridBearing(site, LAYOUT_DEFAULTS.grid, [at(10, 150, '1'), at(450, 180, '2')])).toBeCloseTo(Math.atan2(30, 440), 9);
  });
  for (const style of ['hierarchy', 'grid'] as const) it(`draws no street in a sliver between natural land and the property line (${style})`, () => {
    // Land mapped 4 m short of the west and south lines.
    const creek = polygon([pt(4, 4), pt(596, 4), pt(596, 70), pt(500, 58), pt(400, 90), pt(330, 61), pt(200, 85), pt(60, 66), pt(4, 140)]);
    const r = proposeStreetLayout(base([pt(0, 0), pt(600, 0), pt(600, 500), pt(0, 500)], style, [at(0, 350, '1'), at(600, 300, '2'), at(0, 60, '3')], { noBuild: [creek] }));
    expect(r.centrelines.length).toBeGreaterThan(3);
    for (const s of r.centrelines) expect(s.points.some((p, i) => i > 0 && distToLine(pt((p.x + s.points[i - 1]!.x) / 2, (p.y + s.points[i - 1]!.y) / 2), [pt(0, 0), pt(0, 500)]) < 5 && lineLength([s.points[i - 1]!, p]) > 20)).toBe(false);
    expect(totalArea(intersection(r.centrelines.flatMap((s) => bufferLine(s.points, 10)), [creek]))).toBeLessThan(0.01);
    expect(r.notes.join(' ')).toContain('on no-build land');
  }, 60_000);
  it('takes a through street into deep land no road faces', () => {
    // Ways in only across the top: 600 m of land lies behind them.
    const r = proposeStreetLayout(base([pt(0, 0), pt(560, 0), pt(560, 900), pt(0, 900)], 'hierarchy', [at(0, 760, '1'), at(560, 760, '2')]));
    const lines = r.centrelines.map((s) => s.points);
    expect(lines.flat().some((p) => p.y < 200)).toBe(true);
    // Nowhere is farther from a street than the rows and courts beside it reach.
    let far = 0;
    for (let x = 20; x < 560; x += 40) for (let y = 20; y < 900; y += 40) if (lines.every((l) => distToLine(pt(x, y), l) > 180)) far++;
    expect(far).toBe(0);
  }, 90_000);
});

describe('what a neighbourhood needs', () => {
  const big = [pt(0, 0), pt(700, 0), pt(700, 700), pt(0, 700)];
  it('counts homes under every zoning by-law held, each kind of house in its own zone', () => {
    for (const { id } of PRESETS.filter((p) => p.kind === 'zoning')) {
      const rules = loadCombined([id]);
      if (rules.rules.has('lot.frontage.min')) expect(homesPerHa({ ...freshDoc(), boundary: big }, rules), id).toBeGreaterThan(5);
    }
  });
  it('leaves natural land that is kept out of the land it plans', () => {
    const doc = { ...freshDoc(), boundary: big, openSpace: [{ id: 'o', ring: rect(0, 0, 700, 100).outer, use: 'conservation' as const, source: 'user' as const }] };
    expect(planArea(doc)).toBeCloseTo(420_000, 3);
    const rules = loadCombined([doc.zoningId]);
    expect(neighbourhoodNeeds(doc, rules).homes / neighbourhoodNeeds({ ...doc, openSpace: [] }, rules).homes).toBeCloseTo(6 / 7, 2);
  });
});
