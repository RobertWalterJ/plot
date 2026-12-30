/**
 * Plan quality on the curvilinear test sites, measured the way a subdivision planner reads a draft plan:
 * how many lots, how many had to be merged, how much land is left as back land (blocks and remnants that are not
 * a deliberate park or walkway), orphan pieces, red remnants over 1 m², and lots far larger than the median for their typology.
 * The bounds hold today's results so a change that makes the plan worse shows up; SPEC.md 7.3 gives the targets.
 * Sites: the 11 measurement sites of test/measurementSites.ts, all synthetic. The style rows propose streets in the
 * grid and cluster layout styles (SPEC 6.1); the others use the default hierarchy.
 */
import { describe, expect, it } from 'vitest';
import { failureCensus, heldFault, reviewFault, lotSizedOpenLand, planMetrics, splittableLots, type Layout } from '../fabricChecks.ts';
import { MEASUREMENT_SITES } from '../measurementSites.ts';
import { validityFaults } from '../../src/generators/lots/validity.ts';
import { placeHouses } from '../../src/principles/houses.ts';
import { intersection, offset, polygonArea, totalArea } from '../../src/geometry/index.ts';
import { faultsOnPlan } from '../../src/app/landAccount.ts';
import { readJson } from '../helpers.ts';

const CENSUS = readJson('fixtures/failure-census.json') as { sites: Record<string, { counts: Record<string, number> }> };
const site = (key: string, regular = false): (() => Layout) => () => MEASUREMENT_SITES.find((x) => x.key === key)!.make({ regular });


/*
 * Bounds after Step 0 of the cutter redesign (December 2026, docs/proposals/decision.md): every bound is today's value,
 * read from the census in fixtures/failure-census.json. Lot-sized street land the cutter cannot divide is now shown
 * red as unresolved, never passed off as a park, so orphans and back land are held at today's counts (target 0), and
 * the census holds each shortfall by cause. Two sites join: a rectangle and a trapezoid, each with one access point.
 * Bounds after Step 0 (December 2026; docs/proposals/step0-review-process.md): read from the census. Land lost to a
 * re-cut is now shown, merges keep the shape rule, and no cut leaves land with no way in unless it joins open space,
 * so red land rose where it had been vanishing or hidden behind lots (rectangle and trapezoid most).
 * Bounds after Phase 9 (December 2026): leftover frontage pieces become lots where a legal lot fits (as drawn, cut square
 * to the street, or sharing the side line with the lot beside), lots with room for two legal lots are split, and a
 * strip takes one typology, or runs of one, so a face keeps few widths. Lot counts on the hand-sketched Sample suburb,
 * the curvilinear sites and the cluster sites recovered; the 10 ha hierarchy and grid rows fell slightly, since lots no
 * longer run past the depth grace and the mix is kept within its target. The open land and splittable lot counts start
 * here; their target is 0.
 * Bounds after the Phase 8 cutter (December 2026). Lot counts dropped from Phase 7e (SPEC 7.3 table): every lot now
 * passes the whole gate as it is cut, with no repair pass, and runs no division passes are left open. On the L site
 * five lots took landlocked corner land (merged 6.1%). On the 10 ha grid four knuckle lots at inside bends are over
 * 1.6 times the median (OPEN_QUESTIONS Y19).
 * Earlier: bounds after Phase 7e (December 2026). Leftover land goes to the lots (SPEC 7.3): what is not a lot is street,
 * a park or walkway block meeting its rules, or a conservation block the cluster style placed. So no orphan, no lot
 * failing a rule, no hairline block, and back land 0 on every row but one: the grid style on the Sample suburb keeps
 * three pieces (a triangle at the west corner and two slivers at the east row ends) that no lot can take within its
 * rules. The gate also reads shape regularity (notched and jagged lots, parts narrower than the width floor, a street
 * contact under the minimum, more corners than the budget); those faults are bounded here at today's counts until the
 * run re-cut clears them. Merged is counted two ways: the current counting (a fold of under
 * FOLD_MERGE_SHARE of a lot's area does not mark it merged) and the counting before Phase 7c (any fold over a sliver
 * marks it), which now counts every lot that took leftover land. SPEC 7.3 has the table.
 */
