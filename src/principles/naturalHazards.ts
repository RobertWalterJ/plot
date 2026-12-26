/**
 * Natural hazards and natural heritage (SPEC 6.11): flood plains, valley and creek banks, steep slopes, watercourses, wetlands, woodland and
 * habitat, each with its own setback, study area and permit area, and the land they leave to plan. Three things are kept apart: land to
 * keep clear, land where a study may be needed, and land where the conservation authority's permit is needed.
 *
 * Distances come from the municipality's ruleset and the province's regulation. One from a draft is shown and never applied by itself; one not
 * found is said so and never read as zero. Where a feature is mapped by others or read from the ground levels, a study on site sets the real line.
 */
import provincial from '../../rulesets/natural-hazards/ontario.json' with { type: 'json' };
import { bufferLine, difference, intersection, offset, offsetRound, polygon, polygonArea, totalArea, union, type Polygon, type Pt } from '../geometry/index.ts';
import { loadRuleset, type LoadedRuleset } from '../rules/index.ts';
import { maskPolygons } from '../terrain/siteRead.ts';
import { slopeAspect, type Grid } from '../terrain/grid.ts';
import { distToLine } from './curvilinear.ts';
import { simplify } from './hierarchy.ts';

export type HazardKind = 'floodplain' | 'bank' | 'slope' | 'watercourse' | 'drain' | 'wetland' | 'wetlandSignificant' | 'woodland' | 'habitat' | 'regulated' | 'wellhead';
export interface HazardFeature {
  id: string; kind: HazardKind;
  /** An area, or the line of a watercourse. */
  ring?: Pt[]; line?: Pt[];
  /** Who mapped it, in words, and when. */
  source: string;
  /** Mapped by someone else, drawn by the person, or read from the ground levels. */
  by: 'map' | 'person' | 'ground';
  name?: string;
  /** The person sets this one aside. It stays on the plan. */
  off?: boolean;
}
/** What the person set in place of the municipality's distance, by kind (m). */
export type HazardDistances = Partial<Record<HazardKind, number>>;

export const HAZARD_LABELS: Record<HazardKind, string> = {
  floodplain: 'Flood plain', bank: 'Valley or creek, between the tops of bank', slope: 'Steep slope', watercourse: 'Stream or creek', drain: 'Ditch or municipal drain',
  wetland: 'Wetland', wetlandSignificant: 'Provincially significant wetland', woodland: 'Woodland', habitat: 'Habitat', regulated: 'Conservation authority regulated area', wellhead: 'Wellhead protection area',
};
export const HAZARD_KINDS = Object.keys(HAZARD_LABELS) as HazardKind[];
/** Kinds that show where a permit or a policy applies. They take no land from the plan. */
const ADVICE: readonly HazardKind[] = ['regulated', 'wellhead'];
export const takesLand = (k: HazardKind) => !ADVICE.includes(k);
/** Natural heritage features, which have adjacent lands to study. A flood plain, a slope and a ditch are hazards or works. */
const HERITAGE: readonly HazardKind[] = ['bank', 'watercourse', 'wetland', 'wetlandSignificant', 'woodland', 'habitat'];
const PROVINCE = loadRuleset(provincial);
/** The setback of each kind. A stream with no bank entered takes the bank's distance from its line. */
const SETBACK: Partial<Record<HazardKind, string>> = { bank: 'bank', watercourse: 'bank', drain: 'watercourse', slope: 'slope', wetland: 'wetland', wetlandSignificant: 'wetlandSignificant' };
const PERMIT: Partial<Record<HazardKind, string>> = { bank: 'valley', floodplain: 'floodplain', wetland: 'wetland', wetlandSignificant: 'wetland' };

/** Plot's own drawing and tidying distances, not standards (m). */
export const LAND = {
  /** Notches in the outline narrower than twice this are filled, so lots back onto a line that can be built to. */ notch: 10,
  /** Land left between natural land and the site edge narrower than twice this holds no lot, and joins the natural land. */ strip: 10,
  /** Half the width drawn for a watercourse given only as a line. */ stream: 1,
  /** How near a watercourse steep ground is read as its bank. */ bank: 10,
  /** Gaps in the steep ground of a bank closed up. */ close: 6,
  /** A sliver narrower than twice this is dropped. */ hair: 0.5,
  /** Outline points nearer than this to the line are dropped, and the outline is first moved out as far, so no setback is cut into. */ smooth: 0.05,
} as const;

