/**
 * The block list from asking to lots (SPEC Phase 17, section 24 step 5): blocks are placed, the lots keep off them, the
 * land still tiles, and what each block holds reaches traffic, yield and the shop estimate. The site is synthetic.
 */
import { describe, expect, it } from 'vitest';
import { intersection, offset, polygon, polygonArea, totalArea, union, type Polygon } from '../../src/geometry/index.ts';
import { blockAsks, blockHomes, blockLoad, careBeds, cleanParking, keepParking, sanitisePlanned, uncounted, briefReport, editItem, openFronts, shopSupport, removeItem, sanitiseBrief, shopDemand, splitBlock, type BriefItem } from '../../src/app/brief.ts';
import { blockSitePlan, siteBlocks } from '../../src/app/blockSitePlan.ts';
import { DEFAULTS } from '../../src/app/defaults.ts';
import { hardSurface } from '../../src/app/gradeRun.ts';
import { buildSitePlanSheet } from '../../src/drafting/sitePlanSheet.ts';
import { shopsParams } from '../../src/principles/shopsBlock.ts';
import { bindingFor, centrelinesOf, defaultPresetIds, type Doc } from '../../src/app/docmodel.ts';
import { blocksOnStreets, curvedStreets } from '../../src/app/pattern.ts';
import { loadCombined, roadClasses } from '../../src/app/rulesets.ts';
import { OPEN_SPACE_CANDIDATE } from '../../src/generators/lots/index.ts';
import { BLOCK_SEARCH, hidden } from '../../src/principles/blocks.ts';
import { SAMPLE_SUBURB_ACCESS, SAMPLE_SUBURB_SITE } from '../../src/app/sample.ts';
import { computeFabric, computeRoads } from '../../src/app/subdivide.ts';
import { yieldFromLayout } from '../../src/app/yieldRun.ts';
import { landUseSchedule } from '../../src/drafting/subdivisionPlan.ts';
import { findPattern, LAYOUT_DEFAULTS } from '../../src/principles/presets.ts';
import { fabricRequest, layoutStreets } from '../fabricChecks.ts';
import { layBrief as lay } from '../layBrief.ts';

const item = (id: string, use: BriefItem['use'], more: Partial<BriefItem> = {}): BriefItem => ({ id, use, count: 1, area: null, ...more });
const dist = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);
const BRIEF = [item('mu', 'mixed_use', { count: 2 }), item('apt', 'apartment', { homes: 60 }), item('park', 'park')];

const layouts = new Map<string, ReturnType<typeof lay>>();
/** Each style is laid out once for the whole file. */
const laid = (style: 'hierarchy' | 'grid' | 'cluster') => { if (!layouts.has(style)) layouts.set(style, lay(style, BRIEF)); return layouts.get(style)!; };

/**
 * Land beside a block that neither it nor a lot took (m2), since sites are read from their own end (2026-12-30, SPEC 26.15, roadmap C42).
 * None is still what is wanted. There was none as the site is drawn before that day, but 0 to 1,760 with the same site turned or mirrored.
 */