/*
 * Bounds after the group pass went on by default (December 2026, decision.md Step 1): a lone semi-detached lot or a
 * short townhouse row becomes detached or joins a lot beside it, so a few lots fewer and a few more merged on the
 * Sample suburb, curv and L; a lot neither fix repairs is held for the person's action (maxHeld) and shown red.
 *
 * Bounds after leftover street land joins the lot beside it for review, and wedge blocks take through lots (2026-12-22):
 * most came down (red, orphans, open and splittable lots). Two went up. The Sample suburb grid has 14 oversized lots, not
 * 12: through lots at the wide end of a wedge block. The 10 ha cluster has 2 merged lots of 80, not none, since its courts
 * were rounded.
 *
 * Bounds after junctions line up or sit 60 m apart, and no street is drawn twice (2026-12-22), every row read again:
 * the streets moved, so the counts moved both ways. Better: the curvilinear site has no red land, no back land and no lot
 * sized open land (2 red before); the Sample suburb grid has no lot for review; the trapezoid has 2 red pieces, not 3.
 * Worse: fewer lots on the Sample suburb (145 to 136, its courts now cross in line), the L (107 to 102, 3 red pieces, not
 * 1) and the trapezoid (93 to 86). Two layout faults are named in `known`: 11 through lots on wedge blocks of the Sample
 * suburb grid, 5.8% against 5% (OPEN_QUESTIONS Y22), and two trapezoid lots with 4 and 5 lots behind them, over 3. Both
 * are for the court and lot line work.
 *
 * Bounds after the main streets are designed from the access points (2026-12-22), the five hierarchy rows read again:
 * 541 lots to 651, and 8 red pieces to 6. Better: the rectangle (73 to 121 lots, no red), the 10 ha site (137 to 164, no
 * red), the trapezoid (86 to 107, 1 red). Worse: the curvilinear site has 3 red pieces where its crescents leave corners
 * wider than one row (none before, with 20 fewer lots) and 20 oversized lots, not none; the L has 96 lots, not 102, since
 * no two junctions now stand a few metres apart. The trapezoid has 15 through lots on a block one deep lot wide, over 5%
 * (`known`). The corners and through lots are for the court and lot line work.
 *
 * Bounds after T junctions come before crossings (OPEN_QUESTIONS Y26) and walkways link court ends (2026-12-22): 1,437
 * lots to 1,469. Better: the Sample suburb (136 to 142 lots, no red, none held) and the 10 ha site (164 to 188). Worse:
 * the L has a third red piece (5.8% back land, not 3.9%), the curvilinear site 5.2%, not 4.2%, and one more lot held, and
 * the rectangle merges 7.5% of its lots, not 1.7%, with one lot fewer. All are land round courts, for the court work.
 *
 * Bounds after turning circles follow DIPS-5 and a block with bad land is divided other ways too (2026-12-22): 1,469 lots
 * to 1,478. Better: the L (97 to 103 lots), the 10 ha cluster (80 to 85), the Sample suburb (142 to 144, no orphan) and
 * back land on the curvilinear site. Worse: the Sample suburb cluster (86 to 82 lots, two red pieces beside turning
 * circles, none before), and one more lot held on three sites. Those two are for the shared rear line work.
 *
 * Bounds after shared rear lines (2026-12-22): 1,478 lots to 1,480, red pieces 9 to 2. Better: the Sample suburb cluster
 * (83 lots, no red), the trapezoid (no red, no orphan), the L (104 lots, 3 red to none, one piece of 664 m² with no way in)
 * and the curvilinear site (3 red to 2). Worse: the L has 7 oversized lots, not 4, since its lots now run back to the
 * boundary. The two left on the curvilinear site are corners farther from the loop street than the deepest lot, for the
 * street layout.
 *
 * Bounds after loop streets follow slanted edges and court spacing is shared round a crossing (2026-12-22): 1,480 lots to
 * 1,498. Better: the curvilinear site (164 to 186 lots, back land 4.1% to 1.2%, 2 red to 1, none held) and the L (no red
 * or landlocked piece). Worse: the L has 100 lots, not 104, since its last two courts moved out to serve its corner.
 * The one red piece on the curvilinear site is a wedge on the loop, two typical lots in size.
 *
 * Bounds after townhouse rows keep to straight streets and detached houses go round turning circles (2026-12-23, OPEN_QUESTIONS
 * Y38): 1,515 lots to 1,518, no more red land. Better: the Sample suburb cluster (83 to 90 lots) and hierarchy (144 to 146).
 * Worse: the 10 ha cluster has 80 lots, not 85, since six townhouses stood round one of its circles; the L has 103, not 106;
 * the trapezoid merges 10%, not 6.6%, with one more lot; and the Sample suburb grid marks one lot for review.
 * Bounds after two rows on blocks a street curls round, and houses at the front street of through lots (2026-12-23): the
 * trapezoid goes from 108 lots to 120 with no through lots, and has three more large lots; the Sample suburb grid goes from 190
 * to 189, since a wedge at a block tip no longer passes with its house at the far street. That tip, about 500 m2, is landscape.
 * Then houses only where a driveway reaches the street, and no semi-detached pair on a corner that stops one (2026-12-23): no count moved up.
 *
 * Bounds after rear lines run down the middle of a block (2026-12-24, SPEC 7.3): no more red land, and every lot
 * but two has room for a house. Rows back to back are now about as deep as each other. Worse: the Sample suburb
 * cluster has 89 lots, not 90, and joins 8 to land beside them, not 4, so that none is held for the person; the 10 ha cluster joins 2 lots to land beside them and
 * marks 3 for review, not 1; and the 10 ha hierarchy holds one lone semi. More lots are over 1.6 times the median, since the median itself fell.
 *
 * Bounds after street classes follow traffic (2026-12-25, SPEC 6.1): the main street keeps its width to the way in, where it
 * used to narrow just before it. The 10 ha grid gives two lots to that, 180 and not 182. The Sample suburb grid keeps 189 and
 * has no lot left for review. The rectangle goes from 120 lots to 131; more are over 1.6 times the median, which fell, though the largest is smaller.
 *
 * Bounds after streets follow one lot depth and curve with the long side of the site (2026-12-26, SPEC 6.3), and street lines
 * keep no hairs along curves: the Sample suburb grid goes from 189 lots to 206, none of them through lots, and the L from 103 to 107. Worse: the 10 ha grid
 * has 175, not 180; the Sample suburb cluster holds one lot for the person, not none; the trapezoid merges 11%, not 7.5%, and
 * holds one lot. These are varied rows, which only projects saved before regular rows use.
 */
