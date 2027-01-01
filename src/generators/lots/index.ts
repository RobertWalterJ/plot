/**
 * Lot fabric generator (SPEC section 7.3, Phase 8 cutter).
 *
 *  1. Each block is divided among its frontage chains (cells.ts, cutter.ts): every point of the block goes to the
 *     street nearest it, so the lots on both sides of a block share one rear line. A chain too short or too shallow to
 *     front lots of its own becomes the flanking side of the corner lots beside it (or the lots across the block
 *     become through lots where the block is one lot deep); at a corner between two chains that both front lots the
 *     longer one takes the corner square, so its corner lot runs full depth.
 *  2. Each strip is divided equally: as many lots as fit at the typologies' design frontage (the typology furthest
 *     below its mix target first), measured at the front setback where the by-law measures frontage, with a corner
 *     lot widened for its flanking side, and any extra length shared equally. Side lot lines run square to the street
 *     (radial on an arc, so lots round a turning circle are pies) to the strip's rear line.
 *  3. Every lot is checked against the full validity gate as it is cut (frontage, area, shape, building rectangle,
 *     angles, corners, width, street contact, driveway room, depth). If any lot of a strip fails, the strip is cut
 *     again with one lot fewer. There is no repair pass: land no lot can use legally is left as a labelled block,
 *     flagged as an open space candidate or as back land.
 *  4. The building envelope comes from the setbacks on each lot line by its role.
 *
 * Every planning dimension comes from the ruleset or from the design defaults ruleset
 * (rulesets/plot-design-defaults/lot-layout.json). Pure function.
 */
import { reachOf } from './depth.ts';
import {
  bounds, bufferLine, chordLength, closestOnSegment, despike, difference, halfPlane, signedArea, intersection, labelPoint, offset as offsetPolys, pointInPolygon, polygonArea, pt, totalArea, union,
  type Polygon, type Pt,
  centroid,
  steady } from '../../geometry/index.ts';
import { DROPPED } from '../../geometry/width.ts';
import { nearby } from '../../geometry/nearby.ts';
import {
  check, effectiveSettings, resolve, resolveIfApplicable, resolveParameter, type ComplianceMode, type LoadedRuleset, type Requirement,
  type ResolveOptions, type Violation,
} from '../../rules/index.ts';
import { polygonIndex, subtractNear, type PolygonIndex } from '../../geometry/spatial.ts';
import { lotFrontageBy, type WidthLine } from './frontage.ts';
import { cleanRing, DEFAULT_SHAPE_PARAMS, measureShape, minInteriorAngle, type ShapeParams } from './shape.ts';
import { DEFAULT_VALIDITY_PARAMS, HONEST, LARGE_LEFTOVER, LONG_REVIEW, UNREACHED, UNREACHED_LAND, distToRow, fabricFaults, lotFailsGate, lotFaults, withRowReads } from './validity.ts';
import { blockStrips, cutStrip, setbackMeasure, sideAt, type Division, type Strip } from './cutter.ts';
import { solveRun, type RunEdge, type RunKind } from './runDP.ts';
import { cleanOutline, collapseShortEdges, frontageChains, type Chain } from './cells.ts';
import { MIX_SHARES } from '../../principles/mixShares.ts';
import { designDefault } from './designDefaults.ts';
import { narrowestAttached, takesHouse, takesPair } from '../../principles/houses.ts';
import { textHash } from '../../core/textHash.ts';
import { blockZones, LotCache, nearEdges, NotStored, polyText, rowEdges as rowEdgeTexts, rulesKey } from './pieceCache.ts';

export { LotCache, NotStored };

export { DEFAULT_SHAPE_PARAMS, type ShapeParams } from './shape.ts';

export type TypologyKind = 'detached' | 'semi-detached' | 'townhouse';

export interface Typology {
  id: string;
  kind: TypologyKind;
  label?: string;
  /** Zone the typology is placed in (by-law zone code, e.g. RD, RS, RT). */
  zone: string;
  /** Zone label values from the zoning map (0 when absent). */
  labelFrontage?: number;
  labelArea?: number;
  /** Lot Coverage Overlay value (0 when absent). */
  overlayCoverage?: number;
  /** The frontage the designer wants per lot; never below the by-law minimum unless in relief mode. */
  targetFrontage?: number;
  /** Design choice: the lot depth the designer wants (m). Lots run deeper only to meet a rear line within the maximum depth. */
  targetDepth?: number;
  /** Townhouse only: units per row, and whether each unit has its own driveway. */
  unitsPerRow?: { min: number; max: number };
  individualDriveway?: boolean;
  /** Target share in the mix, any positive numbers (normalised). */
  share: number;
}

export type MixBasis = 'units' | 'frontage' | 'lots';

/** What one block is asked for. */
export interface BlockAsk { /** Pieces of one block have one id. */ id: string; /** Shares of its frontage by kind of home, adding up to 1. */ parts: Record<string, number>; /** Decided before: not changed to bring the site to its mix. */ given?: true; /** The kinds of home it has room for. */ takes: readonly string[] }

export interface LotInput {
  blocks: Polygon[];
  /** Right-of-way polygons: block edges facing these are street frontage. */
  row: Polygon[];
  typologies: Typology[];
  mixBasis: MixBasis;
  rules: LoadedRuleset;
  mode: ComplianceMode;
  resolveOptions?: ResolveOptions;
  /** The mix of each part of the land: which part a place is in, and the shares there. Strips are matched to their own part; the shares together make the mix above. */
  bands?: { of: (at: Pt) => number; mixes: readonly Record<string, number>[] };
  /**
   * The programme of each block, in the order of `blocks` (SPEC 26.17): its share of the frontage by kind of home, decided before any lot is cut.
   * A block is then cut against its own share and reads no other block, so an edit to one leaves the rest as they are.
   */
  programme?: readonly BlockAsk[];
  /** Where rows start is read so that a hair's difference in the land does not move it (SPEC 26.17). */
  steady?: boolean;
  /** Lots drawn or pinned by hand; generation works around them. */
  pinned?: Polygon[];
  /** First lot number. */
  startNumber?: number;
  /** Design choice: deepest lot to cut from a street (m). Land beyond it is left as back land. */
  maxLotDepth?: number;
  /** The person fixed that depth: no lot runs past it, and there is no grace. */
  exactDepth?: boolean;
  /** Rows run as deep as it takes to use the land behind them, where the usual depth leaves some (SPEC 27.A2). */
  reach?: boolean;
  /** Design choice: lot depth to aim for (m) where a typology gives none. Defaults to the maximum depth. */
  lotDepth?: number;
  /** Design choice: the deepest a lot may be for its frontage (depth over frontage). Lots are widened to keep within it. */
  maxDepthRatio?: number;
  /** Design choice: lot shape tolerances (necks, spikes, wedges). Not by-law standards; see DEFAULT_SHAPE_PARAMS. */
  shape?: Partial<ShapeParams>;
  /** Design choice: when leftover land is a usable park or walkway block. Not by-law standards; see DEFAULT_OPEN_SPACE_PARAMS. */
  openSpace?: Partial<OpenSpaceParams>;
  /**
   * Open space blocks already laid out beside these blocks (park, conservation or landscape). Land the cutter leaves
   * behind a rear line, along the block's edge, may stay only where it touches one: the caller joins it to that block.
   * Anywhere else a cut that would leave land with no way in is refused.
   */
  openNeighbours?: Polygon[];
  /**
   * Cut each block strip with the whole-run cutter (runDP.ts; docs/proposals/decision.md, Step 1) as well as the
   * split-at-the-middle cutter, keeping the run cutter's division where it is at least as good. Off by default until it
   * meets the Step 1 acceptance measures.
   */
  runCutter?: boolean;
  /**
   * Regular rows (SPEC 7.3): a block face keeps to one kind of home as far as the design run length, its lots all take
   * one standard width, and the width left over goes to the lots at its ends. Where a row cut so does not pass the gate
   * it is divided evenly, as without this.
   */
  regular?: boolean;
  /**
   * Keep semi-detached lots in pairs and townhouse rows at their least length: a lot left out of its group is rebuilt
   * as a detached lot or joined to a lot beside it; a lot neither fixes stays a lot with status 'action' for the person
   * (docs/proposals/decision.md, Step 1 progress). On by default; false turns it off.
   */
  keepGroups?: boolean;
  /**
   * 'defer' skips the search for lots on street land the strips left open (the slow part of a layout, SPEC Phase 14):
   * land the search would try comes back as a remnant with reason PENDING, for a run with 'resolve' (the default) to
   * settle. With no PENDING remnant, the result is the one 'resolve' gives. 'held' takes each block finished where the
   * store holds it so and as 'defer' gives it where not, to show blocks as they are finished elsewhere.
   */
  leftovers?: 'resolve' | 'defer' | 'held';
  /** Finish only this share of the blocks the store does not hold finished, for a run split over several workers. */
  share?: { part: number; of: number };
  /**
   * Finish each block against the first quick cut of the blocks before it, so blocks can be finished side by side by
   * several workers (`share`, `held`). Off, each block follows the finished ones before it, which holds the mix closer.
   */
  sideBySide?: boolean;
  /**
   * A store of finished blocks (pieceCache.ts, SPEC Phase 14): a block whose land, starting mix tally and nearby street
   * edges are unchanged is taken from it, not cut again. The result is the same with or without it.
   */
  cache?: LotCache;
  /** Land that is not lot land (SPEC 21.13): conveyed widenings, reserves and daylight triangles, limit-line areas, through-ways. Taken out of the blocks before lots are cut, so lot areas exclude it. */
  exclusions?: Polygon[];
  /** Regions that constrain buildings, not lots (SPEC 21.13): easements and kept rights-of-way. Lots run over them; building envelopes keep off. */
  buildingKeepClear?: Polygon[];
  /** Rear lanes beside the blocks (SPEC 7.5). A lot line along one is known as such from the first cut, so lots are judged by whether a lane home, with its garage on the lane, stands on them. */
  lanes?: readonly { id: string; polygon: readonly Polygon[] }[];
  /** Public walkways between the blocks. A by-law can ask a wider side yard beside one. */
  walkways?: LotInput['lanes'];
  /** The person's lot line roles (SPEC 4.5): each replaces the role `lotLineRoles` gives the edge of that lot whose middle is at `at`. */
  lotLineOverrides?: LotLineOverride[];
}

/** A user override of one lot line's role, pinned like any hand edit (SPEC 4.5). */
export interface LotLineOverride { lot: string; at: Pt; role: LotLineRole; /** A point inside the lot it was set on. The lot is found by it where given, since lots are numbered again whenever a block before them changes. */ inside?: Pt; /** The land it was set for (app/parcels.ts). */ parcel?: string }
const overrideOn = (o: LotLineOverride, id: string | undefined, land: Polygon) => (o.inside ? pointInPolygon(o.inside, land) : o.lot === id);

/** A lot line with its role and the setback applied to it (SPEC 7.4). `auto` is the role before any override. */
export interface LotLine { a: Pt; b: Pt; role: LotLineRole; auto: LotLineRole; setback: number; open: boolean; /** The rear lane this line runs along (SPEC 7.5). */ lane?: string }

/** How near an override's point must lie to an edge's middle to name that edge (m): a drafting tolerance, not a standard. */
export const OVERRIDE_MATCH = 0.05;

export interface Lot {
  id: string;
  number: number;
  block: number;
  typology: string;
  kind: TypologyKind;
  zone: string;
  polygon: Polygon;
  envelope: Polygon | null;
  /** Each lot line with its role and setback (SPEC 4.5, 7.4). Empty until the envelope is placed. */
  lines: LotLine[];
  /** The building envelope was cut back to keep off an easement or right-of-way (SPEC 21.13). */
  keptClear?: boolean;
  /** Measured as the ruleset's frontage option says. */
  frontage: number;
  /** Measured along the lot centreline. */
  depth: number;
  area: number;
  corner: boolean;
  /**
   * Wraps a reflex corner of its street (a knuckle at an inside bend): it takes the block's corner land behind it, so it
   * is larger than the lots beside it by design and, like a corner lot, is exempt from the neighbour area ratio.
   */
  knuckle?: boolean;
  /**
   * Took in landlocked land at a site corner behind it (a pocket lot): like a knuckle lot it is exempt from the
   * neighbour area ratio, and it stays within the end-lot area target times the median lot of its typology.
   */
  pocket?: boolean;
  /** The last lot of a townhouse row, where the by-law asks it to be wider than the lots inside the row. */
  wideEnd?: true;
  /**
   * Took in street land next to it that no lot could be cut from (maintainer decision 2026-12-22: no leftover land in a
   * block comes before the generator's own size and shape targets). The lot is measured again with the land and meets
   * every by-law rule; its shape and size are for the person to review. Holds the reason shown to them.
   */
  review?: string;
  /**
   * Has the frontage and area of two lots, but no cut tried gave two lots that both pass the gate, so it stays one lot
   * (set by the oversized-lot split). It keeps the mark where land left beside it is joined to it.
   */
  splitRefused?: boolean;
  /** The rear lane behind the lot. */
  lane?: string;
  units: number;
  /** Shaped by hand (SPEC Phase 13): the id of the piece in the project's edits. */
  hand?: string;
  /** The person took on what this lot does not meet as it is: the day they did (SPEC Phase 13). */
  accepted?: string;
  /** Merged with a neighbour that fell below a minimum, or took in a leftover piece. */
  merged: boolean;
  /**
   * Took in leftover land over a sliver but under FOLD_MERGE_SHARE of its own area, so it is not counted as merged.
   * Kept so the earlier counting (merged or folded) can still be reported.
   */
  folded?: boolean;
  /**
   * pass: meets its rules. relief: short of a frontage or area minimum, a deliberate request for relief (SPEC 7.3).
   * action: a lot the generator could not make whole (a semi-detached lot with no partner, a townhouse row too short),
   * kept as a lot with its violation for the person to fix by hand or accept (SPEC 7.3, Phase 13).
   */
  status: 'pass' | 'relief' | 'action';
  requirements: Record<string, Requirement>;
  violations: Violation[];
}

export interface MixRow {
  typology: string;
  target: number;
  achieved: number;
  units: number;
  lots: number;
  frontage: number;
  /** Lots outside the mix (main street rows): no target and no share. */
  beside?: boolean;
}

/**
 * Land in a block that is not a lot: a labelled block for open space, a walkway or later development, or a small remnant.
 * `use` marks a block laid out on purpose: a park block wide enough to use and open to a street, or a walkway
 * joining two streets (see OpenSpaceParams). A block without one is back land.
 */
/** What a block of land that is not lots is for. */
export type LandUse = 'park' | 'walkway' | 'landscape' | 'conservation' | 'commercial' | 'mixed_use' | 'apartment' | 'stacked_townhouse' | 'back_to_back_townhouse' | 'condo_townhouse' | 'school' | 'civic' | 'stormwater' | 'future' | 'undecided';

export interface Remnant { polygon: Polygon; reason: string; kind?: 'block' | 'remnant'; use?: LandUse; /** What a leftover piece with no use could become, for the person to accept or not (SPEC 7.3). It counts as nothing until they do. */ could?: 'park' | 'landscape' | 'walkway'; /** The placed block of the brief this is, by id. */ planned?: string; /** Natural land the person or a hazard keeps, not made by a layout style. */ kept?: true }

/**
 * When a leftover block counts as a deliberate park or walkway block. Generator parameters (design judgement),
 * not by-law standards: see rulesets/OPEN_QUESTIONS.md.
 */
export interface OpenSpaceParams {
  /** A park block is at least this wide wherever it is used, and opens onto a street for at least `accessWidth` (m). */
  parkMinWidth: number;
  /** A walkway block joins two separate street frontages and is at least this wide (m). */
  walkwayMinWidth: number;
  /** Street frontage a park block needs for access (m). */
  accessWidth: number;
  /** Share of the block's area that must lie within the usable width (the rest is ragged edge). */
  minUsableShare: number;
  /** Street frontage, or public walkway width to a street, a conservation or natural heritage block needs for access (m; maintainer-suggested design default, OPEN_QUESTIONS). */
  conservationAccessWidth: number;
}

export const DEFAULT_OPEN_SPACE_PARAMS: OpenSpaceParams = { parkMinWidth: 20, walkwayMinWidth: 6, accessWidth: 6, minUsableShare: 0.85, conservationAccessWidth: 10 };

export interface LotResult {
  lots: Lot[];
  remnants: Remnant[];
  mix: MixRow[];
  /** The programme each block was cut to, by its id, where the blocks have one. */
  programme?: Record<string, Record<string, number>>;
  /** Largest gap between achieved and target share, percentage points. */
  maxMixGap: number;
  metrics: { lots: number; units: number; blockArea: number; lotArea: number; unitsPerHa: number };
  violations: Violation[];
  notes: string[];
}


/** Options carried through lot building: the ruleset resolve options and the shape tolerances. */
type BuildOpts = ResolveOptions & {
  /** The by-law measures a lot that is not square parallel to the chord of its front lot line. */
  chordWidth?: boolean;
  lanes?: LotInput['lanes'];
  walkways?: LotInput['lanes'];
  shape: ShapeParams;
  /** Right-of-way polygons, to confirm a front lot line really faces a street. */
  row: Polygon[];
  /** Building-only keep-clear regions (SPEC 21.13), indexed. */
  keepClear?: PolygonIndex;
};

interface EnvelopeResult { envelope: Polygon | null; lines: LotLine[]; keptClear: boolean; extra: Record<string, Requirement> }

/** What a lot was built from (buildLot's own arguments, plain data), so its envelope can be made again anywhere. */
type Make = [poly: Polygon, sl: Slot, front: Pt[], startSide: [Pt, Pt] | null, endSide: [Pt, Pt] | null, corner: boolean, block: number];
interface Built { lot: Lot; make: Make; envelope: (overrides?: readonly LotLineOverride[]) => EnvelopeResult }
/** A lot as the store of finished blocks keeps it: plain data, so it can pass between workers. */
interface Kept { lot: Lot; make: Make }

interface Sizing { typology: Typology; width: number; module: number; /** How much wider the by-law asks the last lot of a townhouse row to be (m). */ end: number }

/** A lot to place along a strip: its typology and design width, and whether its side walls are open (not shared). */
interface Slot { t: Typology; width: number; group: number; openStart: boolean; openEnd: boolean }

/** A bend toward the block of at least this much (radians) splits its frontage into two chains: a geometric setting. */
const CORNER_TURN = Math.PI / 9;
/** A bend away from the block this tight (m) would split it; reflex corners never do (see blockStrips). */
const REFLEX_RADIUS = 0;
/** Rear lines are simplified within this (m), and made one straight line where they lie within STRAIGHT_REAR of it: drawing tolerances. */
const REAR_TOLERANCE = 0.3;
const STRAIGHT_REAR = 1;
/** Leftover pieces under this area (m²) are the boolean lattice, not land: within the partition tolerance. */
const DUST = DROPPED;
/** A leftover piece narrower on average than the gate's hairline width is a crumb; it joins what it touches within this (m). */
const CRUMB_REACH = 1e-3;
/** A hairline crumb under this area (m²) that nothing can take is the boolean lattice rounding a point off a line: dropped. */
const LATTICE_CRUMB = 1e-4;
/** Rounds of cutting leftover street land afresh (each round cuts what the last left on a street): a search setting. */
const RECUT_ROUNDS = 4;
/** Step (m) between band depths tried when leftover street land is cut afresh: a search setting. */
const BAND_STEP = 2;
/** Lots built with nothing found after which the search for street land left in a block stops. The test sites give the same lots at 1,500 and 4,000; at 500 one loses three. A search setting. */
const SEARCH_TRIALS = 1500;
/** Lots beside a hemmed-in piece tried in a fresh cut with it, nearest first: a search setting. */
const RESHARE_NEIGHBOURS = 3;
/** Most lots taken in with a piece when its side lines are drawn afresh to the back (`relineate`): a search setting. */
const RELINE_NEIGHBOURS = 3;
/** Spacing of the points along the back a side line may end at (m): a search setting. */
const REAR_STEP = 4;
/** Half the width (m) of a tail opened off a band of lots before it is cut: well under any lot width, a search setting. */
const BAND_OPEN = 2;
/** A hole smaller than this (m²) inside a leftover piece is an artefact of the polygon booleans, not land of its own. */
const LATTICE_HOLE = 1e-3;
/** Lengths (in least lot frontages) to average the street's normal over when swinging side lot lines round a turn: a search setting. */
const SWING_WIDTHS = [1, 2] as const;
/** A piece edge within this (m) of the block outline lies along it: a lattice tolerance. */
const EDGE_TOUCH = 1e-3;
/** Change in a block's covered area (m²) allowed when its short edges close up: points a hair off the outline move onto it. A lattice setting. */
const TIDY_AREA = 1e-3;
/** Land a new lot may take from outside the piece it was cut from (m2): the lattice only. */
const SPILL = 1e-3;
/** Edges under this many times the gate's shortest edge close up when a block is tidied, where every lot still passes: a search setting. */
const TIDY_EDGE = 2;
/** Two outline points closer than this (m) are one point of the boolean lattice. */
const LATTICE_POINT = 1e-3;
/** A lot may take land behind it up to this share of the neighbour area allowance (a share of `neighbourArea` less one). */
/** Second pass: an end lot may take landlocked land up to the end-lot area target (times its own area). */
const END_LOT_AREA = designDefault('design.quality.endLotArea');
const LANDLOCKED_SHARE = 0.4;
/** Fewest lots in a run of one typology where a strip takes two (design default, OPEN_QUESTIONS Y20). */
const RUN_MIN = designDefault('design.quality.runMin');
/** Size of the squares of land that are each in one band of the mix (m). A drawing tolerance. */
export const BAND_CELL = 20;
/** A block with no land left to settle takes about this share of the time of one with some: for sharing blocks out evenly, a search setting. */
const QUICK_BLOCK = 0.1;
/** Largest gap between achieved and target mix share, percentage points (design default). */
export const MIX_GAP = designDefault('design.quality.mixGap');
/** A line between two cells too far off square is turned square this many shortest edges past the corner: a geometric setting. */
const PIVOT_EDGES = 2;
/** The angle between two lines, whichever way they run (the units of `turnBetween`). */
const lineAngle = ([a, b]: readonly [Pt, Pt], [c, d]: readonly [Pt, Pt]) => { const t = Math.abs(Math.atan2((b.x - a.x) * (d.y - c.y) - (b.y - a.y) * (d.x - c.x), (b.x - a.x) * (d.x - c.x) + (b.y - a.y) * (d.y - c.y))); return (Math.min(t, Math.PI - t) * 180) / Math.PI; };
const crumb = (q: Polygon) => { const per = q.outer.reduce((s, a, i) => s + len(a, q.outer[(i + 1) % q.outer.length]!), 0); return (2 * polygonArea(q)) / (per || 1) < DEFAULT_VALIDITY_PARAMS.thinWidth; };
/** A lot that fails the gate takes this much more frontage (m) per try, and a run gets this many tries beyond one per lot: search settings. */
const WIDEN_STEP = 1;
const WIDEN_TRIES = 8;
/** How many fewer lots than would fit are tried when a wide lot is cut into a row of another kind: a search setting. */
const OTHER_ROWS = 6;
/** Divisions tried per strip before it is split, and how many times a strip may be halved (a part shorter than two lots is not): search settings. */
const ATTEMPT_BUDGET = 240;
const SPLIT_LEVELS = 6;
/**
 * The whole-run cutter (runDP.ts; docs/proposals/decision.md, Step 1). Search settings, not standards: station spacing
 * along the setback line (m), the weight of one lot against evenness (so a lot more always wins), the most searches per
 * strip, the cost of a change of lot width along a face, how far a failed lot rules out its near copies, and the mix
 * band strengths.
 */
/**
 * How far a lot is grown to find the lots it shares a lot line with when checking semi-detached and townhouse groups
 * (m): a search tolerance, not a standard.
 */
const PARTY_REACH = 0.05;
const RUN_STEP = 0.5;
const RUN_COUNT = 1e6;
const RUN_ROUNDS = 200;
const RUN_SWITCH = 50;
const RUN_FAIL_RADIUS = 1;
/** Mix band strengths tried, in lots per narrowest lot width outside the band. */
const RUN_BAND_WEIGHTS = [2, 1, 0.5];
/** How near a lot line has to lie to the right-of-way boundary to count as on it (m): a drafting tolerance. */
const ON_ROW = 0.03;
/** A stub at the end of a street run shorter than this (m) that turns more than STUB_TURN is a street end beside a side lot line, not front lot line: a drawing tolerance. */
const STUB = 3;
/** Two edges in a row turning less than this (sine) are one straight side: a drawing tolerance. */
const STRAIGHT = 0.01;
const STUB_TURN = Math.PI / 4;
/** An edge running with the lot's depth this closely (cosine) is a side lot line, not a rear one: a drawing setting. */
const SIDE_ALONG = 0.7;
/** Length used to extend construction lines (m). */
const FAR = 1e4;
/** The by-law reading of a lot's lines agrees with the chain reading when their frontages differ by less than this share. A tolerance, not a standard. */
const BYLAW_AGREE = 0.005;
/** Ring points this close to the line farthest from the front are the rear (m): a drawing tolerance. */
const FARTHEST = 1e-3;

const BACK_LAND = 'Back land: no usable street frontage, and Plot found no lot here that passes the loaded rules. Use as a park, walkway or future development block.';
export { LARGE_LEFTOVER, UNREACHED, UNREACHED_LAND };
/** A leftover block that fronts a street but holds no legal lot: shown to the person as an open space candidate. */
/** The largest leftover piece Plot makes a park of by itself, in square lot depths: two rows of lots deep and as wide. */
const LEFTOVER_PARK = 4;
export const LEFTOVER_PARK_BLOCK = 'No use yet. It is open to a street and wide enough for a small park, if you want one here.', LEFTOVER_WALKWAY = 'No use yet. It joins two streets and is wide enough for a walkway, if you want one here.';
export const OPEN_SPACE_CANDIDATE = 'No use yet. It fronts a street, but Plot found no lot here that passes the loaded rules. Change the street layout, or give it a use.';
export const BEHIND_LOTS = 'Land behind the lots, along the edge of the lot block: it joins the open space block beside it.';
export const PENDING = 'Still working: street land with room for a lot, not yet searched for one.';
export const DEEP_REVIEW = 'Runs past the maximum depth to take land behind the lots beside it: check its shape and size.';
export { LONG_REVIEW };
export const NO_HOUSE_REVIEW = 'No house plan fits inside its yards: change its lines, its type, or join it to a lot beside it.';
export const JOINED_REVIEW = 'Took in street land beside it that no lot could be cut from, so no land is left over: check its shape and size.';
export const PARKETTE = 'No use yet: the tip of a block where two streets converge, too narrow for a lot. It could be a parkette. Its streets meet at a point, so the lots beside it are through lots fenced along one street.';
export const UNRESOLVED = 'Unresolved: fronts a street with room for a lot, but Plot found none that passes the loaded rules. One may still exist. Change the street layout or cut it by hand.';
export const NO_PUBLIC_ACCESS = 'Block: wide enough for a park, but no public access (no frontage on a public street and no public walkway block to one).';
export const FUTURE_BLOCK = 'Block held for future development: fronts a public street but is too short or irregular for a lot.';
/** Land left in a block below this (m2) is no reason to run its rows deeper. */
const DEEP_LAND = 20;
/** A lot may run past the maximum lot depth by this share of the target depth (design default, OPEN_QUESTIONS Y15). */
export const ORPHAN_DEPTH_GRACE = designDefault('design.lot.depthGrace');
/** The deepest a row may run: past the usual depth by the grace, and never past one the person fixed. */
const graceOf = (max: number, target: number, exact = false): number => (!Number.isFinite(max) ? Infinity : exact ? max : max + ORPHAN_DEPTH_GRACE * (Number.isFinite(target) ? target : 0));

/**
 * The lot depth the fabric aims for: the deepest target depth among the typologies in the mix,
 * else the design default `lotDepth`, never past the maximum depth. The street proposers use the
 * same depth (SPEC 7.3), so block depth follows the lot typology rather than a pattern preset.
 */
export function designLotDepth(typologies: readonly Pick<Typology, 'share' | 'targetDepth'>[], lotDepth: number | undefined, maxDepth = Infinity): number {
  const depths = typologies.filter((t) => t.share > 0).map((t) => t.targetDepth).filter((d): d is number => typeof d === 'number' && d > 0);
  return Math.min(maxDepth, depths.length ? Math.max(...depths) : lotDepth ?? maxDepth);
}

const len = (a: Pt, b: Pt) => Math.hypot(b.x - a.x, b.y - a.y);
const unit = (v: Pt) => { const l = Math.hypot(v.x, v.y) || 1; return pt(v.x / l, v.y / l); };
function cumulative(pts: readonly Pt[]): number[] { const c = [0]; for (let i = 1; i < pts.length; i++) c.push(c[i - 1]! + len(pts[i - 1]!, pts[i]!)); return c; }

/** Two lot corners closer than this (m) are the same point: shared walls are cut from one line, so this is a lattice tolerance. */
const SAME_POINT = 1e-3;

/**
 * Shares a landlocked piece among the lots it touches: each side line two touching lots share is carried on through
 * the piece, and each part the lines make goes to the lot it touches most. Null when a part touches none of them.
 */
function corridorShares(piece: Polygon, lots: readonly Built[]): { b: Built; part: Polygon[] }[] | null {
  const grown = offsetPolys([piece], SAME_POINT);
  const touching = lots.filter((b) => totalArea(intersection(grown, [b.lot.polygon])) > 0);
  if (touching.length < 2) return null;
  const c = labelPoint(piece);
  let parts: Polygon[] = [piece];
  for (let i = 0; i < touching.length; i++) for (let j = i + 1; j < touching.length; j++) {
    const a = touching[i]!.lot.polygon.outer, bRing = touching[j]!.lot.polygon.outer;
    const common = a.filter((p) => bRing.some((q) => Math.hypot(p.x - q.x, p.y - q.y) <= SAME_POINT));
    if (common.length < 2) continue;
    // The wall's two ends: the far one from the piece is the front, the near one the back.
    let best: [Pt, Pt] | null = null, bestLen = 0;
    for (const p of common) for (const q of common) { const l = Math.hypot(p.x - q.x, p.y - q.y); if (l > bestLen) { bestLen = l; best = [p, q]; } }
    if (!best || bestLen <= SAME_POINT) continue;
    const [p, q] = Math.hypot(best[0].x - c.x, best[0].y - c.y) > Math.hypot(best[1].x - c.x, best[1].y - c.y) ? best : [best[1], best[0]];
    const left = halfPlane(p, q);
    parts = parts.flatMap((x) => [...intersection([x], [left]), ...difference([x], [left])]).filter((x) => polygonArea(x) >= SAME_POINT);
  }
  if (parts.length < 2) return null;
  const by = new Map<Built, Polygon[]>();
  for (const x of parts) {
    const g = offsetPolys([x], SAME_POINT);
    let home: Built | null = null, most = 0;
    for (const b of touching) { const t = totalArea(intersection(g, [b.lot.polygon])); if (t > most) { most = t; home = b; } }
    if (!home) return null;
    by.set(home, [...(by.get(home) ?? []), x]);
  }
  return [...by].map(([b, part]) => ({ b, part }));
}

/**
 * Arc lengths along a strip's front of its reflex corners (the street bending round the block, an inside bend of at
 * least the corner turn): a lot over one is a knuckle lot.
 */
function knuckles(strip: Strip): number[] {
  const F = strip.front, cum = cumulative(F), r = strip.ring;
  let a2 = 0;
  for (let i = 0; i < r.length; i++) { const p = r[i]!, q = r[(i + 1) % r.length]!; a2 += p.x * q.y - q.x * p.y; }
  const out: number[] = [];
  for (let i = 1; i + 1 < F.length; i++) {
    const a = F[i - 1]!, b = F[i]!, c = F[i + 1]!;
    const t = Math.atan2((b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x), (b.x - a.x) * (c.x - b.x) + (b.y - a.y) * (c.y - b.y));
    // The front runs forward round the ring: a turn against the ring's orientation is reflex.
    if (-Math.sign(a2) * t >= CORNER_TURN) out.push(cum[i]!);
  }
  return out;
}

/** Land a block's division wastes, against the lots it makes: each lot's worth of it counts as this many lots. A search setting. */
const WASTE_WEIGHT = 2;
/** What one straight rear line must save (lots, by the score of a block) to be taken over one down the middle: near the middle, and wherever it runs. */
const STRAIGHT_SAVES: readonly ['straight' | 'chord', number][] = [['straight', 1], ['chord', 3]];
/** What a fault between lots (a side line off square, say) counts for in choosing a division, in lots: more than any gain a division brings by it. A search setting. */
const FAULT_WEIGHT = 5;
/** What a lot beside a rear lane that does not reach it counts for, in lots, when ways of dividing the land are compared. A search setting. */
const OFF_LANE = 0.5;
/** A quick division is finished only when it already scores this share of the usual one: a search setting. */
const NEAR_USUAL = 0.75;
/** A street is tried without lots of its own only on a block with this many street faces or fewer: a search setting. */
const FEW_STREETS = 6;
/** A lot line is a slant when it is this long (m) and this far (degrees) from both square and parallel to the lot's street: search settings. */
const SLANT_LONG = 8, SLANT_DEG = 20;
/** A block with this many slanted lots is divided the square way when that leaves none and gives up no more than this many lots for each, with no more land left over: search settings. */
const SLANT_MANY = 2, SLANT_GIVES = 0.75;
/** Other divisions of a block are tried from this badness up (lots): a search setting. */
const BAD_ENOUGH = 0.1;

/** Stations, as shares of a strip's front, where its lot depth is read: a search setting. */
const DEPTH_SAMPLES = [0.2, 0.35, 0.5, 0.65, 0.8];

/**
 * The depth of the lots a strip holds (m): the median length of side lot lines drawn from stations along its front to its
 * back. Its mean depth (area over front length) overstates it round a turning circle, where the rear is much longer than
 * the front, and that would widen every pie lot by the depth-to-width rule. `fallback` where no side line can be drawn.
 */
/**
 * Strip measures that depend only on the strip's shape, kept by that shape (SPEC Phase 14): the leftover search tries
 * the same strip many times, and measuring it cuts it at every metre. Pure, so a kept answer is the answer; the store
 * is emptied when it grows past `STRIP_MEMO_LIMIT` entries.
 */
const STRIP_MEMO_LIMIT = 20000;
/**
 * Lots built and checked are kept up to this many, then the store is emptied (a search setting, not a planning standard).
 * The store only saves work, so emptying it changes no plan; without a limit a large site keeps every lot it ever tried
 * (3.4 GB on the 59 ha site, 0.8 GB with it). The tests lower it to show the plan does not depend on it.
 */
export const LOT_STORE = { limit: 20000 };
const stripMemo = new Map<string, { depth?: number | null; areas?: Map<number, AreaTable>; turns?: { turns: number[]; step: number } }>();
const stripKey = (s: Strip) => {
  const t = (r: readonly Pt[]) => r.map((v) => `${v.x},${v.y}`).join(';');
  return `${t(s.ring)}|${t(s.front)}|${s.start}|${s.end}|${s.startBend}|${s.endBend}|${s.smooth ?? ''}`;
};
const stripEntry = (s: Strip) => {
  const k = stripKey(s);
  let e = stripMemo.get(k);
  if (!e) { if (stripMemo.size >= STRIP_MEMO_LIMIT) stripMemo.clear(); e = {}; stripMemo.set(k, e); }
  return e;
};

function stripDepth(strip: Strip, fallback: number): number {
  const e = stripEntry(strip);
  if (e.depth === undefined) {
    const F = strip.front, L = cumulative(F).at(-1)!;
    const ds: number[] = [];
    for (const f of DEPTH_SAMPLES) {
      const c = cutStrip(strip, [L * f]);
      if (c) ds.push(len(c.sides[0]![0], c.sides[0]![1]));
    }
    ds.sort((a, b) => a - b);
    e.depth = ds.length ? ds[ds.length >> 1]! : null;
  }
  return e.depth === null ? fallback : Math.min(fallback, e.depth);
}

/**
 * How far the side lot lines of a strip turn (degrees) between two stations along its front (m): the angle between the
 * two most apart of the lines drawn from there. Homes that share walls need it near nothing (design.lot.sharedWallTurn).
 */