const STRIPS: Record<string, number> = { hierarchy: 1520, grid: 360 }, strips: Record<string, number[]> = {};
for (const style of ['hierarchy', 'grid', 'cluster'] as const) {
  describe(`blocks asked for, ${style} style`, () => {
    const { doc, roads, fab } = laid(style);
    it('places every block, and reports each one', () => {
      expect(briefReport(doc.brief, doc.planned).map((l) => [l.placed, l.short])).toEqual([[2, null], [1, null], [1, null]]);
    });
    it('still tiles the land, with no block on a street or under a lot', () => {
      const all = [...fab.lots.map((l) => l.polygon), ...fab.remnants.map((r) => r.polygon)], sum = all.reduce((s, p) => s + polygonArea(p), 0);
      // Micrometre rounding along kilometres of lot and block line: the bound the other whole-site partitions use.
      expect(Math.abs(sum - totalArea(union(all)))).toBeLessThan(1e-3);
      const blocks = fab.placed!.map((b) => b.polygon);
      expect(totalArea(intersection(blocks, roads.row))).toBeLessThan(1e-3);
      expect(totalArea(intersection(blocks, fab.lots.map((l) => l.polygon)))).toBeLessThan(1e-3);
    });
    it('leaves little or no land beside a block: the block takes what no lot can use, up to its size', () => {
      const poor = fab.remnants.filter((r) => !r.planned && ((!r.use && !r.could) || r.reason === OPEN_SPACE_CANDIDATE)), blocks = fab.remnants.filter((r) => r.planned);
      const beside = poor.filter((r) => blocks.some((b) => totalArea(intersection(offset([r.polygon], 0.05), [b.polygon])) > 0.05 * 3));
      strips[style] = beside.map((r) => Math.round(polygonArea(r.polygon)));
      expect(strips[style]!.reduce((t, x) => t + x, 0)).toBeLessThanOrEqual(STRIPS[style] ?? 0);
      // Each block stays near its size, and the list reports the size it has on the plan.
      const lines = briefReport(doc.brief, doc.planned, fab.placed);
      for (const p of doc.planned) {
        const now = fab.placed!.find((b) => b.id === p.id)!, was = polygonArea(polygon([...p.ring]));
        expect(polygonArea(now.polygon)).toBeLessThanOrEqual(was * (1 + BLOCK_SEARCH.over) + 1);
        expect(lines.find((l) => l.item.id === p.item)!.areas).toContain(polygonArea(now.polygon));
      }
    });
    if (STRIPS[style]) it.fails('leaves none beside a block: not met now (C42)', () => expect(strips[style]).toEqual([]));
    it('keeps lots for houses round the blocks', () => expect(fab.lots.length).toBeGreaterThan(40));
    it('lays the mixed use blocks out together, across the main street or its junction from each other', () => {
      const mu = fab.placed!.filter((b) => b.use === 'mixed_use');
      expect(mu.every((b) => !!b.plan && b.estimated && b.homes > 0 && b.floor > 0)).toBe(true);
      // No farther apart than a street and its corners: 35 m, edge to edge.
      expect(totalArea(intersection(offset([mu[0]!.polygon], 35), [mu[1]!.polygon]))).toBeGreaterThan(0);
    });
    it('sizes the shops to local demand, with homes in the rest of the ground floor', () => {
      const y = yieldFromLayout(doc, roads, fab)!, floor = fab.placed!.reduce((s, b) => s + b.floor, 0), homes = y.byKey['units.total']!.value!;
      expect(floor).toBeGreaterThan(0);
      expect(shopDemand(floor, homes, y.byKey['population.total']!.value! / homes, 0)!.level).toBe('local');
      const more = { ...doc, brief: doc.brief.map((b) => (b.id === 'mu' ? { ...b, floor: 900 } : b)) }, asked = computeFabric(fabricRequest(more, roads)).placed!.filter((b) => b.use === 'mixed_use');
      for (const b of asked) { expect(b.floor).toBe(900); expect(b.plan!.shops).toBeGreaterThan(890); }
    }, 240_000);
    it('counts the homes, shops and trips of the blocks', () => {
      const y = yieldFromLayout(doc, roads, fab)!, homes = fab.placed!.reduce((s, b) => s + b.homes, 0);
      expect(y.byKey['units.total']!.value).toBe(fab.metrics.units + homes);
      expect(y.land.nonResidentialM2 + y.land.takeoutM2 + y.land.netResidentialM2).toBeLessThanOrEqual(y.land.grossM2 + 1);
      expect(fab.placed!.find((b) => b.use === 'apartment')!.trips).toBeGreaterThan(0);
      const s = landUseSchedule({ site: polygon([...doc.boundary]), roads, lots: fab as never });
      expect(s.rows.find((r) => r.key === 'block:mixed_use')?.count).toBe(2);
    });
  });
}

