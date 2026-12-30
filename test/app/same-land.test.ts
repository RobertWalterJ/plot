/**
 * The same planning problem drawn in another way gives the same plan (SPEC 26.15). Turned, moved, mirrored, gone round from
 * another corner or with extra points along its sides, the land, the roads round it and what is asked for are one problem.
 * What does belong to the ground, such as a compass bearing that was asked for, is not carried round with the drawing.
 * Before 2026-12-30 the six-sided site gave 171 lots on 7 streets as drawn, and 111 on 3 after a quarter turn.
 */
import { describe, expect, it } from 'vitest';
import { FORMS, type Form } from '../forms.ts';
import { FORM_SITES, laidIn, outcome } from '../formSites.ts';
import { shared, moved } from '../forms.ts';

const by = (id: string): Form => FORMS.find((f) => f.id === id)!;
describe('streets', () => {
  it.each(Object.keys(FORM_SITES).filter((k) => k !== 'big'))('%s: the same in all ten forms', (k) => {
    const base = laidIn(k, by('drawn'), false);
    for (const f of FORMS.slice(1)) { const a = laidIn(k, f, false); expect(a.doc.streets.length, f.name).toBe(base.doc.streets.length); expect(shared(moved(a.roads.row, f.back), base.roads.row), f.name).toBeGreaterThan(0.998); }
  }, 240_000); // 42 s at most by itself: ten street layouts of one site.
});
describe('the whole plan', () => {
  // One turned, one mirrored and one put at map coordinates here, one whose open land is cut out of its blocks, and two with parks, lanes and building blocks. All eleven sites in all ten forms are measured by npm run forms.
  it.each([['six', 'q1'], ['rect', 'odd'], ['four', 'mirror'], ['ell', 'map'], ['sixCluster', 'q2'], ['lanes', 'odd'], ['blocks', 'q1']] as const)('%s, %s: every lot, and every figure it is judged by', (k, id) => {
    const base = laidIn(k, by('drawn')), a = outcome(laidIn(k, by(id)), by(id), base), b = outcome(base, by('drawn'), base);
    expect(a.sameLots).toBe(b.lots); expect(a.lots).toBe(b.lots); expect(a.types).toEqual(b.types); expect(a.sameUndecided).toBeGreaterThan(0.99);
    expect([a.short, a.noHouse, a.faults]).toEqual([b.short, b.noHouse, b.faults]); expect(a.mixGap).toBeCloseTo(b.mixGap, 6);
    for (const [name, v] of Object.entries(b.figures)) expect(Math.abs((a.figures[name] ?? NaN) - v), name).toBeLessThan(1e-3 * Math.max(1, Math.abs(v)));
  }, 300_000); // Two whole plans of up to 12 ha each.
});
