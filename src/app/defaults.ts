import type { ComplianceMode } from '../rules/index.ts';

/** Type A policy as the form holds it. */
export type TypeAForm = { kind: 'minimum' } | { kind: 'all' } | { kind: 'count'; count: number };

/**
 * Parking design choices. These are the designer's decisions, not by-law
 * values: by-law dimensions always come from the selected rulesets.
 */
export interface ParamsForm {
  stallAngles: number[];
  perimeterStrip: number;
  islandEvery: number;
  islandWidth: number;
  use: 'residential' | 'medical' | 'other';
  parkingZone: 'A' | 'B' | 'none';
  typeA: TypeAForm;
  mode: ComplianceMode;
  requiredMin: number | null;
  requiredMax: number | null;
  maxOptions: number;
}

/** The one place the editor's starting values live. */
export const DEFAULTS = {
  params: {
    stallAngles: [90],
    perimeterStrip: 3,
    islandEvery: 10,
    islandWidth: 2.5,
    use: 'other',
    parkingZone: 'none',
    typeA: { kind: 'minimum' },
    mode: 'as-of-right',
    requiredMin: null,
    requiredMax: null,
    maxOptions: 5,
  } satisfies ParamsForm as ParamsForm,
  stallAngleChoices: [90, 75, 60, 45, 30, 0],
  regenerateDelayMs: 150,
  autosaveDelayMs: 300,
  /** Pixels per metre when the editor opens. */
  startScale: 4,
  minScale: 0.05,
  maxScale: 200,
  snapTolerancePx: 8,
  angleStepDeg: 15,
  /** Target on-screen grid spacing, pixels. */
  gridTargetPx: 40,
  /** Show A/B stall labels at or above this many pixels per metre. */
  labelScale: 9,
  /** Show lot numbers at or above this many pixels per metre. */
  lotLabelScale: 3,
  /** Show building envelopes at or above this many pixels per metre. */
  envelopeScale: 2,
  /** Draw buildings, parking and landscape, on lots and in blocks alike, at or above this many pixels per metre. */
  houseScale: 1.8,
  /** Pixels per metre from which front doors are drawn, and the size of the symbol on the ground (m). Drawing only. */
  /** Least shared edge that counts as beside a park (m). */
  sharedEdge: 12,
  doorScale: 3,
  /** Pixels a metre from which a stair shows its arrows and break line. */
  stairScale: 5,
  /** Width of one flight on screen (px) at which its line of travel is drawn, and at which UP is lettered at its start. */
  stairArrow: 11,
  stairLetter: 20,
  /** Width of a door on screen (px) at which doors inside a building are drawn. */
  roomDoor: 9,
  doorSize: 1.6,
  /** The share of a tree's grown canopy it is drawn at, so what stands under it stays readable. */
  crownShare: 0.6,
  /** Blocks smaller than this are reported as remnants, not blocks (m2). A drawing tolerance, not a standard. */
  minBlockArea: 100,
  /** How far the achieved housing mix may sit from its target, in points. A design tolerance, not a standard. */
  mixTolerance: 5,
  /** Design default: deepest lot cut from a street, metres. Not a by-law value. */
  maxLotDepth: 45,
  /** Design default: the lot depth to aim for, metres, where a typology gives none. Lots run deeper (to the maximum) only to meet a rear line across the block. Not a by-law value. */
  lotDepth: 32,
  /** Design default: the deepest a lot may be for its frontage (depth over frontage); narrower lots are widened. Not a by-law value. */
  maxDepthRatio: 6,
  /** Starting relief limits. The user's judgement, not by-law values. */
  reliefThresholds: { percent: 10, absolute: 0.5 },
  /** Curved streets are cut into straight pieces about this long (m). */
  arcSpacing: 2,
  /** Design default: radius that rounds the corners of a sketched street (m). Not a minimum-radius standard: none is loaded for Toronto, see rulesets/OPEN_QUESTIONS.md. */
  cornerRadius: 30,
  /** Massing design choices (not standards): the apartment blocks' storey height, efficiency and unit size. */
  massing: { floorToFloor: 3, efficiency: 0.8, averageUnitArea: 70 },
  /** Starting principle settings, all off. Distances in metres. */
  principles: {
    midblock: { maxBlockLength: 200, walkwayWidth: 6 },
    clusterShare: 0.3,
  },
  storageKey: 'plot:project',
  /** The largest project file opened (bytes). A guard, not a limit on a plan. */
  projectFileMost: 200e6,
  /** Finished plans kept (finished.ts): how many in memory and in the browser's store, and the pause before one is written there (ms). */
  results: { db: 'plot-results', inHand: 16, stored: 60, pauseMs: 2000 },
  scenariosKey: 'plot:scenarios',
  goalsKey: 'plot:goals',
  rulesetsKey: 'plot:rulesets',
  exportKey: 'plot:export',
} as const;

export const angleLabel = (a: number) => (a === 0 ? 'Parallel' : `${a}\u00b0`);

/**
 * The greatest lot depth the person fixed (m), or null. Kept exactly: no lot runs past it to use land behind (SPEC 27.A2). The usual depth is
 * only what rows aim within, until the person says it is fixed. In a project saved before that could be said, any other figure is one they set.
 */
export const fixedDepth = (doc: { maxLotDepth?: number | null; depthFixed?: boolean }): number | null => (typeof doc.maxLotDepth === 'number' && (doc.depthFixed ?? doc.maxLotDepth !== DEFAULTS.maxLotDepth) ? doc.maxLotDepth : null);
/** Rows and rear lanes of a project reach all of its land: asked for by the step that allocates it (allocate.ts) and saved with the project. Never past a depth the person fixed. */
export const reaches = (doc: { allLand?: boolean; maxLotDepth?: number | null; depthFixed?: boolean }): boolean => !!doc.allLand && fixedDepth(doc) === null;
/** How much a block may grow to take land nothing else can, as a share of its area, in the first layout and wherever land is allocated (SPEC 27.B1, B2a). The same share says when a plan has more parkland than it needs. A design setting, not a standard. */
export const GROWTH = 0.1;
