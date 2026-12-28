/**
 * The store of finished blocks (SPEC Phase 14, src/generators/lots/pieceCache.ts) never changes a result: after a
 * street drag, a run that takes unchanged blocks from the store gives exactly what a fresh run gives, and a repeat of
 * the same plan is taken whole from the store. Sites are synthetic (test/measurementSites.ts).
 */
import { describe, expect, it } from 'vitest';
import { pt } from '../../src/geometry/index.ts';
import { LotCache } from '../../src/generators/lots/index.ts';
import type { StoredBlock } from '../../src/generators/lots/pieceCache.ts';
import type { Street } from '../../src/app/docmodel.ts';
import { SAMPLE_SUBDIVISION_ACCESS, SAMPLE_SUBDIVISION_SITE } from '../../src/app/sample.ts';
import { runLayout, type Layout, type RunOptions } from '../fabricChecks.ts';

const run = (streets: readonly Street[], style: 'grid' | 'hierarchy', o: RunOptions = {}) =>
  runLayout([...SAMPLE_SUBDIVISION_SITE], streets, 'curvilinear', style, SAMPLE_SUBDIVISION_ACCESS, o);
const plan = (r: Layout) => ({ lots: r.fab.lots, remnants: r.fab.remnants, notes: r.fab.notes });

/** Every street, with one interior point of street `k` moved by (dx, dy) metres: a drag. */
function dragged(streets: readonly Street[], k: number, dx: number, dy: number): Street[] {
  return streets.map((s, i) => {
    if (i !== k || s.points.length < 3) return s;
    const m = s.points.length >> 1;
    return { ...s, points: s.points.map((p, j) => (j === m ? pt(p.x + dx, p.y + dy) : p)) };
  });
}

describe('store of finished blocks', () => {
  for (const [style, leftovers] of [['grid', 'resolve'], ['hierarchy', 'defer']] as const) {
    describe(`10 ha site, ${style}, leftovers ${leftovers}`, () => {
      const base = runLayout([...SAMPLE_SUBDIVISION_SITE], 'propose', 'curvilinear', style, SAMPLE_SUBDIVISION_ACCESS, { leftovers });
      const streets = base.doc.streets;
      const store = new LotCache();
      const first = run(streets, style, { leftovers, cache: store });
      it('gives the plan a run without it gives', () => expect(plan(first)).toEqual(plan(run(streets, style, { leftovers }))), 20_000);
      it('takes a repeat of the same plan whole from the store', () => {
        const misses = store.misses;
        const again = run(streets, style, { leftovers, cache: store });
        expect(store.misses).toBe(misses);
        expect(plan(again)).toEqual(plan(first));
      });
      const movable = streets.map((s, i) => (s.points.length >= 3 ? i : -1)).filter((i) => i >= 0);
      for (const k of movable) {
        it(`after a 3 m drag of street ${k + 1}, gives exactly the fresh plan`, () => {
          const moved = dragged(streets, k, 3, -2);
          expect(plan(run(moved, style, { leftovers, cache: store }))).toEqual(plan(run(moved, style, { leftovers })));
        }, 120000);
      }
    });
  }
  it('kept with a saved plan, puts the plan together again without cutting a block', () => {
    const base = runLayout([...SAMPLE_SUBDIVISION_SITE], 'propose', 'curvilinear', 'grid', SAMPLE_SUBDIVISION_ACCESS, { leftovers: 'resolve' });
    const store = new LotCache();
    store.begin();
    const first = run(base.doc.streets, 'grid', { leftovers: 'resolve', cache: store });
    const file = JSON.parse(JSON.stringify(store.usedNow())) as StoredBlock[];
    expect(file.length).toBeGreaterThan(0);
    const opened = new LotCache();
    opened.seed(file); opened.seed(file);
    expect(opened.all().length).toBe(file.length);
    const again = run(base.doc.streets, 'grid', { leftovers: 'resolve', cache: opened });
    expect(opened.misses).toBe(0);
    expect(JSON.parse(JSON.stringify(plan(again)))).toEqual(JSON.parse(JSON.stringify(plan(first))));
  }, 60_000);
  it('a step kept by what it was given is worked out once, and each caller has its own copy', () => {
    const store = new LotCache();
    let n = 0;
    const make = (i: { w: number }) => { n++; return { lanes: [{ w: i.w }] }; };
    const a = store.once('lanes', { w: 6 }, make);
    a.lanes[0]!.w = 99;
    const b = store.once('lanes', { w: 6 }, make);
    expect(b).toEqual({ lanes: [{ w: 6 }] });
    b.lanes.pop();
    expect(store.once('lanes', { w: 6 }, make)).toEqual({ lanes: [{ w: 6 }] });
    expect(n).toBe(1);
    expect(store.once('paths', { w: 6 }, make)).toEqual({ lanes: [{ w: 6 }] });
    expect(store.once('lanes', { w: 7 }, make)).toEqual({ lanes: [{ w: 7 }] });
    expect(n).toBe(3);
  });
});
