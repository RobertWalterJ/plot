import { describe, expect, it } from 'vitest';
import { intersection, polygonArea, pt, rect, totalArea, type Pt } from '../../src/geometry/index.ts';
import { cutRow, rowDepth } from '../../src/generators/lots/rowEdit.ts';
import { refused, type Cell } from '../../src/generators/lots/edit.ts';
import { cellPolygon } from '../../src/generators/lots/hand.ts';
import { freshDoc, migrateDoc, type Doc } from '../../src/app/docmodel.ts';
import { layoutOf } from '../../src/app/subdivide.ts';
import { editLots } from '../../src/app/lotEdits.ts';
import { depthOf, planRow, rowOf } from '../../src/app/lotRows.ts';

const lot = (id: string, x: number, w: number, y = 0, h = 30): Cell => ({ id, ring: rect(x, y, x + w, y + h).outer, typology: 'd' });
const sum = (c: readonly Cell[]) => c.reduce((s, x) => s + polygonArea(cellPolygon(x)), 0);
const apart = (c: readonly Cell[]) => { for (let i = 0; i < c.length; i++) for (let j = i + 1; j < c.length; j++) expect(totalArea(intersection([cellPolygon(c[i]!)], [cellPolygon(c[j]!)]))).toBeLessThan(0.02); };
const front = (a: number, b: number): [Pt, Pt][] => [[pt(a, 0), pt(b, 0)]];

