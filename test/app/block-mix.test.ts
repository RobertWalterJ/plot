/**
 * A block's own mix, from the person's numbers to the plan (SPEC Phase 17). Two lay-outs of the synthetic suburb: one with
 * a placed block that holds rows and apartments, one with a lot block cut to its own shares.
 */
import { describe, expect, it } from 'vitest';
import { polygon, polygonArea, totalArea, union } from '../../src/geometry/index.ts';
import { blockSitePlan } from '../../src/app/blockSitePlan.ts';
import { keepParking, sanitisePlanned, splitBlock, type BriefItem } from '../../src/app/brief.ts';
import { DEFAULTS } from '../../src/app/defaults.ts';
import { bindingFor, blockMixOf, centrelinesOf, defaultPresetIds, setBlockMix, syncBlocks, type Doc } from '../../src/app/docmodel.ts';
import { hardSurface } from '../../src/app/gradeRun.ts';
import { curvedStreets } from '../../src/app/pattern.ts';
import { loadCombined, roadClasses } from '../../src/app/rulesets.ts';
import { SAMPLE_SUBURB_ACCESS, SAMPLE_SUBURB_SITE } from '../../src/app/sample.ts';
import { computeFabric, computeRoads } from '../../src/app/subdivide.ts';
import { zone } from '../../src/core/zones.ts';
import { heldFault } from '../fabricChecks.ts';
import type { BlockMix } from '../../src/principles/blockParts.ts';
import { findPattern } from '../../src/principles/presets.ts';
import { rect } from '../../src/geometry/index.ts';
import { fabricRequest, layoutStreets, reviewFault } from '../fabricChecks.ts';

const brief: BriefItem[] = [{ id: 't', use: 'condo_townhouse', count: 1, area: 11000 }];
const base = () => {
  const start = layoutStreets([...SAMPLE_SUBURB_SITE], 'propose', 'curvilinear', 'grid', SAMPLE_SUBURB_ACCESS).doc;
  const ask: Doc = { ...start, brief, openSpace: [], streets: [] }, ids = defaultPresetIds(ask), r = curvedStreets(ask, findPattern('curvilinear')!, loadCombined(ids), roadClasses(ids));
  const doc: Doc = { ...ask, streets: r.streets, openSpace: r.openSpace, planned: r.planned, ...(r.frame ? { frame: r.frame } : {}) }, roads = computeRoads({ site: polygon([...doc.boundary]), streets: centrelinesOf(doc.streets), binding: bindingFor(doc, doc.zones.id), minBlockArea: DEFAULTS.minBlockArea });
  return { doc, roads };
};

describe('the building mix of a placed block', () => {
  const { doc, roads } = base();
  const fab = computeFabric(fabricRequest({ ...doc, planned: doc.planned.map((p) => ({ ...p, mix: { basis: 'homes' as const, parts: { condo_townhouse: 30, stacked_townhouse: 20, apartment: 50 } } })) }, roads));
  const b = fab.placed![0]!;
  it('holds rows and apartments, and is still one block on the plan', () => {
    expect(fab.remnants.filter((r) => r.planned === b.id)).toHaveLength(1);
    expect(b.town!.homes).toBeGreaterThan(0);
    expect(b.flats!.homes).toBeGreaterThan(0);
    expect(b.homes).toBe(b.town!.homes + b.flats!.homes);
    expect(b.mix!.lines.reduce((s, l) => s + l.homes, 0)).toBe(b.homes);
    expect(b.mix!.lines.reduce((s, l) => s + l.share, 0)).toBeCloseTo(100, 6);
  });
  it('comes near what was asked, or says why not', () => {
    for (const l of b.mix!.lines) if (Math.abs(l.share - l.asked!) > DEFAULTS.mixTolerance) expect(b.mix!.short.length).toBeGreaterThan(0);
    expect(Math.abs(b.mix!.lines.find((l) => l.id === 'apartment')!.share - 50)).toBeLessThan(15);
  });
  it('covers its land once, buildings, paving, walks and open land together', () => {
    const land = b.land!, parts = [...b.town!.rows.map((r) => r.polygon), ...b.flats!.buildings.map((x) => x.polygon), ...b.town!.parking, ...b.flats!.parking, ...b.town!.walkways, ...b.flats!.walkways, ...b.town!.green, ...b.town!.yard, ...b.flats!.yard, ...land.racks, ...(land.transformer ? [land.transformer.pad] : []), ...(land.patio ? [land.patio] : [])];
    expect(Math.abs(totalArea(union(parts)) - polygonArea(b.polygon))).toBeLessThan(2e-2);
    expect(Math.abs(parts.reduce((s, p) => s + polygonArea(p), 0) - polygonArea(b.polygon))).toBeLessThan(2e-2);
  });
  it('reaches the site plan sheet and the hard surface with both kinds', () => {
    const sheet = blockSitePlan(b, roads.roads);
    expect(sheet.buildings).toHaveLength(b.town!.rows.length + b.flats!.buildings.length);
    expect(sheet.spaces!.stalls).toHaveLength(b.town!.stalls.length + b.flats!.stalls.length);
    const h = hardSurface(fab), roofs = totalArea([...b.town!.rows.map((r) => r.polygon), ...b.flats!.buildings.map((x) => x.polygon)]);
    expect(h.blocks).toBeGreaterThan(roofs);
    expect(h.uncounted).toEqual([]);
  });
});

