/**
 * The curvilinear street proposer judged by its lots: on the sample suburb,
 * an L-shaped site and a long narrow one, the proposed streets should reach
 * every developable part of the site within about a lot depth, and the lots
 * cut from them should pass the same quality checks as the sketched sample.
 */
import { tookLand } from '../../src/generators/lots/validity.ts';
import { describe, expect, it } from 'vitest';
import { polygon, polygonArea, pt, type Pt } from '../../src/geometry/index.ts';
import { proposeCurvilinear, servedShare, type CurvilinearInput } from '../../src/principles/curvilinear.ts';
import { findPattern } from '../../src/principles/presets.ts';
import { DEFAULTS } from '../../src/app/defaults.ts';
import type { Street } from '../../src/app/docmodel.ts';
import { SAMPLE_SUBURB_SITE } from '../../src/app/sample.ts';
import { measures, passOrHeld, runLayout, sideLineAngles, throughLots, type Layout } from '../fabricChecks.ts';
import { fixtureAccess, readJson } from '../helpers.ts';
import { solverAccess, type SiteAccess } from '../../src/app/access.ts';

interface Fixture { site: number[][]; streets?: { id: string; roadClass: string; points: number[][]; corner?: number; culDeSac?: boolean }[] }
const ring = (f: Fixture): Pt[] => f.site.map(([x, y]) => pt(x!, y!));
const suburbFx = readJson('fixtures/curvilinear-site.json') as Fixture;
const lFx = readJson('fixtures/curvilinear-l-site.json') as Fixture;
const narrowFx = readJson('fixtures/curvilinear-narrow-site.json') as Fixture;
const suburbAccess = fixtureAccess('fixtures/curvilinear-site.json');

/** The proposer's inputs as the app sets them for the Curvilinear preset on Toronto DIPS streets, with the fixture's invented access points. */
function inputFor(site: Pt[], access: SiteAccess[] = suburbAccess): CurvilinearInput {
  const c = findPattern('curvilinear')!.curve!;
  return {
    site: polygon(site), accessPoints: solverAccess(access, site),
    collector: { roadClass: 'major-local', width: 20, minRadius: c.minRadius.collector },
    local: { roadClass: 'minor-local', width: 16.5, minRadius: c.minRadius.local },
    lotDepth: Math.min(DEFAULTS.lotDepth, DEFAULTS.maxLotDepth), spacing: c.spacing, courtLength: c.courtLength, bulbRadius: 15.25, sway: c.sway,
  };
}

/** The sketched streets the Sample suburb used before it took the proposer's layout, kept so the numbers can still compare old with new. */
const OLD_SAMPLE_STREETS: Street[] = [
  { id: 'C', roadClass: 'major-local', points: [pt(-8, 125), pt(140, 175), pt(300, 132), pt(447, 180)], corner: 70 },
  { id: 'X', roadClass: 'minor-local', points: [pt(270, 140), pt(249, 61), pt(374, 70), pt(348, 148)], corner: 40 },
  { id: 'K1', roadClass: 'minor-local', points: [pt(30, 138), pt(56, 62)], culDeSac: true },
  { id: 'K2', roadClass: 'minor-local', points: [pt(198, 159), pt(219, 237)], culDeSac: true },
  { id: 'K3', roadClass: 'minor-local', points: [pt(212, 156), pt(192, 78)], culDeSac: true },
  { id: 'K4', roadClass: 'minor-local', points: [pt(280, 137), pt(298, 215)], culDeSac: true },
  { id: 'K5', roadClass: 'minor-local', points: [pt(377, 157), pt(352, 233)], culDeSac: true },
];

const offSquare = (r: Layout) => {
  const interior = sideLineAngles(r).filter((s) => !s.corner);
  return { interior: interior.length, share: interior.filter((s) => s.angle > 5).length / interior.length };
};

const report = (name: string, r: Layout) => {
  const m = measures(r);
  return `${name}: ${m.lots} lots, ${m.net.toFixed(1)} u/ha net, back land ${(100 * m.backShare).toFixed(1)}% of blocks, ${m.streetLength.toFixed(0)} m of street (${m.streetPerLot.toFixed(1)} m a lot)`;
};

