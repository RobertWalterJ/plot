/**
 * Invented sites laid out in every form of forms.ts (SPEC 26.15), and what their plans are compared by. Six are from the
 * review of 2026-12-30. The next three have a street, a slant or fixed blocks that single out one side, and the last two have more on them.
 */
import { polygonArea, polygon, totalArea, type Polygon, type Pt } from '../src/geometry/index.ts';
import { applyPattern, curvedStreets } from '../src/app/pattern.ts';
import { findPattern } from '../src/principles/presets.ts';
import { loadCombined, roadClasses } from '../src/app/rulesets.ts';
import { defaultPresetIds, freshDoc, makeRoot, type Doc } from '../src/app/docmodel.ts';
import { computeFabric, computeRoads, roadsAsked, type FabricResult } from '../src/app/subdivide.ts';
import { faultsOnPlan } from '../src/app/landAccount.ts';
import { measuresOf } from '../src/app/measures.ts';
import { evaluatePlan, withoutUse } from '../src/app/planEvaluation.ts';
import type { RoadResult } from '../src/generators/roads/index.ts';
import { fabricRequest } from './fabricChecks.ts';
import { inForm, lotsShared, moved, shared, type Form } from './forms.ts';

const P = (a: number[][]): Pt[] => a.map(([x, y]) => ({ x: x!, y: y! })), box = (x0: number, y0: number, x1: number, y1: number) => P([[x0, y0], [x1, y0], [x1, y1], [x0, y1]]);
type Style = Doc['principles']['layout']['style'];
export function siteOf(ring: number[][], at: number[] | null, style: Style = 'hierarchy', more: Partial<Doc> = {}): Doc {
  const boundary = P(ring), d: Doc = { ...freshDoc(), mode: 'subdivision', boundary, engineeringId: 'toronto-dips/local-streets', streets: [], zones: makeRoot(boundary, 'subdivision'), accessPoints: at ? [{ id: 'a0', at: { x: at[0]!, y: at[1]! }, externalClass: 'major-local', movement: 'full' }] : [] };
  const p = { ...d, ...applyPattern(d, findPattern('curvilinear')!) }; return { ...p, principles: { ...p.principles, layout: { ...p.principles.layout, style } }, ...more };
}
const SIX = [[0, 0], [330, 20], [360, 210], [250, 300], [60, 280], [-20, 140]], L = [[0, 0], [420, 0], [420, 180], [220, 180], [220, 360], [0, 360]];
export const FORM_SITES: Record<string, Doc> = {
  six: siteOf(SIX, [165, 10]), ell: siteOf(L, [140, 0]), four: siteOf([[0, 0], [310, 0], [290, 250], [-10, 260]], [120, 0]), sixCluster: siteOf(SIX, [165, 10], 'cluster'), sixGrid: siteOf(SIX, [165, 10], 'grid'),
  big: siteOf([[0, 0], [640, 30], [700, 380], [520, 560], [150, 520], [-40, 260]], [320, 15]),
  rect: siteOf([[0, 0], [320, 0], [320, 240], [0, 240]], [320, 60]), slant: siteOf([[0, 0], [320, 0], [320, 217], [0, 268]], [240, 225.5]),
  fixed: siteOf([[0, 0], [300, 0], [300, 220], [0, 220]], null, 'hierarchy', {
    streets: [{ id: 'n', points: P([[0, 120], [300, 120]]), roadClass: 'major-local', keep: true }, { id: 'w', points: P([[140, 0], [140, 220]]), roadClass: 'major-local', keep: true }],
    planned: [{ id: 'p', item: 'k', use: 'park', ring: box(60, 50, 120, 100), keep: true }, { id: 's', item: 'j', use: 'school', ring: box(160, 140, 250, 200), keep: true }],
    brief: [{ id: 'k', use: 'park', count: 1, area: null }, { id: 'j', use: 'school', count: 1, area: null }],
  } as Partial<Doc>),
};
// Two more on the six-sided site: parks, a pond and rear lanes, and a park beside blocks of condominium towns, apartments and shops.
const ask = (use: string, count: number, area: number | null) => ({ id: use, use, count, area }), SIXTH = FORM_SITES.six!;
FORM_SITES.lanes = { ...SIXTH, brief: [ask('park', 2, null), ask('stormwater', 1, null)], principles: { ...SIXTH.principles, lanes: { ...SIXTH.principles.lanes, on: true } } } as Doc;
FORM_SITES.blocks = { ...SIXTH, brief: [ask('park', 1, null), ask('condo_townhouse', 1, 8000), ask('apartment', 1, 6000), ask('commercial', 1, 5000)] } as Doc;

/** The project with its streets, as the app proposes them. */
export function proposed(doc: Doc): Doc {
  const ids = defaultPresetIds(doc), r = curvedStreets(doc, findPattern('curvilinear')!, loadCombined(ids), roadClasses(ids));
  return { ...doc, streets: [...doc.streets.filter((s) => s.keep && !r.streets.some((x) => x.id === s.id)), ...r.streets], openSpace: r.openSpace, planned: r.planned, brief: r.brief, frames: r.frames ?? [], ...(r.frame ? { frame: r.frame } : {}) };
}
export interface Laid { doc: Doc; roads: RoadResult; fabric: FabricResult | null }
export const laidIn = (key: string, f: Form, lots = true): Laid => { const doc = proposed(inForm(FORM_SITES[key]!, f)), roads = computeRoads(roadsAsked(doc)); return { doc, roads, fabric: lots ? computeFabric(fabricRequest(doc, roads)) : null }; };

/** What of a plan is set beside the same land's in another form: where everything is, and every figure a plan is judged by. */
export interface Outcome { streets: number; sameStreets: number; streetLand: number; lots: number; sameLots: number; sameUndecided: number; undecided: number; idle: number; withoutUse: number; short: number; noHouse: number; mixGap: number; homes: number; faults: number; /** The widest place rounding leaves (m), and the pieces it leaves. */ rounding: number; types: Record<string, number>; figures: Record<string, number> }
const undecidedOf = (f: FabricResult): Polygon[] => f.remnants.filter((r) => !r.use && !r.planned).map((r) => r.polygon);
export function outcome(a: Laid, f: Form, base: Laid): Outcome {
  const e = evaluatePlan(a.doc, a.roads, a.fabric!), put = (ps: readonly Polygon[]) => moved(ps, f.back), lots = put(a.fabric!.lots.map((l) => l.polygon)), types: Record<string, number> = {}, check = faultsOnPlan(a.doc, a.roads, a.fabric!);
  for (const l of a.fabric!.lots) types[l.typology] = (types[l.typology] ?? 0) + 1;
  return {
    streets: a.doc.streets.length, streetLand: totalArea(a.roads.row), sameStreets: shared(put(a.roads.row), base.roads.row), lots: lots.length, sameLots: lotsShared(lots, base.fabric!.lots.map((l) => l.polygon)),
    undecided: e.undecided.open, sameUndecided: shared(put(undecidedOf(a.fabric!)), undecidedOf(base.fabric!)), idle: e.deep.idle, withoutUse: withoutUse(e), short: e.rules.lots, noHouse: e.buildings.lots, mixGap: a.fabric!.maxMixGap, homes: e.homes,
    faults: check.faults.length + check.thin.count, rounding: check.rounding.width, types, figures: measuresOf(a.doc, a.roads, a.fabric!),
  };
}
export const areaOf = (d: Doc) => polygonArea(polygon([...d.boundary]));
