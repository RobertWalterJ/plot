/**
 * The shape of a lot counts as much as its size (SPEC 26.20, 27.I). The allocation step lays a block out a second way, with shape counted
 * from the first cut and street corners drawn even, and keeps the better end. An ordinary layout stays as it was. Invented land.
 */
import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import { pt, signedArea, type Pt } from '../../src/geometry/index.ts';
import { allocateAll, planOf, wantsOf } from '../../src/app/allocate.ts';
import { migrateDoc, type Doc } from '../../src/app/docmodel.ts';
import { lotLineRoles } from '../../src/generators/lots/index.ts';
import { designDefault } from '../../src/generators/lots/designDefaults.ts';
import { lotForm, wedgeOf } from '../../src/generators/lots/lotForm.ts';
import { spreadOf } from '../../src/principles/lotSize.ts';
import { blockDoc, box } from './blocks.ts';

const wide = (w: number) => planOf({ ...blockDoc({ id: 'even', ring: box(0, 0, w, 90), lanes: true, planned: [{ id: 'm', use: 'condo_townhouse', ring: box(24, 58, 72, 90) }] }), shapeFirst: true });
type P = ReturnType<typeof wide>;
/** Where the side lines of the row along the south street meet it, from the west corner of the block. */
const cuts = (p: P): number[] => { const y = Math.min(...p.fabric.lots.flatMap((l) => l.polygon.outer.map((q) => q.y))), x0 = Math.min(...p.fabric.lots.flatMap((l) => l.polygon.outer.map((q) => q.x))), row = p.fabric.lots.filter((l) => l.polygon.outer.filter((q) => q.y < y + 1e-3).length > 1); return row.map((l) => Math.max(...l.polygon.outer.filter((q) => q.y < y + 1e-3).map((q) => q.x)) - x0).sort((a, b) => a - b).slice(0, -1); };

describe('with the shape of a lot counted, street corners and the lots on them', () => {
  const plan = wide(96), at = cuts(plan);
  it('cut a row between two like corners the same from either end', () => {
    expect(at.length).toBeGreaterThan(3); at.forEach((x, i) => expect(x + at[at.length - 1 - i]!).toBeCloseTo(96, 3));
  });
  it.each([0.001, 0.01])('move no side line of it further than the block is made wider: %s m', (by) => {
    const next = cuts(wide(96 + by)); expect(next).toHaveLength(at.length); next.forEach((x, i) => expect(Math.abs(x - at[i]!)).toBeLessThan(by + 1e-3));
  });
  it('take the extra width a corner lot wants from the yard on its side street', () => {
    const corner = plan.fabric.lots.filter((l) => l.corner); expect(corner.length).toBeGreaterThan(3);
    for (const l of corner) {
      expect(l.lines.filter((x) => x.role === 'secondFront')).toEqual([]);
      const side = Math.max(...l.lines.filter((x) => x.role === 'exteriorSide').map((x) => x.setback)), yard = l.lines.filter((x) => x.role === 'interiorSide').map((x) => x.setback);
      expect(wantsOf(l, plan.doc).corner).toBeCloseTo(Math.max(0, side - Math.min(...yard)) + designDefault('design.lot.cornerExtra'), 6);
    }
  });
  it('read no part of a rounded corner past its middle as a second front, at any angle (property)', () => {
    return fc.assert(fc.property(fc.integer({ min: 60, max: 120 }), fc.integer({ min: 3, max: 12 }), fc.double({ min: 0.1, max: 1, noNaN: true }), (angle, steps, last) => {
      // A lot with its front along the x axis, a corner of radius 5 drawn from one end with a short last step, and a side street at an angle to the front.
      const t = ((180 - angle) * Math.PI) / 180, r = 5, arc = Array.from({ length: steps + 1 }, (_, k) => { const a = -Math.PI / 2 + t * Math.min(1, k / (steps - 1 + last)); return pt(20 + r * Math.cos(a), r + r * Math.sin(a)); }), e = arc[arc.length - 1]!, u = pt(Math.cos(t), Math.sin(t)), far = pt(e.x + (u.x * 28) / u.y, e.y + 28), ring: Pt[] = [pt(0, 0), ...arc, far, pt(0, far.y)];
      expect(signedArea(ring)).toBeGreaterThan(0);
      const mid = arc.reduce((b, q, k) => (Math.abs(k / steps - 0.5) < Math.abs(b / steps - 0.5) ? k : b), 0), front = ring.slice(0, mid + 2), row = [{ outer: [pt(-50, -20), pt(90, -20), pt(90, 80), pt(far.x + 20, 80), pt(far.x, far.y), ...[...arc].reverse(), pt(0, 0), pt(-50, 0)], holes: [] }];
      const roles = lotLineRoles(ring, { front, sides: [[pt(0, 0), pt(0, far.y)]], dir: pt(0, 1), corner: true, openStart: true, openEnd: true, startSide: [pt(0, 0), pt(0, far.y)], row, shapeFirst: true });
      expect(roles.filter((x) => x.role === 'secondFront')).toEqual([]); expect(roles.some((x) => x.role === 'exteriorSide')).toBe(true);
    }), { numRuns: 200 });
  });
});