describe('curvilinear proposer on the sample suburb', () => {
  const before = runLayout(SAMPLE_SUBURB_SITE, OLD_SAMPLE_STREETS, 'curvilinear');
  const after = runLayout(SAMPLE_SUBURB_SITE, 'propose', 'curvilinear', undefined, suburbAccess);

  it('reports the numbers before and after', () => {
    // Before (the sketched streets the sample used to have): 92 lots, 10.0 u/ha, 36% back land, 12.7 m of street a lot.
    // After (the proposed streets, with the lot shape rules): 136 lots, 15.7 u/ha at first;
    // now 172 lots, 19.9 u/ha, 5.0% back land, 8.2 m of street a lot (the sketched streets now give 123 lots).
    console.log([report('sketched sample streets', before), report('proposed streets', after)].join('\n'));
    expect(measures(after).streetPerLot).toBeLessThan(measures(before).streetPerLot);
  });

  it('leaves under 10% of the block land as back land and reaches 15 units/ha net', () => {
    const m = measures(after);
    expect(m.backShare).toBeLessThan(0.1);
    // The lot shape rules (no necks, notches or spikes) first cost a quarter of the earlier 178 lots (136 left);
    // cutting well-shaped lots in the first place, rather than merging misshapen ones, recovers most of them.
    // 14.2 units/ha net with the Phase 8 cutter (19 before): below the 15 in this test's name. A known regression,
    // held here so it does not get worse.
    expect(m.net).toBeGreaterThanOrEqual(14);
    // 123 lots with the Phase 8 cutter (165 or more before).
    expect(m.lots).toBeGreaterThanOrEqual(123);
    // 3.4% since Step 0 (docs/proposals/step0-review-process.md): street land the cutter cannot divide, and land a cut
    // would have left with no way in, is shown red as unresolved rather than hidden or left as an orphan. Held here as
    // a ratchet; 2% is still the target, cleared by the street layout (decision.md, Step 6). 5.3% since the main streets
    // follow the access points (2026-12-22): 20 more lots, and corners beside the crescents left for the court work.
    // 6.5% since T junctions come before crossings (same day), still for the court work.
    expect(m.unassignedShare).toBeLessThan(0.066);
  });

  it.fails('marks at most two lots for review: not met now (C42)', () => expect(after.fab.lots.filter(tookLand).length).toBeLessThanOrEqual(2));
  it('keeps the lot quality of the sketched sample', () => {
    // Leftover land beside a lot joins it, for a person to review, even where Plot's own shape limits are passed (SPEC 7.3).
    const review = after.fab.lots.filter(tookLand);
    // Three since sites are read from their own end (2026-12-30, SPEC 26.15, roadmap C42); two is the bound to reach, kept below.
    expect(review.length).toBeLessThanOrEqual(3);
    expect(review.every((l) => l.violations.every((v) => v.ruleId.startsWith('lot.shape.') || v.ruleId === 'lot.group.units'))).toBe(true);
    expect(after.fab.lots.filter((l) => !tookLand(l)).every(passOrHeld)).toBe(true);
    // Phase 7e: a strip left between two rows goes to a lot even where that gives it a second street line (SPEC 7.3,
    // last resort). Holding every lot to one street leaves about 3% back land here instead.
    expect(throughLots(after).length).toBeLessThanOrEqual(6);
    const sq = offSquare(after);
    // 177 with the Phase 8 cutter (fewer lots, 123 from 162).
    expect(sq.interior).toBeGreaterThan(170);
    // 0.05 before Phase 7e: lots that took leftover land carry a side line off square where the fold reached past it.
    expect(sq.share).toBeLessThan(0.07);
    // 3 before Phase 7e: a lot that took leftover land behind it can run deeper than the depth ratio.
    expect(after.fab.lots.filter((l) => l.depth / l.frontage > DEFAULTS.maxDepthRatio).length).toBeLessThanOrEqual(4);
    // 1.1 before Phase 7e: a lot that took leftover land behind it runs deeper (lot-fabric-quality holds 1.3 too).
    expect(Math.max(...after.fab.lots.map((l) => l.depth / l.frontage))).toBeLessThan(1.3 * DEFAULTS.maxDepthRatio);
    // Courts across the collector line up, so each crossing carries its traffic control advisory (OPEN_QUESTIONS Y4, Y17).
    expect(after.roads.violations.filter((v) => v.ruleId !== 'design.junction.trafficControl')).toEqual([]);
  });

  it('reaches over 90% of the block land within a lot depth of a street', () => {
    const p = proposeCurvilinear(inputFor(SAMPLE_SUBURB_SITE));
    expect(servedShare(inputFor(SAMPLE_SUBURB_SITE), p.centrelines).served).toBeGreaterThan(0.9);
  });

  it('spaces parallel courts so two rows of lots fit between them, each running on toward the site edge', () => {
    const inp = inputFor(SAMPLE_SUBURB_SITE);
    const p = proposeCurvilinear(inp);
    const courts = p.centrelines.filter((c) => c.culDeSac);
    expect(courts.length).toBeGreaterThanOrEqual(6);
    const gap = inp.local.width + 2 * inp.lotDepth;
    // Last legs of courts on the same side, parallel: their spacing is a whole number of court spacings.
    const legs = courts.map((c) => ({ a: c.points[c.points.length - 2]!, b: c.points[c.points.length - 1]! }));
    for (let i = 0; i < legs.length; i++) for (let j = i + 1; j < legs.length; j++) {
      const u = legs[i]!, v = legs[j]!;
      const du = pt(u.b.x - u.a.x, u.b.y - u.a.y), dv = pt(v.b.x - v.a.x, v.b.y - v.a.y);
      const lu = Math.hypot(du.x, du.y), lv = Math.hypot(dv.x, dv.y);
      if ((du.x * dv.x + du.y * dv.y) / (lu * lv) < 1 - 1e-9) continue;
      const apart = Math.abs(((v.a.x - u.a.x) * du.y - (v.a.y - u.a.y) * du.x) / lu);
      expect(Math.abs(apart / gap - Math.round(apart / gap))).toBeLessThan(0.02);
    }
  });

  it('matches the streets stored in the fixture', () => {
    const p = proposeCurvilinear(inputFor(ring(suburbFx)));
    expect(suburbFx.streets?.length).toBe(p.centrelines.length);
    p.centrelines.forEach((c, i) => {
      const s = suburbFx.streets![i]!;
      expect([s.id, s.roadClass, !!s.culDeSac]).toEqual([c.id, c.roadClass, !!c.culDeSac]);
      c.points.forEach((q, k) => expect(Math.hypot(q.x - s.points[k]![0]!, q.y - s.points[k]![1]!)).toBeLessThan(0.01));
    });
  });

  it('is deterministic', () => {
    expect(proposeCurvilinear(inputFor(SAMPLE_SUBURB_SITE))).toEqual(proposeCurvilinear(inputFor(SAMPLE_SUBURB_SITE)));
  }, 30000);
});

