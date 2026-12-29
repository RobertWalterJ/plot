/** Blocks for one use shaped with the street block they stand in (SPEC 26.11). Every site here is invented. */
import { describe, expect, it } from 'vitest';
import { intersection, polygon, polygonArea, pt, totalArea, type Polygon, type Pt } from '../../src/geometry/index.ts';
import { blockFits, fills } from '../../src/principles/blockFit.ts';
import { acceptLocal, landOnPlan, localTries, setsAside, tryLocal, type LocalOption } from '../../src/app/localRedesign.ts';
import { cleanHold, shapeOf } from '../../src/app/decisionMarks.ts';
import { layoutOf, layoutRequest } from '../../src/app/subdivide.ts';
import { blocksWithProgram, migrateDoc, type Doc } from '../../src/app/docmodel.ts';
import { useStore } from '../../src/app/store.ts';
import { layoutStreets } from '../fabricChecks.ts';

const box = (w: number, h: number, x = 0, y = 0): Pt[] => [pt(x, y), pt(x + w, y), pt(x + w, y + h), pt(x, y + h)];
const FREE = { keep: true, hold: ['place', 'use', 'program'] }, EXACT = { keep: true };
/** One street block with a street on each side, and one block for one use in it. */
const site = (w: number, h: number, use: string, at: Pt[], how: object): Doc => {
  const s = (id: string, a: Pt, b: Pt) => ({ id, points: [a, b], roadClass: 'minor-local', keep: true });
  const d = migrateDoc({ ...layoutStreets(box(300, 300), [], 'curvilinear', 'grid').doc, mode: 'subdivision', boundary: box(w, h), accessPoints: [], openSpace: [],
    streets: [s('s', pt(0, 0), pt(w, 0)), s('n', pt(0, h), pt(w, h)), s('e', pt(w, 0), pt(w, h)), s('w', pt(0, 0), pt(0, h))],
    brief: [{ id: 'k', use, count: 1, area: Math.round(polygonArea(polygon(at))) }], planned: [{ id: 'b', item: 'k', use, ring: at, ...how }] } as never);
  return { ...d, zones: blocksWithProgram(d.zones, d.boundary, layoutRequest(d).roads.blocks) };
};
const look = (d: Doc) => {
  const sub = layoutOf(d); let k = 0; const plan = localTries(d, sub, 'b', () => `n${++k}`), got = plan.tries.map((t) => tryLocal(d, sub, 'b', t));
  return { d, sub, plan, options: got.filter((x): x is LocalOption => !('why' in x)), refused: [...plan.refused, ...got.filter((x) => 'why' in x) as { title: string; why: string }[]] };
};
const own = (f: Parameters<typeof landOnPlan>[0]['fabric']): Polygon => landOnPlan({ fabric: f }, 'b')[0]!;
/** The land account: every square metre is in one thing. */
const everything = (r: ReturnType<typeof layoutOf>) => totalArea([...r.fabric.lots.map((l) => l.polygon), ...r.fabric.remnants.map((x) => x.polygon), ...r.fabric.lanes.flatMap((l) => l.polygon), ...r.fabric.walkways.flatMap((w) => w.polygon), ...r.fabric.openSpace, ...r.roads.row]);
/** What a person is shown is what they get, everywhere it is read. */
const agrees = (d: Doc, sub: ReturnType<typeof layoutOf>, o: LocalOption) => {
  const a = acceptLocal(d, sub, o)!; expect(a, o.title).toBeTruthy();
  const next: Doc = { ...d, ...a.patch }, ring = polygon([...next.planned.find((b) => b.id === 'b')!.ring]), now = own(a.fabric), again = own(layoutOf(next).fabric);
  for (const x of [polygonArea(now), polygonArea(ring), polygonArea(again)]) expect(Math.abs(x - o.then.block), o.title).toBeLessThan(0.5);
  expect(totalArea(intersection([again], [now]))).toBeGreaterThan(polygonArea(now) - 0.5);
  expect(Math.abs(everything({ fabric: a.fabric, roads: a.roads } as never) - polygonArea(polygon([...d.boundary])))).toBeLessThan(1);
  expect(totalArea(intersection([now], a.roads.row))).toBeLessThan(0.01);
  return next;
};

describe('the four ways a block can be settled', () => {
  it('are told apart, and survive a save', () => {
    expect(shapeOf({ keep: true })).toBe('exact'); expect(shapeOf({ keep: true, hold: ['place', 'use'] })).toBe('adapts');
    expect(shapeOf({ keep: true, hold: ['place'], whole: true })).toBe('whole'); expect(shapeOf({})).toBe('open'); expect(shapeOf({ keep: true, hold: ['size'] })).toBe('open');
    expect(cleanHold({ hold: ['place'], whole: true })).toEqual({ hold: ['place'], whole: true });
    expect(cleanHold({ hold: ['size'], whole: true })).toEqual({ hold: ['size'] }); expect(cleanHold({ whole: true })).toEqual({});
  });
});

