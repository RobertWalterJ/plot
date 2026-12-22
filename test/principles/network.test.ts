/** The street networks Plot proposes, checked by the network report: junctions line up or sit apart, and nothing is drawn twice. */
import { describe, expect, it } from 'vitest';
import { difference, polygonArea, pt, totalArea, type Pt } from '../../src/geometry/index.ts';
import { generateRoads } from '../../src/generators/roads/index.ts';
import { checkNetwork } from '../../src/generators/roads/networkCheck.ts';
import { LINED_UP, SEARCH } from '../../src/principles/curvilinear.ts';
import { SAMPLE_SUBDIVISION_ACCESS, SAMPLE_SUBDIVISION_SITE, SAMPLE_SUBURB_ACCESS, SAMPLE_SUBURB_SITE } from '../../src/app/sample.ts';
import type { SiteAccess } from '../../src/app/access.ts';
import { layoutStreets } from '../fabricChecks.ts';
import { fixtureAccess, readJson } from '../helpers.ts';
import { loadRuleset } from '../../src/rules/index.ts';

const fixture = (f: string): [Pt[], readonly SiteAccess[]] => [(readJson(f) as { site: number[][] }).site.map(([x, y]) => pt(x!, y!)), fixtureAccess(f)];
const SITES: [string, Pt[], readonly SiteAccess[]][] = [
  ['Sample suburb', [...SAMPLE_SUBURB_SITE], SAMPLE_SUBURB_ACCESS],
  ['10 ha site', [...SAMPLE_SUBDIVISION_SITE], SAMPLE_SUBDIVISION_ACCESS],
  ['L-shaped site', ...fixture('fixtures/curvilinear-l-site.json')],
  ['narrow site', ...fixture('fixtures/curvilinear-narrow-site.json')],
];

describe('proposed street networks', () => {
  for (const [name, site, access] of SITES) for (const style of ['hierarchy', 'grid'] as const) it(`${name}, ${style}`, () => {
    const { doc, roads } = layoutStreets(site, 'propose', 'curvilinear', style, access);
    const net = checkNetwork(roads.roads, doc.accessPoints.map((a) => a.at));
    // No street lies along another, and no two rights-of-way at a junction miss each other by less than a street.
    expect(net.nodes.filter((n) => n.angle !== null && n.angle < 1)).toEqual([]);
    expect(net.gaps.filter((g) => g.opposite && g.distance > LINED_UP && g.overlapping)).toEqual([]);
    if (style !== 'hierarchy') return;
    // Junctions across a street line up or keep the design spacing, and no street leaves another too far off square.
    const spacing = doc.principles.layout.junctionSpacing;
    expect(net.gaps.filter((g) => g.opposite && g.distance > LINED_UP && g.distance < spacing).map((g) => g.distance)).toEqual([]);
    for (const n of net.nodes) if (n.angle !== null) expect(n.angle).toBeGreaterThan(90 - (SEARCH.maxTurn * 180) / Math.PI - 1);
  });
});

describe('side streets across from each other', () => {
  it('are each cut back to the street between them, so the crossing has no notch', () => {
    const rules = loadRuleset(readJson('rulesets/toronto-dips/local-streets.json'));
    const site = { outer: [pt(0, 0), pt(300, 0), pt(300, 300), pt(0, 300)], holes: [] };
    // Slightly off square, as the proposer draws them where the collector swings. The order of the streets must not matter.
    const through = { id: 't', points: [pt(0, 150), pt(300, 150)], roadClass: 'minor-local' };
    const up = { id: 'u', points: [pt(150, 150), pt(170, 300)], roadClass: 'minor-local' }, down = { id: 'd', points: [pt(150, 150), pt(130, 0)], roadClass: 'minor-local' };
    const crossing = generateRoads({ site, rules, centrelines: [through, { id: 'x', points: [pt(130, 0), pt(170, 300)], roadClass: 'minor-local' }] });
    for (const lines of [[through, up, down], [up, down, through], [down, through, up]]) {
      const r = generateRoads({ site, rules, centrelines: lines });
      expect(totalArea(difference(crossing.row, r.row))).toBeLessThan(1e-3);
      expect(totalArea(difference(r.row, crossing.row))).toBeLessThan(1e-3);
    }
  });
});

describe('streets that meet end to end', () => {
  const site = { outer: [pt(0, 0), pt(300, 0), pt(300, 300), pt(0, 300)], holes: [] };
  const rules = loadRuleset(readJson('rulesets/toronto-dips/local-streets.json'));
  const at = (a: Pt[], b: Pt[]) => generateRoads({ site, rules, centrelines: [{ id: 'a', points: a, roadClass: 'minor-local' }, { id: 'b', points: b, roadClass: 'minor-local' }] });
  it('leave no gap in the right-of-way, straight or at a corner, and still tile the site', () => {
    for (const end of [pt(300, 150), pt(150, 300)]) {
      const r = at([pt(0, 150), pt(150, 150)], [pt(150, 150), end]);
      const one = generateRoads({ site, rules, centrelines: [{ id: 'a', points: [pt(0, 150), pt(150, 150), end], roadClass: 'minor-local' }] });
      expect(r.row).toHaveLength(1);
      // The same land as one street drawn through, but for the curb return on the inside of a corner.
      expect(totalArea(difference(one.row, r.row))).toBeLessThan(1e-3);
      expect(totalArea(difference(r.row, one.row))).toBeLessThan(r.cornerRadius! ** 2);
      expect(totalArea(r.row) + totalArea(r.blocks) + totalArea(r.remnants)).toBeCloseTo(polygonArea(site), 5);
    }
  });
});
