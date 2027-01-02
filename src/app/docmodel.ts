/**
 * The saved project shape and the pure edits made to it. The store wraps
 * these in undoable commands; keeping them here makes them testable.
 */
import { sanitiseFrames, type NeighbourhoodFrame } from '../principles/sharedGrid.ts';
import { sanitiseEdges, type EdgeChoice } from '../principles/siteEdges.ts';
import { sanitiseLandEdges, type LandEdgeChoice } from '../principles/landEdges.ts';
import { NO_HAND_LOTS, type HandLots } from '../generators/lots/hand.ts';
import { sanitiseAccepted, sanitiseHandLots, type AcceptedLot } from './lotEdits.ts';
import { sanitiseDesigns, type AcceptedDesign } from './acceptedDesigns.ts';
import { cleanProgramme, type BlockProgramme } from './blockProgramme.ts';
import { isNeed, type Need } from '../principles/programme.ts';
import { sanitiseParcels, type Parcel } from './parcels.ts';
import { sanitiseAnswers, type Answer } from './answers.ts';
import { unreadOf, withUnread, type Unread } from './unread.ts';
import { sanitiseHazards, type Hazards } from '../principles/naturalHazards.ts';
import type { Surroundings } from '../geo/surroundings.ts';
import { sanitiseSurroundings } from './surroundings.ts';
import { cleanTurning, type TurnSettings } from '../principles/blockTurning.ts';
import { SERVICE_KEYS, type ServiceValues } from '../principles/siteServices.ts';
import { STREET_KEYS, TRUCK_KEYS, CIRCLE_KEYS, type StreetValues } from '../principles/streetSection.ts';
import { cleanMix, type BlockMix } from '../principles/blockParts.ts';
import { BLOCK_USES, type BlockUse } from '../principles/blocks.ts';
import { laneLimit } from '../principles/lanes.ts';
import { mainRowType } from '../principles/mainRows.ts';
import { sanitiseBrief, sanitisePlanned, withLines, type BriefItem, type PlannedBlock } from './brief.ts';
import { sanitisePhases, type PhaseArea } from '../principles/blockPlan.ts';
import { sanitisePoints, type PlanPoint } from './planPoints.ts';
import { intersection, polygon, polygonArea, totalArea, type Polygon, type Pt, type Ring } from '../geometry/index.ts';
import type { MixBasis, Typology } from '../generators/lots/index.ts';
import type { ComplianceMode } from '../rules/index.ts';
import { effectiveBinding, newId, updateNode, zone, type ProgramKind, type ZoneNode } from '../core/zones.ts';
import type { ReliefThresholds } from '../rules/index.ts';
import { findCrs, localGeoref, type ProjectGeoref } from '../geo/crs.ts';
import { findPattern, LAYOUT_DEFAULTS, type LayoutSettings } from '../principles/presets.ts';
import type { Mix } from '../principles/tod.ts';
import type { Binding } from './subdivide.ts';
import { cleanWidth } from './streetWidths.ts';
import { cleanClosures, type Closure } from '../principles/movement.ts';
import { cleanMark, heldAfterEdit, type Marked } from './decisionMarks.ts';
import { DEFAULTS, type ParamsForm } from './defaults.ts';
import { cleanFrame, type SiteFrame } from '../geometry/siteFrame.ts';
import { currentPresetId, defaultPresetId, findPreset, OWN_CIRCLE } from './rulesets.ts';
import { sanitiseGround, type Ground } from './ground.ts';
import { defaultGrading, mergeGrading, type GradingSettings } from './gradingModel.ts';
import { defaultYield, mergeYield, type YieldSettings } from './yieldModel.ts';
import { sanitiseSurveyState } from '../survey/state.ts';
import type { LotLineOverride, LotLineRole } from '../generators/lots/index.ts';
import { sanitiseAccessPoints, type SiteAccess } from './access.ts';
import type { SurveyReviewState } from '../survey/types.ts';

export type EditorMode = 'parking' | 'subdivision';

/** A street centreline as the user sketched it. */
export interface Street extends Marked {
  id: string;
  /** Its letter, as a number from 0, kept while other streets come and go; and the person's own name for it (planNames.ts). */
  no?: number;
  name?: string;
  /** The sketch: vertices the street passes through before its corners are rounded. */
  points: Pt[];
  roadClass: string;
  /** Corner radius in metres; absent means the default, 0 keeps sharp corners. */
  corner?: number;
  /** Its corners are right-angle street bends, not curves. */
  bend?: boolean;
  /** Give the dead end a turning circle. */
  culDeSac?: boolean;
  /** A right-of-way width for this street alone (m), in place of its class's, and where it comes from (SPEC 6.14). */
  width?: number;
  widthFrom?: string;
  /** Places on it where only some may pass: a permission, not a change to the street (SPEC 6.15). */
  closures?: Closure[];
  /** Stays as it is when Plot draws the streets again: the person drew it, moved it or asked to keep it. */
  keep?: boolean;
  /** The end on the site boundary is a future connection to neighbouring land: a temporary turning area and a label (SPEC 4.4). */
  futureConnection?: boolean;
}

/** The streets as the road generator takes them: absent corner radii take the design default. */
export const centrelinesOf = (streets: readonly Street[]) =>
  streets.map((s) => ({ id: s.id, roadClass: s.roadClass, points: s.points, corner: s.corner ?? DEFAULTS.cornerRadius, culDeSac: s.culDeSac ?? false, ...(s.bend ? { bend: true } : {}), ...(s.futureConnection ? { futureConnection: true } : {}), ...(s.width !== undefined ? { ownWidth: s.width } : {}) }));