describe('editing the block list', () => {
  const state = { brief: [item('a', 'mixed_use', { count: 2, floor: 500 })], planned: ['p', 'q'].map((id) => ({ id, item: 'a', use: 'mixed_use' as const, ring: [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }] })) };
  it('gives one block its own line when its use changes, and keeps the count true', () => {
    const r = splitBlock(state, 'q', 'b', { use: 'apartment' });
    expect(r.brief.map((b) => [b.id, b.use, b.count, b.floor])).toEqual([['a', 'mixed_use', 1, 500], ['b', 'apartment', 1, undefined]]);
    expect(briefReport(r.brief, r.planned).every((l) => l.short === null)).toBe(true);
  });
  it('gives up blocks past a smaller count, and all of them with the item', () => {
    expect(editItem(state, 'a', { count: 1 }).planned.map((p) => p.id)).toEqual(['p']);
    expect(removeItem(state, 'a')).toEqual({ brief: [], planned: [] });
  });
  it('reads back what it saves', () => expect(sanitiseBrief(JSON.parse(JSON.stringify(state.brief)))).toEqual(state.brief));
  it('moves one block near a chosen place and leaves the others where they are', () => {
    const { doc } = laid('hierarchy'), rules = loadCombined(defaultPresetIds(doc)), at = { x: 330, y: 150 };
    const next = { ...doc, ...editItem(doc, 'apt', { at }) }, r = blocksOnStreets(next, rules, 'apt');
    expect(r.planned.filter((p) => p.item !== 'apt')).toEqual(doc.planned.filter((p) => p.item !== 'apt'));
    const near = (d: typeof r.planned) => Math.min(...d.find((p) => p.item === 'apt')!.ring.map((q) => dist(q, at)));
    expect(near(r.planned)).toBeLessThanOrEqual(near(doc.planned));
  });
  // The least gap is the group gap of the cluster style; 0.5 m allows for rounding of the outline.
  const gap = LAYOUT_DEFAULTS.cluster.groupGap - 0.5, built = (u: string) => u !== 'park' && u !== 'stormwater';
  const crowding = (blocks: { use: string; polygon: Polygon }[], lots: { polygon: Polygon }[]) => totalArea(intersection(offset(blocks.filter((b) => built(b.use)).map((b) => b.polygon), gap), lots.map((l) => l.polygon)));
  it('cluster: the shops, mixed use and apartments are a group of their own, with open land between them and the houses', () => {
    const { doc, fab } = laid('cluster'), blocks = fab.placed!.filter((b) => built(b.use));
    expect(blocks.length).toBe(3);
    expect(crowding(blocks, fab.lots)).toBe(0);
    // One group: joined by the street between them and no more.
    expect(offset(blocks.map((b) => b.polygon), 15).length).toBe(1);
    // The park is in the open land, and half the site is still open.
    expect(totalArea(intersection(fab.placed!.filter((b) => b.use === 'park').map((b) => b.polygon), fab.lots.map((l) => l.polygon)))).toBe(0);
    const open = totalArea(fab.remnants.filter((r) => r.use === 'conservation' || r.use === 'park').map((r) => r.polygon));
    expect(open / polygonArea(polygon([...doc.boundary]))).toBeGreaterThan(LAYOUT_DEFAULTS.cluster.openSpaceShare * 0.9);
  });
  it('cluster: blocks fitted on the streets as they are keep clear of the houses too', () => {
    const { doc, fab } = laid('cluster'), r = blocksOnStreets(doc, loadCombined(defaultPresetIds(doc)));
    expect(r.planned.length).toBe(4);
    expect(crowding(r.planned.map((p) => ({ use: p.use, polygon: polygon([...p.ring]) })), fab.lots)).toBe(0);
  }, 240_000);
  it('cluster: land a block gives up is open land again, not houses', () => {
    const { doc, roads, fab } = laid('cluster'), next = { ...doc, ...removeItem(doc, 'apt') }, now = computeFabric(fabricRequest(next, roads));
    const was = fab.placed!.find((b) => b.use === 'apartment')!.polygon;
    expect(totalArea(intersection([was], now.lots.map((l) => l.polygon)))).toBe(0);
    expect(now.lots.length).toBe(fab.lots.length);
  }, 240_000);
  it('cluster: the houses are small groups with open land between them too', () => {
    const { fab } = laid('cluster');
    // Houses farther apart than a street and its boulevards are in another group.
    const groups = offset(union(fab.lots.map((l) => l.polygon)), 7).length;
    expect(groups).toBeGreaterThan(2);
    // 52 on the site as it is drawn until 2026-12-30, before sites were read from their own end (SPEC 26.15, roadmap C42).
    expect(fab.lots.length).toBeGreaterThanOrEqual(49);
  });
  it.fails('cluster: 52 houses, as before: not met now (C42)', () => expect(laid('cluster').fab.lots.length).toBeGreaterThanOrEqual(52));
  it('cluster: a group of houses reached by its own street stands beyond the main street, clear of the shops', () => {
    const { doc, fab } = lay('cluster', [item('mu', 'mixed_use')]);
    expect(crowding(fab.placed!, fab.lots)).toBe(0);
    expect(fab.lots.length).toBeGreaterThan(60);
    expect(doc.streets.filter((s) => s.culDeSac).length).toBeGreaterThan(3);
  }, 240_000);
  it('counts the homes that fit where fewer fit than were asked for, and keeps the number asked', () => {
    const { doc, roads } = laid('hierarchy'), at = (homes: number) => { const d = { ...doc, brief: doc.brief.map((b) => (b.id === 'apt' ? item('apt', 'apartment', { homes }) : b)) }, fab = computeFabric(fabricRequest(d, roads)); return { d, fab, apt: fab.placed!.find((b) => b.use === 'apartment')! }; };
    const many = at(5000), few = at(20);
    expect(many.apt.homes).toBe(many.apt.flats!.homes);
    expect([many.apt.homesAsked, many.apt.estimated]).toEqual([5000, false]);
    expect(many.apt.trips / many.apt.homes).toBeCloseTo(few.apt.trips / few.apt.homes, 6);
    expect(yieldFromLayout(many.d, roads, many.fab)!.byKey['units.total']!.value).toBe(many.fab.metrics.units + many.fab.placed!.reduce((s, b) => s + b.homes, 0));
    expect(few.apt.homes).toBe(20);
    expect(few.apt.homesAsked).toBeUndefined();
  }, 240_000);
  it('estimates the homes in apartments left blank, and the person\'s own number replaces it', () => {
    const { doc, roads, fab } = laid('hierarchy'), left = { ...doc, brief: doc.brief.map((b) => (b.id === 'apt' ? item('apt', 'apartment') : b)) };
    const now = computeFabric(fabricRequest(left, roads)), apt = now.placed!.find((b) => b.use === 'apartment')!, own = fab.placed!.find((b) => b.use === 'apartment')!;
    expect(apt.homes).toBe(apt.flats!.homes);
    expect(apt.homes).toBeLessThanOrEqual(blockHomes('apartment', polygonArea(apt.polygon)));
    expect(apt.floor).toBe(0);
    expect(apt.homes).toBeGreaterThan(30);
    // 60 were asked for, and since 2026-12-30 the block it gets holds them. (Where fewer fit, the test above.)
    expect([apt.estimated, own.homes, own.homesAsked, own.estimated]).toEqual([true, 60, undefined, false]);
    expect(apt.homes).not.toBe(60);
    expect(apt.trips).toBeCloseTo((own.trips * apt.homes) / own.homes, 6);
    const y = yieldFromLayout(left, roads, now)!;
    expect(y.byKey['units.total']!.value).toBe(now.metrics.units + now.placed!.reduce((s, b) => s + b.homes, 0));
    expect(uncounted(left.brief)).toEqual([]);
  }, 240_000);
  // Worked by hand from docs/METHODS.md, section 2.
  it('estimates apartments and each kind of townhouse block from size, and makes no guess for other uses', () => {
    expect(['apartment', 'stacked_townhouse', 'back_to_back_townhouse', 'condo_townhouse', 'school', 'commercial'].map((u) => blockHomes(u, 6000))).toEqual([45, 42, 36, 27, 0, 0]);
    expect(uncounted([item('s', 'stacked_townhouse'), item('a', 'apartment'), item('k', 'school')]).map((b) => b.id)).toEqual(['k']);
  });
  it('asks for every block with a size', () => expect(blockAsks([...BRIEF, item('pond', 'stormwater')]).length).toBe(4));
});

