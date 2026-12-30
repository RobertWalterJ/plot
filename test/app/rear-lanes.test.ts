/** Rear lanes (SPEC 7.5, Phase 7b) and the houses on them (7.6), and two rows of lots on a block one street curls round (7.3). */
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { difference, intersection, lineLength, offset, pointInPolygon, polygon, polygonArea, pt, totalArea, type Polygon, type Pt } from '../../src/geometry/index.ts';
import { insertLanes, laneLimit } from '../../src/principles/lanes.ts';
import { housesOf } from '../../src/principles/houses.ts';
import { houseLabel, sitingMeasures } from '../../src/principles/siting.ts';
import { designReview } from '../../src/app/designReview.ts';
import { landUseSchedule } from '../../src/drafting/subdivisionPlan.ts';
import { drawLanes } from '../../src/drafting/lanes.ts';
import { buildGisLayers } from '../../src/io/gisLayers.ts';
import { MEASUREMENT_SITES } from '../measurementSites.ts';
import type { Layout } from '../fabricChecks.ts';

const site = (key: string, lanes = false): Layout => MEASUREMENT_SITES.find((s) => s.key === key)!.make({ lanes });
const kept = new Map<string, Layout>();
const once = (key: string, lanes = false): Layout => { const k = key + lanes; if (!kept.has(k)) kept.set(k, site(key, lanes)); return kept.get(k)!; };
const mid = (l: { a: Pt; b: Pt }) => pt((l.a.x + l.b.x) / 2, (l.a.y + l.b.y) / 2);
/** Distance from a point to the outline of a polygon. */
const toEdge = (p: Pt, g: Polygon) => Math.min(...g.outer.map((a, i) => { const b = g.outer[(i + 1) % g.outer.length]!, dx = b.x - a.x, dy = b.y - a.y, t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1))); return Math.hypot(p.x - a.x - dx * t, p.y - a.y - dy * t); }));

describe('rear lanes on the 10 ha grid (Phase 7b)', () => {
  it('runs a lane of the standard width down the middle of a block, from street to street', () => {
    const { fab, roads } = once('g10', true);
    expect(fab.lanes.length).toBeGreaterThanOrEqual(6);
    const street = offset(roads.row, 0.01);
    for (const l of fab.lanes) {
      expect(l.width).toBe(6); // Toronto DIPS rear lane right-of-way
      expect(l.polygon).toHaveLength(1);
      for (const end of [l.centreline[0]!, l.centreline[l.centreline.length - 1]!]) expect(street.some((g) => pointInPolygon(end, g))).toBe(true);
      expect(polygonArea(l.polygon[0]!)).toBeCloseTo(l.width * lineLength(l.centreline), 0);
    }
  }, 30_000);

  it('gives every lot in a lane block a street in front and the lane behind, two lots and the lane making the block', () => {
    const { fab } = once('g10', true);
    for (const l of fab.lanes) {
      const lots = fab.lots.filter((x) => x.lane === l.id);
      expect(lots.length).toBeGreaterThan(8);
      expect(fab.lots.filter((x) => x.blockId === l.zone).every((x) => x.lane === l.id)).toBe(true);
      for (const x of lots) {
        expect(x.lines.some((s) => s.role === 'front' && !s.lane)).toBe(true);
        expect(toEdge(mid(x.lines.find((s) => s.lane)!), l.polygon[0]!)).toBeLessThan(0.05);
        expect(x.depth).toBeGreaterThanOrEqual(laneLimit('lotDepth.min') - 0.5);
      }
    }
  });

  it('leaves no gap and no overlap between lots, lanes and the rest', () => {
    const { fab, roads } = once('g10', true);
    const parts = [...fab.lots.map((l) => l.polygon), ...fab.remnants.map((r) => r.polygon), ...fab.walkways.flatMap((w) => w.polygon), ...fab.openSpace, ...fab.lanes.flatMap((l) => l.polygon)];
    expect(Math.abs(totalArea(parts) - totalArea(roads.blocks))).toBeLessThan(1e-3);
    for (const l of fab.lanes) expect(totalArea(intersection(l.polygon, fab.lots.map((x) => x.polygon)))).toBeLessThan(1e-3);
    expect(fab.remnants.filter((r) => !r.use)).toHaveLength(0);
  });

  it('has homes backing onto both sides of every lane, and none along the edge of the site', () => {
    for (const key of ['g10', 'gS']) {
      const { fab, doc } = once(key, true), edge = polygon([...doc.boundary]);
      for (const l of fab.lanes) {
        const a = l.centreline[0]!, b = l.centreline[l.centreline.length - 1]!, side = (p: Pt) => Math.sign((b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x));
        const sides = fab.lots.filter((x) => x.lane === l.id).map((x) => side(mid(x.lines.find((s) => s.lane)!)));
        for (const s of [1, -1]) expect(sides.filter((x) => x === s).length, `${key} ${l.id}`).toBeGreaterThan(3);
        expect(Math.min(...l.centreline.map((p) => toEdge(p, edge)))).toBeGreaterThan(20);
      }
    }
  }, 60000);

  it('says why a block took no lane', () => {
    expect(once('g10', true).fab.notes.join(' ')).toMatch(/2 of 8 blocks took no rear lane: no streets on two opposite sides/);
  });

  it('puts the garage on the lane, apart from the house, with no driveway', () => {
    const { fab } = once('g10', true), { houses, none } = housesOf(fab.lots), by = new Map(fab.lots.map((l) => [l.id, l]));
    expect(none).toEqual([]);
    const homes = houses.filter((h) => by.get(h.lot)!.lane);
    expect(homes.length).toBe(fab.lots.filter((l) => l.lane).length);
    for (const h of homes) {
      const lot = by.get(h.lot)!, m = sitingMeasures(lot, h), of = (id: string) => m.find((x) => x.id === id)!;
      expect(h.access).toBe('lane');
      expect(h.driveway).toBeNull();
      expect(totalArea(intersection([h.garage], [h.footprint]))).toBe(0);
      expect(totalArea(difference([h.garage], [lot.polygon]))).toBeLessThan(1e-3);
      expect(of('garage').title).toBe('Lane to garage door');
      expect(of('garage').value).toBeLessThan(1);
      expect(of('yard').value).toBeGreaterThanOrEqual(6 - 0.01);
      expect(houseLabel(h, lot.number)).toContain('-car lane ');
    }
    // A lot with no lane keeps its garage at the street, with a driveway.
    for (const h of houses.filter((x) => !by.get(x.lot)!.lane)) expect(h.driveway).not.toBeNull();
  });

  it('counts the lanes as public land on the schedule, the draft plan, the GIS export and the design review', () => {
    const { fab, roads, doc } = once('g10', true), area = totalArea(fab.lanes.flatMap((l) => l.polygon));
    const row = landUseSchedule({ site: polygon([...doc.boundary]), roads, lots: fab, walkways: fab.walkways, lanes: fab.lanes, openSpace: fab.openSpace } as never).rows.find((r) => r.key === 'lanes')!;
    expect(row.count).toBe(fab.lanes.length);
    expect(row.area).toBeCloseTo(area, 3);
    expect(row.label).toBe(`Lanes (6 m wide, ${Math.round(fab.lanes.reduce((t, l) => t + lineLength(l.centreline), 0))} m long)`);
    const texts: string[] = [], outlines: string[] = [];
    drawLanes({ polygon: (k: string) => outlines.push(k), poly: () => undefined, text: (_: string, __: Pt, t: string) => texts.push(t) } as never, fab.lanes, 2);
    expect(texts).toEqual(fab.lanes.map(() => 'LANE (6 m)'));
    expect(outlines).toEqual(fab.lanes.map(() => 'roadRow'));
    const gis = buildGisLayers({ ...doc, lanes: fab.lanes } as never).layers.find((l) => l.id === 'lanes')!;
    expect(gis.features).toHaveLength(fab.lanes.length);
    expect(designReview(doc, fab, roads.row).find((x) => x.id === 'lots.lane')!.ok).toBe(true);
  });
});

