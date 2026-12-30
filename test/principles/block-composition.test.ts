/** One street block designed again as a whole (SPEC 26.5). Every block here is invented. */
import { beforeAll, describe, expect, it } from 'vitest';
import { difference, intersection, polygon, polygonArea, pt, totalArea, type Pt } from '../../src/geometry/index.ts';
import { crossSections, developmentPlans, rowPlans, type CompositionInput } from '../../src/principles/blockComposition.ts';
import { acceptLocal, complete, localTries, tryLocal, unused, type LocalOption, type LocalRefusal, type Trigger } from '../../src/app/localRedesign.ts';
import { blocksWithProgram, migrateDoc, type Doc } from '../../src/app/docmodel.ts';
import { layoutOf, layoutRequest } from '../../src/app/subdivide.ts';
import { undecided } from '../../src/generators/lots/hand.ts';
import { layoutStreets } from '../fabricChecks.ts';

const box = (w: number, h: number, x = 0, y = 0): Pt[] => [pt(x, y), pt(x + w, y), pt(x + w, y + h), pt(x, y + h)];
const street = (id: string, ...p: Pt[]) => ({ id, points: p, roadClass: 'minor-local' });
const park = (ring: Pt[]) => ({ id: 'p1', item: 'i1', use: 'park' as string, ring, keep: true });
const base = layoutStreets(box(300, 300), [], 'curvilinear', 'grid').doc;
const site = (boundary: Pt[], streets: object[], planned: ReturnType<typeof park>[] = []): Doc => {
  const d = migrateDoc({ ...base, mode: 'subdivision', maxLotDepth: 45, accessPoints: [], planned, brief: planned.map((p) => ({ id: p.item, use: p.use, count: 1, area: polygonArea(polygon(p.ring)) })), openSpace: [], boundary, streets } as never);
  return { ...d, zones: blocksWithProgram(d.zones, d.boundary, layoutRequest(d).roads.blocks) };
};
const deep = () => site(box(180, 118), [street('s', pt(0, 0), pt(180, 0)), street('n', pt(0, 118), pt(180, 118))]);
const oneStreet = () => site(box(80, 99), [street('s', pt(0, 0), pt(80, 0))]);
const strip = () => site(box(160, 28), [street('s', pt(0, 0), pt(160, 0))]);
const beside = () => site(box(160, 131), [street('s', pt(0, 0), pt(160, 0)), street('w', pt(0, 0), pt(0, 131)), street('e', pt(160, 0), pt(160, 131))], [park(box(70, 60, 45, 71))]);
type Sub = ReturnType<typeof layoutOf>;
/** What draws attention to the block: its largest piece with no use, or else its deepest lot. */
const trigger = (sub: Sub): Trigger => {
  const gaps = sub.fabric.remnants.map((r, i) => ({ i, a: undecided(r) ? polygonArea(r.polygon) : 0 })).sort((a, b) => b.a - a.a);
  return (gaps[0]?.a ?? 0) > 250 ? gaps[0]!.i : [...sub.fabric.lots].sort((a, b) => b.depth - a.depth)[0]!.id;
};
const run = (d: Doc, only: (t: { kind: string; title: string }) => boolean = () => true) => {
  let k = 0; const sub = layoutOf(d), at = trigger(sub), plan = localTries(d, sub, at, () => `new${++k}`), got = plan.tries.filter(only).map((t) => tryLocal(d, sub, at, t));
  return { d, sub, at, plan, options: got.filter((x): x is LocalOption => !('why' in x)), refused: [...plan.refused, ...got.filter((x): x is LocalRefusal => 'why' in x)] };
};