function turnBetween(strip: Strip, from: number, to: number): number {
  const e = stripEntry(strip);
  if (!e.turns) {
    const cum = cumulative(strip.front), L = cum.at(-1)!, count = Math.max(1, Math.ceil(L / TURN_STEP));
    const turns: number[] = [];
    let was = 0, sum = 0;
    for (let k = 0; k <= count; k++) {
      const n = sideAt(strip, cum, (L * k) / count).n, h = Math.atan2(n.y, n.x);
      if (k) { let d = h - was; d -= 2 * Math.PI * Math.round(d / (2 * Math.PI)); sum += d; }
      was = h;
      turns.push((sum * 180) / Math.PI);
    }
    e.turns = { turns, step: L / count || 1 };
  }
  const { turns, step } = e.turns, last = turns.length - 1;
  let lo = Infinity, hi = -Infinity;
  for (let k = Math.max(0, Math.floor(from / step + 1e-6)); k <= Math.min(last, Math.ceil(to / step - 1e-6)); k++) { lo = Math.min(lo, turns[k]!); hi = Math.max(hi, turns[k]!); }
  return hi > lo ? hi - lo : 0;
}

/** Area of a strip from its start to a side lot line at each station (m²), and its inverse. */
interface AreaTable { total: number; at: (area: number) => number; /** Area from the strip's start to station `s` (m²). */ of: (s: number) => number }

/** Spacing of the stations the turn of a strip's side lot lines is read at (m): a search setting. */
const TURN_STEP = 0.5;

/** Spacing of the stations an area table samples (m): a search setting. */
const AREA_STEP = 1;

/** Share of its outline a block tip has on street (the rest is the side of the lot beside it): a shape setting, not a standard. */
/** The generator's own lot shape rules (not by-law standards): a lot that took in leftover land may break them, for review. */
const SHAPE_RULE = /^lot\.shape\.(?!streetFrontage)/;
/** Two divisions of one piece of land agree when their areas differ by less than this (m²): a computing tolerance, not a standard. */
const SAME_LAND = 0.01;
/** Land of this many typical lots or more is undivided, not left over: it is never joined to one lot. A design setting, not a standard. */
const JOIN_LOTS = 2;
/** A joined lot holds no strip narrower than this (m), such as a hairline along the street in front of the lot beside it. A design setting. */
const JOIN_STRIP = 1;
const TIP_STREET_SHARE = 0.5;

/** Widths a peeled lot is tried at, as multiples of its typology's least frontage: a search setting, not a standard. */
const PEEL_WIDTHS = [1, 1.15, 1.3, 1.5, 1.75];


function areaTable(strip: Strip, L: number): AreaTable {
  const e = stripEntry(strip);
  const m = (e.areas ??= new Map());
  let a = m.get(L);
  if (!a) { a = areaTableOf(strip, L); m.set(L, a); }
  return a;
}

function areaTableOf(strip: Strip, L: number): AreaTable {
  const total = polygonArea({ outer: strip.ring, holes: [] });
  const ss = [0], as = [0];
  const count = Math.max(2, Math.ceil(L / AREA_STEP));
  for (let k = 1; k < count; k++) {
    const st = (L * k) / count;
    const c = cutStrip(strip, [st]);
    if (!c) continue;
    // Never less than at the station before: a side line that folds back adds nothing.
    ss.push(st); as.push(Math.min(total, Math.max(as[as.length - 1]!, polygonArea({ outer: c.pieces[0]!, holes: [] }))));
  }
  ss.push(L); as.push(total);
  return {
    total,
    of: (s) => {
      if (s <= 0) return 0;
      if (s >= L) return total;
      let lo = 0, hi = ss.length - 1;
      while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (ss[mid]! <= s) lo = mid; else hi = mid; }
      const d = ss[hi]! - ss[lo]!;
      return d > 0 ? as[lo]! + ((as[hi]! - as[lo]!) * (s - ss[lo]!)) / d : as[lo]!;
    },
    at: (a) => {
      if (a <= 0) return 0;
      if (a >= total) return L;
      let lo = 0, hi = as.length - 1;
      while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (as[mid]! <= a) lo = mid; else hi = mid; }
      const d = as[hi]! - as[lo]!;
      return d > 0 ? ss[lo]! + ((ss[hi]! - ss[lo]!) * (a - as[lo]!)) / d : ss[lo]!;
    },
  };
}

export function generateLots(input: LotInput): LotResult {
  const it = lotSteps(input);
  for (;;) { const s = it.next(); if (s.done) return s.value; }
}

/**
 * generateLots one block at a time: it yields the number of blocks finished after each, so a caller can stop between
 * blocks (a newer request in the worker) and keep its store of finished blocks (SPEC Phase 14).
 */
/**
 * One finished piece of land, as the step-by-step generator yields it (SPEC Phase 14): how many pieces are done, and the
 * outlines of this piece's lots. A piece's lots do not change once the next piece starts (only their numbers and
 * building envelopes are added at the end), so the outlines can be drawn at once.
 */
export interface LotStep { done: number; lots: { polygon: Polygon; typology: string }[] }