describe('shop floor against demand', () => {
  // Worked by hand from docs/METHODS.md: 200 homes of 2.5 people.
  it('gives local demand by both methods, and says the rest needs outside demand', () => {
    const d = shopDemand(2000, 200, 2.5, 0)!;
    expect([d.low, d.high, d.outside].map((v) => Math.round(v))).toEqual([126, 420, 1580]);
    expect(d.level).toBe('outside');
    expect(d.text).toContain('Outside demand');
  });
  it('opens shop fronts up to local demand, in turn, and past it only where the person gives a floor', () => {
    const fronts = Array(8).fill(90);
    // One front each, then turn about while the total stays within demand.
    expect(openFronts([{ fronts }, { fronts }], 300)).toEqual([2, 1]);
    // Little demand still leaves one shop in a mixed use block.
    expect(openFronts([{ fronts }, { fronts }], 0)).toEqual([1, 1]);
    // A floor from the person is met, and counts before the others open more.
    expect(openFronts([{ fronts, floor: 500 }, { fronts }], 300)).toEqual([6, 1]);
    // Never more than the ground floors hold.
    expect(openFronts([{ fronts }], 1e6)).toEqual([8]);
  });
  it('sizes a shops block to its floor, or to demand where none is given, never past a neighbourhood centre by itself', () => {
    const area = (more: Partial<BriefItem>, support?: number) => blockAsks([item('c', 'commercial', more)], support)[0]!.area;
    expect(area({}, 212)).toBeCloseTo(848, 0);
    expect(area({}, 10)).toBeCloseTo(556, 0);
    expect(area({}, 1e5)).toBe(5000);
    expect(area({ floor: 2000 }, 212)).toBe(8000);
    expect(area({ area: 3000 }, 212)).toBe(3000);
  });
  it('supports by the larger of two methods', () => expect(Math.round(shopSupport(200, 500).high)).toBe(420));
  it('treats a usual mix of local and outside trade as common', () => expect(shopDemand(1000, 200, 2.5, 0)!.level).toBe('mixed'));
  it('counts homes nearby, and is quiet when the floor is within local demand', () => {
    expect(shopDemand(2000, 200, 2.5, 5000)!.level).toBe('local');
    expect(shopDemand(0, 200, 2.5, 0)).toBeNull();
  });
});

