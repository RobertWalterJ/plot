import { describe, expect, it } from 'vitest';
import { difference, intersection, polygon, polygonArea, pt, totalArea, type Polygon, type Pt } from '../../src/geometry/index.ts';
import { apartmentBlock, apartmentParams } from '../../src/principles/apartmentBlock.ts';
import { crossingBars, joinLinks, walkReport, type Crossing, type WalkInput } from '../../src/principles/blockWalks.ts';
import { mainStreetOn, mainStreetParams } from '../../src/principles/mainStreet.ts';
import { shopsBlock, shopsParams } from '../../src/principles/shopsBlock.ts';
import { townhouseBlock, townhouseParams, type TownhouseForm } from '../../src/principles/townhouseBlock.ts';

/** A block north of a street along y = 0, with a street on its west side and behind it on request. */
const make = (w: number, d: number, corner: boolean, lean = 0, back = false) => ({
  block: polygon([pt(0, 10), pt(w, 10), pt(w + lean, 10 + d), pt(0, 10 + d)]), entries: [pt(0, 0)] as Pt[],
  streets: [{ points: [pt(-200, 0), pt(w + 200, 0)], width: 20 }, ...(corner ? [{ points: [pt(-9, 0), pt(-9, 300)], width: 18 }] : []), ...(back ? [{ points: [pt(-200, 20 + d), pt(w + 200, 20 + d)], width: 20 }] : [])],
});
type Site = ReturnType<typeof make>;
interface Laid { walkways: Polygon[]; crossings: Crossing[]; parking: Polygon[]; bodies: Polygon[]; yard: Polygon[]; green: Polygon[]; report: Partial<WalkInput> }
const at = (d: readonly { at: Pt }[]) => d.map((x) => x.at);

const shops = (g: Site, floor: number): Laid | null => { const p = shopsBlock({ ...g, floor, params: shopsParams() }); return p && { ...p, green: [], bodies: p.buildings.map((b) => b.polygon), report: { doors: at(p.doors), bays: p.bays, accessible: p.accessible } }; };
const flats = (g: Site, homes: number): Laid | null => { const p = apartmentBlock({ ...g, homes, shops: 200, params: apartmentParams(), shopsParams: shopsParams(), efficiency: 0.85, averageUnitArea: 70, shopShare: 0.8 }); return p && { ...p, green: [], bodies: p.buildings.map((b) => b.polygon), report: { doors: at(p.doors), bays: p.bays, accessible: p.accessible } }; };
const towns = (form: TownhouseForm) => (g: Site): Laid | null => { const p = townhouseBlock({ ...g, form, params: townhouseParams() }); return p && { ...p, bodies: p.rows.map((r) => r.polygon), report: { doors: p.rows.flatMap((r) => at(r.doors)), shared: p.parking } }; };
const main = (g: Site): Laid | null => { const p = mainStreetOn(g.block, g.streets, g.entries, mainStreetParams()); return p && { ...p, crossings: [], green: [], bodies: p.buildings.map((b) => b.polygon), report: { doors: at(p.doors), bays: p.bays } }; };

const KINDS: [string, (g: Site) => Laid | null][] = [
  ['shops, small', (g) => shops(g, 600)], ['shops, large', (g) => shops(g, 3000)], ['apartments, few', (g) => flats(g, 40)], ['apartments, many', (g) => flats(g, 120)],
  ['condo townhouses', towns('condoTownhouse')], ['stacked townhouses', towns('stackedTownhouse')], ['back-to-back townhouses', towns('backToBackTownhouse')], ['main street', main],
];

