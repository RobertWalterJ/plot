/** Lots cut again along their street: wide ones divided, lots no house fits repaired, and no plan given back worse than one in hand (SPEC 27.A4a, A4b). */
import { expect, it } from 'vitest';
import { largeLots, lessOf, planOf, recutRows, tooDeep, type Allocated, type Plan } from '../../src/app/allocate.ts';
import { noHouseFits } from '../../src/app/planEvaluation.ts';
import { combine, refused, type Cell } from '../../src/generators/lots/edit.ts';
import { cellsOfPlan } from '../../src/app/lotEdits.ts';
import { polygonArea, totalArea } from '../../src/geometry/index.ts';
import { BLOCKS, blockDoc } from './blocks.ts';
import { held } from './check.ts';

const asHand = (plan: Plan): Allocated => ({ plan, was: { land: 0, failing: 0 }, now: { land: 0, failing: plan.fabric.lots.filter((l) => l.status === 'action').length, noStreet: 0 }, lots: 0, largest: 0 });
const cut = (p: Plan, locked: string[] = []) => recutRows(asHand(p), { locked: new Set(locked), less: lessOf, tried: new Set() }).plan;
/** A plain block with some lots side by side made one by hand. */
function joinedLots(n: number): { plan: Plan; cell: Cell } {
  const p = planOf(blockDoc(BLOCKS.control)), cells = cellsOfPlan(p.fabric, p.doc.handLots), front = (id: string) => { const f = p.fabric.lots.find((l) => l.id === id)!.lines.find((x) => x.role === 'front')!; return [f.a, f.b] as const; };
  const inner = p.fabric.lots.filter((l) => !l.corner), run = inner.flatMap((l) => { const out = [l]; for (;;) { const b = front(out[out.length - 1]!.id)[1], next = inner.find((m) => !out.includes(m) && m.typology === l.typology && Math.hypot(front(m.id)[0].x - b.x, front(m.id)[0].y - b.y) < 0.1); if (!next || out.length === n) break; out.push(next); } return out.length === n ? [out] : []; })[0]!;
  const made = combine(run.map((l) => cells.get(l.id)!)); if (refused(made)) throw new Error(made.refused); const cell = { ...made.cells[0]!, id: 'wide' }, used = new Set(run.map((l) => cells.get(l.id)!.id));
  return { plan: planOf({ ...p.doc, handLots: { base: [...(p.fabric.hand?.base ?? [])], cells: [...p.doc.handLots.cells.filter((c) => !used.has(c.id)), cell] } }), cell };
}
it('divides a lot as wide as three into three, each with its house and its street', () => {
  const { plan } = joinedLots(3), after = cut(plan); expect(after.fabric.lots).toHaveLength(plan.fabric.lots.length + 2);
  expect(after.fabric.lots.filter((l) => noHouseFits(l) || tooDeep(l) || l.status === 'action')).toEqual([]);
  expect(totalArea(after.fabric.lots.map((l) => l.polygon))).toBeCloseTo(totalArea(plan.fabric.lots.map((l) => l.polygon)), 0);
});
it('leaves a lot the planner drew alone', () => { const { plan, cell } = joinedLots(3), after = cut(plan, ['wide']); const a = polygonArea({ outer: [...cell.ring], holes: [] }); expect(after.fabric.lots.some((l) => Math.abs(l.area - a) < 0.5)).toBe(true); });
it('gives the same lots each time', () => { const { plan } = joinedLots(3), at = () => cut(plan).fabric.lots.map((l) => l.polygon); expect(at()).toEqual(at()); });
it('leaves a plan that is right as it is', () => { const p = planOf(blockDoc(BLOCKS.control)); expect(cut(p).fabric.lots.length).toBe(p.fabric.lots.length); });
it('repairs the lots no house fits beside a park, and shares out the rest', () => {
  const a = held(blockDoc(BLOCKS.parkMid)), f = a.plan.fabric; expect(f.lots.filter(noHouseFits).map((l) => l.id)).toEqual([]); expect(f.lots.filter(tooDeep).map((l) => l.id)).toEqual([]);
  for (const x of largeLots(a.plan)) expect(x.why).toMatch(/street front|times their width|no division was found/);
}, 400_000);
it('ends no worse than either of its two starts', () => {
  // The start with the better first placing came to a largest lot of 1,751 m2, and the other to 1,535.
  const a = held(blockDoc(BLOCKS.uneven)); expect(Math.max(...a.plan.fabric.lots.map((l) => l.area))).toBeLessThan(1_536);
}, 900_000);
