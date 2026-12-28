/** Streets, blocks and lot rows fitted to one another (SPEC 6.23). Every shape here is invented. */
import { describe, expect, it } from 'vitest';
import { bufferLine, difference, intersection, polygon, polygonArea, pt, rect, totalArea, type Pt } from '../../src/geometry/index.ts';
import { filletPolyline } from '../../src/geometry/alignment.ts';
import { distToLine } from '../../src/principles/curvilinear.ts';
import { takingIn } from '../../src/principles/fitBlocks.ts';
import { clearOfBlocks, landWithoutUse, reconcile, type FitStreet, type ReconcileInput } from '../../src/principles/reconcile.ts';
import { badMeetings } from '../../src/principles/streetMeetings.ts';

const W = 20, st = (id: string, q: [number, number][], more: Partial<FitStreet> = {}): FitStreet => ({ id, points: q.map(([x, y]) => pt(x, y)), roadClass: 'local', width: W, ...more });
const right = (s: readonly FitStreet[]) => s.flatMap((x) => bufferLine(filletPolyline([...x.points], x.corner ?? 0), x.width / 2));
/** A site 300 m wide with a street down each side edge and streets across it at the heights given: rows of lots between them. */
const ladder = (ys: number[], top: number, more: Partial<ReconcileInput> = {}): ReconcileInput => ({
  site: rect(0, 0, 300, top), streets: [st('w', [[10, 0], [10, top]], { fixed: true }), st('e', [[290, 0], [290, top]], { fixed: true }), ...ys.map((y, i) => st(`s${i}`, [[10, y], [290, y]]))],
  blocks: [], shut: [], lotDepth: 32, maxLotDepth: 45, pinned: [], between: 400, minAngle: 70, local: { roadClass: 'local', width: W }, ...more,
});
const bad = (s: readonly FitStreet[]) => badMeetings(s.map((x) => ({ id: x.id, points: x.points, shape: filletPolyline([...x.points], x.corner ?? 0), width: x.width })), 70).length;

describe('land no row of lots can use', () => {
  it('is a band thinner than a row, and land further from a street than a lot may be deep, and nothing else', () => {
    // Rows: 64 m, then a band of 18 m, then 64 m.
    const thin = ladder([10, 94, 132, 216], 226), one = landWithoutUse(thin, thin.streets, []);
    expect(one.pieces).toHaveLength(1);
    expect(one.pieces[0]!.area).toBeCloseTo(260 * 18, 0);
    const deep = ladder([10, 160], 170), two = landWithoutUse(deep, deep.streets, []);
    expect(two.pieces).toHaveLength(1);
    expect(two.pieces[0]!.area).toBeCloseTo((130 - 90) * (260 - 90), -1);
    const good = ladder([10, 94, 178], 188);
    expect(landWithoutUse(good, good.streets, []).pieces).toEqual([]);
  });
});