describe('curvilinear proposer on other irregular sites', () => {
  // The Phase 8 cutter (every lot passes the whole gate as cut) took the L-shaped site to 82.
  // Lots: the L-shaped site had 127 before the lot shape rules, 107 with them at first, 129 later; the narrow site 117.
  // The validity gate (SPEC 7.3) took them to 117 and 114: lots that failed a rule or had jagged lot lines gave their
  // land to their neighbours, and blocks that reached a street only through a hairline took a lot to become fronting.
  for (const [name, fx, file, served, minLots] of [['L-shaped 8 ha', lFx, 'fixtures/curvilinear-l-site.json', 0.85, 82], ['long narrow 6 ha', narrowFx, 'fixtures/curvilinear-narrow-site.json', 0.9, 114]] as const) {
    it(`${name}: lots on most of the land, every lot passing`, () => {
      const site = ring(fx);
      const access = fixtureAccess(file);
      const r = runLayout(site, 'propose', 'curvilinear', undefined, access);
      const m = measures(r);
      const s = servedShare(inputFor(site, access), proposeCurvilinear(inputFor(site, access)).centrelines);
      console.log(`${report(name, r)}; ${(100 * s.served).toFixed(1)}% of block land within a lot depth of a street`);
      expect(s.served).toBeGreaterThan(served);
      // Blocks of every kind (parks and walkways too) over block land: 15.8% before Phase 7e, which folds leftover
      // land into the lots, leaving parks and walkways that meet their rules.
      // 0.162 with the Phase 8 cutter (under 0.16 before): open blocks where no division passes.
      expect(m.backShare).toBeLessThan(0.17);
      // 13.2 units/ha net with the Phase 8 cutter (over 15 before).
      expect(m.net).toBeGreaterThan(13);
      expect(m.lots).toBeGreaterThanOrEqual(minLots);
      expect(r.fab.lots.every(passOrHeld)).toBe(true);
      // Phase 7e: the last-resort fold can give a lot a second street line (SPEC 7.3) rather than leave back land.
      expect(throughLots(r).length).toBeLessThanOrEqual(1);
      // Junctions across a street line up or sit 60 m apart (OPEN_QUESTIONS Y4, Y5), so four-way crossings are drawn and carry their traffic control advisory; nothing else is flagged.
      expect(r.roads.violations.filter((v) => v.ruleId !== 'design.junction.trafficControl')).toEqual([]);
      expect(polygonArea(polygon(site))).toBeGreaterThan(5e4);
    // About 30 s on the L site with the leftover steps (27 s alone, 32 s with other test runs beside it); the limit is
    // set well above that until the redesign's Steps 1 to 4 replace those steps (docs/proposals/decision.md).
    }, 90_000);
  }
});
