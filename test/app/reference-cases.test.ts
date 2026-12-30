/**
 * Reference cases: a few layouts Plot has done well, held to ranges so that later work does not lose them without
 * anyone noticing (SPEC 6.3). Not a benchmark: each case is one site through the same steps the app takes, read on
 * several measures at once. A newer layout that is better may look different; it has to stay inside the ranges, and a
 * range is changed only with the reason written beside it. Every site is invented.
 *
 * Measures: lots, land left unresolved, lots at one depth (share within a tenth of the usual depth, depth being area
 * over frontage), streets that meet badly (SPEC 6.4, at the widths of the classes given), street length, lots that
 * front a street, and the time taken. Time limits are loose: they catch a layout that has become impractical, not a
 * slow machine.
 *
 * History: on 2026-12-27 the large grid was found to have gone from 1,040 lots (2026-12-26, with 16 bad meetings by
 * today's rule) to 854 with none, because putting street ends right reshaped whole streets. Ends now bend on their own
 * last stretch: 996 lots and one 2 m overlap where a street is widened by its class after it is placed. The large curvilinear layout had gained a street into far land that left more
 * land unused; that street now has to score better than the layout without it.
 * On 2026-12-28 curvilinear streets came to be laid out two ways (SPEC 6.22). The case for the main street keeps its
 * ranges and now asks for that way by name. The other case takes the better of the two, which here is from the edges:
 * 1,066 lots against 737, for 2.1 km more street.
 * The same day a development block came to take part of a street block, at the size asked for (SPEC 6.10). On the bent
 * site mixed use went from 0.59 ha to the 0.50 ha asked, with a row of lots behind it. More land is in lots (13.76 ha
 * against 13.67) and none is unresolved, but the mix fell to more detached lots: 311 against 326, and 77.8% at one depth
 * against at least 78%. The ranges for those two were lowered for that reason, and land in lots is now held as well.
 * On 2026-12-30 a site came to be planned in a frame of its own, so that one drawn another way gives the same plan (SPEC
 * 26.15). These ranges had been read from one drawing of each site. Turned by quarters, the plans before that day gave 201,
 * 197, 171 and 193 lots on the Sample suburb, and 0 to 918 m2 unresolved on the bent site. The one plan each site has now
 * falls short of three ranges. They are not lowered: each stands as it was, marked as not met (`short`), and fails here once it
 * is met again. Beside it, what is reached now is held, so that no more is lost (roadmap, C42).
 */
import { describe, expect, it } from 'vitest';
import { lineLength, polygonArea, pt, type Pt } from '../../src/geometry/index.ts';
import { filletPolyline } from '../../src/geometry/alignment.ts';
import { defaultPresetIds } from '../../src/app/docmodel.ts';
import { junctionAngle, rowWidth } from '../../src/app/pattern.ts';
import { loadCombined } from '../../src/app/rulesets.ts';
import { SAMPLE_SUBURB_ACCESS, SAMPLE_SUBURB_SITE } from '../../src/app/sample.ts';
import { badMeetings } from '../../src/principles/streetMeetings.ts';
import { layoutStreets, runLayout } from '../fabricChecks.ts';
import { fixtureAccess, readJson } from '../helpers.ts';

const ring = (f: string): Pt[] => (readJson(f) as { site: number[][] }).site.map(([x, y]) => pt(x!, y!));
const way = (id: string, x: number, y: number) => ({ id, at: pt(x, y), externalClass: 'major-local', movement: 'full' }) as never;
/** An invented five-sided site of about 20 ha whose long sides bend. */
const BENT = [pt(0, 0), pt(300, -40), pt(620, 60), pt(600, 360), pt(20, 330)], BENT_ACCESS = [way('a', 10, 165), way('b', 610, 210)];

type Style = 'grid' | 'hierarchy';
interface Case { name: string; site: Pt[]; access: readonly unknown[]; style: Style; /** Streets only: the lots of this one take minutes. */ streetsOnly?: boolean; seconds: number; minLots?: number; /** Land in lots (ha). */ minLotLand?: number; maxUnresolved?: number; minOneDepth?: number; maxBad: number; street: [number, number]; /** Where curvilinear streets are laid out from (SPEC 6.22). */ lead?: 'edges' | 'main'; maxEnds?: number }

