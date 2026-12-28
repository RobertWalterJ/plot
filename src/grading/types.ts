/**
 * Types for preliminary lot grading (SPEC section "Grading, drainage and
 * water balance"). A P.Eng. designs and seals the final grading plan; an
 * Ontario Land Surveyor prepares the topographic survey. All lengths are
 * metres in a projected CRS and elevations are metres.
 */
import type { GradingPark } from './parkGrade.ts';
import type { Polygon, Pt } from '../geometry/index.ts';
import type { Violation } from '../rules/index.ts';

/** The parts of a generated lot that grading reads. The lot generator's `Lot` satisfies it. */
export interface GradingLot {
  id: string;
  polygon: Polygon;
  /** Building envelope; used as the house footprint unless `houses` gives one. */
  envelope?: Polygon | null;
  kind?: 'detached' | 'semi-detached' | 'townhouse';
  frontage?: number;
}

/** The parts of a generated road that grading reads. The road generator's `RoadSegment` satisfies it. */
export interface GradingRoad {
  id: string;
  roadClass: string;
  centreline: Pt[];
  width?: number;
}

export interface GradingLayout {
  lots: readonly GradingLot[];
  /** Right-of-way polygons. Lot edges lying on them are street frontage. */
  row: readonly Polygon[];
  roads: readonly GradingRoad[];
  /** Rear lanes: public land behind the lots and no lot's frontage. Centrelines run from street line to street line. */
  lanes?: readonly (GradingRoad & { polygon: readonly Polygon[] })[];
  /** Parks, graded to meet the streets and lots round them. */
  parks?: readonly GradingPark[];
}

/** City of Toronto lot drainage codes. BS and R are accepted as overrides but modelled as FS. FL is Plot's own: a lot on a rear lane, which sheds water to the street in front and to the lane behind. */
export type LotDrainageType = 'F' | 'FS' | 'BS' | 'WO' | 'R' | 'FL';

/** User locks. A pinned elevation is never moved by the generator. */
export type Pin =
  | { kind: 'spot'; x: number; y: number; z: number }
  | { kind: 'ffe'; lotId: string; z: number; /** The land it was set for; the lot's number can change (app/parcels.ts). */ parcel?: string }
  | { kind: 'roadStation'; roadId: string; x: number; y: number; z: number };

export interface Inlet { id: string; x: number; y: number; z?: number }

/**
 * Modelling inputs the user controls. None is a planning standard: those come
 * from the rulesets. Every field is optional.
 */
export interface GradingParams {
  /** Analysis grid cell (m). Default 2. */
  gridCell?: number;
  /** Road profile station spacing (m). Default: the ruleset's centreline spot interval, else 10. */
  stationInterval?: number;
  /** Stations either side used to smooth the road profile. Default 2. */
  smoothHalfWindow?: number;
  /** Cross slope of yards (rise over run). Default: the swale minimum slope. */
  yardSlope?: number;
  /** Swale depth (m). Default: the swale minimum depth. */
  swaleDepth?: number;
  /** First-floor level above the ground at the front wall (m). Default 0. */
  ffeAboveGround?: number;
  /**
   * Basement floor to first floor height (m). Without it the basement rule is
   * reported as not applied, because the floor level cannot be placed.
   */
  basementFloorToFirstFloor?: number;
  /** Hydraulic grade line at the service connection, by road id, or one value for all (m). */
  hgl?: Record<string, number> | number;
  /** Which HGL freeboard to design to. Default 'minimum'. */
  hglFreeboard?: 'minimum' | 'desirable';
  /** Half the pavement width where the road ruleset has none (m). Default 0. */
  pavementHalfWidth?: number;
  lotTypeOverrides?: Record<string, LotDrainageType>;
  /** House footprints by lot id, replacing the envelope. */
  houses?: Record<string, Polygon>;
  /** Spacing of existing-ground tie-in points outside the graded area (m). Default 10. */
  tieInSpacing?: number;
  /** Distance outside lots and right-of-way where existing ground is kept as it is (m). Default 5. */
  tieInBuffer?: number;
  /** Depressions shallower than this are ignored (m). Default 0.005. */
  minDepressionDepth?: number;
  /** Extra catch basins or other sinks. */
  inlets?: readonly Inlet[];
  /** Place catch basins at rear-yard swale low points and road sags. Default true. */
  autoInlets?: boolean;
  /** Compacted fill obtained per unit of cut (shrink and swell). Default 1. */
  fillPerCut?: number;
  /** Never choose back-and-side drainage on rule (an override still works). For comparison and tests. */
  noBackAndSide?: boolean;
  /** Move each street up or down as a whole to balance cut and fill. Default true. */
  balanceEarthwork?: boolean;
  /** Largest vertical shift of a street when balancing (m). A modelling limit, not a standard. Default 1.5. */
  maxRoadShift?: number;
  /** Net cut and fill within this share of cut plus fill counts as balanced. Default 0.03. */
  balanceTolerance?: number;
  /** Most trial designs the balancing may run. Default 8. */
  balanceIterations?: number;
  /** Distance over which two crossing streets ease to a common level (m). Default three station intervals. */
  junctionBlend?: number;
}