describe('a whole row of lots edited at once (SPEC 24.5)', () => {
  it('is divided again across the same land, with the leftover beside it taken in', () => {
    const row = [lot('a', 0, 9), lot('b', 9, 12), lot('c', 21, 15)], left: Cell = { id: 'p', ring: [pt(36, 0), pt(46, 0), pt(40, 30), pt(36, 30)], typology: null };
    const r = cutRow([...row, left], front(0, 36), [0.25, 0.5, 0.75], 'd'); if (refused(r)) throw new Error(r.refused);
    expect(r.cells).toHaveLength(4); expect(sum(r.cells)).toBeCloseTo(sum([...row, left]), 6); apart(r.cells);
    expect(r.cells.slice(0, 3).map((c) => polygonArea(cellPolygon(c)))).toEqual([345, 345, 345].map((v) => expect.closeTo(v, 6)));
  });
  it('keeps a curved row square to its street', () => {
    const deg = Array.from({ length: 21 }, (_, i) => i * 2), ring = deg.map((a) => pt(100 * Math.cos((a * Math.PI) / 180), 100 * Math.sin((a * Math.PI) / 180))), out = [...deg].reverse().map((a) => pt(70 * Math.cos((a * Math.PI) / 180), 70 * Math.sin((a * Math.PI) / 180)));
    const land: Cell = { id: 'a', ring: [...ring, ...out], typology: 'd' }, r = cutRow([land], ring.slice(1).map((q, i) => [ring[i]!, q]), [0.2, 0.4, 0.6, 0.8], 'd'); if (refused(r)) throw new Error(r.refused);
    expect(sum(r.cells)).toBeCloseTo(sum([land]), 5); apart(r.cells);
    const a = r.cells.map((c) => polygonArea(cellPolygon(c))); expect(Math.max(...a) / Math.min(...a)).toBeLessThan(1.03);
  });
  it('takes one depth, from or to the lots behind, and leaves their side lines on their own lines', () => {
    const row = [lot('a', 0, 10, 0, 28), lot('b', 10, 10, 0, 30), lot('c', 20, 10, 0, 32)];
    const behind: Cell[] = [{ id: 'x', ring: [pt(0, 28), pt(10, 28), pt(10, 30), pt(15, 30), pt(15, 60), pt(0, 60)], typology: 'd' }, { id: 'y', ring: [pt(15, 30), pt(20, 30), pt(20, 32), pt(30, 32), pt(45, 32), pt(45, 60), pt(15, 60)], typology: 'd' }];
    for (const depth of [26, 30, 34]) {
      const r = rowDepth(row, behind, front(0, 30), depth); if (refused(r)) throw new Error(r.refused);
      expect(sum(r.cells)).toBeCloseTo(sum([...row, ...behind]), 5); apart(r.cells);
      expect(r.cells.slice(0, 3).map((c) => polygonArea(cellPolygon(c)))).toEqual([1, 1, 1].map(() => expect.closeTo(depth * 10, 5)));
      expect(r.cells.map((c) => c.id)).toEqual(['a', 'b', 'c', 'x', 'y']);
    }
    expect(rowDepth(row, behind, front(0, 30), 70)).toHaveProperty('refused'); expect(rowDepth(row, [], front(0, 30), 25)).toHaveProperty('refused');
  });

  const doc: Doc = migrateDoc({ ...freshDoc(), mode: 'subdivision', boundary: rect(0, 0, 260, 170).outer, streets: [{ id: 's', points: [pt(0, 10), pt(260, 10)], roadClass: 'local' }, { id: 't', points: [pt(0, 95), pt(260, 95)], roadClass: 'local' }] } as Doc);
  const sub = layoutOf(doc, true);
  const rows = sub.fabric.lots.map((l) => rowOf(sub.fabric, l.id)!).filter((r, i, all) => r.inner.length >= 5 && all.findIndex((x) => x.lots.some((l) => l.id === r.lots[0]!.id)) === i), row = rows[0]!;
  let k = 0; const apply = (d: Doc, e: Parameters<typeof editLots>[2]) => { const r = editLots(sub.fabric, d.handLots, e, () => `h${++k}`); if ('refused' in r) throw new Error(r.refused); const next = { ...d, handLots: r.hand }; return { doc: next, ...layoutOf(next, true) }; };
  const land = (f: typeof sub.fabric) => [...f.lots, ...f.remnants].reduce((s, x) => s + polygonArea(x.polygon), 0);
  const same = (f: typeof sub.fabric, ids: Set<string>) => sub.fabric.lots.filter((l) => !ids.has(l.id)).every((l) => f.lots.some((m) => m.id === l.id && JSON.stringify(m.polygon) === JSON.stringify(l.polygon)));
  for (const t of doc.lotMix.typologies) it(`on a laid out plan, changes type to ${t.id} with every lot meeting its rules and nothing else moving`, () => {
    const of = row.inner.map((l) => ({ lot: l.id })), ids = new Set(row.inner.map((l) => l.id)), p = planRow(doc, sub, of, t.id);
    if (!p) return;
    const after = apply(doc, p.edit), mine = after.fabric.lots.filter((l) => l.hand);
    expect(p.short).toBe(0); expect(mine).toHaveLength(p.count); expect(mine.every((l) => l.typology === t.id && l.status === 'pass')).toBe(true);
    expect(land(after.fabric)).toBeCloseTo(land(sub.fabric), 1); expect(same(after.fabric, ids)).toBe(true);
  }, 20_000);
  it('gives a row one depth on a laid out plan, and says so where it cannot', () => {
    const fits = rows.filter((r) => !('refused' in editLots(sub.fabric, doc.handLots, { kind: 'row-depth', of: r.lots.map((l) => ({ lot: l.id })), depth: depthOf(r.lots) - 1 }, () => 'z')));
    expect(fits.length).toBeGreaterThan(0);
    const ids = fits[0]!.lots.map((l) => ({ lot: l.id })), at = depthOf(fits[0]!.lots), after = apply(doc, { kind: 'row-depth', of: ids, depth: at - 1 });
    expect(land(after.fabric)).toBeCloseTo(land(sub.fabric), 1); expect(after.fabric.lots).toHaveLength(sub.fabric.lots.length);
    expect(editLots(sub.fabric, doc.handLots, { kind: 'row-depth', of: ids, depth: 200 }, () => 'z')).toHaveProperty('refused');
  });
});
