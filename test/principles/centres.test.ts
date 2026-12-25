import { describe, expect, it } from 'vitest';
import { rect, type Pt } from '../../src/geometry/index.ts';
import { centrePlaces, detours, walkArea } from '../../src/principles/centres.ts';
import { buildGraph } from '../../src/principles/network.ts';

const pt = (x: number, y: number): Pt => ({ x, y });
const net = (...lines: Pt[][]) => buildGraph(lines.map((points, i) => ({ id: `s${i}`, points, kind: 'street' as const })));
const block = (use: string, x: number, y = 0, w = 100, h = 50) => ({ use, polygon: rect(x, y, x + w, y + h) });

describe('neighbourhood centres', () => {
  it('are only where something on the plan makes one', () => {
    expect(centrePlaces([], 4000)).toEqual([]);
    expect(centrePlaces([block('stormwater', 0), block('landscape', 0)], 4000)).toEqual([]);
    // 100 x 30 m is a parkette, not a main park.
    expect(centrePlaces([block('park', 0, 0, 100, 30)], 4000)).toEqual([]);
  });
  it('are one place where shops face each other across a street, and two where they are apart', () => {
    const facing = centrePlaces([block('mixed_use', 0), block('mixed_use', 0, 70)], 4000);
    expect(facing).toHaveLength(1);
    expect(facing[0]).toMatchObject({ at: { x: 50, y: 60 }, kind: 'mixed_use' });
    expect(centrePlaces([block('mixed_use', 0), block('commercial', 600)], 4000).map((c) => c.kind)).toEqual(['mixed_use', 'commercial']);
  });
  it('are the largest park where there are no shops', () => {
    const parks = [block('park', 0), block('park', 600, 0, 150, 100)];
    expect(centrePlaces(parks, 4000)).toMatchObject([{ at: { x: 675, y: 50 }, kind: 'park' }]);
    expect(centrePlaces([...parks, block('mixed_use', 0, 100)], 4000).map((c) => c.kind)).toEqual(['mixed_use']);
  });
  it('draws only the streets within the walk', () => {
    const len = (parts: [Pt, Pt][]) => parts.reduce((s, [a, b]) => s + Math.hypot(a.x - b.x, a.y - b.y), 0), graph = net([pt(0, 0), pt(2000, 0)], [pt(1000, 0), pt(1000, 900)]);
    expect(len(walkArea(graph, pt(1000, 0), 400))).toBeCloseTo(1200, 6);
    expect(len(walkArea(graph, pt(100, 0), 400))).toBeCloseTo(500, 6);
  });
  it('measures a walk round a corner against the straight line', () => {
    const graph = net([pt(0, 0), pt(300, 0), pt(300, 400)]);
    // 700 m on foot for 500 m in a straight line.
    expect(detours(graph, [pt(0, 0), pt(300, 400)])).toMatchObject({ typical: 1.4, over: 0, limit: 1.5, trips: 2 });
    expect(detours(graph, [pt(0, 0), pt(10, 0)])).toBeNull();
  });
});
