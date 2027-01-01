import { renumbered } from '../principles/planNames.ts';
import { sanitiseWants, type RoundWant } from '../principles/programme.ts';
import { acceptance, editLots, withoutAcceptance, type LotEdit } from './lotEdits.ts';
import { lotEditLabel, pieceAt, previewLots, type LivePiece, type LotTool } from './lotPreview.ts';
import { cleanTurning, type TurnSettings } from '../principles/blockTurning.ts';
import type { Surroundings } from '../geo/surroundings.ts';
import type { ExternalClass } from '../principles/mainStreets.ts';
import { chooseEdge, type EdgeUse } from '../principles/siteEdges.ts';
import { distToLine } from '../principles/curvilinear.ts';
import { chooseLandEdge, landEdges, type LandEdgeUse } from '../principles/landEdges.ts';
import type { EdgeParts } from './edgeTrial.ts';
import { markSide } from './siteSides.ts';
import { studyFor } from './pondStanding.ts';
import { classOutside, sidesWithHouses } from './surroundings.ts';
import type { LidItem } from '../stormwater/lid.ts';
import { safeRules } from './why.ts';
import { siteRead, streetGround } from './siteGround.ts';
import { terrainDefault } from '../terrain/index.ts';
import type { StreetGround } from '../principles/streetGrade.ts';
import { gradingRules } from './gradeRun.ts';
import { create } from 'zustand';
import type { Polygon, Pt, Ring } from '../geometry/index.ts';
import { pointInPolygon, centroid, difference, intersection, polygon, polygonArea, totalArea } from '../geometry/index.ts';
import { simplify } from '../principles/hierarchy.ts';
import type { ParkingResult } from '../generators/parking/types.ts';
import type { RoadResult } from '../generators/roads/index.ts';
import { newId, walk, type ProgramKind, type ZoneNode } from '../core/zones.ts';
import type { ComplianceMode } from '../rules/index.ts';
import { arcThrough } from './arc.ts';
import { reprojectSource, suggestTargetCrs, type GisImportResult, type GisSource } from '../io/gisImport.ts';
import { localGeoref, transformPoint, type ProjectGeoref } from '../geo/crs.ts';
import { readSurveyEntities } from '../survey/dxfEntities.ts';
import { reviewSurvey } from '../survey/review.ts';
import { newSurveyState, setChecklistState, setChoice, setConstraintType, setIgnoreAll, setReleased, setTreatment, transformConstraints } from '../survey/state.ts';
import type { ConstraintType, Treatment } from '../survey/treatments.ts';
import { cleanPlanKeys, holdFor, keep, store, type PlanKeys } from './finished.ts';
import type { Suggestion } from './suggestions.ts';
import { insideOf, parcelFor, parcelNow, staleDecisions, usedParcels } from './parcels.ts';
import { OVERRIDE_MATCH, type LotLineRole } from '../generators/lots/index.ts';
import { snapToBoundary, type Approval, type SiteAccess } from './access.ts';
import type { ConstraintStatus, PdfItemState, PdfReviewResult, SurveyReviewResult, SurveyReviewState } from '../survey/types.ts';
import { georefFromOrigin, moveGeoref, placeAtLonLat, previewFromImport, referenceFromImport, rotateGeorefAbout, shiftPolygon, surveyOrigin, type SurveyPreview } from './georefTools.ts';
import { loadExportSettings, persistExportSettings, type ExportSettings } from './exportPlan.ts';
import { cleanWidth, streetWidth } from './streetWidths.ts';
import { cleanClosures, type Closure } from '../principles/movement.ts';
import { applyHouseStyle, applyPattern, blocksOnStreets, gridStreets, type curvedStreets, edgedLand } from './pattern.ts';
import { outlineProblem } from '../geometry/outline.ts';
import { drawStreets } from './streetRun.ts';
import { cleanMix, isMixUse, type BlockMix } from '../principles/blockParts.ts';
import type { ParkingEdit } from '../principles/shopsBlock.ts';
import type { BuildingEdit } from '../principles/apartmentBlock.ts';
import { cleanBuilding, cleanParking, editItem, removeItem, splitBlock, type BriefItem, type PlannedBlock } from './brief.ts';
import type { BlockUse } from '../principles/blocks.ts';
import { drawnBlock, drawnNote, holed, withoutHoles } from './drawnBlocks.ts';
import { neighbourhoodBrief, plansNeighbourhood } from './neighbourhood.ts';
import { pointFamily, type PlanPoint } from './planPoints.ts';
import { HOUSE_STYLES, findPattern, type PatternPreset } from '../principles/presets.ts';
import { DEFAULTS } from './defaults.ts';
import { defaultPresetIds, setBlockMix } from './docmodel.ts';
import {
  addStreet, freshDoc, type Standing, migrateDoc, moveStreetNode, programForMode, removeStreet, removeStreetNode, replaceStreet, setAllBlocks, setOverride,
  setProgram, setZoneMode, siteGeometry, blocksWithProgram, makeRoot, type Doc, type EditorMode, type LotMix, type Principles, type Street,
} from './docmodel.ts';
import { insertNode, removeNode, setEdge } from './edges.ts';
import { groundBanks, withHazardLand } from './hazards.ts';
import { exactly } from './decisionMarks.ts';
import type { HazardFeature, HazardKind } from '../principles/naturalHazards.ts';
import { measuresOf } from './measures.ts';
import { readProject, type ProjectFile } from './projectFile.ts';
import { HOLDS, type Hold, heldAfterEdit, sameLayout, withDecision, type Decision, type Marked } from './decisionMarks.ts';
import type { DecisionKind } from './decisions.ts';
import { useUi } from './uiStore.ts';
import { loadCustoms, persistCustoms, type CustomEntry } from './customRulesets.ts';
import { loadCombined, roadClasses, setCustomEntries } from './rulesets.ts';
import { alternative } from './alternatives.ts';
import type { Accepted } from './localRedesign.ts';
import { siteFrame } from '../geometry/siteFrame.ts';
import { keptNow, withRecords } from './acceptedDesigns.ts';
import { withProgramme } from './blockProgramme.ts';
import { versionPlan } from './versionPlan.ts';
import { addScenario, deleteScenario, duplicateScenario, loadGoals, loadScenarios, persistGoals, persistScenarios, type Goals, renameScenario, type SavedScenario } from './scenarios.ts';
import { SAMPLE_SUBDIVISION_ACCESS, SAMPLE_SUBDIVISION_SITE, SAMPLE_SUBDIVISION_STREETS, SAMPLE_SUBURB_ACCESS, SAMPLE_SUBURB_SITE, SAMPLE_SUBURB_STREETS } from './sample.ts';
import type { FabricResult } from './subdivide.ts';
import type { GradingRun, TerrainResult } from './gradeRun.ts';
import { importGround, placer, type Ground } from './ground.ts';
import { pinFfe, pinSpot, type GradingSettings } from './gradingModel.ts';

export type { Doc, EditorMode, Street };
export { freshDoc };

/** A command stores the fields it changes before and after; undo restores `before`. */
interface Command {
  label: string;
  key: string;
  at: number;
  before: Partial<Doc>;
  after: Partial<Doc>;
}

/** An imported survey waiting for the person to choose a boundary (nothing is in the project yet). */
export interface GisFlow {
  fileName: string;
  source: GisSource;
  /** The system the file's coordinates are in; empty until known. */
  sourceCrs: string;
  /** The project system the survey is converted to. */
  targetCrs: string;
  result: GisImportResult | null;
  preview: SurveyPreview | null;
  error: string;
  /** Candidate under the pointer in the list, highlighted on the canvas. */
  hover: string | null;
  /** The survey and title constraint review of a DXF, in the file's own coordinates (metres). */
  review: SurveyReviewResult | null;
}

/** Placing a local sketch on the map: the draft placement, before it is kept. */
export interface PlaceMap { georef: ProjectGeoref; pivot: Pt; rotationDeg: number }

export interface Selection {
  node?: number;
  edge?: number;
  /** Subdivision mode: a street, one of its nodes, a zone (block) and a lot. */
  street?: string;
  streetNode?: number;
  zone?: string;
  lot?: string;
  /** Index into the fabric's remnants. */
  /** Parking mode: a stall of the shown layout. */
  stall?: string;
  remnant?: number;
  /** Index into the fabric's apartment massings. */
  massing?: number;
  /** Grading view: an index into the grading result's spot elevations. */
  spot?: number;
}
export interface View { ox: number; oy: number; scale: number }

export function loadSaved(): Doc {
  try {
    const raw = localStorage.getItem(DEFAULTS.storageKey);
    if (!raw) return freshDoc();
    const d = JSON.parse(raw) as { doc?: Partial<Doc> };
    return migrateDoc(d.doc);
  } catch {
    return freshDoc();
  }
}

/** The results the plan in the browser was last shown with. */
const loadSavedPlan = (): PlanKeys | null => {
  try { return cleanPlanKeys((JSON.parse(localStorage.getItem(DEFAULTS.storageKey) ?? '{}') as { plan?: unknown }).plan); } catch { return null; }
};

/** Which project in the list the open one is (projects.ts). Written with the plan, so two tabs cannot give one project the name of another. */
const loadSavedId = (): string | null => { try { const id = (JSON.parse(localStorage.getItem(DEFAULTS.storageKey) ?? '{}') as { id?: unknown }).id; return typeof id === 'string' ? id : null; } catch { return null; } };

export const saveDoc = (doc: Doc, plan?: PlanKeys, id: string | null = null) => {
  try {
    localStorage.setItem(DEFAULTS.storageKey, JSON.stringify({ v: 1, id, doc, plan }));
  } catch {
    // A big survey can fill storage. Keep the rest of the project and drop the ground; the Site card says so.
    try {
      if (doc.ground) localStorage.setItem(DEFAULTS.storageKey, JSON.stringify({ v: 1, id, doc: { ...doc, ground: null }, plan: plan && { roads: plan.roads, fabric: plan.fabric } }));
    } catch {
      /* storage full or blocked: autosave is best effort */
    }
  }
};

/** The existing ground for a street or block proposal, once it has been read. */
export const levelsOf = ({ doc, terrain }: Pick<Store, 'doc' | 'terrain'>): { levels?: StreetGround } => {
  const levels = streetGround(terrain.result, doc.boundary, safeRules(() => gradingRules(doc.grading.standardIds)), roadClasses(defaultPresetIds(doc)));
  return levels ? { levels } : {};
};

/** The right-of-way width of a class of street here (m). */
const rowOf = (doc: Doc) => { const rules = loadCombined(defaultPresetIds(doc)); return (s: Pick<Street, 'roadClass' | 'width'>) => streetWidth(rules, s) ?? 0; };

/** Store the starred points, and lay the plan out again for them where there is one: the whole of a site Plot plans as a neighbourhood, or the blocks on the streets there are. */
function putPoints(get: () => Store, set: (s: Partial<Store>) => void, label: string, points: PlanPoint[], again: boolean, key = newId('k')) {
  get().run(label, { points }, `point:${key}`);
  const { doc } = get();
  if (!again || doc.boundary.length < 3 || !doc.streets.length) return;
  if (plansNeighbourhood(doc)) { get().setLayoutStyle(doc.principles.layout.style); return; }
  const rules = loadCombined(defaultPresetIds(doc)), brief = neighbourhoodBrief(doc, rules, () => newId('b')), r = blocksOnStreets({ ...doc, brief, ...levelsOf(get()) }, rules);
  get().run(label, { brief, planned: r.planned }, `point:${key}`);
  set({ message: r.notes.join('\n'), selection: {} });
}

/** What a street proposal reads of the project: a change to any of it while the streets are drawn makes the answer out of date. */
/** A map layer belongs to the place it was read at: it goes when the site is moved. What was drawn or read from the ground stays. */
const unmapped = (doc: Doc): Partial<Doc> => (doc.hazards.features.some((f) => f.by === 'map') ? { hazards: { ...doc.hazards, features: doc.hazards.features.filter((f) => f.by !== 'map') } } : {});
const READ_FOR_STREETS = ['boundary', 'streets', 'accessPoints', 'principles', 'lotMix', 'openSpace', 'brief', 'planned', 'points', 'centres', 'maxLotDepth', 'depthFixed', 'frames', 'edges', 'landEdges'] as const;

/** Draw streets, in the background on a large site. If the project changes meanwhile the request is made again; on another site it is dropped. */
function layStreets(get: () => Store, set: (s: Partial<Store>) => void, doc: Doc, preset: PatternPreset, parentId: string | undefined, again: () => void, done: (r: ReturnType<typeof curvedStreets>) => void, only?: Pt) {
  const asked = get().doc;
  const waiting = drawStreets({ ...doc, ...levelsOf(get()) }, preset, defaultPresetIds(doc), parentId, only, (r) => {
    const now = get().doc;
    set({ laying: false });
    if (now.boundary !== asked.boundary) { set({ message: 'The site changed while the streets were being drawn. Propose the streets again.' }); return; }
    if (READ_FOR_STREETS.some((k) => now[k] !== asked[k])) { again(); return; }
    done(r);
  }, (message) => set({ laying: false, message }));
  set(waiting ? { laying: true, message: 'Drawing the streets. A site this size takes up to a minute. You can keep working.' } : { laying: false });
}