/** Street parts the person has set: spacing and clearances, truck sizes no municipality gives, streets whose sidewalk or path goes on the other side from the one Plot picks, and whether the green route has a path beside the street. */
export interface StreetDesign { values: StreetValues; flip: Record<string, true>; paths: boolean }
const streetDesignOf = (d: unknown): StreetDesign => {
  const x = (d && typeof d === 'object' ? d : {}) as { values?: Record<string, unknown>; flip?: Record<string, unknown>; paths?: unknown };
  return {
    values: Object.fromEntries([...STREET_KEYS, ...TRUCK_KEYS, ...CIRCLE_KEYS].flatMap((k) => { const v = x.values?.[k]; return typeof v === 'number' && Number.isFinite(v) && v > 0 ? [[k, v]] : []; })),
    flip: Object.fromEntries(Object.entries(x.flip ?? {}).filter(([, v]) => v === true)) as Record<string, true>,
    paths: x.paths !== false,
  };
};

/** Where a deviation stops being within the user's limits (the user's thresholds). */
export interface ReliefSettings {
  default: ReliefThresholds;
  byRule: Record<string, ReliefThresholds>;
}

/** Planning principles as layout drivers (SPEC section 9). Every value is a design choice. */
export interface Principles {
  /** The pattern preset last applied, for the picker. */
  pattern: string | null;
  grid: { spacingX: number; spacingY: number; angle: number };
  midblock: { on: boolean; maxBlockLength: number; walkwayWidth: number };
  /** Rear lanes (SPEC 7.5): on for the layout, a width used only where the road standards have no lane class, and the blocks set by hand. */
  lanes: { on: boolean; width: number; /** Lanes open onto streets only, never onto another lane. */ streetsOnly?: boolean; blocks: Record<string, boolean>; /** Main street rows (SPEC Phase 17) on the lane blocks beside a main street, the blocks set by hand, and how many of the homes are live-work units. */ rows: boolean; rowBlocks: Record<string, boolean>; liveWork: number; /** How firm the lanes are, and homes on main streets without driveways to them (programmeFit.ts). Left out: a preference, and not decided. */ need?: Need; mainDrives?: Need };
  cluster: { on: boolean; share: number };
  tod: {
    on: boolean;
    station: Pt | null;
    coreDistance: number;
    edgeDistance: number;
    apartmentDistance: number | null;
    coreMix: Mix;
    edgeMix: Mix;
  };
  massing: {
    floorToFloor: number;
    efficiency: number;
    averageUnitArea: number;
    /** Zoning map inputs for the apartment zone; null means none. */
    overlayHeight: number | null;
    overlayStoreys: number | null;
    labelDensity: number | null;
    labelUnits: number | null;
  };
  metrics: { walkshedRadii: number[]; parkRadius: number };
  /** The municipality whose planting, waste, loading and site service rules the blocks are checked against (`towns` in rulesets/index.json), or null for the defaults alone. */
  planting: string | null;
  /** The person's own values for fire routes, transformers and school sites, used where the municipality has none. */
  services: ServiceValues;
  /** Street layout style for Propose streets (SPEC 6.1): hierarchy, grid or cluster, with their settings. */
  layout: LayoutSettings;
}

const copyLayout = (l: LayoutSettings): LayoutSettings => ({ ...l, grid: { ...l.grid }, cluster: { ...l.cluster } });

export function defaultPrinciples(): Principles {
  const tod = findPattern('tod')!;
  const base = findPattern('conventional')!;
  return {
    pattern: null,
    grid: { spacingX: base.streets.spacing[0], spacingY: base.streets.spacing[1], angle: base.streets.angle ?? 0 },
    midblock: { on: false, ...DEFAULTS.principles.midblock },
    lanes: { on: false, width: laneLimit('width'), blocks: {}, rows: false, rowBlocks: {}, liveWork: 0 },
    cluster: { on: false, share: DEFAULTS.principles.clusterShare },
    tod: {
      on: false, station: null,
      coreDistance: tod.tod!.coreDistance, edgeDistance: tod.tod!.edgeDistance, apartmentDistance: tod.tod!.apartmentDistance ?? null,
      coreMix: { ...tod.tod!.coreMix }, edgeMix: { ...tod.tod!.edgeMix },
    },
    massing: { ...DEFAULTS.massing, overlayHeight: null, overlayStoreys: null, labelDensity: null, labelUnits: null },
    metrics: { walkshedRadii: [...tod.metrics.walkshedRadii], parkRadius: tod.metrics.parkRadius },
    planting: null,
    services: {},
    layout: copyLayout(LAYOUT_DEFAULTS),
  };
}

/** Fill any missing section or field from the defaults (older saves, partial edits). */
export function mergePrinciples(r: Partial<Principles> | undefined): Principles {
  const b = defaultPrinciples();
  if (!r || typeof r !== 'object') return b;
  return {
    pattern: r.pattern ?? null,
    grid: { ...b.grid, ...r.grid },
    midblock: { ...b.midblock, ...r.midblock },
    lanes: (({ need, mainDrives, ...l }) => ({ ...l, ...(isNeed(need) ? { need } : {}), ...(isNeed(mainDrives) ? { mainDrives } : {}) }))({ ...b.lanes, ...r.lanes, blocks: { ...r.lanes?.blocks }, rowBlocks: { ...r.lanes?.rowBlocks } }),
    cluster: { ...b.cluster, ...r.cluster },
    tod: { ...b.tod, ...r.tod },
    massing: { ...b.massing, ...r.massing },
    metrics: { ...b.metrics, ...r.metrics },
    planting: typeof r.planting === 'string' ? r.planting : null,
    services: Object.fromEntries(SERVICE_KEYS.flatMap((k) => { const x = (r.services as ServiceValues | undefined)?.[k]; return typeof x === 'number' && Number.isFinite(x) && x > 0 ? [[k, x]] : []; })),
    layout: { ...b.layout, ...r.layout, grid: { ...b.layout.grid, ...r.layout?.grid }, cluster: { ...b.layout.cluster, ...r.layout?.cluster } },
  };
}