/**
 * Semi-detached halves that still stand apart, by site: none may be added. Target none. The design review lists each one.
 * Pairs were made whole on 2026-12-26, and the grid streets were squared to the streets they meet. The grid on the Sample
 * suburb lost lots to that (214 to 201 with regular rows, 206 to 197 with varied): it has one street fewer, and no street
 * runs into the edge street at a slant. The L-shaped site gained three lots with regular rows and lost one with varied.
 * Three more listed here stood together once sites were read from their own end (2026-12-30): one each on the trapezoid, both ways, and on the grid.
 */
const ALONE: Record<string, string[]> = { 'suburb regular': ['L30', 'L31'], suburb: ['L86', 'L87'], c10: ['L51'] };
const sites: { key: string; minLots: number; maxMerged: number; maxMergedOld: number; maxBackLand: number; maxRed: number; maxOversized: number; maxIrregular: number; maxOpenLotSized: number; maxSplittable: number; maxOrphans: number; maxHeld: number; maxReview: number; maxRun?: number; maxCorner?: number; known?: string[] }[] = [
  { key: 'suburb', minLots: 146, maxMerged: 0.0206, maxMergedOld: 0.0206, maxBackLand: 0.0, maxRed: 0, maxOversized: 1, maxIrregular: 0, maxOpenLotSized: 0, maxSplittable: 0, maxOrphans: 0, maxHeld: 1, maxReview: 1 },
  // Loop legs run to corners one lot deep from the edge (principles/corners.ts): no land is left red and there are 11 more lots,
  // for three more large ones and two joined lots marked for review.
  { key: 'curv', minLots: 197, maxMerged: 0.0052, maxMergedOld: 0.0052, maxBackLand: 0.0, maxRed: 0, maxOversized: 14, maxIrregular: 0, maxOpenLotSized: 0, maxSplittable: 0, maxOrphans: 0, maxHeld: 0, maxReview: 2 },
  // The same: six more lots and none merged. To fix: a 1,273 m2 wedge at the bend stays a park, though lots could share it, and a lone semi is held.
  { key: 'L', minLots: 106, maxMerged: 0.0, maxMergedOld: 0.0, maxBackLand: 0.0, maxRed: 0, maxOversized: 2, maxIrregular: 0, maxOpenLotSized: 1, maxSplittable: 0, maxOrphans: 0, maxHeld: 1, maxReview: 6 },
  { key: 'narrow', minLots: 115, maxMerged: 0.0, maxMergedOld: 0.0, maxBackLand: 0.0, maxRed: 0, maxOversized: 0, maxIrregular: 0, maxOpenLotSized: 0, maxSplittable: 0, maxOrphans: 0, maxHeld: 0, maxReview: 0 },
  { key: 'h10', minLots: 189, maxMerged: 0.0160, maxMergedOld: 0.0160, maxBackLand: 0.0, maxRed: 0, maxOversized: 25, maxIrregular: 0, maxOpenLotSized: 0, maxSplittable: 0, maxOrphans: 0, maxHeld: 1, maxReview: 0 },
  { key: 'g10', minLots: 175, maxMerged: 0.0, maxMergedOld: 0.0, maxBackLand: 0.0, maxRed: 0, maxOversized: 12, maxIrregular: 0, maxOpenLotSized: 0, maxSplittable: 0, maxOrphans: 0, maxHeld: 0, maxReview: 0 },
  { key: 'c10', minLots: 80, maxMerged: 0.0250, maxMergedOld: 0.0250, maxBackLand: 0.0, maxRed: 0, maxOversized: 0, maxIrregular: 0, maxOpenLotSized: 0, maxSplittable: 0, maxOrphans: 0, maxHeld: 2, maxReview: 3 },
  { key: 'gS', minLots: 197, maxMerged: 0.0106, maxMergedOld: 0.0106, maxBackLand: 0.0064, maxRed: 1, maxOversized: 18, maxIrregular: 0, maxOpenLotSized: 1, maxSplittable: 0, maxOrphans: 1, maxCorner: 1, maxHeld: 2, maxReview: 2, known: ['skewed-side'] },
  { key: 'cS', minLots: 88, maxMerged: 0.0900, maxMergedOld: 0.0900, maxBackLand: 0.0, maxRed: 0, maxOversized: 1, maxIrregular: 0, maxOpenLotSized: 1, maxSplittable: 0, maxOrphans: 0, maxHeld: 1, maxReview: 3, maxRun: 1 },
  { key: 'rect', minLots: 131, maxMerged: 0.0750, maxMergedOld: 0.0750, maxBackLand: 0.0, maxRed: 0, maxOversized: 12, maxIrregular: 0, maxOpenLotSized: 0, maxSplittable: 0, maxOrphans: 0, maxHeld: 0, maxReview: 3 },
  { key: 'trap', minLots: 121, maxMerged: 0.1075, maxMergedOld: 0.1075, maxBackLand: 0.0, maxRed: 0, maxOversized: 16, maxIrregular: 0, maxOpenLotSized: 0, maxSplittable: 0, maxOrphans: 0, maxHeld: 1, maxReview: 8, known: [] },
];

