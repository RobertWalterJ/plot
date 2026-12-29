import { describe, expect, it } from 'vitest';
import { pt } from '../../src/geometry/index.ts';
import { compare } from '../../src/core/index.ts';
import { arcThrough } from '../../src/app/arc.ts';
import { defaultPresetIds, freshDoc, migrateDoc, removeReliefRule, setReliefDefault, setReliefRule } from '../../src/app/docmodel.ts';
import { frontageRange } from '../../src/app/frontage.ts';
import { loadCombined } from '../../src/app/rulesets.ts';
import { addScenario, deleteScenario, duplicateScenario, loadScenarios, persistScenarios, renameScenario } from '../../src/app/scenarios.ts';
import { SAMPLE_SUBDIVISION_SITE, SAMPLE_SUBDIVISION_STREETS } from '../../src/app/sample.ts';
import { computeScenario } from '../../src/app/subdivide.ts';
import { makeRoot } from '../../src/app/docmodel.ts';
import { setAllBlocks, setZoneMode } from '../../src/app/docmodel.ts';
import { pickZone } from '../../src/app/streets.ts';
import { rect } from '../../src/geometry/index.ts';
import { computeRoads } from '../../src/app/subdivide.ts';
import { polygon } from '../../src/geometry/index.ts';
import { syncBlocks, bindingFor } from '../../src/app/docmodel.ts';
import { useStore } from '../../src/app/store.ts';

describe('arcThrough', () => {
  const a = pt(0, 0), b = pt(30, 20), c = pt(60, 0);
  const arc = arcThrough(a, b, c, 2);
  // Circle through a, b, c: centre (30, cy) with 30^2 + cy^2 = (20 - cy)^2.
  const cy = (400 - 900) / 40, r = 20 - cy;

  it('keeps the end points exact', () => {
    expect(arc[0]).toEqual(a);
    expect(arc[arc.length - 1]).toEqual(c);
  });
  it('puts every point on the circle', () => {
    for (const p of arc) expect(Math.hypot(p.x - 30, p.y - cy)).toBeCloseTo(r, 9);
  });
  it('spaces points at most 2 m apart', () => {
    for (let i = 1; i < arc.length; i++) expect(Math.hypot(arc[i]!.x - arc[i - 1]!.x, arc[i]!.y - arc[i - 1]!.y)).toBeLessThanOrEqual(2 + 1e-9);
    expect(arc.length).toBeGreaterThan(30);
  });
  it('passes through the clicked point (on the side of it)', () => {
    const near = Math.min(...arc.map((p) => Math.hypot(p.x - b.x, p.y - b.y)));
    expect(near).toBeLessThan(1.01);
    expect(Math.max(...arc.map((p) => p.y))).toBeGreaterThan(19); // bulges up, not around the long way
  });
  it('bulges the other way when the through point is on the other side', () => {
    const down = arcThrough(a, pt(30, -20), c, 2);
    expect(Math.min(...down.map((p) => p.y))).toBeLessThan(-19);
  });
  it('gives a straight line for collinear points', () => {
    expect(arcThrough(a, pt(10, 0), c, 2)).toEqual([a, c]);
  });
  it('handles an arc of more than a half circle', () => {
    const big = arcThrough(pt(10, 0), pt(0, 10), pt(0, -10), 2);
    for (const p of big) expect(Math.hypot(p.x, p.y)).toBeCloseTo(10, 9);
    expect(Math.min(...big.map((p) => p.x))).toBeLessThan(-9.9);
  });
});

describe('scenario store', () => {
  const mem = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), m }; };
  it('saves, renames, duplicates and deletes, with unique names', () => {
    const d = freshDoc();
    let list = addScenario([], 'As of right', d);
    list = addScenario(list, 'As of right', d);
    expect(list.map((s) => s.name)).toEqual(['As of right', 'As of right 2']);
    list = addScenario(list, '  ', d);
    expect(list[2]!.name).toBe('Version 3'); // Scenarios are called versions in the app (SPEC 24.8).
    list = renameScenario(list, list[0]!.id, 'Base');
    expect(list[0]!.name).toBe('Base');
    expect(renameScenario(list, list[0]!.id, '   ')[0]!.name).toBe('Base');
    list = duplicateScenario(list, list[0]!.id);
    expect(list[3]!.name).toBe('Base copy');
    expect(list[3]!.id).not.toBe(list[0]!.id);
    list = deleteScenario(list, list[1]!.id);
    expect(list).toHaveLength(3);
  });
  it('snapshots are independent of later edits', () => {
    const d = freshDoc();
    const list = addScenario([], 'A', d);
    d.params.islandEvery = 99;
    expect(list[0]!.snapshot.params.islandEvery).not.toBe(99);
  });
  it('round-trips through a plot: prefixed key and ignores junk', () => {
    const s = mem();
    persistScenarios(addScenario([], 'A', freshDoc()), s);
    expect([...s.m.keys()].every((k) => k.startsWith('plot:'))).toBe(true);
    expect(loadScenarios(s)).toHaveLength(1);
    s.setItem('plot:scenarios', '{nope');
    expect(loadScenarios(s)).toEqual([]);
    expect(loadScenarios(undefined)).toEqual(expect.any(Array));
  });
});

