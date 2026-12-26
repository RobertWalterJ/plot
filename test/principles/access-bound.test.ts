/**
 * Phase 7c: the street network bound to the user's access points (SPEC 4.4). A generated street meets the site
 * boundary only at a confirmed access point; every entry point is routed to; a right-in, right-out point is never
 * the only access; a future connection ends at the boundary with a temporary turning area. Every layout style.
 * Sites: random four-sided sites, the Sample suburb and the 10 ha parcel (src/app/sample.ts), all synthetic, with
 * invented access points.
 */
import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import { intersection, lineLength, polygon, polygonArea, pt, totalArea, type Polygon, type Pt } from '../../src/geometry/index.ts';
import { generateRoads } from '../../src/generators/roads/index.ts';
import { loadRuleset } from '../../src/rules/index.ts';
import type { AccessPoint } from '../../src/principles/curvilinear.ts';
import { proposeCurvilinear } from '../../src/principles/curvilinear.ts';
import { proposeStreetLayout, type LayoutStyle, type StreetLayoutInput } from '../../src/principles/hierarchy.ts';
import { networkPieces, NO_ACCESS_NOTE, NO_FULL_ACCESS_NOTE, shapeOf, strayEnds } from '../../src/principles/boundary.ts';
import { findPattern, LAYOUT_DEFAULTS } from '../../src/principles/presets.ts';
import { DEFAULTS } from '../../src/app/defaults.ts';
import { SAMPLE_SUBDIVISION_ACCESS, SAMPLE_SUBDIVISION_SITE, SAMPLE_SUBURB_ACCESS, SAMPLE_SUBURB_SITE } from '../../src/app/sample.ts';
import { solverAccess } from '../../src/app/access.ts';
import { readJson } from '../helpers.ts';

const dips = loadRuleset(readJson('rulesets/toronto-dips/local-streets.json'));
const c = findPattern('curvilinear')!.curve!;
const L = LAYOUT_DEFAULTS;
const STYLES: LayoutStyle[] = ['hierarchy', 'grid', 'cluster'];

function inputFor(site: Polygon, style: LayoutStyle, accessPoints: AccessPoint[], extra: Partial<StreetLayoutInput> = {}): StreetLayoutInput {
  return {
    site, accessPoints,
    collector: { roadClass: 'major-local', width: 20, minRadius: c.minRadius.collector },
    local: { roadClass: 'minor-local', width: 16.5, minRadius: c.minRadius.local },
    lotDepth: DEFAULTS.lotDepth, spacing: c.spacing, courtLength: c.courtLength, bulbRadius: 15.25, sway: c.sway,
    style, junctionSpacing: L.junctionSpacing, grid: { ...L.grid }, cluster: { ...L.cluster },
    ...extra,
  };
}

const suburb = polygon([...SAMPLE_SUBURB_SITE]);
const tenHa = polygon([...SAMPLE_SUBDIVISION_SITE]);
const suburbAccess = solverAccess(SAMPLE_SUBURB_ACCESS, SAMPLE_SUBURB_SITE);
const tenHaAccess = solverAccess(SAMPLE_SUBDIVISION_ACCESS, SAMPLE_SUBDIVISION_SITE);
const ends = (x: { points: Pt[] }) => [x.points[0]!, x.points[x.points.length - 1]!];
const near = (a: Pt, b: Pt, tol = 1) => Math.hypot(a.x - b.x, a.y - b.y) < tol;
/** An entry point is connected when a street ends on it. */
const connected = (cs: { points: Pt[] }[], a: AccessPoint) => cs.some((x) => ends(x).some((e) => near(e, a.at)));

