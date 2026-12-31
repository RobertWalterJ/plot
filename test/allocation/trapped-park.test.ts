/** Land trapped between a fixed park and a rear lane: the park takes what it may, and the lane is moved so that lots take the rest. */
import { expect, it } from 'vitest';
import { BLOCKS, blockDoc } from './blocks.ts';
import { held } from './check.ts';
it('uses all of the land and keeps the park within what it may grow', () => { const a = held(blockDoc(BLOCKS.bend)); expect(a.was.land).toBeGreaterThan(3000); expect(a.joined!.find((j) => j.id === 'p')!.share).toBeLessThanOrEqual(0.1001); }, 1_200_000);
