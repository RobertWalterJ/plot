/**
 * Survey and title constraint review (SPEC section 21). Types only: no UI
 * imports, no planning standards. Everything here describes what a plan of
 * survey or topographic survey says, not what a by-law requires.
 */
import type { Polygon, Pt } from '../geometry/index.ts';

/** A parsed DXF entity the review reads. Coordinates are in the file's own system, in metres. */
export type SurveyEntity =
  | { type: 'polyline'; layer: string; points: Pt[]; closed: boolean }
  | { type: 'text'; layer: string; text: string; position: Pt; height?: number };

export interface SurveyInput {
  entities: readonly SurveyEntity[];
}

export type ConstraintKind =
  | 'easement'
  | 'right-of-way'
  | 'reserve'
  | 'road-widening'
  | 'encroachment'
  | 'limit-line'
  | 'possible-unregistered';

export const CONSTRAINT_KINDS: readonly ConstraintKind[] = ['easement', 'right-of-way', 'reserve', 'road-widening', 'encroachment', 'limit-line', 'possible-unregistered'];

export const KIND_LABEL: Record<ConstraintKind, string> = {
  easement: 'Easement',
  'right-of-way': 'Right-of-way',
  reserve: 'Reserve',
  'road-widening': 'Road widening',
  encroachment: 'Encroachment',
  'limit-line': 'Limit line',
  'possible-unregistered': 'Possible unregistered constraint',
};

export type Confidence = 'high' | 'medium' | 'low';

/** What the person decides to do with a constraint. */
export type ConstraintStatus = 'respect' | 'needsDocumentation' | 'ignore';
export const CONSTRAINT_STATUSES: readonly ConstraintStatus[] = ['respect', 'needsDocumentation', 'ignore'];
export const STATUS_LABEL: Record<ConstraintStatus, string> = { respect: 'Respect', needsDocumentation: 'Needs documentation', ignore: 'Ignore' };

/** A polygon, or a line with an optional width (m) centred on it. */
export type ConstraintGeometry =
  | { type: 'polygon'; polygon: Polygon }
  | { type: 'line'; points: Pt[]; width?: number };

export interface ConstraintSource {
  /** The layer of the geometry the constraint was read from, if any. */
  layer: string | null;
  /** The main label text, as the survey wrote it (formatting codes stripped). */
  text: string | null;
  /** Every label text associated with the constraint. */
  texts: string[];
  instrument?: string;
  /** Part number or numbers on a reference plan, as written ("1", "2, 3"). */
  part?: string;
  /** Reference plan, as written ("66R-00000"). */
  plan?: string;
}

/** What an encroachment label said: a subject some distance off the line in a direction. */
export interface EncroachmentDetail {
  subject: string;
  distance: number | null;
  direction: string;
}

export interface SurveyConstraint {
  /** Stable within one review: "sc-<n>". */
  id: string;
  kind: ConstraintKind;
  /** Finer kind: "unopened-road-allowance", "top-of-bank", "utility-corridor" and so on. */
  subKind?: string;
  /** A short plain label for lists. */
  label: string;
  /** Null when a label was found but no geometry could be tied to it. */
  geometry: ConstraintGeometry | null;
  source: ConstraintSource;
  confidence: Confidence;
  /** Where the status starts, before the person changes it. */
  defaultStatus: ConstraintStatus;
  encroachment?: EncroachmentDetail;
}

export interface SurveyReviewResult {
  constraints: SurveyConstraint[];
  /** Labels that matched a pattern but belong to no constraint (kept so nothing found is silently lost). */
  unplaced: string[];
  /** Counts for the summary line. */
  counts: { polylines: number; texts: number; layers: number };
}

// ---- PDF review (no geometry) --------------------------------------------------------------------

/** One run of text from a PDF page, in PDF units from the lower left (y up). */
export interface PdfTextItem { str: string; x: number; y: number }
export interface PdfPageText { page: number; width: number; height: number; items: PdfTextItem[] }

export type PdfItemState = 'open' | 'confirmed' | 'dismissed';

export interface PdfChecklistItem {
  id: string;
  kind: ConstraintKind;
  subKind?: string;
  label: string;
  /** The text found, as the line reads in the PDF. */
  text: string;
  page: number;
  /** Where on the page, as fractions of its width and height from the top left. */
  at: { x: number; y: number };
  /** "upper left", "middle centre" and so on. */
  where: string;
  instrument?: string;
  part?: string;
  plan?: string;
  state: PdfItemState;
}

export interface PdfReviewResult {
  /** 'no-text' for a scanned or image-only PDF: there was nothing to read and there is no OCR. */
  status: 'ok' | 'no-text';
  pages: number;
  /** Characters of text found in the whole file. */
  characters: number;
  items: PdfChecklistItem[];
  message: string;
}

// ---- project state -------------------------------------------------------------------------------

export interface StatusChoice { status: ConstraintStatus; reason?: string }

/** The survey review as saved in the project (SPEC 21.4). Constraint geometry is in project local metres. */
export interface SurveyReviewState {
  fileName: string;
  source: 'dxf' | 'pdf';
  constraints: SurveyConstraint[];
  /** Only the constraints the person has changed. Anything missing takes its default status. */
  choices: Record<string, StatusChoice>;
  /** The global switch: "Ignore all survey and title constraints". */
  ignoreAll: boolean;
  /** PDF review items (no geometry). Empty for a DXF review. */
  checklist: PdfChecklistItem[];
  /** One line from the PDF reader when there was nothing to read. */
  note?: string;
}