export function* lotSteps(input: LotInput): Generator<LotStep, LotResult, void> {
  const { rules, mode, typologies } = input;
  const keepClear = (input.buildingKeepClear ?? []).filter((p) => p.outer.length >= 3);
  const opts: BuildOpts = { ...(input.resolveOptions ?? {}), shape: { ...DEFAULT_SHAPE_PARAMS, ...input.shape }, row: input.row, ...(input.lanes?.length ? { lanes: input.lanes } : {}), ...(input.walkways?.length ? { walkways: input.walkways } : {}), ...(keepClear.length ? { keepClear: polygonIndex(keepClear) } : {}) };
  const openSpace: OpenSpaceParams = { ...DEFAULT_OPEN_SPACE_PARAMS, ...input.openSpace };
  const notes: string[] = [];
  const rowUnion = union(input.row);
  const active = typologies.filter((t) => t.share > 0);
  const totalShare = active.reduce((s, t) => s + t.share, 0) || 1;
  const target = new Map(typologies.map((t) => [t.id, Math.max(0, t.share) / totalShare]));
  const settings = effectiveSettings(rules, opts.settings);
  const atLotLine = settings.frontageMeasurement === 'front-lot-line';
  if (settings.frontageMeasurement === 'chord-offset') opts.chordWidth = true;
  const relief = mode === 'relief';
  const ruleOnly = { settings: opts.settings };
  const frontSet = Math.max(0, ...active.map((t) => param(rules, 'lot.setback.front.min', { zone: t.zone, typology: t.kind, neighbourAverage: 0 }, mode, opts, t.id).value));
  const maxDepth = input.maxLotDepth ?? Infinity;
  const targetDepth = designLotDepth(typologies, input.lotDepth, maxDepth);
  const ratio = input.maxDepthRatio ?? designDefault('design.lot.depthToWidth');
  const measureSetback = atLotLine ? 0 : widthLineAt(rules, frontSet, opts);
  const frontages = active.map((t) => resolve(rules, 'lot.frontage.min', inputsFor(t), ruleOnly).value);
  const minFrontage = Math.min(...active.map((t, k) => (relief ? Math.min(frontages[k]!, t.targetFrontage ?? frontages[k]!) : frontages[k]!)));
  const rearSet = Math.min(...active.map((t) => resolve(rules, 'lot.setback.rear.min', { zone: t.zone, typology: t.kind, lane: false, lotDepth: Number.isFinite(targetDepth) ? targetDepth : 0 }, ruleOnly).value));
  const minDepth = frontSet + DEFAULT_VALIDITY_PARAMS.buildDepth + rearSet;
  /** How deep a row may run here. A wanted depth, not a limit: a block whose land no row of it reaches is tried again with rows that do (`reachAll`). */
  let graceDepth = graceOf(maxDepth, targetDepth, input.exactDepth);
  const cornerExtra = cornerWidening(active, rules, opts) + designDefault('design.lot.cornerExtra');
  // None where the block has a rear lane: its garages open there, and no driveway crosses the street front.
  let driveway = designDefault('design.lot.drivewayFrontage');
  const drivewayAtStreet = driveway, beside = (poly: Polygon, strips: LotInput['lanes']) => (strips ?? []).filter((l) => totalArea(intersection(offsetPolys([poly], ON_LANE), [...l.polygon])) > 0);
  const widest = designDefault('design.lot.maxWidthFactor');
  const limitRatio = DEFAULT_VALIDITY_PARAMS.neighbourArea;
  const wallTurn = designDefault('design.lot.sharedWallTurn');
  const runLength = input.regular ? designDefault('design.lot.runLength') : 0, widthStep = designDefault('design.lot.widthStep');

  // Blocks, less any pinned lots and land that is not lot land.
  const pieces: { block: number; poly: Polygon }[] = [];
  const exclusions = (input.exclusions ?? []).filter((p) => p.outer.length >= 3);
  input.blocks.forEach((b, bi) => {
    const open = exclusions.length ? subtractNear([b], exclusions) : [b];
    const usable = input.pinned?.length ? difference(open, input.pinned) : open;
    for (const poly of usable) if (polygonArea(poly) >= 1e-6) pieces.push({ block: bi + 1, poly });
  });

  const achieved = new Map<string, number>(typologies.map((t) => [t.id, 0]));
  // With bands, the same tally also counts each band's own, under `band|typology`, so both are kept and put back together.
  const bands = input.bands;
  /** A band's name in the tally, or none. */
  const bandAt = (p: Pt): string => (bands ? `${bands.of(p)}|` : '');
  /** The band of a row: read half a lot in from the middle of its street front, about where its lots are counted (`addTo`). */
  const stripBand = (F: readonly Pt[]): string => {
    if (!bands) return '';
    let left = F.slice(1).reduce((n, b, i) => n + Math.hypot(b.x - F[i]!.x, b.y - F[i]!.y), 0) / 2;
    for (const [i, b] of F.slice(1).entries()) {
      const a = F[i]!, l = Math.hypot(b.x - a.x, b.y - a.y); if (l < left || !l) { left -= l; continue; }
      const u = { x: (b.x - a.x) / l, y: (b.y - a.y) / l }, m = { x: a.x + u.x * left, y: a.y + u.y * left }, d = (Number.isFinite(targetDepth) ? targetDepth : 0) / 2;
      return bandAt([1, -1].map((s) => ({ x: m.x - s * u.y * d, y: m.y + s * u.x * d })).find((q) => !!current && pointInPolygon(q, current)) ?? m);
    }
    return bandAt(F[F.length - 1]!);
  };
  /** What the block being cut is asked for, where each has a programme of its own. Its shares are of frontage, whatever the site's mix is counted by. */
  let own: BlockAsk | null = null;
  const byFront = () => !!own || input.mixBasis === 'frontage', goalOf = (id: string): number => (own ? own.parts[id] ?? 0 : target.get(id) ?? 0);
  /** The share of the lots, where that is what is counted. */
  const goalOfLots = (id: string): number => { if (!own) return target.get(id) ?? 0; const of = (t: Typology) => goalOf(t.id) / (sizeOfKind.get(t.id) || 1), all = active.reduce((n, t) => n + of(t), 0) || 1; return of(active.find((t) => t.id === id)!) / all; };
  const sizeOfKind = new Map(active.map((t, k) => [t.id, Math.max(t.targetFrontage ?? 0, frontages[k]!)]));
  const goalIn = (band: string, id: string): number => (own ? goalOf(id) : band ? bands!.mixes[Number(band.slice(0, -1))]![id] ?? 0 : target.get(id) ?? 0);
  const addTo = (m: Map<string, number>, l: Lot, w: number) => { m.set(l.typology, (m.get(l.typology) ?? 0) + w); if (bands) { const k = bandAt(centroid(l.polygon.outer)) + l.typology; m.set(k, (m.get(k) ?? 0) + w); } };
  /** How far a tally is from its target, in a band or over the site (percentage points). */
  const gapIn = (m: Map<string, number>, band: string) => { const all = active.reduce((x, t) => x + (m.get(band + t.id) ?? 0), 0) || 1; return 100 * Math.max(0, ...active.map((t) => Math.abs((m.get(band + t.id) ?? 0) / all - goalIn(band, t.id)))); };
  const built: Built[][] = pieces.map(() => []);
  const remnants: Remnant[] = [];
  let dropped = 0;

  /**
   * Lots along a strip: one typology for the whole run, as many as fit in `avail` (m). One typology per strip keeps one
   * lot width along a block face (a short width menu, no lone narrow lot between wide ones, SPEC 7.3 quality targets);
   * the mix is met across the strips, each taking the typology, or two in runs, that leaves the site mix closest to target.
   */
  const fillWith = (avail: number, pick: Sizing): Slot[] => {
    const slots: Slot[] = [];
    let s = 0, group = 0;
    for (;;) {
      const n = moduleFor(pick, avail - s);
      if (n <= 0) break;
      for (let k = 0; k < n; k++) {
        const detached = pick.typology.kind === 'detached';
        slots.push({ t: pick.typology, width: pick.width + (k === 0 || k === n - 1 ? pick.end : 0), group, openStart: detached || k === 0, openEnd: detached || k === n - 1 });
      }
      group++;
      s += n * pick.width + (n > 1 ? 2 * pick.end : 0);
    }
    return slots;
  };
  /**
   * Lots along a strip, each run taking the typology furthest behind its share. `straight` says whether a townhouse row
   * between two places along the run (m) would have parallel shared walls: where it would not, as round a turning
   * circle, the row is shorter or another typology is taken.
   */
  const fill = (avail: number, sizing: Sizing[], at: string, straight: (from: number, to: number) => boolean = () => true): Slot[] => {
    const tally = new Map(active.map((t) => [t.id, achieved.get(at + t.id) ?? 0]));
    const slots: Slot[] = [];
    let s = 0, group = 0;
    for (;;) {
      const total = [...tally.values()].reduce((a, v) => a + v, 0);
      const deficit = (t: Typology) => goalIn(at, t.id) - (total ? (tally.get(t.id) ?? 0) / total : 0);
      // The row's walls may end up as far as one lot along from here, once the spare frontage is shared out.
      const room = (z: Sizing, at: number) => {
        const most = moduleFor(z, avail - at);
        if (z.typology.kind !== 'townhouse') return most;
        for (let n = most; n > 0 && n >= (z.typology.unitsPerRow?.min ?? 3); n--) if (straight(at + z.width, at + n * z.width)) return n;
        return 0;
      };
      const pick = sizing.filter((z) => room(z, s) > 0).sort((x, y) => deficit(y.typology) - deficit(x.typology))[0];
      if (!pick) break;
      // A run of RUN_MIN lots or more, in whole modules; a run shorter than that only where the rest of the strip is.
      let n = 0, long = 0;
      // In regular rows a run also goes on to its design length, and past it where what is left would be a short run.
      while (n < RUN_MIN || long < runLength || (runLength > 0 && avail - s - long < runLength / 2)) {
        const m = room(pick, s + long);
        if (m <= 0) break;
        for (let k = 0; k < m; k++) {
          const detached = pick.typology.kind === 'detached';
          slots.push({ t: pick.typology, width: pick.width + (k === 0 || k === m - 1 ? pick.end : 0), group, openStart: detached || k === 0, openEnd: detached || k === m - 1 });
        }
        group++;
        n += m;
        long += m * pick.width + 2 * pick.end;
      }
      tally.set(pick.typology.id, (tally.get(pick.typology.id) ?? 0) + (byFront() ? long : n));
      s += long;
    }
    return slots;
  };

  /** One lot fewer: the last lot, or its whole group where the group would fall below its module. */
  const fewer = (slots: Slot[]): Slot[] => {
    const last = slots[slots.length - 1]!;
    const mates = slots.filter((x) => x.group === last.group);
    const t = last.t;
    const min = t.kind === 'semi-detached' ? 2 : t.kind === 'townhouse' ? (t.unitsPerRow?.min ?? 3) : 1;
    if (mates.length - 1 >= min && t.kind !== 'semi-detached') {
      const out = slots.slice(0, -1);
      out[out.length - 1] = { ...out[out.length - 1]!, openEnd: true, width: last.width };
      return out;
    }
    return slots.filter((x) => x.group !== last.group);
  };

  /** Cut a strip into lots that all pass the gate, with as many lots as allow it; none if no count does. */
  /**
   * Cut a strip into lots that all pass the gate, with as many lots as allow it. Where no count does, an end of the run
   * at a street corner or the end of the frontage (never one beside another strip's lots) may be left out as open land:
   * the lots and the pieces left out, or no lots.
   */
  const solve = (strip: Strip, block: number, holes: Pt[][]): { lots: Built[]; rest: Pt[][] } => {
    const none = { lots: [], rest: [] };
    const F = strip.front, cumF = cumulative(F), L = cumF[cumF.length - 1]!;
    if (!active.length || L <= 1e-6) return none;
    const meas = setbackMeasure(F, measureSetback);
    const ring: Polygon = { outer: strip.ring, holes: [] };
    const depth = stripDepth(strip, polygonArea(ring) / L);
    const sizing = active.map((t) => size(t, depth, ratio, rules, mode, opts));
    const eS = strip.start === 'corner' ? cornerExtra : 0, eE = strip.end === 'corner' ? cornerExtra : 0;
    const areas = areaTable(strip, L);
    const canSkip = [strip.start !== 'side', strip.end !== 'side'];
    const variants: [boolean, boolean][] = [[false, false], [true, false], [false, true], [true, true]].filter(([a, b]) => (!a || canSkip[0]) && (!b || canSkip[1])) as [boolean, boolean][];
    /** The first division that passes, with as many lots as allow it: the typologies in runs by their share, townhouse rows kept to `straight` stretches where given. */
    const divided = (kinds: Sizing[], straight?: (from: number, to: number) => boolean): { lots: Built[]; rest: Pt[][] } | null => {
      let budget = ATTEMPT_BUDGET;
      for (const skip of variants) {
        let slots = fill(meas.length - eS - eE, kinds, stripBand(F), straight);
        while (slots.length > (skip[0] ? 1 : 0) + (skip[1] ? 1 : 0)) {
          const N = slots.length;
          // Equal division first; a lot that fails takes more of the run's spare frontage (an end lot by a curb return or
          // a neck usually needs it), as long as every lot keeps its typology width. Then one lot fewer.
          const extra = slots.map(() => 0);
          let got: { lots: Built[]; rest: Pt[][] } | { at: number; by: number } | { bent: number } | 'too-wide' | null = null;
          // Regular rows first, a lot that fails taking more there too; what they cannot fit is divided evenly.
          if (input.regular) {
            const more = slots.map(() => 0);
            for (let tries = 0; tries <= WIDEN_TRIES; tries++) {
              got = attempt(strip, slots, meas, areas, eS, eE, more, skip, cumF, block, holes, !!straight, true);
              if (got && got !== 'too-wide' && 'lots' in got) return got;
              if (!got || got === 'too-wide' || !('at' in got)) break;
              more[got.at]! += got.by;
            }
          }
          for (let tries = 0; tries <= N + WIDEN_TRIES && budget-- > 0; tries++) {
            got = attempt(strip, slots, meas, areas, eS, eE, extra, skip, cumF, block, holes, !!straight);
            if (!got || got === 'too-wide' || !('at' in got)) break;
            extra[got.at]! += got.by;
          }
          if ((globalThis as any).__rcOn) (globalThis as any).__rc.push(`  solve N=${N} skip=${skip} L=${meas.length.toFixed(1)} depth=${depth.toFixed(1)} got=${got === null ? 'null' : got === 'too-wide' ? got : 'lots' in got ? 'lots' : 'at' in got ? 'at' + got.at : 'bent'}`);
          if (got === 'too-wide') break;
          if (got && 'lots' in got) return got;
          if (budget <= 0) return null;
          // A townhouse row the spread left on a bend gives its place to other homes, or goes where there are none.
          const row = got && 'bent' in got ? got.bent : null;
          if (row !== null) { slots = unrowed(slots, row, kinds, stripBand(F)); continue; }
          slots = fewer(slots);
          dropped++;
        }
      }
      return null;
    };
    const take = (got: { lots: Built[]; rest: Pt[][] } | null) => {
      for (const b of got?.lots ?? []) addTo(achieved, b.lot, weight(b));
      return got ?? none;
    };
    const towns = sizing.filter((z) => z.typology.kind === 'townhouse');
    if (!towns.length || turnBetween(strip, 0, L) <= wallTurn) return take(divided(sizing));
    // The street bends, so the side lot lines fan out. Townhouse rows stand only where it is straight enough for their
    // shared walls to be parallel, and the bend takes the other homes. Lots that fan suit detached houses best, so those
    // alone are used where they make as many lots; else the other homes without townhouses, where they make more. Where
    // townhouses are all there is, a row goes round the bend, for the design review to flag.
    const others = sizing.filter((z) => !towns.includes(z));
    if (!others.length) return take(divided(sizing));
    const straight = (from: number, to: number) => turnBetween(strip, meas.toS(eS + from), meas.toS(eS + to)) <= wallTurn;
    const mixed = divided(sizing, straight);
    // Where no mix of them passes, the strip is better cut in parts (`splitParts`) than filled with a few wide lots.
    if (!mixed) return none;
    const single = others.filter((z) => z.typology.kind === 'detached');
    const apart = single.length ? divided(single) : null;
    // Neither may cost the site its mix: a row that would stand on a straight stretch is given up only while the mix stays near its target.
    const rows = mixed.lots.some((b) => b.lot.kind === 'townhouse'), limit = Math.max(MIX_GAP, mixGapOf(mixed.lots)) + 1e-9;
    if (onBends === 'mix') return take(mixed);
    if (onBends === 'detached' && apart) return take(apart);
    const keeps = (x: { lots: Built[] }) => !rows || mixGapOf(x.lots) <= limit;
    if (apart && apart.lots.length >= mixed.lots.length && keeps(apart)) return take(apart);
    const pairs = divided(others);
    return take(pairs && pairs.lots.length > mixed.lots.length && keeps(pairs) ? pairs : mixed);
  };
  /** What a strip that bends takes while a block is divided another way (`doPiece`): the typology mix, or detached houses; unset, whichever makes most lots. */
  let onBends: 'mix' | 'detached' | undefined;
  /** How far the site mix is from its target (percentage points) with these lots added to those made so far. */
  const mixGapOf = (lots: readonly Built[]): number => {
    const sum = new Map(achieved);
    for (const b of lots) addTo(sum, b.lot, weight(b));
    return gapIn(sum, lots.length ? bandAt(centroid(lots[0]!.lot.polygon.outer)) : '');
  };
  const weight = (b: Built) => (byFront() ? b.lot.frontage : 1);

  /**
   * A strip no division of which passes is split at the middle of its frontage, and each part tried on its own. A part
   * that holds no lot is left as open land only at an end of the strip, never between lots along the street. A block
   * strip (`whole`) is also cut by the whole-run cutter where `runCutter` is set, and the better division kept.
   */
  const solveSplit = (strip: Strip, block: number, holes: Pt[][], whole = false): { lots: Built[]; rest: Pt[][] } => {
    const runOn = !!input.runCutter;
    const gap = (m: Map<string, number>) => gapIn(m, stripBand(strip.front));
    const restore = (m: Map<string, number>) => { achieved.clear(); for (const [k, v] of m) achieved.set(k, v); };
    if (!whole || !runOn) return splitCut(strip, block, holes);
    // Both cutters, and the run cutter's division where it has at least as many lots and keeps the mix as near its
    // target: the old cutter still wins strips the run cutter cuts worse, so no strip loses a lot to the change.
    const before = new Map(achieved);
    const run = cutRun(strip, block, holes);
    const runMix = new Map(achieved);
    restore(before);
    const old = splitCut(strip, block, holes);
    if (!run || run.lots.length < old.lots.length || gap(runMix) > Math.max(MIX_GAP, gap(achieved)) + 1e-9) return old;
    restore(runMix);
    return run;
  };
  const splitCut = (strip: Strip, block: number, holes: Pt[][]): { lots: Built[]; rest: Pt[][] } => {
    const mix = new Map(achieved);
    const parts = splitParts(strip, block, holes, 0);
    // A part that holds no lots stays land on its street (an open space block, or leftover that joins a lot beside it).
    // Lots either side of a split stay within the neighbour area ratio, as lots along one run do: else the later part
    // holds none.
    let prev: Lot | null = null;
    for (const x of parts) {
      if (!x.lots.length) { prev = null; continue; }
      const a = prev, b = x.lots[0]!.lot;
      if (a && a.typology === b.typology && Math.max(a.area, b.area) / (Math.min(a.area, b.area) || 1) > limitRatio + 1e-9) { x.lots = []; x.rest = []; prev = null; continue; }
      prev = x.lots.at(-1)!.lot;
    }
    // The mix counts the lots kept here, not those a part dropped.
    const lots = parts.flatMap((x) => x.lots);
    achieved.clear(); for (const [k, v] of mix) achieved.set(k, v);
    for (const b of lots) addTo(achieved, b.lot, weight(b));
    return { lots, rest: parts.flatMap((x) => (x.lots.length ? x.rest : [x.ring])) };
  };
  const splitParts = (strip: Strip, block: number, holes: Pt[][], level: number): { lots: Built[]; rest: Pt[][]; ring: Pt[] }[] => {
    const got = { ...solve(strip, block, holes), ring: strip.ring };
    if (got.lots.length || level >= SPLIT_LEVELS) return [got];
    const cumF = cumulative(strip.front), L = cumF[cumF.length - 1]!;
    if (L < 2 * minFrontage) return [got];
    const meas = setbackMeasure(strip.front, measureSetback);
    const mid = meas.toS(meas.length / 2);
    const cut = cutStrip(strip, [mid], DEFAULT_VALIDITY_PARAMS.minEdge);
    if (!cut) return [got];
    const P = cut.sides[0]![0];
    const a: Strip = { ...strip, ring: cut.pieces[0]!, front: [...strip.front.filter((_, i) => cumF[i]! < mid - 1e-9), P], end: 'side', endBend: 0 };
    const b: Strip = { ...strip, ring: cut.pieces[1]!, front: [P, ...strip.front.filter((_, i) => cumF[i]! > mid + 1e-9)], start: 'side', startBend: 0 };
    return [...splitParts(a, block, holes, level + 1), ...splitParts(b, block, holes, level + 1)];
  };

  /**
   * One division of a strip: lots of their typology widths, each with an equal share of the spare frontage plus its
   * `extra` (m, at the setback). The lots if all pass the gate; else the first lot that fails and how much wider to try it, null if
   * the division itself fails, 'too-wide' where the lots would be wider than the design allows, or the townhouse row that stands on a bend.
   */
  /**
   * Lots already built and checked in this run, by everything buildLot reads (SPEC Phase 14): the search cuts the same
   * lot many times over (four in five lots on some sites), and building it and checking it against the whole gate are
   * the costly parts of a try. A repeat gets a fresh copy of the lot, so later changes to one never reach another.
   */
  type Checked = { built: Built; env?: EnvelopeResult; faults: Map<boolean, number> };
  const checked = new Map<string, Checked>();
  /** Lots built so far, and the count when the last search began or found something: after SEARCH_TRIALS more with nothing found, the search for the rest of a block stops. */
  let trials = 0, foundAt = 0;
  const tired = () => trials - foundAt > SEARCH_TRIALS;
  const pts = (r: readonly Pt[]) => r.map((v) => `${v.x},${v.y}`).join(';');
  /** A stored lot's envelope, its lot built again the first time it is asked for. */
  const envelopeOf = (make: Make): Built['envelope'] => { let made: Built | null = null; return (o) => (made ??= buildLot(...make, rules, mode, opts, measureSetback)).envelope(o); };
  const lotCopy = (b: Built): Built => ({ envelope: b.envelope, make: b.make, lot: { ...b.lot, violations: [...b.lot.violations], requirements: { ...b.lot.requirements }, lines: [...b.lot.lines] } });
  const buildChecked = (poly: Polygon, sl: Slot, front: Pt[], startSide: [Pt, Pt] | null, endSide: [Pt, Pt] | null, corner: boolean, block: number): { b: Built; c: Checked } => {
    const key = [pts(poly.outer), ...poly.holes.map(pts), sl.t.id, sl.openStart, sl.openEnd, pts(front), startSide ? pts(startSide) : '-', endSide ? pts(endSide) : '-', corner, block].join('|');
    let c = checked.get(key);
    if (!c) { trials++; if (checked.size >= LOT_STORE.limit) checked.clear(); c = { built: buildLot(poly, sl, front, startSide, endSide, corner, block, rules, mode, opts, measureSetback), faults: new Map() }; checked.set(key, c); }
    return { b: lotCopy(c.built), c };
  };
  /** The first townhouse row (its group) whose shared walls are not parallel, with the lots divided at these stations; null if none. */
  const bentRow = (strip: Strip, slots: readonly Slot[], stations: readonly number[]): number | null => {
    for (let k = 0; k < slots.length; k++) {
      if (slots[k]!.t.kind !== 'townhouse' || !slots[k]!.openStart) continue;
      let end = k;
      while (!slots[end]!.openEnd && end + 1 < slots.length) end++;
      if (end - k >= 2 && turnBetween(strip, stations[k]!, stations[end - 1]!) > wallTurn) return slots[k]!.group;
    }
    return null;
  };
  /** The run with a townhouse row's place given to homes that stand apart or in pairs, as many as its width holds. */
  const unrowed = (slots: readonly Slot[], row: number, kinds: readonly Sizing[], band: string): Slot[] => {
    const at = slots.findIndex((x) => x.group === row), old = slots.filter((x) => x.group === row), wide = old.reduce((s, x) => s + x.width, 0);
    const made = fill(wide, kinds.filter((z) => z.typology.kind !== 'townhouse'), band);
    const out = [...slots.slice(0, at), ...made.map((x) => ({ ...x, group: slots.length + x.group + row + 1 })), ...slots.slice(at + old.length)];
    const ids = new Map<number, number>();
    return out.map((x) => { if (!ids.has(x.group)) ids.set(x.group, ids.size); return { ...x, group: ids.get(x.group)! }; });
  };
  const attempt = (strip: Strip, slots: Slot[], meas: ReturnType<typeof setbackMeasure>, areas: AreaTable, eS: number, eE: number, extra: number[], skip: readonly [boolean, boolean], cumF: number[], block: number, holes: Pt[][], keepStraight: boolean, steps = false): { lots: Built[]; rest: Pt[][] } | { at: number; by: number } | { bent: number } | null | 'too-wide' => {
    const N = slots.length;
    const spare = meas.length - eS - eE - slots.reduce((s, x) => s + x.width, 0);
    if (spare < -1e-9) { RCD('   null: spare'); return null; }
    // No lot more than the design multiple of its typology width: a run that only fewer, wider lots would fit is open space.
    if (slots.some((x) => x.width + spare / N > widest * x.width + 1e-9)) return 'too-wide';
    const share = (spare - extra.reduce((s, x) => s + x, 0)) / N;
    if (share < -1e-9 || slots.some((x, k) => x.width + share + extra[k]! > widest * x.width + 1e-9)) { RCD('   null: share'); return null; }
    // Regular rows: every lot is its kind's width and a whole number of standard steps, the same along a run of one kind.
    // A run goes up a step while there is width over for all of it, the longest first, and the two end lots take the rest.
    const step = steps ? Math.floor(share / widthStep + 1e-9) * widthStep : share, up = slots.map(() => 0);
    let over = steps ? (share - step) * N : 0;
    if (over) {
      const runs: number[][] = [];
      slots.forEach((x, k) => { if (k && x.t.id === slots[k - 1]!.t.id) runs[runs.length - 1]!.push(k); else runs.push([k]); });
      for (const r of runs.sort((a, b) => b.length - a.length || a[0]! - b[0]!)) {
        if (over < r.length * widthStep - 1e-9 || r.some((k) => slots[k]!.width + step + widthStep + extra[k]! > widest * slots[k]!.width + 1e-9)) continue;
        for (const k of r) up[k] = widthStep;
        over = Math.max(0, over - r.length * widthStep);
      }
    }
    const endOver = (k: number) => (!over ? 0 : N === 1 ? over : (k === 0 || k === N - 1) ? (eS > 0) === (eE > 0) ? over / 2 : (k === 0) === (eS > 0) ? over : 0 : 0);
    if (over && slots.some((x, k) => x.width + step + up[k]! + endOver(k) + extra[k]! > widest * x.width + 1e-9)) return 'too-wide';
    const widths = slots.map((x, k) => x.width + step + up[k]! + endOver(k) + extra[k]! + (k === 0 ? eS : 0) + (k === N - 1 ? eE : 0));
    // Stations by area: each lot's share of the strip's area is its share of the frontage, so lots along a strip of
    // changing depth stay alike in area; then held to each lot's least frontage (its typology width, corner widening
    // and any widening it asked for included), forward and back.
    const total = widths.reduce((a, x) => a + x, 0);
    const least = slots.map((x, k) => x.width + extra[k]! + (k === 0 ? eS : 0) + (k === N - 1 ? eE : 0));
    const us: number[] = [];
    let w = 0;
    for (let k = 0; k + 1 < N; k++) { w += widths[k]!; us.push(steps ? w : meas.toU(areas.at((areas.total * w) / total))); }
    // Each lot also keeps the driveway length of street outside the curb returns: measured along the street, which a
    // reflex corner of the frontage makes much shorter than the setback line round it.
    const drive = relief ? 0 : driveway, L0 = cumF[cumF.length - 1]!;
    for (let k = 0; k + 1 < N; k++) {
      const sa = Math.max(k ? meas.toS(us[k - 1]!) : 0, strip.startBend);
      us[k] = Math.max(us[k]!, (k ? us[k - 1]! : 0) + least[k]!, meas.toU(Math.min(L0, sa + drive)));
    }
    for (let k = N - 2; k >= 0; k--) {
      const sb = Math.min(k + 1 < N - 1 ? meas.toS(us[k + 1]!) : L0, L0 - strip.endBend);
      us[k] = Math.min(us[k]!, (k + 1 < N - 1 ? us[k + 1]! : meas.length) - least[k + 1]!, meas.toU(Math.max(0, sb - drive)));
    }
    if (us.some((x, k) => x - (k ? us[k - 1]! : 0) < least[k]! - 1e-6) || (N > 1 && meas.length - us[N - 2]! < least[N - 1]! - 1e-6)) { RCD('   null: stations'); return null; }
    const stations = us.map((x) => meas.toS(x));
    const bent = keepStraight ? bentRow(strip, slots, stations) : null;
    if (bent !== null) return { bent };
    const cut = cutStrip(strip, stations, DEFAULT_VALIDITY_PARAMS.minEdge);
    if (!cut) { RCD('   null: cutStrip'); return null; }
    const L = cumF[cumF.length - 1]!;
    const out: Built[] = [], rest: Pt[][] = [], memos: Checked[] = [];
    const left = (k: number) => (k === 0 && skip[0]) || (k === N - 1 && skip[1]);
    for (let k = 0; k < N; k++) {
      const sa = k === 0 ? 0 : stations[k - 1]!, sb = k === N - 1 ? L : stations[k]!;
      const ring = cut.pieces[k]!;
      // A piece left out stays open land on the street: it keeps at least the access width of frontage.
      if (left(k)) { if (sb - sa < openSpace.accessWidth - 1e-9) return null; rest.push(ring); continue; }
      // The lot's own front: the strip's street line between its two stations.
      const front = [k === 0 ? strip.front[0]! : cut.sides[k - 1]![0], ...strip.front.filter((_, i) => cumF[i]! > sa + 1e-9 && cumF[i]! < sb - 1e-9), k === N - 1 ? strip.front[strip.front.length - 1]! : cut.sides[k]![0]];
      const corner = (k === 0 && strip.start === 'corner') || (k === N - 1 && strip.end === 'corner');
      // Driveway room: the lot meets its street outside the curb returns for at least the design length.
      const clear = Math.min(sb, L - strip.endBend) - Math.max(sa, strip.startBend);
      if (clear < driveway - 1e-9 && !relief) return { at: k, by: WIDEN_STEP };
      let poly: Polygon = { outer: ring, holes: [] };
      if (holes.length) { const cutHoles = difference([poly], holes.map((h) => ({ outer: h, holes: [] }))); if (cutHoles.length !== 1) { RCD('   null: holes'); return null; } poly = cutHoles[0]!; }
      const { b, c } = buildChecked(poly, slots[k]!, front, k > 0 ? cut.sides[k - 1]! : null, k < N - 1 ? cut.sides[k]! : null, corner, block);
      memos.push(c);
      const knuckle = knuckles(strip).some((c) => c > sa + 1e-6 && c < sb - 1e-6);
      if (knuckle) b.lot.knuckle = true;
      if (b.lot.depth > graceDepth + 0.05) { RCD('   null: depth ' + b.lot.depth.toFixed(1)); return null; }
      if (!corner && !knuckle && b.lot.frontage > 0 && b.lot.depth / b.lot.frontage > ratio + 1e-9 && !relief) return { at: k, by: WIDEN_STEP };
      out.push(b);
    }
    // Neighbours of one typology along the run stay within the design area ratio (corner lots aside): the smaller one widens, by about
    // what brings the pair within it.
    const at = (k: number) => out[k - (skip[0] ? 1 : 0)]!;
    const isCorner = (k: number) => (k === 0 && strip.start === 'corner') || (k === N - 1 && strip.end === 'corner') || !!at(k).lot.knuckle || !!at(k).lot.wideEnd;
    for (let k = 0; k + 1 < N; k++) {
      if (left(k) || left(k + 1) || isCorner(k) || isCorner(k + 1) || slots[k]!.t.id !== slots[k + 1]!.t.id) continue;
      const a = at(k).lot.area, b = at(k + 1).lot.area, r = Math.max(a, b) / (Math.min(a, b) || 1);
      if (r > limitRatio + 1e-9) {
        const small = a < b ? k : k + 1;
        return { at: small, by: Math.max(WIDEN_STEP / 2, (widths[small]! * (r / limitRatio - 1)) / 2) };
      }
    }
    // A wall moved to meet a corner of the rear line can lean against the rest of its townhouse row. Where only
    // townhouses are asked for, a row round a turning circle turns with the street.
    for (let k = 0; k + 1 < N; k++) {
      if (slots[k]!.t.kind !== 'townhouse' || slots[k]!.openEnd) continue;
      const first = cut.sides[k]!;
      for (let j = k + 1; j + 1 < N && !slots[j]!.openEnd; j++) if (lineAngle(first, cut.sides[j]!) > wallTurn && (keepStraight || turnBetween(strip, stations[k]!, stations[j]!) <= wallTurn)) return keepStraight ? { bent: slots[k]!.group } : { at: j, by: WIDEN_STEP };
    }
    // Regular rows set their side lines by width alone, so one can land where the street line turns: it moves along to stand square.
    if (input.regular) {
      const skew = fabricFaults(out.map((b, i) => ({ ...b.lot, id: `${i}` })), input.row).find((f) => f.kind === 'skewed-side');
      if (skew) return { at: Number(skew.ref) + (skip[0] ? 1 : 0), by: WIDEN_STEP };
    }
    // The full gate, envelope and all, last: it costs the most.
    for (let k = 0; k < N; k++) {
      if (left(k)) continue;
      const b = at(k), c = memos[k - (skip[0] ? 1 : 0)]!;
      // The gate reads the lot as built, its envelope and whether it is a knuckle lot (set above): remembered by those.
      // The envelope is made only for a lot that passes every other check: a lot with a fault fails whatever its envelope.
      const kn = !!b.lot.knuckle;
      let n = c.faults.get(kn);
      if (n === undefined) { n = lotFailsGate(b.lot, input.row, {}, relief, () => (c.env ??= b.envelope()).envelope) ? 1 : 0; c.faults.set(kn, n); }
      if (n) { RCD(`   gate: ${n} fault(s)`); return { at: k, by: WIDEN_STEP }; }
    }
    return { lots: out, rest };
  };

  /**
   * The whole-run cutter (docs/proposals/decision.md, Step 1): the division of a strip with the most lots that all pass
   * the gate, found as a shortest path over stations along the setback line (runDP.ts). Every typology is in the one
   * search, each given a band of the frontage that moves the site toward its mix. Lots first, then even lot areas; open land only where
   * no lot passes, so a frontage with room for a wider lot gets one rather than a lot and a leftover. Null where the search
   * gives up (the old division is tried then).
   */
  const cutRun = (strip: Strip, block: number, holes: Pt[][]): { lots: Built[]; rest: Pt[][] } | null => {
    const F = strip.front, cumF = cumulative(F), L = cumF[cumF.length - 1]!;
    if (!active.length || L <= 1e-6) return { lots: [], rest: [] };
    const meas = setbackMeasure(F, measureSetback), Lu = meas.length;
    const ring: Polygon = { outer: strip.ring, holes: [] };
    const depth = stripDepth(strip, polygonArea(ring) / L);
    const areas = areaTable(strip, L), ends = byPosition(rules);
    const eS = strip.start === 'corner' ? cornerExtra : 0, eE = strip.end === 'corner' ? cornerExtra : 0;
    const sizing = active.map((t) => size(t, depth, ratio, rules, mode, opts));
    const sized = ends || sizing.some((z) => z.end > 0);
    const sMemo = new Map<number, number>(), aMemo = new Map<number, number>();
    const sAt = (u: number) => { let v = sMemo.get(u); if (v === undefined) { v = u <= 1e-9 ? 0 : u >= Lu - 1e-9 ? L : meas.toS(u); sMemo.set(u, v); } return v; };
    const aAt = (u: number) => { let v = aMemo.get(u); if (v === undefined) { v = areas.of(sAt(u)); aMemo.set(u, v); } return v; };
    // Every typology in one search: a kind per lot group (towns one per row length), each tied to its sizing.
    const kinds: RunKind[] = [];
    const sizeOf = new Map<string, Sizing>();
    for (const z of sizing) {
      const t = z.typology;
      sizeOf.set(t.id, z);
      const counts = t.kind === 'townhouse' ? Array.from({ length: Math.max(0, z.module - (t.unitsPerRow?.min ?? 3) + 1) }, (_, i) => (t.unitsPerRow?.min ?? 3) + i) : [z.module];
      for (const k of counts) if (k > 0) { const w = z.width + (2 * z.end) / k; kinds.push({ id: t.id, lots: k, minWidth: w, maxWidth: widest * w }); }
    }
    if (!kinds.length) return { lots: [], rest: [] };
    const narrowest = Math.min(...kinds.map((k) => k.minWidth));
    // Stations: a lattice from the start, and whole lot groups from each end (corner widening from the start), so an
    // exact fit is always a candidate.
    const st: number[] = [];
    for (let u = RUN_STEP; u < Lu; u += RUN_STEP) st.push(u);
    for (const k of kinds) for (let u = k.lots * k.minWidth, i = 0; u < Lu && i < 400; u += k.lots * k.minWidth, i++) st.push(u + eS, Lu - u - eE, u, Lu - u);
    const gapPerM = RUN_COUNT / narrowest;
    const made = new Map<string, Built[]>();
    const verdict = new Map<string, boolean>();
    const keyE = (a: number, b: number, k: RunKind) => `${a.toFixed(6)}|${b.toFixed(6)}|${k.id}#${k.lots}`;
    // Mix bands: each typology's share of the frontage, wider lots first, sized so the strip brings the site toward its
    // mix (a typology behind its share gets more). A lot outside its band pays per metre, so a mixed strip is cut in
    // runs of one typology, as a street is, rather than at either extreme.
    const here = stripBand(F), got = active.reduce((x, t) => x + (achieved.get(here + t.id) ?? 0), 0);
    const want = new Map(active.map((t) => {
      const tg = goalIn(here, t.id), now = got ? (achieved.get(here + t.id) ?? 0) / got : tg;
      return [t.id, Math.max(0, 2 * tg - now) * (byFront() ? 1 : sizeOf.get(t.id)!.width)];
    }));
    const wantAll = [...want.values()].reduce((x, v) => x + v, 0) || 1;
    const band = new Map<string, [number, number]>();
    for (let at = 0, i = 0, order = [...sizing].sort((x, y) => y.width - x.width); i < order.length; i++) {
      const w = (Lu * want.get(order[i]!.typology.id)!) / wantAll;
      band.set(order[i]!.typology.id, [at, at + w]);
      at += w;
    }
    let bandWeight = 0;
    const outside = (a: number, b: number, id: string) => { const [lo, hi] = band.get(id)!; return b - a - Math.max(0, Math.min(b, hi) - Math.max(a, lo)); };
    const cost = (a: number, b: number, k: RunKind | null) => {
      // Open land never ends a run beside another strip's lots (as in solve): it would be land with no way in. Each
      // stretch of it is at least a lot wide, unless it is the whole strip, so no sliver is left between lots.
      if (!k) {
        if ((a <= 1e-9 && strip.start === 'side') || (b >= Lu - 1e-9 && strip.end === 'side')) return Infinity;
        if (b - a < narrowest - 1e-9 && !(a <= 1e-9 && b >= Lu - 1e-9)) return Infinity;
        return gapPerM * (b - a);
      }
      const need = k.lots * k.minWidth + (a <= 1e-9 ? eS : 0) + (b >= Lu - 1e-9 ? eE : 0);
      if (b - a < need - 1e-9) return Infinity;
      // A townhouse row's shared walls are near a lot in from each end: none where the street turns between them.
      if (k.lots > 2 && b - a > 2 * k.maxWidth && turnBetween(strip, sAt(a + k.maxWidth), sAt(b - k.maxWidth)) > wallTurn) return Infinity;
      const ref = sizeOf.get(k.id)!.width * depth || 1;
      const ar = aAt(b) - aAt(a);
      return -RUN_COUNT * k.lots + bandWeight * outside(a, b, k.id) + k.lots * (ar / k.lots / ref) ** 2;
    };
    const build = (a: number, b: number, k: RunKind): Built[] | null => {
      const z = sizeOf.get(k.id)!, t = z.typology;
      const sa = sAt(a), sb = sAt(b);
      // Sub-stations of a group: equal shares of its area.
      const A0 = areas.of(sa), A1 = areas.of(sb);
      const inner: number[] = [];
      // Where the by-law asks more of an end or corner lot, that lot takes the larger share.
      const need = Array.from({ length: k.lots }, (_, i) => (sized ? z.width + (i === 0 || i === k.lots - 1 ? z.end : 0) + (i === 0 && sa <= 1e-6 ? eS : 0) + (i === k.lots - 1 && sb >= L - 1e-6 ? eE : 0) : 1));
      const all = need.reduce((x, v) => x + v, 0);
      for (let i = 1, sum = 0; i < k.lots; i++) { sum += need[i - 1]!; inner.push(areas.at(A0 + ((A1 - A0) * sum) / all)); }
      const cuts = [...(sa > 1e-6 ? [sa] : []), ...inner, ...(sb < L - 1e-6 ? [sb] : [])];
      if (cuts.some((x, i) => i && x <= cuts[i - 1]! + 1e-6)) return null;
      if (t.kind === 'townhouse' && inner.length > 1 && turnBetween(strip, inner[0]!, inner.at(-1)!) > wallTurn) return null;
      const cut = cutStrip(strip, cuts, DEFAULT_VALIDITY_PARAMS.minEdge);
      if (!cut) return null;
      const off = sa > 1e-6 ? 1 : 0;
      const bounds = [sa, ...inner, sb];
      const out: Built[] = [];
      for (let i = 0; i < k.lots; i++) {
        const ia = off + i - 1, ib = off + i; // side line indices in cut.sides
        const lsa = bounds[i]!, lsb = bounds[i + 1]!;
        const front = [ia >= 0 ? cut.sides[ia]![0] : F[0]!, ...F.filter((_, j) => cumF[j]! > lsa + 1e-9 && cumF[j]! < lsb - 1e-9), ib < cut.sides.length ? cut.sides[ib]![0] : F[F.length - 1]!];
        const corner = (lsa <= 1e-6 && strip.start === 'corner') || (lsb >= L - 1e-6 && strip.end === 'corner');
        const clear = Math.min(lsb, L - strip.endBend) - Math.max(lsa, strip.startBend);
        if (clear < driveway - 1e-9 && !relief) return null;
        let poly: Polygon = { outer: cut.pieces[off + i]!, holes: [] };
        if (holes.length) { const ch = difference([poly], holes.map((h) => ({ outer: h, holes: [] }))); if (ch.length !== 1) return null; poly = ch[0]!; }
        const detached = t.kind === 'detached';
        const slot: Slot = { t, width: z.width, group: 0, openStart: detached || i === 0, openEnd: detached || i === k.lots - 1 };
        const lot = buildLot(poly, slot, front, ia >= 0 ? cut.sides[ia]! : null, ib < cut.sides.length ? cut.sides[ib]! : null, corner, block, rules, mode, opts, measureSetback);
        const knuckle = knuckles(strip).some((c) => c > lsa + 1e-6 && c < lsb - 1e-6);
        if (knuckle) lot.lot.knuckle = true;
        if (lot.lot.depth > graceDepth + 0.05) return null;
        if (!corner && !knuckle && lot.lot.frontage > 0 && lot.lot.depth / lot.lot.frontage > ratio + 1e-9 && !relief) return null;
        if (lotFailsGate(lot.lot, input.row, {}, relief, () => lot.envelope().envelope)) return null;
        out.push(lot);
      }
      return out;
    };
    // A lot's verdict holds across searches (only the band weight changes between them).
    const validate = (a: number, b: number, k: RunKind): boolean => {
      const key = keyE(a, b, k);
      let v = verdict.get(key);
      if (v === undefined) { const got = build(a, b, k); v = !!got; verdict.set(key, v); if (got) made.set(key, got); }
      return v;
    };
    // Neighbours of one typology along the run stay within the design area ratio (corner and knuckle lots aside).
    const check = (edges: readonly RunEdge[]): RunEdge[] => {
      for (let i = 0; i + 1 < edges.length; i++) {
        const e1 = edges[i]!, e2 = edges[i + 1]!;
        if (!e1.kind || !e2.kind || e1.kind.id !== e2.kind.id) continue;
        const x = made.get(keyE(e1.a, e1.b, e1.kind))!.at(-1)!.lot, y = made.get(keyE(e2.a, e2.b, e2.kind))![0]!.lot;
        if (x.corner || y.corner || x.knuckle || y.knuckle || x.wideEnd || y.wideEnd) continue;
        if (Math.max(x.area, y.area) / (Math.min(x.area, y.area) || 1) > limitRatio + 1e-9) return [x.area < y.area ? e1 : e2];
      }
      return [];
    };
    // The site mix gap (percentage points) with this strip's lots added to those made so far.
    const shares = (lots: Built[]) => {
      const sum = new Map(achieved);
      for (const b of lots) addTo(sum, b.lot, weight(b));
      return sum;
    };
    // Search with the bands from strong (a lot outside its band is worth nothing) to weak; keep the division with the most lots among those within MIX_GAP of
    // the target (or as close to it as any search came).
    const tried: { edges: RunEdge[]; lots: Built[]; gap: number }[] = [];
    for (const w of RUN_BAND_WEIGHTS) {
      bandWeight = (w * RUN_COUNT) / narrowest;
      const r = solveRun({ length: Lu, stations: st, kinds, cost, switchCost: RUN_SWITCH, validate, check, maxRounds: RUN_ROUNDS, failRadius: RUN_FAIL_RADIUS });
      if (!r) continue;
      const lots = r.edges.filter((e) => e.kind).flatMap((e) => made.get(keyE(e.a, e.b, e.kind!))!);
      const gap = gapIn(shares(lots), here);
      tried.push({ edges: r.edges, lots, gap });
    }
    if (!tried.length) return null;
    const near = Math.max(MIX_GAP, Math.min(...tried.map((x) => x.gap))) + 1e-9;
    const pick = tried.filter((x) => x.gap <= near).sort((x, y) => y.lots.length - x.lots.length || x.gap - y.gap)[0]!;
    if (!pick.lots.length) return { lots: [], rest: [] };
    // Open land: each run of open edges as one piece on the street.
    const rest: Pt[][] = [];
    for (let i = 0; i < pick.edges.length; i++) {
      if (pick.edges[i]!.kind) continue;
      let j = i;
      while (j + 1 < pick.edges.length && !pick.edges[j + 1]!.kind) j++;
      const sa = sAt(pick.edges[i]!.a), sb = sAt(pick.edges[j]!.b);
      const cut = cutStrip(strip, [...(sa > 1e-6 ? [sa] : []), ...(sb < L - 1e-6 ? [sb] : [])], DEFAULT_VALIDITY_PARAMS.minEdge);
      if (!cut) return null;
      rest.push(cut.pieces[sa > 1e-6 ? 1 : 0]!);
      i = j;
    }
    for (const b of pick.lots) addTo(achieved, b.lot, weight(b));
    return { lots: pick.lots, rest };
  };

  const settingsFor = (poly: Polygon) => chainRules(poly.outer, { graceDepth, maxDepth, targetDepth, minDepth, minFrontage, steady: input.steady });

  // ---- Leftover frontage to lots, and oversized lots split (SPEC 7.3) --------------------------------------------
  const reqOf = (t: Typology) => {
    const fr = resolve(rules, 'lot.frontage.min', inputsFor(t), ruleOnly).value;
    return { frontage: fr, area: resolve(rules, 'lot.area.min', { ...inputsFor(t), frontageRequired: fr }, ruleOnly).value };
  };
  const reqs = new Map(active.map((t) => [t.id, reqOf(t)]));
  const leastFrontage = Math.min(...active.map((t) => reqs.get(t.id)!.frontage));
  const leastArea = Math.min(...active.map((t) => reqs.get(t.id)!.area));
  const loneOrder = [...active].sort((a, b) => Number(b.kind === 'detached') - Number(a.kind === 'detached') || reqs.get(a.id)!.frontage - reqs.get(b.id)!.frontage);
  /** Keep the mix tally the strips fill against in step with lots made or removed here. */
  const tally = (b: Built, sign: 1 | -1) => addTo(achieved, b.lot, sign * weight(b));
  /** The site mix gap (percentage points) with these lots added (by typology id), and as it stands. */
  const gapWith = (add: readonly string[], remove: readonly string[] = []): number => {
    const all = built.flat();
    const count = (id: string) => all.filter((b) => b.lot.typology === id).length + add.filter((x) => x === id).length - remove.filter((x) => x === id).length;
    const total = active.reduce((a, t) => a + count(t.id), 0) || 1;
    return 100 * Math.max(0, ...active.map((t) => Math.abs(count(t.id) / total - goalOfLots(t.id))));
  };
  /** An outline that runs out along a line and back almost along itself: a hair of land beside another lot, or two parts joined by one. */
  const hasSpur = (q: Polygon) => offsetPolys([q], -JOIN_STRIP / 2).length !== 1;
  /** Adding these lots keeps the mix within MIX_GAP, or no further from target than it is. */
  /**
   * A merge is refused if the grown lot fails the gate, or if it makes the lot's sharpest corner worse than the
   * shape rule allows (buildLot's lot.shape.angle.min). The gate spares a lot's rear point; the shape rule does not,
   * so without this a merge could leave a spike that breaks the rule with no violation recorded.
   */
  const mergeBad = (x: Built, polygon: Polygon, envelope: Polygon | null | undefined): boolean => {
    if (hasSpur(polygon)) return true;
    if (lotFailsGate({ ...x.lot, polygon, envelope } as never, input.row, {}, relief)) return true;
    const after = minInteriorAngle(cleanRing(polygon.outer), opts.shape.minEdgeForAngle);
    if (after >= opts.shape.minAngleDeg - 1e-9) return false;
    return after < minInteriorAngle(cleanRing(x.lot.polygon.outer), opts.shape.minEdgeForAngle) - 1e-9;
  };
  /**
   * A landlocked piece divided among the lots along it by carrying their side lines through it (corridorShares), as the
   * outlines each changed lot ends up with, or null. Where a side line comes out within the least edge length of a corner
   * already there, the points are drawn together as one, on every lot that has them, so no lot is left a short jog. Kept
   * only where every changed lot passes the gate and the lots still cover the same land with no overlap.
   */
  const fanShares = (piece: Polygon, lots: readonly Built[]): { b: Built; polygon: Polygon }[] | null => {
    const shares = corridorShares(piece, lots);
    if (!shares || shares.length < 2) return null;
    const now = new Map<Built, Polygon>();
    for (const { b, part } of shares) {
      const u = union([b.lot.polygon], part);
      if (u.length !== 1 || u[0]!.holes.length > b.lot.polygon.holes.length) return null;
      now.set(b, u[0]!);
    }
    const near = (p: Pt, q: Pt) => Math.hypot(p.x - q.x, p.y - q.y);
    const least = DEFAULT_VALIDITY_PARAMS.minEdge;
    const land = [...lots.map((b) => b.lot.polygon), piece], area = land.reduce((t, x) => t + polygonArea(x), 0);
    // Edges the lots had before (a street arc is drawn in short chords) are left alone: only a new one is closed up.
    const had = (e: [Pt, Pt]) => lots.some((b) => { const o = b.lot.polygon.outer; return o.some((p, i) => { const q = o[(i + 1) % o.length]!; return (near(p, e[0]) <= SAME_POINT && near(q, e[1]) <= SAME_POINT) || (near(p, e[1]) <= SAME_POINT && near(q, e[0]) <= SAME_POINT); }); });
    const snap = (from: Pt, to: Pt, set: Map<Built, Polygon>) => {
      const next = new Map(set);
      for (const b of lots) {
        const x = set.get(b) ?? b.lot.polygon;
        if (!x.outer.some((p) => near(p, from) <= SAME_POINT)) continue;
        const outer = x.outer.map((p) => (near(p, from) <= SAME_POINT ? to : p)).filter((p, i, all) => near(p, all[(i + 1) % all.length]!) > SAME_POINT);
        next.set(b, { outer, holes: x.holes });
      }
      return next;
    };
    const whole = (set: Map<Built, Polygon>) => {
      const all = lots.map((b) => set.get(b) ?? b.lot.polygon);
      return Math.abs(all.reduce((t, x) => t + polygonArea(x), 0) - area) < SAME_LAND && Math.abs(totalArea(union(all)) - area) < SAME_LAND;
    };
    const fits = (set: Map<Built, Polygon>) => [...set].every(([b, x]) => !mergeBad(b, x, b.envelope().envelope));
    if (fits(now) && whole(now)) return [...now].map(([b, polygon]) => ({ b, polygon }));
    let set = now;
    for (let round = 0; round < shares.length; round++) {
      const news = [...set.values()].flatMap(({ outer }) => outer.map((p, i): [Pt, Pt] => [p, outer[(i + 1) % outer.length]!])).filter((e) => near(e[0], e[1]) < least && !had(e));
      const next = news.flatMap(([p, q]) => [snap(p, q, set), snap(q, p, set)]).find(whole);
      if (!next) return null;
      set = next;
      if (fits(set)) return [...set].map(([b, polygon]) => ({ b, polygon }));
    }
    return null;
  };
  // The mix is a target. Land that would be left over for the sake of it is searched again with the mix set aside.
  let mixAside = false, mixRefused = false;
  const mixOk = (add: readonly string[], remove: readonly string[] = []) => {
    const ok = input.mixBasis !== 'units' || mixAside || gapWith(add, remove) <= Math.max(MIX_GAP, gapWith([])) + 1e-9;
    if (!ok) mixRefused = true;
    return ok;
  };
  /** The site mix gap is within MIX_GAP, or no worse than `before` (units basis only, as `mixOk`). */
  const mixHolds = (before: number) => {
    const ok = input.mixBasis !== 'units' || mixAside || gapWith([]) <= Math.max(MIX_GAP, before) + 1e-9;
    if (!ok) mixRefused = true;
    return ok;
  };
  /** Typologies for a lot on its own, the one furthest behind its mix target first (detached first on a tie). */
  const lone = (): Typology[] => {
    const all = built.flat();
    const count = (id: string) => all.filter((b) => b.lot.typology === id).reduce((a, b) => a + weight(b), 0);
    const total = active.reduce((a, t) => a + count(t.id), 0) || 1;
    const behind = (t: Typology) => goalOf(t.id) - count(t.id) / total;
    return [...loneOrder].sort((a, b) => behind(b) - behind(a) || loneOrder.indexOf(a) - loneOrder.indexOf(b));
  };
  /**
   * A lot measured from a free polygon: its longest run on a street is its front, and a front that turns a street corner
   * makes a corner lot. `through`: a second run on a street, apart from the first. `wall`: the lot line its house shares
   * with the lot beside it. Not judged. Null with no front to read.
   */
  const measureFree = (poly: Polygon, t: Typology, block: number, oneStreet = false, wall?: { p: Pt; d: Pt }): { b: Built; through: boolean } | null => {
    let ring = poly.outer;
    if (signedArea(ring) < 0) ring = [...ring].reverse();
    const n = ring.length;
    const on = ring.map((a, i) => fronts(a, ring[(i + 1) % n]!, input.row));
    if (on.every(Boolean) || !on.some(Boolean)) { DBGW('front all/none'); return null; }
    // Runs of front edges, as vertex index lists, starting after an edge that is not on a street.
    const first = on.findIndex((x) => !x);
    const runs: number[][] = [];
    for (let k = 1; k <= n; k++) {
      const i = (first + k) % n;
      if (!on[i]) continue;
      const prev = (i - 1 + n) % n;
      if (!on[prev] || !runs.length) runs.push([i]);
      runs[runs.length - 1]!.push((i + 1) % n);
    }
    const runLen = (r: number[]) => r.slice(1).reduce((s2, v, k) => s2 + len(ring[r[k]!]!, ring[v]!), 0);
    runs.sort((a, b) => runLen(b) - runLen(a));
    const best = runs[0]!;
    const front = best.map((i) => ring[i]!);
    const before = ring[(best[0]! - 1 + n) % n]!, after = ring[(best[best.length - 1]! + 1) % n]!;
    const through = runs.length > 1 && runLen(runs[1]!) >= DEFAULT_VALIDITY_PARAMS.minStreetContact;
    // A front that turns a street corner makes a corner lot.
    const heading = (p: Pt, q: Pt) => Math.atan2(q.y - p.y, q.x - p.x);
    const turned = front.length > 2 ? Math.abs(Math.atan2(Math.sin(heading(front[front.length - 2]!, front[front.length - 1]!) - heading(front[0]!, front[1]!)), Math.cos(heading(front[front.length - 2]!, front[front.length - 1]!) - heading(front[0]!, front[1]!)))) : 0;
    const corner = turned >= CORNER_TURN;
    const onWall = (q: Pt) => !!wall && Math.abs((q.x - wall.p.x) * wall.d.y - (q.y - wall.p.y) * wall.d.x) <= SAME_POINT;
    const b = buildLot({ outer: ring, holes: poly.holes }, { t, width: runLen(best), group: 0, openStart: !(onWall(front[0]!) && onWall(before)), openEnd: !(onWall(front[front.length - 1]!) && onWall(after)) }, front, [front[0]!, before], [front[front.length - 1]!, after], corner, block, rules, mode, opts, measureSetback);
    // A short lot on two streets: its two side lines meet at its inside corner, so the two streets together read as no
    // width at all. It fronts one of them, as every corner lot does, and flanks the other.
    if (oneStreet && corner && !through && b.lot.violations.some((v) => v.ruleId === 'lot.frontage.min')) {
      const own = frontageChains(cleanOutline(ring), input.row, settingsFor({ outer: ring, holes: [] })).filter((c) => c.start.kind === 'corner' || c.end.kind === 'corner');
      for (const c of own.sort((x, y) => cumulative(y.pts).at(-1)! - cumulative(x.pts).at(-1)!)) {
        const w = cumulative(c.pts).at(-1)!;
        const one = buildLot({ outer: ring, holes: poly.holes }, { t, width: w, group: 0, openStart: true, openEnd: true }, c.pts, c.start.kind === 'corner' ? null : [front[0]!, before], c.end.kind === 'corner' ? null : [front[front.length - 1]!, after], true, block, rules, mode, opts, measureSetback);
        if (!one.lot.violations.length && one.envelope().envelope) return { b: one, through };
      }
    }
    return { b, through };
  };
  /** A lot from a free polygon, legal and through the whole gate, or null. */
  const freeLot = (poly: Polygon, t: Typology, block: number, oneStreet = false, wall?: { p: Pt; d: Pt }): Built | null => {
    const m = measureFree(poly, t, block, oneStreet, wall);
    if (!m) return null;
    const { b, through } = m;
    // A through lot is not made here.
    if (through) { DBGW('through'); return null; }
    if (!relief && b.lot.violations.length) { DBGW('viol ' + b.lot.violations.map((v) => v.ruleId + ':' + Number(v.provided).toFixed?.(1)).join(',')); return null; }
    if (b.lot.depth > graceDepth + 0.05) { DBGW('deep ' + b.lot.depth.toFixed(1) + '>' + graceDepth.toFixed(1)); return null; }
    { const lf = lotFaults({ ...b.lot, envelope: b.envelope().envelope }, input.row, {}, relief); if (lf.length) { DBGW('faults ' + lf.map((f: any) => f.kind ?? f.ruleId ?? JSON.stringify(f).slice(0, 60)).join(',')); return null; } }
    if (hasSpur(b.lot.polygon)) { DBGW('spur'); return null; }
    return b;
  };
  const touching = (q: Polygon, list: Built[]) => {
    const grown = offsetPolys([q], CRUMB_REACH);
    return list.map((b) => ({ b, touch: totalArea(intersection(grown, [b.lot.polygon])) })).filter((x) => x.touch > 0).sort((a, b) => b.touch - a.touch).map((x) => x.b);
  };
  const medianArea = (t: string) => { const a = built.flat().filter((o) => o.lot.typology === t).map((o) => o.lot.area).sort((x, y) => x - y); return a[a.length >> 1] ?? 0; };
  /** Two pieces of a polygon either side of the line through p along d, each one piece, or null. */
  const halves = (poly: Polygon, p: Pt, d: Pt): [Polygon, Polygon] | null => {
    const a = pt(p.x - d.x * FAR, p.y - d.y * FAR), b = pt(p.x + d.x * FAR, p.y + d.y * FAR);
    const l = intersection([poly], [halfPlane(a, b)]).filter((q) => polygonArea(q) > DUST), r = intersection([poly], [halfPlane(b, a)]).filter((q) => polygonArea(q) > DUST);
    return l.length === 1 && r.length === 1 ? [l[0]!, r[0]!] : null;
  };
  /** Cut lines square to a lot's street, at shares of its front: the middle first. */
  const cuts = (b: Built, shares: readonly number[]): { p: Pt; d: Pt }[] => {
    const ring = b.lot.polygon.outer;
    const n = ring.length;
    const front: [Pt, Pt][] = [];
    for (let i = 0; i < n; i++) if (fronts(ring[i]!, ring[(i + 1) % n]!, input.row)) front.push([ring[i]!, ring[(i + 1) % n]!]);
    const total = front.reduce((s2, [a, c]) => s2 + len(a, c), 0);
    return shares.flatMap((sh) => {
      let s2 = sh * total;
      for (const [a, c] of front) {
        const l = len(a, c);
        if (s2 <= l) { const u = unit(pt(c.x - a.x, c.y - a.y)); return [{ p: pt(a.x + u.x * s2, a.y + u.y * s2), d: pt(-u.y, u.x) }]; }
        s2 -= l;
      }
      return [];
    });
  };
  const SHARES = [0.5, 0.45, 0.55, 0.4, 0.6, 0.35, 0.65];
  const exempt = (l: Lot) => l.corner || !!l.knuckle || !!l.pocket || !!l.wideEnd;
  const besideLot = (x: Lot, y: Lot) => x.polygon.outer.filter((a) => y.polygon.outer.some((q) => Math.hypot(a.x - q.x, a.y - q.y) <= SAME_POINT)).length >= 2;
  /** Would these new lots stand over the neighbour area ratio beside a lot of their typology in the list? */
  const uneven = (list: readonly Built[], made: readonly Built[]) => made.some((m) => !exempt(m.lot) && list.some((o) => o !== m && !exempt(o.lot) && o.lot.typology === m.lot.typology && besideLot(m.lot, o.lot)
    && Math.max(m.lot.area, o.lot.area) / (Math.min(m.lot.area, o.lot.area) || 1) > limitRatio + 1e-9));
  /** Would these new lots bring a fabric fault (a side line off square, uneven neighbours, too many lots behind) on themselves or the lots beside them? */
  const fabricBad = (list: readonly Built[], made: readonly Built[]) => {
    const watch = new Set(list.filter((o) => made.includes(o) || made.some((m) => besideLot(m.lot, o.lot))).map((o) => list.indexOf(o)));
    return fabricFaults(list.map((b, i) => ({ ...b.lot, id: `k${i}` })), input.row).some((f) => f.kind !== 'through-lots' && f.ref.split(' ').some((r) => watch.has(Number(r.slice(1)))));
  };
  /** A lot made from leftover land that stands over the neighbour area ratio is a pocket lot within the end-lot area target, or not made. */
  const settle = (list: readonly Built[], b: Built): boolean => {
    if (!uneven([...list, b], [b])) return true;
    if (b.lot.area > END_LOT_AREA * medianArea(b.lot.typology) + 1e-9) return false;
    b.lot.pocket = true; return true;
  };
  /** A piece cut by lines square to the chord of its longest street run at the run's two ends: the part between, and the rest. */
  const squared = (q: Polygon): { lot: Polygon; rest: Polygon[] }[] => {
    let ring = q.outer;
    if (signedArea(ring) < 0) ring = [...ring].reverse();
    const n = ring.length;
    const on = ring.map((a, i) => fronts(a, ring[(i + 1) % n]!, input.row));
    const first = on.findIndex((x) => !x);
    if (first < 0) return [];
    let best: Pt[] = [], cur: Pt[] = [];
    const lenOf = (r: Pt[]) => r.slice(1).reduce((s2, v, k) => s2 + len(r[k]!, v), 0);
    for (let k = 1; k <= n; k++) {
      const i = (first + k) % n;
      if (on[i]) { if (!cur.length) cur = [ring[i]!]; cur.push(ring[(i + 1) % n]!); }
      else { if (lenOf(cur) > lenOf(best)) best = cur; cur = []; }
    }
    if (lenOf(cur) > lenOf(best)) best = cur;
    if (best.length < 2) return [];
    const a = best[0]!, b = best[best.length - 1]!;
    const u = unit(pt(b.x - a.x, b.y - a.y)), nv = pt(-u.y, u.x);
    const band: Polygon = { outer: [pt(a.x - nv.x * FAR, a.y - nv.y * FAR), pt(b.x - nv.x * FAR, b.y - nv.y * FAR), pt(b.x + nv.x * FAR, b.y + nv.y * FAR), pt(a.x + nv.x * FAR, a.y + nv.y * FAR)], holes: [] };
    const inside = intersection([q], [band]).filter((x) => polygonArea(x) > DUST).sort((x, y) => polygonArea(y) - polygonArea(x));
    if (!inside.length) return [];
    // A straight rear line at the depth of each corner past the shallowest legal depth, shallowest first; and none.
    const depthOf = (p: Pt) => (p.x - a.x) * nv.x + (p.y - a.y) * nv.y;
    const depths = [...new Set(inside[0]!.outer.map(depthOf).filter((d) => d >= minDepth && d <= graceDepth).map((d) => Math.round(d * 1e3) / 1e3))].sort((x, y) => x - y);
    const out: { lot: Polygon; rest: Polygon[] }[] = [];
    for (const d of [...depths, Infinity]) {
      const cutAt = Number.isFinite(d) ? intersection([inside[0]!], [halfPlane(pt(b.x + nv.x * d, b.y + nv.y * d), pt(a.x + nv.x * d, a.y + nv.y * d))]).filter((x) => polygonArea(x) > DUST) : [inside[0]!];
      if (cutAt.length !== 1) continue;
      const rest = difference([q], [cutAt[0]!]).filter((x) => polygonArea(x) > DUST);
      if (rest.length) out.push({ lot: cutAt[0]!, rest });
    }
    return out;
  };
  /** Land a lot beside a leftover piece and the piece shared afresh by a line square to the street; or the piece alone. */
  /**
   * A block's lots and leftover land, with the short edges between them collapsed the same in every ring (SPEC 7.3).
   * Where cells met a bulb or a corner, a side line can start a hair off the street and leave a hairline jog or spike
   * in the leftover beside it, which no lot could then take. A vertex moves onto its neighbour in every ring that has
   * it, so the partition holds exactly; the change is kept only where every lot it touches still passes the gate.
   */
  const tidyBlock = (block: Polygon, list: Built[], rest: { q: Polygon }[]) => {
    if ((globalThis as any).__noTidy || block.holes.length || !rest.length || list.some((b) => b.lot.polygon.holes.length) || rest.some((r) => r.q.holes.length)) return;
    const rings = [...list.map((b) => b.lot.polygon.outer), ...rest.map((r) => r.q.outer)];
    const after = collapseShortEdges(rings, block.outer, TIDY_EDGE * DEFAULT_VALIDITY_PARAMS.minEdge, { near: true, areaTol: TIDY_AREA, slide: true }).map(unspiked);
    const D = (globalThis as any).__lotDbg; const nchg = rings.filter((r, i) => r.length !== after[i]!.length || r.some((p, j) => p.x !== after[i]![j]?.x || p.y !== after[i]![j]?.y)).length;
    if (D) D.push({ tidy: nchg, rings: rings.length, bad: after.filter((r) => r.length < 3).length });
    if (after.length !== rings.length || after.some((r) => r.length < 3)) return;
    const k = (p: Pt) => `${p.x},${p.y}`;
    const same = (a: readonly Pt[], b: readonly Pt[]) => a.length === b.length && a.every((p, i) => k(p) === k(b[i]!));
    const was = list.map((b) => ({ polygon: b.lot.polygon, area: b.lot.area }));
    let ok = true;
    list.forEach((b, i) => {
      if (!ok || same(rings[i]!, after[i]!)) return;
      const polygon = { outer: after[i]!, holes: [] };
      { const lf = lotFaults({ ...b.lot, polygon, envelope: b.envelope().envelope }, input.row, {}, relief); if (lf.length || mergeBad(b, polygon, b.envelope().envelope)) { if (D) D.push({ tidyReject: lf.map((f) => f.kind + ' ' + f.detail).join('; ') }); ok = false; return; } }
      b.lot.polygon = polygon; b.lot.area = polygonArea(polygon);
    });
    const changed = list.filter((b, i) => b.lot.polygon !== was[i]!.polygon);
    if (ok && changed.length && fabricBad(list, changed)) ok = false;
    if (!ok) { list.forEach((b, i) => { b.lot.polygon = was[i]!.polygon; b.lot.area = was[i]!.area; }); return; }
    rest.forEach((r, i) => { r.q = { outer: after[list.length + i]!, holes: [] }; });
  };
  /** Each piece joins open land it touches (it stays open land), else a lot of `trial` that still passes the whole gate; all or none. */
  const homePieces = (pieces: readonly Polygon[], trial: readonly Built[], opens: { q: Polygon }[], self: Polygon, undo: (() => void)[]): boolean => pieces.every((piece) => {
    const grown = offsetPolys([piece], CRUMB_REACH);
    for (const o of opens) {
      if (o.q === self || totalArea(intersection(grown, [o.q])) <= 0) continue;
      const u = union([o.q], [piece]);
      if (u.length !== 1 || u[0]!.holes.length > o.q.holes.length) continue;
      const was = o.q; o.q = u[0]!; undo.push(() => { o.q = was; });
      return true;
    }
    return touching(piece, [...trial]).some((x) => {
      const u = union([x.lot.polygon], [piece]);
      if (u.length !== 1 || u[0]!.holes.length > x.lot.polygon.holes.length) return false;
      if (mergeBad(x, u[0]!, x.envelope().envelope)) return false;
      const was = { polygon: x.lot.polygon, area: x.lot.area, merged: x.lot.merged };
      undo.push(() => { x.lot.polygon = was.polygon; x.lot.area = was.area; x.lot.merged = was.merged; });
      x.lot.polygon = u[0]!; x.lot.area = polygonArea(u[0]!); x.lot.merged = true;
      return true;
    });
  });
  /** The longest run of street edges of a ring, counter-clockwise, as a strip front; null without one. */
  const frontOf = (ring: Pt[]): Pt[] | null => {
    const n = ring.length;
    const on = ring.map((a, i) => fronts(a, ring[(i + 1) % n]!, input.row));
    const first = on.findIndex((x) => !x);
    if (first < 0) return null;
    let best: Pt[] = [], cur: Pt[] = [];
    const lenOf = (r: Pt[]) => r.slice(1).reduce((s2, v, k) => s2 + len(r[k]!, v), 0);
    for (let k = 1; k <= n; k++) {
      const i = (first + k) % n;
      if (on[i]) { if (!cur.length) cur = [ring[i]!]; cur.push(ring[(i + 1) % n]!); } else { if (lenOf(cur) > lenOf(best)) best = cur; cur = []; }
    }
    if (lenOf(cur) > lenOf(best)) best = cur;
    return best.length >= 2 ? best : null;
  };
  /**
   * A piece no lot could be cut from is divided together with the lots beside it along the street, as a drafter
   * would: the side lines start at points along the street and each runs back to whatever point of the true rear
   * boundary suits it, within the side line angle limit, so the lots between them use the land up. Neighbours are taken
   * in a few at a time, nearest first. Kept only with no fewer lots, each through the whole gate and the fabric.
   */
  const relineate = (piece: Polygon, list: Built[], block: number): boolean => {
    const joinsUp = (ps: Polygon[]) => { const u = ps.length > 1 ? union(ps) : ps; return u.length === 1 && !u[0]!.holes.some((h) => Math.abs(signedArea(h)) >= LATTICE_HOLE) ? despike({ outer: u[0]!.outer, holes: [] }) : null; };
    const ccw = (q: Polygon) => (signedArea(q.outer) < 0 ? [...q.outer].reverse() : [...q.outer]);
    const runOf = (q: Polygon) => frontOf(ccw(q));
    const fronting = list.map((b) => ({ b, run: runOf(b.lot.polygon) })).filter((x): x is { b: Built; run: Pt[] } => !!x.run);
    const meets = (p: Pt, q: Pt) => len(p, q) <= LATTICE_POINT;
    // The run of land being divided, left to right along the street: the piece where it fronts, and lots either side.
    type Slot = { b: Built | null; run: Pt[] };
    const own = runOf(piece);
    const grown = offsetPolys([piece], CRUMB_REACH);
    const starts: Slot[][] = own ? [[{ b: null, run: own }]]
      : fronting.filter(({ b }) => totalArea(intersection(grown, [b.lot.polygon])) > 0).slice(0, RESHARE_NEIGHBOURS).map((x) => [x]);
    const before = list.map((b) => b.lot);
    const gap0 = gapWith([]);
    for (const start of starts) for (let more = own ? 1 : 0; more <= RELINE_NEIGHBOURS; more++) for (let left = 0; left <= more; left++) {
      const slots = [...start];
      const extend = (end: 0 | 1) => {
        const at = end ? slots.at(-1)!.run.at(-1)! : slots[0]!.run[0]!;
        const x = fronting.find((f) => !slots.some((s) => s.b === f.b) && meets(end ? f.run[0]! : f.run.at(-1)!, at));
        if (x) { if (end) slots.push(x); else slots.unshift(x); }
        return !!x;
      };
      let whole = true;
      for (let k = 0; k < left && whole; k++) whole = extend(0);
      for (let k = left; k < more && whole; k++) whole = extend(1);
      if (!whole) continue;
      const taken = slots.flatMap((s) => (s.b ? [s.b] : []));
      const parts = [piece, ...taken.map((b) => b.lot.polygon)], land = joinsUp(parts);
      // Tidying the outline may not move it into the land beside it.
      if (!land || totalArea(difference([land], parts)) >= LATTICE_CRUMB) continue;
      const ring = ccw(land), front = frontOf(ring);
      if (!front) continue;
      const cum = cumulative(front), L = cum.at(-1)!;
      if (Math.abs(L - slots.reduce((t, s) => t + cumulative(s.run).at(-1)!, 0)) > DEFAULT_VALIDITY_PARAMS.minEdge) continue;
      const i1 = ring.indexOf(front.at(-1)!), back: Pt[] = [];
      for (let k = 0; k <= ring.length - front.length + 1; k++) back.push(ring[(i1 + k) % ring.length]!);
      const cumBack = cumulative(back);
      const typeOf = (b: Built) => active.find((t) => t.id === b.lot.typology)!;
      const fresh = lone().find((t) => mixOk([t.id])) ?? loneOrder[0]!;
      const kinds = slots.map((s) => (s.b ? typeOf(s.b) : fresh)), kept = taken.map(typeOf);
      const stations = slots.slice(0, -1).reduce<number[]>((a, s) => [...a, (a.at(-1) ?? 0) + cumulative(s.run).at(-1)!], []);
      const even = (n: number) => Array.from({ length: n - 1 }, (_, k) => (L * (k + 1)) / n);
      const tries: { at: number[]; types: Typology[] }[] = own ? [{ at: stations, types: kinds }, { at: even(kinds.length), types: kinds }, { at: even(kept.length), types: kept }] : [{ at: stations, types: kept }, { at: even(kept.length), types: kept }];
      for (const { at, types } of tries) {
        if (types.length < 2 || L / types.length < leastFrontage * DEFAULT_VALIDITY_PARAMS.narrowWidthShare) continue;
        const lots = drawSides({ front, cum, back, cumBack, at, types }, block);
        if (!lots) continue;
        const others = list.filter((b) => !taken.includes(b));
        if (lots.some((b) => !settle([...others, ...lots.filter((x) => x !== b)], b)) || fabricBad([...others, ...lots], lots)) continue;
        for (const b of taken) { list.splice(list.indexOf(b), 1); tally(b, -1); }
        list.push(...lots);
        for (const b of lots) tally(b, 1);
        if (mixHolds(gap0)) return true;
        for (const b of lots) tally(b, -1);
        for (const b of taken) tally(b, 1);
        const was = new Map(list.concat(taken).map((b) => [b.lot, b]));
        list.length = 0;
        for (const l of before) list.push(was.get(l)!);
      }
    }
    return false;
  };
  /**
   * The best way to run side lines from the given street stations to the back of a stretch of land: each lot legal and
   * through the gate, areas as even as they come (a path through the rear points each line can reach). Null without one.
   */
  const drawSides = (s: { front: Pt[]; cum: number[]; back: Pt[]; cumBack: number[]; at: number[]; types: Typology[] }, block: number): Built[] | null => {
    const { front, cum, back, cumBack, at, types } = s;
    const ring = [...front, ...back.slice(1, -1)];
    const on = (line: Pt[], c: number[], x: number) => { let i = 1; while (i < c.length - 1 && c[i]! < x) i++; const t = (x - c[i - 1]!) / (c[i]! - c[i - 1]! || 1); return pt(line[i - 1]!.x + (line[i]!.x - line[i - 1]!.x) * t, line[i - 1]!.y + (line[i]!.y - line[i - 1]!.y) * t); };
    const B = cumBack.at(-1)!, spots = [...cumBack.slice(1, -1), ...Array.from({ length: Math.floor(B / REAR_STEP) }, (_, k) => (k + 1) * REAR_STEP).filter((x) => cumBack.every((c) => Math.abs(c - x) >= DEFAULT_VALIDITY_PARAMS.minEdge))].filter((x) => x > SAME_POINT && x < B - SAME_POINT).sort((x, y) => x - y);
    const side = (a: Pt, b: Pt, c: Pt) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
    const clear = (p: Pt, q: Pt) => ring.every((a, i) => { const b = ring[(i + 1) % ring.length]!; return !(side(p, q, a) * side(p, q, b) < 0 && side(a, b, p) * side(a, b, q) < 0); });
    const least = Math.cos((DEFAULT_VALIDITY_PARAMS.sideSkewDeg * Math.PI) / 180);
    // A state is a side line: where it leaves the street and where it meets the back (measured on from the front's far end).
    type State = { p: Pt; x: number; r: number; q: Pt; cost: number; lots: Built[] };
    let states: State[] = [{ p: front[0]!, x: 0, r: B, q: front[0]!, cost: 0, lots: [] }];
    const total = Math.abs(signedArea(ring)) / types.length;
    for (let i = 0; i < types.length; i++) {
      const x = at[i] ?? cum.at(-1)!, p = i < at.length ? on(front, cum, x) : front.at(-1)!;
      let ends: { r: number; q: Pt }[] = [{ r: 0, q: p }];
      if (i < at.length) {
        const a = on(front, cum, Math.max(0, x - REAR_STEP / 2)), b = on(front, cum, Math.min(cum.at(-1)!, x + REAR_STEP / 2)), u = unit(pt(b.x - a.x, b.y - a.y)), nv = pt(-u.y, u.x);
        ends = spots.map((r) => ({ r, q: on(back, cumBack, r) })).filter(({ q }) => { const l = len(p, q); return l >= minDepth && ((q.x - p.x) * nv.x + (q.y - p.y) * nv.y) / l >= least && clear(p, q); });
      }
      const next: State[] = [];
      for (const { r, q } of ends) {
        let best: State | null = null;
        for (const st of states) {
          if (st.r <= r) continue;
          const raw = [st.p, ...front.filter((_, k) => cum[k]! > st.x + SAME_POINT && cum[k]! < x - SAME_POINT), p, q, ...back.filter((_, k) => cumBack[k]! > r + SAME_POINT && cumBack[k]! < st.r - SAME_POINT), st.q];
          const outer = raw.filter((v, k) => len(v, raw[(k + 1) % raw.length]!) > SAME_POINT);
          if (outer.length < 4) continue;
          const area = signedArea(outer);
          if (area < reqs.get(types[i]!.id)!.area - 1e-9 && !relief) continue;
          const cost = st.cost + (area / total - 1) ** 2;
          if (best && cost >= best.cost) continue;
          const b = freeLot({ outer, holes: [] }, types[i]!, block);
          if (b) best = { p, x, r, q, cost, lots: [...st.lots, b] };
        }
        if (best) next.push(best);
      }
      if (!next.length) return null;
      states = next;
    }
    return states[0]!.lots;
  };
  /**
   * Street-fronting land with room for more than one lot is cut afresh as a run of lots (SPEC 7.3): as it is, else
   * squared to its street with one straight rear line; what lies beside or behind the run joins open land or a lot
   * that still passes the whole gate.
   */
  const backOpen: Polygon[] = [];
  /** Length of front (m) side lot lines follow the averaged normal over in a re-cut; 0: square to the street. */
  let sideSmooth = 0;
  /** The block being cut now (its outline is the site boundary or open space wherever it is not on a street). */
  let current: Polygon | null = null;
  /** Does a piece off the street lie along the block's outline away from the streets? Land behind lots there joins the
   *  open space block beside it (in the app), so a straight rear line need not follow a jagged edge. */
  // The same test the caller joins by (subdivide.ts): the grown piece overlaps the block and the two unite as one piece.
  const nextToOpen = (piece: Polygon) => {
    if (!input.openNeighbours?.length) return false;
    const grown = offsetPolys([piece], CRUMB_REACH);
    return input.openNeighbours.some((o) => totalArea(intersection(grown, [o])) > 0 && union([o], [piece]).length === 1);
  };
  /** Land behind the lots along the block's edge, touching an open space block it can join (openNeighbours). */
  const backsOntoEdge = (piece: Polygon): boolean => {
    if (!current || frontageOf(piece, rowUnion) >= openSpace.accessWidth || !nextToOpen(piece)) return false;
    const out = current.outer, n = piece.outer.length;
    let along = 0;
    for (let i = 0; i < n; i++) {
      const a = piece.outer[i]!, b = piece.outer[(i + 1) % n]!, m = pt((a.x + b.x) / 2, (a.y + b.y) / 2);
      if (fronts(a, b, input.row)) continue;
      if (out.some((o, k) => closestOnSegment(m, o, out[(k + 1) % out.length]!).dist < EDGE_TOUCH)) along += len(a, b);
    }
    return along >= DEFAULT_VALIDITY_PARAMS.minEdge;
  };
  /** Whether re-cut rows move their rear line back over land too shallow for a row behind them: one of the ways a block is divided (`doPiece`). */
  let sharedRear = false;
  /** Depths to try a band of lots at: the design depth, the deepest, then shallower in steps down to the least legal depth,
   *  so a straight rear line can sit just inside a jagged back (the edge of conservation land, say). */
  const bandDepths = (): number[] => {
    const out = [targetDepth, maxDepth].filter((x) => Number.isFinite(x) && x >= minDepth);
    const top = Number.isFinite(targetDepth) ? targetDepth : out[0];
    if (top !== undefined) for (let x = top - BAND_STEP; x >= minDepth - 1e-9; x -= BAND_STEP) out.push(x);
    return out.filter((x, i, a) => a.findIndex((y) => Math.abs(y - x) < 1e-9) === i);
  };
  /** The site mix as it stands, and put back: a solve counts its lots in the mix as it finds them, kept or not. */
  const mixNow = () => new Map(achieved);
  const mixBack = (m: Map<string, number>) => { achieved.clear(); for (const [k, v] of m) achieved.set(k, v); };
  /**
   * Whether a cut may leave this piece behind the lots, off the street: only where it joins an open space block beside
   * it. Anywhere else the cut is refused, so no land is left with no way in (no orphan, SPEC 7.3). Refusing can leave the
   * whole piece unresolved on the street, shown red, where a cut would have made lots and an orphan behind them: the
   * street layout is what clears it (docs/proposals/decision.md, Step 6).
   */
  const strandable = (piece: Polygon) => !crumb(piece) && backsOntoEdge(piece);
  /**
   * Land that is a usable park (openSpaceUse) whose only street frontage is too narrow for a lot and the park's
   * access both. Being a park, it is at least parkMinWidth wide over most of its area, so behind that narrow
   * frontage it widens: it is not a lot-shaped piece the cutter missed.
   */
  const parkAtNeck = (q: Polygon) => openSpaceUse(q, rowUnion, openSpace) === 'park' && frontageOf(q, rowUnion) < leastFrontage + openSpace.accessWidth - 1e-9;
  /** The angle (degrees, 0 to 90) between the lines of a piece's two longest street edges: small where two streets close
   *  in on it (the street wraps round the tip as one run, so the runs alone cannot tell), near 90 at a square corner. */
  const tipAngle = (q: Polygon): number => {
    const r = q.outer, n = r.length;
    // Points left along a straight side, where lots were tried, do not break it up.
    const e: { a: Pt; b: Pt }[] = [], joins = (x: { a: Pt; b: Pt }, y: { a: Pt; b: Pt }) => len(x.b, y.a) < SAME_POINT && Math.abs((x.b.x - x.a.x) * (y.b.y - y.a.y) - (x.b.y - x.a.y) * (y.b.x - y.a.x)) <= STRAIGHT * len(x.a, x.b) * len(y.a, y.b);
    r.forEach((a, i) => { const b = r[(i + 1) % n]!, last = e[e.length - 1]; if (!fronts(a, b, input.row)) return; if (last && joins(last, { a, b })) last.b = b; else e.push({ a, b }); });
    if (e.length > 2 && joins(e[e.length - 1]!, e[0]!)) e[0]!.a = e.pop()!.a;
    e.sort((x, y) => len(y.a, y.b) - len(x.a, x.b));
    if (e.length < 2) return 0;
    const [u, v] = e as [typeof e[0], typeof e[0]];
    // A tip is bounded mostly by its two streets, each a straight side long enough to front a lot.
    const per = r.reduce((t, a, i) => t + len(a, r[(i + 1) % n]!), 0);
    if (len(v.a, v.b) < leastFrontage - 1e-9 || frontageOf(q, rowUnion) < TIP_STREET_SHARE * per) return 0;
    const ux = u.b.x - u.a.x, uy = u.b.y - u.a.y, vx = v.b.x - v.a.x, vy = v.b.y - v.a.y;
    return (Math.acos(Math.min(1, Math.abs(ux * vx + uy * vy) / ((Math.hypot(ux, uy) * Math.hypot(vx, vy)) || 1))) * 180) / Math.PI;
  };
  /** Recut, with the mix counting exactly the lots it keeps. */
  /** A new lot must stay on the land it was cut from: a line made straight across an inside corner takes land that is not there. */
  const spills = (made: readonly Built[], land: Polygon) => made.some((b) => totalArea(difference([b.lot.polygon], [land])) > SPILL);
  const recut = (q: Polygon, list: Built[], block: number, opens: { q: Polygon }[], need = 1): boolean => {
    const mix = mixNow(), had = [...list];
    const ok = recutRaw(q, list, block, opens, need);
    mixBack(mix);
    if (ok) for (const b of list) if (!had.includes(b)) tally(b, 1);
    return ok;
  };
  /** `need`: the fewest lots a way of cutting must make to be kept. */
  const recutRaw = (q: Polygon, list: Built[], block: number, opens: { q: Polygon }[], need: number): boolean => {
    if (q.holes.length || (globalThis as any).__noRecut) return false;
    // First as a block of its own: its street runs found afresh, one strip each, as a block's are.
    {
      const bs = blockStrips(q, input.row, settingsFor(q));
      const made: Built[] = [];
      const left: Polygon[] = [...bs.leftover];
      for (const strip0 of bs.strips) {
        const strip = sideSmooth ? { ...strip0, smooth: sideSmooth } : strip0;
        if ((globalThis as any).__rc) { (globalThis as any).__rcOn = polygonArea(q) > 1800 || !!(globalThis as any).__rcAll; (globalThis as any).__rc.push(` strip front=${cumulative(strip.front).at(-1)!.toFixed(1)} nf=${strip.front.length} start=${strip.start} end=${strip.end} bends=${strip.startBend.toFixed(1)},${strip.endBend.toFixed(1)} chains=${bs.chains.length} dissolved=${bs.dissolved.length}`); }
        const got = solveSplit(strip, block, []);
        (globalThis as any).__rcOn = false;
        made.push(...got.lots);
        left.push(...(got.lots.length ? got.rest : [strip.ring]).map((r) => ({ outer: r, holes: [] })));
      }
      const D = (globalThis as any).__rc as string[] | undefined;
      D?.push(`recut ${Math.round(polygonArea(q))} asBlock strips=${bs.strips.length} lots=${made.length} left=${left.length}`);
      if (made.length >= need && made.every((b) => settle([...list, ...made.filter((x) => x !== b)], b))) {
        const trial = [...list, ...made];
        if (!fabricBad(trial, made)) {
          const undo: (() => void)[] = [];
          const pieces = (left.length > 1 ? union(left) : left).filter((x) => polygonArea(x) > DUST);
          // Land still on a street with room for a lot is cut again in the next round, as a block of its own; the rest
          // joins open land or a lot. A cut that would leave land with no way in is refused.
          const again = pieces.filter((x) => !crumb(x) && frontageOf(x, rowUnion) >= leastFrontage - 1e-9 && polygonArea(x) >= leastArea - 1e-9);
          const open: Polygon[] = [];
          const ok = pieces.filter((x) => !again.includes(x)).every((piece) => homePieces([piece], trial, opens, q, undo)
            || (strandable(piece) && (open.push(piece), true)));
          if (ok && !spills(made, q) && !fabricBad(trial, trial.filter((x) => made.includes(x) || x.lot.merged))) {
            list.push(...made);
            for (const b of made) tally(b, 1);
            backOpen.push(...open, ...again);
            return true;
          }
          D?.push('  asBlock home failed');
          for (const z of undo.reverse()) z();
        } else D?.push('  asBlock fabric');
      }
    }
    // Then a band of a lot depth along each of its street runs (the longest first), round a bulb as well as along a
    // straight; the deeper land behind, where no lot can take it, stays open land behind the lots (land a bulb near the
    // site boundary leaves).
    // Street runs whole, then also broken at the bends that turn in (the neck of a bulb, say), so no lot straddles one.
    const chainSets = [Infinity, CORNER_TURN].map((concaveTurn) => frontageChains(cleanOutline(q.outer), input.row, { ...settingsFor(q), concaveTurn })
      .filter((c) => cumulative(c.pts).at(-1)! >= leastFrontage - 1e-9).sort((a, b) => cumulative(b.pts).at(-1)! - cumulative(a.pts).at(-1)!));
    /**
     * The band `d` deep along a street run, its rear line moved back over land behind it too shallow for a row of its
     * own (within the deepest a lot may run): a row of lots and what is behind it share one rear line, and no strip is
     * left between them that nobody could use.
     */
    const toRear = (free: Polygon[], front: readonly Pt[], d: number): Polygon[] => {
      const band = intersection(free, bufferLine(front, d)).filter((x) => polygonArea(x) > DUST);
      if (!band.length || !sharedRear || !Number.isFinite(graceDepth) || d >= graceDepth) return band;
      const behind = difference(free, band);
      const rows = offsetPolys(offsetPolys(behind, -minDepth / 2), minDepth / 2 + CRUMB_REACH);
      const thin = intersection(difference(behind, rows), bufferLine(front, graceDepth)).filter((x) => polygonArea(x) > DUST);
      const seam = offsetPolys(band, CRUMB_REACH);
      const joins = thin.filter((x) => totalArea(intersection([x], seam)) > 0);
      return joins.length ? union(band, joins).filter((x) => polygonArea(x) > DUST) : band;
    };
    for (const chains of chainSets) if (chains.length) for (const d of bandDepths()) {
      let free: Polygon[] = [q];
      const made: Built[] = [];
      const leftIn: Polygon[] = [];
      for (const c of chains) {
        const raw = toRear(free, c.pts, d);
        // As it is, else with any tail too thin for a lot (the strip behind lots round a bulb, say) opened off: it stays free land.
        const biggest = (ps: Polygon[]) => ps.filter((x) => polygonArea(x) > DUST).sort((x, y) => polygonArea(y) - polygonArea(x))[0];
        let got: { lots: Built[]; rest: Pt[][] } = { lots: [], rest: [] }, ring: Pt[] = [];
        for (const band of [biggest(raw), biggest(intersection(offsetPolys(offsetPolys(raw, -BAND_OPEN), BAND_OPEN), raw))]) {
          if (!band || band.holes.length) continue;
          // The boolean lattice can leave two points a hair apart on the band's outline: one is kept.
          ring = band.outer.filter((p, i, r) => len(p, r[(i + 1) % r.length]!) >= LATTICE_POINT);
          if (ring.length < 3) continue;
          if (signedArea(ring) < 0) ring = [...ring].reverse();
          const front = frontOf(ring);
          if (!front) continue;
          got = solveSplit({ chain: -1, ring, front, start: 'side', end: 'side', startBend: 0, endBend: 0, ...(sideSmooth ? { smooth: sideSmooth } : {}) }, block, []);
          if (got.lots.length) break;
        }
        if (!got.lots.length) continue;
        made.push(...got.lots);
        leftIn.push(...got.rest.map((r) => ({ outer: r, holes: [] })));
        free = difference(free, [{ outer: ring, holes: [] }]).filter((x) => polygonArea(x) > DUST);
      }
      (globalThis as any).__rc?.push(`recut ${Math.round(polygonArea(q))} chainBands chains=${chains.length} d=${d.toFixed(1)} lots=${made.length}`);
      if (made.length < need || made.some((b) => !settle([...list, ...made.filter((x) => x !== b)], b))) continue;
      const trial = [...list, ...made];
      if (fabricBad(trial, made)) continue;
      const all = [...free, ...leftIn];
      const pooled = (all.length > 1 ? union(all) : all).filter((x) => polygonArea(x) > DUST);
      const again = pooled.filter((x) => !crumb(x) && frontageOf(x, rowUnion) >= leastFrontage - 1e-9 && polygonArea(x) >= leastArea - 1e-9);
      const undo: (() => void)[] = [];
      const open: Polygon[] = [];
      // Each piece joins open land or a lot as before, or the cut is refused (no land is left with no way in); one
      // still on a street with room for a lot is cut again next round.
      const ok = pooled.filter((x) => !again.includes(x)).every((piece) => homePieces([piece], trial, opens, q, undo)
            || (strandable(piece) && (open.push(piece), true)));
      if (ok && !spills(made, q) && !fabricBad(trial, trial.filter((x) => made.includes(x) || x.lot.merged))) {
        list.push(...made);
        for (const b of made) tally(b, 1);
        backOpen.push(...open, ...again);
        return true;
      }
      (globalThis as any).__rc?.push(`  chainBands rest failed ok=${ok}`);
      for (const z of undo.reverse()) z();
    }
    const bands: { lot: Polygon; rest: Polygon[] }[] = [{ lot: q, rest: [] }, ...squared(q)];
    for (const band of bands) {
      let ring = band.lot.outer;
      if (signedArea(ring) < 0) ring = [...ring].reverse();
      const front = frontOf(ring);
      if (!front) continue;
      if ((globalThis as any).__rc) (globalThis as any).__rcOn = bands.indexOf(band) < 2 && polygonArea(q) > 2000;
      const got = solveSplit({ chain: -1, ring, front, start: 'side', end: 'side', startBend: 0, endBend: 0, ...(sideSmooth ? { smooth: sideSmooth } : {}) }, block, []);
      (globalThis as any).__rcOn = false;
      const D = (globalThis as any).__rc as string[] | undefined; const tag = `recut ${Math.round(polygonArea(q))} band${bands.indexOf(band)} lots=${got.lots.length} rest=${got.rest.length}`;
      if (got.lots.length < Math.max(2, need)) { D?.push(tag + ' few'); continue; }
      if (got.lots.some((b) => !settle([...list, ...got.lots.filter((x) => x !== b)], b))) continue;
      const trial = [...list, ...got.lots];
      if (fabricBad(trial, got.lots)) { D?.push(tag + ' fabric'); continue; }
      const undo: (() => void)[] = [];
      const pieces = [...band.rest, ...got.rest.map((r) => ({ outer: r, holes: [] }))].filter((x) => polygonArea(x) > DUST);
      if (homePieces(pieces, trial, opens, q, undo) && !spills(got.lots, q) && !fabricBad(trial, trial.filter((x) => got.lots.includes(x) || x.lot.merged))) {
        list.push(...got.lots);
        for (const b of got.lots) tally(b, 1);
        return true;
      }
      D?.push(tag + ' home');
      for (const z of undo.reverse()) z();
    }
    return false;
  };
  /**
   * A piece the lots beside it hem in (the wedge where lots fanning round a bulb meet lots square to its stem, or the
   * land at a corner) is cut afresh together with one or both of those lots, as one stretch of street: the new lots
   * take the piece among them. Kept only with no fewer lots than before, each through the whole gate and the fabric.
   */
  const reshare = (q: Polygon, list: Built[], block: number, opens: { q: Polygon }[]): boolean => {
    if (q.holes.length || (globalThis as any).__noReshare) return false;
    const near = touching(q, list).filter((b) => frontageOf(b.lot.polygon, rowUnion) > 0).slice(0, RESHARE_NEIGHBOURS);
    const sets: Built[][] = [];
    for (const a of near) sets.push([a]);
    if (!(globalThis as any).__singles) for (let i = 0; i < near.length; i++) for (let j = i + 1; j < near.length; j++) sets.push([near[i]!, near[j]!]);
    // One lot more first; then as many lots, the piece taken in among them.
    const gap0 = gapWith([]);
    for (const extra of [1, 0]) for (const set of sets) {
      if (tired()) return false;
      const u = union([q, ...set.map((b) => b.lot.polygon)]);
      if (u.length !== 1 || u[0]!.holes.length) continue;
      // Everything the fresh cut may change, so a cut with fewer lots than before leaves no trace.
      const lots = [...list];
      const shapes = lots.map((b) => ({ polygon: b.lot.polygon, area: b.lot.area, merged: b.lot.merged }));
      const openShapes = opens.map((o) => o.q);
      const backs = backOpen.length;
      const mix = mixNow();
      for (const b of set) { list.splice(list.indexOf(b), 1); tally(b, -1); }
      // Never onto the piece being shared out: the caller drops it once this succeeds, and land given to it would go too.
      const ok = recut(u[0]!, list, block, opens.filter((o) => o.q !== q), set.length + extra);
      const made = list.filter((b) => !lots.includes(b));
      (globalThis as any).__rc?.push(`RS ${Math.round(polygonArea(q))} set${set.length} extra=${extra} recut=${ok} made=${made.length} backs=${backOpen.slice(backs).map((x) => Math.round(polygonArea(x)) + '/' + frontageOf(x, rowUnion).toFixed(1)).join(',')}`);
      // A gain: one lot more, or as many lots with no land left on the street that could still take a lot.
      const leftOnStreet = backOpen.slice(backs).some((x) => !crumb(x) && frontageOf(x, rowUnion) >= leastFrontage - 1e-9 && polygonArea(x) >= leastArea - 1e-9);
      // Nor may it push the site mix further past its limit than it stands.
      if (ok && (made.length > set.length || (made.length === set.length && !leftOnStreet)) && mixHolds(gap0)) {
        const ff = fabricFaults(list.map((b, i) => ({ ...b.lot, id: `k${i}` })), input.row).filter((f) => f.kind === 'skewed-side');
        (globalThis as any).__rc?.push(`RSOK ${Math.round(polygonArea(q))} skew=${ff.map((f) => f.ref).join(',')}`);
        return true;
      }
      mixBack(mix);
      list.length = 0; list.push(...lots);
      lots.forEach((b, i) => { b.lot.polygon = shapes[i]!.polygon; b.lot.area = shapes[i]!.area; b.lot.merged = shapes[i]!.merged; });
      opens.forEach((o, i) => { o.q = openShapes[i]!; });
      backOpen.length = backs;
    }
    return false;
  };
  /**
   * A piece round a street corner gets its corner lot first, as a designer lays one out: it spans the curb return (no lot
   * line on the arc), bounded by a line square to each street, with the corner widening on its front. What is left along
   * each street is then a straight run, cut again next round.
   */
  const cornerFirst = (q: Polygon, list: Built[], block: number, opens: { q: Polygon }[]): boolean => {
    if (q.holes.length || (globalThis as any).__noCorner) return false;
    const chains = frontageChains(cleanOutline(q.outer), input.row, settingsFor(q));
    // The direction of a chain's straight part: its longest edge.
    const dirOf = (c: Chain) => {
      let best = pt(1, 0), bl = 0;
      for (let k = 1; k < c.pts.length; k++) { const l = len(c.pts[k - 1]!, c.pts[k]!); if (l > bl) { bl = l; best = pt((c.pts[k]!.x - c.pts[k - 1]!.x) / l, (c.pts[k]!.y - c.pts[k - 1]!.y) / l); } }
      return best;
    };
    const biggest = (ps: Polygon[]) => ps.filter((x) => polygonArea(x) > DUST).sort((x, y) => polygonArea(y) - polygonArea(x))[0];
    for (const A of chains) {
      if (A.end.kind !== 'corner' || A.end.other < 0 || A.end.turn <= 0) continue;
      const B = chains[A.end.other]!;
      const dA = dirOf(A), dB = dirOf(B);
      const cross = dA.x * dB.y - dA.y * dB.x;
      if (Math.abs(cross) < Math.sin(CORNER_TURN)) continue;
      // The corner of the two street lines.
      const a0 = A.pts.at(-1)!, b0 = B.pts[0]!;
      const t = ((b0.x - a0.x) * dB.y - (b0.y - a0.y) * dB.x) / cross;
      const C = pt(a0.x + dA.x * t, a0.y + dA.y * t);
      const nA = pt(-dA.y, dA.x), nB = pt(-dB.y, dB.x);
      for (const ty of lone().filter((x) => mixOk([x.id]))) {
        const k = active.indexOf(ty);
        const w = (relief ? Math.min(frontages[k]!, ty.targetFrontage ?? frontages[k]!) : frontages[k]!) + cornerExtra;
        for (const d of bandDepths()) for (const [sa, sb] of [[w, d], [d, w]] as const) {
          const PA = pt(C.x - dA.x * sa, C.y - dA.y * sa), PB = pt(C.x + dB.x * sb, C.y + dB.y * sb);
          const lotP = biggest(intersection(intersection([q], [halfPlane(pt(PA.x + nA.x, PA.y + nA.y), PA)]), [halfPlane(PB, pt(PB.x + nB.x, PB.y + nB.y))]));
          if (!lotP || lotP.holes.length) continue;
          const b = freeLot(lotP, ty, block);
          if (!b || !settle(list, b) || fabricBad([...list, b], [b])) continue;
          const trial = [...list, b];
          const undo: (() => void)[] = [];
          const pieces = difference([q], [lotP]).filter((x) => polygonArea(x) > DUST);
          const again = pieces.filter((x) => !crumb(x) && frontageOf(x, rowUnion) >= leastFrontage - 1e-9 && polygonArea(x) >= leastArea - 1e-9);
          const open: Polygon[] = [];
          const ok = pieces.filter((x) => !again.includes(x)).every((piece) => homePieces([piece], trial, opens, q, undo)
            || (strandable(piece) && (open.push(piece), true)));
          if (ok && !fabricBad(trial, trial.filter((x) => x === b || x.lot.merged))) {
            list.push(b); tally(b, 1);
            backOpen.push(...open, ...again);
            (globalThis as any).__rc?.push(`corner ${Math.round(polygonArea(q))} lot ${Math.round(b.lot.area)} again=${again.length}`);
            return true;
          }
          for (const z of undo.reverse()) z();
        }
      }
    }
    return false;
  };
  /**
   * Where lots fanned round a turning circle meet lots square to its stem, the side lot lines turn all at once and leave
   * a wedge between them. The wedge and the lots beside it are cut again with the side lot lines swung round over a few
   * lots (the street's normal averaged over one, then two, lot widths), as a designer would draw them; each lot still
   * passes the whole gate, its side lines within the skew limit included.
   */
  const swing = (q: Polygon, list: Built[], block: number, opens: { q: Polygon }[]): boolean => {
    if ((globalThis as any).__noSwing) return false;
    for (const k of SWING_WIDTHS) {
      sideSmooth = k * minFrontage;
      const ok = reshare(q, list, block, opens);
      sideSmooth = 0;
      if (ok) { (globalThis as any).__rc?.push(`swing ${Math.round(polygonArea(q))} k=${k}`); return true; }
    }
    return false;
  };
  /**
   * A wedge of street land, deep at one end and tapering to a point, that no run of lots fits (the run's lots all need
   * about the same depth): one legal lot is taken off an end of its street run, its side line square to the street, as a
   * designer starts such a piece. Narrowest lot first, so what is left can take another next round. Land left with room
   * for a lot is cut again; the rest joins open land or a lot, or, too small for any lot, stays open land on its street
   * (a landscape block), as such land always does. Tried last, only on land every other way failed on. Off unless the
   * trial flag is set: on the Sample suburb it resolved no piece yet (refused as too narrow at the taper, or as a through
   * lot at a corner), so it changes no layout until that is settled.
   */
  const peel = (q: Polygon, list: Built[], block: number, opens: { q: Polygon }[]): boolean => {
    if (q.holes.length || !(globalThis as any).__peel) return false;
    let ring = q.outer;
    if (signedArea(ring) < 0) ring = [...ring].reverse();
    const front = frontOf(ring);
    if (!front) return false;
    const L = cumulative(front).at(-1)!;
    const strip: Strip = { chain: -1, ring, front, start: 'side', end: 'side', startBend: 0, endBend: 0 };
    for (const ty of lone().filter((x) => mixOk([x.id]))) {
      const k = active.indexOf(ty);
      const w0 = relief ? Math.min(frontages[k]!, ty.targetFrontage ?? frontages[k]!) : frontages[k]!;
      for (const f of PEEL_WIDTHS) for (const fromEnd of [false, true]) {
        const w = w0 * f;
        if (w >= L - 1e-6) continue;
        const cut = cutStrip(strip, [fromEnd ? L - w : w], DEFAULT_VALIDITY_PARAMS.minEdge);
        const RC = (globalThis as any).__rc as string[] | undefined;
        if (!cut) { RC?.push(`peelx ${Math.round(polygonArea(q))} ${ty.id} w=${w.toFixed(1)} end=${fromEnd} nocut`); continue; }
        const lotRing = cut.pieces[fromEnd ? 1 : 0]!, restRing = cut.pieces[fromEnd ? 0 : 1]!;
        (globalThis as any).__why = 'ok';
        const b = freeLot({ outer: lotRing, holes: [] }, ty, block);
        if (!b || !settle(list, b) || fabricBad([...list, b], [b])) { RC?.push(`peelx ${Math.round(polygonArea(q))} ${ty.id} w=${w.toFixed(1)} end=${fromEnd} a=${Math.round(Math.abs(signedArea(lotRing)))} ${!b ? 'free:' + (globalThis as any).__why : !settle(list, b) ? 'settle' : 'fabric'}`); continue; }
        const trial = [...list, b];
        const undo: (() => void)[] = [];
        const pieces = [{ outer: restRing, holes: [] }].filter((x) => polygonArea(x) > DUST);
        const again = pieces.filter((x) => !crumb(x) && frontageOf(x, rowUnion) >= leastFrontage - 1e-9 && polygonArea(x) >= leastArea - 1e-9);
        const open: Polygon[] = [];
        const ok = pieces.filter((x) => !again.includes(x)).every((piece) => homePieces([piece], trial, opens, q, undo)
          || (strandable(piece) && (open.push(piece), true))
          || (frontageOf(piece, rowUnion) >= openSpace.accessWidth && (open.push(piece), true)));
        if (ok && !fabricBad(trial, trial.filter((x) => x === b || x.lot.merged))) {
          list.push(b); tally(b, 1);
          backOpen.push(...open, ...again);
          (globalThis as any).__rc?.push(`peel ${Math.round(polygonArea(q))} lot ${Math.round(b.lot.area)} w=${w.toFixed(1)} again=${again.length} open=${open.length}`);
          return true;
        }
        for (const z of undo.reverse()) z();
      }
    }
    return false;
  };
  /**
   * A street-fronting piece that also runs behind lots shallower than their block (an L of land round a lot's rear
   * corner): the side lines those lots share are carried on through it, as for landlocked land, and each part off the
   * street joins the lot whose side lines bound it; the part on the street is then cut as a lot of its own. Kept only
   * where every street part becomes lots and every lot that grows still passes the whole gate and the fabric.
   */
  const rearShare = (q: Polygon, list: Built[], block: number, opens: { q: Polygon }[]): boolean => {
    if (q.holes.length || (globalThis as any).__noRear) return false;
    const onStreet = (x: Polygon) => !crumb(x) && frontageOf(x, rowUnion) >= leastFrontage - 1e-9 && polygonArea(x) >= leastArea - 1e-9;
    // Each lot the piece touches takes the part of it between its own two side lines carried on past its rear, where
    // that part lies off the street; the lot whose side lines are met first keeps an overlap.
    let left: Polygon[] = [q];
    const shares: { b: Built; part: Polygon[]; a: Pt; c: Pt; nv: Pt }[] = [];
    for (const b of touching(q, list)) {
      let ring = b.lot.polygon.outer;
      if (signedArea(ring) < 0) ring = [...ring].reverse();
      const front = frontOf(ring);
      if (!front) continue;
      const n = ring.length, i0 = ring.indexOf(front[0]!), i1 = ring.indexOf(front[front.length - 1]!);
      // Each side line runs from a front corner to the first corner behind it at least the least edge away.
      const along = (i: number, step: number) => { for (let k = 1; k < n; k++) { const p = ring[(i + step * k + n * n) % n]!; if (len(p, ring[i]!) >= DEFAULT_VALIDITY_PARAMS.minEdge) return p; } return null; };
      const pa = along(i0, -1), pb = along(i1, 1);
      if (!pa || !pb) continue;
      const wedge = intersection([halfPlane(pa, ring[i0]!)], [halfPlane(ring[i1]!, pb)]);
      const grown = offsetPolys([b.lot.polygon], CRUMB_REACH);
      // Never land on another street: the lot would become a through lot.
      const part = intersection(left, wedge).filter((x) => polygonArea(x) > DUST && frontageOf(x, rowUnion) <= EDGE_TOUCH && totalArea(intersection(grown, [x])) > 0);
      if (!part.length) continue;
      const u = unit(pt(front[front.length - 1]!.x - front[0]!.x, front[front.length - 1]!.y - front[0]!.y));
      shares.push({ b, part, a: front[0]!, c: front[front.length - 1]!, nv: pt(-u.y, u.x) });
      left = difference(left, part).filter((x) => polygonArea(x) > DUST);
    }
    const RC = (globalThis as any).__rc; RC?.push(`rear? ${Math.round(polygonArea(q))} shares=${shares.map((x) => x.part.map((y) => Math.round(polygonArea(y)) + '/' + frontageOf(y, rowUnion).toFixed(1)).join('+')).join(' | ')} left=${left.map((y) => Math.round(polygonArea(y)) + '/' + frontageOf(y, rowUnion).toFixed(1)).join(',')}`);
    // What is left must be street land, every piece of it with room for a lot (crumbs join a lot below, or the cut fails).
    left = left.map((x) => (onStreet(x) ? despiked(x) : x));
    const street = left.filter(onStreet);
    if (!shares.length || !street.length || left.some((x) => !onStreet(x) && !crumb(x))) { RC?.push('rear: left ' + left.map((x) => x.outer.length + ':' + Math.round(polygonArea(x)) + ':' + frontageOf(x, rowUnion).toFixed(1) + ':' + crumb(x)).join(' ')); return false; }
    const gap0 = gapWith([]);
    const lots = [...list];
    const shapes = lots.map((b) => ({ polygon: b.lot.polygon, area: b.lot.area, merged: b.lot.merged, pocket: b.lot.pocket }));
    const openShapes = opens.map((o) => o.q);
    const backs = backOpen.length;
    const mix = mixNow();
    const undo = () => {
      mixBack(mix);
      list.length = 0; list.push(...lots);
      lots.forEach((b, i) => { Object.assign(b.lot, shapes[i]!); });
      opens.forEach((o, i) => { o.q = openShapes[i]!; });
      backOpen.length = backs;
      return false;
    };
    const grown: Built[] = [];
    // Land past the rear line a lot can take (a straight line square to its front, at the deepest depth that keeps the lot
    // through the gate) stays open land behind the lots, as a designer leaves a ragged back edge.
    const beyond: Polygon[] = [];
    for (const { b, part, a, c, nv } of shares) {
      let took = false;
      const depths = [Infinity, ...bandDepths().filter((d) => d > b.lot.depth + DEFAULT_VALIDITY_PARAMS.minEdge).sort((x, y) => y - x)];
      for (const d of depths) {
        const keep = Number.isFinite(d) ? intersection(part, [halfPlane(pt(c.x + nv.x * d, c.y + nv.y * d), pt(a.x + nv.x * d, a.y + nv.y * d))]).filter((x) => polygonArea(x) > DUST) : part;
        if (!keep.length) continue;
        const u = union([b.lot.polygon], keep);
        if (u.length !== 1 || u[0]!.holes.length > b.lot.polygon.holes.length) continue;
        if (mergeBad(b, u[0]!, b.envelope().envelope)) continue;
        if (polygonArea(u[0]!) > END_LOT_AREA * medianArea(b.lot.typology) + 1e-9) continue;
        b.lot.polygon = u[0]!; b.lot.area = polygonArea(u[0]!); b.lot.merged = true;
        grown.push(b); took = true;
        beyond.push(...difference(part, keep).filter((x) => polygonArea(x) > DUST));
        break;
      }
      if (!took) beyond.push(...part);
    }
    RC?.push(`rear: least=${Math.round(leastArea)} grown=${grown.length} beyond=${beyond.map((x) => Math.round(polygonArea(x))).join(',')}`);
    if (grown.some((b) => !settle(list.filter((o) => o !== b), b)) || (grown.length && fabricBad(list, grown))) { RC?.push('rear: settle/fabric ' + grown.length); return undo(); }
    // Crumbs of the cut, and land past a rear line, join open land or a lot beside them; else land past a rear line
    // must join open land or a lot: no land is left behind the lots with no way in.
    const open: Polygon[] = [];
    const homed: (() => void)[] = [];
    const loose = union([...left.filter((x) => !onStreet(x)), ...beyond]).filter((x) => polygonArea(x) >= LATTICE_CRUMB);
    const placed = loose.every((x) => homePieces([x], list, opens, q, homed)
      || (strandable(x) && (open.push(x), true)));
    if (!placed) { for (const z of homed.reverse()) z(); const R = (x: Polygon) => x.outer.map((v) => v.x.toFixed(1) + ',' + v.y.toFixed(1)).join(' '); RC?.push('rear: unplaced ' + loose.map((x) => Math.round(polygonArea(x)) + ' use=' + usableShare(x, openSpace.parkMinWidth).toFixed(2) + ' edge=' + backsOntoEdge(x) + ' ' + R(x)).join(' / ') + '\n OPENS ' + opens.map((o) => Math.round(polygonArea(o.q)) + ':' + R(o.q)).join(' / ')); return undo(); }
    backOpen.push(...open);
    // Each street part is a lot (or a run of lots) now, else nothing changes.
    // Never onto the piece being shared out: the caller drops it once this succeeds, and land given to it would go too.
    const others = opens.filter((o) => o.q !== q);
    for (const s of street) if (!reclaim(s, list, block, others) && !recut(s, list, block, others)) { RC?.push('rear: street part uncut'); return undo(); }
    if (!mixHolds(gap0)) { for (const z of homed.reverse()) z(); RC?.push('rear: mix'); return undo(); }
    // No more land left open behind the lots than the street land it lets become lots: else a fresh cut would do better.
    const made = totalArea(street);
    if (totalArea(open) > made) { for (const z of homed.reverse()) z(); RC?.push(`rear: open ${Math.round(totalArea(open))} over made ${Math.round(made)}`); return undo(); }
    (globalThis as any).__rc?.push(`rear ${Math.round(polygonArea(q))} grown=${grown.length} street=${street.length} newLots=${list.filter((b) => !lots.includes(b)).length}`);
    return true;
  };
  /**
   * A piece with an inside corner off the street, cut straight across the notch beside it: the lot keeps the larger part,
   * and the corner of land past the cut goes to the lot it lies against. A side line that stops a few metres past the
   * corner of the rear line leaves such a notch.
   */
  const unnotched = (q: Polygon): { lot: Polygon; rest: Polygon[] }[] => {
    if (q.holes.length) return [];
    const ring = signedArea(q.outer) < 0 ? [...q.outer].reverse() : q.outer, n = ring.length, out: { lot: Polygon; rest: Polygon[] }[] = [];
    const street = ring.map((a, i) => fronts(a, ring[(i + 1) % n]!, input.row));
    const turn = (a: Pt, b: Pt, c: Pt) => (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
    for (let i = 0; i < n; i++) {
      const v = ring[i]!, before = ring[(i - 1 + n) % n]!, after = ring[(i + 1) % n]!;
      if (street[i] || street[(i - 1 + n) % n] || turn(before, v, after) >= 0) continue;
      for (const way of [-1, 1]) {
        const x = ring[(i + way + n) % n]!, p = ring[(i + 2 * way + 2 * n) % n]!, corner: Polygon = { outer: way < 0 ? [p, x, v] : [v, x, p], holes: [] };
        if (polygonArea(corner) <= DUST) continue;
        const lot = difference([q], [corner]).filter((y) => polygonArea(y) > DUST), rest = intersection([q], [corner]).filter((y) => polygonArea(y) > DUST);
        if (lot.length === 1 && rest.length === 1 && polygonArea(rest[0]!) < polygonArea(lot[0]!)) out.push({ lot: lot[0]!, rest });
      }
    }
    return out;
  };
  const reclaim = (q: Polygon, list: Built[], block: number, opens: { q: Polygon }[]): boolean => {
    const loneTypes = lone().filter((t) => mixOk([t.id]));
    for (const t of loneTypes) {
      const b = freeLot(q, t, block);
      if (b && settle(list, b) && !fabricBad([...list, b], [b])) { list.push(b); tally(b, 1); return true; }
    }
    // The piece cut square to its street at both ends of its frontage, the lot taking what lies between; what is left
    // over beside or behind it joins the new lot or the lot it touches, each still through the whole gate.
    const candidates = squared(q);
    for (const sq of candidates) for (const t of loneTypes) {
      const b = freeLot(sq.lot, t, block);
      if (!b || !settle(list, b) || fabricBad([...list, b], [b])) continue;
      const trial = [...list, b];
      const undo: (() => void)[] = [];
      const ok = sq.rest.every((piece) => {
        // Open land it touches takes it first (it stays open land); else a lot that still passes the whole gate.
        const grown = offsetPolys([piece], CRUMB_REACH);
        for (const o of opens) {
          if (o.q === q || totalArea(intersection(grown, [o.q])) <= 0) continue;
          const u = union([o.q], [piece]);
          if (u.length !== 1 || u[0]!.holes.length > o.q.holes.length) continue;
          const was = o.q; o.q = u[0]!; undo.push(() => { o.q = was; });
          return true;
        }
        return touching(piece, trial).some((x) => {
          const u = union([x.lot.polygon], [piece]);
          if (u.length !== 1 || u[0]!.holes.length > x.lot.polygon.holes.length) return false;
          if (mergeBad(x, u[0]!, x.envelope().envelope)) return false;
          const was = { polygon: x.lot.polygon, area: x.lot.area, merged: x.lot.merged };
          undo.push(() => { x.lot.polygon = was.polygon; x.lot.area = was.area; x.lot.merged = was.merged; });
          x.lot.polygon = u[0]!; x.lot.area = polygonArea(u[0]!); x.lot.merged = true;
          return true;
        });
      });
      if (ok && !fabricBad(trial, trial.filter((x) => x === b || x.lot.merged))) { list.push(b); tally(b, 1); return true; }
      for (const z of undo.reverse()) z();
    }
    for (const nb of touching(q, list)) {
      if (nb.lot.corner || nb.lot.knuckle) continue;
      const u = union([nb.lot.polygon], [q]);
      if (u.length !== 1 || u[0]!.holes.length > nb.lot.polygon.holes.length) continue;
      const t = active.find((x) => x.id === nb.lot.typology)!;
      const whole = { ...nb, lot: { ...nb.lot, polygon: u[0]! } };
      for (const c of cuts(whole, SHARES)) {
        const h = halves(u[0]!, c.p, c.d);
        if (!h) continue;
        const one = freeLot(h[0], t, block), two = one && (freeLot(h[1], t, block) ?? loneTypes.map((x) => freeLot(h[1], x, block)).find(Boolean) ?? null);
        if (!one || !two) continue;
        const after = list.map((x) => (x === nb ? one : x)).concat(two);
        if (!mixOk([one.lot.typology, two.lot.typology], [nb.lot.typology]) || uneven(after, [one, two]) || fabricBad(after, [one, two])) continue;
        one.lot.merged = two.lot.merged = true;
        list.splice(list.indexOf(nb), 1, one, two);
        tally(nb, -1); tally(one, 1); tally(two, 1);
        return true;
      }
    }
    // Joined to the lot beside it, where that lot stays legal and within the end-lot area target of its typology's median.
    for (const nb of touching(q, list)) {
      const u = union([nb.lot.polygon], [q]);
      if (u.length !== 1 || u[0]!.holes.length > nb.lot.polygon.holes.length) continue;
      if (polygonArea(u[0]!) > END_LOT_AREA * medianArea(nb.lot.typology) + 1e-9) continue;
      if (mergeBad(nb, u[0]!, nb.envelope().envelope)) continue;
      const was = { polygon: nb.lot.polygon, area: nb.lot.area, merged: nb.lot.merged, pocket: nb.lot.pocket };
      nb.lot.polygon = u[0]!; nb.lot.area = polygonArea(u[0]!); nb.lot.merged = true; nb.lot.pocket = true;
      if (!fabricBad(list, [nb])) return true;
      Object.assign(nb.lot, was);
    }
    return false;
  };
  /** A lot cut into `n` lots of a typology at equal shares of its front, each line square to the street there; null where one is not a legal lot. */
  const shareOut = (b: Built, n: number, u: Typology, block: number): Built[] | null => {
    const lines = cuts(b, Array.from({ length: n - 1 }, (_, i) => (i + 1) / n));
    if (lines.length !== n - 1) return null;
    const made: Built[] = [];
    let left = b.lot.polygon;
    for (const [i, c] of lines.entries()) {
      const h = halves(left, c.p, c.d);
      if (!h) return null;
      // The side of the line with none of the later cuts on it is this lot; the last line leaves two.
      const later = lines[i + 1]?.p;
      const [mine, other] = later && Math.min(...h[0].outer.map((v) => len(v, later))) < Math.min(...h[1].outer.map((v) => len(v, later))) ? [h[1], h[0]] : h;
      const lot = freeLot(mine, u, block);
      if (!lot) return null;
      made.push(lot); left = other;
    }
    const last = freeLot(left, u, block);
    return last ? [...made, last] : null;
  };
  /**
   * A lot with the frontage and area of two legal lots of its typology is cut in two, square to its street. One so large
   * that its halves would still stand over the lots beside them is cut at once into the number nearest its typology's
   * typical area.
   */
  const splitLarge = (list: Built[], block: number, only: (b: Built) => boolean = () => true, apart = false) => {
    for (let k = 0; k < list.length; k++) {
      const b = list[k]!;
      if (!only(b)) continue;
      const t = active.find((x) => x.id === b.lot.typology);
      const rq = t && reqs.get(t.id);
      if (!t || !rq || b.lot.frontage < 2 * rq.frontage - 1e-9 || b.lot.area < 2 * rq.area - 1e-9) continue;
      // Semi-detached and townhouse lots come in their groups: a large one is cut into lots that stand alone.
      const types = (t.kind === 'detached' ? [t] : lone()).filter((u) => mixOk([u.id, u.id], [t.id]) && (!apart || u.kind === 'detached'));
      let done = false;
      for (const c of cuts(b, SHARES)) {
        const h = halves(b.lot.polygon, c.p, c.d);
        if (!h) continue;
        for (const u of types) {
          const one = freeLot(h[0], u, block), two = one && freeLot(h[1], u, block);
          if (!one || !two) continue;
          const after = [...list.slice(0, k), one, two, ...list.slice(k + 1)];
          if (uneven(after, [one, two]) || fabricBad(after, [one, two])) continue;
          list.splice(k, 1, one, two);
          tally(b, -1); tally(one, 1); tally(two, 1);
          k--; done = true; break;
        }
        if (done) break;
      }
      const most = Math.floor(Math.min(b.lot.frontage / rq.frontage, b.lot.area / rq.area) + 1e-9), near = Math.round(b.lot.area / (medianArea(b.lot.typology) || b.lot.area));
      const counts = Array.from({ length: Math.max(0, most - 2) }, (_, i) => i + 3).sort((x, y) => Math.abs(x - near) - Math.abs(y - near) || x - y);
      if (!done) for (const n of counts) {
        for (const u of types) {
          const made = shareOut(b, n, u, block);
          if (!made) continue;
          const after = [...list.slice(0, k), ...made, ...list.slice(k + 1)];
          if (uneven(after, made) || fabricBad(after, made)) continue;
          list.splice(k, 1, ...made);
          tally(b, -1); for (const x of made) tally(x, 1);
          k--; done = true; break;
        }
        if (done) break;
      }
      // Where its own kind does not fit (land too shallow for a detached house's yards, say), a whole row of another may. The mix is a target, so it does not hold back land no other way of dividing uses.
      if (!done) for (const u of active) {
        const ru = reqs.get(u.id), least = u.kind === 'townhouse' ? u.unitsPerRow?.min ?? 1 : u.kind === 'semi-detached' ? 2 : 1;
        if (u.id === t.id || !ru || (apart && u.kind !== 'detached')) continue;
        const top = Math.floor(Math.min(b.lot.frontage / Math.max(ru.frontage, u.targetFrontage ?? 0), b.lot.area / ru.area) + 1e-9);
        for (let n = top; n >= Math.max(2, least, top - OTHER_ROWS); n--) {
          if (u.kind === 'semi-detached' && n % 2) continue;
          const made = shareOut(b, n, u, block);
          if (!made) continue;
          const after = [...list.slice(0, k), ...made, ...list.slice(k + 1)];
          if (uneven(after, made) || fabricBad(after, made)) continue;
          list.splice(k, 1, ...made);
          tally(b, -1); for (const x of made) tally(x, 1);
          k--; done = true; break;
        }
        if (done) break;
      }
      if (!done) b.lot.splitRefused = true;
    }
  };

  /**
   * Semi-detached and townhouse lots stand in their groups: a semi-detached house is two dwelling units side by side
   * (Chapter 800 definition, rulesets/OPEN_QUESTIONS.md item 4), and a townhouse row holds at least its typology's
   * `unitsPerRow.min` units. Two lots are in one group when they share a side lot line from the street (a rear lot line
   * does not count). A lot left out of a whole group (a lone semi, a short row, the odd lot of a run of semis) is
   * rebuilt as a detached lot where one passes the gate, else joins a lot beside it that still passes, else stays a lot
   * with status 'action' and a `lot.group.units` violation, for the person to fix by hand or accept: never passed off.
   */
  const keepGroups = (list: Built[], block: number) => {
    const near = offsetPolys(input.row, PARTY_REACH);
    const side = (a: Built, b: Built) => {
      const shared = intersection(offsetPolys([a.lot.polygon], PARTY_REACH), [b.lot.polygon]);
      return totalArea(shared) >= PARTY_REACH * DEFAULT_VALIDITY_PARAMS.minEdge && totalArea(intersection(shared, near)) > 0;
    };
    const detached = active.find((t) => t.kind === 'detached');
    // Lots already kept for the person's action: their group is not looked at again.
    const held = new Set<Built>();
    for (let changed = true; changed;) {
      changed = false;
      const kindOf = (b: Built) => active.find((t) => t.id === b.lot.typology);
      const seen = new Set<Built>();
      for (const b of list) {
        const t = kindOf(b);
        if (seen.has(b) || !t || t.kind === 'detached') continue;
        const group = [b];
        seen.add(b);
        for (let i = 0; i < group.length; i++) for (const x of list) if (!seen.has(x) && x.lot.typology === t.id && side(group[i]!, x)) { seen.add(x); group.push(x); }
        const least = t.kind === 'semi-detached' ? 2 : t.unitsPerRow?.min ?? 1;
        const odd = t.kind === 'semi-detached' && group.length % 2 === 1;
        if (group.length >= least && !odd) continue;
        if (group.some((x) => held.has(x))) continue;
        // The lots to change: the whole group if it is short, else one end lot of an odd run of semis. A short group of
        // two or more is first tried as one detached lot, since its lots may each be too narrow for one.
        const ends = group.filter((x) => group.filter((y) => y !== x && side(x, y)).length <= 1);
        const change = group.length < least ? group : [ends[0] ?? group[0]!];
        if (detached && change.length > 1) {
          const u = union(change.map((x) => x.lot.polygon));
          const one = u.length === 1 ? freeLot(u[0]!, detached, block) : null;
          const rest = list.filter((y) => !change.includes(y));
          if (one && !uneven([...rest, one], [one]) && !fabricBad([...rest, one], [one])) {
            for (const x of change) { list.splice(list.indexOf(x), 1); tally(x, -1); }
            list.push(one); tally(one, 1);
            changed = true;
            break;
          }
        }
        const keep: Built[] = [];
        for (const x of change) {
          const rest = list.filter((y) => y !== x && !keep.includes(y));
          const lone = detached && freeLot(x.lot.polygon, detached, block);
          list.splice(list.indexOf(x), 1);
          tally(x, -1);
          if (lone && !uneven([...rest, lone], [lone]) && !fabricBad([...rest, lone], [lone])) { list.push(lone); tally(lone, 1); continue; }
          // Else it joins a lot beside it that still passes the gate, as leftover land does; else it is held for the
          // person, who can move a side lot line, change its type, merge it or accept it (SPEC Phase 13).
          const into = touching(x.lot.polygon, rest.filter((y) => !held.has(y))).find((nb) => {
            const u = union([nb.lot.polygon], [x.lot.polygon]);
            if (u.length !== 1 || u[0]!.holes.length > nb.lot.polygon.holes.length || mergeBad(nb, u[0]!, nb.envelope().envelope)) return false;
            const was = { polygon: nb.lot.polygon, area: nb.lot.area, merged: nb.lot.merged };
            nb.lot.polygon = u[0]!; nb.lot.area = polygonArea(u[0]!); nb.lot.merged = true;
            if (!uneven(rest, [nb])) return true;
            nb.lot.polygon = was.polygon; nb.lot.area = was.area; nb.lot.merged = was.merged;
            return false;
          });
          if (into) continue;
          // Else it and a detached lot beside it are divided again, into two detached lots or one semi-detached pair.
          const other = !detached || t.kind !== 'semi-detached' ? null : touching(x.lot.polygon, rest.filter((y) => y.lot.typology === detached.id && !held.has(y))).flatMap((nb) => {
            const u = union([nb.lot.polygon], [x.lot.polygon]);
            if (u.length !== 1 || u[0]!.holes.length) return [];
            const both = { ...nb, lot: { ...nb.lot, polygon: u[0]! } }, others = rest.filter((y) => y !== nb);
            return [detached, t].flatMap((z) => cuts(both, SHARES).flatMap((c) => {
              const h = halves(u[0]!, c.p, c.d), wall = z === t ? c : undefined, one = h && freeLot(h[0], z, block, false, wall), two = one && freeLot(h[1], z, block, false, wall);
              return one && two && !uneven([...others, one, two], [one, two]) && !fabricBad([...others, one, two], [one, two]) ? [{ nb, made: [one, two] }] : [];
            }).slice(0, 1)).slice(0, 1);
          })[0];
          if (other) {
            list.splice(list.indexOf(other.nb), 1); tally(other.nb, -1);
            for (const m of other.made) { list.push(m); tally(m, 1); }
            continue;
          }
          keep.push(x);
        }
        // What none of these fixes is a lot again, held for the person's action with the group it stands in.
        const provided = change.length === group.length ? group.length : 1;
        for (const x of keep) {
          x.lot.status = 'action';
          x.lot.violations = [...x.lot.violations, {
            ruleId: 'lot.group.units', title: t.kind === 'semi-detached' ? 'Semi-detached lots in pairs' : 'Townhouse lots in a row',
            citation: GROUP_CITATION, comparator: 'min', unit: 'count', required: least, provided, delta: provided - least, geometryRef: x.lot.id,
          }];
          list.push(x); tally(x, 1); held.add(x);
        }
        changed = true;
        break;
      }
    }
  };

  /** Whether no house in the library stands on a lot that is not already left for the person. */
  const isBare = (b: Built) => { if (b.lot.review || b.lot.status === 'action') return false; const e = b.envelope(); return !takesHouse({ ...b.lot, envelope: e.envelope, lines: e.lines }); };
  /** A detached lot with a house on it from a piece of land, or null. */
  const home = (q: Polygon, t: Typology, block: number) => { const b = freeLot(q, t, block); return b && !isBare(b) ? b : cornerHome(q, t, block); };
  /** Whether a semi-detached lot and the one it shares a wall with cannot hold one house between them. */
  const splitPair = (x: Built, list: readonly Built[]) => {
    const own = (b: Built) => { const e = b.envelope(); return { ...b.lot, envelope: e.envelope, lines: e.lines }; }, me = own(x);
    return list.some((y) => y !== x && y.lot.typology === x.lot.typology && !y.lot.review && y.lot.status !== 'action' && besideLot(x.lot, y.lot) && !takesPair(me, own(y)));
  };

  /**
   * Half of a semi-detached pair can land on a corner of the site where its shared wall keeps every house from reaching
   * the street. The pair then moves one lot along and the detached lot beside it takes the corner: as many lots of each type.
   */
  const pairOffCorner = (list: Built[], block: number) => {
    const detached = active.find((t) => t.kind === 'detached');
    if (!detached) return;
    for (const x of [...list]) {
      const semi = active.find((t) => t.id === x.lot.typology);
      if (semi?.kind !== 'semi-detached' || !list.includes(x)) continue;
      const bare = isBare(x);
      if (!bare && !splitPair(x, list)) continue;
      const shared = x.envelope().lines.filter((l) => l.role === 'interiorSide' && !l.open);
      const mates = list.filter((y) => y !== x && y.lot.typology === semi.id && shared.some((l) => distToRow(pt((l.a.x + l.b.x) / 2, (l.a.y + l.b.y) / 2), [y.lot.polygon]) <= SAME_POINT));
      if (mates.length !== 1) continue;
      const mate = mates[0]!;
      if (!bare) {
        // Both take a house, but not one house: round the inside of a bend the halves would stand apart. Two detached
        // lots, then, on the line between them or, where one is short of room, on a line moved along the street.
        const u = union([x.lot.polygon, mate.lot.polygon]);
        const moved = u.length === 1 && !u[0]!.holes.length ? cuts({ ...x, lot: { ...x.lot, polygon: u[0]! } }, SHARES).flatMap((c) => { const h = halves(u[0]!, c.p, c.d); return h ? [h] : []; }) : [];
        for (const [p, q] of [[x.lot.polygon, mate.lot.polygon] as const, ...moved]) {
          const one = home(p, detached, block), two = one && home(q, detached, block);
          if (!one || !two) continue;
          const made = [one, two], after = [...list.filter((y) => y !== x && y !== mate), ...made];
          if (uneven(after, made) || fabricBad(after, made)) continue;
          for (const y of [x, mate]) tally(y, -1);
          for (const y of made) tally(y, 1);
          list.splice(0, list.length, ...after);
          break;
        }
        continue;
      }
      const lone = freeLot(x.lot.polygon, detached, block);
      if (!lone || isBare(lone)) continue;
      search: for (const next of list.filter((y) => y.lot.typology === detached.id && besideLot(mate.lot, y.lot))) {
        const u = union([mate.lot.polygon, next.lot.polygon]);
        if (u.length !== 1 || u[0]!.holes.length) continue;
        for (const c of cuts({ ...mate, lot: { ...mate.lot, polygon: u[0]! } }, SHARES)) {
          const h = halves(u[0]!, c.p, c.d), one = h && freeLot(h[0], semi, block, false, c), two = one && freeLot(h[1], semi, block, false, c);
          if (!one || !two || isBare(one) || isBare(two)) continue;
          const made = [lone, one, two], after = [...list.filter((y) => y !== x && y !== mate && y !== next), ...made];
          if (uneven(after, made) || fabricBad(after, made)) continue;
          for (const y of [x, mate, next]) tally(y, -1);
          for (const y of made) tally(y, 1);
          list.splice(0, list.length, ...after);
          break search;
        }
      }
    }
  };

  /** How far (m) the line between a corner lot and its neighbour is moved to give each room for a house: search steps. */
  const APART_SHIFTS = [0.5, 1, 1.5, 2.5, 4];
  /**
   * A detached lot with a house on it from a corner piece: as the cutter reads its front, else fronting either one of
   * its two streets and flanking the other, as a corner lot too shallow for a house on one street is wide enough on the other.
   */
  const cornerHome = (poly: Polygon, t: Typology, block: number): Built | null => {
    const plain = freeLot(poly, t, block, true);
    if (plain && !isBare(plain)) return plain;
    const ring = signedArea(poly.outer) < 0 ? [...poly.outer].reverse() : poly.outer, n = ring.length;
    const nextTo = (q: Pt, step: 1 | -1) => { const i = ring.findIndex((v) => len(v, q) <= SAME_POINT); return i < 0 ? null : ring[(i + step + n) % n]!; };
    const own = frontageChains(cleanOutline(ring), input.row, settingsFor({ outer: ring, holes: [] })).filter((c) => (c.start.kind === 'corner') !== (c.end.kind === 'corner'));
    for (const c of own) {
      const a = c.pts[0]!, b = c.pts[c.pts.length - 1]!, before = nextTo(a, -1), after = nextTo(b, 1);
      if (!before || !after) continue;
      const one = buildLot({ outer: ring, holes: poly.holes }, { t, width: cumulative(c.pts).at(-1)!, group: 0, openStart: true, openEnd: true }, c.pts, c.start.kind === 'corner' ? null : [a, before], c.end.kind === 'corner' ? null : [b, after], true, block, rules, mode, opts, measureSetback);
      const { envelope } = one.envelope();
      if (!envelope || (!relief && one.lot.violations.length) || one.lot.depth > graceDepth + 0.05 || lotFailsGate({ ...one.lot, envelope }, input.row, {}, relief) || isBare(one)) continue;
      return one;
    }
    return null;
  };
  /**
   * An attached lot at a street corner that no house fits, its shared wall being where the house would go, becomes a
   * detached lot. The other half of its pair does too; a townhouse row carries on one lot shorter, its next lot the new
   * end of the row. As many lots as before, each with a house, the line between the two moved along the street if need be.
   */
  const apartAtCorner = (list: Built[], block: number) => {
    const detached = active.find((t) => t.kind === 'detached');
    if (!detached) return;
    const sharedBy = (b: Built) => b.envelope().lines.filter((l) => l.role === 'interiorSide' && !l.open);
    const mateOver = (b: Built, l: LotLine) => list.find((y) => y !== b && y.lot.typology === b.lot.typology && distToRow(pt((l.a.x + l.b.x) / 2, (l.a.y + l.b.y) / 2), [y.lot.polygon]) <= SAME_POINT);
    for (const x of [...list]) {
      const t = active.find((v) => v.id === x.lot.typology);
      if (!t || !list.includes(x) || !isBare(x)) continue;
      if (t.kind === 'detached') {
        const turned = cornerHome(x.lot.polygon, t, block), after = turned && [...list.filter((y) => y !== x), turned];
        if (turned && after && !uneven(after, [turned]) && !fabricBad(after, [turned])) list.splice(0, list.length, ...after);
        continue;
      }
      const walls = sharedBy(x), mate = walls.length === 1 ? mateOver(x, walls[0]!) : undefined;
      if (!mate) continue;
      // The row past the mate, for a townhouse: it must still be long enough, and its next wall stays a shared one.
      const row = [x, mate];
      let next: LotLine | undefined;
      for (let at: Built | undefined = mate; at;) {
        const on: { l: LotLine; y: Built } | undefined = sharedBy(at).flatMap((l) => { const y = mateOver(at!, l); return y && !row.includes(y) ? [{ l, y }] : []; })[0];
        if (on && !next) next = on.l;
        at = on?.y; if (at) row.push(at);
      }
      const least = t.kind === 'townhouse' ? (t.unitsPerRow?.min ?? 3) : 0;
      const wall = next && { p: next.a, d: unit(pt(next.b.x - next.a.x, next.b.y - next.a.y)) };
      const second = (q: Polygon) => (t.kind === 'townhouse' ? freeLot(q, t, block, false, wall) : cornerHome(q, detached, block));
      const u = union([x.lot.polygon, mate.lot.polygon]);
      if (u.length !== 1 || u[0]!.holes.length) continue;
      const ways: [Polygon, Polygon | null][] = [[x.lot.polygon, mate.lot.polygon]];
      // The line between them moved a little along the street, so the mate is wide enough to stand apart; then further.
      const share = mate.lot.frontage / (mate.lot.frontage + x.lot.frontage), near = APART_SHIFTS.map((m) => m / (mate.lot.frontage + x.lot.frontage));
      for (const c of cuts({ ...x, lot: { ...x.lot, polygon: u[0]! } }, [...near.flatMap((m) => [share + m, 1 - share - m]), ...SHARES].filter((v) => v > 0 && v < 1))) { const h = halves(u[0]!, c.p, c.d); if (h) ways.push(h, [h[1], h[0]]); }
      // Last, one lot of the two: a lot fewer, but none that no house fits.
      ways.push([u[0]!, null]);
      for (const [a, b] of ways) {
        if (t.kind === 'townhouse' && (b ? !next || (row.length - 1 < least && row.length !== 3) : row.length > 2 && row.length - 2 < least)) continue;
        const one = cornerHome(a, detached, block);
        // A row left with two lots is a pair of semi-detached lots.
        const pair = t.kind === 'townhouse' && !!b && row.length === 3 && least > 2, semi = pair ? active.find((v) => v.kind === 'semi-detached') : undefined;
        const others = !one || !b ? [] : pair ? (semi ? [freeLot(b, semi, block, false, wall), freeLot(row[2]!.lot.polygon, semi, block, false, wall)] : [null]) : [second(b)];
        if (!one || others.some((v) => !v || isBare(v))) continue;
        const gone = [x, mate, ...(pair ? [row[2]!] : [])], made = [one, ...others as Built[]], after = [...list.filter((y) => !gone.includes(y)), ...made];
        if (uneven(after, made) || fabricBad(after, made)) continue;
        for (const y of gone) tally(y, -1);
        for (const y of made) tally(y, 1);
        list.splice(0, list.length, ...after);
        break;
      }
    }
  };

  /**
   * A semi-detached lot whose neighbour across the shared wall is no longer its other half (one of them was joined,
   * moved or divided again) finds a new one: a lot beside it in the same position, with the wall on the line between
   * them, else it becomes a detached lot. Without this, each half keeps a house of its own with a blank wall.
   */
  const pairLoose = (list: Built[], block: number, rounds = 3): void => {
    const detached = active.find((t) => t.kind === 'detached');
    const isSemi = (b: Built) => active.find((t) => t.id === b.lot.typology)?.kind === 'semi-detached' && b.lot.status !== 'action';
    const walls = (b: Built) => b.envelope().lines.filter((l) => l.role === 'interiorSide' && !l.open);
    const meets = (x: Built, y: Built) => walls(x).some((l) => { const m = pt((l.a.x + l.b.x) / 2, (l.a.y + l.b.y) / 2); return walls(y).some((o) => closestOnSegment(m, o.a, o.b).dist <= SAME_POINT); });
    /** The lots made here. One wide enough for two is divided again, and what that leaves without a partner is looked at once more. */
    const before = new Set(list);
    const fresh: Built[] = [];
    const swap = (gone: readonly Built[], made: readonly Built[]) => {
      const after = [...list.filter((y) => !gone.includes(y)), ...made];
      if (uneven(after, made) || fabricBad(after, made)) return false;
      for (const y of gone) tally(y, -1);
      for (const y of made) tally(y, 1);
      list.splice(0, list.length, ...after);
      fresh.push(...made);
      return true;
    };
    const semis = list.filter(isSemi), loose = semis.filter((x) => !semis.some((y) => y !== x && meets(x, y)));
    for (const x of loose) {
      if (!list.includes(x)) continue;
      const t = active.find((v) => v.id === x.lot.typology)!;
      const paired = loose.some((y) => {
        if (y === x || !list.includes(y) || y.lot.typology !== t.id) return false;
        const pairUp = (p: Polygon, q: Polygon, wall: { p: Pt; d: Pt }) => {
          const one = freeLot(p, t, block, false, wall), two = one && freeLot(q, t, block, false, wall);
          return !!one && !!two && meets(one, two) && !splitPair(one, [one, two]) && swap([x, y], [one, two]);
        };
        // On the line between them as it stands, if it is one line; else on a new one across the two together.
        const on = x.lot.polygon.outer.filter((a) => y.lot.polygon.outer.some((q) => len(a, q) <= SAME_POINT));
        if (on.length >= 2) {
          const a = on[0]!, b = on.reduce((far, q) => (len(q, a) > len(far, a) ? q : far), a);
          if (len(a, b) > SAME_POINT && pairUp(x.lot.polygon, y.lot.polygon, { p: a, d: unit(pt(b.x - a.x, b.y - a.y)) })) return true;
        }
        const u = union([x.lot.polygon, y.lot.polygon]);
        if (u.length !== 1 || u[0]!.holes.length) return false;
        return cuts({ ...x, lot: { ...x.lot, polygon: u[0]! } }, SHARES).some((c) => { const h = halves(u[0]!, c.p, c.d); return !!h && pairUp(h[0], h[1], c); });
      });
      if (paired) continue;
      const lone = detached && (freeLot(x.lot.polygon, detached, block) ?? cornerHome(x.lot.polygon, detached, block));
      if (lone && (!isBare(lone) || isBare(x)) && swap([x], [lone])) continue;
      if (detached) touching(x.lot.polygon, list.filter((y) => y.lot.typology === detached.id)).some((y) => {
        // Else it and a detached lot beside it are divided again, into a pair or two detached lots.
        const u = union([x.lot.polygon, y.lot.polygon]);
        if (u.length !== 1 || u[0]!.holes.length) return false;
        return cuts({ ...y, lot: { ...y.lot, polygon: u[0]! } }, SHARES).some((c) => {
          const h = halves(u[0]!, c.p, c.d);
          return !!h && [t, detached].some((z) => {
            const make = (q: Polygon) => (z === t ? freeLot(q, z, block, false, c) : home(q, z, block)), one = make(h[0]), two = one && make(h[1]);
            return !!one && !!two && !isBare(one) && !isBare(two) && (z !== t || (meets(one, two) && !splitPair(one, [one, two]))) && swap([x, y], [one, two]);
          });
        });
      });
    }
    if (!fresh.length) return;
    splitLarge(list, block, (b) => !before.has(b), true);
    if (rounds > 1) pairLoose(list, block, rounds - 1);
  };

  const fitCorners = (list: Built[], block: number) => { pairOffCorner(list, block); apartAtCorner(list, block); pairLoose(list, block); };

  /** How bad a block's division is, in lots: land no lot or park uses counts by the lots it could have held, and lots left for the person count too. */
  const badness = (pi: number, from: number): number => {
    const areas = built[pi]!.map((b) => b.lot.area).sort((a, b) => a - b), typical = Math.max(leastArea, areas[areas.length >> 1] ?? 0);
    const waste = remnants.slice(from).filter((r) => r.kind === 'remnant' || !r.use).reduce((a, r) => a + polygonArea(r.polygon), 0);
    const faults = fabricFaults(built[pi]!.map((b, i) => ({ ...b.lot, id: `k${i}` })), input.row).filter((f) => f.kind !== 'through-lots' && !f.review).length;
    // A lot no house fits is as bad as one left for the person: it is one.
    const bare = built[pi]!.filter(isBare).length;
    // Beside a rear lane, a lot that does not reach it has its cars at the street after all.
    const strips = input.lanes?.length ? beside(pieces[pi]!.poly, input.lanes).flatMap((l) => [...l.polygon]) : [];
    const off = strips.length ? built[pi]!.filter((b) => !totalArea(intersection(offsetPolys([b.lot.polygon], ON_LANE), strips))).length : 0;
    return (WASTE_WEIGHT * waste) / typical + FAULT_WEIGHT * faults + OFF_LANE * off + bare + built[pi]!.filter((b) => b.lot.review || b.lot.status === 'action').length;
  };
  /**
   * A block divided the usual way and, where that leaves bad land or lots for the person to settle, the other ways
   * (`Division`). Each is first cut without the search for leftover land, which is quick; the best, if it
   * beats the usual way cut as quickly, is then finished. The way with the most lots less its badness is kept, the
   * usual one on a tie. The first pass of a drag (`leftovers: 'defer'`) keeps to the usual way.
   */
  /**
   * Lots with a long line that runs at a slant to their own street. A block is shared between its streets along the
   * bisector of each corner, which leaves such lots where a short street meets a long one, square block or not. The
   * other way is the ordinary one on a plan: the lots all face the long street and the corner lot flanks the short one.
   */
  const slanted = (list: readonly Built[]): number => list.filter((b) => {
    const f = b.envelope().lines.filter((l) => l.role === 'front').sort((x, y) => len(y.a, y.b) - len(x.a, x.b))[0]; if (!f) return false;
    const d = unit(pt(f.b.x - f.a.x, f.b.y - f.a.y)), r = b.lot.polygon.outer;
    return r.some((p, i) => { const q = r[(i + 1) % r.length]!, l = len(p, q); if (l < SLANT_LONG) return false; const u = unit(pt(q.x - p.x, q.y - p.y)), c = Math.abs(u.x * d.x + u.y * d.y), at = (Math.acos(Math.min(1, c)) * 180) / Math.PI; return at > SLANT_DEG && at < 90 - SLANT_DEG; });
  }).length;
  const rowsAndOthers = active.some((t) => t.kind === 'townhouse') && active.some((t) => t.kind !== 'townhouse');
  let quickPass = false;
  /** Every strip of the block just divided filled up, with nothing left to search for: its quick cut is its full one. */
  let bare = false;
  /** Those cuts, by block and by what it was asked for, so that none is made twice. */
  const bareCuts = new Map<string, { chains: number[]; built: Kept[]; dropped: number; mix: ReturnType<typeof mixNow>; score: number }>();
  const doPiece = (piece: { block: number; poly: Polygon }, pi: number) => {
    const quick = quickPass;
    driveway = beside(piece.poly, input.lanes).length ? 0 : drivewayAtStreet;
    const r0 = remnants.length, d0 = dropped, mix0 = mixNow();
    type Way = Division & { bends?: typeof onBends };
    const run = (how: Way, defer: boolean, rear = false) => {
      sharedRear = rear; onBends = how.bends;
      built[pi] = []; remnants.length = r0; dropped = d0; mixBack(mix0);
      const chains = divide(piece, pi, how, defer);
      return { how, chains, built: built[pi]!, rem: remnants.slice(r0), dropped, mix: mixNow(), score: built[pi]!.length - badness(pi, r0) };
    };
    const at = own ? `${pi}|${JSON.stringify(own.parts)}` : null, had = at ? bareCuts.get(at) : undefined;
    const usual = had ? { how: {} as Way, chains: had.chains, built: had.built.map(fromKept), rem: [] as Remnant[], dropped: d0 + had.dropped, mix: had.mix, score: had.score } : run({}, quick);
    if (had) { sharedRear = false; onBends = undefined; built[pi] = usual.built; remnants.length = r0; dropped = usual.dropped; mixBack(usual.mix); }
    else if (at && bare && !usual.rem.length) bareCuts.set(at, { chains: usual.chains, built: usual.built.map((b) => ({ lot: structuredClone(b.lot), make: b.make })), dropped: usual.dropped - d0, mix: usual.mix, score: usual.score });
    const unused = (rem: readonly Remnant[]) => rem.filter((r) => r.kind === 'remnant' || !r.use).reduce((t, r) => t + polygonArea(r.polygon), 0);
    /**
     * Where land is left that lies past the depth rows are cut to, the best way again with rows that run to the line midway between
     * their streets, however far that is (SPEC 27.A2): a lot deeper than wanted breaks no rule, and land in no lot does. Kept where
     * less land is left and no more lots are at fault.
     */
    const reachAll = (was: ReturnType<typeof run>, again: typeof run) => {
      if (!input.reach || !Number.isFinite(graceDepth) || unused(was.rem) < DEEP_LAND) return was;
      const far = Math.max(0, ...was.rem.filter((r) => r.kind === 'remnant' || !r.use).flatMap((r) => r.polygon.outer.map((v) => distToRow(v, input.row)))); if (far <= graceDepth + 0.05) return was;
      const had = graceDepth, bad = (x: typeof was) => x.built.filter((b) => b.lot.status === 'action' || isBare(b)).length; let best = was;
      try { for (const rear of [false, true]) { graceDepth = far + 1; const x = again(was.how, false, rear); if (unused(x.rem) < unused(best.rem) - DUST && bad(x) <= bad(was)) best = x; } } finally { graceDepth = had; }
      return best;
    };
    const squarer = (was: ReturnType<typeof run>, again: typeof run) => {
      if (usual.chains.length < 2 || usual.chains.length > FEW_STREETS) return was;
      // Only the short side street of a single row: it meets the longer street at one end and stops at land that is not a street at the other.
      const { chains } = blockStrips(piece.poly, input.row, settingsFor(piece.poly)), long = (i: number) => cumulative(chains[i]!.pts).at(-1)!;
      const sides = usual.chains.filter((i) => { const { start, end } = chains[i]!, [met, free] = start.kind === 'corner' ? [start, end] : [end, start]; return met.kind === 'corner' && free.kind === 'free' && !!chains[met.other] && long(met.other) > long(i); });
      const lean = sides.length ? slanted(was.built) : 0; if (lean < SLANT_MANY) return was;
      const open = (rem: typeof was.rem) => rem.filter((r) => r.kind === 'remnant' || !r.use).reduce((t, r) => t + polygonArea(r.polygon), 0), had = open(was.rem);
      const good = (x: typeof was) => x.score >= was.score - SLANT_GIVES * lean && open(x.rem) <= had + DUST && !slanted(x.built);
      // Cut without the search for leftover land first, which is quick; only the best is finished.
      const next = sides.map((without) => again({ without }, true)).filter((x) => !slanted(x.built) && x.score >= was.score * NEAR_USUAL - SLANT_GIVES * lean).sort((x, y) => y.score - x.score)[0];
      const done = next && again(next.how, false);
      return done && good(done) ? done : was;
    };
    if (quick || !usual.built.length || usual.built.length - usual.score < BAD_ENOUGH) {
      if (!quick && usual.built.length) { const sq = reachAll(squarer(usual, run), run); sharedRear = false; onBends = undefined; built[pi] = sq.built; remnants.length = r0; remnants.push(...sq.rem); dropped = sq.dropped; mixBack(sq.mix); }
      if (usual.built.length - usual.score >= 1) fitCorners(built[pi]!, piece.block); else pairLoose(built[pi]!, piece.block);
      return;
    }
    const ways: Way[] = [{ shortKeeps: true }, { bentRear: true }, ...(rowsAndOthers ? [{ bends: 'mix' as const }, { bends: 'detached' as const }] : []), ...(usual.chains.length > 1 && usual.chains.length <= FEW_STREETS ? usual.chains.map((without) => ({ without })) : [])];
    const first = run({}, true).score;
    const next = ways.map((how) => run(how, true)).filter((x) => x.score > first + 1e-9 && x.score >= NEAR_USUAL * usual.score).sort((x, y) => y.score - x.score)[0];
    const other = next && run(next.how, false);
    let best = other && other.score > usual.score + 1e-9 ? other : usual;
    // Then, where land is still left that no lot or park uses, the best way again with rear lines moved back over land too
    // shallow for a row, kept where that comes out better.
    if (best.rem.some((r) => r.kind === 'remnant' || !r.use)) { const seam = run(best.how, false, true); if (seam.score > best.score + 1e-9) best = seam; }
    best = reachAll(best, run);
    // One straight rear line leaves the rows unlike each other in depth, so it has to save lots: more of them the further it may stray.
    // Where a way makes the same strips as one already cut, the rear line was straight already and cutting it again would change nothing.
    const stripsOf = (how: Way) => JSON.stringify(blockStrips(piece.poly, input.row, settingsFor(piece.poly), how).strips.map((x) => x.ring));
    const cut = new Set<string>();
    for (const [straightRear, saves] of STRAIGHT_SAVES) if (best.built.length - best.score >= saves) {
      if (!cut.size) cut.add(stripsOf({}));
      const strips = stripsOf({ straightRear });
      if (cut.has(strips)) continue;
      cut.add(strips);
      const x = run({ straightRear }, false);
      if (x.score >= best.score + saves) best = x;
    }
    best = squarer(best, run);
    sharedRear = false; onBends = undefined;
    built[pi] = best.built; remnants.length = r0; remnants.push(...best.rem); dropped = best.dropped; mixBack(best.mix);
    fitCorners(built[pi]!, piece.block);
  };
  /** One division of a block; returns the chains that fronted lots. */
  const divide = ({ block, poly }: { block: number; poly: Polygon }, pi: number, how: Division, defer: boolean): number[] => {
    current = poly;
    const bs = blockStrips(poly, input.row, settingsFor(poly), how);
    const order = bs.strips.map((_, k) => k).sort((a, b) => {
      const la = steady(cumulative(bs.strips[a]!.front).at(-1)!), lb = steady(cumulative(bs.strips[b]!.front).at(-1)!);
      return lb - la || a - b;
    });
    const left: Polygon[] = [...bs.leftover];
    for (const k of order) {
      const strip = bs.strips[k]!;
      const got = solveSplit(strip, block, poly.holes, true);
      if (got.lots.length) { built[pi]!.push(...got.lots); left.push(...got.rest.map((r) => ({ outer: r, holes: [] }))); }
      else left.push({ outer: strip.ring, holes: [] });
    }
    const merged = left.length > 1 ? union(left) : left;
    const rest = (merged.length && poly.holes.length ? difference(merged, poly.holes.map((h) => ({ outer: h, holes: [] }))) : merged).filter((q) => polygonArea(q) >= DUST).map((q) => ({ q }));
    tidyBlock(poly, built[pi]!, rest);
    // A hairline crumb of the boolean lattice joins the leftover piece it touches, else a lot it touches that still
    // passes the whole gate with it: it is not land of its own.
    const homes: { poly: () => Polygon; set: (q: Polygon) => boolean }[] = [
      ...rest.map((r) => ({ poly: () => r.q, set: (q: Polygon) => { r.q = q; return true; } })),
      ...built[pi]!.map((b) => ({ poly: () => b.lot.polygon, set: (q: Polygon) => {
        const env = b.envelope();
        if (mergeBad(b, q, env.envelope)) return false;
        // Not so much more land that it stands out from the lots beside it.
        if (polygonArea(q) > b.lot.area * growth) return false;
        const was = { polygon: b.lot.polygon, area: b.lot.area };
        b.lot.polygon = q; b.lot.area = polygonArea(q);
        // Over the neighbour area ratio it is the last choice, and then a pocket lot, as where such land is shared below.
        if (uneven(built[pi]!, [b])) { if (growth === firstGrowth) { Object.assign(b.lot, was); return false; } b.lot.pocket = true; }
        if (growth > firstGrowth) b.lot.merged = true;
        return true;
      } })),
    ];
    // Landlocked land joins a lot that grows by little first; what is still left joins a street-fronting open space
    // block it touches, else an end lot that stays within the end-lot area target (the lot is marked merged).
    const firstGrowth = 1 + (limitRatio - 1) * LANDLOCKED_SHARE;
    let growth = firstGrowth;
    for (const pass of [0, 1]) {
    if (pass) growth = END_LOT_AREA;
    for (const r of [...rest]) {
      // Also a piece with no use and no street to front (land behind lots at a site corner): it joins a lot beside it
      // that still passes the whole gate, rather than stand as back land.
      const landlocked = !crumb(r.q) && !openSpaceUse(r.q, rowUnion, openSpace) && frontageOf(r.q, rowUnion) < openSpace.accessWidth;
      if (!crumb(r.q) && !landlocked) continue;
      const grown = offsetPolys([r.q], CRUMB_REACH);
      if (pass && !landlocked) continue;
      const open = (q: Polygon) => !!openSpaceUse(q, rowUnion, openSpace) || frontageOf(q, rowUnion) >= openSpace.accessWidth;
      const options = homes.filter((h, k) => h.poly() !== r.q && !crumb(h.poly()) && (!landlocked || k >= rest.length || (pass && open(h.poly())))).map((h) => ({ h, touch: totalArea(intersection(grown, [h.poly()])) })).filter((x) => x.touch > 0).sort((a, b) => b.touch - a.touch);
      const home = options.find(({ h }) => { const u = union([h.poly()], [r.q]); return u.length === 1 && u[0]!.holes.length <= h.poly().holes.length && h.set(u[0]!); });
      // Else a crumb of lattice size (a point rounded off a street line) is dropped: it is no land at all.
      if (!home && (landlocked || polygonArea(r.q) >= LATTICE_CRUMB)) continue;
      const i = rest.indexOf(r);
      rest.splice(i, 1);
      homes.splice(i, 1);
    }
    }
    // Last, a landlocked piece behind several lots is shared among them: the side lines they share are carried on into
    // it, and each lot takes what lies between its own side lines, if it still passes the whole gate with it.
    for (const r of [...rest]) {
      const landlocked = !crumb(r.q) && !openSpaceUse(r.q, rowUnion, openSpace) && frontageOf(r.q, rowUnion) < openSpace.accessWidth;
      // So is a hairline strip along several lots, which none of them can take whole.
      if (!landlocked && !crumb(r.q)) continue;
      const shares = corridorShares(r.q, built[pi]!);
      if (!shares) continue;
      const before = shares.map(({ b }) => ({ b, polygon: b.lot.polygon, area: b.lot.area, merged: b.lot.merged, pocket: b.lot.pocket }));
      growth = END_LOT_AREA;
      const ok = shares.every(({ b, part }) => {
        const u = union([b.lot.polygon], part);
        if (u.length !== 1 || u[0]!.holes.length > b.lot.polygon.holes.length) return false;
        const env = b.envelope();
        if (mergeBad(b, u[0]!, env.envelope)) return false;
        if (polygonArea(u[0]!) > b.lot.area * growth) return false;
        b.lot.polygon = u[0]!; b.lot.area = polygonArea(u[0]!); b.lot.merged = true; return true;
      });
      // Nor may a share leave a lot over the neighbour area ratio with a lot beside it, unless it stays within the
      // end-lot area target of the median lot of its typology: then it is a pocket lot.
      const beside = (x: Lot, y: Lot) => x.polygon.outer.filter((a) => y.polygon.outer.some((q) => Math.hypot(a.x - q.x, a.y - q.y) <= SAME_POINT)).length >= 2;
      const median = (t: string) => { const a = built[pi]!.filter((o) => o.lot.typology === t).map((o) => o.lot.area).sort((x, y) => x - y); return a[a.length >> 1] ?? 0; };
      const even = ok && shares.every(({ b }) => {
        if (b.lot.corner || b.lot.knuckle) return true;
        const fine = built[pi]!.every((o) => o === b || o.lot.corner || o.lot.knuckle || o.lot.typology !== b.lot.typology || !beside(b.lot, o.lot)
          || Math.max(b.lot.area, o.lot.area) / (Math.min(b.lot.area, o.lot.area) || 1) <= limitRatio + 1e-9);
        if (fine) return true;
        if (b.lot.area > END_LOT_AREA * median(b.lot.typology) + 1e-9) return false;
        b.lot.pocket = true; return true;
      });
      if (!even) { for (const x of before) { x.b.lot.polygon = x.polygon; x.b.lot.area = x.area; x.b.lot.merged = x.merged; x.b.lot.pocket = x.pocket; } continue; }
      const i = rest.indexOf(r);
      rest.splice(i, 1);
      homes.splice(i, 1);
    }
    // Last resort for landlocked land (SPEC 7.3: no orphan piece): it joins the lot it shares the longest line with,
    // where the join is one piece and the land is smaller than two typical lots. Area only grows, so the lot keeps its frontage and area rules; a
    // shape fault it may gain is reported by the gate rather than an orphan left.
    for (const r of [...rest]) {
      const landlocked = !crumb(r.q) && !openSpaceUse(r.q, rowUnion, openSpace) && frontageOf(r.q, rowUnion) < openSpace.accessWidth;
      if (!landlocked && !crumb(r.q)) continue;
      const grown = offsetPolys([r.q], CRUMB_REACH);
      // Open land on a street it touches takes it first: the block stays public land with frontage, and no lot grows
      // round the backs of its neighbours.
      const openHome = rest.filter((o) => o !== r && frontageOf(o.q, rowUnion) >= openSpace.accessWidth && totalArea(intersection(grown, [o.q])) > 0)
        .map((o) => ({ o, u: union([o.q], [r.q]) })).find(({ o, u }) => u.length === 1 && u[0]!.holes.length <= o.q.holes.length);
      if (openHome) {
        openHome.o.q = openHome.u[0]!;
        const i = rest.indexOf(r);
        rest.splice(i, 1);
        homes.splice(i, 1);
        continue;
      }
      // Several lots along it: their side lines carried on to the far edge divide it, as a person would draw it. The lots
      // may grow past the area targets here (pocket lots, OPEN_QUESTIONS Y19), but keep every shape rule: one lot
      // wrapped round the backs of the others is worse.
      const fan = fanShares(r.q, built[pi]!);
      if (fan) {
        for (const { b, polygon } of fan) { const own = b.lot.area; b.lot.polygon = polygon; b.lot.area = polygonArea(polygon); if (b.lot.area > own + SAME_POINT) { b.lot.merged = true; b.lot.pocket = true; } }
        const i = rest.indexOf(r);
        rest.splice(i, 1);
        homes.splice(i, 1);
        continue;
      }
      const options = built[pi]!.map((b) => ({ b, touch: totalArea(intersection(grown, [b.lot.polygon])) })).filter((x) => x.touch > 0).sort((a, b) => b.touch - a.touch);
      const home = options.find(({ b }) => {
        // Land the size of two typical lots is undivided land, not a pocket: it stays red (OPEN_QUESTIONS Y23).
        if (polygonArea(r.q) >= JOIN_LOTS * medianArea(b.lot.typology)) return false;
        const u = union([b.lot.polygon], [r.q]);
        if (u.length !== 1 || u[0]!.holes.length > b.lot.polygon.holes.length) return false;
        // A pocket lot (OPEN_QUESTIONS Y19): it holds land no other lot can, so the neighbour area ratio does not apply.
        b.lot.polygon = u[0]!; b.lot.area = polygonArea(u[0]!); b.lot.merged = true; b.lot.pocket = true; return true;
      });
      if (!home) continue;
      const i = rest.indexOf(r);
      rest.splice(i, 1);
      homes.splice(i, 1);
    }
    // Street-fronting land the strips left open is a lot wherever a legal lot fits (SPEC 7.3): as drawn, else by moving
    // the side line it shares with the lot beside it square to the street, else joined to that lot. Then a lot with
    // room for two legal lots is split in two, square to its street.
    // A piece every way failed on is not tried again while its block stands as it did then: the searches read the block's
    // lots and open land, so they would fail the same way.
    const failedAt = new Map<string, string>(), overMix = new Set<string>();
    const ringKey = (q: Polygon) => q.outer.map((v) => `${v.x},${v.y}`).join(';');
    const blockState = () => [...built[pi]!.map((b) => ringKey(b.lot.polygon)), '|', ...rest.map((x) => ringKey(x.q))].join('/');
    // Deferred, the loop runs once to fill lattice holes and searches nothing: a piece it would search is PENDING below.
    const tried = (q: Polygon) => !crumb(q) && frontageOf(q, rowUnion) >= leastFrontage - 1e-9 && polygonArea(q) >= leastArea - 1e-9;
    const recutAll = (aside: boolean) => {
    mixAside = aside; foundAt = trials;
    for (let round = 0, more = true; more && round < RECUT_ROUNDS; round++) { more = false;
    for (const r of [...rest]) {
      // A hole of the boolean lattice inside a piece (a millionth of a square metre) is filled: it is part of the piece,
      // and a piece with a hole is never cut.
      if (r.q.holes.some((h) => Math.abs(signedArea(h)) < LATTICE_HOLE)) r.q = { outer: r.q.outer, holes: r.q.holes.filter((h) => Math.abs(signedArea(h)) >= LATTICE_HOLE) };
      if (!tried(r.q) || defer) continue;
      if (tired()) break;
      const key = ringKey(r.q), state = blockState();
      if (failedAt.get(key) === state && !(aside && overMix.delete(key))) continue;
      mixRefused = false;
      backOpen.length = 0;
      (globalThis as any).__rc?.push(`LOOP ${Math.round(polygonArea(r.q))} holes=${r.q.holes.map((h) => Math.abs(signedArea(h)).toExponential(1)).join(",")} n=${r.q.outer.length} front=${frontageOf(r.q, rowUnion).toFixed(1)}`);
      if (reclaim(r.q, built[pi]!, block, rest) || recut(r.q, built[pi]!, block, rest) || cornerFirst(r.q, built[pi]!, block, rest) || rearShare(r.q, built[pi]!, block, rest) || reshare(r.q, built[pi]!, block, rest) || swing(r.q, built[pi]!, block, rest) || peel(r.q, built[pi]!, block, rest)) {
        foundAt = trials;
        const i = rest.indexOf(r); rest.splice(i, 1); homes.splice(i, 1);
        for (const q of backOpen) { const e = { q }; rest.push(e); homes.push({ poly: () => e.q, set: (x: Polygon) => { e.q = x; return true; } }); }
        more = true;
      } else { failedAt.set(key, blockState()); if (mixRefused && !aside) overMix.add(key); }
    }
    }
    mixAside = false;
    };
    bare = !rest.length;
    recutAll(false);
    splitLarge(built[pi]!, block);
    if (input.keepGroups !== false) keepGroups(built[pi]!, block);
    // Last, street land no lot could be cut from joins a lot beside it, the one it shares the longest line with first
    // (maintainer decision 2026-12-22): a larger or irregular lot for the person to review, not land left over. The lot
    // is measured again with the land, since a strip along a side street makes it a corner lot with other requirements:
    // it must meet every by-law rule and hold a building inside its setbacks. Only the generator's own shape and size
    // targets give way, and only for land that is truly left over: a piece the size of two typical lots is undivided land
    // and stays red. A block tip between converging streets stays a parkette; a piece no lot can take stays red.
    /** Any part under JOIN_STRIP wide and over that length squared in area (a sharp corner alone leaves less), or two parts held together by one of any area. */
    const hasStrip = (q: Polygon) => { const wide = offsetPolys([q], -JOIN_STRIP / 2); return wide.length > 1 || difference([q], offsetPolys(wide, JOIN_STRIP / 2 + CRUMB_REACH)).some((x) => polygonArea(x) > JOIN_STRIP * JOIN_STRIP); };
    /** The lot beside a piece that takes it, or null. The lot is changed. */
    const join = (q: Polygon): Built | null => touching(q, built[pi]!).find((b) => {
      const t = active.find((x) => x.id === b.lot.typology);
      if (polygonArea(q) >= JOIN_LOTS * medianArea(b.lot.typology)) return false;
      const u = union([b.lot.polygon], [q]);
      if (!t || u.length !== 1 || u[0]!.holes.length > b.lot.polygon.holes.length) return false;
      const m = measureFree(despike(u[0]!), t, block)?.b;
      if (!m || (!relief && m.lot.violations.some((v) => !SHAPE_RULE.test(v.ruleId)))) return false;
      const hard = lotFaults({ ...m.lot, envelope: m.envelope().envelope }, input.row, {}, relief).some((f) => f.kind === 'no-envelope' || f.kind === 'topology');
      if (hard || hasStrip(m.lot.polygon)) return false;
      const group = b.lot.violations.filter((v) => v.ruleId === 'lot.group.units');
      tally(b, -1);
      b.lot = { ...b.lot, polygon: m.lot.polygon, area: m.lot.area, frontage: m.lot.frontage, depth: m.lot.depth, corner: m.lot.corner, requirements: m.lot.requirements,
        violations: [...m.lot.violations, ...group], status: b.lot.status === 'action' ? 'action' : m.lot.status, pocket: true, splitRefused: b.lot.splitRefused, review: JOINED_REVIEW };
      b.envelope = m.envelope;
      b.make = m.make;
      tally(b, 1);
      return true;
    }) ?? null;
    const joinAll = () => { for (const r of [...rest]) {
      const q = despike(r.q);
      if (q.outer.length < 3 || !tried(q) || parkAtNeck(q)) continue;
      const w = tipAngle(q);
      if (w > DEFAULT_VALIDITY_PARAMS.sideSkewDeg + 1e-9 && w < DEFAULT_VALIDITY_PARAMS.cornerFrontAngleDeg - 1e-9) continue;
      if (!join(q)) continue;
      rest.splice(rest.indexOf(r), 1);
    } };
    /** Pieces held together only by a hairline of the boolean lattice (along a site edge behind a row of lots, say) become separate land, each to find its own home. True where there were any. */
    const apart = () => {
      let any = false;
      for (const r of [...rest]) {
        const wide = offsetPolys([r.q], -JOIN_STRIP / 2);
        if (wide.length < 2) continue;
        // Each part grows back over the land round it in turn; what is left goes to the part it makes one piece with.
        let left = [r.q];
        const parts = wide.flatMap((w) => { const own = intersection(offsetPolys([w], JOIN_STRIP / 2), left).sort((x, y) => polygonArea(y) - polygonArea(x)).slice(0, 1); left = difference(left, own); return own; });
        const whole = left.filter((q) => polygonArea(q) >= LATTICE_CRUMB).every((q) => {
          const i = parts.findIndex((x) => { const u = union([x], [q]); return u.length === 1 && u[0]!.holes.length <= x.holes.length; });
          if (i >= 0) parts[i] = union([parts[i]!], [q])[0]!;
          return i >= 0;
        });
        if (!whole || parts.length < 2) continue;
        rest.splice(rest.indexOf(r), 1, ...parts.map((q) => ({ q })));
        any = true;
      }
      return any;
    };
    if (!defer) { joinAll(); if (apart()) joinAll(); }
    // Land still left with only a notch in the way of a legal lot: cut straight across the notch, and the corner of land
    // past the cut joins the lot it lies against as any such land does, for the person to review.
    if (!defer) for (const r of [...rest]) for (const cut of unnotched(r.q)) {
      const list = built[pi]!;
      const b = lone().filter((t) => mixOk([t.id])).map((t) => freeLot(cut.lot, t, block, true)).find((x) => x && settle(list, x) && !fabricBad([...list, x], [x]));
      if (!b) continue;
      list.push(b); tally(b, 1);
      if (cut.rest.every((q) => join(q))) { rest.splice(rest.indexOf(r), 1); break; }
      list.splice(list.indexOf(b), 1); tally(b, -1);
    }
    // A lot with room for two legal lots is two lots, wherever it came from: one that took leftover land (with nothing
    // left to review), or one the group step made. Lots already refused are not tried again.
    splitLarge(built[pi]!, block, (b) => !b.lot.splitRefused);
    // A landlocked piece the re-cuts left behind (a site corner past the end of a deep lot, say) joins the lot it shares
    // the longest line with, where that lot has no more faults with it than without (SPEC 7.3: no orphan piece).
    const lotFaultsOf = (b: Built, polygon: Polygon) => lotFaults({ ...b.lot, polygon, envelope: b.envelope().envelope }, input.row, {}, relief).length;
    if (!defer) for (const r of [...rest]) {
      const q = despike(r.q), area = q.outer.length < 3 ? 0 : polygonArea(q);
      if (area < LATTICE_CRUMB || openSpaceUse(q, rowUnion, openSpace) || frontageOf(q, rowUnion) >= openSpace.accessWidth || backsOntoEdge(q)) continue;
      const grown = offsetPolys([q], CRUMB_REACH);
      const near = built[pi]!.map((b) => ({ b, touch: totalArea(intersection(grown, [b.lot.polygon])) })).filter((x) => x.touch > 0).sort((x, y) => y.touch - x.touch);
      const taken = near.some(({ b }) => {
        if (area >= JOIN_LOTS * medianArea(b.lot.typology)) return false;
        const u = union([b.lot.polygon], [q]);
        if (u.length !== 1 || u[0]!.holes.length > b.lot.polygon.holes.length || lotFaultsOf(b, u[0]!) > lotFaultsOf(b, b.lot.polygon)) return false;
        b.lot.polygon = u[0]!; b.lot.area = polygonArea(u[0]!); b.lot.merged = true; b.lot.pocket = true;
        return true;
      });
      if (taken) rest.splice(rest.indexOf(r), 1);
    }
    // Street land too deep for a lot, or with a tail behind its neighbours, is cut where a lot line beside it carries on
    // across it: the front is a lot, and the land behind joins the lot there whose faults it does not add to.
    const trimmed = (q: Polygon): boolean => {
      const near = touching(q, built[pi]!);
      for (const nb of near) for (const [i, a] of nb.lot.polygon.outer.entries()) {
        const b = nb.lot.polygon.outer[(i + 1) % nb.lot.polygon.outer.length]!;
        if (len(a, b) < DEFAULT_VALIDITY_PARAMS.minEdge || fronts(a, b, input.row)) continue;
        const h = halves(q, a, unit(pt(b.x - a.x, b.y - a.y)));
        if (!h) continue;
        const [ahead, behind] = frontageOf(h[0], rowUnion) >= frontageOf(h[1], rowUnion) ? h : [h[1], h[0]];
        if (frontageOf(ahead, rowUnion) < leastFrontage || frontageOf(behind, rowUnion) > SAME_POINT) continue;
        // A thin spur behind the lots beside it is no part of the lot in front.
        const front = intersection(offsetPolys(offsetPolys([ahead], -JOIN_STRIP / 2), JOIN_STRIP / 2), [ahead]).sort((x, y) => polygonArea(y) - polygonArea(x))[0];
        const lot = front && lone().map((t) => freeLot(despike(front), t, block)).find((x) => x && mixOk([x.lot.typology]) && settle(built[pi]!, x) && !fabricBad([...built[pi]!, x], [x]));
        if (!lot) continue;
        const was = built[pi]!.map((o) => ({ o, lot: { ...o.lot } }));
        const homed = union([behind, ...difference([ahead], [front])]).filter((x) => polygonArea(x) >= LATTICE_CRUMB).every((x) => touching(x, built[pi]!).some((o) => {
          const u = union([o.lot.polygon], [x]);
          if (u.length !== 1 || u[0]!.holes.length > o.lot.polygon.holes.length || polygonArea(x) >= JOIN_LOTS * medianArea(o.lot.typology)) return false;
          const shape = despike(u[0]!);
          if (hasStrip(shape) || lotFaultsOf(o, shape) > lotFaultsOf(o, o.lot.polygon)) return false;
          o.lot.polygon = shape; o.lot.area = polygonArea(shape); o.lot.merged = true; o.lot.pocket = true;
          return true;
        }));
        if (!homed) { for (const x of was) Object.assign(x.o.lot, x.lot); continue; }
        built[pi]!.push(lot); tally(lot, 1);
        return true;
      }
      return false;
    };
    if (!defer) for (const r of [...rest]) if (tried(r.q) && !parkAtNeck(r.q) && trimmed(despike(r.q))) rest.splice(rest.indexOf(r), 1);
    // Land that would be left red, or with no way in, is divided with the lots beside it down to the true rear boundary.
    if (!defer) for (const r of [...rest]) {
      const q = despike(r.q);
      if (q.outer.length < 3 || crumb(q) || polygonArea(q) < LATTICE_CRUMB || q.holes.length) continue;
      const red = tried(q) ? !parkAtNeck(q) : frontageOf(q, rowUnion) < openSpace.accessWidth && !openSpaceUse(q, rowUnion, openSpace) && !backsOntoEdge(q);
      if (!red) continue;
      // Land with no way in that no lot takes cleanly joins one for the person to review, as street land does.
      if (relineate(q, built[pi]!, block) || (!tried(q) && join(q))) rest.splice(rest.indexOf(r), 1);
    }
    // Land still left on a street is divided as a person would: the lot at the street first, a detached one, and the land
    // behind and beside it to the lots it lies against. Land of it still on a street is looked at again the same way.
    // Nothing is taken where land would be left with no way in.
    const homed = (x: Polygon): boolean => {
      const list = built[pi]!;
      const taken = touching(x, list).some((o) => {
        const u = union([o.lot.polygon], [x]);
        if (u.length !== 1 || u[0]!.holes.length > o.lot.polygon.holes.length || polygonArea(x) >= JOIN_LOTS * medianArea(o.lot.typology)) return false;
        const shape = despike(u[0]!);
        if (hasStrip(shape) || lotFaultsOf(o, shape) > lotFaultsOf(o, o.lot.polygon)) return false;
        o.lot.polygon = shape; o.lot.area = polygonArea(shape); o.lot.merged = true; o.lot.pocket = true;
        return true;
      });
      if (taken) return true;
      const fan = fanShares(x, list);
      if (fan) { for (const { b, polygon } of fan) if (polygonArea(polygon) > b.lot.area + SAME_POINT) { b.lot.polygon = polygon; b.lot.area = polygonArea(polygon); b.lot.merged = true; b.lot.pocket = true; } else b.lot.polygon = polygon; return true; }
      return !!join(x);
    };
    const frontFirst = (q: Polygon): Polygon[] | null => {
      const list = built[pi]!, single = active.filter((t) => t.kind === 'detached');
      for (const sq of squared(q)) for (const t of single) {
        const lot = freeLot(despike(sq.lot), t, block);
        if (!lot || !settle(list, lot) || fabricBad([...list, lot], [lot])) continue;
        const was = list.map((b) => ({ b, lot: { ...b.lot }, envelope: b.envelope, make: b.make })), mix = mixNow();
        list.push(lot); tally(lot, 1);
        const parts = sq.rest.map(despike).filter((x) => x.outer.length >= 3 && polygonArea(x) >= LATTICE_CRUMB), again = parts.filter(tried);
        if (parts.filter((x) => !again.includes(x)).sort((x, y) => polygonArea(x) - polygonArea(y)).every(homed)) return again;
        list.splice(list.indexOf(lot), 1);
        for (const x of was) { x.b.lot = x.lot; x.b.envelope = x.envelope; x.b.make = x.make; }
        mixBack(mix);
      }
      return null;
    };
    // A division that already strands land behind its lots gets no such help, or the lots it gains could have it chosen over one that strands none.
    const strands = rest.some((r) => { const q = despike(r.q); return q.outer.length >= 3 && polygonArea(q) >= LATTICE_CRUMB && frontageOf(q, rowUnion) < openSpace.accessWidth && !openSpaceUse(q, rowUnion, openSpace); });
    if (!defer && !strands) {
      if (rest.some((r) => tried(r.q) && !parkAtNeck(r.q))) {
        // The search may leave land behind the lots it cuts. Each such piece finds a home, or the block goes back as it was.
        const list = built[pi]!, lots = list.map((b) => ({ b, lot: { ...b.lot }, envelope: b.envelope, make: b.make }));
        const land = rest.map((r) => ({ r, q: r.q })), mix = mixNow();
        recutAll(true);
        const inside = rest.filter((r) => !land.some((x) => x.r === r && x.q === r.q) && polygonArea(r.q) >= LATTICE_CRUMB && frontageOf(r.q, rowUnion) < openSpace.accessWidth);
        mixAside = true;
        const all = inside.sort((x, y) => polygonArea(x.q) - polygonArea(y.q)).every((r) => { const q = despike(r.q); if (q.outer.length >= 3 && !homed(q)) return false; rest.splice(rest.indexOf(r), 1); return true; });
        if (!all) {
          list.splice(0, list.length, ...lots.map((x) => x.b));
          for (const x of lots) { x.b.lot = x.lot; x.b.envelope = x.envelope; x.b.make = x.make; }
          rest.splice(0, rest.length, ...land.map((x) => { x.r.q = x.q; return x.r; }));
          mixBack(mix);
        }
      }
      mixAside = true;
      const queue = rest.filter((r) => { const q = despike(r.q); return q.outer.length >= 3 && !q.holes.length && tried(q) && !parkAtNeck(q); });
      for (let r = queue.shift(); r; r = queue.shift()) {
        const left = frontFirst(despike(r.q));
        if (!left) continue;
        const next = left.map((q) => ({ q }));
        rest.splice(rest.indexOf(r), 1, ...next);
        queue.push(...next);
      }
      mixAside = false;
    }
    // A zero-width spike the joins left on a leftover outline is no land and no frontage.
    for (const r of rest) r.q = despike(r.q);
    for (const { q } of rest) {
      if (q.outer.length < 3) continue;
      if (defer && tried(q)) { remnants.push({ polygon: q, kind: 'remnant', reason: PENDING }); continue; }
      // Street land with room for a lot that no legal lot could be cut from is a failure of the layout, shown as one
      // (SPEC 7.3): never passed off as a park. The person changes the street layout or cuts it by hand. The one
      // exception is a park behind a neck (parkAtNeck): a lot cut at the neck would landlock the park.
      if (!crumb(q) && frontageOf(q, rowUnion) >= leastFrontage - 1e-9 && polygonArea(q) >= leastArea - 1e-9 && !parkAtNeck(q)) {
        // The tip of a block between two converging streets that no lot could be cut from is a parkette (maintainer
        // decision 2026-12-22): its two streets close in on it, neither parallel nor meeting at a corner.
        const w = tipAngle(q);
        if (w > DEFAULT_VALIDITY_PARAMS.sideSkewDeg + 1e-9 && w < DEFAULT_VALIDITY_PARAMS.cornerFrontAngleDeg - 1e-9) {
          remnants.push({ polygon: q, kind: 'block', use: 'landscape', reason: PARKETTE });
          continue;
        }
        remnants.push({ polygon: q, kind: 'remnant', reason: UNRESOLVED });
        continue;
      }
      const use = openSpaceUse(q, rowUnion, openSpace);
      if ((globalThis as any).__lotDbg && use !== 'walkway' && frontageOf(q, rowUnion) >= leastFrontage - 1e-9) {
        const why: string[] = [];
        for (const t of active) { (globalThis as any).__why = 'ok'; const b = freeLot(q, t, block); why.push(t.id + ': ' + (b ? ('LOT settle=' + settle(built[pi]!, b) + ' fabric=' + fabricBad([...built[pi]!, b], [b])) : (globalThis as any).__why)); }
        const sq = squared(q).map((x) => { const r: string[] = []; for (const t of active) { (globalThis as any).__why = 'ok'; const b = freeLot(x.lot, t, block); r.push(b ? 'LOT' : (globalThis as any).__why); } return r.join('|'); });
        const c = q.outer.reduce((a, v) => ({ x: a.x + v.x / q.outer.length, y: a.y + v.y / q.outer.length }), { x: 0, y: 0 });
        (globalThis as any).__lotDbg.push({ at: c, area: Math.round(polygonArea(q)), front: Math.round(frontageOf(q, rowUnion)), nv: q.outer.length, use, why, sq, mix: lone().map((t) => t.id + ":" + mixOk([t.id])).join(" "), ring: q.outer.map((p) => p.x.toFixed(3) + "," + p.y.toFixed(3)).join(" ") });
      }
      if (use) { remnants.push({ polygon: q, kind: 'block', use, reason: use === 'park' ? LEFTOVER_PARK_BLOCK : LEFTOVER_WALKWAY }); continue; }
      const f = frontageOf(q, rowUnion);
      if (f < openSpace.accessWidth && backsOntoEdge(q)) { remnants.push({ polygon: q, kind: 'block', reason: BEHIND_LOTS }); continue; }
      // Land the size of two typical lots with no way in is a failure of the streets, shown red: it is neither one lot
      // nor open space nobody can reach (OPEN_QUESTIONS Y23).
      const typical = active.map((t) => medianArea(t.id)).filter((m) => m > 0);
      if (f < openSpace.accessWidth && typical.length && polygonArea(q) >= JOIN_LOTS * Math.min(...typical)) { remnants.push({ polygon: q, kind: 'remnant', reason: UNREACHED }); continue; }
      if (f >= openSpace.accessWidth) remnants.push({ polygon: q, kind: 'block', use: 'landscape', reason: OPEN_SPACE_CANDIDATE });
      else remnants.push({ polygon: q, kind: 'block', reason: usableShare(q, openSpace.parkMinWidth) >= openSpace.minUsableShare ? NO_PUBLIC_ACCESS : BACK_LAND });
    }
    return bs.strips.map((s) => s.chain);
  };

  // Each block in turn, from the store where it holds the block as it now stands (pieceCache.ts).
  const cache = input.cache;
  // Held as a mark of the text: every key starts with it, and the rules alone run to many pages.
  const ctxKey = cache ? textHash(JSON.stringify([
    rulesKey(rules), input.typologies, input.mixBasis, mode, input.resolveOptions ?? null, input.maxLotDepth ?? null, !!input.exactDepth, !!input.reach, input.lotDepth ?? null, !!input.regular, !!input.steady,
    input.maxDepthRatio ?? null, input.shape ?? null, input.openSpace ?? null, input.openNeighbours ?? [], !!input.runCutter,
    input.keepGroups !== false, input.exclusions ?? [], input.buildingKeepClear ?? [], bands?.mixes ?? [],
  ])) : '';
  const edges = cache ? rowEdgeTexts(input.row) : [];
  /** Which band each part of a piece is in, for the store's key. */
  const bandMap = (poly: Polygon) => { const b = bounds(poly.outer); let s = ''; for (let x = b.minX; x < b.maxX + BAND_CELL; x += BAND_CELL) for (let y = b.minY; y < b.maxY + BAND_CELL; y += BAND_CELL) s += bands!.of({ x, y }); return s; };
  /** A block's entry in the store as it now stands, if it holds one, and the key it goes by. */
  const stored = (pi: number, how: 'resolve' | 'defer') => {
    const { block, poly } = pieces[pi]!;
    // A block reads the blocks before it only through the mix tally and, by typology, their lots' count, frontage and
    // areas (the mix checks and the median lot area), so those are part of the key.
    const before = active.map((t) => { const l = built.slice(0, pi).flat().filter((b) => b.lot.typology === t.id); return [l.length, l.reduce((a, b) => a + b.lot.frontage, 0), l.map((b) => b.lot.area).sort((x, y) => x - y)]; });
    const strips = [...beside(poly, input.lanes), ...(rules.rules.has('lot.setback.walkway.min') ? beside(poly, input.walkways) : [])].map((l) => l.id + l.polygon.map(polyText).join());
    const key = `${how}#${ctxKey}#${own ? JSON.stringify(own.parts) : block}#${polyText(poly)}#${strips.join()}#${JSON.stringify([[...achieved], before])}${bands ? `#${bandMap(poly)}` : ''}`;
    const found = cache!.get<Kept, Remnant>(key);
    return { key, found, hit: found.find((e) => nearEdges(edges, e.zones) === e.rowSig) };
  };
  /** One block cut, or taken from the store: its lots go in \`built\`, its other land in \`remnants\`. */
  const cutPiece = (pi: number, how: 'resolve' | 'defer') => { if (asks) aside(pi, () => cutHere(pi, how)); else cutHere(pi, how); };
  const cutHere = (pi: number, how: 'resolve' | 'defer') => {
    quickPass = how === 'defer';
    if (!cache) { doPiece(pieces[pi]!, pi); return; }
    const { key, found, hit } = stored(pi, how), { poly, block } = pieces[pi]!;
    if (!hit && found.length) cache.streetMisses++;
    if (hit) {
      cache.hits++; cache.use(key, hit);
      current = poly;
      built[pi] = hit.built.map((b) => { const k = fromKept(b); k.lot.block = block; return k; });
      remnants.push(...hit.remnants.map((r) => structuredClone(r)));
      dropped += hit.dropped;
      achieved.clear(); for (const [k, v] of hit.achievedOut) achieved.set(k, v);
      return;
    }
    if (cache.storedOnly && how === 'resolve') throw new NotStored();
    cache.misses++;
    const r0 = remnants.length, d0 = dropped;
    const { reads } = withRowReads(() => doPiece(pieces[pi]!, pi));
    const zones = blockZones(poly, reads);
    cache.put<Kept, Remnant>(key, {
      zones, rowSig: nearEdges(edges, zones), dropped: dropped - d0, achievedOut: [...achieved],
      built: built[pi]!.map((b) => ({ lot: structuredClone(b.lot), make: b.make })), remnants: remnants.slice(r0).map((r) => structuredClone(r)),
    });
  };
  /** What each block is asked for, where they have programmes: read and changed here alone. */
  const asks = input.programme?.length === input.blocks.length ? new Map(input.programme.map((a) => [a.id, a])) : null, askOf = (pi: number) => asks!.get(input.programme![pieces[pi]!.block - 1]!.id)!;
  /** A block on its own: its share, none of the lots of the others, and a count that starts at nothing. */
  const aside = <T,>(pi: number, work: () => T): T => {
    const others = built.map((b, k) => (k === pi ? null : b)); others.forEach((b, k) => { if (b) built[k] = []; });
    own = askOf(pi); achieved.clear(); for (const t of typologies) achieved.set(t.id, 0);
    try { return work(); } finally { own = null; others.forEach((b, k) => { if (b) built[k] = b; }); }
  };
  /**
   * The blocks brought to the mix of the site, by moving shares between the kinds of home there are most and fewest of, a block
   * at a time (SPEC 26.17). Done first on the quick cuts, and again on the finished ones where finishing took the mix away.
   * Each move is kept only where it brings the mix nearer and leaves the block no worse. A fixed number of moves is tried.
   */
  type Cut = { built: Built[]; remnants: Remnant[]; dropped: number };
  const cutAlone = (pi: number, how: 'resolve' | 'defer'): Cut => { const r0 = remnants.length, d0 = dropped; cutPiece(pi, how); const x = { built: built[pi]!, remnants: remnants.splice(r0), dropped: dropped - d0 }; dropped = d0; return x; };
  function* reconcile(cuts: Cut[], how: 'resolve' | 'defer'): Generator<LotStep, void, void> {
    const size = (l: Lot) => (input.mixBasis === 'frontage' ? l.frontage : input.mixBasis === 'lots' ? 1 : l.units), whole = active.reduce((n, t) => n + t.share, 0) || 1;
    const of = (id: string) => pieces.flatMap((_, pi) => (askOf(pi).id === id ? [pi] : [])), sum = (pis: readonly number[], t: string) => pis.reduce((n, pi) => n + cuts[pi]!.built.reduce((m, b) => m + (b.lot.typology === t ? size(b.lot) : 0), 0), 0);
    const every = pieces.map((_, pi) => pi), off = () => { const v = active.map((t) => sum(every, t.id)), all = v.reduce((a, b) => a + b, 0) || 1; return { all, by: v.map((x, k) => x / all - active[k]!.share / whole) }; };
    const most = (g: ReturnType<typeof off>) => Math.max(...g.by.map(Math.abs)), wrong = (pis: readonly number[]) => pis.reduce((n, pi) => n + cuts[pi]!.built.filter((b) => b.lot.status === 'action').length + cuts[pi]!.remnants.reduce((m, r) => m + polygonArea(r.polygon), 0) / leastArea, 0);
    const tried = new Set<string>();
    for (let n = 0; n < (how === 'resolve' ? MIX_SHARES.finishedRounds : MIX_SHARES.rounds); n++) {
      const g = off(); if (100 * most(g) <= MIX_GAP) return;
      const over = g.by.indexOf(Math.max(...g.by)), under = g.by.indexOf(Math.min(...g.by)), from = active[over]!.id, to = active[under]!.id, move = Math.min(g.by[over]!, -g.by[under]!) * g.all;
      // The block with the most of what there is too much of, that has room for the other and has not been tried.
      const pick = [...asks!.values()].filter((a) => !a.given && !tried.has(a.id) && a.takes.includes(to)).map((a) => ({ a, held: sum(of(a.id), from) })).sort((x, y) => y.held - x.held)[0]; if (!pick) return;
      const { a, held } = pick, had = a.parts[from] ?? 0, part = Math.min(had, Math.max(MIX_SHARES.whole, Math.round((had * Math.min(1, move / (held || 1))) / MIX_SHARES.whole) * MIX_SHARES.whole)); tried.add(a.id); if (!(part > 0)) continue;
      const pis = of(a.id), was = pis.map((pi) => cuts[pi]!), bad = wrong(pis), two = (v: number) => Math.round(100 * v) / 100;
      asks!.set(a.id, { ...a, parts: { ...a.parts, [from]: two(had - part), [to]: two((a.parts[to] ?? 0) + part) } });
      // A newer request can stop this between blocks, as it can the cutting.
      for (const pi of pis) { cuts[pi] = cutAlone(pi, how); if (how === 'resolve') yield step(pi); }
      if (!(most(off()) < most(g) - 1e-9 && wrong(pis) <= bad + 1)) { asks!.set(a.id, a); pis.forEach((pi, k) => { cuts[pi] = was[k]!; }); }
    }
  }
  const fromKept = (k: Kept): Built => ({ lot: structuredClone(k.lot), make: k.make, envelope: envelopeOf(k.make) });
  const step = (pi: number): LotStep => ({ done: pi + 1, lots: built[pi]!.map((b) => ({ polygon: b.lot.polygon, typology: b.lot.typology })) });
  if (asks) {
    // Nothing to weigh up where every block's share was decided before. Then no block reads another, and they come out the same in any order.
    const settled = [...asks.values()].every((a) => a.given), quick = settled && input.leftovers !== 'defer' && input.leftovers !== 'held' ? null : pieces.map((_, pi) => cutAlone(pi, 'defer'));
    if (quick && !settled) yield* reconcile(quick, 'defer');
    const mine = new Set<number>(), held = (pi: number) => aside(pi, () => stored(pi, 'resolve').hit);
    if (input.share && cache) {
      const load = Array.from({ length: input.share.of }, () => 0), cost = (pi: number) => polygonArea(pieces[pi]!.poly) * (!quick || quick[pi]!.remnants.some((r) => r.reason === PENDING) ? 1 : QUICK_BLOCK);
      for (const pi of pieces.map((_, k) => k).filter((k) => !held(k)).sort((a, b) => cost(b) - cost(a) || a - b)) { const k = load.indexOf(Math.min(...load)); load[k]! += cost(pi); if (k === input.share.part) mine.add(pi); }
    }
    const cuts: Cut[] = [];
    for (let pi = 0; pi < pieces.length; pi++) {
      if (quick && (input.leftovers === 'defer' || (input.share ? !mine.has(pi) : input.leftovers === 'held' && cache && !held(pi)))) { cuts[pi] = quick[pi]!; built[pi] = quick[pi]!.built; if (input.leftovers === 'defer') yield step(pi); continue; }
      cuts[pi] = cutAlone(pi, 'resolve'); yield step(pi);
    }
    if (!settled && !input.share && (input.leftovers ?? 'resolve') === 'resolve') yield* reconcile(cuts, 'resolve');
    cuts.forEach((c, pi) => { built[pi] = c.built; remnants.push(...c.remnants); dropped += c.dropped; });
    achieved.clear();
  } else if (input.leftovers === 'defer' || !input.sideBySide || (pieces.length < 2 && !input.share && input.leftovers !== 'held')) {
    for (let pi = 0; pi < pieces.length; pi++) { cutPiece(pi, input.leftovers === 'defer' ? 'defer' : 'resolve'); yield step(pi); }
  } else {
    // Every block is cut quickly first, in turn. Each is then finished against the quick cut of the blocks before it, not
    // their finished one: no block waits for another, so they can be finished in any order, or side by side, alike.
    const first = pieces.map((_, pi) => {
      const tally = mixNow(), r0 = remnants.length, d0 = dropped;
      cutPiece(pi, 'defer');
      return { tally, built: built[pi]!, remnants: remnants.slice(r0), dropped: dropped - d0 };
    });
    const at = (pi: number) => { mixBack(first[pi]!.tally); first.forEach((f, k) => { built[k] = k < pi ? f.built : []; }); remnants.length = 0; dropped = 0; };
    // A share of the blocks still to finish, the largest given out first, each to whoever has least so far.
    const mine = new Set<number>();
    if (input.share && cache) {
      const load = Array.from({ length: input.share.of }, () => 0);
      const todo = pieces.map((_, pi) => pi).filter((pi) => { at(pi); return !stored(pi, 'resolve').hit; });
      const cost = (pi: number) => polygonArea(pieces[pi]!.poly) * (first[pi]!.remnants.some((r) => r.reason === PENDING) ? 1 : QUICK_BLOCK);
      for (const pi of todo.sort((a, b) => cost(b) - cost(a) || a - b)) { const k = load.indexOf(Math.min(...load)); load[k]! += cost(pi); if (k === input.share.part) mine.add(pi); }
    }
    const done: { built: Built[]; remnants: Remnant[]; dropped: number }[] = [];
    for (let pi = 0; pi < pieces.length; pi++) {
      at(pi);
      if (input.share ? !mine.has(pi) : input.leftovers === 'held' && cache && !stored(pi, 'resolve').hit) { done.push(first[pi]!); continue; }
      cutPiece(pi, 'resolve');
      done.push({ built: built[pi]!, remnants: remnants.slice(), dropped });
      yield step(pi);
    }
    done.forEach((x, k) => { built[k] = x.built; });
    remnants.length = 0; remnants.push(...done.flatMap((x) => x.remnants));
    dropped = done.reduce((s, x) => s + x.dropped, 0);
  }

  // Lot numbers first, so the person's lot line roles (keyed by lot) reach the right envelope.
  {
    let n = input.startNumber ?? 1;
    const roles = input.lotLineOverrides ?? [];
    built.forEach((list) => {
      for (const b of list) {
        const id = `L${n++}`, r = b.envelope(roles.filter((o) => overrideOn(o, id, b.lot.polygon)));
        b.lot.envelope = r.envelope;
        b.lot.lines = r.lines;
        if (r.keptClear) b.lot.keptClear = true;
        Object.assign(b.lot.requirements, r.extra);
        // The one that matters most first: a lot no house fits is not a lot that is only long, or that took in a corner of land.
        if (b.lot.status !== 'action' && !takesHouse(b.lot)) b.lot.review = NO_HOUSE_REVIEW;
        else if (!b.lot.review && Number.isFinite(maxDepth) && ((reachOf(b.lot) ?? 0) > maxDepth * (1 + ORPHAN_DEPTH_GRACE) || (b.lot.merged && b.lot.polygon.outer.some((v) => distToRow(v, input.row) > maxDepth * (1 + ORPHAN_DEPTH_GRACE))))) b.lot.review = b.lot.merged ? DEEP_REVIEW : LONG_REVIEW;
      }
    });
  }
  const lots: Lot[] = [];
  let number = input.startNumber ?? 1;
  built.forEach((list) => {
    for (const b of list) {
      lots.push({ ...b.lot, id: `L${number}`, number, violations: b.lot.violations.map((v) => ({ ...v, geometryRef: `L${number}` })) });
      number++;
    }
  });

  const unitsBy = new Map<string, number>(), lotsBy = new Map<string, number>(), frontBy = new Map<string, number>();
  for (const l of lots) {
    unitsBy.set(l.typology, (unitsBy.get(l.typology) ?? 0) + l.units);
    lotsBy.set(l.typology, (lotsBy.get(l.typology) ?? 0) + 1);
    frontBy.set(l.typology, (frontBy.get(l.typology) ?? 0) + l.frontage);
  }
  const basisOf = (id: string) => (input.mixBasis === 'frontage' ? frontBy.get(id) ?? 0 : input.mixBasis === 'lots' ? lotsBy.get(id) ?? 0 : unitsBy.get(id) ?? 0);
  const basisTotal = typologies.reduce((s, t) => s + basisOf(t.id), 0) || 1;
  const mix: MixRow[] = typologies.map((t) => ({
    typology: t.id, target: (target.get(t.id) ?? 0) * 100, achieved: (basisOf(t.id) / basisTotal) * 100,
    units: unitsBy.get(t.id) ?? 0, lots: lotsBy.get(t.id) ?? 0, frontage: frontBy.get(t.id) ?? 0,
  }));
  const maxMixGap = Math.max(0, ...mix.map((r) => Math.abs(r.achieved - r.target)));
  if (maxMixGap > MIX_GAP) notes.push(`The mix is ${maxMixGap.toFixed(1)} points from target: frontage runs are too short to balance typologies with these module sizes.`);
  const candidates = remnants.filter((r) => r.reason === OPEN_SPACE_CANDIDATE).length;
  // A leftover piece makes a park only while it is small. Land with room for two rows of lots both ways is developable land
  // without lots, and a park of that size is the person's decision, not a way to finish the plan. Said once the lots are
  // cut, so it changes no lot.
  remnants.forEach((r, i) => { if (r.reason === LEFTOVER_PARK_BLOCK && polygonArea(r.polygon) > LEFTOVER_PARK * targetDepth ** 2) remnants[i] = { polygon: r.polygon, kind: 'remnant', reason: LARGE_LEFTOVER }; });
  // Nor does Plot give any leftover piece a use by itself: it says what the piece could be, and the person decides.
  remnants.forEach((r, i) => { if (r.use === 'park' || r.use === 'walkway' || r.use === 'landscape') { const { use, ...rest } = r; remnants[i] = { ...rest, could: use }; } });
  const unresolved = remnants.filter((r) => r.reason === UNRESOLVED || HONEST.includes(r.reason)).length;
  if (unresolved) notes.push(`${unresolved} piece(s) of land with room for a lot have no lot cut from them (shown as unresolved): change the street layout there, or cut them by hand.`);
  const backLand = remnants.filter((r) => !r.use && !r.could && r.reason !== UNRESOLVED && !HONEST.includes(r.reason) && r.reason !== BEHIND_LOTS).length;
  const open = remnants.filter((r) => r.could && r.reason !== OPEN_SPACE_CANDIDATE).length;
  if (open) notes.push(`${open} leftover piece(s) could be a small park, parkette or walkway. They have no use until you give them one.`);
  if (candidates) notes.push(`${candidates} block(s) front a street but Plot found no lot in them that passes the loaded rules: they have no use yet. Change the street layout, or give them one.`);
  if (backLand) notes.push(`${backLand} block(s) without street frontage or a legal lot: assign them as park, walkway or a future development block.`);
  // How many is a count of the search's own trials, so it is not given.
  if (dropped) notes.push('Some lots are wider than asked, where the row could not hold one more.');

  const blockArea = input.blocks.reduce((s, b) => s + polygonArea(b), 0);
  const units = lots.reduce((s, l) => s + l.units, 0);
  return {
    lots, remnants, mix, maxMixGap, ...(asks ? { programme: Object.fromEntries([...asks].map(([id, a]) => [id, a.parts])) } : {}),
    metrics: { lots: lots.length, units, blockArea, lotArea: lots.reduce((s, l) => s + l.area, 0), unitsPerHa: blockArea ? units / (blockArea / 10000) : 0 },
    violations: lots.flatMap((l) => l.violations),
    notes,
  };
}

// ---------------------------------------------------------------------------
// Rules and sizing

function inputsFor(t: Typology, position: 'interior' | 'end' | 'corner' = 'interior', lane = false) {
  return {
    lane, position, zone: t.zone, typology: t.kind, labelFrontage: t.labelFrontage ?? 0, labelArea: t.labelArea ?? 0,
    individualDriveway: t.individualDriveway ?? true, overlayCoverage: t.overlayCoverage ?? 0,
  };
}

/**
 * Rule value for a role: the by-law requirement (checked against) and the
 * value to build with. An override is a proposed value: as-of-right ignores
 * it, flex accepts it only within the rule, relief accepts it and logs it.
 */
function param(rules: LoadedRuleset, ruleId: string, ctx: Record<string, number | string | boolean>, mode: ComplianceMode, opts: ResolveOptions, ref: string) {
  const rule = resolve(rules, ruleId, ctx, { settings: opts.settings });
  const proposed = resolve(rules, ruleId, ctx, opts);
  const r = resolveParameter(rule, proposed.overriddenBy ? proposed.value : undefined, mode, ref);
  return { rule, value: r.value, violation: r.violation };
}

/** Does the by-law ask a different width of the end lot of a row, or of a corner lot? */
const byPosition = (rules: LoadedRuleset): boolean => !!rules.rules.get('lot.frontage.min')?.rule.inputs?.some((i) => i.name === 'position');

/** How far from the front lot line the by-law measures lot width: its own distance, else at the required front yard. */
const widthLineAt = (rules: LoadedRuleset, front: number, opts: ResolveOptions): number =>
  (rules.rules.has('lot.frontage.measureAt') ? resolve(rules, 'lot.frontage.measureAt', { frontRequired: front }, { settings: opts.settings }).value : front);

/** A lot this much too narrow for a home (m), or less, is not widened for it. A search setting. */
const HOME_SHORT = 0.1;

/** Lot width for a typology in a strip of the given depth. */
function size(t: Typology, depth: number, ratio: number, rules: LoadedRuleset, mode: ComplianceMode, opts: ResolveOptions): Sizing {
  const ctx = inputsFor(t);
  const f = param(rules, 'lot.frontage.min', ctx, mode, opts, t.id);
  const areaReq = resolve(rules, 'lot.area.min', { ...ctx, frontageRequired: f.rule.value }, { settings: opts.settings });
  const design = t.targetFrontage ?? f.value;
  // An end lot of a row, and each half of a pair, has a side yard on one side: it is as wide as the by-law asks, and wide enough for a home beside that yard.
  // Short by a few centimetres, it is left to the frontage the run has to spare.
  const roomFor = t.kind !== 'detached' && t.individualDriveway !== false && mode !== 'relief' && rules.rules.has('lot.setback.side.min')
    ? narrowestAttached() + resolve(rules, 'lot.setback.side.min', { zone: t.zone, typology: t.kind, frontageRequired: f.rule.value }, { settings: opts.settings }).value : 0;
  const withHome = roomFor - Math.max(design, f.rule.value) > HOME_SHORT ? roomFor : 0;
  const end = t.kind !== 'townhouse' ? 0 : Math.max(0, Math.max(withHome, byPosition(rules) ? resolve(rules, 'lot.frontage.min', { ...ctx, position: 'end' }, { settings: opts.settings }).value : 0) - Math.max(design, f.rule.value));
  const areaWidth = depth > 0 ? areaReq.value / depth : 0;
  // The design ratio: a deep lot is widened rather than left as a narrow strip.
  const ratioWidth = Number.isFinite(ratio) && ratio > 0 ? depth / ratio : 0;
  // As-of-right and flex never go below the minimum frontage or the width that meets minimum area.
  // Relief builds what is asked (a target below the minimum, or an override); each lot logs the deviation.
  const width = mode === 'relief' ? Math.max(design, ratioWidth) : Math.max(design, f.rule.value, areaWidth, ratioWidth, t.kind === 'semi-detached' ? withHome : 0);
  const module = t.kind === 'semi-detached' ? 2 : t.kind === 'townhouse' ? (t.unitsPerRow?.max ?? 6) : 1;
  return { typology: t, width: width > 0 ? width : f.rule.value, module, end };
}

/**
 * Extra width for a corner lot: the flanking street setback the ruleset asks
 * of a corner lot, less the interior side yard it replaces. Zero where the
 * ruleset has no flanking street rule for these typologies. Where the by-law
 * asks a wider lot at a corner, at least that much more.
 */
function cornerWidening(active: Typology[], rules: LoadedRuleset, opts: ResolveOptions): number {
  let extra = 0;
  if (byPosition(rules)) for (const t of active) {
    const width = (p: 'interior' | 'end' | 'corner') => resolve(rules, 'lot.frontage.min', inputsFor(t, p), { settings: opts.settings }).value;
    extra = Math.max(extra, width('corner') - (t.kind === 'townhouse' ? width('end') : width('interior')));
  }
  if (!rules.rules.has('lot.setback.sideStreet.min')) return extra;
  for (const t of active) {
    const fr = resolve(rules, 'lot.frontage.min', inputsFor(t), { settings: opts.settings }).value;
    const street = resolveIfApplicable(rules, 'lot.setback.sideStreet.min', { zone: t.zone, typology: t.kind, lane: false, frontageRequired: fr, adjacentLotFrontsSideStreet: true }, { settings: opts.settings });
    if (!street) continue;
    const side = resolve(rules, 'lot.setback.side.min', { zone: t.zone, typology: t.kind, frontageRequired: fr }, { settings: opts.settings }).value;
    extra = Math.max(extra, street.value - side);
  }
  return extra;
}

/** How many lots of this typology to place in the remaining run (0 if none fit). */
function moduleFor(s: Sizing, remaining: number): number {
  const fit = Math.floor((remaining - 2 * s.end + 1e-9) / s.width);
  if (s.typology.kind === 'townhouse') {
    const min = s.typology.unitsPerRow?.min ?? 3;
    return fit >= min ? Math.min(fit, s.module) : 0;
  }
  return fit >= s.module ? s.module : 0;
}

// ---------------------------------------------------------------------------
// Measuring a lot

const SHAPE_CITATION = {
  document: 'Plot lot shape parameters',
  clause: 'Generator parameter (not a by-law standard)',
  text: 'A lot reaches a street, stays at least a set fraction of the minimum lot frontage wide along its whole depth, has no interior angle below a set minimum, and fills a set share of its widest width times its depth.',
};

/**
 * The group check of keepGroups. Its required count is the two units of a semi-detached house or the typology's least
 * units per row; the reading that a lot needs its partner on the abutting lot is open (rulesets/OPEN_QUESTIONS.md, Open
 * items 4 and 16).
 */
export const GROUP_CITATION = {
  document: 'City of Toronto Zoning By-law 569-2013, Chapter 800 (building type definitions)',
  clause: 'Generator check inferred from the definitions (not a stated standard)',
  text: 'A semi-detached house is two dwelling units side by side; each half on its own lot needs its partner on the abutting lot. A townhouse row holds at least the least units per row set for the typology.',
};

/** The ring's vertices farthest from the straight line through the ends of the front lot line, in ring order (empty if fewer than two). */
function farthestRun(ring: readonly Pt[], front: readonly Pt[]): Pt[] {
  if (front.length < 2 || ring.length < 3) return [];
  const a = front[0]!, z = front[front.length - 1]!, l = len(a, z);
  if (l < 1e-9) return [];
  const dist = (p: Pt) => Math.abs((z.x - a.x) * (p.y - a.y) - (z.y - a.y) * (p.x - a.x)) / l;
  const top = Math.max(...ring.map(dist));
  return ring.filter((p) => dist(p) > top - FARTHEST);
}

/**
 * Measure a lot as the by-law defines it and against the shape rules, and make its envelope. `front` is the lot's run
 * of its strip's street line; `startSide` and `endSide` are its side lot lines (station, back point), null at a strip end.
 */
function buildLot(
  poly: Polygon, sl: Slot, front: Pt[], startSide: [Pt, Pt] | null, endSide: [Pt, Pt] | null, corner: boolean, block: number,
  rules: LoadedRuleset, mode: ComplianceMode, opts: BuildOpts, measureSetback: number,
): Built {
  const t = sl.t;
  const ref = 'lot';
  const area = polygonArea(poly);
  const a0 = front[0]!, a1 = front[front.length - 1]!;
  const chord = unit(pt(a1.x - a0.x, a1.y - a0.y));
  const dir = pt(-chord.y, chord.x);
  const lines = frontAndRear(poly, front);
  const rear = lines.rear;
  const cumF = cumulative(front);
  const mid = (() => { const h = cumF[cumF.length - 1]! / 2; let i = 0; while (i + 2 < front.length && cumF[i + 1]! < h) i++; const l = cumF[i + 1]! - cumF[i]! || 1, u = (h - cumF[i]!) / l; return pt(front[i]!.x + (front[i + 1]!.x - front[i]!.x) * u, front[i]!.y + (front[i + 1]!.y - front[i]!.y) * u); })();
  const inside = pt(mid.x + dir.x * 1e-3, mid.y + dir.y * 1e-3);
  const measured = front.length < 2 || rear.length < 2 ? 0
    : measureSetback > 0 ? lotFrontageBy(poly, front, rear, { at: measureSetback, chord: opts.chordWidth })
    : chordLength(poly, inside, chord);
  // Never more than the by-law reading of the lot as drawn: its front lot line is a whole run of its boundary on the street (800.50(445)).
  const ownSetback = measureSetback > 0 ? widthLineAt(rules, resolve(rules, 'lot.setback.front.min', { zone: t.zone, typology: t.kind, neighbourAverage: 0 }, { settings: opts.settings }).value, opts) : 0;
  // A run that turns a corner (a corner lot's front and flank together) has no reading of its own: the chain reading holds.
  const byLaw = ownSetback > 0 && measured > 0 ? definitionFrontages(poly, opts.row, { at: ownSetback, chord: opts.chordWidth }).filter((x) => x.frontage > 1e-6) : [];
  const frontage = byLaw.length ? Math.min(measured, Math.max(...byLaw.map((x) => x.frontage))) : measured;
  const depth = chordLength(poly, inside, dir);

  const rowEnd = t.kind === 'townhouse' && (sl.openStart || sl.openEnd);
  // Some by-laws ask different sizes of a lot reached by a rear lane.
  const lane = poly.outer.some((a, i) => { const b = poly.outer[(i + 1) % poly.outer.length]!; return Math.hypot(b.x - a.x, b.y - a.y) > ON_LANE && !!along(opts.lanes, pt((a.x + b.x) / 2, (a.y + b.y) / 2)); });
  const ctx = inputsFor(t, corner ? 'corner' : rowEnd ? 'end' : 'interior', lane);
  const ruleOnly = { settings: opts.settings };
  const req: Record<string, Requirement> = {};
  const violations: Violation[] = [];
  req.frontage = resolve(rules, 'lot.frontage.min', ctx, ruleOnly);
  const fr = req.frontage.value;
  req.area = resolve(rules, 'lot.area.min', { ...ctx, frontageRequired: fr }, ruleOnly);
  const vF = check(req.frontage, frontage, ref); if (vF) violations.push(vF);
  const vA = check(req.area, area, ref); if (vA) violations.push(vA);
  const shapeRef = (id: string, title: string, u: Violation['unit'], required: number, provided: number): Violation => ({
    ruleId: id, title, citation: SHAPE_CITATION, comparator: 'min', unit: u, required, provided, delta: provided - required, geometryRef: ref,
  });
  let sh = measureShape(poly, front, rear, measureSetback, area, opts.shape);
  const far = farthestRun(poly.outer, front);
  if (!sh.landlocked && far.length >= 2) {
    const alt = measureShape(poly, front, far, measureSetback, area, opts.shape);
    sh = { ...sh, minWidth: Math.min(sh.minWidth, alt.minWidth), compactness: Math.min(sh.compactness, alt.compactness) };
  }
  if (!sh.landlocked) for (const d of byLaw.filter((x) => x.frontage === frontage || Math.abs(x.frontage - frontage) <= BYLAW_AGREE * frontage)) {
    const alt = measureShape(poly, d.front, d.rear, ownSetback, area, opts.shape);
    if (!alt.landlocked) sh = { ...sh, minWidth: Math.min(sh.minWidth, alt.minWidth), compactness: Math.min(sh.compactness, alt.compactness) };
  }
  if (sh.landlocked) violations.push(shapeRef('lot.shape.streetFrontage', 'Street frontage', 'm', fr, 0));
  else {
    const wMin = opts.shape.minWidthFraction * fr;
    if (sh.minWidth < wMin - 1e-9) violations.push(shapeRef('lot.shape.width.min', 'Lot width along its depth', 'm', wMin, sh.minWidth));
    if (sh.minAngle < opts.shape.minAngleDeg - 1e-9) violations.push(shapeRef('lot.shape.angle.min', 'Smallest interior angle', 'degrees', opts.shape.minAngleDeg, sh.minAngle));
    if (sh.compactness < opts.shape.minCompactness - 1e-9) violations.push(shapeRef('lot.shape.compactness.min', 'Lot area over widest width times depth', 'ratio', opts.shape.minCompactness, sh.compactness));
  }

  const setback = (role: string, ruleId: string, c: Record<string, number | string | boolean>) => {
    const p = param(rules, ruleId, c, mode, opts, ref);
    req[role] = p.rule;
    if (p.violation) violations.push(p.violation);
    return p.value;
  };
  const frontSet = setback('front', 'lot.setback.front.min', { zone: t.zone, typology: t.kind, neighbourAverage: 0 });
  const rearSet = setback('rear', 'lot.setback.rear.min', { zone: t.zone, typology: t.kind, lane, lotDepth: depth });
  const sideSet = setback('side', 'lot.setback.side.min', { zone: t.zone, typology: t.kind, frontageRequired: fr });
  const has = (id: string) => rules.rules.has(id);
  const walkSet = opts.walkways?.length && has('lot.setback.walkway.min') ? resolveIfApplicable(rules, 'lot.setback.walkway.min', { zone: t.zone, typology: t.kind }, ruleOnly) : null;
  const sideStreet = corner && has('lot.setback.sideStreet.min') ? resolveIfApplicable(rules, 'lot.setback.sideStreet.min', { zone: t.zone, typology: t.kind, lane, frontageRequired: fr, adjacentLotFrontsSideStreet: false }, ruleOnly) : null;
  if (sideStreet) req.sideStreet = sideStreet;
  const depthMax = has('building.depth.max') ? resolveIfApplicable(rules, 'building.depth.max', { zone: t.zone, frontageRequired: fr }, ruleOnly) : null;
  const lengthMax = has('building.length.max') ? resolveIfApplicable(rules, 'building.length.max', { zone: t.zone, frontageRequired: fr }, ruleOnly) : null;
  const coverage = has('lot.coverage.max') ? resolveIfApplicable(rules, 'lot.coverage.max', ctx, ruleOnly) : null;
  if (depthMax) req.depthMax = depthMax;
  if (lengthMax) req.lengthMax = lengthMax;
  if (coverage) req.coverage = coverage;

  const sides = [startSide, endSide].filter((x): x is [Pt, Pt] => !!x);
  const makeEnvelope = (overrides: readonly LotLineOverride[] = []): EnvelopeResult => {
    const extra: Record<string, Requirement> = {};
    const ring = poly.outer;
    const bands: Polygon[] = [];
    const frontEdges: Pt[][] = [];
    let flank = sideStreet;
    const flankSetback = () => {
      if (!flank && has('lot.setback.sideStreet.min')) {
        flank = resolveIfApplicable(rules, 'lot.setback.sideStreet.min', { zone: t.zone, typology: t.kind, lane, frontageRequired: fr, adjacentLotFrontsSideStreet: false }, ruleOnly);
        if (flank) extra.sideStreet = flank;
      }
      return flank;
    };
    const setbackFor: Record<LotLineRole, (open: boolean) => number> = {
      front: () => frontSet, secondFront: () => frontSet, rear: () => rearSet,
      interiorSide: (open) => (open ? sideSet : 0),
      exteriorSide: () => { const f = flankSetback(); return f ? f.value : sideSet; },
    };
    const out: LotLine[] = [];
    for (const { a, b, role: auto, open } of lotLineRoles(ring, { front, sides, dir, corner, openStart: sl.openStart, openEnd: sl.openEnd, startSide, row: opts.row })) {
      const m = pt((a.x + b.x) / 2, (a.y + b.y) / 2);
      const o = overrides.find((x) => Math.hypot(x.at.x - m.x, x.at.y - m.y) <= OVERRIDE_MATCH);
      const role = o?.role ?? auto;
      // Building depth is measured from the street the lot fronts, so the house on a through lot stands there and not at the far street.
      if (role === 'front') frontEdges.push([a, b]);
      // A side yard beside a public walkway can be wider.
      const walk = role === 'interiorSide' && walkSet && walkSet.value > sideSet && along(opts.walkways, m) ? walkSet : null;
      if (walk) extra.walkway = walk;
      const d = walk ? walk.value : setbackFor[role](open);
      const lane = role === 'front' ? undefined : along(opts.lanes, m)?.id;
      out.push({ a, b, role, auto, setback: d, open, ...(lane ? { lane } : {}) });
      if (d > 0) bands.push(...bufferLine(extendSeg(a, b, d), d));
    }
    let env = bands.length ? difference([poly], bands) : [poly];
    const limit = Math.min(depthMax?.value ?? Infinity, lengthMax?.value ?? Infinity);
    if (Number.isFinite(limit) && frontEdges.length) env = intersection(env, frontEdges.flatMap(([a, b]) => bufferLine(extendSeg(a!, b!, FAR / 10), frontSet + limit)));
    let keptClear = false;
    const near = opts.keepClear?.nearPolygon(poly) ?? [];
    if (near.length && env.length) {
      const before = totalArea(env);
      env = difference(env, near);
      keptClear = before - totalArea(env) > 1e-6;
    }
    let envelope = env.sort((p, q) => polygonArea(q) - polygonArea(p))[0] ?? null;
    if (envelope && polygonArea(envelope) < 1e-6) envelope = null;
    return { envelope, lines: out, keptClear, extra };
  };
  return {
    envelope: makeEnvelope,
    make: [poly, sl, front, startSide, endSide, corner, block],
    lot: {
      id: '', number: 0, block, typology: t.id, kind: t.kind, zone: t.zone,
      polygon: poly, envelope: null, lines: [], frontage, depth, area, corner, units: 1, merged: false,
      ...(rowEnd && !corner && fr > resolve(rules, 'lot.frontage.min', inputsFor(t), ruleOnly).value ? { wideEnd: true as const } : {}),
      status: violations.some((v) => !v.unconfirmed) ? 'relief' : 'pass', requirements: req, violations,
    },
  };
}

/** How the street lines of a block or a lot are read as chains (frontage.ts): one reading for the cutter and for lots drawn by hand. */
function chainRules(ring: Pt[], d: { graceDepth: number; maxDepth: number; targetDepth: number; minDepth: number; minFrontage: number; steady?: boolean }) {
  const bb = bounds(ring), reach = Number.isFinite(d.graceDepth) ? d.graceDepth : Math.hypot(bb.maxX - bb.minX, bb.maxY - bb.minY);
  return {
    convexTurn: CORNER_TURN, concaveTurn: Infinity, vertexTurn: CORNER_TURN, ...(d.steady ? { steady: true } : {}),
    convexRadius: Number.isFinite(d.maxDepth) ? d.maxDepth : Number.isFinite(d.targetDepth) ? d.targetDepth : d.minDepth, concaveRadius: REFLEX_RADIUS,
    minChain: DEFAULT_VALIDITY_PARAMS.minStreetContact, maxDepth: reach, rearTolerance: REAR_TOLERANCE, straightTolerance: STRAIGHT_REAR,
    minFrontage: d.minFrontage, minDepth: d.minDepth, cornerReach: reach, minEdge: DEFAULT_VALIDITY_PARAMS.minEdge,
    sideSkew: DEFAULT_VALIDITY_PARAMS.sideSkewDeg, pivot: PIVOT_EDGES * DEFAULT_VALIDITY_PARAMS.minEdge,
  };
}

/** How near a point must lie to a street line to choose it as the front (m): a drafting tolerance. */
const FRONT_NEAR = 0.5;
const nearestIn = (ring: readonly Pt[], p: Pt): number => { let k = 0; ring.forEach((q, i) => { if (len(p, q) < len(p, ring[k]!)) k = i; }); return k; };
/** Every run of a lot's outline on a street, for a front too short to read as a chain. */
function wholeRuns(ring: readonly Pt[], on: readonly boolean[]): Pt[][] {
  const n = ring.length, first = on.findIndex((x) => !x), runs: Pt[][] = [];
  for (let k = 1; k <= n; k++) {
    const i = (first + k) % n;
    if (!on[i]) continue;
    if (!on[(i - 1 + n) % n] || !runs.length) runs.push([ring[i]!]);
    runs[runs.length - 1]!.push(ring[(i + 1) % n]!);
  }
  return runs;
}
/** Where a line that turns at least a street corner's worth has done half its turning, or 0. */
function midTurn(line: readonly Pt[]): number {
  const turns = line.map((b, i) => { const a = line[i - 1], c = line[i + 1]; if (!a || !c) return 0; const d = Math.atan2(c.y - b.y, c.x - b.x) - Math.atan2(b.y - a.y, b.x - a.x); return Math.abs(Math.atan2(Math.sin(d), Math.cos(d))); });
  const all = turns.reduce((x, y) => x + y, 0);
  let sum = 0;
  return all < CORNER_TURN ? 0 : turns.findIndex((t) => (sum += t) >= all / 2);
}

/** A lot shape to measure: its type, its block, the walls it shares with the homes beside it, and a point on the street line it fronts where the shape has a choice. */
export interface LotShape { polygon: Polygon; typology: string; block: number; walls?: readonly (readonly [Pt, Pt])[]; frontAt?: Pt; id?: string }

/**
 * Lots as drawn by hand, measured as the generator measures its own (SPEC Phase 13): the same frontage, depth, area,
 * shape and setback rules, envelope and house. A shape is never changed to pass. Null for a shape no street reaches or
 * whose type is not in the mix. A shape with street on two sides fronts the one at `frontAt`, else the one with the
 * fewest rules missed, else the longer.
 */
export function measureLots(input: Pick<LotInput, 'row' | 'typologies' | 'rules' | 'mode' | 'resolveOptions' | 'shape' | 'lanes' | 'walkways' | 'buildingKeepClear' | 'lotLineOverrides' | 'maxLotDepth' | 'exactDepth' | 'lotDepth' | 'steady'>, shapes: readonly LotShape[]): (Lot | null)[] {
  const { rules, mode } = input, active = input.typologies.filter((t) => t.share > 0);
  const keepClear = (input.buildingKeepClear ?? []).filter((p) => p.outer.length >= 3);
  const opts: BuildOpts = { ...(input.resolveOptions ?? {}), shape: { ...DEFAULT_SHAPE_PARAMS, ...input.shape }, row: input.row, ...(input.lanes?.length ? { lanes: input.lanes } : {}), ...(input.walkways?.length ? { walkways: input.walkways } : {}), ...(keepClear.length ? { keepClear: polygonIndex(keepClear) } : {}) };
  const settings = effectiveSettings(rules, opts.settings);
  if (settings.frontageMeasurement === 'chord-offset') opts.chordWidth = true;
  const frontSet = Math.max(0, ...active.map((t) => param(rules, 'lot.setback.front.min', { zone: t.zone, typology: t.kind, neighbourAverage: 0 }, mode, opts, t.id).value));
  const at = settings.frontageMeasurement === 'front-lot-line' ? 0 : widthLineAt(rules, frontSet, opts);
  const same = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y) <= PARTY_REACH;
  const maxDepth = input.maxLotDepth ?? Infinity, targetDepth = designLotDepth(input.typologies, input.lotDepth, maxDepth);
  const minFrontage = Math.min(...active.map((t) => resolve(rules, 'lot.frontage.min', inputsFor(t), { settings: opts.settings }).value));
  const rearSet = Math.min(...active.map((t) => resolve(rules, 'lot.setback.rear.min', { zone: t.zone, typology: t.kind, lane: false, lotDepth: Number.isFinite(targetDepth) ? targetDepth : 0 }, { settings: opts.settings }).value));
  const chainSettings = (ring: Pt[]) => chainRules(ring, { graceDepth: graceOf(maxDepth, targetDepth, input.exactDepth), maxDepth, targetDepth, minDepth: frontSet + DEFAULT_VALIDITY_PARAMS.buildDepth + rearSet, minFrontage, steady: input.steady });
  return shapes.map((sh): Lot | null => {
    const t = input.typologies.find((x) => x.id === sh.typology);
    if (!t) return null;
    let ring = sh.polygon.outer;
    if (signedArea(ring) < 0) ring = [...ring].reverse();
    const n = ring.length, on = ring.map((a, i) => fronts(a, ring[(i + 1) % n]!, input.row));
    if (n < 3 || !on.some(Boolean) || on.every(Boolean)) return null;
    const long = (r: readonly Pt[]) => cumulative([...r]).at(-1)!, shared = (a: Pt, b: Pt) => (sh.walls ?? []).some(([p, q]) => (same(a, p) && same(b, q)) || (same(a, q) && same(b, p)));
    // The street lines it fronts, parted at street corners as the generator parts them, each with the ends of the whole run it is part of.
    const chains = frontageChains(cleanOutline(ring), input.row, chainSettings(ring)).map((c) => ({ pts: c.pts, start: c.start.kind === 'corner', end: c.end.kind === 'corner' }));
    const read = chains.length ? chains : wholeRuns(ring, on).map((pts) => ({ pts, start: false, end: false }));
    // A front read as one line round a street corner is also tried as the two streets.
    const legs = read.flatMap((c) => { const k = midTurn(c.pts); return k ? [c, { ...c, pts: c.pts.slice(0, k + 1), end: true }, { ...c, pts: c.pts.slice(k), start: true }] : [c]; });
    const tries = legs.map((c) => {
      const front = [...c.pts];
      const i0 = nearestIn(ring, front[0]!), i1 = nearestIn(ring, front[front.length - 1]!), before = ring[(i0 - 1 + n) % n]!, after = ring[(i1 + 1) % n]!;
      const startSide: [Pt, Pt] | null = c.start ? null : [front[0]!, before], endSide: [Pt, Pt] | null = c.end ? null : [front[front.length - 1]!, after], corner = !startSide || !endSide;
      const b = buildLot({ outer: ring, holes: sh.polygon.holes }, { t, width: long(front), group: 0, openStart: !startSide || !shared(...startSide), openEnd: !endSide || !shared(...endSide) }, front, startSide, endSide, corner, sh.block, rules, mode, opts, at);
      const faces = sh.frontAt ? Math.min(...front.slice(1).map((q, i) => closestOnSegment(sh.frontAt!, front[i]!, q).dist)) : 0;
      return { b, faces: faces <= FRONT_NEAR ? 0 : 1, bad: b.lot.violations.filter((v) => !v.unconfirmed).length, long: long(front) };
    });
    const { b } = tries.sort((x, y) => x.faces - y.faces || x.bad - y.bad || y.long - x.long)[0]!;
    const r = b.envelope((input.lotLineOverrides ?? []).filter((o) => overrideOn(o, sh.id, sh.polygon)));
    return { ...b.lot, ...(sh.id ? { id: sh.id } : {}), envelope: r.envelope, lines: r.lines, ...(r.keptClear ? { keptClear: true } : {}), requirements: { ...b.lot.requirements, ...r.extra }, violations: b.lot.violations.map((v) => ({ ...v, geometryRef: sh.id ?? v.geometryRef })) };
  });
}

