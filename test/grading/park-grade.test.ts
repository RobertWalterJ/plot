import { readFileSync } from 'node:fs';
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { offset, pointInPolygon, polygon, polygonArea, pt, rect, type Pt } from '../../src/geometry/index.ts';
import { gradePark, parkGradeParams, type ParkEdge } from '../../src/grading/parkGrade.ts';
import { bermAt, plantParams } from '../../src/principles/plantGroups.ts';
import { gradeSite, type GradingPark } from '../../src/grading/index.ts';
import { buildTin, elevationAt, readDxfSurvey, surveyToTin } from '../../src/terrain/index.ts';
import { root } from '../helpers.ts';
import { gradingRules, streetLayout } from './layout.ts';

const P = parkGradeParams(), PLANT = plantParams();
/** Gently rolling ground. */
const land = (fall: number, dir: number, roll: number) => (x: number, y: number) => 100 + fall * (x * Math.cos(dir) + y * Math.sin(dir)) + roll * Math.sin(x / 17) * Math.cos(y / 23);
/** A park with a street along the south, lots on the other sides where `lots`, else open land. */
const run = (w: number, h: number, ground: (x: number, y: number) => number, lots: boolean, street = 0, berm = false) => {
  const poly = rect(0, 0, w, h), edge = (q: Pt): ParkEdge => (q.y < 0.01 ? { z: ground(q.x, 0) + street, kind: 'street' } : { z: ground(q.x, q.y), kind: lots ? 'lot' : 'ground' });
  const b = berm ? bermAt(pt(w / 2, 8), pt(1, 0), [poly], PLANT) : null;
  return { poly, edge, berm: b, r: gradePark({ park: { id: 'p', polygon: poly, open: offset([poly], -Math.min(16, 0.22 * Math.min(w, h))), berms: b ? [b] : [], bermStep: PLANT['berm.contour'] }, edge, ground, spacing: 2 })! };
};
const arb = fc.record({ w: fc.double({ min: 30, max: 110, noNaN: true }), h: fc.double({ min: 30, max: 110, noNaN: true }), fall: fc.double({ min: 0, max: 0.09, noNaN: true }), dir: fc.double({ min: 0, max: 6.28, noNaN: true }), roll: fc.double({ min: 0, max: 0.5, noNaN: true }), lots: fc.boolean(), street: fc.double({ min: -0.5, max: 0.5, noNaN: true }), berm: fc.boolean() });