export interface BalanceSummary {
  before: { cut: number; fill: number };
  after: { cut: number; fill: number };
  shifts: { roadId: string; shift: number }[];
  iterations: number;
  converged: boolean;
  limited: string[];
}

export type Severity = 'violation' | 'advisory';

/** A violation as the rest of Plot reads it, plus whether it is a hard failure or a flag to the designer. */
export interface GradingViolation extends Violation { severity: Severity }

export interface NotChecked { ruleId: string; reason: string }

export interface RoadStation { s: number; x: number; y: number; existing: number; z: number }

export interface RoadProfile {
  roadId: string;
  stations: RoadStation[];
  /** Grade between stations, rise over run (positive rising with station). */
  grades: number[];
  /** Whether grade limits came from a ruleset. Without them the profile only follows smoothed ground. */
  limits: { min: number | null; max: number | null };
  lowPoints: Pt[];
  /** Vertical shift applied to the whole profile to balance cut and fill (m, negative is lower). 0 when none. */
  shift?: number;
}

export interface LotGrading {
  lotId: string;
  /** F, FS, BS, WO or R as the City codes them. */
  type: LotDrainageType;
  typeSource: 'override' | 'rule-based';
  hasHouse: boolean;
  /** Ground level at the front wall of the house. */
  padGround: number | null;
  /** First-floor level. */
  ffe: number | null;
  /** Rear wall ground. */
  rearWallGround: number | null;
  /** Lowest permitted basement floor, and the rule or HGL that set it. */
  minBasementFloor: number | null;
  basementBasis: 'road-centreline' | 'hgl' | 'none';
  /** Basement floor placed from the first floor, when the storey height was given. */
  basementFloor: number | null;
  drivewaySlope: number | null;
  /** Street line elevation at the front of the lot. */
  streetLine: number | null;
  notes: string[];
}

export interface SwaleResult {
  id: string;
  kind: 'side' | 'rear';
  lotIds: string[];
  /** Invert points with final elevations. */
  invert: { x: number; y: number; z: number }[];
  length: number;
  slopes: number[];
}

export interface SpotElevation { x: number; y: number; z: number; kind: string; ref: string }

export interface RetainingWall { lotId: string; kind: 'rear' | 'side' | 'front' | 'boundary'; height: number; from: Pt; to: Pt }

export interface Earthwork {
  /** m3 */
  cut: number;
  fill: number;
  /** cut minus fill, before shrink and swell. */
  net: number;
  /** Fill still needed (import) after cut, with shrink and swell, or cut left over (export). */
  importVolume: number;
  exportVolume: number;
  /** Land measured (m2), the land asked for, and what to say where the first is less because there is no data. */
  area: number;
  asked: number;
  noData: string | null;
  /** Note for the O. Reg. 406/19 excess soil trigger. */
  excessSoilNote: string;
  estimate: true;
}

export interface CatchmentResult {
  inletId: string;
  /** m2 */
  area: number;
  /** Area-weighted runoff coefficient. */
  c: number;
}
