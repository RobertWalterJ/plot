/** Turning circles as Toronto draws them (DIPS-5): the circle, and the arc each side where the street line widens into it. */
import { describe, expect, it } from 'vitest';
import { difference, polygonArea, pt, totalArea, type Pt } from '../../src/geometry/index.ts';
import { generateRoads } from '../../src/generators/roads/index.ts';
import { loadRuleset } from '../../src/rules/index.ts';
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
