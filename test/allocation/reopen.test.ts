/** A layout the person chose is held after the project is saved and opened again, whatever order a block's properties were written in. */
import { expect, it } from 'vitest';
import { askedMark } from '../../src/app/acceptedDesigns.ts';
import { migrateDoc, type Doc } from '../../src/app/docmodel.ts';
import { acceptLocal, localTries, tryLocal } from '../../src/app/localRedesign.ts';
import { layoutOf } from '../../src/app/subdivide.ts';
import { BLOCKS, blockDoc } from './blocks.ts';
const reopened = (d: Doc): Doc => migrateDoc(JSON.parse(JSON.stringify(d)));

it('marks a block the same whatever order its properties stand in', () => {
  const d = blockDoc(BLOCKS.uneven), turned = { ...d, planned: d.planned.map((b) => Object.fromEntries(Object.entries(b).reverse()) as unknown as typeof b) };
  expect(askedMark(turned, [d.boundary])).toBe(askedMark(d, [d.boundary])); expect(askedMark(reopened(turned), [d.boundary])).toBe(askedMark(d, [d.boundary]));
});
it('still tells a block that was changed', () => {
  const d = blockDoc(BLOCKS.uneven), moved = { ...d, planned: d.planned.map((b) => (b.id === 'm' ? { ...b, ring: b.ring.map((p) => ({ x: p.x + 1, y: p.y })) } : b)) };
  expect(askedMark(moved, [d.boundary])).not.toBe(askedMark(d, [d.boundary]));
});
it('keeps an accepted layout of a block with a development parcel', () => {
  const doc = blockDoc(BLOCKS.parcel), sub = layoutOf(doc); let held = 0;
  for (const t of localTries(doc, sub, 'm').tries.filter((x) => x.kind === 'adapt')) {
    const got = tryLocal(doc, sub, 'm', t), took = 'why' in got ? null : acceptLocal(doc, sub, got, { id: 'x', date: '' }); if (!took) continue;
    const now = { ...doc, ...took.patch } as Doc, a = layoutOf(now).fabric, b = layoutOf(reopened(now)).fabric;
    expect(a.designs?.length).toBe(1); expect(b.designs?.length).toBe(1); expect(b.lots.map((l) => l.polygon)).toEqual(a.lots.map((l) => l.polygon)); held++; break;
  }
  expect(held).toBe(1);
}, 120_000);
