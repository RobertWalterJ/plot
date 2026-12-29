import { describe, expect, it } from 'vitest';
import { polygon, pt, rect, polygonArea } from '../../src/geometry/index.ts';
import { effectiveBinding, find } from '../../src/core/zones.ts';
import {
  addStreet, addTypology, defaultMix, freshDoc, migrateDoc, moveStreetNode, overrideSource, removeStreet, removeStreetNode, removeTypology,
  setAllBlocks, setOverride, setProgram, setZoneMode, syncBlocks, makeRoot, defaultPresetIds,
} from '../../src/app/docmodel.ts';
import { SAMPLE_SUBDIVISION_SITE, SAMPLE_SUBDIVISION_STREETS } from '../../src/app/sample.ts';
import { computeFabric, computeRoads, type Binding } from '../../src/app/subdivide.ts';
import { useStore } from '../../src/app/store.ts';

const square = [pt(0, 0), pt(100, 0), pt(100, 100), pt(0, 100)];

describe('migrateDoc', () => {
  it('opens a save from before the zone tree as a parking project', () => {
    const old = { boundary: square, others: [], zoningId: 'toronto-569-2013/chapter-200-parking', accessId: 'ontario-191-11/accessible-parking', settings: { a: 'b' }, params: { islandEvery: 7 } };
    const d = migrateDoc(old as never);
    expect(d.mode).toBe('parking');
    expect(d.boundary).toEqual(square);
    expect(d.zoningId).toBe('toronto-569-2013'); // alias resolved
    expect(d.engineeringId).toBe('example/road-classes');
    expect(d.streets).toEqual([]);
    expect(d.zones.kind).toBe('site');
    expect(d.zones.program?.kind).toBe('surface_parking');
    expect(polygonArea(d.zones.geometry)).toBeCloseTo(10000, 6);
    expect(d.params.islandEvery).toBe(7);
    expect(d.params.stallAngles).toEqual([90]); // missing fields come from defaults
    expect(d.lotMix.typologies.length).toBe(3);
    expect(d.settings).toEqual({ a: 'b' });
  });
  it('keeps a current save and drops malformed streets', () => {
    const d = freshDoc();
    const saved = { ...d, mode: 'subdivision', boundary: square, streets: [{ id: 'a', roadClass: 'local', points: [pt(0, 50), pt(100, 50)] }, { id: 'bad', roadClass: 'local', points: [pt(0, 0)] }] };
    const m = migrateDoc(saved as never);
    expect(m.mode).toBe('subdivision');
    expect(m.streets.map((s) => s.id)).toEqual(['a']);
  });
  it('survives nothing at all', () => {
    expect(migrateDoc(undefined).mode).toBe('parking');
  });
});

describe('street edits', () => {
  it('adds, moves, trims and removes', () => {
    const { streets, id } = addStreet([], [pt(0, 0), pt(10, 0), pt(20, 0)], 'local');
    expect(streets).toHaveLength(1);
    const moved = moveStreetNode(streets, id, 1, pt(10, 5));
    expect(moved[0]!.points[1]).toEqual(pt(10, 5));
    expect(streets[0]!.points[1]).toEqual(pt(10, 0)); // immutable
    expect(removeStreetNode(moved, id, 1)[0]!.points).toHaveLength(2);
    expect(removeStreetNode(removeStreetNode(moved, id, 1), id, 0)).toEqual([]);
    expect(removeStreet(moved, id)).toEqual([]);
  });
});