/** A range not met now, and what is held meanwhile. */
type Short = Partial<Pick<Case, 'maxUnresolved' | 'minOneDepth'>>;
const CASES: (Case & { short?: Short })[] = [
  { name: 'large site, grid', site: ring('fixtures/large-site.json'), access: fixtureAccess('fixtures/large-site.json'), style: 'grid', seconds: 300, minLots: 950, maxUnresolved: 2000, minOneDepth: 0.74, maxBad: 1, street: [9400, 10600] },
  { name: 'Sample suburb, grid', site: [...SAMPLE_SUBURB_SITE], access: SAMPLE_SUBURB_ACCESS, style: 'grid', seconds: 120, minLots: 200, maxUnresolved: 100, minOneDepth: 0.62, maxBad: 2, street: [1650, 1800], short: { maxUnresolved: 265 } },
  { name: 'bent site, grid', site: BENT, access: BENT_ACCESS, style: 'grid', seconds: 120, minLots: 305, minLotLand: 13.5, maxUnresolved: 200, minOneDepth: 0.77, maxBad: 0, street: [3200, 3550], short: { maxUnresolved: 1940, minOneDepth: 0.75 } },
  { name: 'large site, curvilinear', site: ring('fixtures/large-site.json'), access: fixtureAccess('fixtures/large-site.json'), style: 'hierarchy', lead: 'main', streetsOnly: true, seconds: 300, maxBad: 0, street: [7400, 8200], maxEnds: 12 },
  { name: 'large site, curvilinear from the edges', site: ring('fixtures/large-site.json'), access: fixtureAccess('fixtures/large-site.json'), style: 'hierarchy', streetsOnly: true, seconds: 300, maxBad: 0, street: [9200, 10200], maxEnds: 0 },
];

const only = process.env.PLOT_REFERENCE?.split(',');

describe('reference cases', () => {
  for (const c of CASES) if (!only || only.some((k) => c.name.includes(k))) describe(c.name, () => {
    const t0 = Date.now();
    const laid = c.streetsOnly ? { ...layoutStreets(c.site, 'propose', 'curvilinear', c.style, c.access as never, { lead: c.lead }), fab: null } : runLayout(c.site, 'propose', 'curvilinear', c.style, c.access as never);
    const seconds = (Date.now() - t0) / 1000, { doc, fab } = laid, rules = loadCombined(defaultPresetIds(doc));
    const length = doc.streets.reduce((s, x) => s + lineLength(filletPolyline([...x.points], x.corner ?? 0)), 0);
    const bad = badMeetings(doc.streets.map((s) => ({ id: s.id, points: s.points, shape: filletPolyline([...s.points], s.corner ?? 0), width: rowWidth(rules, s.roadClass)! })), junctionAngle(rules));
    /** Held to its range or, where that is not met now, to what is reached, with the range itself expected to fail. */
    const held = (name: string, key: keyof Short, test: (limit: number) => void) => { const now = c.short?.[key]; it(name, () => test(now ?? c[key]!)); if (now !== undefined) it.fails(`${name}: the range of old, not met now (C42)`, () => test(c[key]!)); };
    it('meets its streets well', () => expect(bad.map((m) => `${m.kind} at ${Math.round(m.at.x)},${Math.round(m.at.y)}`).length).toBeLessThanOrEqual(c.maxBad));
    it('keeps its length of street', () => { expect(length).toBeGreaterThanOrEqual(c.street[0]); expect(length).toBeLessThanOrEqual(c.street[1]); });
    it('takes a practical time', () => expect(seconds).toBeLessThan(c.seconds));
    if (c.maxEnds !== undefined) it('has no more cul-de-sacs', () => expect(doc.streets.filter((s) => s.culDeSac).length).toBeLessThanOrEqual(c.maxEnds!));
    if (!fab) return;
    const depths = fab.lots.filter((l) => l.frontage > 0).map((l) => l.area / l.frontage).sort((a, b) => a - b), usual = depths[depths.length >> 1]!;
    it('keeps its lots', () => expect(fab.lots.length).toBeGreaterThanOrEqual(c.minLots!));
    if (c.minLotLand) it('keeps its land in lots', () => expect(fab.lots.reduce((s, l) => s + polygonArea(l.polygon), 0) / 10_000).toBeGreaterThanOrEqual(c.minLotLand!));
    held('leaves little land unresolved', 'maxUnresolved', (most) => expect(fab.remnants.filter((r) => !r.use).reduce((s, r) => s + polygonArea(r.polygon), 0)).toBeLessThanOrEqual(most));
    held('keeps most lots at one depth', 'minOneDepth', (least) => expect(depths.filter((d) => Math.abs(d - usual) <= 0.1 * usual).length / fab.lots.length).toBeGreaterThanOrEqual(least));
    it('fronts every lot on a street', () => expect(fab.lots.filter((l) => !(l.frontage > 0)).map((l) => l.id)).toEqual([]));
  });
});
