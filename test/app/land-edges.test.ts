/** What runs beside land kept open and parks (SPEC 6.17): a street or a path where the person asks, in the style they chose. Every shape is invented. */
import { describe, expect, it } from 'vitest';
import { intersection, polygon, rect, rotatePolygon, pt, totalArea, type Polygon } from '../../src/geometry/index.ts';
import { bindingFor, centrelinesOf, defaultPresetIds, freshDoc, migrateDoc, type Doc } from '../../src/app/docmodel.ts';
import { besideNow, namedEdges, tryEdge } from '../../src/app/edgeTrial.ts';
import { findPattern } from '../../src/principles/presets.ts';
import { loadCombined, roadClasses } from '../../src/app/rulesets.ts';
import { DEFAULTS } from '../../src/app/defaults.ts';
import { curvedStreets, edgePaths, noStreetLand } from '../../src/app/pattern.ts';
import { computeRoads, layoutOf, noCornerLand } from '../../src/app/subdivide.ts';
import { chooseLandEdge, edgeMix, landEdges, landEdgeUses } from '../../src/principles/landEdges.ts';
import { SAMPLE_SUBDIVISION_ACCESS, SAMPLE_SUBDIVISION_SITE } from '../../src/app/sample.ts';
import type { LayoutStyle } from '../../src/principles/hierarchy.ts';
import { layoutStreets } from '../fabricChecks.ts';

const site = [...SAMPLE_SUBDIVISION_SITE], land = rect(140, 0, 300, 60);
const project = (style: LayoutStyle, kept: Polygon = land, more: Partial<Doc> = {}): Doc => {
  const { doc } = layoutStreets(site, [], 'curvilinear', style as never, SAMPLE_SUBDIVISION_ACCESS);
  return { ...doc, streets: [], openSpace: [{ id: 'k', ring: kept.outer, use: 'conservation', source: 'user' }], ...more };
};
/** The project with its streets proposed, and any choice for one edge followed. */
const proposed = (doc: Doc, at?: { x: number; y: number }, use: 'street' | 'path' | null = null): Doc & { notes: string[] } => {
  const own = at && use ? { ...doc, landEdges: [{ at, use }] } : doc, ids = defaultPresetIds(own), { notes, frames, ...r } = curvedStreets(own, findPattern('curvilinear')!, loadCombined(ids), roadClasses(ids));
  return { ...own, ...r, frames: frames ?? [], notes };
};
const beside = (doc: Doc) => { const { roads, fabric } = layoutOf(doc, true, 'defer'); return { roads, fabric, mix: besideNow(doc, top(doc), roads, fabric) }; };
const rowOf = (doc: Doc) => computeRoads({ site: polygon([...doc.boundary]), streets: centrelinesOf(doc.streets), binding: bindingFor(doc, doc.zones.id), minBlockArea: DEFAULTS.minBlockArea, keepOut: noCornerLand(doc), stopAt: noStreetLand(doc) }).row;
const top = (doc: Doc) => namedEdges(doc).find((e) => Math.abs(e.bearing) < 1)!;