describe('the ground of a park', () => {
  // The edge is read every quarter metre or closer: at every metre the lowest way out can fall between two readings.
  const SIDE = 440;
  it('has a level everywhere, meets its edges, and drains from every point to an edge or a catch basin', () => {
    return fc.assert(fc.property(arb, (a) => {
      const { r, edge, berm } = run(a.w, a.h, land(a.fall, a.dir, a.roll), a.lots, a.street, a.berm), flat = r.points.filter((q) => !berm || !pointInPolygon(q, offset([berm.base], 0.01)[0]!));
      expect(r.points.every((q) => Number.isFinite(q.z))).toBe(true);
      // Points stand on a square grid: from each, some neighbour, edge or basin is lower by the least fall.
      const step = Math.min(...flat.slice(1).map((q) => Math.hypot(q.x - flat[0]!.x, q.y - flat[0]!.y)));
      // A grid point right at a berm's foot is still ground that water can cross.
      const grid = r.points.filter((q) => [q.x - flat[0]!.x, q.y - flat[0]!.y].every((d) => Math.abs(d / step - Math.round(d / step)) < 1e-6) && !(berm && pointInPolygon(q, berm.base)));
      const rim = Array.from({ length: 4 * SIDE }, (_, i) => { const t = (i % SIDE) / SIDE; return [pt(t * a.w, 0), pt(a.w, t * a.h), pt(t * a.w, a.h), pt(0, t * a.h)][Math.floor(i / SIDE)]!; }).map((q) => ({ ...q, z: edge(q).z }));
      for (const q of flat) {
        if (r.basins.some((s) => Math.hypot(s.x - q.x, s.y - q.y) < 0.01)) continue;
        const down = (s: { x: number; y: number; z: number }, reach: number) => { const d = Math.hypot(s.x - q.x, s.y - q.y); return d > 0.01 && d < reach && q.z - s.z >= (P['slope.least'] / 100) * d - 1e-3; };
        expect(grid.some((s) => down(s, 1.5 * step)) || rim.some((s) => down(s, 2.2 * step)), `${q.x},${q.y}`).toBe(true);
      }
    }), { numRuns: 25, examples: [[{ w: 105.58913121527131, h: 42.2000005, fall: 0, dir: 0, roll: 0.4690546989440908, lots: false, street: 0, berm: true }]] });
  }, 90000);

  it('gives land a berm cuts off from the street its own catch basin', () => {
    const { r } = run(30.073441, 30, () => 100, false, 0, true);
    expect(r.points.every((q) => Number.isFinite(q.z))).toBe(true);
    expect(r.basins.some((q) => q.y > 12)).toBe(true);
  });

  it('balances its own cut and fill, berms included, unless the edges hold it', () => {
    const { r, berm } = run(90, 80, land(0.03, 1, 0.3), false, 0, true), step = 2;
    const change = r.points.filter((q) => !pointInPolygon(q, offset([berm!.base], 0.01)[0]!)).reduce((s, q) => s + (q.z - land(0.03, 1, 0.3)(q.x, q.y)) * step * step, 0);
    expect(r.report.bermEarth).toBeGreaterThan(20);
    expect(Math.abs(change + r.report.bermEarth)).toBeLessThan(0.02 * 90 * 80);
  });

  it('leaves good land as it is', () => {
    const g = land(0.035, 1, 0), { r } = run(80, 80, g, false);
    expect(Math.max(...r.points.map((q) => Math.abs(q.z - g(q.x, q.y))))).toBeLessThan(0.05);
    expect(r.basins).toEqual([]);
    expect(r.report.notes).toEqual([]);
  });

  it('eases the open middle of a hillside, and puts catch basins in flat land rather than raising it', () => {
    const hill = run(100, 100, land(0.08, 1.57, 0), false).r.report;
    expect(hill.open!.most).toBeLessThan(P['slope.open'] + 1.5);
    expect(run(100, 100, land(0.2, 1.57, 0), false).r.report.notes.join()).toMatch(/steeper than 25%/);
    const flat = run(110, 110, land(0, 0, 0), true).r;
    expect(flat.basins.length).toBeGreaterThan(0);
    expect(Math.max(...flat.points.map((q) => q.z - 100))).toBeLessThan(1);
  });

  it('falls away from the yards beside it', () => {
    const { r } = run(80, 80, land(0.02, 4.7, 0), true);
    expect(r.report.towardLots).toBe(0);
  });

  it('raises each berm to its height, and counts the earth the drawing counts', () => {
    const g = land(0.03, 1, 0), { r, berm } = run(90, 80, g, false, 0, true), tin = buildTin({ points: r.points, breaklines: r.breaklines }), top = berm!.crest[4]!;
    expect(elevationAt(tin, top.x, top.y) - g(top.x, top.y)).toBeGreaterThan(berm!.height - 0.4);
    expect(r.report.bermEarth / berm!.volume).toBeGreaterThan(0.85);
    expect(r.report.bermEarth / berm!.volume).toBeLessThan(1.15);
    expect(r.report.contours.length).toBeGreaterThan(3);
    for (const c of r.report.contours) for (const q of c.points) expect(pointInPolygon(q, offset([polygon([pt(0, 0), pt(90, 0), pt(90, 80), pt(0, 80)])], 0.05)[0]!)).toBe(true);
  });

  it('is quick, and says nothing of a park too small to grade', () => {
    const t = performance.now(), big = run(200, 180, land(0.02, 1, 0.5), true, 0, true).r;
    expect(big.points.length).toBeLessThan(2500);
    expect(performance.now() - t).toBeLessThan(3000);
    expect(gradePark({ park: { id: 's', polygon: rect(0, 0, 3, 3) }, edge: () => ({ z: 1, kind: 'ground' }), ground: () => 1, spacing: 2 })).toBeNull();
    expect(polygonArea(rect(0, 0, 3, 3))).toBe(9);
  });
});

