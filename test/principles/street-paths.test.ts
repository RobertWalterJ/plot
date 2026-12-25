/** Shared walking and cycling paths beside streets along the green route. Streets are synthetic; widths come from each municipality's own drawings. */
import { describe, expect, it } from 'vitest';
import { bufferLine, intersection, polygon, pt, totalArea, union, type Pt } from '../../src/geometry/index.ts';
import { loadCombined, roadClasses, TOWNS } from '../../src/app/rulesets.ts';
import { streetPlan, type PlanStreet, type StreetPlanQuery } from '../../src/principles/streetPlan.ts';
import { streetRules, streetSection, withPath, type StreetSection } from '../../src/principles/streetSection.ts';
import { resolveIfApplicable } from '../../src/rules/index.ts';

const DIPS = 'toronto-dips/local-streets', STANDARDS = [...new Set([DIPS, ...TOWNS.flatMap((t) => (t.streets ? [t.streets] : []))])];
const vaughan = loadCombined(['street-standards/vaughan']), W = 3, STRIP = 2;
const fitted = (s: StreetSection) => { const r = withPath(s, W, STRIP); if (!('section' in r)) throw new Error(`short by ${r.short}`); return r.section; };

describe('a path inside the right-of-way', () => {
  it('keeps the width of every street, its pavement and the other sidewalk, or says how much is missing', () => {
    let fits = 0, tight = 0;
    for (const id of STANDARDS) for (const roadClass of roadClasses([id])) {
      const rules = loadCombined([id]), row = resolveIfApplicable(rules, 'road.row.width', { roadClass })!.value, s = streetSection(rules, roadClass, row), r = withPath(s, W, STRIP), name = `${id} ${roadClass}`;
      if ('short' in r) {
        tight++;
        // With that much more right-of-way it fits.
        expect(r.short, name).toBeGreaterThan(0);
        expect('section' in withPath({ ...s, b: { ...s.b, boulevard: s.b.boulevard + r.short } }, W, STRIP), name).toBe(true);
        continue;
      }
      fits++;
      const { a, b, path, pavement } = r.section;
      expect(a.boulevard + pavement + b.boulevard, name).toBeCloseTo(row, 2);
      expect([pavement, a.walk, a.gap], name).toEqual([s.pavement, s.a.walk, s.a.gap]);
      expect(b.boulevard - path!.gap - path!.width, name).toBeGreaterThanOrEqual(STRIP - 1e-6);
      expect(a.boulevard, name).toBeGreaterThanOrEqual(Math.min(s.a.boulevard, a.gap + a.walk + STRIP) - 1e-6);
      for (const at of [b.tree, b.light, b.hydrant, b.transformer]) if (at !== null) { expect(at, name).toBeGreaterThan(path!.gap + path!.width); expect(at, name).toBeLessThan(b.boulevard); }
      for (const at of [a.tree, a.light, a.hydrant, a.transformer]) if (at !== null) expect(at, name).toBeLessThan(a.boulevard);
    }
    expect(fits).toBeGreaterThan(5);
    expect(tight).toBeGreaterThan(0);
  });
  it('goes by the street line where the sidewalk stands at the curb', () => {
    const s = streetSection(loadCombined([DIPS]), 'minor-local', 16.5);
    expect(s.b.gap).toBeGreaterThan(3);
    // 0.5 m, the path and the strip, against a boulevard of 5.3 m.
    expect(withPath(s, W, STRIP)).toEqual({ short: expect.closeTo(0.2, 6) });
  });
  it('does not move the curb a lay-by is built against', () => {
    const s = streetSection(vaughan, 'local', 17.5), r = withPath(s, W, STRIP, false);
    expect(r).toEqual({ short: expect.closeTo(0.5, 6) });
    expect(fitted(s).b.boulevard).toBeCloseTo(6, 6);
  });
});

