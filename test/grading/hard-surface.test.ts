/** The water balance counts the hard surface the layout draws (SPEC 19.7), not the zoning envelopes. */
import { describe, expect, it } from 'vitest';
import { pointInPolygon, polygon, polygonArea, pt, rect, totalArea } from '../../src/geometry/index.ts';
import { computeGrading, gradingLayoutFrom, hardSurface } from '../../src/app/gradeRun.ts';
import { defaultGrading } from '../../src/app/gradingModel.ts';
import { housesOf } from '../../src/principles/houses.ts';
import { townhouseBlock, townhouseParams } from '../../src/principles/townhouseBlock.ts';
import { cellX, cellY, gridBounds, makeGrid, sampleTinToGrid, type Tin } from '../../src/terrain/index.ts';
import { groundSurface } from '../../src/app/ground.ts';
import { MEASUREMENT_SITES } from '../measurementSites.ts';
import { sampleGround } from './sampleLayout.ts';

const layouts = [['h10', false], ['g10', true]] as const;

describe('hard surface for the water balance', () => {
  it.each(layouts)('%s: 5 mm over the houses, garages, driveways and streets drawn', async (key, lanes) => {
    const l = MEASUREMENT_SITES.find((s) => s.key === key)!.make({ lanes }), site = polygon(l.doc.boundary), h = hardSurface(l.fab), { houses } = housesOf(l.fab.lots);
    const envelopes = l.fab.lots.reduce((s, x) => s + (x.envelope ? polygonArea(x.envelope) : 0), 0);
    expect(h.roofs).toBeGreaterThan(houses.length * 60);
    expect(h.roofs).toBeLessThan(envelopes);
    expect(h.driveways).toBeCloseTo(houses.reduce((s, x) => s + (x.driveway ? polygonArea(x.driveway) : 0), 0), 6);
    const ground = await sampleGround(), r = computeGrading({ ground, layout: gradingLayoutFrom(site, l.fab, l.roads, 'laneway', h), settings: defaultGrading() }).result!;
    const streets = totalArea(l.roads.row) + totalArea(l.fab.lanes.flatMap((x) => x.polygon));
    expect(r.waterBalance.basisArea).toBeCloseTo(h.roofs + h.driveways + streets, 3);
    expect(r.waterBalance.requiredVolume).toBeCloseTo(0.005 * r.waterBalance.basisArea, 6);
    // Cut and fill against a separate sum over the lots and streets, from the levels on a grid five times finer.
    let cut = 0, fill = 0;
    const g = r.existing.grid, land = [...l.fab.lots.map((x) => x.polygon), ...l.roads.row, ...l.fab.lanes.flatMap((x) => x.polygon)];
    const on = Array.from(g.z, (_, i) => land.some((p) => pointInPolygon(pt(cellX(g, i % g.nx), cellY(g, Math.floor(i / g.nx))), p)));
    const fine = makeGrid(gridBounds(g), g.cell / 5), a = sampleTinToGrid(groundSurface(ground)!.existing as Tin, fine), b = sampleTinToGrid(r.proposed.tin, fine);
    for (let y = 0; y < fine.ny; y++) for (let x = 0; x < fine.nx; x++) { if (!on[Math.floor(y / 5) * g.nx + Math.floor(x / 5)]) continue; const k = y * fine.nx + x, d = a.z[k]! - b.z[k]!; if (d > 0) cut += d * fine.cell ** 2; else if (d < 0) fill -= d * fine.cell ** 2; }
    expect(Math.abs(r.earthwork.cut - cut)).toBeLessThan(0.002 * cut + 1);
    expect(Math.abs(r.earthwork.fill - fill)).toBeLessThan(0.002 * fill + 1);
    expect([r.earthwork.noData, r.earthwork.area]).toEqual([null, r.earthwork.asked]);
  }, 90_000);

  it('adds the buildings and paving of a block laid out, and names one with no layout', () => {
    const block = rect(0, 0, 90, 60), town = townhouseBlock({ block, form: 'condoTownhouse', streets: [{ points: [pt(-20, -9), pt(110, -9)], width: 18 }], params: townhouseParams() })!;
    const base = { homes: 0, floor: 0, students: 0, trips: 0, estimated: false, polygon: block };
    const h = hardSurface({ lots: [], placed: [
      { ...base, id: 'a', use: 'condo_townhouse', label: 'Townhouses', town }, { ...base, id: 'b', use: 'apartment', label: 'Apartments' }, { ...base, id: 'c', use: 'stormwater', label: 'Pond' },
    ] });
    expect(h.blocks).toBeCloseTo(town.rows.reduce((s, r) => s + polygonArea(r.polygon), 0) + totalArea(town.parking) + totalArea(town.walkways), 6);
    expect(h.uncounted).toEqual(['Apartments']);
  });
});