describe('no confirmed access point, no streets (SPEC 4.4)', () => {
  for (const style of STYLES) {
    it(`${style}: proposes nothing and asks for an access point`, () => {
      const r = proposeStreetLayout(inputFor(tenHa, style, []));
      expect(r.centrelines).toEqual([]);
      expect(r.notes).toEqual([NO_ACCESS_NOTE]);
    });
  }

  it('the curvilinear proposer does the same', () => {
    const r = proposeCurvilinear({ ...inputFor(tenHa, 'hierarchy', []) });
    expect(r.centrelines).toEqual([]);
    expect(r.notes).toEqual([NO_ACCESS_NOTE]);
  });

  it('a future connection is never the only access', () => {
    const r = proposeStreetLayout(inputFor(tenHa, 'hierarchy', [{ at: pt(0, 125), externalClass: 'major-local', movement: 'future-connection' }]));
    expect(r.centrelines).toEqual([]);
    expect(r.notes).toEqual([NO_FULL_ACCESS_NOTE]);
  });

  it('a right-in, right-out only site still gets a network, bound to that point (the app flags it, SPEC 4.4)', () => {
    const riro: AccessPoint = { at: pt(0, 125), externalClass: 'major-local', movement: 'right-in-right-out' };
    for (const style of STYLES) {
      const r = proposeStreetLayout(inputFor(tenHa, style, [riro]));
      expect(r.centrelines.length, style).toBeGreaterThan(0);
      expect(r.notes, style).not.toContain(NO_FULL_ACCESS_NOTE);
      expect(strayEnds(r.centrelines, tenHa, [riro]), style).toEqual([]);
      expect(connected(r.centrelines, riro), style).toBe(true);
    }
    // With a full-movement point as well, the right-in, right-out point is not the only access and no flag applies.
    const both = proposeStreetLayout(inputFor(tenHa, 'hierarchy', [riro, ...tenHaAccess.filter((a) => a.movement === 'full')]));
    expect(both.centrelines.length).toBeGreaterThan(0);
  }, 60_000);
});

describe('streets meet the boundary only at confirmed access points (SPEC 4.4)', () => {
  for (const [name, site, access] of [['Sample suburb', suburb, suburbAccess], ['10 ha site', tenHa, tenHaAccess]] as const) {
    for (const style of STYLES) {
      it(`${name}, ${style}: no stray ends, both access points connected, one network`, () => {
        const r = proposeStreetLayout(inputFor(site, style, [...access]));
        expect(r.centrelines.length).toBeGreaterThan(1);
        expect(strayEnds(r.centrelines, site, access)).toEqual([]);
        for (const a of access) expect(connected(r.centrelines, a)).toBe(true);
        expect(networkPieces(r.centrelines)).toBe(1);
      });
    }
  }

  it('one full-movement point: the through street ends in a court inside the site', () => {
    const one = [tenHaAccess[0]!];
    const r = proposeStreetLayout(inputFor(tenHa, 'hierarchy', one));
    expect(strayEnds(r.centrelines, tenHa, one)).toEqual([]);
    const spine = r.centrelines[0]!;
    expect(near(spine.points[0]!, one[0]!.at)).toBe(true);
    expect(spine.culDeSac).toBe(true);
    const roads = generateRoads({ site: tenHa, centrelines: r.centrelines, rules: dips });
    expect(roads.bulbs.some((b) => b.roadId === spine.id && !b.temporary)).toBe(true);
  });

  it('routes to every entry point: a third full point and a right-in, right-out point each get a street', () => {
    const extra: AccessPoint[] = [
      { id: 'n', at: pt(200, 250), externalClass: 'major-local', movement: 'full' },
      { id: 'r', at: pt(300, 0), externalClass: 'major-local', movement: 'right-in-right-out' },
    ];
    const all = [...tenHaAccess, ...extra];
    for (const style of STYLES) {
      const r = proposeStreetLayout(inputFor(tenHa, style, all));
      expect(strayEnds(r.centrelines, tenHa, all), style).toEqual([]);
      for (const a of all) expect(connected(r.centrelines, a), `${style} ${a.id}`).toBe(true);
      expect(networkPieces(r.centrelines), style).toBe(1);
    }
  });

  it('keeps junctions out of the throat where an access point sets a spacing, and says when the points are too close', () => {
    const spaced = tenHaAccess.map((a) => ({ ...a, minSpacing: 90 }));
    const r = proposeStreetLayout(inputFor(tenHa, 'hierarchy', spaced));
    for (const a of spaced) {
      const own = r.centrelines.find((x) => ends(x).some((e) => near(e, a.at)))!;
      const s = shapeOf(own);
      const fromStart = near(s[0]!, a.at);
      for (const o of r.centrelines) {
        if (o === own) continue;
        for (const e of ends(o)) {
          // Distance along the access street from the access point to where the other street joins it.
          let best = { d: Infinity, at: 0 }, run = 0;
          for (let i = 0; i + 1 < s.length; i++) {
            const p = s[i]!, q = s[i + 1]!, l = Math.hypot(q.x - p.x, q.y - p.y);
            const t = l > 0 ? Math.max(0, Math.min(1, ((e.x - p.x) * (q.x - p.x) + (e.y - p.y) * (q.y - p.y)) / (l * l))) : 0;
            const d = Math.hypot(p.x + t * (q.x - p.x) - e.x, p.y + t * (q.y - p.y) - e.y);
            if (d < best.d) best = { d, at: run + t * l };
            run += l;
          }
          if (best.d > 2) continue;
          const station = fromStart ? best.at : lineLength(s) - best.at;
          expect(station).toBeGreaterThanOrEqual(90 - 1e-6);
        }
      }
    }
    const close = proposeStreetLayout(inputFor(tenHa, 'hierarchy', [{ ...tenHaAccess[0]!, minSpacing: 60 }, { id: 'b', at: pt(0, 160), externalClass: 'major-local', movement: 'full' }]));
    expect(close.notes.some((n) => /apart, under the 60 m spacing set/.test(n))).toBe(true);
  });
});