describe('zone tree edits', () => {
  const blocks = [rect(0, 0, 40, 100), rect(60, 0, 100, 100)];
  it('keeps block ids and programs when the blocks move a little', () => {
    let root = syncBlocks(makeRoot(square, 'subdivision'), square, blocks);
    expect(root.children.map((c) => c.name)).toEqual(['Street block 1', 'Street block 2']);
    const id = root.children[1]!.id;
    root = setProgram(root, id, 'lot_fabric');
    const next = syncBlocks(root, square, [rect(0, 0, 38, 100), rect(62, 0, 100, 100)]);
    expect(next.children[1]!.id).toBe(id);
    expect(next.children[1]!.program?.kind).toBe('lot_fabric');
  });
  it('gives both halves of a split block the program, and the id to one of them', () => {
    let root = syncBlocks(makeRoot(square, 'subdivision'), square, [rect(0, 0, 100, 100)]);
    const id = root.children[0]!.id;
    root = setProgram(root, id, 'open_space');
    const split = syncBlocks(root, square, [rect(0, 0, 100, 48), rect(0, 52, 100, 100)]);
    expect(syncBlocks(root, square, [rect(0, 0, 100, 48), rect(0, 52, 100, 100)])).toEqual(split); // The same cut made again is the same plan.
    // The street taken out again, the block is the one it was, whichever part had grown the larger.
    for (const y of [20, 48, 80]) expect(syncBlocks(syncBlocks(root, square, [rect(0, 0, 100, y), rect(0, y + 4, 100, 100)]), square, [rect(0, 0, 100, 100)]).children.map((c) => c.id)).toEqual([id]);
    expect(split.children.map((c) => c.program?.kind)).toEqual(['open_space', 'open_space']);
    expect(new Set(split.children.map((c) => c.id)).size).toBe(2);
    expect(split.children.filter((c) => c.id === id)).toHaveLength(1);
  });
  it('returns the same object when nothing changed', () => {
    const root = syncBlocks(makeRoot(square), square, blocks);
    expect(syncBlocks(root, square, blocks)).toBe(root);
  });
  it('assigns programs, modes and overrides, and reports which layer set a value', () => {
    let root = syncBlocks(makeRoot(square, 'subdivision'), square, blocks);
    root = setAllBlocks(root, 'lot_fabric');
    expect(root.children.every((c) => c.program?.kind === 'lot_fabric')).toBe(true);
    root = setAllBlocks(root, null);
    expect(root.children.every((c) => c.program === undefined)).toBe(true);

    const [a, b] = root.children;
    root = setOverride(root, 'site', 'lot.frontage.min', 9);
    root = setOverride(root, a!.id, 'lot.frontage.min', 7.5);
    root = setZoneMode(root, a!.id, 'relief');
    const defaults = { presetIds: ['x'], mode: 'as-of-right' as const };
    const ea = effectiveBinding(root, a!.id, defaults);
    const eb = effectiveBinding(root, b!.id, defaults);
    expect(ea.mode).toBe('relief');
    expect(eb.mode).toBe('as-of-right'); // inherited
    expect(overrideSource(ea.overrides, 'lot.frontage.min')).toEqual({ name: 'block Street block 1', value: 7.5 });
    expect(overrideSource(eb.overrides, 'lot.frontage.min')).toEqual({ name: 'site Site', value: 9 });
    root = setOverride(root, a!.id, 'lot.frontage.min', null);
    root = setZoneMode(root, a!.id, undefined);
    expect(find(root, a!.id)!.node.rules).toBeUndefined();
  });
});

describe('mix edits', () => {
  it('adds and removes typologies without touching the original', () => {
    const m = defaultMix();
    const m2 = addTypology(m, 'townhouse');
    expect(m2.typologies).toHaveLength(4);
    expect(m2.typologies[3]!.unitsPerRow).toEqual({ min: 3, max: 6 });
    expect(m.typologies).toHaveLength(3);
    expect(removeTypology(m2, m2.typologies[3]!.id).typologies).toHaveLength(3);
  });
});

describe('store: undo and redo of subdivision edits', () => {
  it('undoes and redoes street, program and mix edits', () => {
    const s = useStore.getState();
    s.reset();
    s.loadSampleSubdivision();
    expect(useStore.getState().doc.streets).toHaveLength(4);
    s.setMode('subdivision');
    s.startStreet();
    s.addStreetPoint(pt(50, 0));
    s.addStreetPoint(pt(50, 250));
    s.finishStreet();
    expect(useStore.getState().doc.streets).toHaveLength(5);
    useStore.getState().undo();
    expect(useStore.getState().doc.streets).toHaveLength(4);
    useStore.getState().redo();
    expect(useStore.getState().doc.streets).toHaveLength(5);

    useStore.getState().assignAllBlocks('lot_fabric');
    const before = useStore.getState().doc.zones;
    useStore.getState().undo();
    expect(useStore.getState().doc.zones).not.toBe(before);
    useStore.getState().redo();
    expect(useStore.getState().doc.zones).toBe(before);

    useStore.getState().setLotMix('Basis', { ...useStore.getState().doc.lotMix, mixBasis: 'lots' });
    useStore.getState().undo();
    expect(useStore.getState().doc.lotMix.mixBasis).toBe('units');
  });
  it('mode switch is saved but is not an undo step', () => {
    const s = useStore.getState();
    s.reset();
    s.setMode('subdivision');
    expect(useStore.getState().doc.mode).toBe('subdivision');
    expect(useStore.getState().doc.zones.program?.kind).toBe('road_network');
    expect(useStore.getState().undoStack).toHaveLength(0);
    s.setMode('parking');
    expect(useStore.getState().doc.zones.program?.kind).toBe('surface_parking');
  });
});

