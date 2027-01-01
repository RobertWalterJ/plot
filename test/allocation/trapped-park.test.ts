/** Land trapped between a fixed park and a rear lane: the park takes what it may, and the lane is moved so that lots take the rest. */
// A park that took no land is not in the list of blocks that grew.
import { expect, it } from 'vitest';
import { BLOCKS, blockDoc } from './blocks.ts';
import { held } from './check.ts';
it('uses all of the land and keeps the park within what it may grow', () => { const a = held(blockDoc(BLOCKS.bend)); expect(a.was.land).toBeGreaterThan(3000); expect(a.joined!.find((j) => j.id === 'p')?.share ?? 0).toBeLessThanOrEqual(0.1001); }, 1_200_000);
