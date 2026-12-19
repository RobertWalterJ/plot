import type { Polygon, Pt, Ring } from '../../geometry/index.ts';
import type { ComplianceMode, LoadedRuleset, Requirement, ResolveOptions, TypeAPolicy, Violation } from '../../rules/index.ts';

/**
 * Design parameters for a surface lot. These are the designer's choices, not
 * by-law standards: by-law dimensions always come from the ruleset. Where a
 * by-law does regulate one of these (e.g. a landscape strip), a ruleset rule
 * should replace the parameter.
 */
export interface ParkingParams {
  /** Stall angles to try, in degrees: 90, 75, 60, 45, 30, or 0 for parallel. */
  stallAngles: number[];
  /** Bay directions to try, in degrees from the x axis. Omit to try each distinct site edge direction. */
  orientations?: number[];
  /** Landscape strip inside the boundary, metres. */
  perimeterStrip: number;
  /** Insert a landscape island after every N stalls in a row; 0 for none. */
  islandEvery: number;
  /** Island width along the row, metres. */
  islandWidth: number;
  /** Where people walk to (building entrance); accessible spaces go nearest it. Default: boundary centroid. */
  accessTarget?: Pt;
  /** Type A share of accessible spaces. Default: the minimum. */
  typeAPolicy?: TypeAPolicy;
  /** Inputs for the accessible-count rules. */
  use: 'residential' | 'medical' | 'other';
  parkingZone: 'A' | 'B' | 'none';
  /** Parking required by the user's own rate calculation, if any (rates are not transcribed yet). */
  requiredParking?: { min?: number; max?: number };
  /** Number of layout options to return, best first. */
  maxOptions?: number;
}

export interface ParkingInput {
  boundary: Polygon;
  rules: LoadedRuleset;
  params: ParkingParams;
  mode: ComplianceMode;
  resolveOptions?: ResolveOptions;
  /** Id used in violations, e.g. the zone id. */
  geometryRef?: string;
  /** Land no stall or aisle may use (SPEC 21.13): conveyed land, limit areas, through-ways, easements kept as open soft landscaping. Survey facts, not standards. */
  exclusions?: Polygon[];
}

export type StallKind = 'standard' | 'accessible-a' | 'accessible-b';

export interface Stall {
  id: string;
  kind: StallKind;
  /** Four corners, counter-clockwise, metres. */
  ring: Ring;
  angle: number;
}

export interface Measure { label: string; required?: number; provided: number; unit: string; clause?: string; ok?: boolean }

export interface ParkingLayout {
  /** Orientation of the bays, degrees. */
  orientation: number;
  stallAngle: number;
  stalls: Stall[];
  /** Drive aisles and the circulation loop. */
  aisles: Polygon[];
  /** Accessible access (barrier free) aisles. */
  accessAisles: Polygon[];
  islands: Polygon[];
  /** Landscape strip plus islands plus leftover area. */
  landscape: Polygon[];
  metrics: {
    stalls: number;
    standard: number;
    accessibleA: number;
    accessibleB: number;
    boundaryArea: number;
    landscapeArea: number;
    landscapePercent: number;
    aisleArea: number;
    /** Drive aisle area per stall, square metres: lower is more efficient. */
    aislePerStall: number;
    table: Measure[];
  };
  /** Requirements used, keyed by role, so outputs can cite them. */
  requirements: Record<string, Requirement>;
  violations: Violation[];
  /** Things the generator could not do or check, in plain words. */
  notes: string[];
}

export interface ParkingResult {
  /** Best first. Empty if nothing fits. */
  options: ParkingLayout[];
  /** Milliseconds spent generating. */
  elapsedMs: number;
}
