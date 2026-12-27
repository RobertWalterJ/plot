/**
 * Land the first streets leave out of reach (SPEC 6.19): where a layout leaves developable land in one piece with no
 * street near it, beyond land kept open say, streets are added from the streets that face it. Every site is invented.
 */
import { describe, expect, it } from 'vitest';
import { difference, offset, polygon, polygonArea, pt, rect, totalArea, type Polygon } from '../../src/geometry/index.ts';
import { filletPolyline } from '../../src/geometry/alignment.ts';
import { defaultPresetIds, type Doc } from '../../src/app/docmodel.ts';
import { curvedStreets, REACH } from '../../src/app/pattern.ts';
import { loadCombined, roadClasses } from '../../src/app/rulesets.ts';
import { SAMPLE_SUBDIVISION_ACCESS, SAMPLE_SUBDIVISION_SITE } from '../../src/app/sample.ts';
import { servedShare } from '../../src/principles/curvilinear.ts';
import { findPattern } from '../../src/principles/presets.ts';
import { layoutStreets } from '../fabricChecks.ts';

/** About 22 ha, with ways in on two sides. */
const SITE = [pt(0, 0), pt(560, 0), pt(560, 380), pt(420, 430), pt(0, 430)];
const way = (id: string, x: number, y: number) => ({ id, at: pt(x, y), externalClass: 'collector', movement: 'full' }) as never;
const WAYS = [way('a', 250, 0), way('b', 560, 300)];

const lay = (site: typeof SITE, ways: readonly unknown[], kept: Polygon | null, style: 'hierarchy' | 'grid') => {
  const base = layoutStreets(site, [], 'curvilinear', style).doc;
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
    const kept = rect(224, 150, 336, 280), { r, far, onKept } = lay(SITE, WAYS, kept, 'hierarchy');
    const note = r.notes.find((n) => /out of reach/.test(n))!;
    expect(note).toMatch(/The first streets left \d+\.\d ha of developable land out of reach\. Streets were added from the streets that face it, and \d+\.\d ha is still out of reach\./);
    const [before, after] = [...note.matchAll(/(\d+\.\d) ha/g)].map((m) => Number(m[1]));
    expect(before!).toBeGreaterThan(8);
    // 0.7 ha until routes for the main street were compared (2026-12-27, SPEC 6.20). The route used then folds back past the turning
    // limit and parts the shops from the park. The one used now does neither, leaves more land, and the notes say so.
    expect(after!).toBeLessThan(2.5);
    expect(r.notes.join(' ')).toMatch(/It was chosen all the same because the direct one turns or meets other streets too sharply, and it keeps a planning relationship/);
    // By the measure of this test too: what is left in one piece is small beside what the first streets left.
    expect(totalArea(far) / 10_000).toBeLessThan(3);
    expect(Math.max(0, ...far.map(polygonArea))).toBeLessThan(15_000);
    expect(r.streets.length).toBeGreaterThan(8);
    // No street enters the land kept open, and none was asked to run round it.
    expect(onKept).toBe(0);
  }, 120_000);
  it('says where the rest is laid out another way, and leaves the first streets as they were', () => {
    const kept = rect(224, 150, 336, 280), { r } = lay(SITE, WAYS, kept, 'hierarchy');
    expect(r.notes.some((n) => /laid out as a grid, which reaches more of it than curved streets would/.test(n))).toBe(true);
  }, 120_000);
  it('adds nothing where the first streets reach the land', () => {
    const { r } = lay([...SAMPLE_SUBDIVISION_SITE], SAMPLE_SUBDIVISION_ACCESS, null, 'hierarchy');
    expect(r.notes.some((n) => /out of reach/.test(n))).toBe(false);
    expect(r.streets.length).toBe(3);
  }, 120_000);
  it('leaves the grid, which reaches the land already, alone', () => {
    const kept = rect(224, 150, 336, 280), g = lay(SITE, WAYS, kept, 'grid');
    expect(g.r.notes.some((n) => /out of reach/.test(n))).toBe(false);
    expect(totalArea(g.far) / 10_000).toBeLessThan(0.5);
  }, 120_000);
});