/** An imported survey layer kept as a quiet reference under the plan (existing buildings, lines, points). Local metres. */
export interface RefLayer {
  name: string;
  role: 'boundary' | 'building' | 'road' | 'easement' | 'other';
  polygons: Polygon[];
  lines: Pt[][];
  points: Pt[];
  /** What the file said about each feature, word for word, by shape list and place in it. */
  given?: { of: 'polygons' | 'lines' | 'points'; at: number; values: Record<string, unknown> }[];
}

/**
 * The neighbourhood's structure. `plan`: Plot adds a centre, parks and a pond, steps the housing mix down from the centre,
 * and shows it ('auto': on a site large enough to be a neighbourhood). `skip`: uses the person took off. `centres`: how many
 * centres have shops, where the person says; `goal`: percent of homes within the walk of one.
 */
export interface CentreSettings { plan: 'auto' | 'on' | 'off'; skip: BlockUse[]; centres: number | null; goal: number | null;
  /** Where the person put the centre; null leaves it to Plot. */
  at: Pt | null;
}

/** Settings of a saved project. One saved before this existed opens with it off, so nothing on it changes. */
function cleanCentres(r: Partial<CentreSettings> | undefined): CentreSettings {
  const number = (v: unknown, least: number, most: number) => (typeof v === 'number' && v >= least && v <= most ? v : null), centres = number(r?.centres, 0, 50);
  return { plan: r?.plan === 'auto' || r?.plan === 'on' ? r.plan : 'off', skip: Array.isArray(r?.skip) ? BLOCK_USES.filter((u) => r!.skip!.includes(u)) : [], centres: centres === null ? null : Math.round(centres), goal: number(r?.goal, 1, 100), at: r?.at && Number.isFinite(r.at.x) && Number.isFinite(r.at.y) ? { x: r.at.x, y: r.at.y } : null };
}

export interface LotMix { typologies: Typology[]; mixBasis: MixBasis; /** Regular rows (LotInput.regular). A project saved before they existed keeps its lots as they were. */ regular?: boolean }

/** The saved, undoable part of a project. */
export interface Doc {
  boundary: Ring;
  /** Other polygons from an import, kept for listing and swapping in. */
  others: { label: string; ring: Ring }[];
  zoningId: string;
  accessId: string;
  engineeringId: string;
  /** How streets are drawn inside their right-of-way. No lot depends on it. */
  streetDesign: StreetDesign;
  settings: Record<string, string>;
  params: ParamsForm;
  mode: EditorMode;
  streets: Street[];
  /** Zone tree: the site, with blocks (kept in step with the road generator) and any hand-drawn sub-areas. */
  zones: ZoneNode;
  lotMix: LotMix;
  /** Deepest lot from a street in metres; null means no limit. */
  maxLotDepth: number | null;
  /** Whether that depth is fixed (`fixedDepth`). Absent in a project saved before this could be said. */
  depthFixed?: boolean;
  /** Rows and rear lanes reach all of the land (`reaches`). Absent, the layout is as it always was. */
  allLand?: boolean;
  /** The shape of a lot counted as much as its size when the blocks were first divided, where that came to the better plan (`allocateAll`). Absent, the layout is as it always was. */
  shapeFirst?: boolean;
  /** Lots are measured and shared out by size alone. Only while `allocateAll` works: never saved. */
  bySize?: boolean;
  /** Saved by the step that shares out the land: the plan was laid out with every block held to the one tolerance (SPEC 27.B2a). */
  oneTolerance?: boolean;
  relief: ReliefSettings;
  principles: Principles;
  /** Where the project sits on the earth. Local (unreferenced) by default. */
  georef: ProjectGeoref;
  /** Survey layers imported for reference. */
  reference: RefLayer[];
  /** Confirmed access points on the site boundary (SPEC 4.4). Suggestions are not stored. */
  accessPoints: SiteAccess[];
  /** Marks on the sides of the site with existing houses beside them: larger lots go there and taller blocks keep away (siteSides.ts). */
  besideHouses: Pt[];
  /** What homes do along the sides of the site, for the sides where the person chose (siteEdges.ts). */
  edges: EdgeChoice[];
  /** A mix of homes of its own for one piece of land between streets and blocks, held at a point inside it (SPEC 26.4). */
  areaMixes: AreaMix[];
  /** What runs beside the edges of land kept open, where the person chose (landEdges.ts). */
  landEdges: LandEdgeChoice[];
  /** What stands round the site, read from OpenStreetMap when the person asks for it (surroundings.ts). */
  surroundings: Surroundings | null;
  /** Natural hazards and natural heritage features, and the distances the person set (hazards.ts). The land they keep clear is in `openSpace`. */
  hazards: Hazards;
  /** Open space reserved before streets and lots (SPEC 22.6): parks and greens, and the cluster style's landscape edge. Lots keep off it. */
  openSpace: ReservedOpenSpace[];
  /** The blocks the person needs (SPEC 24 step 5), and the blocks placed for them. Lots keep off those. */
  brief: BriefItem[];
  planned: PlannedBlock[];
  /** What was decided for each neighbourhood when its streets were drawn (SPEC 6.12): its main street and the crossings along it. */
  frames: NeighbourhoodFrame[];
  /** The site's own frame its streets were laid out in, so its lots are cut in the same one (SPEC 26.15). None on a plan made before there was one, which stays as it was drawn. */
  frame?: SiteFrame;
  /** Starred points: about where the person wants parks, schools, the centre and other uses (planPoints.ts). */
  points: PlanPoint[];
  /** Phase areas, in the order they are built (blockPlan.ts). Land in none is the last phase. */
  phases: PhaseArea[];
  /** Homes near the site, outside it, that would use its shops: entered by the person for the shop estimate. */
  nearbyHomes: number;
  /** Everyday shop floor nearby, built or planned (m2). Null: not known, which is not the same as none. */
  nearbyShops: number | null;
  /** The neighbourhood's centre, parks and pond (neighbourhood.ts). */
  centres: CentreSettings;
  /** Shops by kind: share of their shopping residents do here, and share of sales from outside, in percent. Null: the middle share of the studies, and none from outside. */
  shopShare: number | null;
  shopTrade: number | null;
  /** The vehicles turning is tested with where the person chose them, and the winter months snow is stored in. */
  turning: TurnSettings;
  /** The person's lot line roles (SPEC 4.5), each replacing the auto role of one lot line. */
  lotLineRoles: LotLineOverride[];
  /** Lots shaped by hand, and what the person has accepted as it is (SPEC Phase 13). */
  handLots: HandLots;
  acceptedLots: AcceptedLot[];
  /** Layouts of a block the person chose (SPEC 26.9). */
  designs: AcceptedDesign[];
  /** Each street block's share of the housing mix is decided before its lots and kept (SPEC 26.17). Left out, blocks are cut in turn against a count of the lots before them. */
  blockShares?: true;
  /** How much of each kind of home every street block takes, kept so that an edit to one leaves the others be (blockProgramme.ts). */
  programme?: BlockProgramme;
  /** The land of each lot a decision is kept for (parcels.ts). */
  parcels: Parcel[];
  /** What the person said to changes Plot suggested (suggestions.ts). */
  answers: Answer[];
  /** What a file held that this version does not use, kept as it was (unread.ts). */
  unread: Unread[];
  /** What the survey said about the site itself, word for word. */
  siteGiven?: Record<string, unknown>;
  /** The survey and title constraint review (SPEC section 21), or null when no survey was reviewed. */
  survey: SurveyReviewState | null;
  /** Existing ground from a topographic survey or DEM, or null. */
  ground: Ground | null;
  /** Grading pins and the standards loaded for it. */
  grading: GradingSettings;
  /** Yield assumptions and the Quick yield form. */
  yield: YieldSettings;
}