describe('dividing the whole depth of a block', () => {
  const q = (w: number, h: number, sides: 'both' | 'south', fixed: Pt[][] = []): CompositionInput => ({
    block: polygon(box(w, h)), land: difference([polygon(box(w, h))], fixed.map((f) => polygon(f))), row: [polygon(box(w, 9, 0, -9)), ...(sides === 'both' ? [polygon(box(w, 9, 0, h))] : [])],
    streets: [{ id: 's', points: [pt(0, -9), pt(w, -9)] }, ...(sides === 'both' ? [{ id: 'n', points: [pt(0, h + 9), pt(w, h + 9)] }] : [])], width: 18, lane: null, depth: { least: 26, onLane: 21, target: 32, most: 45 }, fixed: fixed.map((f) => polygon(f)),
  });
  it('counts every row and street that has to fit, to the metre', () => {
    for (const s of crossSections(q(180, 100, 'both'))) for (const f of s.fits) expect(f.rows * f.depth + f.streets * 18).toBeCloseTo(s.depth, 6);
  });
  it('finds rows on new streets across a block too deep for two rows and too shallow for four', () => {
    const [along, between] = crossSections(q(180, 100, 'both'));
    expect(along!.fits.some((f) => f.ok)).toBe(false); expect(between!.between).toBe(true);
    const plan = rowPlans(q(180, 100, 'both'), [along!, between!]).plans[0]!;
    expect(plan).toMatchObject({ rows: 4, lanes: false }); expect(plan.depth).toBeCloseTo(36, 6);
    expect(plan.lines.map((l) => l.points[0]!.x).sort((a, b) => a - b).map(Math.round)).toEqual([45, 135]); expect(plan.lines.every((l) => !l.court)).toBe(true);
  });
  it('stops a street short of land that stays', () => {
    const fixed = box(60, 45, 60, 55), input = q(180, 100, 'south', [fixed]);
    for (const p of rowPlans(input, crossSections(input)).plans) for (const l of p.lines) { const [a, b] = l.points as [Pt, Pt], n = { x: (-(b.y - a.y) / Math.hypot(b.x - a.x, b.y - a.y)) * 9, y: ((b.x - a.x) / Math.hypot(b.x - a.x, b.y - a.y)) * 9 }; const land = polygon([pt(a.x - n.x, a.y - n.y), pt(b.x - n.x, b.y - n.y), pt(b.x + n.x, b.y + n.y), pt(a.x + n.x, a.y + n.y)]); expect(totalArea(intersection([land], [polygon(fixed)]))).toBeLessThan(0.01); }
  });
  it('gives a development block land inside the block, on a street, and off what stays', () => {
    const fixed = box(50, 40, 60, 60), input = q(180, 100, 'both', [fixed]), all = developmentPlans(input); expect(all.length).toBeGreaterThan(0);
    for (const p of all) { expect(totalArea(intersection([p.land], [...input.land]))).toBeCloseTo(polygonArea(p.land), 1); expect(totalArea(intersection([p.land], [polygon(fixed)]))).toBeLessThan(0.01); }
  });
});

describe('a block 100 m deep between two streets', () => {
  let r: ReturnType<typeof run>, before: string;
  beforeAll(() => { const d = deep(); before = JSON.stringify(d); r = run(d, (t) => t.kind !== 'homes'); }, 120_000);
  const rows = () => r.options.find((o) => o.kind === 'rows')!;
  it('has land no lot needs in the backs of its lots now, though none is left over', () => {
    const now = rows().now; expect(now.undecided).toBeLessThan(1); expect(now.deep).toBeGreaterThan(1500);
  });
  it('is offered as whole rows on new streets, with every lot sound and no land without a use', () => {
    const o = rows(); expect(o.title).toBe('Four rows, two new streets'); expect(complete(o)).toBe(true);
    expect(o.then.sound).toBe(o.then.lots); expect(o.then.lots).toBeGreaterThan(o.now.lots); expect(unused(o.then)).toBeLessThan(1);
  });
  it('does as well as the same block drawn by hand, under the same checks', () => {
    // Drawn by a person: streets at 45 m and 135 m, so that each of four rows is 36 m deep.
    const d = deep(), hand = site(d.boundary, [...d.streets, street('a', pt(45, 0), pt(45, 118)), street('b', pt(135, 0), pt(135, 118))]), f = layoutOf(hand).fabric, o = rows().then;
    expect(f.lots.filter((l) => l.review || l.status !== 'pass')).toEqual([]);
    // The homes asked for differ (more semi-detached, fewer townhouses), so the counts are near and not equal.
    expect(Math.abs(o.lots - f.lots.length)).toBeLessThanOrEqual(3); expect(o.sound).toBe(o.lots); expect(o.undecided).toBeLessThanOrEqual(f.remnants.filter(undecided).reduce((n, x) => n + polygonArea(x.polygon), 0) + 1);
  });
  it('accounts for all of the block in each option, once', () => {
    for (const o of r.options) { const t = o.then, land = t.inLots + t.lanes + t.street + t.development + t.undecided; expect(Math.abs(land - o.over)).toBeLessThan(2); }
  });
  it('gives the same again, and leaves the plan as it was', () => {
    expect(JSON.stringify(r.d)).toBe(before);
    const again = run(deep(), (t) => t.kind === 'rows').options[0]!; const outlines = (o: LocalOption) => o.laid.lots.map((l) => [l.id, l.typology, l.polygon.outer]); expect(outlines(again)).toEqual(outlines(rows()));
  });
  it('is taken up exactly as it was looked at', () => {
    for (const o of r.options) {
      const a = acceptLocal(r.d, r.sub, o)!; expect(a).not.toBeNull(); expect(a.fabric.validity).toEqual([]);
      const shape = (l: { polygon: { outer: Pt[] } }) => JSON.stringify(l.polygon.outer), was = o.laid.lots.map(shape).sort(), now = a.fabric.lots.map(shape).sort();
      expect(now).toEqual(was); expect(a.fabric.lots).toHaveLength(o.then.lots);
      expect(new Set(a.fabric.lots.map((l) => l.id)).size).toBe(a.fabric.lots.length);
    }
  });
});