/** How near a lot line lies to a lane to run along it (m). A drawing tolerance. */
const ON_LANE = 0.05;
/** The strip of land (a lane or walkway) whose edge passes through a point. */
const along = (strips: LotInput['lanes'], m: Pt) => strips?.find((l) => l.polygon.some((g) => g.outer.some((q, i) => closestOnSegment(m, q, g.outer[(i + 1) % g.outer.length]!).dist < ON_LANE)));

/** The role of a lot line, which sets its setback. One function assigns them, so a user override can replace it later. */
export type LotLineRole = 'front' | 'secondFront' | 'exteriorSide' | 'interiorSide' | 'rear';

/**
 * Each edge of a lot with its role: the front lot line on the lot's own run of street; side lot lines on the lines it
 * shares with the lots beside it (open where no attached neighbour shares the wall); another edge on a street is an
 * exterior (flankage) side where it runs with the lot's depth, else a second front (a through lot); any other edge
 * running with the depth is an interior side, and the rest is rear.
 */
export function lotLineRoles(ring: readonly Pt[], ctx: { front: readonly Pt[]; sides: readonly [Pt, Pt][]; dir: Pt; corner: boolean; openStart: boolean; openEnd: boolean; startSide: [Pt, Pt] | null; row: readonly Polygon[] }): { a: Pt; b: Pt; role: LotLineRole; open: boolean }[] {
  const onSide = (p: Pt, s: [Pt, Pt]) => closestOnSegment(p, s[0], s[1]).dist < 1e-6;
  const out: { a: Pt; b: Pt; role: LotLineRole; open: boolean }[] = [];
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i]!, b = ring[(i + 1) % ring.length]!;
    const l = len(a, b);
    if (l < 1e-9) continue;
    const along = Math.abs(((b.x - a.x) * ctx.dir.x + (b.y - a.y) * ctx.dir.y) / l);
    const side = ctx.sides.find((s) => onSide(a, s) && onSide(b, s));
    if (isFrontEdge(a, b, ctx.front)) out.push({ a, b, role: 'front', open: true });
    else if (side) out.push({ a, b, role: 'interiorSide', open: side === ctx.startSide ? ctx.openStart : ctx.openEnd });
    else if (fronts(a, b, ctx.row)) out.push({ a, b, role: along > SIDE_ALONG ? 'exteriorSide' : 'secondFront', open: true });
    else if (along > SIDE_ALONG) out.push({ a, b, role: 'interiorSide', open: true });
    else out.push({ a, b, role: 'rear', open: true });
  }
  return out;
}

