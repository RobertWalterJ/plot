import { describe, expect, it } from 'vitest';
import { bearingDeg, insertNode, lengthM, removeNode, setEdge } from '../../src/app/edges.ts';
import { gridStepFor, snapPoint, type SnapContext } from '../../src/app/snap.ts';

const ctx = (over: Partial<SnapContext> = {}): SnapContext => ({
  nodes: [], scale: 4, tolerancePx: 8, gridOn: false, gridStep: 5, shift: false, angleStepDeg: 15, ...over,
});

describe('snapPoint', () => {
  it('snaps to a node within the screen tolerance only', () => {
    const nodes = [{ x: 10, y: 10 }];
    expect(snapPoint({ x: 11, y: 10.5 }, ctx({ nodes })).kind).toBe('node');
    expect(snapPoint({ x: 13, y: 10 }, ctx({ nodes })).kind).toBe('none');
  });
  it('tolerance is in pixels, so it shrinks in world units when zoomed in', () => {
    const nodes = [{ x: 10, y: 10 }];
    expect(snapPoint({ x: 11, y: 10 }, ctx({ nodes, scale: 40 })).kind).toBe('none');
  });
  it('snaps to the grid', () => {
    const r = snapPoint({ x: 12.4, y: 7.6 }, ctx({ gridOn: true }));
    expect(r.pt).toEqual({ x: 10, y: 10 });
  });
  it('holds 15 degree steps from the anchor with Shift', () => {
    const r = snapPoint({ x: 10, y: 3 }, ctx({ shift: true, anchor: { x: 0, y: 0 } }));
    expect(r.kind).toBe('angle');
    const a = (Math.atan2(r.pt.y, r.pt.x) * 180) / Math.PI;
    expect(a).toBeCloseTo(15, 6);
    expect(Math.hypot(r.pt.x, r.pt.y)).toBeCloseTo(Math.hypot(10, 3), 6);
  });
});

describe('gridStepFor', () => {
  it('picks 1-2-5 steps', () => {
    expect(gridStepFor(4, 40)).toBe(10);
    expect(gridStepFor(1, 40)).toBe(50);
  });
});

describe('edges', () => {
  const ring = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }];
  it('reads compass bearings', () => {
    expect(bearingDeg(ring[0]!, ring[1]!)).toBeCloseTo(90, 9);
    expect(bearingDeg(ring[1]!, ring[2]!)).toBeCloseTo(0, 9);
  });
  it('moves the end node when length and bearing change', () => {
    const r = setEdge(ring, 0, 20, 0);
    expect(r[1]!.x).toBeCloseTo(0, 9);
    expect(r[1]!.y).toBeCloseTo(20, 9);
    expect(lengthM(r[0]!, r[1]!)).toBeCloseTo(20, 9);
    expect(r[0]).toEqual(ring[0]);
  });
  it('wraps the last edge to node 0', () => {
    const r = setEdge(ring, 3, 5, 90);
    expect(r[0]).toEqual({ x: 5, y: 10 });
  });
  it('inserts and removes nodes, keeping at least three', () => {
    expect(insertNode(ring, 0, { x: 5, y: 0 })).toHaveLength(5);
    expect(removeNode(ring, 1)).toHaveLength(3);
    expect(removeNode(removeNode(ring, 1), 0)).toHaveLength(3);
  });
});
