import { describe, expect, it } from 'vitest';
import { pt, rect } from '../../src/geometry/index.ts';
import { landUseSchedule, subdivisionPlan } from '../../src/drafting/subdivisionPlan.ts';
import { buildDraftPlanSheet } from '../../src/drafting/draftPlanSheet.ts';
import { blockPlan } from '../../src/principles/blockPlan.ts';
import { layout } from './kit.ts';

const tenHa = layout('fixtures/subdivision-10ha.json');

/** The ten hectare plan with a line of thin pieces cut from its first remnants' side, as two outlines that nearly meet leave. */
const bits = Array.from({ length: 30 }, (_, i) => ({ polygon: rect(i * 3, 0, i * 3 + 2, 0.4), kind: 'gap', reason: 'Test' }));
const kept = { polygon: rect(0, 1, 90, 60), kind: 'block', use: 'conservation', kept: true, reason: 'Test' }, homes = { polygon: rect(100, 1, 160, 60), kind: 'block', use: 'condo_townhouse', planned: 'b1', reason: 'Test' };
const lots = { ...tenHa.lots, lots: tenHa.lots.lots.slice(0, 3), remnants: [...bits, kept, homes] } as unknown as typeof tenHa.lots;
const input = { site: tenHa.site, roads: { ...tenHa.roads, remnants: [] }, lots, blockUnits: { b1: 24 } };
const texts = (d: { entities: readonly unknown[] }) => JSON.stringify(d.entities);

describe('pieces too small to be blocks (SPEC 24.7)', () => {
  it('stand in one line of the schedule, with their land, and homes in a block are counted', () => {
    const s = landUseSchedule(input), row = s.rows.find((r) => r.key === 'slivers')!;
    expect(row.count).toBeNull(); expect(row.area).toBeCloseTo(30 * 0.8, 6); expect(row.label).toMatch(/30 pieces, not numbered/);
    expect(s.rows.some((r) => r.key === 'remnants')).toBe(false); expect(s.rows.find((r) => r.key === 'block:condo_townhouse')!.units).toBe(24);
    expect(s.total.area).toBeCloseTo(s.siteArea, 3);
  });
  // Since SPEC 26.1 every sheet calls kept land by one name; this plan said CONSERVATION where the draft plan said NATURAL AREA.
  it('are drawn without a number on the plans, and kept land is not called a remnant', () => {
    const plan = texts(subdivisionPlan(input).drawing); expect(plan).toMatch(/NATURAL AREA/); expect(plan).not.toMatch(/REMNANT|UNDECIDED/);
    const d = buildDraftPlanSheet(input); expect(d.info.blocks).toHaveLength(2);
  });
  // Since SPEC 26.1 a block carries the number the plan gives it, not a second one of the block plan's own.
  it('are one unnumbered line of the block plan', () => {
    const p = blockPlan({ site: rect(0, 0, 160, 60), row: [], parcels: [...bits.map((b, i) => ({ id: `s${i}`, kind: 'leftover' as const, use: 'leftover', polygon: [b.polygon], homes: 0 })), { id: 'k', kind: 'natural', use: 'conservation', polygon: [kept.polygon], homes: 0, number: 41 }], phases: [], streets: [], junctions: [pt(0, 0)] } as never);
    expect(p.blocks.map((b) => [b.number, b.pieces])).toEqual([[41, undefined], [null, 30]]);
  });
});