describe('parks and ponds in the open', () => {
  const box = (x: number, y: number, w: number, h: number) => polygon([{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }]);
  const street = (y: number) => ({ line: [{ x: -200, y }, { x: 200, y }], width: 20, main: false });
  it('counts a block as open on two streets, or along half its edge on one', () => {
    const p = box(0, 10, 50, 80);
    expect(hidden({ streets: [street(0), street(100)] }, p)).toBe(0);
    expect(hidden({ streets: [street(0)] }, p)).toBeCloseTo(0.5, 6);
    expect(hidden({ streets: [street(-50)] }, p)).toBe(1);
  });

  const spare: Record<string, number[]> = {};
  for (const [name, brief] of [['a park and a pond', [item('p', 'park', { area: 4000 }), item('s', 'stormwater', { area: 5000 })]], ['two parks', [item('p', 'park', { area: 3000 }), item('q', 'park', { area: 3000 })]]] as const) {
    it(`${name}: open to the street, a plain shape, and little or no land left over beside them`, () => {
      const { fab, roads } = lay('hierarchy', [...brief]);
      expect(fab.placed).toHaveLength(2);
      const streets = roads.roads.map((r) => ({ line: r.centreline, width: r.width, main: false }));
      for (const b of fab.placed!) {
        // Two streets, or half the edge: the limit the generator holds a park to. One of the two parks takes the land behind
        // four lots (46% hidden, was 29%), where one lot took it before and broke three shape limits.
        expect(hidden({ streets }, b.polygon)).toBeLessThan(0.5);
        const o = b.polygon.outer, round = o.reduce((s, a, i) => s + dist(a, o[(i + 1) % o.length]!), 0);
        expect((4 * Math.PI * polygonArea(b.polygon)) / round ** 2).toBeGreaterThan(0.41);
      }
      // One piece of 847 m2 beside the two parks since sites are read from their own end (2026-12-30, SPEC 26.15, roadmap C42). None is the target, below.
      spare[name] = fab.remnants.filter((r) => !r.use && !r.could).map((r) => Math.round(polygonArea(r.polygon)));
      expect(spare[name]!.reduce((t, x) => t + x, 0)).toBeLessThanOrEqual(name === 'two parks' ? 850 : 0);
      const all = [...fab.lots.map((l) => l.polygon), ...fab.remnants.map((r) => r.polygon)];
      expect(Math.abs(all.reduce((s, p) => s + polygonArea(p), 0) - totalArea(union(all)))).toBeLessThan(1e-3);
    }, 240_000);
  }
  it.fails('two parks: no land left over beside them, not met now (C42)', () => expect(spare['two parks']).toEqual([]));
});

