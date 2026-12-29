/** Versions of a plan: kept, opened again and compared without laying anything out again (SPEC 24.8). The sites are invented. */
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { polygonArea, polygon, pt, union, type Pt } from '../../src/geometry/index.ts';
import { blocksWithProgram, migrateDoc, type Doc } from '../../src/app/docmodel.ts';
import { find, keep, type PlanKeys } from '../../src/app/finished.ts';
import { acceptLocal, localTries, tryLocal, type LocalOption } from '../../src/app/localRedesign.ts';
import { readProject, writeProject } from '../../src/app/projectFile.ts';
import { addScenario, duplicateScenario, loadScenarios, persistScenarios, type SavedScenario } from '../../src/app/scenarios.ts';
import { layoutOf, layoutRequest, type FabricResult } from '../../src/app/subdivide.ts';
import { useStore } from '../../src/app/store.ts';
import { versionChanges } from '../../src/app/versionChanges.ts';
import { versionPlan } from '../../src/app/versionPlan.ts';
import { layoutStreets } from '../fabricChecks.ts';

const box = (w: number, h: number, x = 0, y = 0): Pt[] => [pt(x, y), pt(x + w, y), pt(x + w, y + h), pt(x, y + h)];
const S = (id: string, a: Pt, b: Pt) => ({ id, points: [a, b], roadClass: 'minor-local', keep: true });
/** Two blocks: one 100 m deep, which can be designed again, and an ordinary one beside it. */
const site = (): Doc => {
  const d = migrateDoc({ ...layoutStreets(box(300, 300), [], 'curvilinear', 'grid').doc, mode: 'subdivision', maxLotDepth: 45, accessPoints: [], planned: [], brief: [], openSpace: [], boundary: box(180, 212), streets: [S('s', pt(0, 0), pt(180, 0)), S('m', pt(0, 118), pt(180, 118)), S('n', pt(0, 212), pt(180, 212))] } as never);
  return { ...d, zones: blocksWithProgram(d.zones, d.boundary, layoutRequest(d).roads.blocks) };
};
const outlines = (f: Pick<FabricResult, 'lots'>) => f.lots.map((l) => JSON.stringify([l.typology, l.polygon.outer])).sort();
const st = useStore.getState;
let d: Doc, sub: ReturnType<typeof layoutOf>, o: LocalOption;
const show = (doc: Doc, s: ReturnType<typeof layoutOf>, keys: PlanKeys) => { keep({ kind: 'roads', key: keys.roads!, value: s.roads }); keep({ kind: 'fabric', key: keys.fabric!, value: s.fabric }); useStore.setState({ doc }); st().setSub({ status: 'done', fabricStatus: 'done', fabricStale: false, roads: s.roads, fabric: s.fabric, planKeys: keys, laidOutBy: 'earlier' }); };
beforeAll(() => {
  d = site(); sub = layoutOf(d); let k = 0; const deepest = [...sub.fabric.lots].sort((a, b) => b.depth - a.depth)[0]!.id;
  const t = localTries(d, sub, deepest, () => `new${++k}`).tries.find((x) => x.kind === 'rows')!; o = tryLocal(d, sub, deepest, t) as LocalOption; expect('why' in o).toBe(false);
}, 60_000);
beforeEach(() => { useStore.setState({ scenarios: [], fromVersion: null, undoStack: [], redoStack: [] }); show(d, sub, { roads: 'roads:v1', fabric: 'fabric:v1' }); });