describe('the edges of kept land', () => {
  it('are the sides inside the site, named by the way they face, and leave out the site edge', () => {
    const e = namedEdges({ boundary: site, openSpace: [{ id: 'k', ring: land.outer, use: 'conservation', source: 'user' }], planned: [] });
    expect(e.map((x) => x.label)).toEqual(['Kept land 1, north side', 'Kept land 1, west side', 'Kept land 1, east side']);
    expect(e[0]!.length).toBeCloseTo(160, 0);
  });
  it('are the same whichever way the outline was drawn', () => {
    const p = rotatePolygon(rect(100, 100, 220, 160), 20, pt(160, 130)), at = (q: Polygon) => landEdges(site, [q]).map((x) => [Math.round(x.bearing), Math.round(x.length)]);
    expect(at(polygon([...p.outer].reverse()))).toEqual(at(p));
    expect(at(p)).toHaveLength(4);
  });
  it('join where two pieces touch, so the line between them is no edge', () => {
    const e = landEdges(site, [rect(100, 100, 160, 160), rect(160, 100, 220, 160)]);
    expect(e.map((x) => Math.round(x.length)).sort((a, b) => b - a)).toEqual([120, 120, 60, 60]);
  });
  it('take one choice each, which is dropped when its edge is gone and saved otherwise', () => {
    const e = landEdges(site, [land]), one = chooseLandEdge(e, [], 0, 'street'), two = chooseLandEdge(e, one, 1, 'path');
    expect(landEdgeUses(e, two)).toEqual(['street', 'path', null]);
    expect(landEdgeUses(e, chooseLandEdge(e, two, 0, null))).toEqual([null, 'path', null]);
    expect(landEdgeUses(landEdges(site, [rect(140, 100, 300, 200)]), one)).toEqual([null, null, null, null]);
    expect(migrateDoc(JSON.parse(JSON.stringify({ ...freshDoc(), boundary: site, landEdges: [...two, { at: { x: 1 }, use: 'street' }, { at: pt(1, 1), use: 'lots' }] }))).landEdges).toEqual(two);
    expect(migrateDoc(JSON.parse(JSON.stringify({ ...freshDoc(), landEdges: undefined }))).landEdges).toEqual([]);
  });
});

describe('the choice, in every style', () => {
  for (const style of ['grid', 'hierarchy', 'cluster'] as const) for (const use of ['street', 'path'] as const) it(`${style}: a ${use} comes out beside the land when the streets are proposed, off it, on one network`, () => {
    const base = project(style), doc = proposed(base, top(base).at, use), { roads, fabric, mix } = beside(doc), row = rowOf(doc);
    expect(mix[use]).toBeGreaterThan(use === 'street' ? 0.85 : 0.95);
    expect(totalArea(intersection(row, [land]))).toBeLessThan(0.5);
    expect(row).toHaveLength(1);
    expect(totalArea(intersection(fabric.lots.map((l) => l.polygon), [land]))).toBeLessThan(0.5);
    const strip = edgePaths(doc).flatMap((p) => p.polygon);
    expect(totalArea(strip)).toBeCloseTo(use === 'path' ? 160 * 6 : 0, -1);
    expect(totalArea(intersection([...fabric.lots.map((l) => l.polygon), ...roads.row, land], strip))).toBeLessThan(0.5);
  }, 60_000);
  it('no choice lays the streets as before', () => {
    const doc = project('hierarchy'), plain = proposed(doc).streets.map((s) => s.points);
    expect(proposed({ ...doc, landEdges: [{ at: pt(5, 245), use: 'street' }] }).streets.map((s) => s.points)).toEqual(plain);
  }, 60_000);
  it('says so where there is no room for a street, and changes nothing else', () => {
    const doc = project('grid', rect(130, 0, 290, 238)), e = namedEdges(doc).find((x) => Math.abs(x.bearing) < 1)!, street = proposed(doc, e.at, 'street');
    expect(street.streets.map((s) => s.points)).toEqual(proposed(doc).streets.map((s) => s.points));
    expect(street.notes.join(' ')).toMatch(/No street could be laid beside/);
  }, 60_000);
});

