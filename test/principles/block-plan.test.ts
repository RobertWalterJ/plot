import { describe, expect, it } from 'vitest';
import { polygon, polygonArea, type Pt } from '../../src/geometry/index.ts';
import { blockPlan, cutAt, phaseNotes, sanitisePhases, type BlockPlanInput, type Parcel, type PhaseArea } from '../../src/principles/blockPlan.ts';
import { blockPlanOf } from '../../src/app/blockPlanOf.ts';
import { layout } from '../drafting/kit.ts';

const box = (x0: number, y0: number, x1: number, y1: number): Pt[] => [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }];
const ten = layout('fixtures/subdivision-10ha.json');
const laid = { lots: ten.lots.lots.map((l) => ({ ...l, blockId: String(l.block) })), remnants: ten.lots.remnants, walkways: [], lanes: [], openSpace: [], placed: [] };
const plan = (phases: PhaseArea[]) => blockPlanOf(ten.site, ten.roads, laid, phases, [], () => 18);
const near = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);

/** An invented 200 x 100 m site: one 20 m street along the middle from the west edge to the east, a lot each side of each half. */
const lot = (id: number, x0: number, y0: number, x1: number, y1: number, type = 'a'): Parcel => ({ id: `L${id}`, kind: 'lots', use: 'residential', group: y0 ? 'n' : 's', polygon: [polygon(box(x0, y0, x1, y1))], homes: 1,
  lot: { number: id, type, frontage: x1 - x0, front: { x: (x0 + x1) / 2, y: y0 ? y0 : y1 } } });
const small = (over: Partial<BlockPlanInput> = {}): BlockPlanInput => ({
  site: polygon(box(0, 0, 200, 100)), row: [polygon(box(0, 40, 200, 60))], streets: [{ id: 'A', centreline: [{ x: 0, y: 50 }, { x: 200, y: 50 }], width: 20, circle: 15 }], junctions: [{ x: 100, y: 50 }],
  parcels: [lot(1, 0, 0, 100, 40), lot(2, 100, 0, 200, 40), lot(3, 0, 60, 100, 100), lot(4, 100, 60, 200, 100)], phases: [], ...over,
});

