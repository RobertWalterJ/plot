/** Development blocks as parcels on a draft plan (SPEC 6.10): their sizes, the street block they share, and streets round what is fixed. The sites are synthetic. */
import { describe, expect, it } from 'vitest';
import { blockAsks, briefReport, sanitiseBrief, type BriefItem } from '../../src/app/brief.ts';
import { defaultPresetIds, type Doc } from '../../src/app/docmodel.ts';
import { curvedStreets, junctionAngle, rowWidth } from '../../src/app/pattern.ts';
import { loadCombined, roadClasses } from '../../src/app/rulesets.ts';
import { filletPolyline } from '../../src/geometry/alignment.ts';
import { bufferLine, difference, intersection, polygon, polygonArea, pt, rect, totalArea, type Polygon } from '../../src/geometry/index.ts';
import { BLOCK_SEARCH, blockAmongCells, placeBlocks, rangeOf, type BlockAsk, type BlockSite } from '../../src/principles/blocks.ts';
import { findPattern } from '../../src/principles/presets.ts';
import { badMeetings } from '../../src/principles/streetMeetings.ts';
import { layoutStreets } from '../fabricChecks.ts';

const SITE = [pt(0, 0), pt(560, 0), pt(560, 380), pt(420, 430), pt(0, 430)];
const street = (x0: number, y0: number, x1: number, y1: number, main = false) => ({ line: [pt(x0, y0), pt(x1, y1)], width: 20, main });
/** One street block, 200 m by 70 m, with streets on its four sides. */
const oneBlock = (w = 200): BlockSite => ({ site: rect(0, 0, w + 20, 90), streets: [street(0, 10, w + 20, 10, true), street(0, 80, w + 20, 80), street(10, 0, 10, 90), street(w + 10, 0, w + 10, 90)], entries: [pt(0, 10)], free: [rect(20, 20, w, 70)], parks: [], lotDepth: 32 });
const place = (at: BlockSite, ask: Partial<BlockAsk>) => placeBlocks(at, [{ item: 'a', use: 'apartment', area: 3000, ...ask } as BlockAsk]);

describe('the size of a block', () => {
  it('is the target, and larger only so far, where no range is given', () => {
    const r = rangeOf({ area: 1000 });
    expect(r.least).toBeCloseTo(1000 * (1 - BLOCK_SEARCH.area), 6);
    expect(r.most).toBeCloseTo(1000 * (1 + BLOCK_SEARCH.flex) * (1 + BLOCK_SEARCH.area), 6);
  });
  it('stays within the least and the most the person gives', () => {
    for (const [least, most] of [[2500, 3200], [3000, 3000], [2000, 4500]] as const) {
      const b = place(oneBlock(), { least, most }).placed[0]!, a = polygonArea(b.polygon);
      expect(a).toBeGreaterThanOrEqual(least * (1 - BLOCK_SEARCH.area) - 1e-6);
      expect(a).toBeLessThanOrEqual(most * (1 + BLOCK_SEARCH.area) + 1e-6);
    }
  });
  it('runs on to the end of its street block where the rest would be too short for a lot', () => {
    // 50 m deep: 3,000 m2 is 60 m of front, and the street block is 70 m long.
    const at = oneBlock(90), b = place(at, {}).placed[0]!, left = difference(at.free, [b.polygon]);
    expect(totalArea(left)).toBeLessThan(1);
    // Held to its size, it leaves that land for the person to decide on.
    expect(polygonArea(place(at, { least: 3000, most: 3000 }).placed[0]!.polygon)).toBeLessThan(3100);
  });
  it('is kept in a saved list, reaches the layout, and is reported where a block is outside it', () => {
    const item = { id: 'a', use: 'apartment', count: 1, area: 3000, least: 2500, most: 3500 } as BriefItem;
    expect(sanitiseBrief([item])[0]).toMatchObject({ least: 2500, most: 3500 });
    expect(sanitiseBrief([{ ...item, least: -4, most: 'x' }])[0]).not.toHaveProperty('least');
    expect(blockAsks([item])[0]).toMatchObject({ area: 3000, least: 2500, most: 3500 });
    const drawn = (side: number) => briefReport([item], [{ id: 'p', item: 'a', use: 'apartment', ring: rect(0, 0, side, side).outer } as never])[0]!.short;
    expect(drawn(55)).toBeNull();
    expect(drawn(65)).toMatch(/outside the sizes you gave/);
  });
});

