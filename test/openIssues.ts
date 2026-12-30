/**
 * Sites, all invented, on which the street and lot layouts are known to fall short. They are kept so each shortfall can be
 * drawn again and measured (docs/proposals/open-issues.md says what is wrong with each and where to look).
 */
import { DEFAULTS } from '../src/app/defaults.ts';
import { bindingFor, centrelinesOf, defaultPresetIds, type Doc } from '../src/app/docmodel.ts';
import { curvedStreets, noStreetLand } from '../src/app/pattern.ts';
import { loadCombined, roadClasses } from '../src/app/rulesets.ts';
import { computeRoads, noCornerLand } from '../src/app/subdivide.ts';
import { polygon, pt, rect, type Pt } from '../src/geometry/index.ts';
import { findPattern } from '../src/principles/presets.ts';
import { layoutStreets } from './fabricChecks.ts';

const at = (q: readonly (readonly [number, number])[]) => q.map(([x, y]) => pt(x, y));
const way = (id: string, p: Pt) => ({ id, at: p, externalClass: 'collector' as const, movement: 'full' as const });
interface Site { boundary: Pt[]; access: Pt[]; streets?: { id: string; points: Pt[]; roadClass: string; corner: number; keep: true }[]; planned?: { use: string; ring: Pt[] }[]; kept?: Pt[]; brief?: { use: string; count: number; area: number }[]; lanes?: boolean }

const TOP: Site = { boundary: at([[0, 0], [560, 0], [560, 380], [420, 430], [0, 430]]), access: [pt(250, 0), pt(560, 300)], brief: [{ use: 'mixed_use', count: 1, area: 5000 }, { use: 'park', count: 1, area: 8000 }, { use: 'stormwater', count: 1, area: 5000 }] };
export const OPEN_SITES = {
  /** 12.7 ha: a fixed street that bends, a fixed apartment block beside it, rear lanes. */
  bend: {
    boundary: at([[0, 0], [400, 0], [400, 290], [300, 320], [0, 320]]), access: [pt(190, 0), pt(400, 215)], lanes: true,
    streets: [{ id: 'fm', points: at([[190, 0], [190, 110], [260, 190], [400, 215]]), roadClass: 'major-local', corner: 90, keep: true }],
    planned: [{ use: 'apartment', ring: at([[60, 130], [140, 130], [140, 190], [60, 190]]) }], brief: [{ use: 'park', count: 1, area: 4000 }],
  },
  /** 23.9 ha: natural land kept across the middle, with the main street in from the south and out to the east. */
  wide: { ...TOP, kept: rect(120, 180, 420, 230).outer },
} satisfies Record<string, Site>;

/** The project a planner would have after setting up the site, and the streets Plot proposes on it. */
export function proposeOn(name: keyof typeof OPEN_SITES, more: Partial<Site> = {}, style: 'hierarchy' | 'grid' = 'hierarchy') {
  const s: Site = { ...OPEN_SITES[name], ...more }, base = layoutStreets(s.boundary, [], 'curvilinear', style).doc;
  const planned = (s.planned ?? []).map((b, i) => ({ id: `p${i}`, item: `i${i}`, use: b.use, ring: b.ring, keep: true }));
  let doc = {
    ...base, accessPoints: s.access.map((p, i) => way(`a${i}`, p)), streets: s.streets ?? [], planned,
    openSpace: s.kept ? [{ id: 'k', ring: s.kept, use: 'conservation', source: 'user', standing: 'chosen' }] : [],
    brief: [...(s.brief ?? []).map((b, i) => ({ id: `b${i}`, ...b })), ...planned.map((p) => ({ id: p.item, use: p.use, count: 1, area: 4800 }))],
    ...(s.lanes ? { principles: { ...base.principles, lanes: { ...base.principles.lanes, on: true } } } : {}),
  } as unknown as Doc;
  const ids = defaultPresetIds(doc), fixed = doc.streets, r = curvedStreets(doc, findPattern('curvilinear')!, loadCombined(ids), roadClasses(ids));
  doc = { ...doc, streets: [...fixed, ...r.streets.filter((x) => !fixed.some((f) => f.id === x.id))], openSpace: r.openSpace, planned: [...doc.planned.filter((p) => !r.planned.some((q) => q.id === p.id)), ...r.planned], brief: r.brief, ...(r.frame ? { frame: r.frame } : {}) };
  const roads = computeRoads({ site: polygon([...doc.boundary]), streets: centrelinesOf(doc.streets), binding: bindingFor(doc, doc.zones.id), minBlockArea: DEFAULTS.minBlockArea, regular: doc.lotMix.regular, keepOut: noCornerLand(doc), stopAt: noStreetLand(doc) });
  return { doc, roads, notes: r.notes };
}

/**
 * The wide site with its way in at (560, 300) where it was, and the street inside moved north by `by` metres to meet it on
 * a bend: whether a confirmed way in has to hold the whole street in place.
 */
export const northStreetMoved = <T extends { points: Pt[]; corner?: number }>(streets: readonly T[], by: number): T[] =>
  streets.map((s) => (s.points.length === 2 && Math.abs(s.points[0]!.y - 300) < 1 && Math.abs(s.points[0]!.x - 250) < 1 ? { ...s, corner: 40, points: [pt(250, 300 + by), pt(440, 300 + by), pt(490, 300), pt(524, 300)] } : s));