describe('block plan', () => {
  it('cuts a line at the points on it and nowhere else', () => {
    const parts = cutAt([{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }], [{ x: 5, y: 0.2 }, { x: 10, y: 5 }, { x: 0, y: 0 }, { x: 30, y: 30 }]);
    expect(parts.length).toBe(3);
    expect(parts.map((p) => p.length)).toEqual([2, 3, 2]);
  });

  // A group of lots goes by its lots, so its lots must be named once each over the whole plan (SPEC 26.1).
  it('names every lot in one block, and its blocks and streets add up to the site', () => {
    const p = plan([]);
    const named = p.blocks.filter((b) => b.lots).flatMap((b) => b.name.replace(/^Lots? /, '').split(', ').flatMap((r) => { const [a, z = a] = r.split('-').map(Number); return Array.from({ length: z! - a! + 1 }, (_, i) => a! + i); }));
    expect(named.sort((a, b) => a - b)).toEqual(ten.lots.lots.map((l) => l.number).sort((a, b) => a - b));
    expect(p.blocks.filter((b) => b.lots).every((b) => b.number === null)).toBe(true);
    expect(p.blocks.reduce((s, b) => s + b.lots, 0)).toBe(ten.lots.lots.length);
    expect(p.phases.length).toBe(1);
    expect(p.phases[0]!.name).toBe('Whole site');
    expect(Math.abs(p.unallocated)).toBeLessThan(0.01);
    expect(p.phases[0]!.area).toBeCloseTo(polygonArea(ten.site), 1);
    expect(p.phases[0]!.stops).toEqual([]);
  });

  it('puts every lot in one phase and splits the street land exactly, wherever the phase areas are drawn', () => {
    const xs = ten.site.outer.map((q) => q.x), ys = ten.site.outer.map((q) => q.y), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    const at = (fx0: number, fy0: number, fx1: number, fy1: number) => box(x0 + fx0 * (x1 - x0), y0 + fy0 * (y1 - y0), x0 + fx1 * (x1 - x0), y0 + fy1 * (y1 - y0));
    for (const rings of [[at(0, 0, 0.5, 1)], [at(0, 0, 0.6, 0.55), at(0.4, 0.3, 1.1, 1.1)], [at(-0.1, 0.33, 1.1, 0.71)], [at(0, 0, 1, 1)]]) {
      const p = plan(rings.map((ring, i) => ({ id: `p${i}`, name: `Phase ${i + 1}`, ring })));
      expect(p.phases.reduce((s, x) => s + x.lots, 0)).toBe(ten.lots.lots.length);
      expect(p.phases.reduce((s, x) => s + x.streetArea, 0)).toBeCloseTo(ten.roads.row.reduce((s, r) => s + polygonArea(r), 0), 1);
      expect(Math.abs(p.unallocated)).toBeLessThan(0.05);
      expect(p.phases.reduce((s, x) => s + x.streetLength, 0)).toBeCloseTo(p.streets.reduce((s, x) => s + x.length, 0), 6);
    }
  });

  it('stops a street at the phase line with a turning circle, and holds the lots it needs until the street goes on', () => {
    const p = blockPlan(small({ phases: [{ id: 'p', name: 'Phase 1', ring: box(0, 0, 100, 100) }] })), [one, later] = p.phases;
    expect(one!.lots).toBe(2); expect(later!.lots).toBe(2);
    expect(one!.streetLength).toBeCloseTo(100, 6);
    expect(one!.stops.length).toBe(1);
    expect(near(one!.stops[0]!.at, { x: 100, y: 50 })).toBeLessThan(0.01);
    expect(one!.stops[0]!.held).toEqual([1, 3]);
    expect(one!.stops[0]!.until).toBe(1);
    expect(later!.stops).toEqual([]);
    // Counted once, however many phases pass before the street goes on.
    const three = blockPlan(small({ phases: [{ id: 'p', name: 'Phase 1', ring: box(0, 0, 100, 40) }, { id: 'q', name: 'Phase 2', ring: box(0, 60, 100, 100) }] }));
    expect(three.phases.map((x) => x.stops.length)).toEqual([1, 0, 0]);
    expect(three.phases[0]!.stops[0]!.held).toEqual([1, 3]);
    expect(one!.accesses.length).toBe(1); expect(later!.open).toBe(2);
    expect(one!.cutOff).toEqual([]);
  });

  it('holds no lot and gives no radius where the standards have no turning circle', () => {
    const p = blockPlan(small({ streets: [{ id: 'A', centreline: [{ x: 0, y: 50 }, { x: 200, y: 50 }], width: 20, circle: null }], phases: [{ id: 'p', name: 'Phase 1', ring: box(0, 0, 100, 100) }] }));
    expect(p.phases[0]!.stops[0]).toMatchObject({ radius: null, held: [] });
    expect(phaseNotes(p, (id) => id).join(' ')).toContain('ask the municipality');
  });

  it('builds a street with the first phase that has a lot on it', () => {
    // The phase takes the south row alone: the street in front of it comes with it.
    const p = blockPlan(small({ phases: [{ id: 'p', name: 'Phase 1', ring: box(0, 0, 200, 40) }] }));
    expect(p.phases[0]!.streetLength).toBeCloseTo(200, 6);
    expect(p.phases[1]!.streetLength).toBe(0);
    expect(p.phases[0]!.area + p.phases[1]!.area).toBeCloseTo(20000, 2);
  });

  it('stops a street where the phase line crosses it between junctions, unless that is close to one', () => {
    const at = (x: number) => blockPlan(small({ junctions: [], parcels: [lot(1, 0, 0, x, 40), lot(2, x, 0, 200, 40)], phases: [{ id: 'p', name: 'Phase 1', ring: box(0, 0, x, 100) }] })).phases[0]!;
    expect(at(120).streetLength).toBeCloseTo(120, 6);
    expect(at(120).stops.map((s) => s.at.x)).toEqual([120]);
    expect(at(185).streetLength).toBeCloseTo(200, 6);
    expect(at(185).stops).toEqual([]);
  });

  it('says when a phase has no way in until a later one is built', () => {
    const mid = small({ junctions: [{ x: 60, y: 50 }, { x: 140, y: 50 }], parcels: [lot(1, 0, 0, 60, 40), lot(2, 60, 0, 140, 40), lot(5, 140, 0, 200, 40), lot(3, 0, 60, 200, 100)], phases: [{ id: 'p', name: 'Phase 1', ring: box(60, 0, 140, 60) }] });
    mid.parcels = mid.parcels.filter((x) => x.id !== 'L3');
    expect(blockPlan(mid).phases[0]!.cutOff).toEqual(['A']);
    expect(blockPlan(mid).phases[0]!.open).toBe(0);
  });

  it('counts homes not decided apart, and gives the range between the widest and narrowest house type', () => {
    const p = blockPlan(small({ parcels: [lot(1, 0, 0, 100, 40, 'wide'), lot(2, 100, 0, 200, 40, 'wide'), ...[0, 1, 2, 3].map((i) => lot(3 + i, i * 50, 60, i * 50 + 50, 100, 'narrow'))] }));
    expect(p.blocks.map((b) => [b.homes, b.range])).toEqual([[4, [2, 4]], [2, [2, 4]]]);
    const q = blockPlan(small({ parcels: [{ id: 'f', kind: 'block', use: 'future', polygon: [polygon(box(0, 0, 200, 40))], homes: null }] }));
    expect(q.phases[0]).toMatchObject({ homes: 0, undecided: 1 });
    expect(q.unallocated).toBeCloseTo(8000, 6);
  });

  it('reads saved phases and drops what is not one', () => {
    expect(sanitisePhases([{ id: 1, ring: box(0, 0, 1, 1) }, { ring: [] }, null, { id: 'x', name: ' North ', ring: box(0, 0, 1, 1) }]).map((p) => p.name)).toEqual(['Phase 1', 'North']);
    expect(sanitisePhases(undefined)).toEqual([]);
  });
});