describe('a block and the street block it stands in', () => {
  it('takes part of one, divided by a straight line from street to street, and leaves the rest whole', () => {
    const at = oneBlock(), got = blockAmongCells(at, { item: 'a', use: 'apartment', area: 3000 } as BlockAsk, 20, [])!;
    expect(polygonArea(got)).toBeLessThan(0.6 * polygonArea(at.free[0]!));
    const rest: Polygon[] = difference(at.free, [got]).filter((p) => polygonArea(p) > 1);
    expect(rest).toHaveLength(1);
    // Wide enough for lots.
    expect(polygonArea(rest[0]!)).toBeGreaterThan(32 * 32);
  });
  it('may line a main street in the middle of a row: a corner is a preference, and a small one there', () => {
    // The way in is at the middle of the street, 90 m from either corner.
    const mid = (main: boolean): BlockSite => { const at = oneBlock(); return { ...at, streets: at.streets.map((s, i) => (i ? s : { ...s, main })), entries: [pt(110, 0)] }; };
    const ends = (at: BlockSite) => { const xs = place(at, { use: 'commercial', depth: 40, area: 2000 }).placed[0]!.polygon.outer.map((q) => q.x); return Math.min(Math.min(...xs) - 20, 200 - Math.max(...xs)); };
    expect(ends(mid(true))).toBeGreaterThan(20);
    expect(BLOCK_SEARCH.cornerMain).toBeLessThan(BLOCK_SEARCH.corner);
  });
  it('stands at a corner where it lines a street with shops', () => {
    const b = place(oneBlock(), { use: 'mixed_use', depth: 40, area: 2000 }).placed[0]!.polygon, xs = b.outer.map((q) => q.x);
    expect(Math.min(Math.abs(Math.min(...xs) - 20), Math.abs(Math.max(...xs) - 200))).toBeLessThan(0.5);
  });
});

describe('streets round fixed streets and blocks', () => {
  const st = (id: string, q: [number, number][], roadClass: string, corner = 0) => ({ id, points: q.map(([x, y]) => pt(x, y)), roadClass, corner, keep: true as const });
  const bent = [st('fm', [[250, 0], [250, 130], [380, 260], [560, 300]], 'major-local', 120)], cross = [st('fm', [[250, 0], [250, 430]], 'major-local'), st('fx', [[0, 215], [560, 215]], 'minor-local')];
  const CASES = { 'a fixed block': { s: [], b: rect(300, 100, 400, 170) }, 'a fixed street and a fixed block': { s: bent, b: rect(60, 200, 160, 270) }, 'two fixed streets that cross': { s: cross, b: null } };
  for (const style of ['hierarchy', 'grid'] as const) for (const [name, { s, b }] of Object.entries(CASES)) it(`${style}: leaves ${name} as they are, with no street over them`, () => {
    const base = layoutStreets(SITE, [], 'curvilinear', style).doc;
    const planned = b ? [{ id: 'p', item: 'i', use: 'apartment' as const, ring: b.outer, keep: true }] : [];
    const ways = [pt(250, 0), pt(560, 300), ...(s === cross ? [pt(0, 215), pt(560, 215), pt(250, 430)] : [])];
    const doc = { ...base, streets: s, planned, openSpace: [], accessPoints: ways.map((at, i) => ({ id: `a${i}`, at, externalClass: 'collector', movement: 'full' })), brief: [{ id: 'pk', use: 'park', count: 1, area: 8000 }, ...(b ? [{ id: 'i', use: 'apartment', count: 1, area: 7000 }] : [])] } as unknown as Doc;
    const ids = defaultPresetIds(doc), rules = loadCombined(ids), r = curvedStreets(doc, findPattern('curvilinear')!, rules, roadClasses(ids));
    const made = r.streets.filter((x) => !s.some((f) => f.id === x.id)), wide = (x: { roadClass: string }) => rowWidth(rules, x.roadClass)!, shape = (x: { points: readonly { x: number; y: number }[]; corner?: number }) => filletPolyline([...x.points], x.corner ?? 0);
    expect(made.length).toBeGreaterThan(4);
    for (const f of s) { const now = r.streets.find((x) => x.id === f.id); if (now) expect(now.points).toEqual(f.points); }
    if (b) {
      expect(r.planned.find((p) => p.id === 'p')?.ring ?? b.outer).toEqual(b.outer);
      expect(totalArea(intersection(made.flatMap((x) => bufferLine(shape(x), wide(x) / 2)), [b]))).toBeLessThan(0.5);
    }
    // No street is drawn along a fixed one.
    for (const f of s) for (const x of made) expect(totalArea(intersection(bufferLine(shape(x), 1), bufferLine(shape(f), 1)))).toBeLessThan(100);
    if (style === 'hierarchy') expect(badMeetings([...s, ...made].map((x) => ({ id: x.id, points: x.points, shape: shape(x), width: wide(x) })), junctionAngle(rules))).toEqual([]);
  }, 180_000);
});