/**
 * The same with regular rows (SPEC 7.3), the setting for new projects (2026-12-26): 1549 lots, where varied rows have
 * 1555. Better: the Sample suburb grid (206 to 214 lots) and the rectangle (131 to
 * 135). Worse: the Sample suburb (146 to 137), the trapezoid (121 to 114) and the cluster sites. Their block faces are
 * short, so a run of one kind takes a whole face and the mix leans to detached houses. More lots are over 1.6 times the
 * median, since end lots take the width left over. The grid's red piece is 243 m2 at the point of a wedge block. Two of its lots share a line
 * 32 degrees off square, where two rows meet at a rounded block corner. (Those two no longer occur, 2026-12-30.)
 */
const regularSites: typeof sites = [
  { key: 'suburb', minLots: 137, maxMerged: 0.0219, maxMergedOld: 0.0219, maxBackLand: 0, maxRed: 0, maxOversized: 1, maxIrregular: 0, maxOpenLotSized: 0, maxSplittable: 0, maxOrphans: 0, maxHeld: 0, maxReview: 2 },
  { key: 'curv', minLots: 195, maxMerged: 0.0206, maxMergedOld: 0.0206, maxBackLand: 0, maxRed: 0, maxOversized: 10, maxIrregular: 0, maxOpenLotSized: 0, maxSplittable: 0, maxOrphans: 0, maxHeld: 0, maxReview: 0 },
  { key: 'L', minLots: 105, maxMerged: 0.0099, maxMergedOld: 0.0099, maxBackLand: 0, maxRed: 0, maxOversized: 5, maxIrregular: 0, maxOpenLotSized: 0, maxSplittable: 0, maxOrphans: 0, maxHeld: 0, maxReview: 8 },
  { key: 'narrow', minLots: 115, maxMerged: 0, maxMergedOld: 0, maxBackLand: 0, maxRed: 0, maxOversized: 0, maxIrregular: 0, maxOpenLotSized: 0, maxSplittable: 0, maxOrphans: 0, maxHeld: 0, maxReview: 0 },
  { key: 'h10', minLots: 190, maxMerged: 0.0369, maxMergedOld: 0.0369, maxBackLand: 0, maxRed: 0, maxOversized: 21, maxIrregular: 0, maxOpenLotSized: 0, maxSplittable: 0, maxOrphans: 0, maxHeld: 0, maxReview: 0 },
  { key: 'g10', minLots: 181, maxMerged: 0, maxMergedOld: 0, maxBackLand: 0, maxRed: 0, maxOversized: 15, maxIrregular: 0, maxOpenLotSized: 0, maxSplittable: 0, maxOrphans: 0, maxHeld: 0, maxReview: 0 },
  { key: 'c10', minLots: 79, maxMerged: 0.0254, maxMergedOld: 0.0254, maxBackLand: 0, maxRed: 0, maxOversized: 1, maxIrregular: 0, maxOpenLotSized: 0, maxSplittable: 0, maxOrphans: 0, maxHeld: 0, maxReview: 1 },
  { key: 'gS', minLots: 201, maxMerged: 0.0150, maxMergedOld: 0.0150, maxBackLand: 0, maxRed: 0, maxOversized: 22, maxIrregular: 0, maxOpenLotSized: 1, maxSplittable: 0, maxOrphans: 0, maxHeld: 0, maxReview: 3 },
  { key: 'cS', minLots: 87, maxMerged: 0.023, maxMergedOld: 0.023, maxBackLand: 0, maxRed: 0, maxOversized: 2, maxIrregular: 0, maxOpenLotSized: 0, maxSplittable: 0, maxOrphans: 0, maxHeld: 0, maxReview: 2 },
  { key: 'rect', minLots: 135, maxMerged: 0.0297, maxMergedOld: 0.0297, maxBackLand: 0, maxRed: 0, maxOversized: 26, maxIrregular: 0, maxOpenLotSized: 0, maxSplittable: 0, maxOrphans: 0, maxHeld: 0, maxReview: 2 },
  { key: 'trap', minLots: 114, maxMerged: 0.0702, maxMergedOld: 0.0702, maxBackLand: 0, maxRed: 0, maxOversized: 10, maxIrregular: 0, maxOpenLotSized: 0, maxSplittable: 0, maxOrphans: 0, maxHeld: 0, maxReview: 7 },
];

