/** Main street rows on a rear lane (SPEC Phase 17): their own lots, a public lane behind, homes across it, live-work units on request. */
import { beforeAll, describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import { centroid, difference, intersection, offset, polygonArea, pt, rect, totalArea, union } from '../src/geometry/index.ts';
import { housesOf } from '../src/principles/houses.ts';
import { MAIN_ROW_ID, mainFront, mainRow, takesRows, workSpace } from '../src/principles/mainRows.ts';
import { computeFabric, mainStreetsOf } from '../src/app/subdivide.ts';
import { defaultPrinciples, mergePrinciples, planTypes } from '../src/app/docmodel.ts';
import { yieldFromLayout } from '../src/app/yieldRun.ts';
import { fabricRequest, type Layout } from './fabricChecks.ts';
import { MEASUREMENT_SITES } from './measurementSites.ts';

const site = (key: string, o: object) => MEASUREMENT_SITES.find((s) => s.key === key)!.make(o);
const rowsOf = (l: Pick<Layout, 'fab'>) => l.fab.lots.filter((x) => x.typology === MAIN_ROW_ID);
/** The layout again with other lane settings. */
const again = (l: Layout, lanes: object) => { const doc = { ...l.doc, principles: { ...l.doc.principles, lanes: { ...l.doc.principles.lanes, ...lanes } } }; return { ...l, doc, fab: computeFabric(fabricRequest(doc, l.roads)) }; };

describe('which land takes a row', () => {
  const street = [{ points: [pt(-200, -10), pt(400, -10)], width: 20 }];
  it('counts only the edge on the main street, wherever the block stands and however long it is', () => {
    return fc.assert(fc.property(fc.double({ min: 20, max: 200, noNaN: true }), fc.double({ min: 0, max: 100, noNaN: true }), (w, x) => {
      expect(mainFront(rect(x, 0, x + w, 33), street)).toBeCloseTo(w, 6);
      expect(mainFront(rect(x, 5, x + w, 38), street)).toBe(0);
    }));
  });
  it('turns down a block with only its end on the main street', () => {
    const least = mainRow('homes.min') * mainRow('width');
    expect(takesRows(rect(0, 0, least + 1, 33), street)).toBe(true);
    expect(takesRows(rect(0, 0, 33, 160), street)).toBe(false);
  });
});

describe('rows on the 10 ha grid', () => {
  let l: Layout;
  beforeAll(() => { l = site('g10', { rows: true }); }, 60_000);

  it('lines the main street with narrow lots, each on a lane with homes across it, and none off the main street', () => {
    const rows = rowsOf(l), main = mainStreetsOf(l.roads);
    expect(rows.length).toBeGreaterThan(40);
    for (const r of rows) {
      expect(r.lane).toBeTruthy();
      expect(r.frontage).toBeGreaterThanOrEqual(mainRow('width') - 1e-3);
      expect(mainFront(r.polygon, main)).toBeGreaterThan(5);
    }
    for (const lane of l.fab.lanes) expect(l.fab.lots.some((x) => x.lane === lane.id && x.typology !== MAIN_ROW_ID)).toBe(true);
    expect(l.fab.validity).toEqual([]);
    expect(l.fab.remnants.filter((r) => !r.use)).toEqual([]);
  });

  it('keeps each row within the fewest and most homes', () => {
    const { houses } = housesOf(l.fab.lots), ids = new Set(rowsOf(l).map((r) => r.id)), own = houses.filter((h) => ids.has(h.lot));
    for (const b of union(offset(own.map((h) => h.footprint), 0.05))) {
      const n = own.filter((h) => totalArea(intersection([h.footprint], [b])) > 1).length;
      expect(n).toBeGreaterThanOrEqual(mainRow('homes.min'));
      expect(n).toBeLessThanOrEqual(mainRow('homes.max'));
    }
  });

  it('puts a house on every lot, with its garage on the lane, apart from the house, and no driveway', () => {
    const by = new Map(housesOf(l.fab.lots).houses.map((h) => [h.lot, h]));
    for (const r of rowsOf(l)) {
      const h = by.get(r.id)!;
      expect(h.access).toBe('lane');
      expect(h.driveway).toBeNull();
      expect(totalArea(intersection([h.garage], [h.footprint]))).toBeLessThan(1e-6);
      expect(totalArea(difference([h.footprint, h.garage], offset([r.polygon], 0.01)))).toBeLessThan(1e-6);
    }
  });

  it('leaves no gap and no overlap in the blocks', () => {
    const parts = [...l.fab.lots.map((x) => x.polygon), ...l.fab.lanes.flatMap((x) => x.polygon), ...l.fab.remnants.map((x) => x.polygon), ...l.fab.walkways.flatMap((w) => w.polygon)];
    const sum = parts.reduce((s, p) => s + polygonArea(p), 0), whole = totalArea(l.roads.blocks);
    expect(Math.abs(sum - whole)).toBeLessThan(0.01);
    expect(Math.abs(totalArea(union(parts)) - sum)).toBeLessThan(0.01);
  });

  it('makes every row home a plain home until the person asks for live-work units', () => {
    expect(l.fab.liveWork).toBeUndefined();
  });

  it('makes as many live-work units as asked, side by side, still counted as homes and never as shops', () => {
    const on = again(l, { liveWork: 6 }), work = on.fab.liveWork!, by = new Map(housesOf(on.fab.lots).houses.map((h) => [h.lot, h]));
    expect(work).toHaveLength(6);
    expect(on.fab.lots.map((x) => x.polygon)).toEqual(l.fab.lots.map((x) => x.polygon));
    for (const s of work) {
      const h = by.get(s.lot)!;
      expect(totalArea(difference([s.polygon], offset([h.footprint], 0.01)))).toBeLessThan(1e-6);
      expect(s.floor).toBeCloseTo(polygonArea(workSpace(h)!), 6);
    }
    // In each block they are an unbroken run from one end of the row.
    const open = new Set(work.map((x) => x.lot)), blocks = new Map<string, string[]>();
    for (const r of [...rowsOf(on)].sort((a, b) => centroid(a.polygon.outer).x - centroid(b.polygon.outer).x)) blocks.set(r.blockId, [...(blocks.get(r.blockId) ?? []), r.id]);
    for (const ids of blocks.values()) expect(ids.filter((id, k) => k > 0 && open.has(id) !== open.has(ids[k - 1]!)).length).toBeLessThanOrEqual(1);
    const values = (x: Layout) => Object.entries(yieldFromLayout(x.doc, x.roads, x.fab)!.byKey).map(([k, m]) => [k, m.value]);
    expect(values(on)).toEqual(values(l));
    expect(on.fab.traffic).toEqual(l.fab.traffic);
  }, 60_000);

  it('says so when there are fewer row homes than live-work units asked for', () => {
    expect(again(l, { liveWork: 500 }).fab.notes.join(' ')).toMatch(/can be live-work, fewer than the 500/);
  }, 60_000);

  it('leaves a block out when the person turns its row off, and its homes come from the mix again', () => {
    const id = rowsOf(l)[0]!.blockId, off = again(l, { rowBlocks: { [id]: false } });
    expect(rowsOf(off).some((r) => r.blockId === id)).toBe(false);
    expect(rowsOf(off).length).toBeGreaterThan(0);
    expect(off.fab.validity).toEqual([]);
  }, 60_000);

  it('reports the rows beside the mix, and counts their homes as townhouses', () => {
    const row = l.fab.mix.find((m) => m.typology === MAIN_ROW_ID)!;
    expect(row).toMatchObject({ beside: true, lots: rowsOf(l).length });
    expect(l.fab.mix.reduce((s, m) => s + m.lots, 0)).toBe(l.fab.lots.length);
    expect(l.fab.mix.filter((m) => !m.beside).reduce((s, m) => s + m.achieved, 0)).toBeCloseTo(100, 6);
    expect(planTypes(l.doc).at(-1)).toMatchObject({ id: MAIN_ROW_ID, kind: 'townhouse' });
  });
});

it('says why a plan has no rows', () => {
  expect(site('h10', { rows: true }).fab.notes.join(' ')).toMatch(/No main street rows fit/);
}, 60_000);

it('reads older projects with rows off', () => {
  const old = defaultPrinciples() as unknown as { lanes: object };
  old.lanes = { on: true, width: 8, blocks: {} };
  expect(mergePrinciples(old as never).lanes).toMatchObject({ on: true, rows: false, liveWork: 0, rowBlocks: {} });
});