describe('streets and blocks fitted to one another', () => {
  it('gives a thin band a full row by sliding or taking out a street beside it', () => {
    const q = ladder([10, 94, 132, 216], 226), r = reconcile(q);
    expect(r.changes.length).toBeGreaterThan(0);
    expect(r.waste[1]).toBeLessThan(0.1 * r.waste[0]);
    expect(landWithoutUse(q, r.streets, r.blocks).rows).toBeGreaterThan(landWithoutUse(q, q.streets, []).rows);
    expect(bad(r.streets)).toBeLessThanOrEqual(bad(q.streets));
  });
  it('runs a street through land too deep for lots', () => {
    const q = ladder([10, 160], 170), r = reconcile(q);
    expect(r.changes.map((c) => c.kind)).toContain('added');
    expect(r.waste[1]).toBeLessThan(0.2 * r.waste[0]);
  });
  it('leaves a layout with nothing wrong as it is', () => {
    const q = ladder([10, 94, 178], 188), r = reconcile(q);
    expect(r.changes).toEqual([]);
    expect(r.streets).toEqual(q.streets);
  });
  it('moves nothing the person fixed, and leaves the land without a use where only that would help', () => {
    const q = ladder([10, 94, 132, 216], 226), all = { ...q, streets: q.streets.map((s) => ({ ...s, fixed: true })) }, r = reconcile(all);
    expect(r.changes).toEqual([]);
    expect(r.waste[1]).toBe(r.waste[0]);
    // With one of them free, only that one changes.
    const one = { ...q, streets: q.streets.map((s) => (s.id === 's2' ? s : { ...s, fixed: true })) }, got = reconcile(one);
    for (const s of one.streets.filter((x) => x.fixed)) expect(got.streets.find((x) => x.id === s.id)).toEqual(s);
  });
  it('keeps every street off fixed blocks and kept land, and keeps ways in where they are', () => {
    const block = polygon(rect(60, 142, 160, 206).outer), kept = rect(180, 20, 280, 84), q = ladder([10, 94, 132, 216], 226, { blocks: [{ polygon: block, fixed: true, least: 0, most: Infinity }], shut: [kept], pinned: [pt(10, 0), pt(290, 0)] }), r = reconcile(q);
    expect(totalArea(intersection(right(r.streets), [block, kept]))).toBeLessThan(1);
    expect(r.blocks[0]!.polygon).toEqual(block);
    const gate = ladder([94, 132], 226, { streets: [st('in', [[0, 94], [290, 94]]), st('e', [[290, 0], [290, 226]], { fixed: true }), st('w', [[10, 0], [10, 226]], { fixed: true }), st('x', [[10, 132], [290, 132]])], pinned: [pt(0, 94)] }), g = reconcile(gate);
    const at = (s: readonly FitStreet[]) => s.some((x) => distToLine(pt(0, 94), x.points) < 1e-6);
    expect(at(g.streets)).toBe(true);
  });
  it('takes the edge of a generated block along with the street it stands on, within the size asked for', () => {
    const own = rect(100, 104, 160, 122), q = ladder([10, 94, 132, 216], 226, { blocks: [{ polygon: own, least: 900, most: 2400 }] }), r = reconcile(q), a = polygonArea(r.blocks[0]!.polygon);
    expect(a).toBeGreaterThanOrEqual(900);
    expect(a).toBeLessThanOrEqual(2400);
    expect(totalArea(intersection(right(r.streets), r.blocks.map((b) => b.polygon)))).toBeLessThan(1);
  });
  it('gives the same answer every time', () => {
    const q = ladder([10, 94, 132, 216], 226);
    expect(JSON.stringify(reconcile(q))).toBe(JSON.stringify(reconcile(q)));
  });
});

describe('a street over a block the person fixed', () => {
  it('is never part of a layout: the stretch between its junctions goes, and the rest stays', () => {
    const block = rect(100, 80, 180, 120), streets = [st('m', [[0, 100], [300, 100]]), st('a', [[60, 0], [60, 200]]), st('b', [[220, 0], [220, 200]]), st('k', [[0, 0], [300, 0]], { fixed: true })], r = clearOfBlocks(streets, [block]);
    expect(r.cut).toHaveLength(1);
    expect(totalArea(intersection(right(r.streets), [block]))).toBeLessThan(1);
    expect(r.streets.filter((s) => s.id.startsWith('m')).map((s) => s.points.map((p: Pt) => Math.round(p.x)))).toEqual([[0, 60], [220, 300]]);
    expect(clearOfBlocks(streets, [rect(100, 130, 180, 180)]).cut).toEqual([]);
  });
});

describe('a shape offered for a fixed block', () => {
  it('takes in the strips beside it too thin for lots, and only those', () => {
    const cell = rect(0, 0, 200, 80), own = rect(12, 0, 100, 80), to = takingIn(own, [cell], 24, 150)!;
    expect(totalArea(difference([own], [to]))).toBeLessThan(1);
    expect(polygonArea(to)).toBeCloseTo(100 * 80, -1);
    // Rows of lots fit on every side: nothing to offer.
    expect(takingIn(rect(60, 0, 140, 80), [cell], 24, 150)).toBeNull();
  });
});
