/**
 * Land the first streets leave out of reach (SPEC 6.19): where a layout leaves developable land in one piece with no
 * street near it, beyond land kept open say, streets are added from the streets that face it. Every site is invented.
 */
import { describe, expect, it } from 'vitest';
import { bufferLine, difference, intersection, offset, polygon, polygonArea, pt, rect, totalArea, type Polygon } from '../../src/geometry/index.ts';
import { filletPolyline } from '../../src/geometry/alignment.ts';
import { defaultPresetIds, type Doc } from '../../src/app/docmodel.ts';
import { curvedStreets, REACH } from '../../src/app/pattern.ts';
import { loadCombined, roadClasses } from '../../src/app/rulesets.ts';
import { SAMPLE_SUBDIVISION_ACCESS, SAMPLE_SUBDIVISION_SITE } from '../../src/app/sample.ts';
import { distToLine, servedShare } from '../../src/principles/curvilinear.ts';
import { findPattern } from '../../src/principles/presets.ts';
import { layoutStreets } from '../fabricChecks.ts';

/** About 22 ha, with ways in on two sides. */
const SITE = [pt(0, 0), pt(560, 0), pt(560, 380), pt(420, 430), pt(0, 430)];
const way = (id: string, x: number, y: number) => ({ id, at: pt(x, y), externalClass: 'collector', movement: 'full' }) as never;
const WAYS = [way('a', 250, 0), way('b', 560, 300)];

const lay = (site: typeof SITE, ways: readonly unknown[], kept: Polygon | null, style: 'hierarchy' | 'grid', lead: 'best' | 'main' = 'best') => {
  const drawn = layoutStreets(site, [], 'curvilinear', style).doc, base = { ...drawn, principles: { ...drawn.principles, layout: { ...drawn.principles.layout, lead } } };
  const doc = { ...base, accessPoints: ways, openSpace: kept ? [{ id: 'k', ring: kept.outer, use: 'conservation', source: 'user' }] : [] } as unknown as Doc, ids = defaultPresetIds(doc), rules = loadCombined(ids);
  const r = curvedStreets(doc, findPattern('curvilinear')!, rules, roadClasses(ids));
  const lines = r.streets.map((s) => ({ ...s, points: [...s.points] }));
  // Developable land more than a lot's reach from any street, in pieces without their necks.
  const land = kept ? difference([polygon(site)], [kept]) : [polygon(site)], d = 32;
  const far = land.flatMap((p) => servedShare({ site: p, lotDepth: d, bulbRadius: 12.5, local: { roadClass: 'minor-local', width: 16.5, minRadius: 40 }, collector: { roadClass: 'major-local', width: 20, minRadius: 70 } }, lines).unserved).flatMap((p) => offset(offset([p], -(REACH.neck * d) / 2), (REACH.neck * d) / 2));
  return { r, far, onKept: kept ? r.streets.filter((s) => filletPolyline([...s.points], s.corner ?? 0).some((q) => q.x > kept.outer[0]!.x + 1 && q.x < kept.outer[2]!.x - 1 && q.y > kept.outer[0]!.y + 1 && q.y < kept.outer[2]!.y - 1)).length : 0 };
};

describe('land the first streets leave out of reach', () => {
  it('is reached from the streets that face it, round land kept open in the middle of the site', () => {
    const kept = rect(224, 150, 336, 280), { r, far, onKept } = lay(SITE, WAYS, kept, 'hierarchy', 'main');
    const note = r.notes.find((n) => /out of reach/.test(n))!;
    expect(note).toMatch(/The first streets left \d+\.\d ha of developable land out of reach\. Streets were added from the streets that face it, and \d+\.\d ha is still out of reach\./);
    const [before, after] = [...note.matchAll(/(\d+\.\d) ha/g)].map((m) => Number(m[1]));
    expect(before!).toBeGreaterThan(8);
    // 0.7 ha until routes for the main street were compared (2026-12-27, SPEC 6.20). The route used then folds back past the turning
    // limit. The one used now does not, leaves more land, and the notes say so. It also parted the shops from the park, until a block came
    // to take part of a street block (2026-12-28, SPEC 6.10): the notes no longer give that as a reason, and the plan used is the same.
    expect(after!).toBeLessThan(2.5);
    expect(r.notes.join(' ')).toMatch(/It was chosen all the same because the direct one turns or meets other streets too sharply/);
    // By the measure of this test too: what is left in one piece is small beside what the first streets left.
    expect(totalArea(far) / 10_000).toBeLessThan(3);
    expect(Math.max(0, ...far.map(polygonArea))).toBeLessThan(15_000);
    expect(r.streets.length).toBeGreaterThan(8);
    // No street enters the land kept open, and none was asked to run round it.
    expect(onKept).toBe(0);
  }, 120_000);
  it('says where the rest is laid out another way, and leaves the first streets as they were', () => {
    const kept = rect(224, 150, 336, 280), { r } = lay(SITE, WAYS, kept, 'hierarchy', 'main');
    expect(r.notes.some((n) => /laid out as a grid, which reaches more of it than curved streets would/.test(n))).toBe(true);
  }, 120_000);
  it('adds nothing where the first streets reach the land', () => {
    const { r } = lay([...SAMPLE_SUBDIVISION_SITE], SAMPLE_SUBDIVISION_ACCESS, null, 'hierarchy', 'main');
    expect(r.notes.some((n) => /out of reach/.test(n))).toBe(false);
    expect(r.streets.length).toBe(3);
  }, 120_000);
  it('leaves the grid, which reaches the land already, alone', () => {
    const kept = rect(224, 150, 336, 280), g = lay(SITE, WAYS, kept, 'grid');
    expect(g.r.notes.some((n) => /out of reach/.test(n))).toBe(false);
    expect(totalArea(g.far) / 10_000).toBeLessThan(0.5);
  }, 120_000);
});

