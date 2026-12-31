/** Land trapped between a fixed pond and a rear lane: the lane is moved first, and the pond takes only the strip that is left. */
import { expect, it } from 'vitest';
import { noHouseFits } from '../../src/app/planEvaluation.ts';
import { BLOCKS, blockDoc } from './blocks.ts';
import { held } from './check.ts';
it('uses all of the land and hardly adds to the pond', () => { const a = held(blockDoc(BLOCKS.pond)); expect(a.was.land).toBeGreaterThan(3000); expect(a.joined!.find((j) => j.id === 'w')!.took).toBeLessThan(80); expect(a.plan.fabric.lots.filter(noHouseFits)).toEqual([]); }, 1_200_000);