export const SITE_ID = 'site';

/** Who says land stays open: a rule, an approval already given, a study still to come, or the person. */
export type Standing = 'required' | 'approved' | 'study' | 'chosen';

/** A reserved open space parcel: a park or green (public access required, SPEC 22.1), a landscape block, or a conservation block (cluster style; public access required, SPEC 22.1). */
export interface ReservedOpenSpace extends Marked {
  id: string;
  ring: Ring;
  use: 'park' | 'landscape' | 'conservation';
  /** 'user': placed by the person, kept when streets are proposed again and cut out before them; 'style': made by the cluster style, replaced. */
  source: 'user' | 'style';
  /** Worked out from the natural hazards and heritage, and replaced when they change. */
  hazard?: true;
  /** Why natural land is kept (kept.ts). */
  standing?: Standing;
}

/** Clean saved reserved open space: keep closed rings of three or more finite points. */
export function sanitiseOpenSpace(raw: unknown): ReservedOpenSpace[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((x): ReservedOpenSpace[] => {
    const o = x as Partial<ReservedOpenSpace> | null;
    if (!o || typeof o.id !== 'string' || !Array.isArray(o.ring) || o.ring.length < 3 || !o.ring.every((p) => p && Number.isFinite(p.x) && Number.isFinite(p.y))) return [];
    return [{ id: o.id, ring: o.ring.map((p) => ({ x: p.x, y: p.y })), use: o.use === 'landscape' || o.use === 'conservation' ? o.use : 'park', source: o.source === 'style' ? 'style' : 'user', ...(o.hazard ? { hazard: true as const } : {}), ...(o.standing && (['required', 'approved', 'study', 'chosen'] as const).includes(o.standing) ? { standing: o.standing } : {}), ...cleanMark(o) }];
  });
}

const LINE_ROLES: readonly LotLineRole[] = ['front', 'secondFront', 'exteriorSide', 'interiorSide', 'rear'];

/** Clean saved lot line roles: keep well-formed overrides with a known role. */
export function sanitiseLotLineRoles(raw: unknown): LotLineOverride[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((x): LotLineOverride[] => {
    const o = x as Partial<LotLineOverride> | null;
    if (!o || typeof o.lot !== 'string' || !o.at || !Number.isFinite(o.at.x) || !Number.isFinite(o.at.y) || !LINE_ROLES.includes(o.role as LotLineRole)) return [];
    return [{ lot: o.lot, at: { x: o.at.x, y: o.at.y }, role: o.role as LotLineRole, ...(o.inside && Number.isFinite(o.inside.x) && Number.isFinite(o.inside.y) ? { inside: { x: o.inside.x, y: o.inside.y } } : {}), ...(typeof o.parcel === 'string' ? { parcel: o.parcel } : {}) }];
  });
}

const emptyPolygon = (): Polygon => ({ outer: [], holes: [] });

export const siteGeometry = (boundary: Ring): Polygon => (boundary.length >= 3 ? polygon(boundary) : emptyPolygon());

export const programForMode = (m: EditorMode): ProgramKind => (m === 'parking' ? 'surface_parking' : 'road_network');

export function makeRoot(boundary: Ring, mode: EditorMode = 'parking'): ZoneNode {
  return zone('site', 'Site', siteGeometry(boundary), { id: SITE_ID, program: { kind: programForMode(mode) } });
}

export const defaultTypologies = (): Typology[] => [
  { id: 'detached', kind: 'detached', label: 'Detached', zone: 'RD', share: 40 },
  { id: 'semi', kind: 'semi-detached', label: 'Semi-detached', zone: 'RS', share: 30 },
  { id: 'town', kind: 'townhouse', label: 'Townhouse', zone: 'RT', share: 30, unitsPerRow: { min: 3, max: 6 }, individualDriveway: true },
];

export const defaultMix = (): LotMix => ({ typologies: defaultTypologies(), mixBasis: 'units', regular: true });