describe('a park meant to fill its street block', () => {
  it('is offered the whole of it, corners cut as the street cuts them, and nothing changes until it is taken up', () => {
    const r = look(site(110, 100, 'park', box(60, 50, 20, 20), { ...FREE, whole: true })), before = JSON.stringify(r.d), o = r.options.find((x) => x.kind === 'adapt')!;
    expect(r.options.length).toBe(1); expect(setsAside(o)).toBe(false); expect(o.then.lots).toBe(0);
    const next = agrees(r.d, r.sub, o), cell = layoutRequest(r.d).roads.blocks[0]!;
    expect(Math.abs(o.then.block - polygonArea(cell))).toBeLessThan(0.5); expect(polygon([...next.planned[0]!.ring]).outer.length).toBeGreaterThan(4);
    // The change in parkland is stated, in figures.
    expect(o.fit.find((f) => f.id === 'size:b')).toMatchObject({ now: o.now.block, then: o.then.block }); expect(o.fit.find((f) => f.id === 'fills:b')!.toward).toBe(true);
    expect(JSON.stringify(r.d)).toBe(before); expect(next.planned[0]).toMatchObject({ keep: true, whole: true, use: 'park' });
  }, 60_000);
});

describe('a development block beside lots', () => {
  it('shares its edges with proper rows, and the buildings shown are the ones the plan then has', () => {
    const r = look(site(200, 128, 'condo_townhouse', box(70, 85, 20, 20), FREE)), rows = r.options.find((o) => o.title.includes('every side but one'))!;
    expect(rows.now.undecided).toBeGreaterThan(3000); expect(rows.then.undecided + rows.then.deep).toBeLessThan(0.03 * rows.now.undecided);
    // It changes shape where it stands: most of its land stays in it, and how far it moves is said.
    expect(rows.change).toMatch(/^Its area goes from .* m\u00b2\. \d+% of the land it has now stays in it, and its middle moves \d+ m\./); expect(rows.fit.some((f) => f.id === 'place:b')).toBe(false);
    expect(rows.then.lots).toBeGreaterThan(rows.now.lots); expect(rows.then.developmentHomes).toBeGreaterThan(0);
    const next = agrees(r.d, r.sub, rows); expect(layoutOf(next).fabric.placed!.find((b) => b.id === 'b')!.town!.homes).toBe(rows.then.developmentHomes);
  }, 90_000);
});

describe('land held for a later phase', () => {
  it('does not grow only to hide undecided land', () => {
    const r = look(site(200, 128, 'future', box(70, 85, 20, 20), FREE));
    expect(r.refused.some((x) => x.title.includes('whole street block'))).toBe(true);
    // Rows of lots beside it do use land, and what the reserve gained is still counted as undecided.
    for (const o of r.options) { expect(o.then.lots).toBeGreaterThan(o.now.lots); expect(o.then.undecided).toBeGreaterThanOrEqual(o.then.block - o.now.block - 0.01); agrees(r.d, r.sub, o); }
    expect(r.options.length).toBeGreaterThan(0);
  }, 90_000);
});

describe('what must stay as it is', () => {
  it('leaves an exact outline alone, to the last digit, and says so', () => {
    const d = site(200, 128, 'condo_townhouse', box(70, 85, 20, 20), EXACT), sub = layoutOf(d), plan = localTries(d, sub, 'b', () => 'n');
    expect(plan.tries).toEqual([]); expect(plan.refused[0]!.why).toContain('fixed as it is'); expect(polygonArea(own(sub.fabric))).toBe(5950);
    // Nor does a redesign that starts from the land beside it.
    const piece = sub.fabric.remnants.findIndex((x) => !x.use && polygonArea(x.polygon) > 250), beside = localTries(d, sub, piece, () => 'n');
    expect(piece).toBeGreaterThan(-1); expect(beside.tries.some((t) => t.adapts || t.patch.planned?.some((b) => b.id === 'b' && b.ring !== d.planned[0]!.ring))).toBe(false);
  }, 60_000);
  it('keeps to an area that is fixed, and says which outlines that rules out', () => {
    const r = look(site(110, 100, 'park', box(60, 50, 20, 20), { keep: true, hold: ['place', 'size'] }));
    expect(r.options.filter((o) => Math.abs(o.then.block - o.now.block) > 0.011 * o.now.block)).toEqual([]); expect(r.refused.some((x) => x.why.includes('You fixed its area'))).toBe(true);
  }, 60_000);
  it('never enters land with another use on it', () => {
    const block = polygon(box(100, 80)), q = { block, own: polygon(box(30, 30, 10, 10)), shut: [polygon(box(20, 80, 80, 0))], row: [], streets: [], main: [], width: 0, lane: null, fixed: [], depth: { least: 25, target: 30, most: 40 } } as never;
    for (const w of blockFits(q)) expect(totalArea(intersection([w.land], [polygon(box(20, 80, 80, 0))]))).toBeLessThan(0.01);
    expect(blockFits(q)[0]!.kind).toBe('whole'); expect(fills(q)).toBeCloseTo(900 / 6400, 6);
  });
});

describe('the card', () => {
  it('sets what is fixed in one choice, undone in one step', () => {
    const st = () => useStore.getState(), d = site(110, 100, 'park', box(60, 50, 20, 20), EXACT); useStore.setState({ doc: d });
    st().holdBlock('b', { hold: ['place', 'use', 'program'], whole: true }); expect(shapeOf(st().doc.planned[0]!)).toBe('whole');
    st().holdBlock('b', { hold: null, whole: false }); expect(shapeOf(st().doc.planned[0]!)).toBe('exact'); expect(st().doc.planned[0]).not.toHaveProperty('whole');
    st().undo(); expect(st().doc.planned[0]).toEqual(d.planned[0]);
  });
});