export interface HazardDistance {
  /** Metres applied, or null where none was found or it is not in force and the person has not taken it. */
  value: number | null;
  from: 'person' | 'rule' | 'draft' | 'none';
  /** The draft distance waiting for the person. */
  pending?: number;
  text?: string; url?: string;
}
const cited = (r: { citation: { document: string; clause: string; url?: string } }) => ({ text: `${r.citation.document}, ${r.citation.clause}`, ...(r.citation.url ? { url: r.citation.url } : {}) });

export function hazardSetback(kind: HazardKind, town: LoadedRuleset | null, own: HazardDistances = {}): HazardDistance {
  const mine = own[kind], key = SETBACK[kind], r = key ? town?.rules.get(`hazard.setback.${key}`)?.rule : undefined, source = r ? cited(r) : {};
  if (typeof mine === 'number') return { value: mine, from: 'person', ...source };
  if (!r || typeof r.value !== 'number') return { value: null, from: 'none' };
  return r.status === 'open-question' ? { value: null, from: 'draft', pending: r.value, ...source } : { value: r.value, from: 'rule', ...source };
}
const permitDistance = (k: HazardKind) => { const key = PERMIT[k], r = key ? PROVINCE.rules.get(`hazard.permit.${key}`)!.rule : null; return r ? { value: r.value!, ...cited(r) } : null; };
export const PERMIT_SOURCE = { text: provincial.document, url: provincial.sourceUrl };
/** How far out natural heritage may need a study (m), where the municipality says. */
export const studyDistance = (town: LoadedRuleset | null) => { const r = town?.rules.get('hazard.study.adjacent')?.rule; return r && typeof r.value === 'number' ? { value: r.value, ...cited(r) } : null; };

const shape = (f: HazardFeature): Polygon[] => (f.ring ? union([polygon([...f.ring])]) : f.line && f.line.length > 1 ? bufferLine([...f.line], LAND.stream) : []);
const grown = (p: Polygon[], d: number) => (d > 0 ? offsetRound(p, d) : p);

export interface HazardItem { feature: HazardFeature; setback: HazardDistance; /** The feature and its setback, on the site. */ keep: Polygon[]; /** The feature alone, on the site (m2). */ area: number; /** Its line on the site (m), for a watercourse. */ onSite: boolean }
export interface HazardPlan {
  items: HazardItem[];
  /** Land kept clear: every feature with its setback, tidied. */
  keep: Polygon[];
  /** What is left to plan. */
  left: Polygon[];
  /** Where a conservation authority permit is needed, and where natural heritage may need a study, within the site. */
  permit: Polygon[]; study: Polygon[];
}

const holesFilled = (p: Polygon): Polygon => polygon(p.outer);
/** A watercourse between banks that are entered takes its setback from the bank, not again from its line. */
const covered = (f: HazardFeature, banks: readonly Polygon[]) => !!f.line && banks.length > 0 && totalArea(difference(shape(f), offset([...banks], LAND.stream))) < 0.1 * totalArea(shape(f));

export function hazardPlan(ring: readonly Pt[], features: readonly HazardFeature[], town: LoadedRuleset | null, own: HazardDistances = {}): HazardPlan {
  const site = [polygon([...ring])], live = features.filter((f) => !f.off), banks = live.filter((f) => f.kind === 'bank').flatMap(shape), study = studyDistance(town);
  const items = features.map((feature): HazardItem => {
    const base = shape(feature), setback: HazardDistance = covered(feature, banks) ? { value: 0, from: 'rule', text: 'Measured from the top of bank' } : hazardSetback(feature.kind, town, own);
    const here = intersection(base, site), keep = feature.off || !takesLand(feature.kind) ? [] : intersection(grown(base, setback.value ?? 0), site);
    return { feature, setback, keep, area: feature.ring ? totalArea(here) : 0, onSite: totalArea(here) > 0 };
  });
  const keep = tidied(site, items.flatMap((i) => i.keep));
  const mapped = live.filter((f) => f.kind === 'regulated').flatMap(shape), worked = live.flatMap((f) => { const d = permitDistance(f.kind); return d ? grown(shape(f), d.value) : []; });
  return {
    items, keep, left: keep.length ? difference(site, keep) : site,
    // The authority's own map governs over distances measured here, where it is loaded.
    permit: intersection(union(mapped.length ? mapped : worked), site),
    study: study ? intersection(union(live.filter((f) => HERITAGE.includes(f.kind)).flatMap((f) => grown(shape(f), study.value))), site) : [],
  };
}

