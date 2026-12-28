/** Leftover land has no use until the person gives it one (SPEC 6.21, 7.3). The site is invented. */
import { expect, it } from 'vitest';
import { landAccount } from '../../src/app/landAccount.ts';
import { useStore } from '../../src/app/store.ts';
import { polygonArea, rect } from '../../src/geometry/index.ts';

const piece = (x: number, more: object) => ({ polygon: rect(x, 0, x + 20, 20), kind: 'block' as const, reason: 'No use yet.', ...more });
const lay = (remnants: object[]) => useStore.setState((s) => ({ sub: { ...s.sub, fabric: { ...(s.sub.fabric ?? { lots: [], walkways: [], lanes: [] }), remnants } as never } }));

it('counts a leftover piece as land without a use, and says apart how much of it could be a park', () => {
  const a = landAccount({ lots: [], walkways: [], lanes: [], remnants: [piece(0, { could: 'park' }), piece(30, {}), piece(60, { use: 'park' })] } as never);
  expect(a.unresolved).toBeCloseTo(800, 6);
  expect(a.suggested).toBeCloseTo(400, 6);
  expect(a.open).toBeCloseTo(400, 6);
});

it('makes a park of a piece only when the person asks, as a park on the block list, and undo takes it back', () => {
  const s = () => useStore.getState(), was = { brief: s().doc.brief.length, planned: s().doc.planned.length };
  lay([piece(0, { could: 'park' }), piece(30, {})]);
  // A piece Plot suggests nothing for stays as it is.
  s().parkFromPiece(1);
  expect(s().doc.planned).toHaveLength(was.planned);
  s().parkFromPiece(0);
  expect(s().doc.brief).toHaveLength(was.brief + 1);
  const b = s().doc.planned.at(-1)!;
  expect(b).toMatchObject({ use: 'park', item: s().doc.brief.at(-1)!.id });
  expect(polygonArea({ outer: [...b.ring], holes: [] })).toBeCloseTo(400, 6);
  s().undo();
  expect(s().doc.planned).toHaveLength(was.planned);
  expect(s().doc.brief).toHaveLength(was.brief);
});
