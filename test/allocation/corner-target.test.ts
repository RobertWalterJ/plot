/**
 * A block the same both ways ought to be cut the same both ways, and a corner lot measured by the yard on its side street. Neither
 * holds today. Known faults of an ordinary layout, corrected only in the second beginning of the allocation step (SPEC 26.20, `shape-counts`). Invented land.
 */
import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import { pt, signedArea, type Pt } from '../../src/geometry/index.ts';
import { lotLineRoles } from '../../src/generators/lots/index.ts';
import { planOf, wantsOf } from '../../src/app/allocate.ts';
import { designDefault } from '../../src/generators/lots/designDefaults.ts';
import { blockDoc, box } from './blocks.ts';

const wide = (w: number) => planOf(blockDoc({ id: 'even', ring: box(0, 0, w, 90), lanes: true, planned: [{ id: 'm', use: 'condo_townhouse', ring: box(24, 58, 72, 90) }] }));
type P = ReturnType<typeof wide>;
/** Where the side lines of the row along the south street meet it, from the west corner of the block. */
const cuts = (p: P): number[] => { const y = Math.min(...p.fabric.lots.flatMap((l) => l.polygon.outer.map((q) => q.y))), x0 = Math.min(...p.fabric.lots.flatMap((l) => l.polygon.outer.map((q) => q.x))), row = p.fabric.lots.filter((l) => l.polygon.outer.filter((q) => q.y < y + 1e-3).length > 1); return row.map((l) => Math.max(...l.polygon.outer.filter((q) => q.y < y + 1e-3).map((q) => q.x)) - x0).sort((a, b) => a - b).slice(0, -1); };

describe('street corners and the lots on them', () => {
  const plan = wide(96), at = cuts(plan);
  it.fails('cuts a row between two like corners the same from either end', () => {
    expect(at.length).toBeGreaterThan(3); at.forEach((x, i) => expect(x + at[at.length - 1 - i]!).toBeCloseTo(96, 3));
  });
  it.fails.each([0.001, 0.01])('moves no side line of it further than the block is made wider: %s m', (by) => {
    const next = cuts(wide(96 + by)); expect(next).toHaveLength(at.length); next.forEach((x, i) => expect(Math.abs(x - at[i]!)).toBeLessThan(by + 1e-3));
  });
  it('gives a mirrored block the mirrored plan', () => {
    const ring = [[0, 0], [150, 0], [150, 66], [66, 66], [66, 120], [0, 120]] as [number, number][], over = ring.map(([x, y]) => [150 - x, y] as [number, number]).reverse();
    const read = (r: [number, number][], turned: boolean) => planOf(blockDoc({ id: 'ell2', ring: r, lanes: true })).fabric.lots.map((l) => { const o = l.polygon.outer, x = o.reduce((n, q) => n + q.x, 0) / o.length; return `${l.typology} ${l.area.toFixed(1)} ${(turned ? 150 - x : x).toFixed(1)} ${(o.reduce((n, q) => n + q.y, 0) / o.length).toFixed(1)}`; }).sort();
    expect(read(over, true)).toEqual(read(ring, false));
  }, 60_000);
  it.fails('takes the extra width a corner lot wants from the yard on its side street', () => {
    const corner = plan.fabric.lots.filter((l) => l.corner); expect(corner.length).toBeGreaterThan(3);
    for (const l of corner) {
      expect(l.lines.filter((x) => x.role === 'secondFront')).toEqual([]);
      const side = Math.max(...l.lines.filter((x) => x.role === 'exteriorSide').map((x) => x.setback)), yard = l.lines.filter((x) => x.role === 'interiorSide').map((x) => x.setback);
      expect(wantsOf(l, plan.doc).corner).toBeCloseTo(Math.max(0, side - Math.min(...yard)) + designDefault('design.lot.cornerExtra'), 6);
    }
  });
  it.fails('reads no part of a rounded corner past its middle as a second front, at any angle (property)', () => {
    return fc.assert(fc.property(fc.integer({ min: 60, max: 120 }), fc.integer({ min: 3, max: 12 }), fc.double({ min: 0.1, max: 1, noNaN: true }), (angle, steps, last) => {
      // A lot with its front along the x axis, a corner of radius 5 drawn from one end with a short last step, and a side street at an angle to the front.
      const t = ((180 - angle) * Math.PI) / 180, r = 5, arc = Array.from({ length: steps + 1 }, (_, k) => { const a = -Math.PI / 2 + t * Math.min(1, k / (steps - 1 + last)); return pt(20 + r * Math.cos(a), r + r * Math.sin(a)); }), e = arc[arc.length - 1]!, u = pt(Math.cos(t), Math.sin(t)), far = pt(e.x + (u.x * 28) / u.y, e.y + 28), ring: Pt[] = [pt(0, 0), ...arc, far, pt(0, far.y)];
      expect(signedArea(ring)).toBeGreaterThan(0);
      const mid = arc.reduce((b, q, k) => (Math.abs(k / steps - 0.5) < Math.abs(b / steps - 0.5) ? k : b), 0), front = ring.slice(0, mid + 2), row = [{ outer: [pt(-50, -20), pt(90, -20), pt(90, 80), pt(far.x + 20, 80), pt(far.x, far.y), ...[...arc].reverse(), pt(0, 0), pt(-50, 0)], holes: [] }];
      const roles = lotLineRoles(ring, { front, sides: [[pt(0, 0), pt(0, far.y)]], dir: pt(0, 1), corner: true, openStart: true, openEnd: true, startSide: [pt(0, 0), pt(0, far.y)], row });
      expect(roles.filter((x) => x.role === 'secondFront')).toEqual([]); expect(roles.some((x) => x.role === 'exteriorSide')).toBe(true);
    }), { numRuns: 200 });
  });
});
