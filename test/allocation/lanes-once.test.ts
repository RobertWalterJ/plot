/** The allocation step works out the lanes of a block once for the same land, however many trials it makes (SPEC 26.19). Invented land. */
import { expect, it, vi } from 'vitest';
const asked: string[] = [];
vi.mock('../../src/principles/lanes.ts', async (original) => {
  const m = await original<typeof import('../../src/principles/lanes.ts')>();
  return { ...m, insertLanes: (q: Parameters<typeof m.insertLanes>[0]) => { asked.push(JSON.stringify(q)); return m.insertLanes(q); } };
});
const { allocateAll, planOf } = await import('../../src/app/allocate.ts'), { blockDoc, box } = await import('./blocks.ts');

it('does not work the same lanes out again for every trial', () => {
  const start = planOf(blockDoc({ id: 'lane', ring: box(0, 0, 96, 90), lanes: true, planned: [{ id: 'm', use: 'condo_townhouse', ring: box(24, 58, 72, 90) }] }));
  asked.length = 0; const a = allocateAll(start); expect(a.plan.fabric.lanes.length).toBeGreaterThan(0);
  const times = new Map<string, number>(); for (const q of asked) times.set(q, (times.get(q) ?? 0) + 1);
  // A plan laid out anew asks once, and every trial made from it asks once between them.
  expect(Math.max(...times.values())).toBeLessThanOrEqual(3);
}, 120_000);
