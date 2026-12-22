import { describe, expect, it } from 'vitest';
import { polygon, pt, rect } from '../../src/geometry/index.ts';
import { findPattern } from '../../src/principles/presets.ts';
import { bindingFor, defaultPrinciples, freshDoc, makeRoot, migrateDoc, setAllBlocks, syncBlocks, type Doc } from '../../src/app/docmodel.ts';
import { applyPattern, gridStreets, patchPrinciples } from '../../src/app/pattern.ts';
import { SAMPLE_SUBDIVISION_SITE, SAMPLE_SUBDIVISION_STREETS } from '../../src/app/sample.ts';
import { buildPrinciples, computeFabric, computeRoads, computeScenario, type BlockJob, type FabricRequest } from '../../src/app/subdivide.ts';
import { toParkingParams } from '../../src/app/params.ts';
import { pickZone } from '../../src/app/streets.ts';
import { useStore } from '../../src/app/store.ts';

function sampleDoc(): Doc {
  const doc = freshDoc();
  doc.mode = 'subdivision';
  doc.boundary = SAMPLE_SUBDIVISION_SITE;
  doc.streets = SAMPLE_SUBDIVISION_STREETS;
  return doc;
}

function request(doc: Doc, programs: 'lot_fabric' | 'open_space' = 'lot_fabric') {
  const roads = computeRoads({ site: polygon(doc.boundary), streets: doc.streets, binding: bindingFor(doc, doc.zones.id), minBlockArea: 100 });
  const zones = setAllBlocks(syncBlocks(makeRoot(doc.boundary, 'subdivision'), doc.boundary, roads.blocks), programs);
  const d = { ...doc, zones };
  const blocks: BlockJob[] = zones.children.map((n) => ({ id: n.id, name: n.name, polygon: n.geometry, program: n.program?.kind, binding: bindingFor(d, n.id) }));
  const req: FabricRequest = {
    blocks, row: roads.row, typologies: doc.lotMix.typologies, mixBasis: doc.lotMix.mixBasis,
    parkingParams: toParkingParams(doc.params), maxLotDepth: doc.maxLotDepth ?? undefined,
  };
  return { roads, req, d };
}

describe('applyPattern', () => {
  const doc = freshDoc();
  it('the TOD preset sets mix, block length, walkway width and transit settings', () => {
    const p = findPattern('tod')!;
    const r = applyPattern(doc, p);
    expect(r.lotMix.typologies.map((t) => t.share)).toEqual([p.mix.detached, p.mix.semi, p.mix.town]);
    expect(r.principles.midblock).toEqual({ on: true, maxBlockLength: p.maxBlockLength, walkwayWidth: p.walkwayWidth });
    expect(r.principles.tod.on).toBe(true);
    expect(r.principles.tod.coreDistance).toBe(p.tod!.coreDistance);
    expect(r.principles.tod.coreMix).toEqual(p.tod!.coreMix);
    expect(r.principles.cluster.on).toBe(false);
    expect(r.principles.grid.spacingX).toBe(p.streets.spacing[0]);
    expect(r.principles.pattern).toBe('tod');
    expect(doc.principles.tod.on).toBe(false); // original untouched
  });
  it('the cluster preset turns on open space and clears frontage targets', () => {
    const withTarget = { ...doc, lotMix: { ...doc.lotMix, typologies: doc.lotMix.typologies.map((t) => ({ ...t, targetFrontage: 14 })) } };
    const r = applyPattern(withTarget, findPattern('cluster')!);
    expect(r.principles.cluster).toEqual({ on: true, share: 0.3 });
    expect(r.principles.tod.on).toBe(false);
    expect(r.lotMix.typologies.every((t) => t.targetFrontage === undefined)).toBe(true);
    // 'design' frontage keeps the user's targets.
    expect(applyPattern(withTarget, findPattern('compact')!).lotMix.typologies.every((t) => t.targetFrontage === 14)).toBe(true);
  });
  it('gives typologies the preset does not name a share of 0', () => {
    const extra = { ...doc, lotMix: { ...doc.lotMix, typologies: [...doc.lotMix.typologies, { id: 'x', kind: 'detached' as const, zone: 'RD', share: 10 }] } };
    expect(applyPattern(extra, findPattern('compact')!).lotMix.typologies.at(-1)!.share).toBe(0);
  });
});

