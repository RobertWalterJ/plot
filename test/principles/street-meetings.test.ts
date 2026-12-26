import { describe, expect, it } from 'vitest';
import { curvedStreets, junctionAngle, rowWidth, type ProposeDoc } from '../../src/app/pattern.ts';
import { defaultPresetIds } from '../../src/app/docmodel.ts';
import { loadCombined, roadClasses } from '../../src/app/rulesets.ts';
import { SAMPLE_SUBDIVISION_ACCESS, SAMPLE_SUBDIVISION_SITE } from '../../src/app/sample.ts';
import { filletPolyline } from '../../src/geometry/alignment.ts';
import { centroid, polygon, polygonArea, pt, type Pt } from '../../src/geometry/index.ts';
import { squared } from '../../src/principles/fitBlocks.ts';
import { findPattern } from '../../src/principles/presets.ts';
import { badMeetings, type MeetingLine } from '../../src/principles/streetMeetings.ts';
import { layoutStreets } from '../fabricChecks.ts';

const line = (id: string, ...shape: Pt[]): MeetingLine => ({ id, shape, width: 20 });

describe('where streets meet badly (SPEC 6.4)', () => {
  it('passes a square T junction, a crossing and streets a row of lots apart', () => {
    const main = line('a', pt(0, 0), pt(300, 0));
    expect(badMeetings([main, line('b', pt(100, 0), pt(100, 90)), line('c', pt(220, -80), pt(220, 80))], 70)).toEqual([]);
  });

  it('finds streets that run into each other away from an intersection', () => {
    const bad = badMeetings([line('a', pt(0, 0), pt(300, 0)), line('b', pt(100, 12), pt(100, 90))], 70);
    expect(bad.map((b) => b.kind)).toEqual(['overlap']);
  });

  it('finds an intersection sharper than the limit, and one street that turns back on itself', () => {
    const slant = badMeetings([line('a', pt(0, 0), pt(300, 0)), line('b', pt(100, 0), pt(150, 86.6))], 70);
    expect(slant.some((b) => b.kind === 'slant')).toBe(true);
    expect(badMeetings([line('a', pt(0, 0), pt(100, 0), pt(20, 60))]).map((b) => b.kind)).toEqual(['corner']);
  });

  it('counts each slanted end of a street that meets another twice', () => {
    const ring = line('r', pt(0, 0), pt(200, 0), pt(200, 100), pt(0, 100)), c = line('c', pt(40, 0), pt(100, 100));
    expect(badMeetings([ring, c], 70).filter((b) => b.kind === 'slant')).toHaveLength(2);
  });

  it('finds two streets across from each other that are out of line by less than a street', () => {
    const main = line('a', pt(0, 0), pt(300, 0)), up = line('b', pt(100, 0), pt(100, 90));
    expect(badMeetings([main, up, line('c', pt(110, 0), pt(110, -90))], 70)).toHaveLength(1);
    expect(badMeetings([main, up, line('c', pt(100, 0), pt(100, -90))], 70)).toEqual([]);
    expect(badMeetings([main, up, line('c', pt(170, 0), pt(170, -90))], 70)).toEqual([]);
  });

  it('does not count two pieces of one street, end to end, as an intersection', () => {
    expect(badMeetings([line('a', pt(0, 0), pt(100, 0)), line('b', pt(100, 0), pt(200, 5))], 70)).toEqual([]);
  });
});

describe('kept blocks and the streets round them (SPEC 6.8)', () => {
  const b = SAMPLE_SUBDIVISION_SITE, x0 = Math.min(...b.map((q) => q.x)), y0 = Math.min(...b.map((q) => q.y)), w = Math.max(...b.map((q) => q.x)) - x0, h = Math.max(...b.map((q) => q.y)) - y0;
  const at = (u: number, v: number) => pt(x0 + u * w, y0 + v * h);
  const base = { ...layoutStreets(b, [], 'curvilinear', 'grid').doc, streets: [], accessPoints: SAMPLE_SUBDIVISION_ACCESS }, ids = defaultPresetIds(base), rules = loadCombined(ids);
  const shapes: Record<string, Pt[]> = {
    'a slanted four-sided block': [at(0.42, 0.42), at(0.6, 0.4), at(0.62, 0.55), at(0.5, 0.66)],
    'a triangle': [at(0.3, 0.35), at(0.5, 0.4), at(0.36, 0.66)],
    'a block over the street round the edge': [at(0.25, 0.5), at(0.33, 0.12), at(0.48, 0.15), at(0.45, 0.5)],
  };
  for (const [name, ring] of Object.entries(shapes)) it(`lays streets that meet properly round ${name}`, () => {
    const doc = { ...base, planned: [{ id: 'p', item: 'b', use: 'park' as const, ring, keep: true }], brief: [{ id: 'b', use: 'park' as const, count: 1, area: 3000 }] } as ProposeDoc;
    const r = curvedStreets(doc, findPattern('curvilinear')!, rules, roadClasses(ids));
    const lines = r.streets.map((s, i) => ({ id: String(i), points: s.points, shape: filletPolyline([...s.points], s.corner ?? 0), width: rowWidth(rules, s.roadClass)! }));
    expect(lines.length).toBeGreaterThan(3);
    expect(badMeetings(lines, junctionAngle(rules))).toEqual([]);
    // The block keeps its place and about its size, and the plan says so where its shape changed.
    const now = r.planned.find((p) => p.id === 'p')!.ring, was = polygonArea(polygon([...ring])), c = centroid(now), d = centroid(ring);
    expect(Math.abs(polygonArea(polygon([...now])) / was - 1)).toBeLessThan(0.35);
    expect(Math.hypot(c.x - d.x, c.y - d.y)).toBeLessThan(25);
    expect(r.notes.some((n) => /shape was adjusted/.test(n))).toBe(JSON.stringify(now) !== JSON.stringify(ring));
  });

  it('squares a block to the grid with its middle and size kept', () => {
    const site = polygon([pt(0, 0), pt(400, 0), pt(400, 300), pt(0, 300)]), block = polygon([pt(150, 120), pt(230, 110), pt(240, 180), pt(170, 200)]);
    const s = squared(block, site, 0, 50), c = centroid(s.outer), d = centroid(block.outer);
    expect(polygonArea(s)).toBeCloseTo(polygonArea(block), 2);
    expect(Math.hypot(c.x - d.x, c.y - d.y)).toBeLessThan(1e-3);
    expect(s.outer).toHaveLength(4);
  });
});