type Bounds = (typeof sites)[number] & { alone?: string[]; apart?: string[]; census?: Record<string, number> };
/**
 * Not met since sites are read from their own end and not from how they are drawn (2026-12-30, SPEC 26.15, roadmap C42). The
 * bounds above were read off these sites as they happen to be drawn. Turned or mirrored on the sheet, the same sites broke 63 to
 * 90 of these 440 checks; now they break the 47 below however they are drawn. The bounds above are kept as they were, and are
 * still what to reach. Each one not met is marked so, and the mark has to go once it is met. What is reached now is held here.
 */
const NOW: Record<string, Partial<Bounds>> = {
  narrow: { minLots: 114 },
  cS: { minLots: 83, maxOrphans: 2, maxIrregular: 3, maxBackLand: 0.0162, maxRed: 2, maxOpenLotSized: 2, census: { depth: 1 } },
  'cS regular': { minLots: 83, maxMerged: 0.0844, maxMergedOld: 0.0844, maxOrphans: 1, maxIrregular: 4, maxBackLand: 0.00033, census: { landlocked: 1 } },
  curv: { minLots: 196, apart: ['L146'], alone: ['L167'], maxIrregular: 1 },
  'curv regular': { alone: ['L173', 'L174'], maxOrphans: 1, maxReview: 3, maxBackLand: 0.0094, maxRed: 1, maxOpenLotSized: 1, census: { other: 1 } },
  'c10 regular': { minLots: 77 },
  gS: { minLots: 194, known: ['no-label'], maxReview: 3 },
  trap: { maxOrphans: 2, maxBackLand: 0.0031, maxRed: 1, maxOpenLotSized: 1, census: { depth: 1, landlocked: 1 } },
  'gS regular': { minLots: 200, maxOrphans: 1, maxBackLand: 0.0024, maxRed: 1 },
  'trap regular': { maxOversized: 19 },
  L: { maxMerged: 0.009, maxMergedOld: 0.009, maxIrregular: 2, maxReview: 10, maxOversized: 4 },
  'L regular': { maxMerged: 0.0187, maxMergedOld: 0.0187 },
};