describe('street grid proposals', () => {
  it('turns the preset spacing into editable streets with unique ids', () => {
    const g = { spacingX: 0, spacingY: 85, angle: 0 };
    const a = gridStreets(SAMPLE_SUBDIVISION_SITE, g, 'local');
    const b = gridStreets(SAMPLE_SUBDIVISION_SITE, g, 'local');
    expect(a.length).toBeGreaterThanOrEqual(2);
    expect(new Set([...a, ...b].map((s) => s.id)).size).toBe(a.length + b.length);
    expect(a.every((s) => s.roadClass === 'local' && s.points.length === 2)).toBe(true);
    expect(gridStreets([], g, 'local')).toEqual([]);
  });
});

describe('principles state', () => {
  it('old saves get all principles off', () => {
    const d = migrateDoc({ boundary: [] } as never);
    expect(d.principles.midblock.on || d.principles.cluster.on || d.principles.tod.on).toBe(false);
    expect(d.principles.tod.station).toBeNull();
    expect(d.principles.metrics.walkshedRadii).toEqual([500, 800]);
  });
  it('fills in missing sections of a partial save', () => {
    const d = migrateDoc({ principles: { midblock: { on: true } } } as never);
    expect(d.principles.midblock.on).toBe(true);
    expect(d.principles.midblock.walkwayWidth).toBeGreaterThan(0);
    expect(d.principles.massing.floorToFloor).toBeGreaterThan(0);
  });
  it('patches a section without touching the original', () => {
    const p = defaultPrinciples();
    const q = patchPrinciples(p, 'cluster', { on: true });
    expect(q.cluster.on).toBe(true);
    expect(p.cluster.on).toBe(false);
  });
});

describe('principle pipeline', () => {
  const doc = sampleDoc();
  const { roads, req } = request(doc);
  const off = computeFabric(req);

  it('with every principle off, the lots equal the plain run', () => {
    const r = computeFabric({ ...req, principles: buildPrinciples(doc, roads) });
    expect(r.lots.map((l) => [l.id, l.polygon, l.typology])).toEqual(off.lots.map((l) => [l.id, l.polygon, l.typology]));
    expect(r.massings).toEqual([]);
    expect(r.walkways).toEqual([]);
    expect(r.gradient).toBeNull();
    expect(r.principles!.walkshed).toBeNull(); // no station
    expect(r.principles!.intersectionDensity).toBeGreaterThan(0);
    expect(r.principles!.faces.percent).toBeGreaterThan(0);
  });

  it('mid-block connections cut a long block and bring every face within the limit, bar those backing onto the site edge', () => {
    const d = { ...doc, principles: patchPrinciples(doc.principles, 'midblock', { on: true, maxBlockLength: 100, walkwayWidth: 6 }) };
    const r = computeFabric({ ...req, principles: buildPrinciples(d, roads) });
    expect(r.walkways.length).toBeGreaterThan(0);
    // The two outer rows back onto the site edge, where a walkway would lead nowhere (SPEC 9): four blocks, each long on its street side and
    // its site side, and a note counts the street faces.
    const f = r.principles!.faces;
    expect(f.total - f.compliant).toBe(8);
    expect(r.notes.join(' ')).toContain('4 street faces are longer than the 100 m maximum');
    expect(off.principles).toBeNull();
    const before = computeFabric({ ...req, principles: buildPrinciples({ ...doc, principles: patchPrinciples(doc.principles, 'midblock', { maxBlockLength: 100 }) }, roads) });
    expect(before.principles!.faces.percent).toBeLessThan(100);
  });

  it('cluster open space keeps the target share of the site', () => {
    const d = { ...doc, principles: patchPrinciples(doc.principles, 'cluster', { on: true, share: 0.2 }) };
    const r = computeFabric({ ...req, principles: buildPrinciples(d, roads) });
    expect(r.openSpace.length).toBeGreaterThan(0);
    expect(r.principles!.openSpaceShare).toBeCloseTo(0.2, 3);
    expect(r.principles!.parkShare).not.toBeNull();
    expect(r.lots.length).toBeLessThan(off.lots.length);
  });

  it('transit-oriented gradient places apartment blocks and the walkshed follows the station', () => {
    const tod = applyPattern(doc, findPattern('tod')!);
    const at = (x: number, y: number): Doc => ({ ...doc, ...tod, principles: { ...tod.principles, tod: { ...tod.principles.tod, station: pt(x, y) } } });
    const a = computeFabric({ ...req, typologies: tod.lotMix.typologies, principles: buildPrinciples(at(0, 0), roads) });
    expect(a.massings.length).toBeGreaterThan(0);
    expect(a.principles!.apartmentUnits).toBeGreaterThan(0);
    expect(a.gradient!.some((g) => g.apartment)).toBe(true);
    expect(a.metrics.units).toBeGreaterThan(a.lots.reduce((s, l) => s + l.units, 0));
    expect(new Set([...a.lots.map((l) => l.id), ...a.massings.map((m) => m.id)]).size).toBe(a.lots.length + a.massings.length);
    const b = computeFabric({ ...req, typologies: tod.lotMix.typologies, principles: buildPrinciples(at(400, 250), roads) });
    expect(b.principles!.walkshed![0]!.units).not.toBe(a.principles!.walkshed![0]!.units);
    expect(a.principles!.directness).toBeGreaterThanOrEqual(1);
    // A massing's violations and every lot violation keep a geometry reference that exists.
    // A block depth advisory names its block and street instead (block id:street id).
    const refs = new Set([...a.lots.map((l) => l.id), ...a.massings.map((m) => m.id)]);
    const blockIds = new Set(req.blocks.map((b) => b.id)), streetIds = new Set(roads.roads.map((r) => r.id));
    const known = (v: (typeof a.violations)[number]) => v.ruleId === 'design.block.depth' ? blockIds.has(v.geometryRef.split(':')[0]!) && streetIds.has(v.geometryRef.split(':')[1]!) : refs.has(v.geometryRef);
    expect(a.violations.every(known)).toBe(true);
  });

  it('TOD without a station keeps the base mix and says so', () => {
    const d = { ...doc, principles: patchPrinciples(doc.principles, 'tod', { on: true }) };
    const r = computeFabric({ ...req, principles: buildPrinciples(d, roads) });
    expect(r.massings).toHaveLength(0);
    expect(r.notes.some((n) => n.includes('no station'))).toBe(true);
    expect(r.lots.length).toBe(off.lots.length);
  });

  it('open space blocks count toward the open space share', () => {
    const { roads: r2, req: q2 } = request(doc, 'open_space');
    const r = computeFabric({ ...q2, principles: buildPrinciples(doc, r2) });
    expect(r.lots).toHaveLength(0);
    expect(r.principles!.openSpaceShare).toBeCloseTo(r2.metrics.blockArea / r2.metrics.siteArea, 6);
  });

  it('scenarios report apartment units', () => {
    const tod = applyPattern(doc, findPattern('tod')!);
    const d: Doc = { ...doc, ...tod, principles: { ...tod.principles, tod: { ...tod.principles.tod, station: pt(0, 0) } } };
    d.zones = request(d).d.zones;
    expect(computeScenario(d)['apartment units']).toBeGreaterThan(0);
  });
});