export const freshDoc = (): Doc => ({
  boundary: [],
  others: [],
  zoningId: defaultPresetId('zoning'),
  accessId: defaultPresetId('accessibility'),
  engineeringId: defaultPresetId('engineering'),
  streetDesign: { values: {}, flip: {}, paths: true },
  settings: {},
  params: structuredClone(DEFAULTS.params),
  mode: 'parking',
  streets: [],
  zones: makeRoot([]),
  lotMix: defaultMix(),
  maxLotDepth: DEFAULTS.maxLotDepth,
  relief: { default: { ...DEFAULTS.reliefThresholds }, byRule: {} },
  principles: defaultPrinciples(),
  georef: localGeoref(),
  reference: [],
  accessPoints: [],
  besideHouses: [],
  edges: [],
  areaMixes: [],
  landEdges: [],
  surroundings: null,
  hazards: { features: [], distances: {} },
  openSpace: [],
  brief: [],
  planned: [],
  frames: [],
  points: [],
  phases: [],
  nearbyHomes: 0,
  nearbyShops: null,
  centres: { plan: 'auto', skip: [], centres: null, goal: null, at: null },
  shopShare: null,
  shopTrade: null,
  turning: {},
  lotLineRoles: [],
  handLots: NO_HAND_LOTS,
  acceptedLots: [],
  designs: [],
  parcels: [],
  unread: [],
  answers: [],
  survey: null,
  ground: null,
  grading: defaultGrading(),
  yield: defaultYield(),
});

const isTypology = (t: unknown): t is Typology =>
  !!t && typeof t === 'object' && typeof (t as Typology).id === 'string' && typeof (t as Typology).kind === 'string' && typeof (t as Typology).share === 'number';

/**
 * Bring any saved project up to the current shape. A save from before the
 * zone tree (only a boundary and parking settings) opens as a parking project.
 */
export function migrateDoc(raw: Partial<Doc> | null | undefined): Doc {
  const base = freshDoc();
  const r = withUnread((raw ?? {}) as Record<string, unknown>) as Partial<Doc>;
  const merged: Doc = { ...base, ...r, params: { ...base.params, ...(r.params ?? {}) } };
  merged.mode = r.mode === 'subdivision' ? 'subdivision' : 'parking';
  merged.streets = Array.isArray(r.streets)
    ? r.streets.filter((s) => s && Array.isArray(s.points) && s.points.length >= 2).map((s) => ({ id: String(s.id), roadClass: String(s.roadClass), points: s.points, ...(Number.isInteger(s.no) && s.no! >= 0 ? { no: s.no! } : {}), ...(typeof s.name === 'string' && s.name.trim() ? { name: s.name.trim().slice(0, 60) } : {}), ...(s.keep === true ? { keep: true } : {}), ...cleanMark(s), ...(cleanWidth(s.width) !== undefined ? { width: s.width!, ...(typeof s.widthFrom === 'string' && s.widthFrom.trim() ? { widthFrom: s.widthFrom.trim().slice(0, 200) } : {}) } : {}), ...(cleanClosures(s.closures).length ? { closures: cleanClosures(s.closures) } : {}), ...(typeof s.corner === 'number' && s.corner >= 0 ? { corner: s.corner } : {}), ...(s.bend ? { bend: true } : {}), ...(s.culDeSac ? { culDeSac: true } : {}), ...(s.futureConnection ? { futureConnection: true } : {}) }))
    : [];
  merged.lotMix = r.lotMix && Array.isArray(r.lotMix.typologies) && r.lotMix.typologies.every(isTypology)
    ? { typologies: r.lotMix.typologies, mixBasis: r.lotMix.mixBasis ?? 'units', ...(r.lotMix.regular ? { regular: true } : {}) }
    : defaultMix();
  merged.zones = r.zones && typeof r.zones === 'object' && r.zones.id && Array.isArray(r.zones.children)
    ? { ...r.zones, geometry: siteGeometry(merged.boundary) }
    : makeRoot(merged.boundary, merged.mode);
  if (r.oneTolerance === true) merged.oneTolerance = true; else delete merged.oneTolerance;
  if (r.allLand === true) merged.allLand = true; else delete merged.allLand;
  delete merged.bySize;
  if (r.shapeFirst === true) merged.shapeFirst = true; else delete merged.shapeFirst;
  merged.maxLotDepth = r.maxLotDepth === null ? null : typeof r.maxLotDepth === 'number' && r.maxLotDepth > 0 ? r.maxLotDepth : base.maxLotDepth;
  if (typeof r.depthFixed === 'boolean' && merged.maxLotDepth !== null) merged.depthFixed = r.depthFixed; else delete merged.depthFixed;
  merged.relief = r.relief && r.relief.default ? { default: r.relief.default, byRule: r.relief.byRule ?? {} } : base.relief;
  merged.principles = mergePrinciples(r.principles);
  merged.georef = sanitiseGeoref(r.georef);
  merged.reference = Array.isArray(r.reference) ? r.reference.filter((l) => l && Array.isArray(l.polygons) && Array.isArray(l.lines) && Array.isArray(l.points)) : [];
  merged.survey = sanitiseSurveyState(r.survey);
  merged.accessPoints = sanitiseAccessPoints(r.accessPoints);
  merged.surroundings = sanitiseSurroundings(r.surroundings);
  merged.hazards = sanitiseHazards(r.hazards);
  merged.besideHouses = (Array.isArray(r.besideHouses) ? r.besideHouses : []).flatMap((p: Pt | null) => (p && Number.isFinite(p.x) && Number.isFinite(p.y) ? [{ x: p.x, y: p.y }] : []));
  merged.openSpace = sanitiseOpenSpace(r.openSpace);
  merged.brief = sanitiseBrief(r.brief);
  merged.planned = sanitisePlanned(r.planned);
  merged.brief = withLines(merged.brief, merged.planned);
  merged.frames = sanitiseFrames(r.frames);
  const frame = cleanFrame(r.frame); if (frame) merged.frame = frame; else delete merged.frame;
  merged.edges = sanitiseEdges(r.edges);
  merged.landEdges = sanitiseLandEdges(r.landEdges);
  merged.areaMixes = sanitiseAreaMixes(r.areaMixes);
  merged.points = sanitisePoints(r.points);
  merged.phases = sanitisePhases(r.phases);
  merged.centres = cleanCentres(r.centres);
  merged.nearbyShops = typeof r.nearbyShops === 'number' && r.nearbyShops >= 0 ? r.nearbyShops : null;
  for (const [k, most] of [['shopShare', 100], ['shopTrade', 90]] as const) merged[k] = typeof r[k] === 'number' && r[k] >= 0 && r[k] <= most ? r[k] : null;
  merged.nearbyHomes = typeof r.nearbyHomes === 'number' && r.nearbyHomes > 0 ? Math.round(r.nearbyHomes) : 0;
  merged.turning = cleanTurning(r.turning);
  merged.lotLineRoles = sanitiseLotLineRoles(r.lotLineRoles);
  merged.handLots = sanitiseHandLots(r.handLots);
  merged.acceptedLots = sanitiseAccepted(r.acceptedLots);
  merged.designs = sanitiseDesigns(r.designs);
  if (r.blockShares === true) merged.blockShares = true; else delete merged.blockShares;
  const programme = merged.blockShares && cleanProgramme(r.programme); if (programme) merged.programme = programme; else delete merged.programme;
  merged.parcels = sanitiseParcels(r.parcels);
  merged.answers = sanitiseAnswers(r.answers);
  merged.ground = sanitiseGround(r.ground);
  merged.grading = mergeGrading(r.grading);
  merged.yield = mergeYield(r.yield);
  // Preset ids can be renamed; older saves keep working through aliases.
  // A custom ruleset that no longer exists falls back to the default for its kind.
  const known = (id: string, kind: 'zoning' | 'accessibility' | 'engineering', fallback: string) => {
    const cur = currentPresetId(id || fallback);
    return findPreset(cur)?.kind === kind ? cur : fallback;
  };
  merged.zoningId = known(merged.zoningId, 'zoning', base.zoningId);
  merged.accessId = known(merged.accessId, 'accessibility', base.accessId);
  merged.streetDesign = streetDesignOf(r.streetDesign);
  merged.engineeringId = known(merged.engineeringId, 'engineering', base.engineeringId);
  // A renamed preset is the same preset, so only one that is not here counts as not read.
  merged.unread = unreadOf({ ...r, ...Object.fromEntries((['zoningId', 'accessId', 'engineeringId'] as const).map((k) => [k, r[k] ? currentPresetId(r[k]) : r[k]])) }, merged as unknown as Record<string, unknown>);
  return merged;
}