describe('one block taken up, and the rest of the plan', () => {
  it('leaves every lot outside the block exactly as it was, with its number', () => {
    const a = acceptLocal(d, sub, o)!, out = sub.fabric.lots.filter((l) => l.polygon.outer.every((p) => p.y > 118)); expect(out.length).toBeGreaterThan(10);
    for (const l of out) { const now = a.fabric.lots.find((x) => x.id === l.id)!; expect(now.polygon).toEqual(l.polygon); expect(now.typology).toBe(l.typology); }
  });
  it('leaves its part of a pond that reaches past the block', () => {
    const [x, y] = [...sub.fabric.lots].filter((l) => l.polygon.outer.every((p) => p.y > 118)).flatMap((l, _, all) => all.filter((m) => m !== l && union([l.polygon, m.polygon]).length === 1).map((m) => [l, m] as const))[0]!, pond = union([x.polygon, y.polygon])[0]!;
    const had = { roads: sub.roads, fabric: { ...sub.fabric, lots: sub.fabric.lots.filter((l) => l !== x && l !== y), remnants: [...sub.fabric.remnants, { polygon: pond, kind: 'remnant', use: 'stormwater', reason: '' } as never] } };
    const a = acceptLocal(d, had, { patch: {}, land: [y.polygon], laid: { lots: [y], remnants: [], lanes: [], walkways: [] } })!; expect(a).not.toBeNull();
    const left = a.fabric.remnants.filter((r) => r.use === 'stormwater'); expect(left).toHaveLength(1); expect(polygonArea(left[0]!.polygon)).toBeCloseTo(x.area, 1); expect(a.fabric.lots).toHaveLength(sub.fabric.lots.length - 1);
  });
  it('keeps a fixed block whole where the edge of the land runs through it', () => {
    const [x, y] = [...sub.fabric.lots].filter((l) => l.polygon.outer.every((p) => p.y > 118)).flatMap((l, _, all) => all.filter((m) => m !== l && union([l.polygon, m.polygon]).length === 1).map((m) => [l, m] as const))[0]!, block = { polygon: union([x.polygon, y.polygon])[0]!, kind: 'remnant', use: 'mixed_use', planned: 'b1', reason: '' } as never;
    const had = { roads: sub.roads, fabric: { ...sub.fabric, lots: sub.fabric.lots.filter((l) => l !== x && l !== y), remnants: [...sub.fabric.remnants, block] } };
    const a = acceptLocal(d, had, { patch: {}, land: [y.polygon], laid: { lots: [], remnants: [block], lanes: [], walkways: [] } })!; expect(a).not.toBeNull();
    const left = a.fabric.remnants.filter((r) => r.use === 'mixed_use'); expect(left).toHaveLength(1); expect(left[0]!.polygon).toEqual((block as { polygon: unknown }).polygon);
  });
  it('lets a second block follow the first without touching it', () => {
    const a = acceptLocal(d, sub, o)!, d2 = { ...d, ...a.patch }, s2 = { roads: a.roads, fabric: a.fabric }, lot = a.fabric.lots.find((l) => l.polygon.outer.every((p) => p.y > 118))!.id;
    const other = localTries(d2, s2, lot).tries.map((t) => (t.kind === 'homes' && t.only ? tryLocal(d2, s2, lot, t) : null)).find((x): x is LocalOption => !!x && !('why' in x));
    if (!other) return expect(localTries(d2, s2, lot).tries.length).toBeGreaterThan(0);
    const b = acceptLocal(d2, s2, other)!, first = (f: FabricResult) => outlines({ lots: f.lots.filter((l) => l.polygon.outer.every((p) => p.y < 118)) }); expect(first(b.fabric)).toEqual(first(a.fabric));
  }, 60_000);
  it('is the plan the store shows next, and one undo and redo bring each back', async () => {
    const a = acceptLocal(d, sub, o)!; st().takeUp(o.title, a);
    const plan = st().savedPlan!; expect(outlines((await find(plan.fabric))!.value as FabricResult)).toEqual(outlines(a.fabric)); expect(st().doc.streets).toHaveLength(d.streets.length + 2);
    st().undo(); expect(st().doc.streets).toEqual(d.streets); expect(st().doc.zones).toEqual(d.zones); st().redo(); expect(st().doc.streets).toHaveLength(d.streets.length + 2);
  });
});

