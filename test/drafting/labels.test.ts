import { describe, expect, it } from 'vitest';
import { buildDraftPlanSheet } from '../../src/drafting/draftPlanSheet.ts';
import { buildRegisteredPlanSheet } from '../../src/drafting/registeredPlanSheet.ts';
import { boxesMeet, textBox } from '../../src/drafting/labelRoom.ts';
import { straightFronts } from '../../src/drafting/lotKit.ts';
import type { Drawing } from '../../src/drafting/drawing.ts';
import { pointInPolygon, pt } from '../../src/geometry/index.ts';
import { layout, texts } from './kit.ts';

const ten = layout('fixtures/subdivision-10ha.json');
/** The same site with its street corners rounded, as the app lays it out. */
const rounded = layout('fixtures/subdivision-10ha.json', undefined, undefined, 5);
/** Every pair of labels on a sheet that share ground. */
function overlaps(d: Drawing): string[] {
  const all = texts(d).map((t) => ({ t, box: textBox(t.at, t.text, t.height, t.rotation, t.align, 0), r: t.text.length * t.height }));
  const out: string[] = [];
  all.forEach((a, i) => { for (const b of all.slice(i + 1)) if (Math.abs(a.t.at.x - b.t.at.x) < a.r + b.r && Math.abs(a.t.at.y - b.t.at.y) < a.r + b.r && boxesMeet(a.box, b.box)) out.push(`${a.t.text} | ${b.t.text}`); });
  return out;
}

describe('labels on the plan sheets', () => {
  for (const [name, build] of [['draft plan', buildDraftPlanSheet], ['registered plan', buildRegisteredPlanSheet]] as const) for (const plain of [true, false]) {
    it(`never write one over another on the ${name}, ${plain ? 'plan alone' : 'full sheet'}`, () => {
      expect(overlaps(build({ ...ten, plain }).drawing)).toEqual([]);
    }, 30_000);
  }

  it('keep street names out of the junctions, every street still named', () => {
    const roads = ten.roads.roads;
    for (const build of [buildDraftPlanSheet, buildRegisteredPlanSheet]) {
      const names = texts(build({ ...ten, plain: true }).drawing, 'C-ROAD-IDEN').filter((t) => /^STREET /.test(t.text));
      expect(names).toHaveLength(roads.length);
      for (const n of names) {
        const box = textBox(n.at, n.text, n.height, n.rotation, n.align, 0);
        const crossed = roads.filter((r) => r.centreline.some((p, i) => i > 0 && boxesMeet([r.centreline[i - 1]!, p], box)));
        expect(crossed, n.text).toEqual([]);
        // In the street, not on a lot.
        expect(ten.lots.lots.some((l) => pointInPolygon(n.at, l.polygon)), n.text).toBe(false);
      }
    }
  });

  it("keep every lot's number inside the lot", () => {
    for (const build of [buildDraftPlanSheet, buildRegisteredPlanSheet]) {
      const d = build({ ...ten, plain: true }).drawing;
      for (const l of ten.lots.lots) {
        const t = texts(d, 'C-LOTS-IDEN').find((x) => x.text === String(l.number))!;
        for (const p of textBox(t.at, t.text, t.height, t.rotation, t.align, 0)) expect(pointInPolygon(p, l.polygon), `lot ${l.number}`).toBe(true);
      }
    }
  });

  it('dimension each street side of a corner lot by itself, and a curved frontage as one', () => {
    const corner = [pt(0, 0), pt(12, 0), pt(14, 0.6), pt(15.4, 2), pt(16, 4), pt(16, 30), pt(0, 30)];
    expect(straightFronts(corner, { from: 0, to: 5, length: 44 }).map((r) => Math.round(r.length))).toEqual([12, 26]);
    const bend = [pt(0, 0), pt(5, 0.1), pt(10, 0.4), pt(15, 0.9), pt(15, 30), pt(0, 30)];
    expect(straightFronts(bend, { from: 0, to: 3, length: 15.1 })).toHaveLength(1);
  });

  it('give each rounded corner its radius, arc and chord on the registered plan, the same as in the curve table', () => {
    const near = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);
    for (const plain of [true, false]) {
      const { drawing, info } = buildRegisteredPlanSheet({ ...rounded, plain }), all = texts(drawing);
      expect(info.curves.length).toBeGreaterThan(8);
      // A right-angled corner is one curve, not two: a quarter of the 5 m circle.
      expect(info.curves.filter((c) => c.radius < 6).every((c) => Math.abs(c.radius - 5) < 0.02 && Math.abs(c.arc - 5 * Math.PI / 2) < 0.05), JSON.stringify(info.curves.filter((c) => c.radius < 6).map((c) => [c.id, c.radius, c.arc]))).toBe(true);
      for (const c of info.curves) {
        const id = all.filter((t) => t.text === c.id), lines = [`R=${c.radius.toFixed(2)}`, `A=${c.arc.toFixed(2)}`, `C=${c.chord.toFixed(2)}`];
        for (const l of lines) expect(all.some((t) => t.text === l && id.some((i) => near(i.at, t.at) < 5 * t.height)), `${c.id} ${l}`).toBe(true);
      }
      // Both ends of every curve carry a dot.
      const dots = drawing.entities.flatMap((e) => (e.kind === 'circle' && e.filled ? [e.centre] : []));
      for (const e of info.limits.filter((x) => x.kind === 'curve')) for (const p of [e.a, e.b]) expect(dots.some((q) => near(p, q) < 0.02), e.curveId).toBe(true);
      expect(overlaps(drawing)).toEqual([]);
    }
  }, 30_000);
});
