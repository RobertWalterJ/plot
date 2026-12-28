/** Hand edits to lots (SPEC Phase 13): exact partition, the same rules as generated lots, and edits kept when the plan is laid out again. */
import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import { combine, dropNode, moveNode, refused, remove, simple, slideLine, snapLine, snapNode, split, splitSquare, stitch, type Cell, type Edit } from '../src/generators/lots/edit.ts';
import { intersection, polygonArea, totalArea, type Polygon, type Pt, type Ring } from '../src/geometry/index.ts';
import { besidePairs, cellPolygon, NO_HAND_LOTS, type HandLots } from '../src/generators/lots/hand.ts';
import { acceptance, acceptedOn, editLots, sanitiseHandLots, type LotEdit } from '../src/app/lotEdits.ts';
import { computeFabric, type FabricRequest, type FabricResult } from '../src/app/subdivide.ts';
import { LotCache } from '../src/generators/lots/index.ts';
import { fabricRequest } from './fabricChecks.ts';
import { MEASUREMENT_SITES } from './measurementSites.ts';

const box = (id: string, x: number, y: number, w: number, h: number, typology: string | null = 'a'): Cell => ({ id, typology, ring: [{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }] });
const area = (cs: readonly { ring: Ring }[]) => cs.reduce((s, c) => s + polygonArea(cellPolygon(c)), 0);
const cells = (e: Edit): Cell[] => { if (refused(e)) throw new Error(e.refused); return e.cells; };
const p = (x: number, y: number): Pt => ({ x, y });

describe('edit geometry on a small block', () => {
  // Two lots on a street along y = 0, one behind them, and one beside.
  const A = box('A', 0, 0, 12, 30), B = box('B', 12, 0, 12, 30), C = box('C', 0, 30, 24, 30), D = box('D', 24, 0, 12, 60);
  it('combines lots that touch and refuses lots that do not', () => {
    const [one] = cells(combine([A, B]));
    expect(area([one!])).toBeCloseTo(720, 9);
    expect(one!.ring).toHaveLength(4);
    expect(refused(combine([A, D]))).toBe(true);
  });
  it('splits by a line carried on to the edges, and square to the street', () => {
    const two = cells(split(C, p(10, 40), p(10, 45)));
    expect(two.map((c) => area([c])).sort((a, b) => a - b)).toEqual([300, 420]);
    const sq = cells(splitSquare(A, [p(0, 0), p(12, 0)], p(5, 0)));
    expect(area(sq)).toBeCloseTo(360, 9);
    expect(sq[0]!.ring.some((q) => q.x === 5 && q.y === 0)).toBe(true);
  });
  it('slides a side line along the street, keeping its direction', () => {
    const [a, b] = cells(slideLine(A, B, p(12, 10), p(14, 12)));
    expect([area([a!]), area([b!])].map((x) => Math.round(x * 1e6) / 1e6)).toEqual([420, 300]);
    expect(refused(slideLine(A, B, p(12, 10), p(40, 10)))).toBe(true);
  });
  it('moves a shared corner for every lot at it, and slides one on the street along the street', () => {
    const all = [A, B, C, D], moved = cells(moveNode(all, p(12, 30), p(11, 33)));
    expect(moved.map((c) => c.id).sort()).toEqual(['A', 'B', 'C']);
    expect(area(moved)).toBeCloseTo(1440, 9);
    const foot = cells(moveNode(all, p(12, 0), p(10, -5)));
    expect(foot.map((c) => c.id).sort()).toEqual(['A', 'B']);
    expect(foot.every((c) => c.ring.some((q) => Math.abs(q.x - 10) < 1e-9 && Math.abs(q.y) < 1e-9))).toBe(true);
    // A long rear edge two lots meet along bends only up to the next lot line.
    const E = box('E', 0, 30, 36, 30), bent = cells(moveNode([A, B, box('F', 24, 0, 12, 30), E], p(12, 30), p(12, 34)));
    expect(bent.find((c) => c.id === 'E')!.ring.some((q) => Math.abs(q.x - 24) < 1e-9 && Math.abs(q.y - 30) < 1e-9)).toBe(true);
    expect(refused(moveNode(all, p(0, 0), p(3, 0)))).toBe(true);
    expect(refused(moveNode(all, p(12, 30), p(12, 80)))).toBe(true);
  });
  it('gives a deleted lot to the lots either side, half each, or to the one chosen', () => {
    const E = box('E', 24, 0, 12, 30), F = [p(12, 0), p(24, 0)];
    const two = cells(remove(B, [A, C, E], { beside: ['A', 'E'], front: F }));
    expect(two.map((c) => area([c]))).toEqual([540, 540]);
    expect(area(cells(remove(B, [A, C, E], { into: 'C' })))).toBeCloseTo(1080, 9);
  });
  it('never loses land, whatever is moved (property)', async () => {
    await fc.assert(fc.property(fc.double({ min: -15, max: 15, noNaN: true }), fc.double({ min: -40, max: 40, noNaN: true }), fc.constantFrom(p(12, 30), p(12, 0), p(24, 30), p(24, 0)), (dx, dy, at) => {
      const all = [A, B, C, D], e = moveNode(all, at, p(at.x + dx, at.y + dy));
      if (refused(e)) return;
      expect(Math.abs(area(e.cells) - area(all.filter((c) => e.cells.some((x) => x.id === c.id))))).toBeLessThan(1e-7);
      expect(stitch(e.cells.map((c) => c.ring))).not.toBeNull();
    }), { numRuns: 300 });
  });
});

