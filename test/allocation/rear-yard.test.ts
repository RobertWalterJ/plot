/** A lot keeps its rear yard, whatever Plot wrote for an earlier shape of it (SPEC 26.20). Invented land. */
import { describe, expect, it } from 'vitest';
import { allocateAll, planOf } from '../../src/app/allocate.ts';
import { blockDoc, BLOCKS, box } from './blocks.ts';

describe('a lot keeps its rear yard', () => {
  const doc = blockDoc({ id: 'plain', ring: box(0, 0, 160, 90) }), lot = planOf(doc).fabric.lots.find((l) => !l.corner && l.lines.filter((x) => x.role === 'rear').length === 1)!, rear = lot.lines.find((x) => x.role === 'rear')!;
  const at = { x: (rear.a.x + rear.b.x) / 2, y: (rear.a.y + rear.b.y) / 2 }, o = lot.polygon.outer, inside = { x: o.reduce((n, q) => n + q.x, 0) / o.length, y: o.reduce((n, q) => n + q.y, 0) / o.length };
  const read = (more: object) => planOf({ ...doc, lotLineRoles: [{ lot: lot.id, at, role: 'interiorSide', inside, ...more }] } as typeof doc).fabric.lots.find((l) => l.id === lot.id)!.lines.filter((x) => x.role === 'rear').length;
  it('whatever a role Plot wrote for an earlier shape of it says', () => { expect(read({})).toBe(1); }, 60_000);
  it('unless the person says otherwise', () => { expect(read({ parcel: 'pc1' })).toBe(0); }, 60_000);
});
describe('a finished plan', () => {
  it('has a rear lot line on every lot that backs onto something other than a street', () => {
    const f = allocateAll(planOf(blockDoc(BLOCKS.parcel))).plan.fabric; expect(f.lots.filter((l) => l.lines.some((x) => x.auto === 'rear') && !l.lines.some((x) => x.role === 'rear')).map((l) => l.id)).toEqual([]);
  }, 300_000);
});