describe('parks in the grading of a site', () => {
  const L = streetLayout({ lotsPerSide: 12 }), x1 = L.row[0]!.outer.reduce((m, q) => Math.max(m, q.x), -Infinity), y = L.roads[0]!.centreline[0]!.y;
  // A street that runs on past the lots, with a park beside its end and the last lot.
  const layout = { ...L, row: [rect(L.roads[0]!.centreline[0]!.x, y - 10, x1 + 70, y + 10)], roads: [{ ...L.roads[0]!, centreline: [L.roads[0]!.centreline[0]!, pt(x1 + 70, y)] }] };
  const park = rect(x1, y + 10, x1 + 70, y + 70), berm = bermAt(pt(x1 + 35, y + 18), pt(1, 0), [park], PLANT)!, existing = surveyToTin(readDxfSurvey(readFileSync(root + 'fixtures/topo-synthetic.dxf', 'utf8'))).tin;
  const at = (parks: GradingPark[]) => gradeSite({ existing, rules: gradingRules(), layout: { ...layout, ...(parks.length ? { parks } : {}) } });
  const none = at([]), r = at([{ id: 'park-1', polygon: park, open: offset([park], -13), berms: [berm], bermStep: PLANT['berm.contour'] }]);

  it('leaves the streets and lots as they were', () => {
    expect(r.roads).toEqual(none.roads);
    expect(r.lots.map((l) => l.ffe)).toEqual(none.lots.map((l) => l.ffe));
    expect(none.parks).toEqual([]);
  });

  it('counts the park in the cut and fill, and only there', () => {
    const k = r.parks[0]!;
    expect(k.fill).toBeGreaterThan(0);
    // Cell by cell: the lots keep their levels, and what changes outside the park is the strip of street along it.
    const g = r.proposed.grid;
    let cut = 0, fill = 0, moved = 0;
    r.earthwork.difference.forEach((d, c) => {
      if (Number.isNaN(d)) return;
      const q = pt(g.x0 + (c % g.nx) * g.cell, g.y0 + Math.floor(c / g.nx) * g.cell), was = none.earthwork.difference[c]!;
      if (pointInPolygon(q, park)) { if (d > 0) fill += d * g.cell ** 2; else cut -= d * g.cell ** 2; }
      else if (q.x < x1 - 2 || q.y > y + 10) moved = Math.max(moved, Math.abs(d - was));
    });
    // A cell with both cut and fill in it counts under each, so only the net is the same to the last digit.
    expect(k.fill - k.cut).toBeCloseTo(fill - cut, 6);
    expect(k.fill).toBeGreaterThanOrEqual(fill - 1e-6);
    expect(k.fill - fill).toBeLessThan(0.05 * fill);
    expect(moved).toBeLessThan(0.02);
    expect(r.earthwork.area - none.earthwork.area).toBeGreaterThan(0.95 * polygonArea(park));
    expect(r.stormwater.gradedArea).toBeGreaterThan(none.stormwater.gradedArea);
  });

  it('meets the street and the lot beside it with no step, and drops no breakline', () => {
    for (let i = 1; i < 14; i++) {
      const s = elevationAt(r.proposed.tin, x1 + 5 * i, y + 9.99), p = elevationAt(r.proposed.tin, x1 + 5 * i, y + 10.01);
      expect(Math.abs(s - p)).toBeLessThan(0.02);
    }
    for (let i = 1; i < 6; i++) expect(Math.abs(elevationAt(r.proposed.tin, x1 - 0.01, y + 10 + 5 * i) - elevationAt(r.proposed.tin, x1 + 0.01, y + 10 + 5 * i))).toBeLessThan(0.02);
    const dropped = (q: typeof r) => q.proposed.tin.warnings.filter((w) => w.code === 'constraint-skipped' || w.code === 'duplicate-position').reduce((n, w) => n + (w.count ?? 1), 0);
    expect(dropped(r)).toBeLessThanOrEqual(dropped(none));
  });

  it('keeps a level the person has set', () => {
    const q = r.spotElevations.find((s) => s.kind === 'park')!, z = q.z + 0.4;
    const pinned = gradeSite({ existing, rules: gradingRules(), layout: { ...layout, parks: [{ id: 'park-1', polygon: park, open: offset([park], -13) }] }, pins: [{ kind: 'spot', x: q.x, y: q.y, z }] });
    expect(elevationAt(pinned.proposed.tin, q.x, q.y)).toBeCloseTo(z, 6);
  });
});
