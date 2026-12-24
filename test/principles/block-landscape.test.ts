import { describe, expect, it } from 'vitest';
import { defaultPresetId, loadCombined } from '../../src/app/rulesets.ts';
import { rowStandards } from '../../src/generators/parking/index.ts';
import { closestOnSegment, difference, intersection, polygon, polygonArea, pt, totalArea, type Polygon, type Pt } from '../../src/geometry/index.ts';
import { apartmentParams } from '../../src/principles/apartmentBlock.ts';
import { plantingViolations, landscapeParams, planLandscape, plantingRoom, townRules, type BlockLandscape } from '../../src/principles/blockLandscape.ts';
import { walkReport, type Crossing, type WalkInput } from '../../src/principles/blockWalks.ts';
import { mainStreetOn, mainStreetParams } from '../../src/principles/mainStreet.ts';
import { plantedFlats, plantedMain, plantedShops, plantedTown, type PlantingCost, type PlantingRules } from '../../src/principles/plantedBlocks.ts';
import { shopsParams, type ParkingEdit } from '../../src/principles/shopsBlock.ts';
import { townhouseBlock, townhouseParams, type TownhouseForm } from '../../src/principles/townhouseBlock.ts';
import { loadRuleset } from '../../src/rules/index.ts';
import milton from '../../rulesets/block-planting/milton.json' with { type: 'json' };
import oakville from '../../rulesets/block-planting/oakville.json' with { type: 'json' };
import { apart, gridScore, plantParams } from '../../src/principles/plantGroups.ts';

const LAW = rowStandards({ rules: loadCombined([defaultPresetId('zoning'), defaultPresetId('accessibility')]), mode: 'as-of-right', params: { stallAngles: [90], perimeterStrip: 3, islandEvery: 10, islandWidth: 2.5, use: 'other', parkingZone: 'none' } })!;
const P = landscapeParams(), PLAIN: PlantingRules = { params: P, town: {} };
const make = (w: number, d: number, corner: boolean, lean = 0, back = false) => ({
  block: polygon([pt(0, 10), pt(w, 10), pt(w + lean, 10 + d), pt(0, 10 + d)]), entries: [pt(0, 0)] as Pt[],
  streets: [{ points: [pt(-200, 0), pt(w + 200, 0)], width: 20 }, ...(corner ? [{ points: [pt(-9, 0), pt(-9, 300)], width: 18 }] : []), ...(back ? [{ points: [pt(-200, 20 + d), pt(w + 200, 20 + d)], width: 20 }] : [])],
});
type Site = ReturnType<typeof make>;
interface Laid { land: BlockLandscape; cost: PlantingCost | null; walkways: Polygon[]; crossings: Crossing[]; parking: Polygon[]; stalls: Polygon[]; bodies: Polygon[]; yard: Polygon[]; green: Polygon[]; report: Partial<WalkInput>; homes: number; floor: number }
const at = (d: readonly { at: Pt }[]) => d.map((x) => x.at);
const shops = (g: Site, floor: number, rules = PLAIN, edit?: ParkingEdit): Laid | null => { const r = plantedShops({ ...g, floor, params: shopsParams(), parking: LAW, ...(edit ? { edit } : {}) }, rules); return r && { ...r.plan, ...r, homes: 0, green: [], bodies: r.plan.buildings.map((b) => b.polygon), report: { doors: at(r.plan.doors), bays: r.plan.bays, accessible: r.plan.accessible } }; };
const flats = (g: Site, homes: number, rules = PLAIN, edit?: ParkingEdit): Laid | null => { const r = plantedFlats({ ...g, homes, shops: 200, params: apartmentParams(), shopsParams: shopsParams(), parking: LAW, efficiency: 0.85, averageUnitArea: 70, shopShare: 0.8, ...(edit ? { edit } : {}) }, rules); return r && { ...r.plan, ...r, floor: 0, green: [], bodies: r.plan.buildings.map((b) => b.polygon), report: { doors: at(r.plan.doors), bays: r.plan.bays, accessible: r.plan.accessible } }; };
const main = (g: Site, rules = PLAIN): Laid | null => { const s = shopsParams(), r = plantedMain({ ...g, rows: LAW, walk: s['width.walk'], loads: [{ length: s['loading.length'], width: s['loading.width'] }] }, rules, (court) => mainStreetOn(g.block, g.streets, g.entries, mainStreetParams(), undefined, court)); return r && { ...r.plan, ...r, homes: 0, floor: 0, green: [], bodies: r.plan.buildings.map((b) => b.polygon), report: { doors: at(r.plan.doors), bays: r.plan.bays, accessible: r.plan.accessible } }; };
const towns = (form: TownhouseForm) => (g: Site): Laid | null => { const p = townhouseBlock({ ...g, form, params: townhouseParams() }), r = p && plantedTown(g, PLAIN, p); return r && { ...r.plan, ...r, cost: null, floor: 0, bodies: r.plan.rows.map((x) => x.polygon), report: { doors: r.plan.rows.flatMap((x) => at(x.doors)), shared: r.plan.parking } }; };