/** Is the edge a->b of a counter-clockwise ring on a right-of-way? Probe just outside its midpoint. */
function fronts(a: Pt, b: Pt, row: readonly Polygon[]): boolean {
  const l = len(a, b);
  if (l < 1e-6) return false;
  const m = pt((a.x + b.x) / 2 + ((b.y - a.y) / l) * 0.05, (a.y + b.y) / 2 - ((b.x - a.x) / l) * 0.05);
  return nearby(row, { minX: m.x, minY: m.y, maxX: m.x, maxY: m.y }).some((r) => pointInPolygon(m, r));
}

/** Length of a polygon's outline on a right-of-way (m). */
function frontageOf(p: Polygon, row: readonly Polygon[]): number {
  const r = p.outer;
  return r.reduce((s, a, i) => s + (fronts(a, r[(i + 1) % r.length]!, row) ? len(a, r[(i + 1) % r.length]!) : 0), 0);
}

/** The right-of-way's boundary edges with their bounding boxes, worked out once per right-of-way. */
const ROW_EDGES = new WeakMap<Polygon[], { a: Pt; b: Pt; x0: number; x1: number; y0: number; y1: number }[]>();
function rowEdges(row: Polygon[]) {
  let e = ROW_EDGES.get(row);
  if (!e) {
    e = row.flatMap((p) => [p.outer, ...p.holes].flatMap((r) => r.map((a, i) => {
      const b = r[(i + 1) % r.length]!;
      return { a, b, x0: Math.min(a.x, b.x), x1: Math.max(a.x, b.x), y0: Math.min(a.y, b.y), y1: Math.max(a.y, b.y) };
    })));
    ROW_EDGES.set(row, e);
  }
  return e;
}