/** The preset ids a zone runs with unless it sets its own. */
export const defaultPresetIds = (d: Pick<Doc, 'zoningId' | 'accessId' | 'engineeringId'> & { streetDesign?: Pick<StreetDesign, 'values'> }) => {
  const line = d.streetDesign?.values['circle.streetline'], curb = d.streetDesign?.values['circle.curb'];
  return [d.zoningId, d.accessId, d.engineeringId, ...(d.engineeringId && line && curb && curb < line ? [`${OWN_CIRCLE}${line}:${curb}`] : [])].filter(Boolean);
};

// ---- streets ----

export const addStreet = (streets: readonly Street[], points: Pt[], roadClass: string): { streets: Street[]; id: string } => {
  const id = newId('s');
  return { id, streets: [...streets, { id, points, roadClass, keep: true }] };
};

export const replaceStreet = (streets: readonly Street[], id: string, fn: (s: Street) => Street): Street[] => streets.map((s) => (s.id === id ? fn(s) : s));

export const removeStreet = (streets: readonly Street[], id: string): Street[] => streets.filter((s) => s.id !== id);

/** Remove one node; a street left with fewer than two nodes goes away. */
export function removeStreetNode(streets: readonly Street[], id: string, node: number): Street[] {
  return streets.flatMap((s) => {
    if (s.id !== id) return [s];
    const points = s.points.filter((_, i) => i !== node);
    return points.length >= 2 ? [heldAfterEdit({ ...s, points })] : [];
  });
}

export const moveStreetNode = (streets: readonly Street[], id: string, node: number, p: Pt): Street[] =>
  replaceStreet(streets, id, (s) => heldAfterEdit({ ...s, points: s.points.map((q, i) => (i === node ? p : q)) }));

// ---- zones ----

/**
 * Keep the block nodes in step with the road generator's blocks. A new block
 * takes the program and rules of the old block it mostly covers (so a block
 * that is split keeps its program on both halves) and keeps that block's id
 * the first time. Returns the same object when nothing changed.
 */