const KINDS: [string, (g: Site) => Laid | null][] = [
  ['shops, small', (g) => shops(g, 600)], ['shops, large', (g) => shops(g, 3000)], ['apartments, few', (g) => flats(g, 40)], ['apartments, many', (g) => flats(g, 120)],
  ['condo townhouses', towns('condoTownhouse')], ['stacked townhouses', towns('stackedTownhouse')], ['back-to-back townhouses', towns('backToBackTownhouse')], ['main street', (g) => main(g)],
];
const SITES = [45, 60, 80, 110, 150].flatMap((w) => [35, 45, 60, 75, 95, 120].flatMap((d) => [true, false].flatMap((corner) => [0, -6].flatMap((lean) => [false, true].map((back) => ({ name: `${w} x ${d}, corner ${corner}, lean ${lean}, back ${back}`, g: make(w, d, corner, lean, back) }))))));
const toEdge = (q: Pt, p: Polygon) => Math.min(...[p.outer, ...p.holes].flatMap((r) => r.map((a, i) => closestOnSegment(q, a, r[(i + 1) % r.length]!).dist)));

const G = plantParams();

describe('planting inside a laid-out block', () => {
  it.each(KINDS)('covers the block once, keeps every walk joined and gives every tree its room: %s', (_, lay) => {
    let plans = 0, trees = 0;
    for (const { name, g } of SITES) {
      const p = lay(g);
      if (!p) continue;
      plans++;
      const L = p.land, paved = [...p.walkways, ...L.racks, ...(L.patio ? [L.patio] : [])], parts = [...p.bodies, ...p.parking, ...paved, ...p.green, ...p.yard];
      expect(totalArea(difference([g.block], parts)), name).toBeLessThan(1e-2);
      expect(Math.abs(parts.reduce((s, q) => s + polygonArea(q), 0) - polygonArea(g.block)), name).toBeLessThan(1e-2);
      const r = walkReport({ ...g, doors: [], walkways: p.walkways, crossings: p.crossings, ...p.report });
      expect(r.gaps, name).toEqual([]);
      trees += L.trees.length;
      const soft = [...p.yard, ...p.green];
      for (const [i, t] of L.trees.entries()) {
        expect(Math.min(Infinity, ...p.parking.map((q) => toEdge(t, q))), name).toBeGreaterThan(P['tree.paving'] - 1e-3);
        expect(Math.min(Infinity, ...p.bodies.map((q) => toEdge(t, q))), name).toBeGreaterThan(P['tree.building'] - 1e-3);
        expect(Math.min(Infinity, ...paved.map((q) => toEdge(t, q))), name).toBeGreaterThan(P['tree.walk'] - 1e-3);
        for (const u of L.trees.slice(0, i)) expect(Math.hypot(t.x - u.x, t.y - u.y), name).toBeGreaterThan(apart(G, t.kind, u.kind) - 1e-3);
      }
      expect(L.trees.reduce((s, t) => s + G[`${t.kind}.soil`], 0), name).toBeLessThanOrEqual(totalArea(soft) * P['soil.depth'] + 1e-6);
      // Only the parking may have rows: everything else is in groups, never a grid (SPEC Phase 17).
      expect(gridScore(L.trees.filter((t) => !t.row)), name).toBeLessThanOrEqual(G['grid.most']);
      for (const t of L.trees) if (t.row) expect(Math.min(...p.parking.map((q) => toEdge(t, q))), name).toBeLessThan(P['strip.street'] + 2);
      const drawn = [...L.beds, ...L.seatWalls, ...L.berms.map((b) => b.base)];
      expect(totalArea(difference(drawn, soft)), name).toBeLessThan(0.05);
      expect(totalArea(intersection(L.beds, [...L.snow, ...L.hedges, ...L.seatWalls])), name).toBeLessThan(0.05);
      if (L.patio) expect(totalArea(difference(L.planters, [L.patio])), name).toBeLessThan(0.05);
      // Hedges, snow and shared space are on open land, and snow is on nothing else.
      expect(totalArea(difference([...L.hedges, ...L.snow, ...L.amenity], soft)), name).toBeLessThan(0.05);
      expect(totalArea(intersection(L.snow, [...L.hedges, ...L.amenity])), name).toBeLessThan(0.05);
      expect(L.soft + L.hard + totalArea(p.bodies), name).toBeCloseTo(polygonArea(g.block), 1);
    }
    expect(plans).toBeGreaterThan(100);
    expect(trees / plans).toBeGreaterThan(3);
  }, 240_000);

  it('puts an island at each end of a row that meets an aisle, and has the trees by the parking on most blocks', () => {
    let met = 0, all = 0;
    for (const { g } of SITES.filter((_, i) => i % 3 === 0)) for (const p of [shops(g, 3000), flats(g, 120), main(g)]) if (p && p.stalls.length > 10) { all++; if (p.land.checks.find((c) => c.item === 'trees')!.status === 'meets') met++; }
    expect(met / all).toBeGreaterThan(0.75);
  }, 120_000);

  it('says what the planting cost, and gives it back when parking is favoured', () => {
    const g = make(100, 90, true), a = shops(g, 3000)!, b = shops(g, 3000, PLAIN, { favour: 'parking' })!;
    expect(a.cost!.spaces + a.stalls.length).toBe(b.stalls.length);
    expect(a.cost!.spaces).toBeGreaterThan(0);
    expect(b.cost).toBeNull();
    expect(a.land.trees.length).toBeGreaterThan(b.land.trees.length);
  });

  it('holds a by-law strip even when parking is favoured, and says where no rule was found', () => {
    const town = townRules(loadRuleset(milton), 'commercial'), g = make(120, 90, false);
    expect(town['strip.houses']!.value).toBe(6);
    for (const edit of [undefined, { favour: 'parking' as const }]) {
      const p = shops(g, 2500, { params: P, town }, edit)!, c = p.land.checks.find((x) => x.item === 'houseStrip')!;
      expect(c).toMatchObject({ required: 6, basis: 'by-law', status: 'meets' });
      expect(c.source).toContain('Milton');
      expect(p.land.checks.find((x) => x.item === 'share')).toMatchObject({ required: 15, basis: 'by-law' });
    }
    // A rule in force the block falls short of fails the design, with the rule it broke; a guideline does not.
    const hard = { ...town, 'share.min': { ...town['share.min']!, value: 99 } }, low = shops(g, 2500, { params: P, town: hard })!.land, v = plantingViolations(low, hard, { id: 'b1', label: 'Shops' });
    expect(v).toHaveLength(1);
    expect(v[0]).toMatchObject({ ruleId: 'planting.share.min', required: 99, geometryRef: 'b1', unit: 'percent' });
    expect(v[0]!.delta).toBeCloseTo(v[0]!.provided - 99);
    expect(v[0]!.citation.document).toContain('Milton');
    expect(plantingViolations(low, {}, { id: 'b1', label: 'Shops' })).toEqual([]);
    const plain = shops(g, 2500)!.land.checks;
    expect(plain.find((x) => x.item === 'share')).toMatchObject({ required: null, status: 'none', source: 'No rule found' });
    expect(plain.find((x) => x.item === 'run')).toMatchObject({ required: null, status: 'none' });
    // Oakville has no share of planting in the rows read, so none is made up.
    expect(townRules(loadRuleset(oakville), 'commercial')['share.min']).toBeUndefined();
    expect(townRules(loadRuleset(oakville), 'townhouse')).toEqual({});
  });

  it('keeps shared outdoor space beside an apartment building', () => {
    const p = flats(make(120, 80, true), 80)!, c = p.land.checks.find((x) => x.item === 'amenity')!;
    expect(c.required).toBeCloseTo(p.homes * 4);
    expect(c.status).toBe('meets');
  });

  it('leaves the by-law room only, when parking is favoured', () => {
    expect(plantingRoom(P, {}, { favour: 'parking', green: 200 })).toMatchObject({ island: 0, every: 0, street: 0, houses: 0, green: 0 });
    expect(plantingRoom(P, {}, { favour: 'parking', green: 200, law: true }).green).toBeGreaterThan(0);
    expect(plantingRoom(P, { 'strip.houses': { value: 7.5, source: 'x' } }, { favour: 'parking' }).houses).toBe(7.5);
  });

  it('plants nothing where there is no open land', () => {
    const block = polygon([pt(0, 0), pt(20, 0), pt(20, 20), pt(0, 20)]);
    const r = planLandscape({ block, use: 'commercial', streets: [], params: P, town: {}, homes: 0, shops: false, lay: { bodies: [], parking: [block], walkways: [], yard: [], stalls: [], doors: [] } });
    expect([r.trees, r.hedges, r.racks, r.snow]).toEqual([[], [], [], []]);
  });
});