describe('relief threshold edits', () => {
  it('sets and clears the default and per-rule limits', () => {
    const doc = freshDoc();
    const r1 = setReliefDefault(doc.relief, 'percent', 20);
    expect(r1.default.percent).toBe(20);
    expect(setReliefDefault(r1, 'absolute', undefined).default).toEqual({ percent: 20 });
    const r2 = setReliefRule(r1, 'lot.frontage.min', 'absolute', 1.5);
    expect(r2.byRule['lot.frontage.min']).toEqual({ absolute: 1.5 });
    expect(removeReliefRule(r2, 'lot.frontage.min').byRule).toEqual({});
    expect(doc.relief.byRule).toEqual({}); // original untouched
  });
  it('old saves get the default limits and the depth default', () => {
    const d = migrateDoc({ boundary: [] } as never);
    expect(d.maxLotDepth).toBe(45);
    expect(d.relief.default.percent).toBeGreaterThan(0);
    expect(migrateDoc({ maxLotDepth: null } as never).maxLotDepth).toBeNull();
  });
});

describe('frontage slider range', () => {
  const rules = loadCombined(defaultPresetIds(freshDoc()));
  const detached = freshDoc().lotMix.typologies[0]!;
  it('runs from the by-law minimum to twice it, with its clause', () => {
    const r = frontageRange(rules, detached, false)!;
    expect(r.min).toBe(12);
    expect(r.lo).toBe(12);
    expect(r.hi).toBe(24);
    expect(r.citation.clause).toBe('10.20.30.20(1)(B)');
  });
  it('reaches down to half the minimum in relief mode', () => {
    const r = frontageRange(rules, detached, true)!;
    expect([r.lo, r.min, r.hi]).toEqual([6, 12, 24]);
  });
});

describe('scenario comparison (Phase 3 acceptance on the sample site)', () => {
  const base = () => {
    const doc = freshDoc();
    doc.mode = 'subdivision';
    doc.boundary = SAMPLE_SUBDIVISION_SITE;
    doc.streets = SAMPLE_SUBDIVISION_STREETS;
    const roads = computeRoads({ site: polygon(doc.boundary), streets: doc.streets, binding: bindingFor(doc, doc.zones.id), minBlockArea: 100 });
    doc.zones = setAllBlocks(syncBlocks(makeRoot(doc.boundary, 'subdivision'), doc.boundary, roads.blocks), 'lot_fabric');
    return doc;
  };
  it('reduced frontage in relief gives more units and deviations', () => {
    const a = base();
    const b = base();
    b.zones = setZoneMode(b.zones, b.zones.id, 'relief');
    b.lotMix = { ...b.lotMix, typologies: b.lotMix.typologies.map((t) => (t.kind === 'detached' ? { ...t, targetFrontage: 10 } : t)) };
    const rows = compare([computeScenario(a), computeScenario(b)]);
    const units = rows.find((r) => r.measure === 'units')!;
    expect(units.deltas[1]).toBeGreaterThan(0);
    expect(rows.find((r) => r.measure === 'deviations')!.deltas[1]).toBeGreaterThan(0);
    expect(rows.find((r) => r.measure === 'road area (m2)')!.deltas[1]).toBeCloseTo(0, 6);
    expect(rows.find((r) => r.measure === 'parking stalls')).toBeDefined();
  }, 20_000); // two whole layouts: about 3 to 5 s on a slow machine
});

describe('store: placing street points', () => {
  it('turns curve clicks into a densified arc', () => {
    const s = useStore.getState();
    s.reset();
    s.startStreet();
    s.placeStreetPoint(pt(0, 0), false);
    s.placeStreetPoint(pt(30, 20), true); // through point
    expect(useStore.getState().streetVia).toEqual(pt(30, 20));
    expect(useStore.getState().streetDraft).toHaveLength(1);
    s.placeStreetPoint(pt(60, 0), false); // end point completes the arc
    const d = useStore.getState().streetDraft!;
    expect(useStore.getState().streetVia).toBeNull();
    expect(d.length).toBeGreaterThan(30);
    expect(d[d.length - 1]).toEqual(pt(60, 0));
    s.cancelStreet();
  });
});

describe('picking remnants', () => {
  it('finds a remnant when there is no lot under the point', () => {
    const blocks = [{ ...makeRoot([pt(0, 0), pt(10, 0), pt(10, 10), pt(0, 10)]), id: 'b', kind: 'block' as const, geometry: rect(0, 0, 10, 10) }];
    const hit = pickZone(pt(5, 5), [], blocks, [{ polygon: rect(4, 4, 6, 6) }]);
    expect(hit.remnant).toBe(0);
    expect(hit.block?.id).toBe('b');
    expect(pickZone(pt(1, 1), [], blocks, [{ polygon: rect(4, 4, 6, 6) }]).remnant).toBeUndefined();
  });
});