describe('versions', () => {
  const two = () => { st().saveScenario('Before'); const a = acceptLocal(d, sub, o)!; st().takeUp(o.title, a); show(st().doc, a, st().savedPlan!); st().saveScenario('After'); return { a, list: st().scenarios }; };
  it('hold the plan as drawn, its figures, its sheet settings, and the version it came from', async () => {
    const { a, list } = two(); expect(list.map((s) => s.name)).toEqual(['Before', 'After']); expect(list[1]!.from).toBe(list[0]!.id); expect(list[1]!.exports).toEqual(st().exportSettings);
    expect(list[1]!.measures!.lots).toBe(a.fabric.lots.length); expect(outlines((await versionPlan(list[1]!))!.fabric)).toEqual(outlines(a.fabric)); expect(outlines((await versionPlan(list[0]!))!.fabric)).toEqual(outlines(sub.fabric));
  });
  it('open as they were saved, in one step that can be undone', () => {
    const { list } = two(), after = st().doc; st().loadScenario(list[0]!.id);
    expect(st().savedPlan).toEqual({ roads: 'roads:v1', fabric: 'fabric:v1' }); expect(st().doc.streets.map((x) => x.points)).toEqual(d.streets.map((x) => x.points)); expect(st().fromVersion).toBe(list[0]!.id);
    st().undo(); expect(st().doc.streets).toEqual(after.streets);
  });
  it('come back from a project file with the same lots, the note and the sheet settings', async () => {
    const { a, list } = two(); st().noteScenario(list[1]!.id, ' Regular rows '); const all = st().scenarios, results = (await Promise.all(all.flatMap((s) => Object.values(s.plan!)).map((k) => find(k)))).map((r) => r!);
    const f = readProject(writeProject(st().doc, all, [], new Date(), all[1]!.plan!, results)); expect(f.notes).toEqual([]);
    expect(f.scenarios[1]).toMatchObject({ note: 'Regular rows', from: list[0]!.id, exports: JSON.parse(JSON.stringify(st().exportSettings)) });
    expect(outlines(f.results.find((r) => r.key === f.scenarios[1]!.plan!.fabric)!.value as FabricResult)).toEqual(outlines(a.fabric));
  });
  it('saved by an earlier Plot, with no note or settings, still read', () => {
    const old = addScenario([], 'Old', d); expect(readProject(writeProject(d, old, [])).scenarios[0]).toEqual(JSON.parse(JSON.stringify(old[0])));
  });
  it('say so when the finished layout is not kept, and are not passed off as the same plan', async () => {
    const s = { ...addScenario([], 'Lost', d)[0]!, plan: { roads: 'roads:none', fabric: 'fabric:none' } }; expect(await versionPlan(s)).toBeNull();
  });
  it('a copy is the same plan', () => { const { list } = two(), c = duplicateScenario(list, list[1]!.id).at(-1)!; expect(c).toMatchObject({ plan: list[1]!.plan, measures: list[1]!.measures, from: list[1]!.id }); expect(c.id).not.toBe(list[1]!.id); });
  it('that do not fit in the browser are reported, not lost in silence', () => {
    const full = { getItem: () => null, setItem: () => { throw new Error('full'); } }; expect(persistScenarios(st().scenarios, full)).toBe(false);
    const kept = new Map<string, string>(), ok = { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => { kept.set(k, v); } }; const list: SavedScenario[] = addScenario([], 'A', d); expect(persistScenarios(list, ok)).toBe(true); expect(loadScenarios(ok)).toHaveLength(1);
  });
});

describe('what changed between two versions', () => {
  it('names the lots, streets and blocks, and finds the rest the same', () => {
    const a = acceptLocal(d, sub, o)!, c = versionChanges({ doc: d, fabric: sub.fabric }, { doc: { ...d, ...a.patch }, fabric: a.fabric });
    expect(c.streets.added).toHaveLength(2); expect(c.streets.removed).toEqual([]); expect(c.blocks).toEqual({ added: [], removed: [], changed: [] });
    const out = sub.fabric.lots.filter((l) => l.polygon.outer.every((p) => p.y > 118)).length; expect(c.lots.same).toBeGreaterThanOrEqual(out);
    // Nothing outside the block is listed as changed, and every lot of the first version is accounted for.
    expect(c.lots.changes.every((x) => x.ring.every((p) => p.y < 118.01))).toBe(true); expect(c.lots.same + c.lots.rehoused + c.lots.changes.filter((x) => x.state !== 'new').length).toBe(sub.fabric.lots.length);
  });
  it('finds no difference in the same plan', () => { const v = { doc: d, fabric: sub.fabric }; expect(versionChanges(v, v)).toEqual({ lots: { same: sub.fabric.lots.length, rehoused: 0, changes: [] }, streets: { added: [], removed: [], changed: [] }, blocks: { added: [], removed: [], changed: [] }, stale: [] }); });
  it('lists a decision whose lot is not the same any more', () => {
    const l = [...sub.fabric.lots].sort((x, y) => y.depth - x.depth)[0]!, ring = l.polygon.outer, doc = { ...d, parcels: [{ id: 'p', ring, number: l.number }], grading: { ...d.grading, pins: [{ kind: 'ffe', lotId: l.id, z: 101, parcel: 'p' }] } } as never as Doc;
    expect(versionChanges({ doc, fabric: sub.fabric }, { doc, fabric: sub.fabric }).stale).toEqual([]); expect(versionChanges({ doc, fabric: sub.fabric }, { doc, fabric: acceptLocal(d, sub, o)!.fabric }).stale).toHaveLength(1); expect(polygonArea(polygon(ring))).toBeGreaterThan(0);
  });
});