const site = (key: string) => { const l = MEASUREMENT_SITES.find((s) => s.key === key)!.make(); return { q: fabricRequest(l.doc, l.roads), fab: l.fab }; };
const run = (q: FabricRequest, hand: HandLots, cache?: LotCache): FabricResult => computeFabric({ ...q, hand }, cache);
const land = (f: FabricResult): Polygon[] => [...f.lots.map((l) => l.polygon), ...f.remnants.map((r) => r.polygon)];
let n = 0;
const newId = () => `h${++n}`;
const edited = (f: FabricResult, hand: HandLots, e: LotEdit): HandLots => { const r = editLots(f, hand, e, newId); if ('refused' in r) throw new Error(r.refused); return r.hand; };
/** Total overlap between pieces of the plan. */
const overlaps = (ps: Polygon[]) => ps.reduce((s, a, i) => s + (i + 1 < ps.length ? totalArea(intersection([a], ps.slice(i + 1))) : 0), 0);

/** The pieces after an edit cover the land they did, with no piece over another and no gap, however thin. */
function samePartition(before: readonly Cell[], e: Edit): void {
  const after = cells(e), gone = new Set([...after.map((c) => c.id), ...((e as { gone?: string[] }).gone ?? [])]), was = before.filter((c) => gone.has(c.id)), rest = before.filter((c) => !gone.has(c.id)), all = [...rest, ...after];
  expect(area(all)).toBeCloseTo(area(before), 6);
  expect(area(was)).toBeCloseTo(area(after), 6);
  for (const c of after) expect(simple(c.ring), JSON.stringify(c.ring)).toBe(true);
  for (const [i, c] of all.entries()) for (const o of all.slice(i + 1)) expect(totalArea(intersection([cellPolygon(c)], [cellPolygon(o)]))).toBeLessThan(1e-3);
}

