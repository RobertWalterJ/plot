/** One gap laid out again without the rest of the plan (SPEC 26.4). The sites are invented. */
import { beforeAll, describe, expect, it } from 'vitest';
import { intersection, polygon, polygonArea, pt, totalArea, type Pt } from '../../src/geometry/index.ts';
import { hollow, inOrder, localTries, tryLocal, worse, type LocalOption, type LocalPlan } from '../../src/app/localRedesign.ts';
import { gapFacts } from '../../src/app/gapFacts.ts';
import { localStreets } from '../../src/principles/localStreets.ts';
import { layoutOf, layoutRequest } from '../../src/app/subdivide.ts';
import { heldMixes, blocksWithProgram, migrateDoc, type Doc } from '../../src/app/docmodel.ts';
import { editable } from '../../src/generators/lots/hand.ts';
import { useStore } from '../../src/app/store.ts';
import { layoutStreets } from '../fabricChecks.ts';

const ring = (x0: number, y0: number, x1: number, y1: number): Pt[] => [pt(x0, y0), pt(x1, y0), pt(x1, y1), pt(x0, y1)];
/** With each block given over to lots, as the plan does when streets are drawn. */
const withBlocks = (d: Doc): Doc => ({ ...d, zones: blocksWithProgram(d.zones, d.boundary, layoutRequest(d).roads.blocks) });
/** A fixed park in the corner of a block too deep for two rows: the land behind the lots has no use. */
const PARK = ring(48, 100, 112, 174), SITE = [pt(0, 55), pt(320, 55), pt(320, 214), pt(0, 214)];
const doc = (): Doc => withBlocks(migrateDoc({
  ...layoutStreets(ring(0, 0, 300, 300), [], 'curvilinear', 'grid').doc, mode: 'subdivision', boundary: SITE, accessPoints: [{ id: 'g', at: pt(320, 184), externalClass: 'collector', movement: 'full' }],
  streets: [{ id: 'n', points: [pt(0, 184), pt(320, 184)], roadClass: 'minor-local', keep: true }, { id: 'w', points: [pt(39, 184), pt(39, 61)], roadClass: 'minor-local', keep: true }, { id: 'e', points: [pt(230, 184), pt(230, 55)], roadClass: 'major-local', keep: true }],
  brief: [{ id: 'k', use: 'park', count: 1, area: 4900 }], planned: [{ id: 'pk', item: 'k', use: 'park', ring: PARK, keep: true }],
} as never));