/**
 * Frontage of a lot as drawn, read straight from the by-law (800.50(445)): one
 * value per run of its boundary on a right-of-way, each taken as the front lot
 * line with the rest of the boundary between the side lot lines as the rear.
 */
function definitionFrontages(poly: Polygon, row: Polygon[], line: WidthLine): { frontage: number; front: Pt[]; rear: Pt[] }[] {
  const ring = poly.outer, n = ring.length;
  const lb = bounds(ring), pad = ON_ROW;
  const edges = rowEdges(row).filter((e) => e.x1 >= lb.minX - pad && e.x0 <= lb.maxX + pad && e.y1 >= lb.minY - pad && e.y0 <= lb.maxY + pad);
  const onRow = (p: Pt) => edges.some((e) => closestOnSegment(p, e.a, e.b).dist < ON_ROW);
  const on = ring.map((a, i) => { const b = ring[(i + 1) % n]!; return onRow(a) && onRow(b) && onRow(pt((a.x + b.x) / 2, (a.y + b.y) / 2)); });
  const out: { frontage: number; front: Pt[]; rear: Pt[] }[] = [];
  const turnAt = (a: Pt, b: Pt, c: Pt) => { const d = Math.atan2(c.y - b.y, c.x - b.x) - Math.atan2(b.y - a.y, b.x - a.x); return Math.abs(Math.atan2(Math.sin(d), Math.cos(d))); };
  for (let i = 0; i < n; i++) {
    if (!on[i] || on[(i - 1 + n) % n]) continue;
    const run = [ring[i]!];
    let k = i;
    for (; on[k % n] && run.length <= n; k++) run.push(ring[(k + 1) % n]!);
    const front = dropSpurs(run);
    let popped = 0, shifted = 0;
    while (front.length > 2 && len(front[front.length - 2]!, front[front.length - 1]!) < STUB && turnAt(front[front.length - 3]!, front[front.length - 2]!, front[front.length - 1]!) > STUB_TURN) { front.pop(); popped++; }
    while (front.length > 2 && len(front[0]!, front[1]!) < STUB && turnAt(front[0]!, front[1]!, front[2]!) > STUB_TURN) { front.shift(); shifted++; }
    if (cumulative(front).at(-1)! < 1) continue;
    const first = (k + 1 - popped + n) % n, count = (i - 1 + shifted - first + 2 * n) % n + 1;
    const rear = dropSpurs(Array.from({ length: count }, (_, j) => ring[(first + j) % n]!));
    if (front.length >= 2 && rear.length >= 2) out.push({ frontage: lotFrontageBy(poly, front, rear, line), front, rear });
  }
  return out;
}

