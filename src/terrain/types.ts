/**
 * Shared types for existing-ground (stage 0) data. All coordinates are metres
 * in a projected CRS; elevations are metres in the survey's vertical datum.
 */
import type { Pt } from '../geometry/index.ts';

export interface Pt3 extends Pt { z: number }

export type Severity = 'info' | 'warn' | 'blocking';

/** A data-quality finding. Never thrown: the importer returns them with the data. */
export interface TerrainWarning {
  code: string;
  severity: Severity;
  message: string;
  count?: number;
  /** Up to a handful of example locations so a UI can zoom to them. */
  where?: Pt[];
}

export type PointSource = 'point' | 'attribute' | 'label' | 'csv' | '3dface' | 'breakline' | 'contour' | 'dem' | 'pin';

export interface SurveyPoint extends Pt3 {
  id?: string;
  code?: string;
  source: PointSource;
  layer?: string;
  confidence: 'high' | 'medium' | 'low';
}

export interface SurveyBreakline {
  id: string;
  /** curb, swale, top-of-bank, wall, edge-of-pavement, or 'breakline' when unclassified. */
  kind: string;
  layer?: string;
  vertices: Pt3[];
}

export interface SurveyContour {
  elevation: number;
  vertices: Pt[];
  layer?: string;
}

/** Rim and invert stay attributes of a structure; they are not terrain points. */
export interface SurveyStructure {
  id: string;
  kind: string;
  x: number;
  y: number;
  rim?: number;
  invert?: number;
  code?: string;
}

export type SurfaceProvenance = 'survey' | 'dem' | 'contours-only';

export interface SurveyMetadata {
  /** Vertical datum as stated in the drawing text or by the caller, if any. */
  datum: string | null;
  /** Text that mentions a datum or benchmark, as found. */
  benchmarkText: string[];
  /** Offset the caller asked to be added to every elevation (m). Never guessed. */
  verticalOffsetApplied: number;
  unitsFactor: number;
  unitsNote: string;
  horizontal: { kind: 'local' | 'projected'; candidates: string[] };
  /** Seal, surveyor and date are metadata only; Plot never certifies a survey. */
  sealed: boolean | null;
  surveyor: string | null;
  surveyDate: string | null;
  provenance: SurfaceProvenance;
  /** True for DEM and contour-only surfaces: not for grading design. */
  planningOnly: boolean;
  layerRoles: Record<string, string>;
  excludedLayers: string[];
  counts: Record<string, number>;
}

export interface Survey {
  points: SurveyPoint[];
  breaklines: SurveyBreakline[];
  contours: SurveyContour[];
  structures: SurveyStructure[];
  metadata: SurveyMetadata;
  warnings: TerrainWarning[];
}

/** User-supplied facts about a survey. Everything here is metadata or an explicit choice. */
export interface SurveyOptions {
  /** Added to every elevation. Use only with a published conversion or the surveyor's stated offset. */
  verticalOffset?: number;
  /** State the datum when the file does not (for example 'CGVD28'). */
  datum?: string;
  sealed?: boolean;
  surveyor?: string;
  /** ISO date of the survey. */
  surveyDate?: string;
  /** ISO date to compare the survey date against (the code never reads the clock). */
  today?: string;
  /** Explicit layer roles, replacing the keyword guess. */
  layerRoles?: Record<string, LayerRole>;
  /** Plausible elevation range for the site (m). Pass null to skip. Default suits Ontario. */
  plausibleElevation?: { min: number; max: number } | null;
  /** Vertical datum the project uses. A survey on another datum is blocked until an offset is given. */
  projectDatum?: string;
}

export type LayerRole = 'points' | 'breakline' | 'contour' | 'boundary' | 'building' | 'tree' | 'structure' | 'proposed' | 'ignore' | 'other';

/** Import heuristics: tool tolerances for spotting bad data, not planning standards. */
export const IMPORT_HEURISTICS = {
  /** Text within this distance of a point marker is read as its label (m). */
  labelTolerance: 2,
  /** Two points closer than this are one point (m). */
  mergeTolerance: 1e-3,
  /** Duplicate positions whose elevations differ by more than this are reported (m). */
  duplicateElevationTolerance: 0.01,
  /** Smallest spot-versus-neighbours difference reported as a spike (m). */
  spikeMinDelta: 0.5,
  /** Contour vertices differing from the spot-height surface by more than this are reported (m). */
  contourDisagreement: 0.5,
  /** Triangles with a longer edge are reported as a coverage gap (m). */
  gapDistance: 30,
  /** Survey older than this many days is reported. */
  staleDays: 365,
  /** Elevation values that usually mean "no data". */
  sentinelValues: [0, 999, -999, 9999, -9999, 99999],
} as const;
