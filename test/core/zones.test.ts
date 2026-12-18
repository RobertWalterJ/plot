import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import { rect, totalArea } from '../../src/geometry/index.ts';
import { areaByProgram, checkPartition, effectiveBinding, find, removeNode, replaceGenerated, rollup, updateNode, zone } from '../../src/core/index.ts';

const tree = () => {
  const site = zone('site', 'Site', rect(0, 0, 100, 100), { id: 'site', rules: { presetIds: ['toronto-569-2013'], mode: 'as-of-right', overrides: { 'lot.frontage.min': 11 } } });
  const b1 = zone('block', 'Block 1', rect(0, 0, 50, 100), { id: 'b1', program: { kind: 'lot_fabric' }, rules: { mode: 'relief', overrides: { 'lot.frontage.min': 10 }, settings: { a: 'x' } } });
  const b2 = zone('block', 'Block 2', rect(50, 0, 100, 60), { id: 'b2', program: { kind: 'surface_parking' } });
  const lot = zone('lot', '1', rect(0, 0, 12, 30), { id: 'l1', rules: { overrides: { 'lot.setback.front.min': 4.5 } } });
  b1.children.push(lot);
  site.children.push(b1, b2);
  return site;
};

describe('zone tree', () => {
  it('inherits bindings down the tree; deeper overrides win and name their layer', () => {
    const b = effectiveBinding(tree(), 'l1', { presetIds: [], mode: 'as-of-right' });
    expect(b.presetIds).toEqual(['toronto-569-2013']);
    expect(b.mode).toBe('relief');
    expect(b.settings).toEqual({ a: 'x' });
    expect(b.overrides.map((o) => o.name)).toEqual(['site Site', 'block Block 1', 'lot 1']);
    expect(b.overrides[1]!.values['lot.frontage.min']).toBe(10);
  });

  it('a sibling inherits only from the site', () => {
    const b = effectiveBinding(tree(), 'b2', { presetIds: [], mode: 'flex' });
    expect(b.mode).toBe('as-of-right');
    expect(b.overrides).toHaveLength(1);
  });

  it('rolls up areas and reports unassigned area', () => {
    const r = rollup(tree());
    expect(r.area).toBeCloseTo(10000, 6);
    expect(r.assigned).toBeCloseTo(5000 + 3000, 6);
    expect(r.unassigned).toBeCloseTo(2000, 6);
    expect(areaByProgram(tree())).toEqual({ lot_fabric: 5000, surface_parking: 3000 });
  });

  it('flags children outside the parent and overlapping siblings', () => {
    const t = tree();
    t.children.push(zone('block', 'Bad', rect(40, 90, 120, 120), { id: 'bad' }));
    const kinds = checkPartition(t).map((p) => `${p.kind}:${p.ids.join(',')}`);
    expect(kinds).toContain('outside-parent:bad');
    expect(kinds).toContain('overlap:b1,bad');
    expect(checkPartition(tree())).toEqual([]);
  });

  it('regeneration keeps pinned and hand-drawn children and clips new ones around them', () => {
    const block = zone('block', 'B', rect(0, 0, 60, 30), { id: 'b' });
    block.children.push(zone('lot', 'old', rect(0, 0, 12, 30), { id: 'old', source: 'generated' }));
    block.children.push(zone('lot', 'pinned', rect(12, 0, 24, 30), { id: 'pin', source: 'generated', pinned: true }));
    const fresh = [zone('lot', 'n1', rect(0, 0, 20, 30), { source: 'generated' }), zone('lot', 'n2', rect(20, 0, 60, 30), { source: 'generated' })];
    const out = replaceGenerated(block, fresh);
    expect(out.children.some((c) => c.id === 'old')).toBe(false);
    expect(out.children.some((c) => c.id === 'pin')).toBe(true);
    expect(checkPartition(out)).toEqual([]);
    expect(totalArea(out.children.map((c) => c.geometry))).toBeCloseTo(1800, 6);
  });

  it('updates and removes nodes immutably', () => {
    const t = tree();
    const u = updateNode(t, 'b2', (n) => ({ ...n, name: 'Parking' }));
    expect(find(u, 'b2')!.node.name).toBe('Parking');
    expect(find(t, 'b2')!.node.name).toBe('Block 2');
    expect(u.children[0]).toBe(t.children[0]);
    expect(find(removeNode(t, 'l1'), 'l1')).toBeUndefined();
  });

  it('regenerated children never overlap kept ones (property)', async () => {
    await fc.assert(fc.property(fc.integer({ min: 1, max: 59 }), fc.integer({ min: 1, max: 59 }), (a, w) => {
      const block = zone('block', 'B', rect(0, 0, 60, 30), { id: 'b' });
      const x1 = Math.min(60, a + w);
      block.children.push(zone('lot', 'p', rect(a, 0, x1, 30), { id: 'p', pinned: true, source: 'generated' }));
      const fresh = [0, 15, 30, 45].map((x) => zone('lot', `g${x}`, rect(x, 0, x + 15, 30), { source: 'generated' }));
      return checkPartition(replaceGenerated(block, fresh)).length === 0;
    }), { numRuns: 60 });
  });
});
