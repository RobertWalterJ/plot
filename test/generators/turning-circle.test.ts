/** Turning circles as Toronto draws them (DIPS-5): the circle, and the arc each side where the street line widens into it. */
import { describe, expect, it } from 'vitest';
import { difference, polygonArea, pt, totalArea, type Pt } from '../../src/geometry/index.ts';
import { generateRoads } from '../../src/generators/roads/index.ts';
import { generateLots, type Typology } from '../../src/generators/lots/index.ts';
import { designDefault } from '../../src/generators/lots/designDefaults.ts';
import { combineRulesets, loadRuleset } from '../../src/rules/index.ts';
import { readJson } from '../helpers.ts';

const rules = loadRuleset(readJson('rulesets/toronto-dips/local-streets.json'));
const box = (x0: number, y0: number, x1: number, y1: number): Pt[] => [pt(x0, y0), pt(x1, y0), pt(x1, y1), pt(x0, y1)];
const court = { id: 'C', points: [pt(100, 10), pt(100, 150)], roadClass: 'minor-local', culDeSac: true };
const main = { id: 'M', points: [pt(0, 10), pt(200, 10)], roadClass: 'minor-local' };

describe('turning circle (DIPS-5)', () => {
  const site = { outer: box(0, 0, 200, 220), holes: [] as Pt[][] };
  const r = generateRoads({ site, rules, centrelines: [main, court] });
  const bulb = r.bulbs[0]!, R = bulb.streetLineRadius, a = r.roads.find((s) => s.id === 'C')!.width / 2;
  const s = 5; // the drawing's 5.0 m minimum radius at the street line
  // The arc's centre is s outside the stem and s outside the circle; it touches each on the line to its centre.
  const F = pt(a + s, -Math.sqrt((R + s) ** 2 - (a + s) ** 2));
  const ring = r.blocks.flatMap((b) => [b.outer, ...b.holes]).flat().map((p) => pt(p.x - bulb.centre.x, p.y - bulb.centre.y));

  it('widens from the stem to the circle on an arc of the drawing\'s radius that touches both', () => {
    for (const side of [1, -1]) {
      // Between the two points it touches, the street line keeps to the arc.
      const arc = ring.filter((p) => { const x = p.x * side; return x > a + 1e-3 && x < (R * F.x) / (R + s) - 1e-3 && p.y > F.y + 1e-3 && p.y < (R * F.y) / (R + s) - 1e-3; });
      expect(arc.length).toBeGreaterThan(2);
      for (const p of arc) expect(Math.abs(Math.hypot(p.x * side - F.x, p.y - F.y) - s)).toBeLessThan(0.05);
    }
  });

  it('keeps to the circle beyond it, and tiles the site', () => {
    const round = ring.filter((p) => Math.abs(p.x) < 30 && p.y > (R * F.y) / (R + s) + 0.1 && p.y < 30);
    expect(round.length).toBeGreaterThan(20);
    for (const p of round) expect(Math.abs(Math.hypot(p.x, p.y) - R)).toBeLessThan(0.05);
    expect(totalArea([...r.row, ...r.blocks, ...r.remnants])).toBeCloseTo(polygonArea(site), 4);
    expect(totalArea(difference(r.row, [site]))).toBeLessThan(1e-6);
    expect(r.violations).toEqual([]);
  });

  it('reports a circle that runs into land cut out of the site', () => {
    const holed = { outer: site.outer, holes: [box(80, 140, 95, 160).reverse()] };
    const v = generateRoads({ site: holed, rules, centrelines: [main, court] }).violations.map((x) => x.ruleId);
    expect(v).toContain('road.culdesac.radius.streetline');
  });

  it('uses the temporary radius where the street will run on later', () => {
    const t = generateRoads({ site, rules, centrelines: [main, { id: 'F', points: [pt(100, 10), pt(100, 220)], roadClass: 'minor-local', futureConnection: true }] });
    expect(t.bulbs.map((b) => [b.temporary, b.streetLineRadius, b.curbRadius])).toEqual([[true, 15, 12.5]]);
    expect(R).toBe(15.25);
  });
});

describe('homes round a turning circle (OPEN_QUESTIONS Y38)', () => {
  const both = combineRulesets(loadRuleset(readJson('rulesets/toronto-569-2013/residential-zones.json')), rules);
  const site = { outer: box(0, 0, 420, 220), holes: [] as Pt[][] };
  const roads = generateRoads({ site, rules, centrelines: [{ ...main, points: [pt(0, 10), pt(420, 10)] }, court] });
  const bulb = roads.bulbs[0]!;
  const town: Typology = { id: 'town', kind: 'townhouse', zone: 'RT', share: 30, unitsPerRow: { min: 3, max: 6 } };
  const others: Typology[] = [{ id: 'detached', kind: 'detached', zone: 'RD', share: 40 }, { id: 'semi', kind: 'semi-detached', zone: 'RS', share: 30 }];
  const cut = (typologies: Typology[]) => generateLots({ blocks: roads.blocks, row: roads.row, typologies, mixBasis: 'units', rules: both, mode: 'as-of-right', maxLotDepth: 45, lotDepth: 32 });
  const onCircle = (r: ReturnType<typeof cut>) => r.lots.filter((l) => l.polygon.outer.filter((p) => Math.abs(Math.hypot(p.x - bulb.centre.x, p.y - bulb.centre.y) - bulb.streetLineRadius) < 0.05).length >= 2);
  const mixed = cut([...others, town]);

  it('are detached or in pairs, never a townhouse row, while rows still stand on the straight', () => {
    expect(onCircle(mixed).length).toBeGreaterThan(5);
    expect(onCircle(mixed).filter((l) => l.kind === 'townhouse')).toEqual([]);
    expect(mixed.lots.filter((l) => l.kind === 'townhouse').length).toBeGreaterThanOrEqual(3);
  });

  it('share walls within the design limit of parallel in every row', () => {
    for (const l of mixed.lots.filter((x) => x.kind === 'townhouse')) {
      const walls = l.lines.filter((x) => x.role === 'interiorSide' && !x.open).map((x) => Math.atan2(x.b.y - x.a.y, x.b.x - x.a.x));
      for (const u of walls) for (const v of walls) expect((Math.abs(Math.sin(u - v)) * 180) / Math.PI).toBeLessThanOrEqual(designDefault('design.lot.sharedWallTurn') + 0.05);
    }
  });

  it('leave no gap or overlap between the lots and the land left over', () => {
    const all = [...mixed.lots.map((l) => l.polygon), ...mixed.remnants.map((x) => x.polygon)];
    expect(Math.abs(totalArea(all) - totalArea(roads.blocks))).toBeLessThan(1e-3);
    expect(totalArea(difference(roads.blocks, all))).toBeLessThan(1e-3);
  });

  it('still go round it where townhouses are all that is asked for', () => {
    expect(onCircle(cut([{ ...town, share: 100 }])).length).toBeGreaterThan(5);
  }, 60000);
});