export interface GenState {
  status: 'idle' | 'running' | 'done' | 'error';
  result?: ParkingResult;
  wallMs?: number;
  error?: string;
}

/** Results of the subdivision generators (not saved). */
export interface SubState {
  status: 'idle' | 'running' | 'done' | 'error';
  roads?: RoadResult;
  fabric?: FabricResult;
  /** 'resolving': a first layout is shown while the leftover search runs (SPEC Phase 14). */
  fabricStatus: 'idle' | 'running' | 'resolving' | 'done' | 'error';
  /** True from the moment an edit makes the lots out of date until the new ones arrive. */
  fabricStale?: boolean;
  /** True from the moment an edit makes the streets out of date until the new ones arrive: no lots are laid on the old ones. */
  roadsDue?: boolean;
  /** Lot outlines of blocks the running layout has finished, until its first layout arrives (SPEC Phase 14). */
  progress?: { polygon: Polygon; typology: string }[];
  error?: string;
  wallMs?: number;
  /** Where the finished plan on screen is kept (finished.ts), and the version of Plot that laid it out. */
  planKeys?: PlanKeys;
  laidOutBy?: string;
}

/** Existing-ground analysis for the Terrain view (not saved). */
export interface TerrainState { status: 'idle' | 'running' | 'done' | 'error'; result?: TerrainResult | null; error?: string }
/** The grading run (not saved). `stale` is true from an edit until the new run arrives. */
export interface GradeState { status: 'idle' | 'running' | 'done' | 'error'; run?: GradingRun; wallMs?: number; error?: string; stale: boolean }

export type LotColour = 'typology' | 'status';
/** What colours the lots: the person's choice, or Program until some lot needs flex or relief. */
export const resolveLotColour = (choice: LotColour | null, needsAttention: boolean): LotColour => choice ?? (needsAttention ? 'status' : 'typology');

/** A change to what is kept for lots, with the parcels nothing is kept for let go. */
const tidy = (doc: Doc, patch: Partial<Doc>): Partial<Doc> => ({ ...patch, parcels: usedParcels({ ...doc, ...patch }) });

interface Store {
  doc: Doc;
  /** The results the open plan was saved with, until the plan is changed. */
  savedPlan: PlanKeys | null;
  /** Goes up when the person asks for the plan to be worked out again. */
  recalcRev: number;
  recalculate: () => void;
  undoStack: Command[];
  redoStack: Command[];
  /** Points placed so far while drawing, or null when not drawing. */
  drawing: Pt[] | null;
  /** Live boundary while a node is being dragged (not yet in history). */
  live: Ring | null;
  selection: Selection;
  view: View;
  viewport: { w: number; h: number };
  gridOn: boolean;
  colourByCompliance: boolean;
  optionIndex: number;
  gen: GenState;
  message: string;
  /** Streets are being drawn in the background (a large site). */
  laying: boolean;
  sub: SubState;
  terrain: TerrainState;
  grade: GradeState;
  /** A topo file being read (or the last error), for the Site card. */
  groundFlow: { busy: boolean; error: string };
  /** Points placed so far for a new street, or null when not drawing one. */
  streetDraft: Pt[] | null;
  streetClass: string;
  /** Live streets while a node is being dragged (not yet in history). */
  liveStreets: Street[] | null;
  /** null: automatic (Program, or Compliance once any lot is flex or relief). */
  lotColour: LotColour | null;
  /** Curve mode: the next street segment is an arc through the clicked point. */
  streetCurve: boolean;
  /** The through point of an arc waiting for its end point. */
  streetVia: Pt | null;
  /** The street being drawn includes an arc, which is already smooth: it keeps corner radius 0. */
  streetHasArc: boolean;
  /** The Place station tool is waiting for a click on the canvas. */
  placingStation: boolean;
  /** Placing an access point on the site boundary (SPEC 4.4). */
  placingAccess: boolean;
  /** Placing blocks of the brief by clicking: the list item, or one block already placed. */
  placingBlock: { item: string } | { block: string } | { lid: string } | { star: BlockUse } | null;
  /** The corners of a block being drawn, and the outline of one being reshaped. */
  blockDraft: { use: BlockUse; points: Pt[]; phase?: true; hazard?: HazardKind; kept?: true } | null;
  /** Draw land to keep open, say why it is kept, and release it (SPEC 6.16). */
  startKept(): void;
  /** What runs beside one edge of kept land, the edge nearest the point: null leaves it to the street style (SPEC 6.17). */
  setLandEdge(at: Pt, use: LandEdgeUse | null): void;
  /** Take the plan a comparison of those choices measured. */
  takeEdgeTrial(parts: EdgeParts): void;
  setKept(id: string, patch: { standing?: Standing; why?: string }): void;
  removeKept(id: string): void;
  /** Draw the area of a natural hazard or heritage feature. */
  startHazard: (kind: HazardKind) => void;
  addHazards: (label: string, features: HazardFeature[]) => void;
  updateHazards: (ids: readonly string[], patch: Partial<Pick<HazardFeature, 'kind' | 'off'>> | null) => void;
  /** A distance in place of the municipality's; null goes back to it. */
  setHazardDistance: (kind: HazardKind, m: number | null) => void;
  readHazardBanks: () => void;
  liveBlock: { id: string; ring: Ring } | null;
  /** Lots as they would be while a corner or a line is dragged, and until the plan is drawn again with them. */
  liveLots: LivePiece[] | null;
  /** A lot edit waiting for a click on the plan: a line across the lot, or the piece beside it. */
  lotTool: LotTool | null;
  /** Custom rulesets, and a counter that changes when one in use changes (so generators rerun). */
  customs: CustomEntry[];
  rulesetRev: number;
  rulesetEditorOpen: boolean;
  exportSettings: ExportSettings;
  /** The open project's place in the list of projects; null until it is first put there. */
  projectId: string | null;
  scenarios: SavedScenario[];
  /** The version the plan on screen was last saved as or opened from. */
  fromVersion: string | null;
  goals: Goals;
  compareIds: string[];
  gis: GisFlow | null;
  placeMap: PlaceMap | null;

  /** The one way the project changes. A site outline that is not sound is refused with the reason, except where `opened`: a project kept earlier opens as it was, for the person to mend. True where the change was made. */
  run: (label: string, patch: Partial<Doc>, key?: string, opened?: boolean) => boolean;
  undo: () => void;
  redo: () => void;
  startDrawing: () => void;
  addDrawingPoint: (p: Pt) => void;
  closeDrawing: () => void;
  cancelDrawing: () => void;
  setLive: (r: Ring | null) => void;
  commitBoundary: (label: string, ring: Ring) => void;
  setEdgeValues: (i: number, length: number, bearing: number) => void;
  insertAt: (edge: number, p: Pt) => void;
  deleteSelectedNode: () => void;
  select: (s: Selection) => void;
  setView: (v: View) => void;
  setViewport: (w: number, h: number) => void;
  fit: () => void;
  setGridOn: (b: boolean) => void;
  setColourByCompliance: (b: boolean) => void;
  setOptionIndex: (i: number) => void;
  setGen: (g: GenState) => void;
  setMessage: (m: string) => void;
  loadBoundary: (ring: Ring, others?: { label: string; ring: Ring }[]) => void;
  reset: () => void;