describe('walks inside a laid-out block', () => {
  it.each(KINDS)('joins every entrance, accessible space and bay of parking to the street: %s', (_, lay) => {
    let plans = 0;
    for (const w of [45, 60, 80, 110, 150]) for (const d of [35, 45, 60, 75, 95, 120]) for (const corner of [true, false]) for (const lean of [0, -6]) for (const back of [false, true]) {
      const g = make(w, d, corner, lean, back), p = lay(g);
      if (!p) continue;
      plans++;
      const r = walkReport({ ...g, doors: [], walkways: p.walkways, crossings: p.crossings, ...p.report }), name = `${w} x ${d}, corner ${corner}, lean ${lean}, back ${back}`;
      expect(r.gaps, name).toEqual([]);
      expect(r.doors.total, name).toBeGreaterThan(0);
      // The block is still covered once, no walk runs through a building, and a crossing is on the paving.
      const parts = [...p.bodies, ...p.parking, ...p.walkways, ...p.green, ...p.yard];
      expect(totalArea(difference([g.block], parts)), name).toBeLessThan(1e-2);
      expect(Math.abs(parts.reduce((s, q) => s + polygonArea(q), 0) - polygonArea(g.block)), name).toBeLessThan(1e-2);
      for (const c of p.crossings) expect(totalArea(difference([c.polygon], p.parking)), name).toBeLessThan(0.05 * polygonArea(c.polygon));
    }
    expect(plans).toBeGreaterThan(100);
  }, 60_000);

  it('takes a walk through the parking to a building at the back, clear of every space', () => {
    const g = make(110, 95, true), p = shopsBlock({ ...g, floor: 2600, params: shopsParams() })!;
    expect(p.buildings.some((b) => !b.street)).toBe(true);
    expect(p.crossings.length).toBeGreaterThan(0);
    expect(totalArea(intersection([...p.walkways, ...p.crossings.map((c) => c.polygon)], [...p.stalls, ...(p.loading ? [p.loading] : [])]))).toBeLessThan(1e-3);
    // Without the crossings the building at the back is cut off, and the report says so.
    const cut = walkReport({ ...g, walkways: p.walkways, doors: at(p.doors), bays: p.bays });
    expect(cut.gaps.join(' ')).toMatch(/entrances? ha(s|ve) no walk to the street/);
  });

  it('says what is not joined', () => {
    const g = make(60, 60, false), r = walkReport({ ...g, walkways: [], doors: [pt(10, 14), pt(20, 14)], bays: [polygon([pt(5, 30), pt(40, 30), pt(40, 45), pt(5, 45)])], links: [pt(30, 70)] });
    expect(r.gaps).toEqual(['2 entrances have no walk to the street.', '1 parking area has no walk to the buildings.', '1 public walkway stops at the block.']);
  });

  it('joins a public walkway that ends at the block, and leaves it said where none fits', () => {
    const g = make(60, 60, false), p = shopsBlock({ ...g, floor: 400, params: shopsParams() })!, back = [pt(5, 69.95)];
    const own = joinLinks(p, { ...g, links: back, width: 2.1 }), read = (x: typeof p) => walkReport({ ...g, walkways: x.walkways, crossings: x.crossings, doors: at(x.doors), links: back });
    expect(read(p).links.reached).toBe(0);
    expect(read(own).links.reached).toBe(1);
    const parts = [...own.buildings.map((b) => b.polygon), ...own.parking, ...own.walkways, ...own.yard];
    expect(totalArea(difference([g.block], parts))).toBeLessThan(1e-2);
    expect(Math.abs(parts.reduce((s, q) => s + polygonArea(q), 0) - polygonArea(g.block))).toBeLessThan(1e-2);
    const shut = joinLinks({ ...p, yard: [] }, { ...g, links: back, width: 2.1 });
    expect(shut.walkways).toEqual(p.walkways);
  });

  it('draws the bars of a crossing inside it', () => {
    const c: Crossing = { polygon: polygon([pt(0, 0), pt(2, 0), pt(2, 6), pt(0, 6)]), from: pt(1, 0), to: pt(1, 6), width: 2 }, bars = crossingBars(c);
    expect(bars.length).toBe(5);
    expect(totalArea(difference(bars, [c.polygon]))).toBeLessThan(1e-9);
    expect(totalArea(bars)).toBeCloseTo(6, 6);
  });

  it('lays a block out where the front bends inward by a hair', () => {
    // Its front is two sides, 10 cm off a straight line, as street layouts make them.
    const block = polygon([pt(0, 10), pt(1.8, 10.1), pt(120, 10), pt(120, 58), pt(35, 64), pt(-4, 44)]), g = { block, entries: [pt(0, 0)], streets: [{ points: [pt(-200, 0), pt(300, 0)], width: 20 }] };
    for (const [name, lay] of KINDS) { const p = lay(g); expect(p, name).not.toBeNull(); expect(walkReport({ ...g, doors: [], walkways: p!.walkways, crossings: p!.crossings, ...p!.report }).gaps, name).toEqual([]); }
  });
});