describe('a lane through any block', () => {
  it('splits a four-sided block in two with nothing lost, or says why not', () => {
    const j = fc.double({ min: -6, max: 6, noNaN: true });
    return fc.assert(fc.property(fc.double({ min: 45, max: 220, noNaN: true }), fc.double({ min: 40, max: 110, noNaN: true }), j, j, j, j, (w, d, a, b, c, e) => {
      const block = polygon([pt(0, a), pt(w, b), pt(w + e, d + c), pt(e, d)]), row = difference(offset([block], 20), [block]);
      const { lanes, none } = insertLanes({ blocks: [block], row, width: 6 });
      expect(lanes.length + none.length).toBe(1);
      if (!lanes.length) return;
      const sides = difference([block], lanes[0]!.band);
      expect(sides).toHaveLength(2);
      expect(Math.abs(totalArea(sides) + totalArea(lanes[0]!.polygon) - polygonArea(block))).toBeLessThan(1e-3);
    }), { numRuns: 200 });
  });
});

describe('two rows on a block that one street curls round (7.3)', () => {
  // 141 lots since sites are read from their own end (2026-12-30, SPEC 26.15, roadmap C42), and three of them run street to street.
  const { fab } = once('trap');
  const through = fab.lots.filter((l) => !l.corner && l.lines.some((x) => x.role === 'secondFront' && Math.hypot(x.a.x - x.b.x, x.a.y - x.b.y) > 5));
  it.fails('leaves no lot running street to street on the trapezoid: not met now (C42)', () => expect(through).toEqual([]));
  it('sets two rows back to back on the trapezoid, with few lots running street to street', () => {
    expect(through.length).toBeLessThanOrEqual(3);
    expect(fab.lots.length).toBeGreaterThanOrEqual(114); // Regular rows (2026-12-26); 121 with varied ones.
  }, 30_000);

  it('keeps every driveway short, on curved lots and lots with a street at both ends too', () => {
    for (const key of ['trap', 'gS']) for (const h of housesOf(once(key).fab.lots).houses) expect(h.garageSetback, `${key} ${h.lot}`).toBeLessThan(12.5);
  }, 60000);
});