export function syncBlocks(root: ZoneNode, boundary: Ring, blocks: readonly Polygon[]): ZoneNode {
  const old = root.children.filter((c) => c.kind === 'block');
  const rest = root.children.filter((c) => c.kind !== 'block');
  const claimed = new Set<string>();
  // The other part of a block cut in two is named after it, so the same cut made again (a redo) finds the plan already laid out.
  const taken = new Set(old.map((o) => o.id)), part = (id: string) => { let k = 2; while (taken.has(`${id}-${k}`)) k++; taken.add(`${id}-${k}`); return `${id}-${k}`; };
  const next: ZoneNode[] = blocks.map((g, i) => {
    const name = `Street block ${i + 1}`;
    let best: ZoneNode | undefined;
    let bestArea = 0;
    for (const o of old) {
      const a = totalArea(intersection([g], [o.geometry]));
      if (a > bestArea) { best = o; bestArea = a; }
    }
    // The parts of one cut block (`id`, `id-2`…) count together: joined again, neither may cover half of the whole.
    const over = (o: ZoneNode) => totalArea(intersection([g], [o.geometry])), partOf = (x: string, id: string) => x === id || (x.startsWith(`${id}-`) && /^\d+$/.test(x.slice(id.length + 1)));
    const base = best && (old.find((o) => o !== best && partOf(best!.id, o.id) && over(o) > 0.5 * polygonArea(o.geometry)) ?? best);
    const matched = best && (bestArea >= 0.5 * polygonArea(g) || old.reduce((s, o) => s + (partOf(o.id, base!.id) ? over(o) : 0), 0) >= 0.5 * polygonArea(g)) ? best : undefined;
    if (!matched) return zone('block', name, g, { source: 'generated' });
    // Parts joined again (the cut undone) take the name the block had before it was cut, whichever part is the larger, so the plan from before is found.
    const whole = base!.id;
    const keepId = !claimed.has(whole);
    claimed.add(whole);
    // A share holds on both sides of a new street; a number of homes stays with one of them, or it would be asked for twice.
    const program = !keepId && blockMixOf(matched)?.basis === 'count' ? { ...matched.program!, params: { ...matched.program!.params, mix: undefined } } : matched.program;
    return { ...matched, ...(program ? { program } : {}), id: keepId ? whole : part(matched.id), name, geometry: g, children: keepId ? matched.children : [] };
  });
  const geometry = siteGeometry(boundary);
  const candidate: ZoneNode = { ...root, geometry, children: [...next, ...rest] };
  const same = JSON.stringify(candidate.geometry) === JSON.stringify(root.geometry)
    && JSON.stringify(candidate.children) === JSON.stringify(root.children);
  return same ? root : candidate;
}

export const setProgram = (root: ZoneNode, id: string, kind: ProgramKind | null): ZoneNode =>
  updateNode(root, id, (n) => ({ ...n, program: kind ? { kind, params: n.program?.params } : undefined }));

/** The blocks between a new set of streets, each with a program: its own where it matches a block there before. */
export function blocksWithProgram(was: ZoneNode, boundary: Ring, blocks: readonly Polygon[]): ZoneNode {
  const before = was.children.filter((c) => c.kind === 'block'), zones = syncBlocks(was, boundary, blocks);
  if (zones === was) return zones;
  // The first blocks of a site take the lot fabric, so a new user sees lots straight away.
  if (!before.length) return setAllBlocks(zones, 'lot_fabric');
  // A block that matches no earlier block (the streets were proposed again) takes the program most earlier blocks had.
  const ids = new Set(before.map((c) => c.id)), counts = new Map<ProgramKind, number>();
  for (const c of before) if (c.program) counts.set(c.program.kind, (counts.get(c.program.kind) ?? 0) + 1);
  const common = [...counts].sort((a, b) => b[1] - a[1])[0]?.[0];
  return common ? { ...zones, children: zones.children.map((c) => (c.kind === 'block' && !ids.has(c.id) && !c.program ? { ...c, program: { kind: common } } : c)) } : zones;
}

/** `street` is the street the hold came with, or the nearest one: a new street layout, or that street taken out, ends the hold. */
export interface AreaMix { at: Pt; mix: BlockMix; street: string; /** Rear lanes there: chosen for the land on both sides of them, or none (SPEC 26.5). Left out, as the rest of the plan. */ lanes?: 'whole' | 'none'; /** A row of lots this deep (m) on each street, and the land behind left undecided. */ rows?: number; /** The lanes of this land and the pieces its lots are cut in, line by line. */ arrange?: Arrange }
/** Lanes given line by line, and the pieces of land lots are cut in, one by one. Land in no piece is undecided. */
export interface Arrange { cells: Pt[][]; lanes: { line: Pt[]; width: number }[] }
const cleanArrange = (a: unknown): Arrange | undefined => {
  const r = a as Partial<Arrange> | undefined, pts = (l: unknown, n: number): boolean => Array.isArray(l) && l.length >= n && l.every((p: Partial<Pt> | null) => Number.isFinite(p?.x) && Number.isFinite(p?.y)), P = (l: readonly Pt[]) => l.map((p) => ({ x: p.x, y: p.y }));
  return r && Array.isArray(r.cells) && r.cells.every((c) => pts(c, 3)) && Array.isArray(r.lanes) && r.lanes.every((l) => pts(l?.line, 2) && l.width > 0) ? { cells: r.cells.map(P), lanes: r.lanes.map((l) => ({ line: P(l.line), width: l.width })) } : undefined;
};
/** The held mixes that still stand. */
export const heldMixes = (doc: Pick<Doc, 'areaMixes' | 'streets'>): AreaMix[] => doc.areaMixes.filter((m) => doc.streets.some((s) => s.id === m.street));
export const sanitiseAreaMixes = (raw: unknown): AreaMix[] => (Array.isArray(raw) ? raw : []).flatMap((r: Partial<AreaMix> | null) => {
  const mix = cleanMix(r?.mix); return mix && typeof r?.street === 'string' && Number.isFinite(r.at?.x) && Number.isFinite(r.at?.y) ? [{ at: { x: r.at!.x, y: r.at!.y }, mix, street: r.street, ...(r.lanes === 'whole' || r.lanes === 'none' ? { lanes: r.lanes } : {}), ...(Number.isFinite(r.rows) && r.rows! > 0 ? { rows: r.rows! } : {}), ...(cleanArrange(r.arrange) ? { arrange: cleanArrange(r.arrange)! } : {}) }] : [];
});

/** A lot block's own lot mix, where the person set one. */
export const blockMixOf = (n: Pick<ZoneNode, 'program'>): BlockMix | undefined => (n.program?.kind === 'lot_fabric' ? cleanMix(n.program.params?.mix) : undefined);
export const setBlockMix = (root: ZoneNode, id: string, mix: BlockMix | undefined): ZoneNode =>
  updateNode(root, id, (n) => { if (!n.program) return n; const { mix: _, ...params } = n.program.params ?? {}; return { ...n, program: { ...n.program, params: { ...params, ...(mix ? { mix } : {}) } } }; });