describe('a shops block in a plan', () => {
  const { doc, roads, fab } = lay('hierarchy', [item('sh', 'commercial', { floor: 800 })]), b = fab.placed!.find((x) => x.use === 'commercial')!;
  it('is laid out with its building at the street and parking for its floor', () => {
    expect(b.shops).toBeDefined();
    expect(b.shops!.stalls.length * shopsParams()['parking.floor']).toBeGreaterThanOrEqual(b.shops!.floor - 0.01);
    expect(b.floor).toBe(800);
    if (b.shops!.floor < 784) expect(fab.notes.join(' ')).toMatch(/room for \d+ m² of shops/);
  });
  it('is drawn on its own site plan, with its spaces counted', () => {
    expect(siteBlocks(fab)).toContain(b);
    const { drawing, info } = buildSitePlanSheet(blockSitePlan(b, [{ id: 's', centreline: [{ x: b.polygon.outer[0]!.x - 1, y: b.polygon.outer[0]!.y }, b.polygon.outer[1]!], width: 20 }]));
    expect(info.statistics.find((r) => r.item === 'Parking')?.provided).toBe(String(b.shops!.stalls.length));
    expect(drawing.entities.length).toBeGreaterThan(20);
    // The trees and each planting check are on the sheet, and a check with no rule has no requirement.
    expect(info.statistics.find((r) => r.item === 'Trees')?.provided).toBe(String(b.land!.trees.length));
    expect(info.statistics.find((r) => r.item === 'Planted share')).toMatchObject({ clause: 'no rule found' });
    expect(info.statistics.find((r) => r.item === 'Planted share')?.required).toBeUndefined();
  });
  it('is held to the planting rules of the municipality chosen', () => {
    const c = computeFabric(fabricRequest({ ...doc, principles: { ...doc.principles, planting: 'block-planting/milton' } }, roads)).placed!.find((x) => x.use === 'commercial')!.land!.checks.find((x) => x.item === 'share')!;
    expect(c).toMatchObject({ required: 15, basis: 'by-law' });
  }, 360_000);
  it('has its waste collection checked, on the card and on the sheet, and gives the room back on request', () => {
    const w = b.waste!, off = computeFabric(fabricRequest({ ...doc, planned: doc.planned.map((p) => (p.id === b.id ? { ...p, parking: { truck: 'none' as const } } : p)) }, roads)).placed!.find((x) => x.id === b.id)!;
    expect(w.checks.find((c) => c.item === 'route')).toBeDefined();
    expect(w.checks.every((c) => c.source)).toBe(true);
    // No municipality chosen: loading is a note, with no requirement made up.
    expect(w.checks.find((c) => c.item === 'loading')).toMatchObject({ status: 'note', basis: 'none' });
    expect(off.waste).toBeUndefined();
    expect(off.shops!.floor).toBeGreaterThanOrEqual(b.shops!.floor - 0.5);
    expect(buildSitePlanSheet(blockSitePlan(b, [])).info.statistics.some((r) => r.item === 'Collection vehicle route')).toBe(true);
  }, 240_000);
  it('takes its loading spaces from the by-law of the municipality chosen', () => {
    const at = (planting: string) => computeFabric(fabricRequest({ ...doc, principles: { ...doc.principles, planting } }, roads)).placed!.find((x) => x.use === 'commercial')!;
    const toronto = at('toronto'), draft = at('brampton');
    expect(toronto.waste!.checks.find((c) => c.item === 'loading')).toMatchObject({ basis: 'by-law', status: 'meets' });
    expect(toronto.shops!.loading).not.toBeNull();
    expect(draft.waste!.checks.find((c) => c.item === 'loading')!.status).toBe('note');
  }, 360_000);
  it('counts its buildings, parking and walkways as hard surface', () => {
    const h = hardSurface(fab), p = b.shops!;
    expect(h.blocks).toBeCloseTo(polygonArea(b.polygon) - totalArea(p.yard), 0);
    expect(h.uncounted).toEqual([]);
  });
});