/**
 * The front lot line (the longest run of the lot's boundary on its front) and the rear lot line (the boundary between
 * the two side lot lines, on the far side from the front).
 */
function frontAndRear(poly: Polygon, chain: readonly Pt[]): { front: Pt[]; rear: Pt[] } {
  const r = poly.outer, n = r.length;
  const on = r.map((a, i) => isFrontEdge(a, r[(i + 1) % n]!, chain));
  let front: Pt[] = [], rear: Pt[] = [];
  for (let i = 0; i < n; i++) {
    if (!on[i] || on[(i - 1 + n) % n]) continue;
    const run = [r[i]!];
    let k = i;
    for (; on[k % n] && run.length <= n; k++) run.push(r[(k + 1) % n]!);
    const clean = dropSpurs(run);
    if (cumulative(clean).at(-1)! > (front.length ? cumulative(front).at(-1)! : -1)) {
      front = clean;
      const first = (k + 1) % n, count = (i - 1 - first + 2 * n) % n + 1;
      rear = dropSpurs(Array.from({ length: count }, (_, j) => r[(first + j) % n]!));
    }
  }
  return { front, rear };
}

/** Remove vertices where a polyline doubles back on itself: the line is its own path, not the there-and-back. */
function dropSpurs(line: Pt[]): Pt[] {
  const out = [...line];
  for (let i = 1; i + 1 < out.length; ) {
    const a = out[i - 1]!, b = out[i]!, c = out[i + 1]!;
    const ux = b.x - a.x, uy = b.y - a.y, vx = c.x - b.x, vy = c.y - b.y;
    const l = Math.hypot(ux, uy) * Math.hypot(vx, vy);
    if (l > 0 && ux * vx + uy * vy < 0 && Math.abs(ux * vy - uy * vx) / l < 1e-3) { out.splice(i, 1); i = Math.max(1, i - 1); } else i++;
  }
  return out;
}