const outline = (r: number[][]): Pt[] => r.map(([x, y]) => pt(x!, y!));
const withFront = (r: number[][], n: number) => { const o = outline(r); return { id: 'x', polygon: { outer: o, holes: [] }, lines: o.map((a, i) => ({ a, b: o[(i + 1) % o.length]!, role: i < n ? 'front' : 'interiorSide' })) }; };

describe('the shape of a lot counts as much as its size', () => {
  it('counts a square metre a lot is short of a plain rectangle by as one of size cost', () => {
    const plain = { area: 400, wanted: 400, wedge: 0 }; expect(spreadOf([{ ...plain, wedge: 50 }]).cost - spreadOf([plain]).cost).toBeCloseTo(50, 9);
  });
  it('counts a pointed lot on a street corner, and not a lot round a turning circle', () => {
    const pointed = withFront([[0, 0], [30, 0], [30, 30]], 1); expect(wedgeOf(pointed)).toBeCloseTo(lotForm(pointed).short, 6); expect(wedgeOf(pointed)).toBeGreaterThan(300);
    const pie = withFront([[-5, 1.5], [0, 0], [5, 1.5], [14, 35], [-14, 35]].map(([x, y]) => [x!, x === 0 ? 3 : y!]), 2); expect(lotForm(pie).short).toBeGreaterThan(200); expect(wedgeOf(pie)).toBe(0);
  });
  it('leaves no pointed lots on the corners of a plain block', () => {
    const p = planOf({ ...blockDoc({ id: 'plain', ring: box(0, 0, 160, 90) }), shapeFirst: true }); expect(p.fabric.lots.length).toBeGreaterThan(8); expect(p.fabric.lots.filter((l) => lotForm(l).plain < 0.75).map((l) => l.id)).toEqual([]);
  }, 60_000);
});

describe('a semi far over the size it wants', () => {
  it('gives its land to a single where that is the better of the two', () => {
    const large = (p: P) => p.fabric.lots.filter((l) => l.typology === 'semi' && l.area > 500).length, singles = (p: P) => p.fabric.lots.filter((l) => l.typology === 'detached').length;
    const was = planOf(blockDoc({ id: 'taper', ring: [[0, 0], [90, 0], [70, 55], [0, 55]] })), now = allocateAll(was).plan; expect(large(was)).toBe(1);
    expect(large(now)).toBe(0); expect(singles(now)).toBeGreaterThan(singles(was)); expect(now.fabric.lots.filter((l) => l.status === 'action')).toEqual([]);
  }, 60_000);
});

describe('the second start', () => {
  const doc = blockDoc({ id: 'plain', ring: box(0, 0, 200, 50) }), again = (d: Doc) => migrateDoc(JSON.parse(JSON.stringify(d))), lots = (p: P) => p.fabric.lots.map((l) => l.polygon);
  it('is not used by an ordinary layout, nor by a project saved before it', () => { expect(planOf(doc).doc.shapeFirst).toBeUndefined(); expect(again(doc).shapeFirst).toBeUndefined(); expect(again({ ...doc, shapeFirst: true }).shapeFirst).toBe(true); });
  it('comes back the same from the saved project, and is not the worse for being shared out again', () => {
    const a = allocateAll(planOf(doc)).plan; expect(lots(planOf(again(a.doc)))).toEqual(lots(a)); expect('bySize' in a.doc).toBe(false);
  }, 300_000);
});