/** Give every block the same program. */
export const setAllBlocks = (root: ZoneNode, kind: ProgramKind | null): ZoneNode => ({
  ...root,
  children: root.children.map((c) => (c.kind === 'block' ? { ...c, program: kind ? { kind, params: c.program?.params } : undefined } : c)),
});

/** Set or clear (mode undefined) a zone's compliance mode; blocks inherit from the site. */
export const setZoneMode = (root: ZoneNode, id: string, mode: ComplianceMode | undefined): ZoneNode =>
  updateNode(root, id, (n) => {
    const rules = { ...(n.rules ?? {}) };
    if (mode) rules.mode = mode; else delete rules.mode;
    return { ...n, rules: Object.keys(rules).length ? rules : undefined };
  });

/** Set (value is a number) or clear (null) one rule override on a zone. */
export const setOverride = (root: ZoneNode, id: string, ruleId: string, value: number | null): ZoneNode =>
  updateNode(root, id, (n) => {
    const overrides: Record<string, number> = { ...(n.rules?.overrides ?? {}) };
    if (value === null) delete overrides[ruleId]; else overrides[ruleId] = value;
    const rules = { ...(n.rules ?? {}) };
    if (Object.keys(overrides).length) rules.overrides = overrides; else delete rules.overrides;
    return { ...n, rules: Object.keys(rules).length ? rules : undefined };
  });

/** Which layer set a rule's value: the deepest layer that has it. */
export function overrideSource(layers: readonly { name: string; values: Readonly<Record<string, number>> }[], ruleId: string): { name: string; value: number } | undefined {
  for (let i = layers.length - 1; i >= 0; i--) {
    const v = layers[i]!.values[ruleId];
    if (v !== undefined) return { name: layers[i]!.name, value: v };
  }
  return undefined;
}

// ---- mix ----

export const patchTypology = (mix: LotMix, id: string, patch: Partial<Typology>): LotMix => ({
  ...mix,
  typologies: mix.typologies.map((t) => (t.id === id ? { ...t, ...patch } : t)),
});

export function addTypology(mix: LotMix, kind: Typology['kind']): LotMix {
  const n = mix.typologies.filter((t) => t.kind === kind).length + 1;
  const zoneCode = kind === 'detached' ? 'RD' : kind === 'semi-detached' ? 'RS' : 'RT';
  const label = `${kind === 'detached' ? 'Detached' : kind === 'semi-detached' ? 'Semi-detached' : 'Townhouse'} ${n}`;
  const t: Typology = { id: newId('t'), kind, label, zone: zoneCode, share: 10, ...(kind === 'townhouse' ? { unitsPerRow: { min: 3, max: 6 }, individualDriveway: true } : {}) };
  return { ...mix, typologies: [...mix.typologies, t] };
}

/** Every home type a plan can hold: the mix, then the main street rows where they are on. */
export const planTypes = (doc: Pick<Doc, 'lotMix'> & Partial<Pick<Doc, 'principles'>>): Typology[] => [...doc.lotMix.typologies, ...(doc.principles?.lanes.rows ? [mainRowType(doc.lotMix.typologies)] : [])];

export const removeTypology = (mix: LotMix, id: string): LotMix => ({ ...mix, typologies: mix.typologies.filter((t) => t.id !== id) });

/** What a zone runs with, in the plain form the worker takes. */
export function bindingFor(doc: Pick<Doc, 'zones' | 'zoningId' | 'accessId' | 'engineeringId' | 'settings'>, id: string): Binding {
  const e = effectiveBinding(doc.zones, id, { presetIds: defaultPresetIds(doc), mode: 'as-of-right' });
  return { presetIds: e.presetIds, settings: { ...doc.settings, ...e.settings }, overrides: e.overrides, mode: e.mode };
}

// ---- relief thresholds ----

const clean = (t: ReliefThresholds): ReliefThresholds => {
  const out: ReliefThresholds = {};
  if (t.percent !== undefined) out.percent = t.percent;
  if (t.absolute !== undefined) out.absolute = t.absolute;
  return out;
};

export const setReliefDefault = (r: ReliefSettings, field: keyof ReliefThresholds, value: number | undefined): ReliefSettings =>
  ({ ...r, default: clean({ ...r.default, [field]: value }) });

/** Set one field of a per-rule threshold row (creating the row), or remove the row with `removeReliefRule`. */
export const setReliefRule = (r: ReliefSettings, ruleId: string, field: keyof ReliefThresholds, value: number | undefined): ReliefSettings =>
  ({ ...r, byRule: { ...r.byRule, [ruleId]: clean({ ...(r.byRule[ruleId] ?? {}), [field]: value }) } });

export function removeReliefRule(r: ReliefSettings, ruleId: string): ReliefSettings {
  const byRule = { ...r.byRule };
  delete byRule[ruleId];
  return { ...r, byRule };
}

const finite = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);

/** A saved georeference, or the local default when it is missing, unknown or malformed. */
export function sanitiseGeoref(raw: unknown): ProjectGeoref {
  if (!raw || typeof raw !== 'object') return localGeoref();
  const g = raw as Partial<ProjectGeoref>;
  if (typeof g.crs !== 'string' || !findCrs(g.crs)) return localGeoref();
  const def = findCrs(g.crs)!;
  if (def.kind === 'geographic') return localGeoref(); // degrees cannot be project coordinates
  const out: ProjectGeoref = { crs: def.id };
  const t = g.transform;
  if (t && typeof t === 'object' && t.origin && finite(t.origin.x) && finite(t.origin.y) && finite(t.rotation) && finite(t.scale) && t.scale > 0) {
    out.transform = { origin: { x: t.origin.x, y: t.origin.y }, rotation: t.rotation, scale: t.scale };
  }
  return out;
}