describe('subdivision compute on the sample site', () => {
  const doc = freshDoc();
  const binding: Binding = { presetIds: defaultPresetIds(doc), settings: {}, overrides: [], mode: 'as-of-right' };
  const site = polygon(SAMPLE_SUBDIVISION_SITE);
  const roads = computeRoads({ site, streets: SAMPLE_SUBDIVISION_STREETS, binding, minBlockArea: 100 });

  it('cuts eight blocks', () => {
    expect(roads.blocks).toHaveLength(8);
  });
  it('lots meet the 5 point mix target, with per-block overrides respected', () => {
    const jobs = roads.blocks.map((b, i) => ({ id: `b${i}`, name: `Block ${i + 1}`, polygon: b, program: 'lot_fabric' as const, binding }));
    const f = computeFabric({ blocks: jobs, row: roads.row, typologies: doc.lotMix.typologies, mixBasis: 'units', parkingParams: { stallAngles: [90], perimeterStrip: 3, islandEvery: 10, islandWidth: 2.5, use: 'other', parkingZone: 'none' } });
    expect(f.lots.length).toBeGreaterThan(200);
    expect(f.maxMixGap).toBeLessThanOrEqual(5);
    expect(new Set(f.lots.map((l) => l.number)).size).toBe(f.lots.length);

    // A block-level override moves only that block's lots into relief rules.
    const strict: Binding = { ...binding, overrides: [{ name: 'block Block 1', values: { 'lot.frontage.min': 20 } }], mode: 'relief' };
    const g = computeFabric({ blocks: jobs.map((j, i) => (i === 0 ? { ...j, binding: strict } : j)), row: roads.row, typologies: doc.lotMix.typologies, mixBasis: 'units', parkingParams: { stallAngles: [90], perimeterStrip: 3, islandEvery: 10, islandWidth: 2.5, use: 'other', parkingZone: 'none' } });
    const first = g.lots.filter((l) => l.blockId === 'b0');
    expect(first.length).toBeGreaterThan(0);
    expect(g.lots.some((l) => l.blockId !== 'b0' && l.status === 'relief')).toBe(false);
  });
});

describe('blocks follow the current road result through undo', () => {
  const doc = freshDoc();
  const binding: Binding = { presetIds: defaultPresetIds(doc), settings: {}, overrides: [], mode: 'as-of-right' };
  const site = polygon(SAMPLE_SUBDIVISION_SITE);
  const gen = (streets: typeof SAMPLE_SUBDIVISION_STREETS) => computeRoads({ site, streets, binding, minBlockArea: 100 });
  const sig = (ps: { outer: { x: number; y: number }[] }[]) => ps
    .map((p) => { const xs = p.outer.map((q) => q.x), ys = p.outer.map((q) => q.y); return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)].map((n) => Math.round(n * 1e4) / 1e4).join(','); });

  it('has no stale geometry after a street is added and undone', () => {
    const base = gen(SAMPLE_SUBDIVISION_STREETS);
    const extra = [...SAMPLE_SUBDIVISION_STREETS, { id: 'E', roadClass: 'local', points: [pt(154, 1), pt(154, 249)] }];
    const split = gen(extra);
    expect(split.blocks.length).toBeGreaterThan(8);

    let root = syncBlocks(makeRoot(SAMPLE_SUBDIVISION_SITE, 'subdivision'), SAMPLE_SUBDIVISION_SITE, base.blocks);
    root = setAllBlocks(root, 'lot_fabric');
    root = syncBlocks(root, SAMPLE_SUBDIVISION_SITE, split.blocks);
    expect(root.children).toHaveLength(split.blocks.length);
    root = syncBlocks(root, SAMPLE_SUBDIVISION_SITE, base.blocks);

    expect(root.children).toHaveLength(8);
    expect(root.children.map((c) => polygonArea(c.geometry))).toEqual(base.blocks.map((b) => polygonArea(b)));
    expect(sig(root.children.map((c) => c.geometry))).toEqual(sig(base.blocks));
    expect(root.children.every((c) => c.program?.kind === 'lot_fabric')).toBe(true);
  });

  it('merges programs by largest overlap when a split is undone', () => {
    const a = rect(0, 0, 60, 100), b = rect(60, 0, 100, 100);
    let root = syncBlocks(makeRoot(square, 'subdivision'), square, [a, b]);
    root = setProgram(setProgram(root, root.children[0]!.id, 'lot_fabric'), root.children[1]!.id, 'open_space');
    const merged = syncBlocks(root, square, [rect(0, 0, 100, 100)]);
    expect(merged.children).toHaveLength(1);
    expect(merged.children[0]!.program?.kind).toBe('lot_fabric'); // the 60 m piece overlaps most
    expect(merged.children[0]!.geometry).toEqual(rect(0, 0, 100, 100));
  });
});
