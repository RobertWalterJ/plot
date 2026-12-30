/** A large block the person asks for is not swallowed up to the streets round it, so that the street layout looks as if it reached more of the land. The site is invented. */
import { expect, it } from 'vitest';
import { polygonArea } from '../../src/geometry/index.ts';
import { rangeOf } from '../../src/principles/blocks.ts';
import { layBrief } from '../layBrief.ts';

// 31,547 m2 was laid for 20,000 when only the land outside the block was compared between the two street layouts.
it('keeps a block of 2 ha within the sizes it may have', () => {
  const { fab } = layBrief('hierarchy', [{ id: 'a', use: 'stacked_townhouse', count: 1, area: 20_000 }]), size = polygonArea(fab.placed![0]!.polygon), r = rangeOf({ area: 20_000 });
  expect(size).toBeGreaterThan(r.least); expect(size).toBeLessThan(r.most);
}, 240_000);