describe('snapping a corner or a line to another', () => {
  // Three lots on a street along y = 0 with a leftover wedge between the second and third, and a leftover strip behind them.
  const A = box('A', 0, 0, 12, 30), B = box('B', 12, 0, 12, 30), C = box('C', 30, 0, 12, 30);
  const wedge: Cell = { id: 'W', typology: null, ring: [p(24, 0), p(30, 0), p(30, 30), p(24, 30)] }, strip: Cell = { id: 'S', typology: null, ring: [p(0, 30), p(42, 30), p(42, 36), p(20, 33), p(0, 34)] };
  const all = [A, B, C, wedge, strip];
  it('puts a corner exactly on another corner, or on a line, within reach, and leaves it where it is dropped beyond', () => {
    expect(snapNode(all, p(24, 30), p(29.6, 29.8), 1)).toEqual({ to: p(30, 30), on: 'corner' });
    const on = snapNode(all, p(24, 30), p(26, 34), 1);
    expect(on.on).toBe('line');
    expect(Math.abs((on.to.y - 33) / 3 - (on.to.x - 20) / 22)).toBeLessThan(1e-9);
    expect(snapNode(all, p(24, 30), p(26, 31), 0.5)).toEqual({ to: p(26, 31), on: null });
    // On the street it slides, so only corners along the street count.
    expect(snapNode(all, p(24, 0), p(29.7, 3), 4).to).toEqual(p(30, 0));
  });
  it('closes a leftover piece up when its corner is put on the corner across it', () => {
    const one = moveNode(all, p(24, 30), p(30, 30));
    samePartition(all, one);
    const left = cells(one).find((c) => c.id === 'W')!;
    expect(left.ring).toHaveLength(3);
    const now = [A, C, ...cells(one)], two = moveNode(now, p(24, 0), p(30, 0));
    samePartition(now, two);
    expect((two as { gone?: string[] }).gone).toEqual(['W']);
    expect(area(cells(two).filter((c) => c.id === 'B'))).toBeCloseTo(18 * 30, 9);
  });
  it('moves a rear line across the leftover land behind that lot alone, and closes it up', () => {
    const e = slideLine(B, strip, p(18, 30), p(18, 40));
    samePartition(all, e);
    const b = cells(e).find((c) => c.id === 'B')!;
    expect(b.ring.every((q) => q.x >= 12 - 1e-9 && q.x <= 24 + 1e-9)).toBe(true);
    expect(cells(e).filter((c) => !c.typology)).toHaveLength(2);
    // Part of the way, the land left stays one piece.
    const part = slideLine(strip, B, p(18, 30), p(18, 31));
    samePartition(all, part);
    expect(cells(part)).toHaveLength(2);
    // Back into the lot, the strip gains only that lot's rear.
    samePartition(all, slideLine(B, strip, p(18, 30), p(18, 27)));
    expect(snapLine(B, strip, p(18, 30), p(18, 32.8), 0.5).on).toBe('corner');
  });
  it('puts a new corner in a line, and takes it out again', () => {
    const e = moveNode(all, p(12, 10), p(14, 10));
    samePartition(all, e);
    const now = [C, wedge, strip, ...cells(e)], back = dropNode(now, p(14, 10));
    samePartition(now, back);
    expect(cells(back).map((c) => c.ring.length)).toEqual([4, 4]);
    expect(refused(dropNode(all, p(12, 30)))).toBe(true);
    expect(refused(dropNode(all, p(12, 0)))).toBe(true);
  });
  it('never takes a lot away, and never moves the edge of the block', () => {
    const now = cells(moveNode([A, B], p(12, 0), p(24, 0)));
    expect(refused(moveNode(now, p(12, 30), p(24, 30)))).toBe(true);
    expect(refused(moveNode(all, p(42, 36), p(40, 36)))).toBe(true);
  });
  it('leaves no gap and no overlap, whatever is dragged and wherever it snaps (property)', async () => {
    const spots = [p(12, 30), p(24, 30), p(30, 30), p(12, 0), p(24, 0), p(30, 0), p(12, 11), p(27, 30), p(30, 20)];
    const thin = [A, C, ...cells(moveNode(all, p(24, 30), p(30, 30)))];
    let drawn = 0, shut = 0;
    await fc.assert(fc.property(fc.array(fc.tuple(fc.constantFrom(...spots), fc.double({ min: -2, max: 44, noNaN: true }), fc.double({ min: -2, max: 38, noNaN: true })), { minLength: 1, maxLength: 3 }), fc.constantFrom(0.3, 2, 8), fc.constantFrom(all, thin), (moves, near, from) => {
      let now: Cell[] = from, k = 0;
      for (const [at, x, y] of moves) {
        const s = snapNode(now, at, p(x, y), near), e = moveNode(now, at, s.to);
        if (refused(e)) continue;
        samePartition(now, e);
        const used = new Set([...e.cells.map((c) => c.id), ...(e.gone ?? [])]);
        drawn++; shut += e.gone?.length ?? 0;
        now = [...now.filter((c) => !used.has(c.id)), ...e.cells.map((c) => ({ ...c, id: c.id || `n${++k}` }))];
      }
    }), { numRuns: 400 });
    expect(drawn).toBeGreaterThan(100);
    expect(shut).toBeGreaterThan(0);
  });
});