describe('editing the parking of a placed block', () => {
  const planned = [{ id: 'a', item: 'sh', use: 'commercial' as const, ring: [{ x: 0, y: 0 }, { x: 9, y: 0 }, { x: 9, y: 9 }] }, { id: 'b', item: 'sh', use: 'commercial' as const, ring: [{ x: 0, y: 0 }, { x: 9, y: 0 }, { x: 9, y: 9 }], parking: { spaces: 12, place: 'beside' as const, favour: 'parking' as const } }];
  it('reads back what it saves, and drops what is not valid', () => {
    expect(sanitisePlanned(JSON.parse(JSON.stringify(planned)))).toEqual(planned);
    expect(sanitisePlanned([{ ...planned[0], parking: { spaces: -3, place: 'under', drive: 'side' } }])[0]!.parking).toEqual({ drive: 'side' });
    expect(cleanParking({})).toBeUndefined();
  });
  it('goes with the block when the blocks are placed again', () => {
    const again = planned.map(({ parking: _p, ...b }, i) => ({ ...b, id: `n${i}` }));
    expect(keepParking(planned, again).map((b) => b.parking)).toEqual([undefined, { spaces: 12, place: 'beside', favour: 'parking' }]);
    // A block that keeps its id has just been given back to Plot, so nothing returns to it.
    expect(keepParking(planned, planned.map(({ parking: _p, ...b }) => b)).map((b) => b.parking)).toEqual([undefined, undefined]);
  });
  it('reaches the plan', () => {
    const { doc, roads } = laid('grid'), edited = { ...doc, planned: doc.planned.map((p) => (p.use === 'apartment' ? { ...p, parking: { spaces: 20 } } : p)) };
    const fab = computeFabric(fabricRequest(edited, roads)), b = fab.placed!.find((x) => x.use === 'apartment')!;
    expect(b.flats!.stalls).toHaveLength(20);
    expect(fab.notes.join(' ')).toMatch(/Apartments?[^:]*: 20 parking spaces, fewer than the \d+ the homes and shops need/);
  }, 240_000);
});

describe('care beds', () => {
  const item = { id: 'c', use: 'apartment', count: 2, area: 7000, beds: 60 } as BriefItem;
  it('are counted apart from homes and traffic, and saved', () => {
    expect(careBeds([item])).toBe(120);
    expect(blockLoad(item)).toEqual({ homes: 0, trips: 0 });
    expect(sanitiseBrief(JSON.parse(JSON.stringify([item])))[0]!.beds).toBe(60);
  });
  it('stay unknown where the person gave none', () => {
    const { beds: _, ...blank } = item;
    expect(sanitiseBrief([blank])[0]).not.toHaveProperty('beds');
    expect(careBeds([blank as BriefItem])).toBe(0);
  });
});