describe('trying one edge on the plan as it stands', () => {
  /** Streets drawn by hand well away from the land: a loop off the one that crosses the site. */
  const drawn = (more: Partial<Doc> = {}): Doc => {
    const base = project('grid'), cls = proposed(base).streets[0]!.roadClass, street = (id: string, ...points: ReturnType<typeof pt>[]) => ({ id, points, roadClass: cls });
    return { ...base, streets: [street('a', pt(0, 125), pt(400, 125)), street('b', pt(100, 125), pt(100, 20)), street('c', pt(340, 125), pt(340, 20))], ...more };
  };
  it('leaves the streets alone for no preference and for a path', () => {
    const doc = drawn(), at = top(doc).at, none = tryEdge(doc, at, null), path = tryEdge(doc, at, 'path');
    expect(none.parts.streets).toBe(doc.streets); expect(path.parts.streets).toBe(doc.streets);
    expect(path.streetLength).toBe(none.streetLength);
    expect(path.mix!.path).toBeGreaterThan(0.95);
    expect(path.path).toBeCloseTo(160 * 6, -1);
    expect(none.path).toBe(0);
    expect(none.lots!).toBeGreaterThan(20);
  }, 60_000);
  it('adds one street beside the land and moves no other', () => {
    const doc = drawn(), t = tryEdge(doc, top(doc).at, 'street'), next = { ...doc, ...t.parts };
    expect(t.parts.streets).toHaveLength(4);
    expect(t.parts.streets.slice(0, 3)).toEqual(doc.streets);
    expect(t.mix!.street).toBeGreaterThan(0.9);
    expect(rowOf(next)).toHaveLength(1);
    expect(totalArea(intersection(rowOf(next), [land]))).toBeLessThan(0.5);
    expect(t.notes.join()).toMatch(/One street is added/);
    expect(tryEdge(next, top(doc).at, 'street').parts.streets).toBe(next.streets);
  }, 60_000);
  it('does not run it across a block on the plan, and leaves the plan alone where there is no other way', () => {
    const block = { id: 's', item: 'i', use: 'school' as const, ring: rect(150, 62, 290, 112).outer, keep: true as const }, d = drawn({ planned: [block] }), doc = { ...d, streets: d.streets.map((s) => (s.id === 'a' ? { ...s, keep: true as const } : s)) };
    const t = tryEdge(doc, top(doc).at, 'street');
    expect(t.notes.join()).toMatch(/plan is left as it is/);
    expect(t.parts.streets).toBe(doc.streets);
    expect(totalArea(intersection(rowOf({ ...doc, ...t.parts }), [polygon(block.ring)]))).toBeLessThan(0.5);
  }, 60_000);
  it('lays the streets out again where none can be joined, and a fixed one stays', () => {
    const d = drawn(), doc = { ...d, streets: [{ ...d.streets[0]!, points: [pt(0, 215), pt(400, 215)], keep: true as const }] }, t = tryEdge(doc, top(doc).at, 'street');
    expect(t.notes[0]).toMatch(/laid out again/);
    expect(t.mix!.street).toBeGreaterThan(0.5);
    expect(t.parts.streets.find((s) => s.id === 'a')!.points).toEqual(doc.streets[0]!.points);
    expect(totalArea(intersection(rowOf({ ...doc, ...t.parts }), [land]))).toBeLessThan(0.5);
  }, 60_000);
  it('leaves the plan alone where a fixed block stands along the edge', () => {
    const doc = drawn({ planned: [{ id: 's', item: 'i', use: 'school', ring: rect(130, 60, 310, 112).outer, keep: true }] }), t = tryEdge(doc, top(doc).at, 'street');
    expect(t.parts.streets).toBe(doc.streets);
    expect(t.notes.join()).toMatch(/a fixed block stands along it/);
  }, 60_000);
  it('works beside a park', () => {
    const doc = drawn({ openSpace: [{ id: 'p', ring: land.outer, use: 'park', source: 'user' }] }), e = top(doc);
    expect(e.label).toBe('Park, north side');
    expect(tryEdge(doc, e.at, 'street').mix!.street).toBeGreaterThan(0.9);
  }, 60_000);
  it('measures what stands beside an edge as shares of its length', () => {
    const e = landEdges(site, [land])[0]!, m = edgeMix(e, [rect(100, 60, 220, 80)], [rect(220, 60, 260, 66)], [rect(260, 60, 280, 90)]);
    expect(m.street).toBeCloseTo(0.5, 1); expect(m.path).toBeCloseTo(0.25, 1); expect(m.lots).toBeCloseTo(0.125, 1); expect(m.other).toBeCloseTo(0.125, 1);
    expect(m.street + m.path + m.lots + m.other).toBeCloseTo(1, 9);
  });
});