/** One outline a plan can back onto: narrow notches filled, and strips no lot fits on joined to it. Land is only ever added to what is kept. */
function tidied(site: Polygon[], raw: Polygon[]): Polygon[] {
  if (!raw.length) return [];
  let keep = union(raw);
  const near = offset(keep, 1), beyond = difference(offset(site, LAND.strip * 3), site);
  // Closing over the notches, with the land outside the site counted as taken, so a thin strip along the edge closes too.
  const closed = intersection(offset(offset([...keep, ...beyond], LAND.notch), -LAND.notch), site);
  // Hairlines the closing leaves along an edge are not land.
  const added = offset(offset(difference(closed, keep), -LAND.hair), LAND.hair).filter((p) => totalArea(intersection([p], near)) > 0);
  keep = union([...keep, ...added]);
  keep = union([...keep, ...difference(site, keep).filter((p) => !offset([p], -LAND.strip).length)]);
  // An island of land inside it has no way in.
  const line = offset(union(keep.map(holesFilled)), LAND.smooth).map((p) => polygon(simplify([...p.outer], LAND.smooth)));
  return intersection(line, site).filter((p) => polygonArea(p) > 1).map(holesFilled);
}

/**
 * The land between the tops of bank, read from the ground: steep ground at a watercourse, and the bed between. The slope is the one the
 * municipality calls steep. A first reading for a surveyor and the conservation authority to confirm on site.
 */
export function banksFromGround(g: Grid, lines: readonly (readonly Pt[])[], steep: number): Polygon[] {
  const { slope } = slopeAspect(g), near = lines.filter((l) => l.length > 1);
  if (!near.length) return [];
  const ground = maskPolygons(g, (c) => slope[c]! >= steep), beds = near.flatMap((l) => bufferLine([...l], LAND.stream));
  const at = ground.filter((p) => near.some((l) => p.outer.some((q) => distToLine(q, l) < LAND.bank)));
  if (!at.length) return [];
  const joined = offset(offset([...at, ...beds], LAND.close), -LAND.close).map(holesFilled);
  return joined.filter((p) => totalArea(intersection([p], at)) > g.cell * g.cell).map((p) => polygon(simplify([...p.outer], g.cell / 2)));
}

/** Clean what a saved project holds; anything malformed is dropped. */
export interface Hazards { features: HazardFeature[]; distances: HazardDistances }
export function sanitiseHazards(raw: unknown): Hazards {
  const r = raw as Partial<Hazards> | null, pts = (l: unknown, n: number): Pt[] | undefined => (Array.isArray(l) && l.length >= n && l.every((p) => Number.isFinite(p?.x) && Number.isFinite(p?.y)) ? l.map((p: Pt) => ({ x: p.x, y: p.y })) : undefined);
  const features = (Array.isArray(r?.features) ? r.features : []).flatMap((f): HazardFeature[] => {
    const ring = pts(f?.ring, 3), line = pts(f?.line, 2);
    if (!f || !HAZARD_KINDS.includes(f.kind) || (!ring && !line)) return [];
    return [{ id: String(f.id), kind: f.kind, ...(ring ? { ring } : { line: line! }), source: typeof f.source === 'string' ? f.source.slice(0, 200) : '', by: f.by === 'map' || f.by === 'ground' ? f.by : 'person', ...(typeof f.name === 'string' && f.name ? { name: f.name.slice(0, 80) } : {}), ...(f.off ? { off: true } : {}) }];
  });
  const distances: HazardDistances = {};
  for (const k of HAZARD_KINDS) { const v = r?.distances?.[k]; if (typeof v === 'number' && v >= 0 && v <= 500) distances[k] = v; }
  return { features, distances };
}

/** What a map layer holds, from its name and its attributes. Null where it cannot be told, and the person says. */
export function hazardKindOf(layer: string, attributes: Record<string, unknown> = {}): HazardKind | null {
  const own = Object.values(attributes).filter((v): v is string => typeof v === 'string').join(' ').toLowerCase(), n = layer.replace(/[_-]+/g, ' ').toLowerCase();
  if (/wellhead|whpa/.test(n)) return 'wellhead';
  if (/regulation limit|regulated area|regulation area|generic regulation/.test(n)) return 'regulated';
  if (/flood ?plain|flood ?line|flood hazard/.test(n)) return 'floodplain';
  if (/top of bank|valley ?land|valley corridor/.test(n)) return 'bank';
  if (/slope|erosion|crest/.test(n)) return 'slope';
  if (/wetland/.test(n)) return /provincially significant|\bpsw\b/.test(`${n} ${own}`) ? 'wetlandSignificant' : 'wetland';
  if (/wood|forest/.test(n)) return 'woodland';
  if (/habitat|species|ansi\b/.test(n)) return 'habitat';
  if (/drain|ditch/.test(n)) return 'drain';
  if (/watercourse|stream|creek|river/.test(n)) return /\b(ditch|culvert|drain)\b/.test(own) ? 'drain' : 'watercourse';
  return null;
}