describe('the lot mix of a lot block', () => {
  const { doc, roads } = base(), plan = fabricRequest(doc, roads), plain = computeFabric(plan);
  const lotsOf = (b: string) => plain.lots.filter((l) => l.blockId === b).length, id = plan.blocks.map((b) => b.id).sort((a, b) => lotsOf(b) - lotsOf(a))[0]!;
  const kind = doc.lotMix.typologies.find((t) => t.kind === 'semi-detached')!.id, run = (mix: BlockMix) => computeFabric({ ...plan, blocks: plan.blocks.map((b) => (b.id === id ? { ...b, mix } : b)) });
  it('cuts that block to its own shares, every lot buildable, and leaves the other blocks as they were', () => {
    const fab = run({ basis: 'homes', parts: { [kind]: 100 } }), mine = fab.lots.filter((l) => l.blockId === id), r = fab.blockMix![id]!;
    expect(r.lines.find((l) => l.id === kind)!.share).toBeGreaterThan(80);
    expect(r.lines.reduce((s, l) => s + l.homes, 0)).toBe(mine.reduce((s, l) => s + l.units, 0));
    // Lot numbers move when one block changes, so faults elsewhere are matched by kind.
    expect(fab.validity.filter((v) => mine.some((l) => v.ref.split(' ').includes(l.id)))).toEqual([]);
    // One lot elsewhere may be left without its pair by the shift and be held, in red, for the person (SPEC 7.3).
    const held = fab.lots.filter((l) => l.status === 'action');
    expect(held.length).toBeLessThanOrEqual(1);
    // A corner too small for a pair may be left in red for the person where the block holds nothing else (2026-12-26: one, 193 m2).
    const red = fab.remnants.filter((r) => (r.kind ?? 'remnant') === 'remnant' && !r.use);
    expect(red.length).toBeLessThanOrEqual(1);
    expect(totalArea(red.map((r) => r.polygon))).toBeLessThan(200);
    // One lot elsewhere takes in leftover land and is marked for the person to look at, since sites are read from their own end (2026-12-30, SPEC 26.15).
    const added = fab.validity.filter((v) => v.kind !== 'unresolved' && !heldFault(fab.lots, v) && !plain.validity.some((p) => p.kind === v.kind));
    expect(added.filter((v) => !reviewFault(v))).toEqual([]);
    expect(new Set(added.map((v) => v.ref)).size).toBeLessThanOrEqual(1);
    expect(mine.filter((l) => l.status === 'action')).toEqual([]);
    const others = (f: typeof fab) => f.lots.filter((l) => l.blockId !== id).length;
    expect(Math.abs(others(fab) - others(plain))).toBeLessThan(others(plain) * 0.05);
  }, 240_000);
  it('comes to the number of homes asked for, or says why not', () => {
    const r = run({ basis: 'count', parts: { [kind]: 8 } }).blockMix![id]!, got = r.lines.find((l) => l.id === kind)!.homes;
    expect(Math.abs(got - 8)).toBeLessThanOrEqual(2);
    if (got !== 8) expect(r.short.length).toBeGreaterThan(0);
  }, 240_000);
});

describe('keeping a mix', () => {
  const ring = [{ x: 0, y: 0 }, { x: 9, y: 0 }, { x: 9, y: 9 }], mix = { basis: 'homes' as const, parts: { apartment: 40, condo_townhouse: 60 } }, planned = [{ id: 'a', item: 't', use: 'condo_townhouse' as const, ring, mix }];
  it('is saved, goes with a block placed again, and is dropped by a use that holds no homes', () => {
    expect(sanitisePlanned(JSON.parse(JSON.stringify(planned)))).toEqual(planned);
    expect(keepParking(planned, [{ id: 'n', item: 't', use: 'condo_townhouse', ring }])[0]!.mix).toEqual(mix);
    expect(splitBlock({ brief, planned }, 'a', 'x', { use: 'apartment' }).planned[0]!.mix).toEqual(mix);
    expect(splitBlock({ brief, planned }, 'a', 'x', { use: 'school' }).planned[0]!.mix).toBeUndefined();
  });
  it('stays with a lot block when streets change; a share goes to both halves, a number of homes to one', () => {
    const site = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 50 }, { x: 0, y: 50 }], halves = [rect(0, 0, 45, 50), rect(55, 0, 100, 50)];
    for (const [basis, both] of [['homes', 2], ['count', 1]] as const) {
      const one = zone('block', 'Block 1', rect(0, 0, 100, 50), { id: 'b1', program: { kind: 'lot_fabric' } }), root = setBlockMix(zone('site', 'Site', polygon(site), { children: [one] }), 'b1', { basis, parts: { semi: 10 } });
      const after = syncBlocks(root, site, halves).children;
      expect(after).toHaveLength(2);
      expect(after.filter((c) => blockMixOf(c)).length).toBe(both);
      expect(after.every((c) => c.program?.kind === 'lot_fabric')).toBe(true);
    }
  });
});
