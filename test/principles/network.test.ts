/** The street networks Plot proposes, checked by the network report: junctions line up or sit apart, and nothing is drawn twice. */
import { describe, expect, it } from 'vitest';
import { difference, polygonArea, pt, totalArea, type Pt } from '../../src/geometry/index.ts';
import { generateRoads } from '../../src/generators/roads/index.ts';
import { checkNetwork } from '../../src/generators/roads/networkCheck.ts';
import { LINED_UP, SEARCH } from '../../src/principles/curvilinear.ts';
import { SAMPLE_SUBDIVISION_ACCESS, SAMPLE_SUBDIVISION_SITE, SAMPLE_SUBURB_ACCESS, SAMPLE_SUBURB_SITE } from '../../src/app/sample.ts';
import { findPattern } from '../../src/principles/presets.ts';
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
  }, 60000);
});

describe('four-way crossings', () => {
  const at = (id: string, x: number, y: number): SiteAccess => ({ id, at: pt(x, y), externalClass: 'collector', movement: 'full' });
  const fourWays = (site: Pt[], access: SiteAccess[]) => {
    const { doc, roads } = layoutStreets(site, 'propose', 'curvilinear', 'hierarchy', access);
    return checkNetwork(roads.roads, doc.accessPoints.map((a) => a.at)).nodes.filter((n) => n.legs > 3);
  };
  it('are left out where T junctions reach the land as well, and kept where main streets cross or land would be left', () => {
    const box = [pt(0, 0), pt(400, 0), pt(400, 300), pt(0, 300)];
    expect(fourWays(box, [at('w', 0, 150), at('e', 400, 150), at('s', 200, 0)])).toEqual([]);
    // One entrance on each side: the two main streets cross in the middle.
    expect(fourWays(box, [at('w', 0, 150), at('e', 400, 150), at('s', 200, 0), at('n', 200, 300)]).some((n) => Math.hypot(n.at.x - 200, n.at.y - 150) < 1)).toBe(true);
  }, 60000);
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

describe('main streets follow the access points', () => {
  // A 400 by 300 m site with its access points in different places (SPEC 4.4).
  const box = [pt(0, 0), pt(400, 0), pt(400, 300), pt(0, 300)];
  const p = (id: string, x: number, y: number, externalClass = 'local'): SiteAccess => ({ id, at: pt(x, y), externalClass, movement: 'full' });
  const W = p('w', 0, 150), E = p('e', 400, 150), S = p('s', 200, 0), N = p('n', 200, 300);
  const SETS: [string, SiteAccess[]][] = [
    ['west and east', [W, E]], ['south and north', [S, N]], ['west and south', [W, S]], ['two on the south side', [p('a', 100, 0), p('b', 300, 0)]],
    ['south only', [S]], ['west, east and south', [W, E, S]], ['all four sides', [W, E, S, N]], ['west low, east high', [p('l', 0, 60), p('h', 400, 240)]],
  ];
  for (const [name, access] of SETS) it(name, () => {
    const { doc, roads } = layoutStreets(box, 'propose', 'curvilinear', 'hierarchy', access);
    const net = checkNetwork(roads.roads, access.map((a) => a.at));
    const max = (90 * SEARCH.maxTurn) / (Math.PI / 2);
    for (const a of access) {
      // One street reaches each point, it is not a court, and it comes in square to the boundary.
      const here = doc.streets.filter((s) => [s.points[0]!, s.points[s.points.length - 1]!].some((q) => Math.hypot(q.x - a.at.x, q.y - a.at.y) < 0.01));
      expect(here).toHaveLength(1);
      expect(here[0]!.culDeSac ?? false).toBe(false);
      const line = roads.roads.find((r) => r.id === here[0]!.id)!.centreline;
      const first = Math.hypot(line[0]!.x - a.at.x, line[0]!.y - a.at.y) < 0.01, u = first ? line[0]! : line[line.length - 1]!, v = first ? line[1]! : line[line.length - 2]!;
      const along = a.at.x === 0 || a.at.x === 400 ? Math.abs(v.x - u.x) : Math.abs(v.y - u.y);
      expect(along / Math.hypot(v.x - u.x, v.y - u.y)).toBeGreaterThan(Math.cos((max * Math.PI) / 180) - 1e-6);
    }
    for (const n of net.nodes) if (n.angle !== null) expect(n.angle).toBeGreaterThan(90 - max - 1);
    // No home is further than two courts back to back from a place with a second way out.
    if (access.length > 1) for (const d of net.deadEnds) expect(d.length ?? Infinity).toBeLessThan(2 * findPattern('curvilinear')!.curve!.courtLength + 1);
  }, 60000);
  it('the main street joins the two busier roads', () => {
    const access = [W, p('e', 400, 150, 'arterial'), p('s', 200, 0, 'arterial')];
    const { doc } = layoutStreets(box, 'propose', 'curvilinear', 'hierarchy', access);
    const ends = [doc.streets[0]!.points[0]!, doc.streets[0]!.points[doc.streets[0]!.points.length - 1]!];
    for (const a of access.slice(1)) expect(ends.some((q) => Math.hypot(q.x - a.at.x, q.y - a.at.y) < 0.01)).toBe(true);
  }, 60000);
});