const T: Pt[][] = [[pt(-120, 0), pt(120, 0)], [pt(0, 0), pt(0, 100)]], section = fitted(streetSection(vaughan, 'local', 17.5));
const street = (id: string, centreline: Pt[], flip = false, sec = section): PlanStreet => ({ id, roadClass: 'local', centreline, section: sec, flip });
const query = (over: Partial<StreetPlanQuery> = {}): StreetPlanQuery => ({
  streets: T.map((l, i) => street(`s${i}`, l)), row: union(T.flatMap((l) => bufferLine(l, 8.75))), bulbs: [], junctions: [{ at: pt(0, 0), ids: ['s1', 's0'] }],
  curb: () => 8, shoulder: 9, drives: [], homes: [], busy: [], quiet: [], value: streetRules(vaughan).value,
  route: [{ points: [pt(-120, 0), pt(0, 0)], street: 's0' }, { points: [pt(0, 0), pt(0, 100)], street: 's1' }], ...over,
});

describe('paths on the street plan', () => {
  it('runs unbroken round a corner, on whichever sides the two streets have it', () => {
    for (const a of [false, true]) for (const b of [false, true]) {
      const q = query({ streets: [street('s0', T[0]!, a), street('s1', T[1]!, b)] }), p = streetPlan(q), way = union([...p.paths, ...p.crossings]), name = `${a} ${b}`;
      expect(way, name).toHaveLength(1);
      expect(totalArea(way), name).toBeGreaterThan(200 * W);
      expect(totalArea(intersection(way, q.row)), name).toBeCloseTo(totalArea(way), 2);
      for (const other of [p.pavement, p.walks]) expect(totalArea(intersection(p.paths, other)), name).toBeLessThan(0.01);
      expect(p.items.some((i) => totalArea(intersection([polygon([pt(i.at.x - 0.1, i.at.y - 0.1), pt(i.at.x + 0.1, i.at.y - 0.1), pt(i.at.x + 0.1, i.at.y + 0.1), pt(i.at.x - 0.1, i.at.y + 0.1)])], p.paths)) > 0.001), name).toBe(false);
    }
  });
  it('takes the place of the sidewalk only as far as the route goes', () => {
    const q = query(), beyond = [polygon([pt(20, -9), pt(110, -9), pt(110, 9), pt(20, 9)])], p = streetPlan(q);
    expect(totalArea(intersection(p.paths, beyond))).toBeLessThan(0.01);
    expect(totalArea(intersection(p.walks, beyond))).toBeCloseTo(90 * 1.5, 0);
  });
  it('goes on the side with fewer driveways, and the person can move it', () => {
    const drive = (x: number) => polygon([pt(x, 8.75), pt(x + 3, 8.75), pt(x + 3, 15), pt(x, 15)]), line = [pt(-120, 0), pt(120, 0)];
    const one = (flip: boolean) => streetPlan(query({ streets: [street('s0', line, flip)], row: bufferLine(line, 8.75), junctions: [], drives: [drive(-60), drive(-40), drive(30)], route: [{ points: line, street: 's0' }] }));
    const north = [polygon([pt(-120, 0), pt(120, 0), pt(120, 9), pt(-120, 9)])];
    expect(totalArea(intersection(one(false).paths, north))).toBeLessThan(0.01);
    expect(totalArea(intersection(one(true).paths, north))).toBeGreaterThan(600);
  });
  it('crosses the street to reach a park or walkway on the other side', () => {
    const line = [pt(-120, 0), pt(120, 0)], at = (y: number) => streetPlan(query({ streets: [street('s0', line)], row: bufferLine(line, 8.75), junctions: [], route: [{ points: [pt(-120, 0), pt(0, 0)], street: 's0' }, { points: [pt(0, 0), pt(0, y)] }] }));
    const [up, down] = [at(30), at(-30)];
    expect([up.crossings.length, down.crossings.length].sort()).toEqual([0, 1]);
    for (const p of [up, down]) expect(union([...p.paths, ...p.crossings])).toHaveLength(1);
  });
  it('draws nothing where the street has no room for it', () => {
    const p = streetPlan(query({ streets: T.map((l, i) => street(`s${i}`, l, false, streetSection(vaughan, 'local', 17.5))) }));
    expect([p.paths, p.crossings]).toEqual([[], []]);
  });
});
