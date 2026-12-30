/**
 * Finishing a plan's blocks side by side (src/app/gen.worker.ts) gives exactly the plan one run gives: each share cuts
 * its own blocks, the finished blocks pass between runs as plain data, and the last run takes every one from the store.
 */
import { describe, expect, it } from 'vitest';
import { LotCache, NotStored, PENDING } from '../../src/generators/lots/index.ts';
import { SAMPLE_SUBDIVISION_ACCESS, SAMPLE_SUBDIVISION_SITE } from '../../src/app/sample.ts';
import { runLayout, type Layout } from '../fabricChecks.ts';

const plan = (r: Layout) => ({ lots: r.fab.lots, remnants: r.fab.remnants, notes: r.fab.notes });
const pending = (r: Layout) => r.fab.remnants.filter((x) => x.reason === PENDING).length;

describe('blocks finished in shares', () => {
  it('give the plan one run gives, with every block finished once', () => {
    const lay = (streets: Layout['doc']['streets'] | 'propose', o: Parameters<typeof runLayout>[5]) => runLayout([...SAMPLE_SUBDIVISION_SITE], streets, 'curvilinear', 'hierarchy', SAMPLE_SUBDIVISION_ACCESS, { ...o, regular: false, sideBySide: true });
    const store = new LotCache(), first = lay('propose', { leftovers: 'defer', cache: store }), { streets, frame } = first.doc;
    expect(pending(first)).toBeGreaterThan(0);
    const of = 3, done = new Map<string, number>(), stored = store.all();
    const parts = [0, 1, 2].map((part) => {
      const own = new LotCache(), out: ReturnType<LotCache['all']> = [];
      for (const b of structuredClone(stored)) own.put(b.key, b.entry);
      own.onPut = (key, entry) => { out.push(structuredClone({ key, entry })); done.set(key, (done.get(key) ?? 0) + 1); };
      lay(streets, { frame, leftovers: 'resolve', cache: own, share: { part, of } });
      return out;
    });
    // No block is given to two shares, and no share is left with nothing.
    expect(Math.max(...done.values())).toBe(1);
    expect(parts.every((p) => p.length > 0)).toBe(true);
    // With one share in, the plan shows those blocks finished and the rest as first cut.
    for (const b of parts[0]!) store.put(b.key, b.entry);
    const held = lay(streets, { frame, leftovers: 'held', cache: store });
    expect(pending(held)).toBeLessThanOrEqual(pending(first));
    for (const b of parts.slice(1).flat()) store.put(b.key, b.entry);
    const misses = store.misses, last = lay(streets, { frame, leftovers: 'resolve', cache: store });
    expect(store.misses).toBe(misses);
    expect(plan(last)).toEqual(plan(lay(streets, { frame, leftovers: 'resolve' })));
  }, 240_000);

  it('one helper finishes a small site for a run held to the store, which stops at a block that is not in it', () => {
    const lay = (streets: Layout['doc']['streets'] | 'propose', o: Parameters<typeof runLayout>[5]) => runLayout([...SAMPLE_SUBDIVISION_SITE], streets, 'curvilinear', 'hierarchy', SAMPLE_SUBDIVISION_ACCESS, o);
    const store = new LotCache(), { streets, frame } = lay('propose', { leftovers: 'defer', cache: store }).doc;
    expect(() => lay(streets, { frame, leftovers: 'resolve', cache: store.view() })).toThrow(NotStored);
    const own = new LotCache();
    for (const b of structuredClone(store.all())) own.put(b.key, b.entry);
    own.onPut = (key, entry) => store.put(key, structuredClone(entry));
    lay(streets, { frame, leftovers: 'resolve', cache: own, share: { part: 0, of: 1 } });
    expect(plan(lay(streets, { frame, leftovers: 'resolve', cache: store.view() }))).toEqual(plan(lay(streets, { frame, leftovers: 'resolve' })));
  }, 240_000);
});