describe('no street runs over land kept open, whatever its shape', () => {
  // Until 2026-12-27 a grid could cross land kept in the middle of a site, and a street drawn round a park could cross land kept beside it.
  const shapes: Record<string, Polygon> = {
    'a block in the middle': rect(224, 150.5, 336, 279.5), 'a block near one side': rect(168, 309.6, 392, 387), 'a long strip': rect(120, 180, 420, 230),
    'a small piece': rect(100, 200, 160, 250), 'a piece by a corner': rect(400, 60, 500, 150), 'a wood': polygon([pt(150, 150), pt(260, 120), pt(330, 190), pt(280, 280), pt(170, 260)]),
  };
  const taken = (r: ReturnType<typeof lay>['r'], kept: Polygon) => totalArea(intersection(r.streets.flatMap((s) => bufferLine(filletPolyline([...s.points], s.corner ?? 0), 8.25)), [kept]));
  for (const style of ['grid', 'hierarchy'] as const) for (const [name, kept] of Object.entries(shapes)) it(`${name}, ${style}`, () => {
    const { r } = lay(SITE, WAYS, kept, style);
    expect(r.streets.length).toBeGreaterThan(3);
    expect(taken(r, kept)).toBeLessThan(0.5);
  }, 60_000);
  it('backs a row of lots onto the land where that lays out better, with no two streets side by side', () => {
    const kept = shapes['a block in the middle']!, { r, far } = lay(SITE, WAYS, kept, 'grid'), lines = r.streets.map((s) => filletPolyline([...s.points], s.corner ?? 0));
    // The nearest street stands a row of lots off, on every side.
    const ring = [...kept.outer, kept.outer[0]!];
    expect(Math.min(...lines.flat().map((q) => distToLine(q, ring)))).toBeGreaterThan(25);
    expect(totalArea(far)).toBeLessThan(5000);
    // Land between streets has room for lots: none of it is a strip under half a lot depth.
    const free = difference([polygon(SITE)], [kept, ...lines.flatMap((l) => bufferLine(l, 8.25))]);
    for (const p of free) if (polygonArea(p) > 200) expect(offset([p], -8).length).toBeGreaterThan(0);
  }, 60_000);
});

describe('the curvilinear style from the edges in, and off a main street (SPEC 6.22)', () => {
  const plan = (kept: Polygon | null, lead: 'best' | 'edges' | 'main') => {
    const base = layoutStreets(SITE, [], 'curvilinear', 'hierarchy').doc, ids = defaultPresetIds(base), rules = loadCombined(ids);
    const doc = { ...base, accessPoints: WAYS, principles: { ...base.principles, layout: { ...base.principles.layout, lead } }, openSpace: kept ? [{ id: 'k', ring: kept.outer, use: 'conservation', source: 'user' }] : [] } as unknown as Doc;
    const r = curvedStreets(doc, findPattern('curvilinear')!, rules, roadClasses(ids));
    return { r, shape: r.streets.map((s) => s.points.map((q) => [Math.round(q.x), Math.round(q.y)])), note: r.notes.find((n) => /laid the streets out/.test(n)) };
  };
  const strip = rect(168, 309.6, 392, 387);
  it('keeps the better of the two and says which, or lays out the one asked for', () => {
    const [best, edges, main] = (['best', 'edges', 'main'] as const).map((l) => plan(strip, l));
    expect(best!.shape).toEqual(edges!.shape);
    expect(best!.shape).not.toEqual(main!.shape);
    expect(best!.note).toMatch(/The first is used: it leaves \d+\.\d ha with no street near, against \d+\.\d ha/);
    expect(edges!.note).toBeUndefined();
    expect(main!.note).toBeUndefined();
  }, 120_000);
  it('runs one street along land kept open where the strip behind it takes only one row of lots', () => {
    for (const lines of [plan(strip, 'edges').r.streets, lay(SITE, WAYS, strip, 'grid').r.streets].map((l) => l.map((s) => filletPolyline([...s.points], s.corner ?? 0)))) {
      // 43 m between the land and the edge of the site: a street, and a row of lots over 25 m deep.
      for (const x of [200, 280, 360]) {
        const near = Math.min(...lines.map((l) => distToLine(pt(x, 387), l)));
        expect(near).toBeGreaterThan(8.2);
        expect(near).toBeLessThan(10);
      }
    }
  }, 120_000);
  it('never keeps a layout that crosses land kept open: the edges are used instead, and the plan says why', () => {
    // So large a piece in the middle that no main street gets past it.
    const wide = rect(120, 120, 440, 300), { r } = plan(wide, 'main');
    expect(totalArea(intersection(r.streets.flatMap((s) => bufferLine(filletPolyline([...s.points], s.corner ?? 0), 8.25)), [wide]))).toBeLessThan(0.5);
    expect(r.streets.length).toBeGreaterThan(3);
    expect(r.notes.join(' ')).toMatch(/would have crossed [\d,]+ m2 of land kept open\. They are laid out from the edges of the site instead\./);
  }, 120_000);
});
