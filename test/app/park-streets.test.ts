/** A site planned as a neighbourhood, in the curved style: streets, not back yards, line its parks and pond, and shops stand on a main street. */
import { describe, expect, it } from 'vitest';
import { pt } from '../../src/geometry/index.ts';
import { densify, distToLine } from '../../src/principles/curvilinear.ts';
import { layoutStreets } from '../fabricChecks.ts';

describe('streets of a neighbourhood', () => {
  const site = [pt(0, 0), pt(520, 0), pt(560, 380), pt(40, 420)];
  const at = (id: string, x: number, y: number) => ({ id, at: pt(x, y), externalClass: 'collector' as const, movement: 'full' as const });
  const { doc } = layoutStreets(site, 'propose', 'curvilinear', 'hierarchy', [at('a1', 260, 0), at('a2', 20, 210), at('a3', 540, 190)], { plan: 'on' });
  const from = (p: { x: number; y: number }) => Math.min(...doc.streets.map((s) => distToLine(p, s.points)));
  // 90% of the edge of one park, and 67% of the pond's, since sites are read from their own end (2026-12-30, SPEC 26.15, roadmap C42).
  const lined = (park: number, pond = park) => {
    const open = doc.planned.filter((b) => b.use === 'park' || b.use === 'stormwater');
    expect(open.length).toBeGreaterThan(0);
    for (const b of open) {
      const edge = densify([...b.ring, b.ring[0]!], 5), beside = edge.filter((p) => from(p) < 20).length / edge.length;
      expect(beside, `${b.use} ${b.id}`).toBeGreaterThan(b.use === 'park' ? park : pond);
    }
  };
  it('puts a street along most of the edge of each park and pond: what is reached now', () => lined(0.9, 0.67), 60_000);
  it.fails('puts a street along every edge of each park and pond: not met now (C42)', () => lined(0.95), 60_000);
  it('puts the shops beside a street', () => {
    for (const b of doc.planned.filter((x) => x.use === 'mixed_use')) expect(Math.min(...b.ring.map(from))).toBeLessThan(20);
  });
});