  setMode: (m: EditorMode) => void;
  startStreet: () => void;
  addStreetPoint: (p: Pt) => void;
  finishStreet: () => void;
  cancelStreet: () => void;
  setStreetClass: (c: string) => void;
  setLiveStreets: (s: Street[] | null) => void;
  commitStreets: (label: string, streets: Street[]) => void;
  moveStreetNodeTo: (id: string, node: number, p: Pt) => void;
  deleteSelectedStreet: () => void;
  setLotColour: (c: LotColour | null) => void;
  /** Take the road generator's result: store it and keep the block nodes in step (no history entry). */
  applyRoads: (r: RoadResult, wallMs: number) => void;
  setSub: (p: Partial<SubState>) => void;
  setTerrain: (p: Partial<TerrainState>) => void;
  setGrade: (p: Partial<GradeState>) => void;
  /** Read a topo file (DXF, CSV or GeoTIFF) and keep it as the project's existing ground. */
  importTopo: (fileName: string, bytes: Uint8Array) => Promise<void>;
  /** Change the ground's own settings (datum, offset, units, shift, layer roles). */
  patchGround: (label: string, patch: Partial<Ground>, key?: string) => void;
  removeGround: () => void;
  patchGrading: (label: string, patch: Partial<GradingSettings>, key?: string) => void;
  /** Pin or unpin (z null) a lot's first-floor level. */
  setFfePin: (lotId: string, z: number | null) => void;
  /** A decision about a lot that has changed (parcels.ts): keep it for the lot as it is now, or remove it. */
  keepDecision: (key: string) => void;
  dropDecision: (key: string) => void;
  /** Take up a suggested change, or turn it down (suggestions.ts). Null forgets the answer. */
  /** Take up a block laid out another way, exactly as it was looked at: its results are the plan's, and nothing is laid out again (localRedesign.ts). */
  takeUp: (label: string, a: Accepted) => void;
  answerSuggestion: (s: Suggestion, said: 'taken' | 'refused' | null) => void;
  clearAnswer: (key: string) => void;
  /** Pin or unpin a spot elevation at a place. */
  setSpotPin: (x: number, y: number, z: number | null) => void;
  /** Pan and zoom so these points fill the part of the canvas the cards leave free. */
  frameTo: (points: Pt[]) => void;
  editZones: (label: string, fn: (root: ZoneNode) => ZoneNode, key?: string) => void;
  assignProgram: (id: string, kind: ProgramKind | null) => void;
  assignAllBlocks: (kind: ProgramKind | null) => void;
  assignZoneMode: (id: string, mode: ComplianceMode | undefined) => void;
  setZoneOverride: (id: string, ruleId: string, value: number | null) => void;
  setLotMix: (label: string, mix: LotMix, key?: string) => void;
  loadSampleSubdivision: () => void;
  /** The curvilinear sample: an irregular site with a collector, a crescent and courts, on the Toronto road standards. */
  loadSampleSuburb: () => void;
  setStreetCurve: (b: boolean) => void;
  /** Place a street point: a normal node, or (curve mode or Alt) the through point and then the end of an arc. */
  placeStreetPoint: (p: Pt, curve: boolean) => void;
  setMaxLotDepth: (d: number | null, fixed?: boolean) => void;
  setRelief: (label: string, relief: Doc['relief'], key?: string) => void;
  saveScenario: (name: string) => void;
  noteScenario: (id: string, note: string) => void;
  duplicateScenario: (id: string) => void;
  renameScenario: (id: string, name: string) => void;
  deleteScenario: (id: string) => void;
  loadScenario: (id: string) => void;
  /** Open a project file in place of the plan on screen, as one step that can be undone. Its scenarios join the list. */
  /** Open a project's text. With `as`, the one open now is already kept, so this one takes its place with its own versions, and there is no undo back into the other. */
  openProject: (text: string, as?: { id?: string; name?: string }) => boolean;
  startProject: () => void;
  setCompare: (ids: string[]) => void;
  setGoal: (measure: string, better: 'more' | 'less' | null) => void;
  /** Save a scenario for each aim, with the plan as it is beside them, and compare them (alternatives.ts). */
  makeAlternatives: (aims: readonly string[]) => void;
  setGeoref: (g: ProjectGeoref) => void;
  /** Start an import: read result in, with the file's own system if it names one. */
  gisStart: (fileName: string, source: GisSource, review?: SurveyReviewResult | null) => void;
  gisSetSourceCrs: (id: string) => void;
  gisSetTargetCrs: (id: string) => void;
  gisHover: (id: string | null) => void;
  gisUse: (candidateId: string) => void;
  gisCancel: () => void;
  /** Keep a survey review in the project as it is (a local sketch import, or a PDF review). */
  setSurvey: (survey: SurveyReviewState | null) => void;
  /** Keep a PDF review: a checklist, no geometry. */
  setPdfReview: (fileName: string, r: PdfReviewResult) => void;
  setConstraintStatus: (id: string, status: ConstraintStatus, reason?: string) => void;
  setSurveyIgnoreAll: (on: boolean) => void;
  setChecklistItem: (id: string, to: PdfItemState) => void;
  startPlace: (crs: string, lon: number, lat: number) => void;
  placeMove: (dLocal: Pt) => void;
  placeRotate: (deg: number) => void;
  placeDone: () => void;
  placeCancel: () => void;
  /** Replace the custom rulesets: register, save, and rerun the generators if the active rulesets changed. */
  setCustoms: (list: CustomEntry[]) => void;
  setRulesetEditor: (open: boolean) => void;
  setExportSettings: (patch: Partial<Omit<ExportSettings, 'title'>> & { title?: Partial<ExportSettings['title']> }) => void;
  setPrinciples: (label: string, principles: Principles, key?: string) => void;
  applyPatternPreset: (id: string) => void;
  applyHouseStylePreset: (id: string) => void;
  /** Propose a street grid from the principles' spacing and angle; 'replace' swaps the streets, 'add' keeps them. */
  proposeStreetGrid: (how: 'replace' | 'add', roadClass: string) => void;
  /** Set the street layout style (SPEC 6.1) and, with a site, propose that style's streets in the same step. */
  /** Lay the streets out in a style, and on sloping ground by how closely they follow the land. */
  setLayoutStyle: (style: Principles['layout']['style'], slope?: Principles['layout']['slope'], lead?: Principles['layout']['lead']) => void;
  /** Keep the steep land of the site read as open space (SPEC Phase 16). */
  keepSteepLand: () => void;
  /** Ask for a pond where water leaves the site. */
  addPondAt: (at: Pt) => void;
  /** Propose curved streets for a pattern preset ('curvilinear' or 'crescent'). */
  proposeCurvedStreets: (presetId: string, how: 'replace' | 'add') => void;
  /** Change the corner radius or cul-de-sac end of a street. */
  /** The person's own name for a street; blank goes back to its letter. */
  nameStreet: (id: string, name: string) => void;
  setStreetProps: (id: string, patch: { corner?: number; culDeSac?: boolean }) => void;
  /** A right-of-way width for one street, or null for its class's. The street is then one the person decided. */
  setStreetWidth: (id: string, width: number | null, from?: string) => void;
  /** Who may pass at places on a street (SPEC 6.15). The street is then kept, as with a width. */
  setClosures: (id: string, closures: readonly Closure[]) => void;
  startPlacingStation: () => void;
  placeStation: (p: Pt | null) => void;
  /** Access points (SPEC 4.4): place one on the boundary, change, remove, or use a suggestion. */
  startPlacingAccess: () => void;
  /** What the road authority has said about an access point, or null for nothing yet, and where. */
  setApproval: (id: string, approval: Approval | null, from?: string) => void;
  placeAccess: (p: Pt | null, outside?: ExternalClass) => void;
  /** Keep what was read round the site, and mark the sides it shows houses beside. */
  setSurroundings: (s: Surroundings | null) => void;
  /** The block brief (SPEC 24 step 5): the blocks the person needs, and where they go. */
  addBrief: (use: BlockUse) => void;
  /** Record the drainage study that supports a pond where it stands, and hold it there; blank takes the record off. */
  setPondStudy: (id: string, by: string) => void;
  updateBrief: (id: string, patch: Partial<Omit<BriefItem, 'id'>>) => void;
  removeBrief: (id: string) => void;
  setNearbyHomes: (n: number) => void;
  /** Say whether existing houses stand beside a side of the site. */
  /** What homes do along one side of the site, counted corner to corner (siteEdges.ts). */
  setEdge: (side: number, use: EdgeUse) => void;
  setBesideHouses: (side: number, on: boolean) => void;
  setCentres: (patch: Partial<Doc['centres']>) => void;
  /** Put the centre somewhere and draw the streets, blocks and lots again round it; null gives it back to Plot. */
  /** Let Plot place the centre again. */
  freeCentre: () => void;
  /** Starred points: about where the person wants a use to go. */
  addPoint: (use: BlockUse, at: Pt) => void;
  updatePoint: (id: string, patch: Partial<Omit<PlanPoint, 'id'>>) => void;
  removePoint: (id: string) => void;
  startBlock: (use: BlockUse) => void;
  /** Phase areas: drawn like a block, listed in building order. */
  startPhase: () => void;
  updatePhase: (id: string, patch: { name?: string }) => void;
  movePhase: (id: string, by: -1 | 1) => void;
  removePhase: (id: string) => void;
  addBlockPoint: (p: Pt) => void;
  finishBlock: () => void;
  cancelBlock: () => void;
  setLiveBlock: (b: { id: string; ring: Ring } | null) => void;
  /** Show an edit without making it; the reason where it cannot be drawn. */
  tryLotEdit: (e: LotEdit) => string | null;
  editLot: (e: LotEdit) => void;
  clearLiveLots: () => void;
  startLotTool: (t: LotTool | null) => void;
  lotToolAt: (p: Pt) => void;
  acceptLot: (id: string, yes: boolean) => void;
  reshapeBlock: (id: string, ring: Ring) => void;
  /** Say how settled something on the plan is, or why. */
  decide: (kind: DecisionKind, id: string, patch: { state?: Decision; why?: string }) => void;
  /** What is fixed about a fixed block: its exact outline (null), or only the things listed, and what it stays beside. */
  /** What the person wants round a block (principles/programme.ts). It moves nothing until the streets are drawn again. */
  wantRound: (id: string, wants: readonly RoundWant[], all?: boolean) => void;
  holdBlock: (id: string, what: { hold?: readonly Hold[] | null; beside?: string | null; /** It is meant to fill its street block. */ whole?: boolean }) => void;
  /** Take up the change of shape Plot suggests for a fixed block, or drop it. */
  answerOffer: (id: string, accept: boolean) => void;
  /** Keep blocks Plot added to the list: they are the person's from then on. */
  adoptBrief: (id: string) => void;
  /** Draw the streets again in the one area between kept streets that a point is in. */
  redoArea: (at: Pt) => void;
  setNearbyShops: (m2: number | null) => void;
  /** Shares behind shops by kind, in percent; null goes back to the studies'. */
  setShopRates: (patch: Partial<Pick<Doc, 'shopShare' | 'shopTrade'>>) => void;
  setTurning: (patch: Partial<TurnSettings>) => void;
  /** Fit the brief's blocks on the streets as they are, every one or one item's. */
  placeBrief: () => void;
  setPlannedUse: (id: string, use: BlockUse) => void;
  /** The parking of one placed block; null gives it back to Plot. */
  setPlannedParking: (id: string, patch: ParkingEdit | null) => void;
  setPlannedBuilding: (id: string, patch: BuildingEdit) => void;
  /** The amenity rates of one block given to every block with homes. */
  setAmenityEverywhere: (id: string) => void;
  /** A block's own building or lot mix; null goes back to the block's use, or to its share of the site's mix. */
  setBlockMix: (id: string, mix: BlockMix | null) => void;
  /** Makes a lot a park block, which counts as parkland conveyed. */
  parkFromLot: (id: string) => void;
  /** Leftover land Plot suggests as a small park becomes one, on the block list. */
  parkFromPiece: (index: number) => void;
  startPlacingBlock: (what: { item: string } | { block: string } | { lid: string } | { star: BlockUse }) => void;
  /** Low impact development the person puts on the plan (SPEC 19.7). */
  addLid: (f: Omit<LidItem, 'id'>) => void;
  updateLid: (id: string, patch: Partial<LidItem>) => void;
  removeLid: (id: string) => void;
  placeBlockAt: (p: Pt) => void;
  /** Add one block of a use to the list and place it near a point. */
  addBlockAt: (use: BlockUse, p: Pt) => void;
  updateAccessPoint: (id: string, patch: Partial<Omit<SiteAccess, 'id'>>) => void;
  removeAccessPoint: (id: string) => void;
  /** Set a lot line's role (SPEC 4.5); null or the auto role clears the override. */
  setLotLineRole: (lot: string, at: Pt, role: LotLineRole | null) => void;
  /** Survey treatments (SPEC 21.12). */
  setConstraintType: (id: string, type: ConstraintType) => void;
  setConstraintTreatment: (id: string, treatment: Treatment) => void;
  setConstraintReleased: (id: string, ref: string) => void;
}

const COALESCE_MS = 800;

function applyPatch(doc: Doc, patch: Partial<Doc>): Doc {
  return { ...doc, ...patch };
}

function pick(doc: Doc, keys: (keyof Doc)[]): Partial<Doc> {
  const out: Partial<Doc> = {};
  for (const k of keys) (out as Record<string, unknown>)[k] = doc[k];
  return out;
}

export interface Insets { left: number; top: number; right: number; bottom: number }

/** The part of the canvas the floating cards do not cover: where the site should sit. */
export const fitInsets = (w: number, h: number): Insets =>
  w >= 700 ? { left: 372, top: 64, right: 16, bottom: 80 } : { left: 48, top: 166, right: 48, bottom: Math.round(h * 0.54) };

const NO_INSETS: Insets = { left: 0, top: 0, right: 0, bottom: 0 };
const FIT_PAD = 48;

export function boundsFit(ring: Ring, w: number, h: number, inset: Insets = NO_INSETS): View {
  const availW = w - inset.left - inset.right, availH = h - inset.top - inset.bottom;
  const cx = inset.left + availW / 2, cy = inset.top + availH / 2;
  if (ring.length === 0 || availW <= 0 || availH <= 0) return { ox: cx, oy: cy, scale: DEFAULTS.startScale };
  const xs = ring.map((p) => p.x), ys = ring.map((p) => p.y);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  const pad = availW < 500 ? 16 : FIT_PAD; // a bottom sheet leaves little room: use less padding
  const sc = Math.max(DEFAULTS.minScale, Math.min(DEFAULTS.maxScale, Math.min((availW - 2 * pad) / Math.max(maxX - minX, 1), (availH - 2 * pad) / Math.max(maxY - minY, 1))));
  return { scale: sc, ox: cx - ((minX + maxX) / 2) * sc, oy: cy + ((minY + maxY) / 2) * sc };
}

const centroidOf = (ring: readonly Pt[]): Pt => ({ x: ring.reduce((a, p) => a + p.x, 0) / ring.length, y: ring.reduce((a, p) => a + p.y, 0) / ring.length });

/** Re-run the reprojection of an imported survey for the chosen systems. Never throws: a problem goes in `error`. */
function gisCompute(f: GisFlow): GisFlow {
  try {
    const result = reprojectSource(f.source, { sourceCrs: f.sourceCrs || undefined, targetCrs: f.targetCrs || undefined });
    if (result.needsCrs) return { ...f, result, preview: null, error: '' };
    const targetCrs = f.targetCrs || result.targetCrs || suggestTargetCrs(f.source, result.sourceCrs!);
    return { ...f, result, sourceCrs: result.sourceCrs ?? f.sourceCrs, targetCrs, preview: previewFromImport(result.layers, result.candidates), error: '' };
  } catch (e) {
    return { ...f, result: null, preview: null, error: e instanceof Error ? e.message : String(e) };
  }
}