describe('a gap beside a park that stays', () => {
  let d: Doc, sub: ReturnType<typeof layoutOf>, piece: number, plan: LocalPlan, before: string, options: LocalOption[];
  beforeAll(() => {
    d = doc(); sub = layoutOf(d); before = JSON.stringify([d, sub]);
    // The piece beside the park. The strip north of the street, once one 320 m lot, is undecided too, and larger.
    piece = sub.fabric.remnants.map((r, i) => ({ i, a: editable(r) && totalArea(intersection([r.polygon], [polygon(ring(47, 60, 160, 176))])) > 0 ? polygonArea(r.polygon) : 0 })).sort((a, b) => b.a - a.a)[0]!.i;
    let k = 0; plan = localTries(d, sub, piece, () => `new${++k}`);
    options = inOrder(plan.tries.filter((t) => t.kind !== 'development' && t.kind !== 'rows').map((t) => // Those two are tested on their own in block-composition.test.ts.
       tryLocal(d, sub, piece, t)).filter((x): x is LocalOption => !('why' in x)));
  }, 240_000);

  it('tries a few different changes and leaves the plan as it was', () => {
    expect(plan.area).toBeGreaterThan(250);
    expect(new Set(plan.tries.map((t) => t.kind)).size).toBeGreaterThan(2);
    // The whole street block is designed again now, not the gap alone (SPEC 26.5), so rows and development blocks are tried too: 15 on this site.
    expect(plan.tries.length + plan.refused.length).toBeLessThan(18);
    expect(JSON.stringify([d, sub])).toBe(before);
  });
  it('offers a street round the park that uses the land, off the park and with nothing fixed moved', () => {
    const o = options.find((x) => x.kind === 'edge')!;
    expect(o).toBeDefined();
    expect(o.then.undecided).toBeLessThan(o.now.undecided); expect(o.then.gap).toBeLessThan(o.now.gap / 4);
    expect(o.patch.streets!.slice(0, 3)).toEqual(d.streets);
    expect(o.patch.planned).toBeUndefined();
    expect(o.patch.streets![3]!.roadClass).toBe('minor-local'); // A street homes can face, not a lane.
    expect(totalArea(intersection(o.show.map((s) => polygon(s.ring)), [polygon(PARK)]))).toBeLessThan(2);
  });
  it('says the same as the whole plan laid out again with the change', () => {
    const o = options.find((x) => x.kind === 'edge')!, full = layoutOf({ ...d, ...o.patch }, true);
    const shown = o.show.filter((s) => s.label === '').map((s) => polygon(s.ring)), lots = full.fabric.lots.filter((l) => totalArea(intersection([l.polygon], shown)) > l.area / 2);
    expect(lots).toHaveLength(o.then.lots);
    // Each lot looked at is a lot of the plan, to the square metre.
    for (const p of shown) expect(Math.max(...lots.map((l) => totalArea(intersection([l.polygon], [p]))))).toBeGreaterThan(polygonArea(p) - 1);
  }, 60_000);
  it('holds the mix on this land alone, and a saved project keeps it', () => {
    const o = options.find((x) => x.kind === 'edge')!, after = migrateDoc(JSON.parse(JSON.stringify({ ...d, ...o.patch })));
    expect(after.areaMixes.length).toBeGreaterThan(0); expect(after.areaMixes).toEqual(o.patch.areaMixes); expect(o.patch.zones).toBeUndefined();
    // It goes with the street it came with: taken out, or the streets drawn afresh, the site's mix is back.
    expect(heldMixes(after)).toHaveLength(after.areaMixes.length); expect(heldMixes({ ...after, streets: d.streets })).toEqual([]);
    expect(migrateDoc({ ...d, areaMixes: [{ at: { x: 'a' }, mix: {} }, null] } as never).areaMixes).toEqual([]);
  });
  it('does not offer a change whose added lots have faults', () => {
    for (const o of options) { const bad = worse(o); expect(bad < 2 || bad < o.then.lots - o.now.lots).toBe(true); }
    expect(hollow({ ...options[0]!.now, lots: 10, poor: 2, relief: 0 }, { ...options[0]!.now, lots: 20, poor: 12, relief: 1 })).toBe(true);
    expect(hollow({ ...options[0]!.now, lots: 34, poor: 3, relief: 0 }, { ...options[0]!.now, lots: 37, poor: 2, relief: 1 })).toBe(false);
  });
  it('says why the land has no lot, with what can be measured', () => {
    const f = gapFacts(d, sub, piece)!;
    expect(f.area).toBeCloseTo(plan.area, 6); expect(f.far!).toBeGreaterThan(30); expect(f.cause).toMatch(/\d+ m/);
    expect(f.beside.find((b) => b.name === 'Park')?.state).toBe('fixed'); expect(f.beside.some((b) => /^Lots? \d/.test(b.name))).toBe(true);
  });
  it('is one step to take up and one to undo', () => {
    const o = options.find((x) => x.kind === 'edge')!, st = useStore.getState; // The first offered need not add a street now (SPEC 26.5).
    useStore.setState({ doc: d, undoStack: [], redoStack: [] });
    st().run(o.title, o.patch);
    expect(st().doc.streets.length + (o.patch.zones ? 1 : 0)).toBeGreaterThan(d.streets.length);
    st().undo();
    expect(st().doc.streets).toEqual(d.streets); expect(st().doc.planned).toEqual(d.planned);
  });
  it('puts a change that leaves more lots short of a rule after those that do not', () => {
    const seen = options.map((o) => worse(o) > 0);
    expect(seen.lastIndexOf(false)).toBeLessThanOrEqual(seen.indexOf(true) === -1 ? seen.length : seen.indexOf(true));
  });
});

describe('where another layout should not be tried', () => {
  it('leaves a small piece alone, and says what can be done with it', () => {
    const d = doc(), sub = layoutOf(d), small = { ...sub, fabric: { ...sub.fabric, remnants: [{ polygon: polygon(ring(120, 100, 130, 110)), kind: 'remnant', reason: 'x' } as never] } };
    const p = localTries(d, small, 0);
    expect(p.tries).toEqual([]); expect(p.refused[0]!.why).toMatch(/too small/);
  }, 60_000);
  it('draws no street where the fixed block meets streets all round, or where none can be reached', () => {
    const land = polygon(ring(0, 0, 100, 100)), gap = polygon(ring(60, 0, 100, 100)), fixed = [{ id: 'f', polygon: polygon(ring(0, 0, 58, 100)) }];
    expect(localStreets({ land, gap, fixed, streets: [{ id: 's', points: [pt(500, 0), pt(500, 100)] }], width: 20, depth: 30 })).toEqual([]);
  });
});