describe('store: pattern and station edits are single undo steps', () => {
  it('applies a preset, places a station and proposes a grid, each undoable', () => {
    const s = useStore.getState();
    s.reset();
    s.loadSampleSubdivision();
    const base = useStore.getState().undoStack.length;
    s.applyPatternPreset('tod');
    expect(useStore.getState().undoStack.length).toBe(base + 1);
    expect(useStore.getState().doc.principles.tod.on).toBe(true);
    s.startPlacingStation();
    expect(useStore.getState().placingStation).toBe(true);
    s.placeStation(pt(10, 10));
    expect(useStore.getState().placingStation).toBe(false);
    expect(useStore.getState().doc.principles.tod.station).toEqual(pt(10, 10));
    useStore.getState().undo();
    expect(useStore.getState().doc.principles.tod.station).toBeNull();
    useStore.getState().undo();
    expect(useStore.getState().doc.principles.tod.on).toBe(false);
    expect(useStore.getState().doc.lotMix.typologies[0]!.share).toBe(40);

    const n = useStore.getState().doc.streets.length;
    useStore.getState().proposeStreetGrid('add', 'local');
    expect(useStore.getState().doc.streets.length).toBeGreaterThan(n);
    useStore.getState().proposeStreetGrid('replace', 'local');
    const replaced = useStore.getState().doc.streets.length;
    expect(replaced).toBeGreaterThan(0);
    useStore.getState().undo();
    expect(useStore.getState().doc.streets.length).toBeGreaterThan(n);
    useStore.getState().undo();
    expect(useStore.getState().doc.streets.length).toBe(n);
  });
});

describe('picking apartment blocks', () => {
  it('returns the massing under the point', () => {
    const blocks = [{ ...makeRoot([pt(0, 0)]), id: 'b', kind: 'block' as const, geometry: rect(0, 0, 10, 10) }];
    const hit = pickZone(pt(5, 5), [], blocks, [], [{ polygon: rect(0, 0, 10, 10) }]);
    expect(hit.massing).toBe(0);
    expect(hit.block?.id).toBe('b');
  });
});