describe('a deep block with one street', () => {
  // Until 2026-12-30 three of these four lots counted as lots no house plan fits, because each carried a note about its depth. A
  // house fits on every one. What is wrong with them is that half their land has no use, and that is what is measured now (SPEC 26.16).
  it('starts from lots with half their land idle, and ends with next to none', () => {
    const r = run(oneStreet(), (t) => t.kind === 'rows'), o = r.options[0]!; expect(typeof r.at).toBe('string');
    expect(o.now.poor).toBe(0); expect(o.now.deep / o.now.inLots).toBeGreaterThan(0.4); expect(o.then.deep / o.then.inLots).toBeLessThan(0.05); expect(o.then.poor + o.then.relief).toBe(0); expect(o.then.lots).toBeGreaterThan(o.now.lots); expect(complete(o)).toBe(true);
  }, 60_000);
});

describe('what is drawn before a layout is taken up', () => {
  it('shows a new street with its turning circle and corners, as it will be', () => {
    const r = run(oneStreet(), (t) => t.kind === 'rows'), o = r.options.find((x) => x.show.some((v) => v.label === 'New street'))!; expect(o).toBeDefined();
    const drawn = o.show.filter((v) => v.label === 'New street').reduce((n, v) => n + polygonArea(polygon(v.ring)), 0); expect(Math.abs(drawn - o.then.street)).toBeLessThan(3);
    const a = acceptLocal(r.d, r.sub, o)!; expect(Math.abs(totalArea(a.roads.row) - totalArea(r.sub.roads.row) - drawn)).toBeLessThan(3);
  }, 60_000);
});
describe('what is not offered', () => {
  it('nothing for a strip no lot or block of homes fits, with a reason for each', () => {
    const r = run(strip()); expect(r.options).toEqual([]); expect(r.refused.length).toBeGreaterThan(4); for (const x of r.refused) expect(x.why.length).toBeGreaterThan(20);
  }, 60_000);
  // This block was refused under 60% of the homes its area usually takes. A share of an estimate says nothing of the design, so
  // that rule is gone (SPEC 26.8): what is offered has buildings drawn, and the land it leaves with no purpose is measured.
  it('a development block with no buildings in it; and the usual number for its size is never counted as homes', () => {
    const r = run(oneStreet(), (t) => t.kind === 'development'); expect(r.refused.some((x) => /nothing planned on it|No arrangement of buildings/.test(x.why))).toBe(true);
    for (const o of r.options) {
      expect(o.then.developmentHomes).toBeGreaterThan(0); expect(o.then.buildings).toBeGreaterThan(0); expect(o.then.homes - o.then.lots).toBeGreaterThanOrEqual(o.then.developmentHomes - 1e-9);
      const a = acceptLocal(r.d, r.sub, o)!; expect(a.fabric.placed!.reduce((n, b) => n + b.homes, 0)).toBe(o.then.developmentHomes);
    }
  }, 60_000);
  it('a block with lots shaped by hand', () => {
    const d = strip(), sub = layoutOf(d), at = trigger(sub), p = localTries({ ...d, handLots: { ...d.handLots, cells: [{ ring: box(20, 15, 40, 11) }] } } as never, sub, at);
    expect(p.tries.filter((t) => t.kind !== 'side' && t.kind !== 'court')).toEqual([]); expect(p.refused.some((x) => /shaped by hand/.test(x.why))).toBe(true);
  });
});

describe('beside a park that stays', () => {
  it('gives the park nothing: land it could have taken in is undecided, and all of the block is accounted for', () => {
    // A pond on the site edge with the block's leftover land beside it, which a whole layout joins to the pond.
    const d = site(box(160, 131), [street('s', pt(0, 0), pt(160, 0)), street('w', pt(0, 0), pt(0, 131)), street('e', pt(160, 0), pt(160, 131))], [{ ...park(box(100, 40, 30, 91)), use: 'stormwater' }]), r = run(d, (t) => t.kind === 'development' || t.kind === 'rows' || t.kind === 'side'); expect(r.options.length).toBeGreaterThan(0);
    for (const o of r.options) {
      const t = o.then; expect(Math.abs(t.inLots + t.lanes + t.street + t.development + t.undecided - o.over)).toBeLessThan(3);
      const a = acceptLocal(r.d, r.sub, o)!, pond = (f: Sub['fabric']) => f.remnants.filter((x) => x.use === 'stormwater').reduce((n, x) => n + polygonArea(x.polygon), 0); expect(pond(a.fabric)).toBeLessThan(pond(r.sub.fabric) + 2);
    }
    // Lays out every housing arrangement of the block, part by part since SPEC 26.7: about 75 s on a busy machine, 50 s before.
  }, 150_000);
  it('fills the block with the park where it is, and only asks for a street as one of several answers', () => {
    const r = run(beside(), (t) => t.kind === 'development' || t.kind === 'side'); expect(new Set(r.options.map((o) => o.kind)).size).toBe(2);
    for (const o of r.options) { expect(totalArea(intersection(o.show.map((s) => polygon(s.ring)), [polygon(box(70, 60, 45, 71))]))).toBeLessThan(2); expect((o.patch.planned ?? r.d.planned).find((p) => p.id === 'p1')).toEqual(r.d.planned[0]); }
  }, 60_000);
});
