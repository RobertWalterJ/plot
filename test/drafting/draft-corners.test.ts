import { describe, expect, it } from 'vitest';
import { buildDraftPlanSheet, streetCornerArcs } from '../../src/drafting/draftPlanSheet.ts';
import { textBox } from '../../src/drafting/labelRoom.ts';
import { pointInPolygon } from '../../src/geometry/index.ts';
import { layout, texts } from './kit.ts';

describe('street corners and walkways on the draft plan', () => {
  const ten = layout('fixtures/subdivision-10ha.json', undefined, undefined, 5);

  it('finds each rounded corner of the street line at its own radius', () => {
    const arcs = streetCornerArcs(ten.roads);
    expect(arcs.length).toBeGreaterThan(3);
    for (const a of arcs) expect(a.radius).toBeCloseTo(5, 1);
    // No more than the corners of a four-way at every junction.
    expect(arcs.length).toBeLessThanOrEqual(4 * ten.roads.junctions.length);
  });

  it('writes the radius beside them, and the width on a walkway block', () => {
    const line = [{ x: 0, y: 0 }, { x: 40, y: 0 }], walk = { id: 'w', centreline: line, polygon: [{ outer: [{ x: 0, y: -3 }, { x: 40, y: -3 }, { x: 40, y: 3 }, { x: 0, y: 3 }], holes: [] }] };
    const { drawing } = buildDraftPlanSheet({ site: ten.site, roads: ten.roads, lots: ten.lots, walkways: [walk], plain: true }), words = texts(drawing).map((t) => t.text);
    expect(words.filter((t) => t === 'R 5.0').length).toBeGreaterThan(3);
    // Each stands in the street, clear of the line it measures.
    for (const t of texts(drawing).filter((q) => q.text === 'R 5.0')) {
      const box = textBox(t.at, t.text, t.height, t.rotation, 'center', 0);
      for (const p of box) expect(ten.roads.row.some((q) => pointInPolygon(p, q))).toBe(true);
    }
    expect(words).toContain('WALKWAY 6.0 m WIDE');
  });
});