describe('future connections (SPEC 4.4)', () => {
  const future: AccessPoint = { id: 'f', at: pt(200, 0), externalClass: 'major-local', movement: 'future-connection' };
  for (const style of STYLES) {
    it(`${style}: a stub ends at the boundary there, with a temporary turning area inside the site`, () => {
      const all = [...tenHaAccess, future];
      const r = proposeStreetLayout(inputFor(tenHa, style, all));
      const stubs = r.centrelines.filter((x) => x.futureConnection);
      expect(stubs).toHaveLength(1);
      expect(ends(stubs[0]!).some((e) => near(e, future.at))).toBe(true);
      expect(strayEnds(r.centrelines, tenHa, all)).toEqual([]);
      const roads = generateRoads({ site: tenHa, centrelines: r.centrelines, rules: dips });
      const temp = roads.bulbs.filter((b) => b.temporary);
      expect(temp).toHaveLength(1);
      expect(temp[0]!.roadId).toBe(stubs[0]!.id);
      // The turning area lies inside the site, against the boundary at the stub.
      expect(Math.hypot(temp[0]!.centre.x - future.at.x, temp[0]!.centre.y - future.at.y)).toBeCloseTo(temp[0]!.streetLineRadius, 2);
    });
  }

  it('is never added on its own', () => {
    for (const style of STYLES) expect(proposeStreetLayout(inputFor(tenHa, style, [...tenHaAccess])).centrelines.some((x) => x.futureConnection)).toBe(false);
  });
});

describe('every style, random sites and access points (property)', () => {
  it('street ends on the boundary are at confirmed points, every entry is connected, and the site still tiles', async () => {
    const corner = fc.tuple(fc.integer({ min: -30, max: 30 }), fc.integer({ min: -30, max: 30 }));
    // One to three access points on different edges, the first full movement; the rest any movement.
    const point = fc.record({ edge: fc.integer({ min: 0, max: 3 }), t: fc.double({ min: 0.25, max: 0.75, noNaN: true }), movement: fc.constantFrom<AccessPoint['movement']>('full', 'right-in-right-out', 'future-connection') });
    await fc.assert(fc.property(fc.tuple(corner, corner, corner, corner), fc.array(point, { minLength: 1, maxLength: 3 }), fc.constantFrom<LayoutStyle>(...STYLES), (k, pts, style) => {
      const ring = [pt(k[0][0], k[0][1]), pt(300 + k[1][0], k[1][1]), pt(300 + k[2][0], 220 + k[2][1]), pt(k[3][0], 220 + k[3][1])];
      const site = polygon(ring);
      const used = new Set<number>();
      const access: AccessPoint[] = [];
      pts.forEach((p, i) => {
        if (used.has(p.edge)) return;
        used.add(p.edge);
        const a = ring[p.edge]!, b = ring[(p.edge + 1) % 4]!;
        access.push({ id: `p${i}`, at: pt(a.x + (b.x - a.x) * p.t, a.y + (b.y - a.y) * p.t), externalClass: 'major-local', movement: access.length ? p.movement : 'full' });
      });
      const r = proposeStreetLayout(inputFor(site, style, access));
      expect(strayEnds(r.centrelines, site, access)).toEqual([]);
      if (!r.centrelines.length) return;
      for (const a of access.filter((x) => x.movement !== 'future-connection')) expect(connected(r.centrelines, a)).toBe(true);
      expect(networkPieces(r.centrelines)).toBe(1);
      const roads = generateRoads({ site, centrelines: r.centrelines, rules: dips });
      const parts = [...roads.blocks, ...roads.remnants, ...roads.excluded];
      expect(Math.abs(totalArea(roads.row) + totalArea(parts) - polygonArea(site))).toBeLessThan(1e-3);
      expect(totalArea(intersection(roads.row, parts))).toBeLessThan(1e-3);
    }), { numRuns: 30 });
  }, 600000);
});