export const useStore = create<Store>((set, get) => ({
  doc: loadSaved(),
  savedPlan: loadSavedPlan(),
  recalcRev: 0,
  recalculate: () => set((s) => ({ savedPlan: null, recalcRev: s.recalcRev + 1 })),
  undoStack: [],
  redoStack: [],
  drawing: null,
  live: null,
  selection: {},
  view: { ox: 400, oy: 400, scale: DEFAULTS.startScale },
  viewport: { w: 0, h: 0 },
  gridOn: false,
  colourByCompliance: true,
  optionIndex: 0,
  gen: { status: 'idle' },
  message: '',
  laying: false,
  sub: { status: 'idle', fabricStatus: 'idle' },
  terrain: { status: 'idle' },
  grade: { status: 'idle', stale: false },
  groundFlow: { busy: false, error: '' },
  streetDraft: null,
  streetClass: 'local',
  liveStreets: null,
  lotColour: null,
  streetCurve: false,
  streetVia: null,
  streetHasArc: false,
  placingStation: false,
  placingAccess: false,
  placingBlock: null,
  blockDraft: null,
  liveBlock: null,
  liveLots: null,
  lotTool: null,
  customs: loadCustoms(),
  rulesetRev: 0,
  rulesetEditorOpen: false,
  exportSettings: loadExportSettings(),
  projectId: loadSavedId(),
  fromVersion: null,
  scenarios: loadScenarios(),
  goals: loadGoals(),
  compareIds: [],
  gis: null,
  placeMap: null,

  run: (label, asked, key = label, opened = false) => {
    const { doc, undoStack } = get(), refused = opened || !asked.boundary?.length || asked.boundary === doc.boundary ? null : outlineProblem(asked.boundary);
    // One that crossed itself already may be mended a corner at a time.
    if (refused && !(refused.kind === 'crossed' && doc.boundary.length && outlineProblem(doc.boundary)?.kind === 'crossed')) { useUi.getState().showToast(refused.text); return false; }
    const given: Partial<Doc> = asked.streets ? { ...asked, streets: renumbered(asked.streets, doc.streets) } : asked;
    // Land the natural hazards keep clear follows the site, the features and the municipality.
    const next = { ...doc, ...given }, follows = (next.hazards.features.length || doc.openSpace.some((o) => o.hazard)) && ((['boundary', 'hazards', 'zoningId'] as const).some((k) => k in given && given[k] !== doc[k]) || (!!given.principles && given.principles.planting !== doc.principles.planting));
    // A site with no streets yet takes its own frame from its outline (SPEC 26.15). Once there are streets the frame stays, so moving a corner does not lay out land that corner is nowhere near.
    const framed = given.boundary && !('frame' in given) && !next.streets.length ? { frame: siteFrame(given.boundary) ?? undefined } : {};
    const patch: Partial<Doc> = { ...framed, ...given, ...(follows ? { openSpace: withHazardLand(next, () => newId('o')) } : {}) };
    const keys = Object.keys(patch) as (keyof Doc)[];
    const before = pick(doc, keys);
    const now = Date.now();
    const last = undoStack[undoStack.length - 1];
    let stack: Command[];
    if (last && last.key === key && now - last.at < COALESCE_MS) {
      stack = [...undoStack.slice(0, -1), { ...last, at: now, after: { ...last.after, ...patch } }];
    } else {
      stack = [...undoStack, { label, key, at: now, before, after: patch }];
    }
    set({ doc: applyPatch(doc, patch), undoStack: stack, redoStack: [], savedPlan: null });
    return true;
  },

  undo: () => {
    const { undoStack, redoStack, doc } = get();
    const c = undoStack[undoStack.length - 1];
    if (!c) return;
    set({ savedPlan: null, doc: applyPatch(doc, c.before), undoStack: undoStack.slice(0, -1), redoStack: [...redoStack, c], selection: {}, live: null, liveStreets: null, liveLots: null, lotTool: null });
  },

  redo: () => {
    const { undoStack, redoStack, doc } = get();
    const c = redoStack[redoStack.length - 1];
    if (!c) return;
    set({ doc: applyPatch(doc, c.after), redoStack: redoStack.slice(0, -1), undoStack: [...undoStack, { ...c, at: 0 }], selection: {}, live: null, liveStreets: null });
  },

  startDrawing: () => set({ drawing: [], selection: {}, live: null }),
  addDrawingPoint: (p) => set((s) => ({ drawing: [...(s.drawing ?? []), p] })),
  closeDrawing: () => {
    const { drawing, run, fit } = get();
    if (!drawing || drawing.length < 3) return;
    // The points drawn stay, so the last can be taken back.
    const wrong = outlineProblem(drawing); if (wrong) { useUi.getState().showToast(wrong.text); return; }
    set({ drawing: null });
    run('Draw boundary', { boundary: drawing }, `draw:${Date.now()}`);
    fit();
  },
  cancelDrawing: () => set({ drawing: null }),

  setLive: (r) => set({ live: r }),
  commitBoundary: (label, ring) => {
    set({ live: null });
    get().run(label, { boundary: ring }, `${label}:${Date.now()}`);
  },
  setEdgeValues: (i, length, bearing) => {
    const { doc } = get();
    if (!(length > 0) || !Number.isFinite(bearing)) return;
    get().run('Edit edge', { boundary: setEdge(doc.boundary, i, length, ((bearing % 360) + 360) % 360) }, `edge:${i}`);
  },
  insertAt: (edge, p) => {
    get().run('Insert node', { boundary: insertNode(get().doc.boundary, edge, p) }, `ins:${Date.now()}`);
    set({ selection: { node: edge + 1 } });
  },
  deleteSelectedNode: () => {
    const { selection, doc } = get();
    if (selection.street) { get().deleteSelectedStreet(); return; }
    if (selection.node === undefined) return;
    if (doc.boundary.length <= 3) {
      set({ message: 'A boundary needs at least three nodes.' });
      return;
    }
    get().run('Delete node', { boundary: removeNode(doc.boundary, selection.node) }, `del:${Date.now()}`);
    set({ selection: {} });
  },

  select: (s) => set({ selection: s }),
  setView: (v) => set({ view: v }),
  setViewport: (w, h) => {
    const prev = get().viewport;
    set({ viewport: { w, h } });
    if (prev.w === 0 && w > 0) get().fit();
  },
  fit: () => {
    const { doc, viewport } = get();
    set({ view: boundsFit(doc.boundary, viewport.w, viewport.h, fitInsets(viewport.w, viewport.h)) });
  },
  setGridOn: (b) => set({ gridOn: b }),
  setColourByCompliance: (b) => set({ colourByCompliance: b }),
  setOptionIndex: (i) => set({ optionIndex: i }),
  setGen: (g) => set({ gen: g }),
  setMessage: (m) => set({ message: m }),

  loadBoundary: (ring, others = []) => {
    set({ drawing: null, selection: {}, live: null });
    get().run('Load site', { boundary: ring, others, georef: localGeoref(), reference: [], survey: null, besideHouses: [], edges: [], landEdges: [], surroundings: null, hazards: { features: [], distances: {} } }, `load:${Date.now()}`);
    get().fit();
  },
  reset: () => {
    set({ doc: freshDoc(), undoStack: [], redoStack: [], drawing: null, live: null, selection: {}, gen: { status: 'idle' }, sub: { status: 'idle', fabricStatus: 'idle' }, terrain: { status: 'idle' }, grade: { status: 'idle', stale: false }, streetDraft: null, liveStreets: null });
    get().fit();
  },

  setMode: (m) => {
    const { doc } = get();
    if (doc.mode === m) return;
    // A view choice, not an edit: it is saved but has no undo step.
    set({
      streetVia: null,
      doc: { ...doc, mode: m, zones: { ...doc.zones, geometry: siteGeometry(doc.boundary), program: { kind: programForMode(m) } } },
      selection: {}, drawing: null, streetDraft: null, liveStreets: null,
    });
  },

  startStreet: () => set({ streetDraft: [], blockDraft: null, streetVia: null, streetHasArc: false, drawing: null, selection: {}, liveStreets: null }),
  addStreetPoint: (p) => set((s) => ({ streetDraft: [...(s.streetDraft ?? []), p] })),
  finishStreet: () => {
    const { streetDraft, doc, streetClass } = get();
    if (!streetDraft) return;
    set({ streetVia: null });
    // A double click can leave two points in the same place.
    const pts = streetDraft.filter((p, i) => i === 0 || Math.hypot(p.x - streetDraft[i - 1]!.x, p.y - streetDraft[i - 1]!.y) > 1e-6);
    set({ streetDraft: null });
    if (pts.length < 2) return;
    const r = addStreet(doc.streets, pts, streetClass);
    const withArc = get().streetHasArc;
    get().run('Add street', { streets: withArc ? r.streets.map((x) => (x.id === r.id ? { ...x, corner: 0 } : x)) : r.streets }, `street:${r.id}`);
    set({ selection: { street: r.id } });
  },
  cancelStreet: () => set({ streetDraft: null, streetVia: null }),
  setStreetClass: (c) => {
    set({ streetClass: c });
    const { selection, doc } = get();
    if (selection.street) get().run('Street class', { streets: replaceStreet(doc.streets, selection.street, (x) => heldAfterEdit({ ...x, roadClass: c })) }, `class:${selection.street}`);
  },
  setLiveStreets: (s) => set({ liveStreets: s }),
  commitStreets: (label, streets) => {
    set({ liveStreets: null });
    get().run(label, { streets }, `${label}:${Date.now()}`);
  },
  moveStreetNodeTo: (id, node, p) => {
    get().commitStreets('Move street node', moveStreetNode(get().doc.streets, id, node, p));
  },
  deleteSelectedStreet: () => {
    const { selection, doc } = get();
    if (!selection.street) return;
    const street = doc.streets.find((x) => x.id === selection.street);
    if (!street) return;
    if (selection.streetNode !== undefined && street.points.length > 2) {
      get().run('Delete street node', { streets: removeStreetNode(doc.streets, street.id, selection.streetNode) }, `delnode:${Date.now()}`);
      set({ selection: { street: street.id } });
    } else {
      get().run('Delete street', { streets: removeStreet(doc.streets, street.id) }, `delstreet:${Date.now()}`);
      set({ selection: {} });
    }
  },
  setLotColour: (c) => set({ lotColour: c }),
  setStreetCurve: (b) => set({ streetCurve: b, streetVia: null }),
  placeStreetPoint: (p, curve) => {
    const { streetDraft, streetVia } = get();
    if (!streetDraft) return;
    const last = streetDraft[streetDraft.length - 1];
    if (!last || !(curve || get().streetCurve || streetVia)) { set({ streetDraft: [...streetDraft, p] }); return; }
    if (!streetVia) { set({ streetVia: p }); return; }
    const arc = arcThrough(last, streetVia, p, DEFAULTS.arcSpacing);
    set({ streetDraft: [...streetDraft, ...arc.slice(1)], streetVia: null, streetHasArc: true });
  },
  setMaxLotDepth: (d, fixed = d !== null) => get().run('Lot depth limit', { maxLotDepth: d, depthFixed: fixed }, 'maxdepth'),
  setRelief: (label, relief, key = label) => get().run(label, { relief }, key),
  saveScenario: (name) => {
    const { doc, sub, fromVersion, exportSettings } = get(), list = addScenario(get().scenarios, name, doc);
    Object.assign(list.at(-1)!, { exports: structuredClone(exportSettings), ...(fromVersion && get().scenarios.some((s) => s.id === fromVersion) ? { from: fromVersion } : {}) });
    // The plan on screen is finished: its figures are kept, so comparing it does not lay it out again.
    if (doc.mode === 'subdivision' && sub.roads && sub.fabric && sub.status === 'done' && sub.fabricStatus === 'done' && !sub.fabricStale) { try { Object.assign(list.at(-1)!, { measures: measuresOf(doc, sub.roads, sub.fabric), plan: sub.planKeys, by: sub.laidOutBy }); void store(Object.values(sub.planKeys ?? {})); } catch { /* Worked out when it is compared. */ } }
    if (!persistScenarios(list)) useUi.getState().showToast('This browser has no room left to keep this version. Save the project file to keep it.');
    set({ scenarios: list, fromVersion: list.at(-1)!.id });
  },
  noteScenario: (id, note) => { const list = get().scenarios.map((s) => (s.id === id ? { ...s, note: note.trim() } : s)); persistScenarios(list); set({ scenarios: list }); },
  duplicateScenario: (id) => { const list = duplicateScenario(get().scenarios, id); persistScenarios(list); set({ scenarios: list }); },
  renameScenario: (id, name) => { const list = renameScenario(get().scenarios, id, name); persistScenarios(list); set({ scenarios: list }); },
  deleteScenario: (id) => {
    const list = deleteScenario(get().scenarios, id);
    persistScenarios(list);
    set({ scenarios: list, compareIds: get().compareIds.filter((x) => x !== id) });
  },
  startProject: () => {
    persistScenarios([]); persistGoals({}); set({ scenarios: [], goals: {}, compareIds: [], projectId: null, savedPlan: null, fromVersion: null });
    get().setExportSettings({ title: { project: '' } }); get().reset();
  },
  openProject: (text, as) => {
    let f: ProjectFile;
    try { f = readProject(text); } catch (e) { useUi.getState().showToast(e instanceof Error ? e.message : 'This file could not be read.'); return false; }
    const { customs } = get(), scenarios = as ? [] : get().scenarios, clash = f.rulesets.filter((r) => customs.some((c) => c.id === r.id && JSON.stringify(c.ruleset) !== JSON.stringify(r.ruleset))), fresh = f.rulesets.filter((r) => !customs.some((c) => c.id === r.id));
    if (fresh.length) get().setCustoms([...customs, ...fresh]);
    // Read again now that its own rulesets are loaded, so a choice of one is kept.
    if (fresh.length) f = readProject(text);
    const list = [...scenarios, ...f.scenarios.filter((s) => !scenarios.some((x) => x.id === s.id))];
    persistScenarios(list);
    if (as || Object.keys(f.goals).length) { persistGoals(f.goals); set({ goals: f.goals }); }
    if (f.sheets) get().setExportSettings(f.sheets);
    if (as?.name) get().setExportSettings({ title: { project: as.name } });
    set({ scenarios: list, message: '', drawing: null, streetDraft: null, blockDraft: null, streetVia: null, placingStation: false, placingAccess: false, placingBlock: null, selection: {}, live: null, liveStreets: null });
    for (const r of f.results) keep(r);
    void store(f.results.map((r) => r.key));
    get().run('Open project', f.doc, `open:${newId('k')}`, true);
    set({ savedPlan: f.plan, fromVersion: null, ...(as ? { undoStack: [], redoStack: [], projectId: as.id ?? null, compareIds: [] } : {}) });
    get().fit();
    useUi.getState().showToast(['Project opened.', ...f.notes, ...(clash.length ? ['Your own version of a ruleset was kept in place of the one in the file.'] : [])].join(' '));
    return true;
  },
  loadScenario: (id) => {
    const sc = get().scenarios.find((x) => x.id === id);
    if (!sc) return;
    set({ drawing: null, streetDraft: null, blockDraft: null, streetVia: null, placingStation: false, placingAccess: false, placingBlock: null, selection: {}, live: null, liveStreets: null });
    get().run(`Load version ${sc.name}`, structuredClone(migrateDoc(sc.snapshot)), `scenario:${Date.now()}`, true);
    set({ savedPlan: sc.plan ?? null, fromVersion: sc.id });
    get().fit();
    // A version is shown as it was saved. Where its finished layout is not here any more, that is said: it is not passed off as the same plan.
    if (sc.snapshot.mode === 'subdivision') void versionPlan(sc).then((p) => { if (!p) useUi.getState().showToast('The finished layout of this version is not in this browser, so it is laid out again and can differ. A project file saved with it holds it.'); });
  },
  setCompare: (ids) => set({ compareIds: ids }),
  setGoal: (measure, better) => { const { [measure]: _, ...rest } = get().goals, goals = better ? { ...rest, [measure]: better } : rest; persistGoals(goals); set({ goals }); },
  makeAlternatives: (aims) => {
    const { doc } = get(), made = aims.flatMap((a) => { const r = alternative(doc, a); return 'doc' in r ? [r] : []; });
    if (!made.length) return;
    const asIs = get().scenarios.find((s) => !s.aim && JSON.stringify(s.snapshot) === JSON.stringify(doc)), from = get().scenarios.length;
    if (!asIs) get().saveScenario('The plan as it is');
    let list = get().scenarios; const first = asIs ?? list[from]!, before = list.length;
    for (const m of made) { list = addScenario(list, m.aim.name, m.doc); Object.assign(list.at(-1)!, { aim: m.aim.id, changes: m.changes }); }
    persistScenarios(list); set({ scenarios: list, compareIds: [first.id, ...list.slice(before).map((s) => s.id)] });
  },
  // What was read round the site belongs to where it was: a site moved on the map loses it and can read it again.
  setGeoref: (g) => get().run('Coordinate system', { georef: g, surroundings: null, ...unmapped(get().doc) }, 'georef'),

  gisStart: (fileName, source, review = null) => {
    const flow = gisCompute({ fileName, source, sourceCrs: '', targetCrs: '', result: null, preview: null, error: '', hover: null, review });
    set({ gis: flow });
    if (flow.preview) get().frameTo(flow.preview.candidates[0]?.polygon.outer ?? flow.preview.reference.flatMap((l) => l.polygons.flatMap((p) => p.outer)));
  },
  gisSetSourceCrs: (id) => {
    const f = get().gis;
    if (!f) return;
    const next = gisCompute({ ...f, sourceCrs: id });
    set({ gis: next });
    if (next.preview) get().frameTo(next.preview.candidates[0]?.polygon.outer ?? next.preview.reference.flatMap((l) => l.polygons.flatMap((p) => p.outer)));
  },
  gisSetTargetCrs: (id) => { const f = get().gis; if (f) set({ gis: gisCompute({ ...f, targetCrs: id }) }); },
  gisHover: (id) => { const f = get().gis; if (f) set({ gis: { ...f, hover: id } }); },
  gisCancel: () => set({ gis: null }),
  setSurvey: (survey) => { get().run('Survey review', { survey }, `survey:${newId('k')}`); useUi.getState().setSurveyShow(survey !== null && survey.constraints.length > 0); },
  setPdfReview: (fileName, r) => {
    const survey = newSurveyState(fileName, 'pdf', [], r.items, r.status === 'no-text' || r.items.length === 0 ? r.message : undefined);
    get().run('Survey review', { survey }, `survey:${newId('k')}`);
  },
  setConstraintStatus: (id, status, reason) => { const s = get().doc.survey; if (s) get().run('Constraint status', { survey: setChoice(s, id, status, reason) }, `survey-status:${id}`); },
  setSurveyIgnoreAll: (on) => { const s = get().doc.survey; if (s) get().run(on ? 'Ignore survey constraints' : 'Respect survey constraints', { survey: setIgnoreAll(s, on) }, 'survey-ignore-all'); },
  setChecklistItem: (id, to) => { const s = get().doc.survey; if (s) get().run('Survey checklist', { survey: setChecklistState(s, id, to) }, `survey-check:${id}`); },
  gisUse: (candidateId) => {
    const f = get().gis;
    const cand = f?.result?.candidates.find((c) => c.feature.id === candidateId);
    if (!f || !f.result || !cand) return;
    const origin = surveyOrigin(cand.polygon);
    const boundary = shiftPolygon(cand.polygon, origin).outer;
    const wrong = outlineProblem(boundary, 'This outline'); if (wrong) { useUi.getState().showToast(wrong.text); return; }
    const ref = referenceFromImport(f.result.layers, origin, candidateId);
    const others = f.result.candidates.filter((c) => c !== cand).slice(0, 8).map((c) => ({ label: `${c.feature.layer} polygon`, ring: shiftPolygon(c.polygon, origin).outer }));
    set({ drawing: null, streetDraft: null, selection: {}, live: null, liveStreets: null, gis: null });
    const doc = get().doc;
    const from = f.result.sourceCrs, to = f.result.targetCrs;
    const survey = f.review && f.review.constraints.length
      ? newSurveyState(f.fileName, 'dxf', transformConstraints(f.review.constraints, (p) => {
        const q = from && from !== to ? transformPoint(from, to, p) : p;
        return { x: q.x - origin.x, y: q.y - origin.y };
      }))
      : null;
    get().run('Import survey', {
      boundary, others, streets: [], zones: makeRoot(boundary, doc.mode),
      georef: georefFromOrigin(f.result.targetCrs, origin), reference: ref.layers, survey, siteGiven: cand.feature.attributes,
    }, `survey:${newId('k')}`);
    useUi.getState().setSurveyShow(survey !== null);
    get().fit();
    if (ref.dropped) set({ message: `${ref.dropped} survey features were left out of the reference layer to keep the project light.` });
  },

  startPlace: (crs, lon, lat) => {
    const { doc } = get();
    const pivot = doc.boundary.length >= 3 ? centroidOf(doc.boundary) : { x: 0, y: 0 };
    set({ placeMap: { georef: placeAtLonLat(crs, { x: lon, y: lat }, pivot), pivot, rotationDeg: 0 } });
    useUi.getState().setBasemap({ on: true });
  },
  placeMove: (d) => { const p = get().placeMap; if (p) set({ placeMap: { ...p, georef: moveGeoref(p.georef, d) } }); },
  placeRotate: (deg) => { const p = get().placeMap; if (p) set({ placeMap: { ...p, rotationDeg: deg, georef: rotateGeorefAbout(p.georef, p.pivot, (deg * Math.PI) / 180) } }); },
  placeDone: () => { const p = get().placeMap; if (p) { get().run('Place on map', { georef: p.georef, surroundings: null, ...unmapped(get().doc) }, `place:${newId('k')}`); set({ placeMap: null }); } },
  placeCancel: () => set({ placeMap: null }),
  setCustoms: (list) => {
    const before = get().customs.map((e) => `${e.id}@${e.rev}`).join('|');
    persistCustoms(list);
    setCustomEntries(list);
    const changed = list.map((e) => `${e.id}@${e.rev}`).join('|') !== before;
    set((s) => ({ customs: list, rulesetRev: changed ? s.rulesetRev + 1 : s.rulesetRev }));
  },
  setRulesetEditor: (open) => set({ rulesetEditorOpen: open }),
  setExportSettings: (patch) => {
    const cur = get().exportSettings;
    const next: ExportSettings = { ...cur, ...patch, title: { ...cur.title, ...patch.title } };
    persistExportSettings(next);
    set({ exportSettings: next });
  },
  setPrinciples: (label, principles, key = label) => get().run(label, { principles }, key),
  applyPatternPreset: (id) => {
    const preset = findPattern(id);
    if (!preset) return;
    const { doc } = get();
    get().run(`Apply pattern ${preset.label}`, applyPattern(doc, preset), `pattern:${newId('k')}`);
  },
  applyHouseStylePreset: (id) => {
    const style = HOUSE_STYLES.find((s) => s.id === id);
    if (style) get().run(`House style ${style.label}`, applyHouseStyle(get().doc, style), `house-style:${newId('k')}`);
  },
  proposeStreetGrid: (how, roadClass) => {
    const { doc } = get(), wrong = doc.boundary.length ? outlineProblem(doc.boundary) : null;
    if (wrong) { set({ message: wrong.text }); return; }
    const fresh = gridStreets(doc.boundary, doc.principles.grid, roadClass);
    if (!fresh.length) { set({ message: 'No grid fits this site at that spacing.' }); return; }
    set({ message: '', selection: {}, streetDraft: null, liveStreets: null });
    get().run(how === 'replace' ? 'Propose street grid' : 'Add street grid', { streets: [...(how === 'replace' ? doc.streets.filter((s) => s.keep || s.mark) : doc.streets), ...fresh] }, `grid:${newId('k')}`);
  },
  keepSteepLand: () => {
    const { doc, terrain } = get(), read = siteRead(terrain.result, doc.boundary);
    if (!read?.steep.length) return;
    const taken = doc.openSpace.map((o) => polygon([...o.ring]));
    const land = difference(intersection(read.steep, [polygon([...doc.boundary])]), taken).filter((p) => polygonArea(p) >= terrainDefault('steepArea.min'));
    if (!land.length) return;
    get().run('Keep steep land open', { openSpace: [...doc.openSpace, ...land.map((p) => { const cell = terrain.result!.grid.cell; return polygon(simplify(p.outer, cell), p.holes.map((h) => simplify(h, cell)).filter((h) => h.length > 2)); }).flatMap(withoutHoles).map((p) => ({ id: newId('o'), ring: p.outer, use: 'conservation' as const, source: 'user' as const, standing: 'chosen' as const, why: 'Steep ground' }))] }, `steep:${newId('k')}`);
  },
  addPondAt: (at) => get().run('Add pond', { brief: [...get().doc.brief, { id: newId('b'), use: 'stormwater', count: 1, area: null, at }] }, `brief-add:${newId('k')}`),
  freeCentre: () => { const { doc } = get(); get().run('Move centre', { centres: { ...doc.centres, at: null } }, `centre:${newId('k')}`); get().setLayoutStyle(doc.principles.layout.style); },
  addPoint: (use, at) => putPoints(get, set, 'Add preferred location', [...get().doc.points, { id: newId('s'), use, at }], true),
  updatePoint: (id, patch) => putPoints(get, set, 'Preferred location', get().doc.points.map((p) => (p.id === id ? { ...p, ...patch } : p)), !!(patch.at || patch.use), id),
  removePoint: (id) => putPoints(get, set, 'Remove preferred location', get().doc.points.filter((p) => p.id !== id), true),
  startBlock: (use) => set({ blockDraft: { use, points: [] }, placingBlock: null, placingStation: false, placingAccess: false, streetDraft: null, drawing: null, selection: {}, message: '' }),
  startPhase: () => { get().startBlock('undecided'); set({ blockDraft: { use: 'undecided', points: [], phase: true } }); },
  startHazard: (hazard) => { get().startBlock('undecided'); set({ blockDraft: { use: 'undecided', points: [], hazard } }); },
  startKept: () => { get().startBlock('undecided'); set({ blockDraft: { use: 'undecided', points: [], kept: true } }); },
  setLandEdge: (at, use) => {
    const { doc } = get(), edges = landEdges(doc.boundary, edgedLand(doc)), i = edges.findIndex((e) => distToLine(at, e.line) < 0.01);
    if (i >= 0) get().run('Beside kept land', { landEdges: chooseLandEdge(edges, doc.landEdges, i, use) }, `land-edge:${i}`);
  },
  takeEdgeTrial: (parts) => { set({ selection: {}, streetDraft: null, liveStreets: null }); get().run('Beside kept land', { ...parts }, `land-edge-plan:${newId('k')}`); },
  setKept: (id, { standing, why }) => {
    const { doc } = get(), openSpace = doc.openSpace.map((o) => { if (o.id !== id) return o; const { why: was, ...rest } = o, note = why ?? was; return { ...rest, ...(standing ? { standing } : {}), ...(note ? { why: note } : {}) }; });
    get().run('Land kept open', { openSpace: sameLayout(openSpace, doc.openSpace) }, `kept:${standing ? 'standing' : 'why'}:${id}`);
  },
  removeKept: (id) => get().run('Release kept land', { openSpace: get().doc.openSpace.filter((o) => o.id !== id) }, `kept-release:${id}`),
  addHazards: (label, features) => { const { hazards } = get().doc; if (features.length) get().run(label, { hazards: { ...hazards, features: [...hazards.features, ...features] } }, `hazard-add:${newId('k')}`); },
  updateHazards: (ids, patch) => {
    const { hazards } = get().doc, features = hazards.features.flatMap((f) => (!ids.includes(f.id) ? [f] : patch ? [{ ...f, ...patch }] : []));
    get().run(patch ? 'Natural features' : 'Remove natural features', { hazards: { ...hazards, features } }, `hazard:${newId('k')}`);
  },
  setHazardDistance: (kind, m) => {
    const { hazards } = get().doc, { [kind]: _, ...rest } = hazards.distances;
    get().run('Setback', { hazards: { ...hazards, distances: m === null ? rest : { ...rest, [kind]: m } } }, `hazard-distance:${kind}`);
  },
  readHazardBanks: () => {
    const { doc, terrain } = get();
    if (!terrain.result) return;
    const found = groundBanks(doc, terrain.result.grid, () => newId('h')), features = [...doc.hazards.features.filter((f) => f.by !== 'ground'), ...found];
    if (!found.length) { useUi.getState().showToast('The ground levels show no steep bank along the streams and ditches on the plan.'); return; }
    get().run('Read the banks from the ground', { hazards: { ...doc.hazards, features } }, `hazard-ground:${newId('k')}`);
  },
  updatePhase: (id, patch) => get().run('Rename phase', { phases: get().doc.phases.map((p) => (p.id === id ? { ...p, ...patch } : p)) }, `phase:${id}`),
  movePhase: (id, by) => {
    const phases = [...get().doc.phases], i = phases.findIndex((p) => p.id === id), j = i + by;
    if (i < 0 || j < 0 || j >= phases.length) return;
    [phases[i], phases[j]] = [phases[j]!, phases[i]!];
    get().run('Reorder phases', { phases }, `phase-order:${newId('k')}`);
  },
  removePhase: (id) => get().run('Remove phase', { phases: get().doc.phases.filter((p) => p.id !== id) }, `phase-remove:${id}`),
  addBlockPoint: (p) => set((s) => (s.blockDraft ? { blockDraft: { ...s.blockDraft, points: [...s.blockDraft.points, p] } } : {})),
  cancelBlock: () => set({ blockDraft: null }),
  finishBlock: () => {
    const { blockDraft, doc } = get();
    if (!blockDraft) return;
    const wrong = blockDraft.points.length < 3 ? null : outlineProblem(blockDraft.points, 'This outline'); if (wrong) { useUi.getState().showToast(wrong.text); return; }
    const points = blockDraft.points.filter((p, i, l) => !i || Math.hypot(p.x - l[i - 1]!.x, p.y - l[i - 1]!.y) > 1e-6);
    if (blockDraft.phase) {
      set({ blockDraft: null });
      if (points.length < 3 || totalArea(intersection([polygon(points)], [polygon(doc.boundary)])) < 1) { useUi.getState().showToast('A phase needs at least three corners and some of the site inside it.'); return; }
      const used = new Set(doc.phases.map((p) => p.name));
      let n = 1; while (used.has(`Phase ${n}`)) n++;
      get().run('Draw phase', { phases: [...doc.phases, { id: newId('f'), name: `Phase ${n}`, ring: points }] }, `phase-draw:${newId('k')}`);
      return;
    }
    if (blockDraft.hazard) {
      set({ blockDraft: null });
      if (points.length < 3) { useUi.getState().showToast('An area needs at least three corners.'); return; }
      get().addHazards('Draw natural feature', [{ id: newId('h'), kind: blockDraft.hazard, ring: points, source: 'Drawn by you', by: 'person' }]);
      return;
    }
    if (blockDraft.kept) {
      set({ blockDraft: null });
      // Land already reserved, and a block whose shape is fixed, stay as they are.
      const held = [...doc.openSpace.filter((o) => o.source === 'user').map((o) => polygon([...o.ring])), ...doc.planned.filter((b) => exactly(b)).map((b) => polygon([...b.ring]))];
      const land = points.length < 3 ? [] : difference(intersection([polygon(points)], [polygon([...doc.boundary])]), held).filter((p) => polygonArea(p) > 1);
      if (!land.length) { useUi.getState().showToast('Draw at least three corners, with some land inside the site that is not reserved yet.'); return; }
      if (land.some((p) => p.holes.length)) { useUi.getState().showToast(holed('This land', [])); return; }
      get().run('Keep land open', { openSpace: [...doc.openSpace, ...land.map((p) => ({ id: newId('o'), ring: p.outer, use: 'conservation' as const, source: 'user' as const, standing: 'chosen' as const }))] }, `kept-draw:${newId('k')}`);
      return;
    }
    const b = drawnBlock(doc, points, rowOf(doc));
    set({ blockDraft: null });
    if (typeof b === 'string') { useUi.getState().showToast(b); return; }
    const item = { id: newId('b'), use: blockDraft.use, count: 1, area: Math.round(polygonArea(polygon([...b.ring]))) }, id = newId('p');
    get().run('Draw block', { brief: [...doc.brief, item], planned: [...doc.planned.filter((p) => !b.over.includes(p.id)), { id, item: item.id, use: item.use, ring: b.ring, keep: true }] }, `block-draw:${id}`);
    set({ message: drawnNote(b) });
  },
  setLiveBlock: (liveBlock) => set({ liveBlock }),
  tryLotEdit: (e) => {
    const { doc, sub } = get(), r = previewLots(doc, sub, e);
    if ('refused' in r) return r.refused;
    set({ liveLots: r.lots });
    return null;
  },
  clearLiveLots: () => set({ liveLots: null }),
  editLot: (e) => {
    const { doc, sub, selection } = get(), say = (m: string) => { set({ liveLots: null }); useUi.getState().showToast(m); };
    if (!sub.fabric || sub.fabricStale) return say('The lots are being laid out again. Try once they are drawn.');
    const r = editLots(sub.fabric, doc.handLots, e, () => newId('h'));
    if ('refused' in r) return say(r.refused);
    const live = previewLots(doc, sub, e), mine = 'refused' in live ? [] : live.lots, at = selection.lot ?? (e.kind !== 'node' && e.kind !== 'drop' && !('length' in e.of) && 'lot' in e.of ? e.of.lot : undefined);
    set({ liveLots: mine, lotTool: null, selection: mine.some((l) => l.id === at) ? selection : mine[0]?.lot ? { lot: mine[0].id } : {} });
    get().run(lotEditLabel(e), { handLots: r.hand }, `lot-edit:${newId('k')}`);
  },
  startLotTool: (lotTool) => set({ lotTool, placingBlock: null, blockDraft: null, streetDraft: null, drawing: null, message: '' }),
  lotToolAt: (p) => {
    const { lotTool: t, sub } = get();
    if (!t || !sub.fabric) return;
    if (t.kind === 'cut') { if (!t.from) set({ lotTool: { ...t, from: p } }); else get().editLot({ kind: 'split', of: t.of, a: t.from, b: p }); return; }
    const near = pieceAt(sub.fabric, p);
    if (!near) { useUi.getState().showToast('Click a lot or leftover land that touches it.'); return; }
    get().editLot(t.kind === 'join' ? { kind: 'combine', of: [t.of, near] } : { kind: 'remove', of: t.of, into: near });
  },
  acceptLot: (id, yes) => {
    const { doc, sub } = get(), lot = sub.fabric?.lots.find((l) => l.id === id);
    if (!lot) return;
    const land = parcelFor(lot, doc.parcels, () => newId('pc'));
    const rest = withoutAcceptance(lot, doc.acceptedLots), a = yes ? acceptance(lot, new Date().toISOString().slice(0, 10)) : null;
    get().run(yes ? 'Accept lot as it is' : 'Undo acceptance', tidy(doc, { acceptedLots: a ? [...rest.filter((x) => x.parcel !== land.parcel.id), { ...a, parcel: land.parcel.id }] : rest, parcels: land.parcels }), `lot-accept:${newId('k')}`);
  },
  reshapeBlock: (id, ring) => {
    const { doc } = get(), b = drawnBlock(doc, ring, rowOf(doc), id);
    set({ liveBlock: null });
    if (typeof b === 'string') { useUi.getState().showToast(b); return; }
    const own = splitBlock(doc, id, newId('b'), { area: Math.round(polygonArea(polygon([...b.ring]))) });
    get().run('Reshape block', { brief: own.brief, planned: own.planned.filter((p) => !b.over.includes(p.id)).map((p) => (p.id === id ? heldAfterEdit({ ...p, ring: b.ring }) : p)) }, `block-shape:${newId('k')}`);
    set({ message: drawnNote(b) });
  },
  decide: (kind, id, { state, why }) => {
    const { doc } = get(), label = state ? 'Decision' : 'Decision note', key = `decide:${state ? 'state' : 'why'}:${id}`;
    const put = <T extends Marked & { id: string; keep?: boolean }>(list: readonly T[]): T[] => list.map((x) => {
      if (x.id !== id) return x;
      const { why: was, ...rest } = state ? withDecision(x, state) : x, note = why ?? was;
      return { ...rest, ...(note ? { why: note } : {}) } as T;
    });
    // A star, reserved land and an access point hold their place whatever is said of them; only unknown is marked.
    const mark = <T extends Marked & { id: string }>(list: readonly T[]): T[] => put(list).map((x) => {
      const { keep: _, mark: said, ...rest } = x as Marked & { keep?: boolean };
      return { ...rest, ...(said === 'unknown' ? { mark: said } : {}) } as T;
    });
    if (kind === 'street') { get().run(label, { streets: sameLayout(put(doc.streets), doc.streets) }, key); return; }
    if (kind === 'point') { get().run(label, { points: mark(doc.points) }, key); return; }
    if (kind === 'land') { get().run(label, { openSpace: sameLayout(mark(doc.openSpace), doc.openSpace) }, key); return; }
    if (kind === 'access') { get().run(label, { accessPoints: mark(doc.accessPoints) }, key); return; }
    // A block the person has decided on is a line of its own in the block list, so the rest of its line can still move.
    const own = state && state !== 'open' ? splitBlock(doc, id, newId('b'), {}) : doc;
    get().run(label, { brief: own.brief, planned: put(own.planned) }, key);
  },
  wantRound: (id, wants, all) => {
    const { doc } = get(), b = doc.planned.find((p) => p.id === id), round = sanitiseWants(wants);
    if (!b) return;
    get().run('What is wanted round a block', { planned: sameLayout(doc.planned.map((p) => { if (p !== b && !(all && p.use === b.use && p.keep)) return p; const { round: _, ...rest } = p; return round.length ? { ...rest, round } : rest; }), doc.planned) }, `round:${id}`);
  },
  holdBlock: (id, { hold, beside, whole }) => {
    const { doc } = get(), b = doc.planned.find((p) => p.id === id);
    if (!b?.keep) return;
    const { hold: had, beside: next, whole: filled, ...rest } = b, now = hold === undefined ? had : hold ?? undefined, to = beside === undefined ? next : beside ?? undefined;
    const put: PlannedBlock = { ...rest, ...(now ? { hold: HOLDS.filter((h) => now.includes(h)) } : {}), ...(now?.includes('place') && (whole ?? filled) ? { whole: true as const } : {}), ...(now && to ? { beside: to } : {}) };
    // The area to hold is the one it has.
    const own = now?.includes('size') ? splitBlock(doc, id, newId('b'), { area: Math.round(polygonArea(polygon([...b.ring]))) }) : doc;
    get().run('What is fixed', { brief: own.brief, planned: sameLayout(own.planned.map((p) => (p.id === id ? { ...put, item: p.item } : p)), doc.planned) }, `hold:${id}`);
  },
  answerOffer: (id, accept) => {
    const { doc } = get(), b = doc.planned.find((p) => p.id === id);
    if (!b?.offer) return;
    const { offer, ...rest } = b, planned = doc.planned.map((p) => (p.id === id ? { ...rest, ...(accept ? { ring: offer.ring } : {}) } : p));
    get().run(accept ? 'Accept suggested shape' : 'Keep shape', { planned: accept ? planned : sameLayout(planned, doc.planned) }, `offer:${id}`);
    if (accept) get().setLayoutStyle(doc.principles.layout.style);
  },
  adoptBrief: (id) => get().run('Keep added block', { brief: get().doc.brief.map((b) => { if (b.id !== id) return b; const { auto: _, ...own } = b; return own; }) }, `adopt:${id}`),
  redoArea: (at) => {
    const { doc } = get(), found = findPattern(doc.principles.pattern ?? 'curvilinear'), preset = found?.curve && found.streets.kind !== 'crescent' ? found : findPattern('curvilinear')!;
    layStreets(get, set, doc, preset, undefined, () => get().redoArea(at), (r) => {
      set({ message: r.notes.join('\n') });
      if (!r.streets.length) { useUi.getState().showToast(r.notes[0] ?? 'No streets fit this area.'); return; }
      set({ selection: {}, streetDraft: null, liveStreets: null });
      get().run('Redraw one area', { streets: r.streets, openSpace: r.openSpace, planned: r.planned, brief: r.brief, frames: r.frames ?? [] }, `redo-area:${newId('k')}`);
    }, at);
  },
  setLayoutStyle: (style, slope, lead) => {
    const { doc } = get(), label = 'Street layout style';
    const principles: Principles = { ...doc.principles, layout: { ...doc.principles.layout, style, ...(slope ? { slope } : {}), ...(lead ? { lead } : {}) } };
    const preset = findPattern(doc.principles.pattern ?? 'curvilinear');
    const curved = preset?.curve && preset.streets.kind !== 'crescent' ? preset : findPattern('curvilinear')!;
    if (doc.boundary.length < 3) { get().run('Street layout style', { principles }, `layout-style:${newId('k')}`); return; }
    layStreets(get, set, { ...doc, principles }, curved, undefined, () => get().setLayoutStyle(style, slope, lead), (r) => {
      if (!r.streets.length) { set({ message: r.notes[0] ?? 'No streets fit this site.' }); get().run('Street layout style', { principles }, `layout-style:${newId('k')}`); return; }
      set({ message: r.notes.join('\n'), selection: {}, streetDraft: null, liveStreets: null });
      get().run(label, { principles, streets: r.streets, openSpace: r.openSpace, planned: r.planned, brief: r.brief, frames: r.frames ?? [], frame: r.frame, programme: undefined }, `layout-style:${newId('k')}`);
    });
  },
  proposeCurvedStreets: (presetId, how) => {
    const { doc, selection } = get();
    const preset = findPattern(presetId);
    if (!preset) return;
    // Streets are added in the land between the ones there: every street and block stays.
    const add = how === 'add' && preset.streets.kind !== 'crescent', from = add ? { ...doc, streets: doc.streets.map((s) => ({ ...s, keep: true })), planned: doc.planned.map(({ hold: _, ...p }) => ({ ...p, keep: true })) } : doc;
    layStreets(get, set, from, preset, selection.street, () => get().proposeCurvedStreets(presetId, how), (r) => {
      if (!r.streets.length) { set({ message: r.notes[0] ?? 'No streets fit this site.' }); return; }
      set({ message: r.notes.join('\n'), selection: {}, streetDraft: null, liveStreets: null });
      if (add) {
        const was = new Set(doc.streets.map((s) => s.id)), had = new Set(doc.planned.map((p) => p.id));
        get().run('Add curved streets', { streets: [...doc.streets, ...r.streets.filter((s) => !was.has(s.id))], openSpace: r.openSpace, planned: [...doc.planned, ...r.planned.filter((p) => !had.has(p.id))], brief: r.brief }, `curved:${newId('k')}`);
        return;
      }
      // Crescents are added to the street they loop off; the collector pattern may replace.
      const replace = how === 'replace' && preset.streets.kind !== 'crescent';
      // Replacing the streets also replaces the open space the layout style reserved (the person's own parks stay).
      get().run(replace ? 'Propose streets' : 'Add curved streets', { streets: replace ? r.streets : [...doc.streets, ...r.streets], ...(replace ? { openSpace: r.openSpace, planned: r.planned, brief: r.brief, frames: r.frames ?? [], frame: r.frame, programme: undefined } : {}) }, `curved:${newId('k')}`);
    });
  },
  nameStreet: (id, name) => get().run('Street name', { streets: replaceStreet(get().doc.streets, id, ({ name: _, ...x }) => (name.trim() ? { ...x, name: name.slice(0, 60) } : x)) }, `street-name:${id}`),
  setStreetProps: (id, patch) => get().run('Street', { streets: replaceStreet(get().doc.streets, id, (x) => heldAfterEdit({ ...x, ...patch })) }, `street-props:${id}:${Object.keys(patch)[0]}`),
  setStreetWidth: (id, width, from) => get().run('Street width', { streets: replaceStreet(get().doc.streets, id, (x) => {
    const { width: _w, widthFrom: had, ...rest } = x, w = width === null ? undefined : cleanWidth(width), why = (from ?? had ?? '').trim().slice(0, 200);
    return w === undefined ? (width === null ? rest : x) : { ...heldAfterEdit(rest), width: w, ...(why ? { widthFrom: why } : {}) };
  }) }, `street-width:${id}`),
  setClosures: (id, closures) => get().run('Closure', { streets: replaceStreet(get().doc.streets, id, (x) => {
    const { closures: _, ...rest } = x, own = cleanClosures(closures);
    return own.length ? { ...heldAfterEdit(rest), closures: own } : rest;
  }) }, `closures:${id}`),
  startPlacingStation: () => set({ placingStation: true, placingAccess: false, placingBlock: null, blockDraft: null, streetDraft: null, drawing: null, selection: {} }),
  startPlacingAccess: () => set({ placingAccess: true, placingStation: false, placingBlock: null, blockDraft: null, streetDraft: null, drawing: null, selection: {} }),
  setSurroundings: (s) => { const { doc } = get(); get().run(s ? 'Load surroundings' : 'Remove surroundings', { surroundings: s, ...(s ? { besideHouses: sidesWithHouses(doc.boundary, s).reduce((had, i) => markSide({ boundary: doc.boundary, besideHouses: had }, i, true), doc.besideHouses) } : {}) }, `around:${newId('k')}`); },
  placeAccess: (p, outside) => {
    const { doc } = get();
    set({ placingAccess: false });
    if (!p || doc.boundary.length < 3) return;
    const at = snapToBoundary(p, doc.boundary).at;
    get().run('Add access point', { accessPoints: [...doc.accessPoints, { id: newId('a'), at, externalClass: outside ?? classOutside(at, doc.surroundings) ?? 'local', movement: 'full' }] }, `access:${newId('k')}`);
  },
  addBrief: (use) => get().run('Add block', { brief: [...get().doc.brief, { id: newId('b'), use, count: 1, area: null }] }, `brief-add:${newId('k')}`),
  setPondStudy: (id, by) => {
    const { doc } = get();
    get().run('Drainage study', { planned: sameLayout(doc.planned.map((b) => { if (b.id !== id) return b; const { study: _, ...rest } = b; return by.trim() ? { ...withDecision(rest, 'fixed'), study: studyFor(b.ring, by) } : rest; }), doc.planned) }, `pond-study:${id}`);
  },
  updateBrief: (id, patch) => get().run('Block list', editItem(get().doc, id, patch), `brief:${id}:${Object.keys(patch)[0]}`),
  removeBrief: (id) => {
    // A line Plot added stays off once the person removes it.
    const { doc } = get(), gone = doc.brief.find((b) => b.id === id);
    // One added for a star goes with its star.
    const stars = gone?.starred ? doc.points.filter((p) => pointFamily(p.use) === pointFamily(gone.use)) : [], points = doc.points.filter((p) => p !== stars[stars.length - 1]);
    get().run('Remove block', { ...removeItem(doc, id), points, ...(gone?.auto && !gone.starred ? { centres: { ...doc.centres, skip: [...new Set([...doc.centres.skip, gone.use])] } } : {}) }, `brief-remove:${id}`); set({ selection: {} }); },
  setNearbyHomes: (n) => get().run('Homes nearby', { nearbyHomes: Math.max(0, Math.round(n) || 0) }, 'nearby-homes'),
  setTurning: (patch) => get().run('Vehicle turning settings', { turning: cleanTurning({ ...get().doc.turning, ...patch }) }, 'turning'),
  setEdge: (side, use) => get().run('Side of the site', { edges: chooseEdge(get().doc.boundary, get().doc.edges, side, use) }, `edge:${side}`),
  setBesideHouses: (side, on) => get().run(on ? 'Houses beside the site' : 'No houses beside the site', { besideHouses: markSide(get().doc, side, on) }, `houses:${newId('k')}`),
  setCentres: (patch) => get().run('Centres', { centres: { ...get().doc.centres, ...patch } }, `centres:${Object.keys(patch).join(',')}`),
  setNearbyShops: (m2) => get().run('Shops nearby', { nearbyShops: m2 !== null && m2 >= 0 ? m2 : null }, 'nearby-shops'),
  setShopRates: (patch) => get().run('Shops by kind', patch, `shop-rates:${Object.keys(patch)[0]}`),
  placeBrief: () => {
    const { doc } = get();
    if (doc.boundary.length < 3 || !doc.streets.length) return;
    const r = blocksOnStreets({ ...doc, ...levelsOf(get()) }, loadCombined(defaultPresetIds(doc)));
    set({ message: r.notes.join('\n'), selection: {} });
    get().run('Place blocks', { planned: r.planned }, `brief-place:${newId('k')}`);
  },
  setPlannedParking: (id, patch) => {
    get().run('Block parking', { planned: get().doc.planned.map((p) => { if (p.id !== id) return p; const { parking, ...rest } = p, next = patch && cleanParking({ ...parking, ...patch }); return next ? { ...rest, parking: next } : rest; }) }, `planned-parking:${id}`);
  },
  setAmenityEverywhere: (id) => {
    const { doc, run } = get(), { indoor, outdoor } = doc.planned.find((p) => p.id === id)?.building?.amenity ?? {};
    run('Amenity rates on every block', { planned: doc.planned.map((p) => { if (!isMixUse(p.use)) return p; const { building, ...rest } = p, { amenity, ...other } = building ?? {}, next = cleanBuilding({ ...other, amenity: { ...(amenity?.place ? { place: amenity.place } : {}), ...(indoor !== undefined ? { indoor } : {}), ...(outdoor !== undefined ? { outdoor } : {}) } }); return next ? { ...rest, building: next } : rest; }) });
  },
  setPlannedBuilding: (id, patch) => {
    get().run('Apartment building', { planned: get().doc.planned.map((p) => { if (p.id !== id) return p; const { building, ...rest } = p, next = cleanBuilding({ ...building, ...patch }); return next ? { ...rest, building: next } : rest; }) }, `planned-building:${id}`);
  },
  setBlockMix: (id, mix) => {
    const { doc } = get(), next = cleanMix(mix), key = `block-mix:${id}`;
    if (doc.planned.some((p) => p.id === id)) get().run('Building mix', { planned: doc.planned.map((p) => { if (p.id !== id) return p; const { mix: _, ...rest } = p; return next ? { ...rest, mix: next } : rest; }) }, key);
    else {
      // A mix set for the whole block is the later decision: it replaces one a part of the block held (SPEC 26.4).
      const own = [...walk(doc.zones)].find((w) => w.node.id === id)?.node.geometry, areaMixes = doc.areaMixes.filter((m) => !own || !pointInPolygon(m.at, own));
      get().run('Lot mix', { zones: setBlockMix(doc.zones, id, next), ...(areaMixes.length < doc.areaMixes.length ? { areaMixes } : {}) }, key);
    }
  },
  setPlannedUse: (id, use) => { get().run('Block use', splitBlock(get().doc, id, newId('b'), { use }), `planned-use:${id}`); },
  parkFromLot: (id) => {
    const { doc, sub } = get(), lot = sub.fabric?.lots.find((l) => l.id === id);
    if (!lot) return;
    if (lot.polygon.holes.length) { useUi.getState().showToast(holed('This lot', [])); return; }
    const item = { id: newId('b'), use: 'park' as const, count: 1, area: Math.round(lot.area) };
    set({ selection: {} });
    get().run('Lot to parkette', { brief: [...doc.brief, item], planned: [...doc.planned, { id: newId('b'), item: item.id, use: 'park', ring: lot.polygon.outer }] }, `lot-park:${newId('k')}`);
  },
  parkFromPiece: (index) => {
    const { doc, sub } = get(), piece = sub.fabric?.remnants[index];
    if (!piece || piece.use || !piece.could) return;
    if (piece.polygon.holes.length) { useUi.getState().showToast(holed('This land', [])); return; }
    const item = { id: newId('b'), use: 'park' as const, count: 1, area: Math.round(polygonArea(piece.polygon)) };
    set({ selection: {} });
    get().run('Leftover land to park', { brief: [...doc.brief, item], planned: [...doc.planned, { id: newId('b'), item: item.id, use: 'park', ring: piece.polygon.outer }] }, `piece-park:${newId('k')}`);
  },
  addLid: (f) => get().patchGrading('Add LID', { lid: [...get().doc.grading.lid, { ...f, id: newId('l') }] }, `lid-add:${newId('k')}`),
  updateLid: (id, patch) => get().patchGrading('LID', { lid: get().doc.grading.lid.map((f) => (f.id === id ? { ...f, ...patch } : f)) }, `lid:${id}:${Object.keys(patch)[0]}`),
  removeLid: (id) => get().patchGrading('Remove LID', { lid: get().doc.grading.lid.filter((f) => f.id !== id) }, `lid-remove:${id}`),
  startPlacingBlock: (placingBlock) => set({ placingBlock, placingStation: false, placingAccess: false, blockDraft: null, streetDraft: null, drawing: null, message: '' }),
  placeBlockAt: (at) => {
    const { doc, placingBlock: what } = get();
    set({ placingBlock: null, selection: {} });
    if (!what) return;
    if ('star' in what) { get().addPoint(what.star, at); return; }
    if ('lid' in what) { get().updateLid(what.lid, { at }); return; }
    // A block that holds its place moves with its shape, to stand round the point.
    const held = 'block' in what ? doc.planned.find((p) => p.id === what.block && (p.keep || p.mark)) : undefined;
    if (held) { const c = centroid(held.ring); get().reshapeBlock(held.id, held.ring.map((q) => ({ x: q.x + at.x - c.x, y: q.y + at.y - c.y }))); return; }
    const next = 'block' in what ? splitBlock(doc, what.block, newId('b'), { at }) : editItem(doc, what.item, { at });
    const item = 'block' in what ? next.planned.find((p) => p.id === what.block)?.item : what.item, had = next.planned.filter((p) => p.item === item).length;
    // With no blocks laid out yet the place is only remembered; otherwise the item's blocks move there now.
    if (!item || !had) { get().run('Block location', next, `brief-at:${newId('k')}`); return; }
    const r = blocksOnStreets({ ...doc, ...next, ...levelsOf(get()) }, loadCombined(defaultPresetIds(doc)), item);
    if (r.planned.filter((p) => p.item === item).length < had) { set({ message: 'The block does not fit near there on these streets. It stays where it was.' }); return; }
    set({ message: r.notes.join('\n') });
    get().run('Move block', { ...next, planned: r.planned }, `brief-at:${newId('k')}`);
  },
  addBlockAt: (use, at) => {
    const { doc } = get(), item = { id: newId('b'), use, count: 1, area: null, at };
    const next = { ...doc, brief: [...doc.brief, item] }, r = blocksOnStreets({ ...next, ...levelsOf(get()) }, loadCombined(defaultPresetIds(doc)), item.id);
    if (!r.planned.some((p) => p.item === item.id)) { useUi.getState().showToast(`No room for that block near there`); return; }
    set({ message: r.notes.join('\n'), selection: {} });
    get().run('Add block', { brief: next.brief, planned: r.planned }, `brief-add:${newId('k')}`);
  },
  setApproval: (id, approval, from) => {
    const { doc } = get(), was = doc.accessPoints.find((a) => a.id === id);
    if (!was) return;
    const next = doc.accessPoints.map((a) => { if (a.id !== id) return a; const { approval: _a, approvalFrom: had, ...rest } = a, why = (from ?? had ?? '').trim().slice(0, 200); return { ...rest, ...(approval ? { approval, ...(why ? { approvalFrom: why } : {}) } : {}) }; });
    // Only a refusal changes what the plan may use.
    get().run('Access permission', { accessPoints: (was.approval === 'refused') === (approval === 'refused') ? sameLayout(next, doc.accessPoints) : next }, `access-approval:${id}:${from === undefined ? 'state' : 'from'}`);
  },
  updateAccessPoint: (id, patch) => {
    const { doc } = get();
    const next = doc.accessPoints.map((a) => (a.id === id ? { ...a, ...patch, ...(patch.at && doc.boundary.length >= 3 ? { at: snapToBoundary(patch.at, doc.boundary).at } : {}) } : a));
    get().run('Access point', { accessPoints: next }, `access-edit:${id}:${Object.keys(patch)[0]}`);
  },
  removeAccessPoint: (id) => get().run('Remove access point', { accessPoints: get().doc.accessPoints.filter((a) => a.id !== id) }, `access-remove:${id}`),
  setLotLineRole: (lot, at, role) => {
    const { doc, sub } = get();
    const own = sub.fabric?.lots.find((l) => l.id === lot);
    if (!own) return;
    const land = parcelFor(own, doc.parcels, () => newId('pc')), rest = doc.lotLineRoles.filter((o) => !((o.inside ? pointInPolygon(o.inside, own.polygon) : o.lot === lot) && Math.hypot(o.at.x - at.x, o.at.y - at.y) <= OVERRIDE_MATCH));
    const line = own.lines.find((x) => Math.hypot((x.a.x + x.b.x) / 2 - at.x, (x.a.y + x.b.y) / 2 - at.y) <= OVERRIDE_MATCH);
    const keep = role && role !== line?.auto;
    get().run('Lot line role', tidy(doc, { lotLineRoles: keep ? [...rest, { lot, at, role, inside: insideOf(own), parcel: land.parcel.id }] : rest, parcels: land.parcels }), `line-role:${lot}:${at.x.toFixed(2)},${at.y.toFixed(2)}`);
  },
  setConstraintType: (id, type) => { const s = get().doc.survey; if (s) get().run('Constraint type', { survey: setConstraintType(s, id, type) }, `survey-type:${id}`); },
  setConstraintTreatment: (id, treatment) => { const s = get().doc.survey; if (s) get().run('Constraint treatment', { survey: setTreatment(s, id, treatment) }, `survey-treatment:${id}`); },
  setConstraintReleased: (id, ref) => { const s = get().doc.survey; if (s) get().run('Release reference', { survey: setReleased(s, id, ref) }, `survey-release:${id}`); },
  placeStation: (p) => {
    const { doc } = get();
    set({ placingStation: false });
    get().run('Place station', { principles: { ...doc.principles, tod: { ...doc.principles.tod, station: p } } }, `station:${newId('k')}`);
  },

  takeUp: (label, a) => {
    const at = Date.now().toString(36), plan: PlanKeys = { roads: `roads:taken-${at}`, fabric: `fabric:taken-${at}` };
    keep({ kind: 'roads', key: plan.roads!, value: a.roads }); keep({ kind: 'fabric', key: plan.fabric!, value: a.fabric });
    get().run(label, a.patch, `redesign:${at}`);
    set({ savedPlan: plan, selection: {} });
  },
  applyRoads: (r, wallMs) => set((s) => {
    const zones = blocksWithProgram(s.doc.zones, s.doc.boundary, r.blocks);
    return { doc: zones === s.doc.zones ? s.doc : { ...s.doc, zones }, sub: { ...s.sub, status: 'done', roads: r, roadsDue: false, wallMs, error: undefined } };
  }),
  // The plan drawn again takes the place of the lots shown while it was worked out.
  // A project from before its chosen layouts were kept in it takes them in from the finished plan it was saved with: nothing the person decided changes, so it is no step to undo.
  setSub: (p) => set((s) => { const doc = withProgramme(withRecords(s.doc, p.fabric?.designs), p.fabricStatus === 'done' ? p.fabric : null); return { sub: { ...s.sub, ...p }, ...(p.fabric && s.liveLots ? { liveLots: null } : {}), ...(doc !== s.doc ? { doc } : {}) }; }),
  setTerrain: (p) => set((s) => ({ terrain: { ...s.terrain, ...p } })),
  setGrade: (p) => set((s) => ({ grade: { ...s.grade, ...p } })),
  importTopo: async (fileName, bytes) => {
    set({ groundFlow: { busy: true, error: '' } });
    try {
      const ground = await importGround(fileName, bytes, get().doc.boundary, get().doc.georef);
      // A topographic survey can carry easements, tops of bank and the like too. Review it unless the project already has a review;
      // the constraints move by the same shift that places the ground on the site.
      let survey: SurveyReviewState | null = null;
      if (ground.format === 'dxf' && !get().doc.survey?.constraints.length) {
        const review = reviewSurvey({ entities: readSurveyEntities(new TextDecoder().decode(bytes)).entities });
        if (review.constraints.length) survey = newSurveyState(fileName, 'dxf', transformConstraints(review.constraints, placer(ground)));
      }
      get().run('Import topo', survey ? { ground, survey } : { ground }, `topo:${newId('k')}`);
      if (survey) useUi.getState().setSurveyShow(true);
      set({ groundFlow: { busy: false, error: '' } });
    } catch (e) {
      set({ groundFlow: { busy: false, error: e instanceof Error ? e.message : 'This file could not be read.' } });
    }
  },
  patchGround: (label, patch, key = label) => {
    const g = get().doc.ground;
    if (g) get().run(label, { ground: { ...g, ...patch } }, key);
  },
  removeGround: () => {
    get().run('Remove topo', { ground: null }, `topo-rm:${Date.now()}`);
    set({ terrain: { status: 'idle' }, grade: { status: 'idle', stale: false } });
    if (useUi.getState().view === 'grading') useUi.getState().setView('mockup');
  },
  patchGrading: (label, patch, key = label) => get().run(label, { grading: { ...get().doc.grading, ...patch } }, key),
  setFfePin: (lotId, z) => {
    const { doc, sub } = get(), lot = sub.fabric?.lots.find((l) => l.id === lotId);
    if (!lot) return;
    // A level already on this lot, kept through a change of its outline, is replaced and not doubled.
    const on = doc.grading.pins.filter((p) => p.kind === 'ffe' && doc.parcels.some((q) => q.id === p.parcel && parcelNow(q, sub.fabric!.lots).lot === lotId));
    const land = parcelFor(lot, doc.parcels, () => newId('pc')), pins = pinFfe(doc.grading.pins.filter((p) => !on.includes(p)), lotId, z, land.parcel.id);
    get().run('Pin first floor', tidy(doc, { grading: { ...doc.grading, pins }, parcels: land.parcels }), `pin-ffe:${land.parcel.id}`);
  },
  keepDecision: (key) => {
    if (key.startsWith('design:')) { if (!get().sub.fabricStale) get().run('Keep block layout', { designs: keptNow(get().doc, key.slice(7), get().sub.fabric?.designs) }, `keep:${newId('k')}`); return; }
    const { doc, sub } = get(), [what, n] = key.split(':'), i = Number(n), s = staleDecisions(doc, sub.fabric?.lots ?? []).find((x) => x.key === key), lot = s?.lot && sub.fabric?.lots.find((l) => l.id === s.lot);
    if (!lot || sub.fabricStale) return;
    const land = parcelFor(lot, doc.parcels, () => newId('pc'));
    if (what === 'accepted') { const a = acceptance(lot, new Date().toISOString().slice(0, 10)); get().run('Accept lot again', tidy(doc, { acceptedLots: doc.acceptedLots.flatMap((x, k) => (k !== i ? [x] : a ? [{ ...a, parcel: land.parcel.id }] : [])), parcels: land.parcels }), `keep:${newId('k')}`); return; }
    if (what === 'level') get().run('Keep first floor level', tidy(doc, { grading: { ...doc.grading, pins: doc.grading.pins.map((p, k) => (k === i && p.kind === 'ffe' ? { ...p, lotId: lot.id, parcel: land.parcel.id } : p)) }, parcels: land.parcels }), `keep:${newId('k')}`);
  },
  answerSuggestion: (s, said) => {
    const { doc } = get(), rest = doc.answers.filter((a) => a.key !== s.key), on = new Date().toISOString().slice(0, 10);
    if (said === 'taken' && !s.patch) return;
    get().run(said === 'taken' ? s.title : 'Answer to a suggestion', { ...(said === 'taken' ? s.patch! : {}), answers: said ? [...rest, { key: s.key, said, on, what: s.title, was: s.gauge }] : rest }, `suggestion:${newId('k')}`);
  },
  clearAnswer: (key) => get().run('Answer to a suggestion', { answers: get().doc.answers.filter((a) => a.key !== key) }, `suggestion:${newId('k')}`),
  dropDecision: (key) => {
    if (key.startsWith('design:')) { get().run('Remove decision', { designs: get().doc.designs.filter((d) => `design:${d.id}` !== key) }, `drop:${newId('k')}`); return; }
    const { doc } = get(), [what, n] = key.split(':'), not = <T,>(list: readonly T[]) => list.filter((_, k) => k !== Number(n));
    get().run('Remove decision', tidy(doc, what === 'accepted' ? { acceptedLots: not(doc.acceptedLots) } : what === 'level' ? { grading: { ...doc.grading, pins: not(doc.grading.pins) } } : { lotLineRoles: not(doc.lotLineRoles) }), `drop:${newId('k')}`);
  },
  setSpotPin: (x, y, z) => get().patchGrading('Pin spot elevation', { pins: pinSpot(get().doc.grading.pins, x, y, z) }, `pin-spot:${x.toFixed(2)},${y.toFixed(2)}`),
  frameTo: (points) => {
    if (points.length === 0) return;
    const { viewport } = get();
    const v = boundsFit(points, viewport.w, viewport.h, fitInsets(viewport.w, viewport.h));
    set({ view: { ...v, scale: Math.min(v.scale, 20) } });
    const keep = v.scale > 20;
    if (keep) {
      // A small target: keep it centred rather than zooming past a legible scale.
      const xs = points.map((p) => p.x), ys = points.map((p) => p.y);
      const mx = (Math.min(...xs) + Math.max(...xs)) / 2, my = (Math.min(...ys) + Math.max(...ys)) / 2;
      const ins = fitInsets(viewport.w, viewport.h);
      const cx = ins.left + (viewport.w - ins.left - ins.right) / 2, cy = ins.top + (viewport.h - ins.top - ins.bottom) / 2;
      set({ view: { scale: 20, ox: cx - mx * 20, oy: cy + my * 20 } });
    }
  },

  editZones: (label, fn, key = label) => get().run(label, { zones: fn(get().doc.zones) }, key),
  assignProgram: (id, kind) => get().editZones('Assign program', (z) => setProgram(z, id, kind), `program:${id}`),
  assignAllBlocks: (kind) => get().editZones('Assign program to all blocks', (z) => setAllBlocks(z, kind), `programs:${Date.now()}`),
  assignZoneMode: (id, mode) => get().editZones('Compliance mode', (z) => setZoneMode(z, id, mode), `zmode:${id}`),
  setZoneOverride: (id, ruleId, value) => get().editZones('Rule override', (z) => setOverride(z, id, ruleId, value), `ovr:${id}:${ruleId}`),
  setLotMix: (label, mix, key = label) => get().run(label, { lotMix: mix }, key),

  loadSampleSuburb: () => {
    set({ drawing: null, streetDraft: null, selection: {}, live: null, liveStreets: null });
    get().run('Load sample suburb', {
      boundary: SAMPLE_SUBURB_SITE,
      others: [],
      georef: localGeoref(),
      reference: [],
      survey: null,
      engineeringId: 'toronto-dips/local-streets',
      streets: SAMPLE_SUBURB_STREETS.map((x) => ({ ...x, points: x.points.map((p) => ({ ...p })) })),
      accessPoints: SAMPLE_SUBURB_ACCESS.map((a) => ({ ...a, at: { ...a.at } })),
      zones: makeRoot(SAMPLE_SUBURB_SITE, 'subdivision'),
    }, `sample:${Date.now()}`);
    get().fit();
  },

  loadSampleSubdivision: () => {
    set({ drawing: null, streetDraft: null, selection: {}, live: null, liveStreets: null });
    get().run('Load sample subdivision', {
      boundary: SAMPLE_SUBDIVISION_SITE,
      others: [],
      georef: localGeoref(),
      reference: [],
      survey: null,
      streets: SAMPLE_SUBDIVISION_STREETS.map((x) => ({ ...x, points: x.points.map((p) => ({ ...p })) })),
      accessPoints: SAMPLE_SUBDIVISION_ACCESS.map((a) => ({ ...a, at: { ...a.at } })),
      zones: makeRoot(SAMPLE_SUBDIVISION_SITE, 'subdivision'),
    }, `sample:${Date.now()}`);
    get().fit();
  },
}));

export type { Ring };


holdFor(() => useStore.getState().scenarios.flatMap((s) => Object.values(s.plan ?? {})));