// PLOT_SITES=cS,gS runs only those sites, so the file can be split over several processes. Unset, every site runs.
const only = process.env.PLOT_SITES?.split(',');

describe('plan metrics on the curvilinear test sites', () => {
  for (const [s, regular] of [...sites.map((x) => [x, false] as const), ...regularSites.map((x) => [x, true] as const)].filter(([x]) => !only || only.includes(x.key))) {
    describe(`${MEASUREMENT_SITES.find((x) => x.key === s.key)!.name}, ${regular ? 'regular' : 'varied'} rows`, () => {
      const r = site(s.key, regular)();
      const m = planMetrics(r), id = regular ? `${s.key} regular` : s.key, now = NOW[id] ?? {}, first: Bounds = { ...s, alone: ALONE[id] ?? [] };
      const held = (name: string, bound: keyof Bounds, test: (b: Bounds) => void) => {
        if (!(bound in now)) return it(name, () => test(first));
        it(`${name}: what is reached now`, () => test({ ...first, ...now }));
        it.fails(`${name}: the bound to reach, not met now (C42)`, () => test(first));
      };
      held('keeps its lot count', 'minLots', (b) => expect(m.lots).toBeGreaterThanOrEqual(b.minLots));
      // A strip under a metre wide holding two parts together has almost no area, so no measure by area finds it.
      it('counts every part of the site once, and only once (SPEC 26.14)', () => { const f = faultsOnPlan(r.doc, r.roads, r.fab); expect(f.faults).toEqual([]); expect(f.thin).toEqual({ count: 0, area: 0 }); });
      held('keeps every lot one piece of land', 'apart', (b) => expect(r.fab.lots.filter((l) => offset([l.polygon], -0.5).length !== 1).map((l) => l.id)).toEqual(b.apart ?? []));
      it('stands every townhouse row on parallel shared walls (OPEN_QUESTIONS Y38)', () => {
        const apart = new Set(placeHouses(r.fab.lots).apart);
        expect(r.fab.lots.filter((l) => l.kind === 'townhouse' && apart.has(l.id)).map((l) => l.id)).toEqual([]);
      });
      held('stands the two halves of every semi-detached house on their shared wall, facing the same way (SPEC 7.6)', 'alone', (b) => {
        const semis = r.fab.lots.filter((l) => l.kind === 'semi-detached' && l.status !== 'action'), by = new Map(placeHouses(r.fab.lots).houses.map((h) => [h.lot, h]));
        const alone = semis.filter((l) => { const h = by.get(l.id); return h && !semis.some((o) => { const g = by.get(o.id); return o !== l && g && g.model === h.model && h.facing.x * g.facing.x + h.facing.y * g.facing.y > 0.999 && totalArea(intersection(offset([h.footprint], 0.1), offset([g.footprint], 0.1))) > 0.2 * 0.7 * Math.min(h.depth, g.depth); }); });
        expect(alone.map((l) => l.id)).toEqual(b.alone);
      });
      it('runs every driveway to a street, clear of the lots beside it', () => {
        const street = offset(r.roads.row, 0.3);
        for (const h of placeHouses(r.fab.lots).houses.filter((x) => x.driveway)) {
          const lot = r.fab.lots.find((l) => l.id === h.lot)!;
          expect(totalArea(intersection([h.driveway!], street)), h.lot).toBeGreaterThan(0.3);
          expect(polygonArea(h.driveway!) - totalArea(intersection([h.driveway!], [lot.polygon])), h.lot).toBeLessThan(0.05);
        }
      });
      held('merges few lots', 'maxMerged', (b) => expect(m.mergedShare).toBeLessThanOrEqual(b.maxMerged));
      held('merges few lots, counted as before Phase 7c', 'maxMergedOld', (b) => expect(m.mergedOldShare).toBeLessThanOrEqual(b.maxMergedOld));
      // Target 0 (SPEC 7.3). Failures are shown red, never passed off as parks, so today's orphans are held here.
      held('leaves no more orphan pieces than the census (SPEC 7.3; target 0)', 'maxOrphans', (b) => expect(m.orphans).toBeLessThanOrEqual(b.maxOrphans));
      const faults = validityFaults({ lots: r.fab.lots, remnants: r.fab.remnants, row: r.roads.row, futureConnections: r.doc.accessPoints.filter((a) => a.movement === 'future-connection').map((a) => a.at), relief: false });
      const irregular = (k: string) => ['notched', 'jagged', 'narrow', 'pinched-frontage', 'vertices', 'no-envelope', 'sharp-angle', 'hull', 'topology'].includes(k);
      held('passes the validity gate on every lot rule (SPEC 7.3; leftover pieces are held by the census)', 'known', (b) => expect(faults.filter((f) => !irregular(f.kind) && !['unresolved', 'orphan', 'back-land'].includes(f.kind) && !heldFault(r.fab.lots, f) && !reviewFault(f)).map((f) => f.kind)).toEqual(b.known ?? []));
      held('holds few lots for the person\'s action (target 0)', 'maxHeld', (b) => expect(r.fab.lots.filter((l) => l.status === 'action').length).toBeLessThanOrEqual(b.maxHeld));
      held('holds shape faults (notches, bends, width, corners, envelope, angles, hull, topology) to today\'s count (SPEC 7.3)', 'maxIrregular', (b) => expect(faults.filter((f) => irregular(f.kind) && !reviewFault(f)).length).toBeLessThanOrEqual(b.maxIrregular));
      // Leftover street land joins the lot beside it, which is marked for review (maintainer decision 2026-12-22): such
      // lots keep every by-law rule and are listed for the person, bounded here at today's counts.
      held('marks few lots for review', 'maxReview', (b) => expect(m.review).toBeLessThanOrEqual(b.maxReview));
      it('holds every lot marked for review to the by-law frontage and area, measured on its final outline', () => {
        for (const l of r.fab.lots.filter((x) => x.review)) {
          expect(l.area).toBeCloseTo(polygonArea(l.polygon), 6);
          expect(l.area).toBeGreaterThanOrEqual(l.requirements.area!.value - 1e-6);
          expect(l.frontage).toBeGreaterThanOrEqual(l.requirements.frontage!.value - 1e-6);
          expect(l.violations.filter((v) => !v.ruleId.startsWith('lot.shape.') && v.ruleId !== 'lot.group.units')).toEqual([]);
        }
      });
      held('leaves little back land', 'maxBackLand', (b) => expect(m.backLandShare).toBeLessThanOrEqual(b.maxBackLand));
      held('leaves few red remnants over 1 m²', 'maxRed', (b) => expect(m.redRemnants).toBeLessThanOrEqual(b.maxRed));
      held('has few lots over 1.6 times the median for their typology, bulb pie lots aside', 'maxOversized', (b) => expect(m.oversized.length, m.oversized.join(',')).toBeLessThanOrEqual(b.maxOversized));
      // Target 0 for both (SPEC 7.3): bounded at today's counts until the cutter can make every such piece a lot.
      held('leaves little open land with the frontage and area of a lot (conservation land aside)', 'maxOpenLotSized', (b) => expect(lotSizedOpenLand(r).length).toBeLessThanOrEqual(b.maxOpenLotSized));
      it('leaves few lots with room for two legal lots (corner, knuckle and pocket lots within 2.5 times the median aside)', () => { const big = splittableLots(r); expect(big.length, big.join(',')).toBeLessThanOrEqual(s.maxSplittable); });
      // Step 0 of the cutter redesign (docs/proposals/decision.md): every shortfall classed by cause and held at the
      // census in fixtures/failure-census.json (npm run census), cause by cause, so a change that adds one shows up.
      held('adds no failure of any cause to the census (docs/proposals/decision.md, Step 0)', 'census', (b) => {
        const pinned = CENSUS.sites[s.key]?.counts ?? {};
        const now: Record<string, number> = {};
        for (const e of failureCensus(r)) now[e.cause] = (now[e.cause] ?? 0) + 1;
        for (const [cause, n] of Object.entries(now)) expect(n, `${cause}: ${JSON.stringify(failureCensus(r).filter((e) => e.cause === cause))}`).toBeLessThanOrEqual(Math.max(pinned[cause] ?? 0, b.census?.[cause] ?? 0, cause === 'run' ? b.maxRun ?? 0 : cause === 'corner' ? b.maxCorner ?? 0 : 0));
      });
    });
  }

  // About 11 s with two test workers: lots are generated in the test, and the leftover steps are slow until the
  // redesign's Steps 1 to 4 replace them (docs/proposals/decision.md).
  it('says what usable leftover land could be, and gives it no use', () => {
    // The Sample suburb: a corner its rows do not reach is open to a street. (The curvilinear site's are now red or lots.)
    // It was made a park until 2026-12-28. No programme asked for one, so it is land the person has still to decide on.
    const own = site('suburb')().fab.remnants.filter((x) => x.could);
    expect(own.length).toBeGreaterThan(0);
    for (const x of own) expect(x.use).toBeUndefined();
  }, 90_000);
});