describe('edits on a laid-out plan', () => {
  const { q, fab } = site('rect'), cache = new LotCache();
  const pair = besidePairs(fab.lots).find((x) => x.a.kind === 'detached' && x.b.kind === 'detached' && !x.a.corner && !x.b.corner)!;
  const others = (f: FabricResult, not: string[]) => f.lots.filter((l) => !not.includes(l.id)).map((l) => `${l.id} ${l.typology} ${l.area.toFixed(3)} ${l.status}`);
  it('leaves the plan as it was where nothing is edited', () => {
    expect(others(run(q, NO_HAND_LOTS, cache), [])).toEqual(others(fab, []));
  });
  it('splits one lot into two, renumbers nothing else, and shows each rule the halves miss', () => {
    const hand = edited(fab, NO_HAND_LOTS, { kind: 'split-square', of: { lot: pair.a.id } }), f = run(q, hand, cache), mine = f.lots.filter((l) => l.hand);
    expect(f.lots).toHaveLength(fab.lots.length + 1);
    expect(mine).toHaveLength(2);
    expect(others(f, mine.map((l) => l.id))).toEqual(others(fab, [pair.a.id]));
    for (const l of mine) {
      expect(l.status).toBe('relief');
      const v = l.violations.find((x) => x.ruleId === 'lot.frontage.min')!;
      expect(v.provided).toBeCloseTo(l.frontage, 6);
      expect(v.citation.clause).toBeTruthy();
      expect(f.violations.filter((x) => x.geometryRef === l.id).length).toBe(l.violations.filter((x) => !x.unconfirmed).length);
    }
    expect(f.metrics.relief).toBe(fab.metrics.relief + 2);
    expect(Math.abs(totalArea(land(f)) - totalArea(land(fab)))).toBeLessThan(1e-6);
  });
  it('combines the halves again into the lot it was', () => {
    let hand = edited(fab, NO_HAND_LOTS, { kind: 'split-square', of: { lot: pair.a.id } });
    const f = run(q, hand, cache), mine = f.lots.filter((l) => l.hand);
    hand = edited(f, hand, { kind: 'combine', of: mine.map((l) => ({ lot: l.id })) });
    const back = run(q, hand, cache), lot = back.lots.find((l) => l.hand)!;
    expect(back.lots).toHaveLength(fab.lots.length);
    expect(lot).toMatchObject({ id: pair.a.id, status: pair.a.status });
    expect(lot.frontage).toBeCloseTo(pair.a.frontage, 3);
    expect(lot.depth).toBeCloseTo(pair.a.depth, 3);
  });
  it('flags a semi left without its partner, and the partner beside it', () => {
    const semi = besidePairs(fab.lots).find((x) => x.a.kind === 'semi-detached' && x.b.kind === 'semi-detached' && x.walled)!, single = q.typologies.find((t) => t.kind === 'detached')!.id;
    const f = run(q, edited(fab, NO_HAND_LOTS, { kind: 'retype', of: { lot: semi.a.id }, typology: single }), cache), left = f.lots.find((l) => l.id === semi.b.id)!;
    expect(f.lots.find((l) => l.id === semi.a.id)!.kind).toBe('detached');
    expect(left.status).toBe('action');
    expect(left.violations.map((v) => v.ruleId)).toContain('lot.group.units');
    // Its wall is now an outside wall, so it needs a side yard.
    expect(left.lines.filter((x) => x.role === 'interiorSide').every((x) => x.open)).toBe(true);
    expect(f.lots.filter((l) => l.status === 'action')).toHaveLength(fab.metrics.action + 1);
  });
  it('keeps edited lots where the rest is laid out again, and names those whose land is taken', () => {
    const { a, b } = pair, line = a.lines.find((x) => x.role === 'interiorSide' && [x.a, x.b].some((z) => Math.hypot(z.x - pair.foot.x, z.y - pair.foot.y) < 0.05))!, m = p((line.a.x + line.b.x) / 2, (line.a.y + line.b.y) / 2);
    const f0 = a.lines.find((x) => x.role === 'front')!, l0 = Math.hypot(f0.b.x - f0.a.x, f0.b.y - f0.a.y), along = p((f0.b.x - f0.a.x) / l0, (f0.b.y - f0.a.y) / l0);
    const hand = edited(fab, NO_HAND_LOTS, { kind: 'line', of: { lot: a.id }, with: { lot: b.id }, from: m, to: p(m.x + along.x * 0.7, m.y + along.y * 0.7) });
    const changed: FabricRequest = { ...q, lotDepth: (q.lotDepth ?? 32) - 3, typologies: q.typologies.map((t) => ({ ...t, share: t.kind === 'detached' ? 20 : t.share + 40 })) };
    const f = run(changed, hand), mine = f.lots.filter((l) => l.hand);
    expect(mine).toHaveLength(2);
    for (const c of hand.cells) expect(mine.some((l) => Math.abs(totalArea(intersection([l.polygon], [cellPolygon(c)])) - polygonArea(cellPolygon(c))) < 0.01 && Math.abs(l.area - polygonArea(cellPolygon(c))) < 1e-9)).toBe(true);
    expect(Math.abs(totalArea(land(f)) - totalArea(land(fab)))).toBeLessThan(0.02);
    expect(overlaps(land(f))).toBeLessThan(1e-3);
    expect(f.hand!.lost).toHaveLength(0);
    // The next edit is made on that plan, and nothing else on it moves.
    const second = f.lots.find((l) => !l.hand && l.kind === 'detached' && !l.corner)!, next = edited(f, hand, { kind: 'split-square', of: { lot: second.id } }), g = run(changed, next);
    expect(others(g, [...second.id, ...g.lots.filter((l) => l.hand).map((l) => l.id)])).toEqual(others(f, [second.id, ...f.lots.filter((l) => l.hand).map((l) => l.id)]));
    // A street over the edited lots takes their land: the edit is dropped and said so.
    const road = { outer: [p(m.x - 9, m.y - 9), p(m.x + 9, m.y - 9), p(m.x + 9, m.y + 9), p(m.x - 9, m.y + 9)], holes: [] };
    const h = run({ ...q, exclusions: [road] }, hand);
    expect(h.lots.some((l) => l.hand) && h.hand!.lost.length === 0).toBe(false);
  }, 60000);
  it('accepts a deficiency only while the lot and the rule are as they were', () => {
    const hand = edited(fab, NO_HAND_LOTS, { kind: 'split-square', of: { lot: pair.a.id } }), f = run(q, hand, cache), lot = f.lots.find((l) => l.hand)!, a = acceptance(lot, '2026-12-26')!;
    expect(a.rules.length).toBeGreaterThan(0);
    const g = computeFabric({ ...q, hand, accepted: [a] }, cache);
    expect(g.lots.filter((l) => l.accepted).map((l) => l.id)).toEqual([lot.id]);
    expect(acceptedOn({ ...lot, violations: lot.violations.map((v) => ({ ...v, provided: v.provided - 0.1 })) }, [a])).toBeNull();
    expect(acceptance(fab.lots.find((l) => l.status === 'pass')!, '2026-12-26')).toBeNull();
  });
  it('reads saved edits back, and drops ones that are not whole', () => {
    const hand = edited(fab, NO_HAND_LOTS, { kind: 'split-square', of: { lot: pair.a.id } });
    expect(sanitiseHandLots(JSON.parse(JSON.stringify(hand)))).toEqual(hand);
    expect(sanitiseHandLots({ cells: [{ id: 'x', ring: [{ x: 0 }], typology: 'a' }, null], base: 4 })).toEqual(NO_HAND_LOTS);
    expect(sanitiseHandLots(undefined)).toEqual(NO_HAND_LOTS);
  });
});
