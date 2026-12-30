/** Whatever makes one end of a level site unlike the other settles its frame, so the plan does not turn on how it is drawn (SPEC 26.15). The site is an invented rectangle. */
import { describe, expect, it } from 'vitest';
import { pt, type Pt } from '../../src/geometry/index.ts';
import { frameFor } from '../../src/app/framed.ts';
import { freshDoc } from '../../src/app/docmodel.ts';
import type { ProposeDoc } from '../../src/app/pattern.ts';
import { inForm, FORMS } from '../forms.ts';

const box = (x: number, y: number, X: number, Y: number): Pt[] => [pt(x, y), pt(X, y), pt(X, Y), pt(x, Y)], SITE = box(0, 0, 320, 240);
const nothing = { read: '2026-01-02', buildings: [], streets: [], areas: [], places: [], streams: [] };
/** Each a single fact, off the middle both ways. */
const FACTS: Record<string, Partial<ProposeDoc>> = {
  'land Plot keeps clear itself': { openSpace: [{ id: 'o', ring: box(10, 10, 60, 40), use: 'conservation', source: 'style', keep: true }] } as never,
  'a side chosen to face the street outside': { edges: [{ at: pt(40, 0), use: 'face' }, { at: pt(280, 240), use: 'back' }] } as never,
  'a side of kept land with a path': { landEdges: [{ at: pt(40, 20), use: 'path' }] } as never,
  'a starred place': { points: [{ id: 'p', use: 'park', at: pt(50, 60) }] } as never,
  'a survey region': { survey: { fileName: 'x', source: 'dxf', constraints: [{ id: 'sc-1', kind: 'easement', geometry: { outer: box(10, 100, 40, 180), holes: [] } }], choices: {}, ignoreAll: false } } as never,
  'a street outside': { surroundings: { ...nothing, streets: [{ points: [pt(-20, -20), pt(-20, 100)], kind: 'local' }] } } as never,
  'a park outside, and a school outside opposite': { surroundings: { ...nothing, areas: [{ ring: box(-60, 20, -10, 60), kind: 'park' }, { ring: box(330, 180, 380, 220), kind: 'school' }] } } as never,
  'low ground': { levels: { low: [{ outer: box(20, 20, 70, 50), holes: [] }] } } as never,
};
const same = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y) < 1e-3;

describe('a level site takes its frame from what is on and round it', () => {
  it.each(Object.keys(FACTS))('%s', (k) => {
    const d = { ...freshDoc(), boundary: SITE, ...FACTS[k] } as never as Parameters<typeof inForm>[0], base = frameFor(d as ProposeDoc)!;
    for (const f of FORMS) {
      const x = frameFor(inForm(d, f) as ProposeDoc)!, back = [x.at, x.along, x.across].map(f.back);
      expect([base.at, base.along, base.across].every((p, i) => same(p, back[i]!)), f.name).toBe(true);
    }
  });
});
