import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import { polygon, polygonArea, pt, type Pt } from '../../src/geometry/index.ts';
import { freshDoc, migrateDoc } from '../../src/app/docmodel.ts';
import { acceptance } from '../../src/app/lotEdits.ts';
import { parcelFor, parcelNow, pinsNow, staleDecisions, usedParcels, type Parcel } from '../../src/app/parcels.ts';

const box = (x: number, w: number, d = 30): Pt[] => [pt(x, 0), pt(x + w, 0), pt(x + w, d), pt(x, d)];
const lot = (number: number, ring: Pt[], bad?: number) => ({ id: `L${number}`, number, polygon: polygon(ring), lines: [], violations: bad === undefined ? [] : [{ ruleId: 'lot.area.min', title: 'Area', required: 400, provided: bad }] }) as never as { id: string; number: number; polygon: ReturnType<typeof polygon>; lines: never[]; violations: never[] };
const parcel = (ring: Pt[], number = 1): Parcel => ({ id: `pc${number}`, ring, number });

describe('a parcel is the land, not the number (SPEC 24.2)', () => {
  it('follows its lot when every lot is numbered again', () => {
    expect(parcelNow(parcel(box(20, 10), 3), [lot(1, box(0, 10)), lot(2, box(10, 10)), lot(9, box(20, 10))])).toEqual({ state: 'same', lot: 'L9', lots: ['L9'] });
  });
  it('knows a changed, a divided, a merged and a missing lot apart', () => {
    const p = parcel(box(20, 10));
    expect(parcelNow(p, [lot(1, box(19, 11))])).toMatchObject({ state: 'changed', lot: 'L1' });
    expect(parcelNow(p, [lot(1, box(20, 5)), lot(2, box(25, 5))])).toMatchObject({ state: 'split', lots: ['L1', 'L2'] });
    expect(parcelNow(p, [lot(1, box(20, 20))])).toMatchObject({ state: 'merged', lots: ['L1'] });
    expect(parcelNow(p, [lot(1, box(200, 10))])).toEqual({ state: 'gone', lots: [] });
    for (const s of [[lot(1, box(20, 5)), lot(2, box(25, 5))], [lot(1, box(20, 20))], [lot(1, box(200, 10))]]) expect(parcelNow(p, s).lot).toBeUndefined();
  });
  it('never puts a decision on a lot that is less than half the same land (property)', async () => {
    await fc.assert(fc.property(fc.array(fc.integer({ min: 4, max: 25 }), { minLength: 2, maxLength: 12 }), fc.array(fc.integer({ min: 4, max: 25 }), { minLength: 2, maxLength: 12 }), fc.nat(), (a, b, k) => {
      const row = (w: number[]) => { let x = 0; return w.map((v, i) => { const l = lot(i + 1, box(x, v)); x += v; return l; }); };
      const was = row(a)[k % a.length]!, now = row(b), r = parcelNow(parcel(was.polygon.outer), now);
      if (!r.lot) return;
      const [p, q] = [was.polygon.outer, now.find((l) => l.id === r.lot)!.polygon.outer], w = Math.min(p[1]!.x, q[1]!.x) - Math.max(p[0]!.x, q[0]!.x);
      expect(w / (p[1]!.x - p[0]!.x)).toBeGreaterThanOrEqual(0.5); expect(w / (q[1]!.x - q[0]!.x)).toBeGreaterThanOrEqual(0.5);
    }));
  });
});

describe('what is kept for a lot', () => {
  const doc = () => ({ ...freshDoc(), parcels: [parcel(box(20, 10), 3)] }), level = { kind: 'ffe' as const, lotId: 'L3', z: 101.5, parcel: 'pc3' };
  it('a floor level goes with its land through a new numbering, and to no other lot', () => {
    const d = { ...doc(), grading: { ...freshDoc().grading, pins: [level] } };
    expect(pinsNow(d, [lot(3, box(0, 10)), lot(8, box(20, 10))])).toEqual([{ ...level, lotId: 'L8' }]);
    expect(pinsNow(d, [lot(3, box(0, 10)), lot(4, box(60, 10))])).toEqual([]);
    expect(staleDecisions(d, [lot(3, box(0, 10))])).toMatchObject([{ what: 'level', inUse: false }]);
    expect(staleDecisions(d, [lot(8, box(20, 10))])).toEqual([]);
    expect(staleDecisions(d, [lot(8, box(19, 11))])).toMatchObject([{ what: 'level', lot: 'L8', inUse: true }]);
  });
  it('another kind of home on the same land keeps the level and asks for another look, until it is kept again', () => {
    const on = (typology: string) => ({ ...lot(8, box(20, 10)), typology }), first = parcelFor(on('single'), [], () => 'pc3');
    const d = { ...freshDoc(), parcels: first.parcels, grading: { ...freshDoc().grading, pins: [level] } };
    expect(staleDecisions(d, [on('single')])).toEqual([]);
    expect(staleDecisions(d, [on('street_town')])).toMatchObject([{ what: 'level', lot: 'L8', inUse: true, why: 'The lot is for another kind of home now.' }]);
    expect(staleDecisions({ ...d, parcels: parcelFor(on('street_town'), d.parcels, () => 'x').parcels }, [on('street_town')])).toEqual([]);
  });
  it('a level saved with a number only is listed, not put on whichever lot has that number now', () => {
    const d = { ...freshDoc(), grading: { ...freshDoc().grading, pins: [{ kind: 'ffe' as const, lotId: 'L3', z: 101.5 }] } }, lots = [lot(3, box(0, 10))];
    expect(pinsNow(d, lots)).toEqual([]);
    expect(staleDecisions(d, lots)).toHaveLength(1);
  });
  it('an acceptance that no longer holds is listed with its reason', () => {
    const l = lot(3, box(20, 10), 300), a = { ...acceptance(l, '2026-12-01')!, parcel: 'pc3' }, d = { ...doc(), acceptedLots: [a] };
    expect(staleDecisions(d, [lot(7, box(20, 10), 300)])).toEqual([]);
    expect(staleDecisions(d, [lot(7, box(20, 10), 280)])[0]).toMatchObject({ what: 'accepted', lot: 'L7' });
    expect(staleDecisions(d, [lot(7, box(20, 11), 330)])[0]!.why).toMatch(/different outline/);
    expect(staleDecisions(d, [lot(7, box(20, 5), 150), lot(8, box(25, 5), 150)])[0]!.why).toMatch(/divided/);
  });
  it('one parcel serves every decision on a lot, and goes when none is left', () => {
    let n = 0; const id = () => `n${++n}`, l = lot(1, box(0, 10)), one = parcelFor(l, [], id), two = parcelFor(l, one.parcels, id);
    expect(two.parcel.id).toBe(one.parcel.id);
    expect(usedParcels({ ...freshDoc(), parcels: two.parcels })).toEqual([]);
    expect(polygonArea(polygon(one.parcel.ring))).toBe(300);
  });
  it('is saved and opened again', () => {
    const d = { ...doc(), grading: { ...freshDoc().grading, pins: [level] } }, back = migrateDoc(JSON.parse(JSON.stringify(d)));
    expect(back.parcels).toEqual(d.parcels); expect(back.grading.pins).toEqual([level]);
  });
});
