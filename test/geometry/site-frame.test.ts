/** A site's own frame (SPEC 26.15): one frame for the same land however it is drawn, and nothing lost by going into it and back. */
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { centroid, pt, signedArea, type Pt } from '../../src/geometry/index.ts';
import { cleanFrame, corners, inFrame, siteFrame } from '../../src/geometry/siteFrame.ts';
import { FORMS, inForm } from '../forms.ts';
import { FORM_SITES } from '../formSites.ts';

/** The site in its frame, from the corner nearest the frame's start, gone round one way. */
const drawn = (ring: readonly Pt[], marks: readonly Pt[] = []) => {
  const f = inFrame(siteFrame(ring, marks)!), r = corners(ring).map((p) => f.into(p)), round = signedArea(r) < 0 ? r.reverse() : r, k = round.reduce((b, p, i) => (p.x + p.y < round[b]!.x + round[b]!.y - 1e-4 ? i : b), 0);
  return [...round.slice(k), ...round.slice(0, k)];
};
const near = (a: readonly Pt[], b: readonly Pt[]) => { expect(a).toHaveLength(b.length); a.forEach((p, i) => expect(Math.hypot(p.x - b[i]!.x, p.y - b[i]!.y)).toBeLessThan(5e-6)); };

describe('one frame for one site', () => {
  it.each(Object.keys(FORM_SITES))('%s: the same in every form', (k) => {
    const d = FORM_SITES[k]!, base = drawn(d.boundary, d.accessPoints.map((a) => a.at));
    for (const f of FORMS) { const x = inForm(d, f); near(drawn(x.boundary, x.accessPoints.map((a) => a.at)), base); }
  });
  it('for any site at all, turned any way and put anywhere', async () => {
    // Points round a middle at uneven distances: no two sides or corners alike, so there is one answer.
    const ring = fc.array(fc.integer({ min: 60, max: 400 }), { minLength: 4, maxLength: 12 }).map((d) => d.map((r, i) => pt(r * Math.cos((2 * Math.PI * i) / d.length), r * Math.sin((2 * Math.PI * i) / d.length))));
    await fc.assert(fc.property(ring, fc.double({ min: 0, max: 360, noNaN: true }), fc.integer({ min: -5000, max: 5000 }), fc.boolean(), (r, deg, by, flip) => {
      const a = (deg * Math.PI) / 180, to = (p: Pt) => { const x = flip ? -p.x : p.x; return pt(x * Math.cos(a) - p.y * Math.sin(a) + by, x * Math.sin(a) + p.y * Math.cos(a) - by); };
      const m = centroid(r), marks = [pt(m.x + 31, m.y + 17)]; near(drawn(r.map(to), marks.map(to)), drawn(r, marks));
    }), { numRuns: 200, seed: 20261230 });
  });
  it('goes in and comes back to within a thousandth of a millimetre', async () => {
    await fc.assert(fc.property(fc.integer({ min: 0, max: 640000 }), fc.integer({ min: 0, max: 560000 }), (x, y) => { const f = inFrame(siteFrame(FORM_SITES.big!.boundary)!), p = pt(x / 1000, y / 1000), q = f.back(f.into(p)); expect(Math.hypot(p.x - q.x, p.y - q.y)).toBeLessThan(2e-6); }), { numRuns: 500, seed: 20261230 });
  });
  it('is none for what is not a site', () => { for (const r of [[], [pt(0, 0)], [pt(0, 0), pt(10, 0), pt(20, 0)]]) expect(siteFrame(r)).toBeNull(); });
  it('is read from a project only where it is a frame', () => {
    const f = siteFrame(FORM_SITES.six!.boundary)!; expect(cleanFrame(JSON.parse(JSON.stringify(f)))).toEqual(f);
    for (const bad of [null, {}, { ...f, along: f.at }, { ...f, across: { x: 'a', y: 1 } }, { ...f, across: f.along }]) expect(cleanFrame(bad)).toBeFalsy();
  });
});