/** Is segment ab part of the polyline `front`? */
function isFrontEdge(a: Pt, b: Pt, front: readonly Pt[]): boolean {
  const m = pt((a.x + b.x) / 2, (a.y + b.y) / 2);
  for (let i = 0; i + 1 < front.length; i++) {
    const p = front[i]!, q = front[i + 1]!;
    const l = len(p, q) || 1;
    const cross = Math.abs((q.x - p.x) * (m.y - p.y) - (q.y - p.y) * (m.x - p.x)) / l;
    const dot = ((m.x - p.x) * (q.x - p.x) + (m.y - p.y) * (q.y - p.y)) / (l * l);
    if (cross < 1e-3 && dot >= -1e-6 && dot <= 1 + 1e-9) return true;
  }
  return false;
}

/** Extend a segment by d at both ends, so square-cut bands meet at corners. */
function extendSeg(a: Pt, b: Pt, d: number): Pt[] {
  const t = unit(pt(b.x - a.x, b.y - a.y));
  return [pt(a.x - t.x * d, a.y - t.y * d), pt(b.x + t.x * d, b.y + t.y * d)];
}

/** Share of a polygon within reach of a disc of width w rolled inside it (its opening by w). */
/** A ring without doubled points or out-and-back spikes (a point whose two neighbours are the same point): they hold no area. */
/** A piece with its zero-width spikes removed: a corner where its outline runs out along a line and straight back. */
function despiked(q: Polygon): Polygon {
  let r = [...q.outer];
  for (let changed = true; changed && r.length > 3;) {
    changed = false;
    for (let i = 0; i < r.length; i++) {
      const n = r.length, a = r[(i - 1 + n) % n]!, p = r[i]!, b = r[(i + 1) % n]!;
      const cross = (p.x - a.x) * (b.y - p.y) - (p.y - a.y) * (b.x - p.x), dot = (p.x - a.x) * (b.x - p.x) + (p.y - a.y) * (b.y - p.y);
      // Twice the area of the spike's triangle: a lattice tolerance.
      if (dot >= 0 || Math.abs(cross) > 2 * DUST) continue;
      r = r.filter((_, j) => j !== i);
      changed = true;
      break;
    }
  }
  return { outer: r, holes: q.holes };
}

function unspiked(ring: readonly Pt[]): Pt[] {
  const same = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y) < DUST;
  let r = ring.filter((p, i) => !same(p, ring[(i + 1) % ring.length]!));
  for (let changed = true; changed && r.length > 3;) {
    changed = false;
    for (let i = 0; i < r.length; i++) {
      const n = r.length;
      if (!same(r[(i - 1 + n) % n]!, r[(i + 1) % n]!)) continue;
      // Drop the spike's tip and one copy of its base.
      r = r.filter((_, j) => j !== i && j !== (i + 1) % n);
      changed = true;
      break;
    }
  }
  return r;
}
function RCD(w: string) { if ((globalThis as any).__rcOn) (globalThis as any).__rc.push(w); }
function DBGW(w: string) { (globalThis as any).__why = w; }
function usableShare(p: Polygon, w: number): number {
  const a = polygonArea(p);
  if (a <= 0) return 0;
  const core = offsetPolys([p], -w / 2);
  if (!core.length) return 0;
  return totalArea(intersection(offsetPolys(core, w / 2), [p])) / a;
}

/**
 * Is a leftover block a deliberate park or walkway? A park is wide enough to
 * use over most of its area and opens onto a street; a walkway joins two
 * separate street frontages at a usable width. Otherwise null.
 */
export function openSpaceUse(p: Polygon, row: Polygon[], o: OpenSpaceParams): 'park' | 'walkway' | null {
  const r = p.outer, n = r.length;
  const on = r.map((a, i) => fronts(a, r[(i + 1) % n]!, row));
  const frontage = r.reduce((sum, a, i) => sum + (on[i] ? len(a, r[(i + 1) % n]!) : 0), 0);
  if (frontage >= o.accessWidth && usableShare(p, o.parkMinWidth) >= o.minUsableShare) return 'park';
  let run = 0;
  const lens: number[] = [];
  for (let k = 0; k < n; k++) {
    const i = (k + Math.max(0, on.indexOf(false))) % n;
    if (on[i]) run += len(r[i]!, r[(i + 1) % n]!);
    else if (run > 0) { lens.push(run); run = 0; }
  }
  if (run > 0) lens.push(run);
  if (lens.filter((x) => x >= o.walkwayMinWidth).length >= 2 && usableShare(p, o.walkwayMinWidth) >= o.minUsableShare) return 'walkway';
  return null;
}
