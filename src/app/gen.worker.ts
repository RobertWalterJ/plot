/// <reference lib="webworker" />
import '../core/sameMath.ts'; // First, so that everything after it works with these.
import type { Polygon, Pt } from '../geometry/index.ts';
import { generateParking } from '../generators/parking/index.ts';
import type { ParkingParams, ParkingResult } from '../generators/parking/types.ts';
import type { RoadResult } from '../generators/roads/index.ts';
import type { ComplianceMode } from '../rules/index.ts';
import type { CustomEntry } from './customRulesets.ts';
import { curvedStreets, type ProposeDoc } from './pattern.ts';
import { findPattern } from '../principles/presets.ts';
import { customEntries, loadCombined, loadTown, roadClasses, setCustomEntries } from './rulesets.ts';
import { blockTurning, type BlockTurning, type BlockTurningQuery } from '../principles/blockTurning.ts';
import { turnRules } from '../principles/vehicles.ts';
import type { Measures } from '../core/scenarios.ts';
import type { LandEdgeUse } from '../principles/landEdges.ts';
import { tryEdge, type EdgeTrial } from './edgeTrial.ts';
import { holdDesigns } from './heldDesigns.ts';
import { fullLook, quickLook, type PlanOption, type PlanRefusal, type PlanTry, type QuickLook } from './planOptions.ts';
import { acceptLocal, localTries, shiftTries, tryLocal, type Accepted, type LocalOption, type LocalPlan, type LocalRefusal, type LocalTry, type Trigger } from './localRedesign.ts';
import { edgeFindings, type EdgeFinding } from './blockEdge.ts';
import type { Doc } from './docmodel.ts';
import { computeGrading, computeTerrain, type GradingRequest, type GradingRun, type TerrainResult } from './gradeRun.ts';
import type { Ground } from './ground.ts';
import { LotCache, NotStored, PENDING, type LotStep } from '../generators/lots/index.ts';
import type { StoredBlock } from '../generators/lots/pieceCache.ts';
import { computeRoads, fabricSteps, finishedSideBySide, scenarioOf, type FabricRequest, type FabricResult, type RoadsRequest } from './subdivide.ts';

/** One worker module runs every generator; each request says which. */
export type WorkerRequest = { custom?: CustomEntry[] } & (
  | {
      kind: 'parking';
      id: number;
      boundary: Polygon;
      /** Preset ids; rulesets are loaded inside the worker. */
      presetIds: string[];
      settings: Record<string, string>;
      params: ParkingParams;
      mode: ComplianceMode;
      /** Land the layout may not use, from the survey review (SPEC 21.13). */
      exclusions?: Polygon[];
    }
  | ({ kind: 'roads'; id: number } & RoadsRequest)
  /** `seed`: finished blocks of the plan this one was edited from, kept from an earlier visit. */
  | ({ kind: 'fabric'; id: number; seed?: StoredBlock[] } & FabricRequest)
  /** One helper's share of the blocks a first layout left to finish, with the blocks done so far. */
  | ({ kind: 'settle'; id: number; stored: StoredBlock[] } & FabricRequest)
  /** Other streets for the whole site: read quickly (null: the streets now), then laid out in full (planOptions.ts). */
  | { kind: 'plan-quick'; id: number; doc: Doc; try: PlanTry | null; levels?: ProposeDoc['levels'] }
  | { kind: 'plan-full'; id: number; doc: Doc; roads: RoadResult; fabric: FabricResult; try: PlanTry; patch: Partial<Doc>; look?: { waste: number; swing: number } }
  | { kind: 'streets'; id: number; doc: ProposeDoc; patternId: string; presetIds: string[]; parentId?: string; only?: Pt }
  | { kind: 'scenario'; id: number; doc: Doc; /** Its streets are not the plan's: blocks take their programs as new ones do. */ redrawn?: boolean }
  | { kind: 'edge'; id: number; doc: Doc; at: Pt; use: LandEdgeUse | null; levels: Partial<ProposeDoc> }
  | { kind: 'beside'; id: number; doc: Doc; roads: RoadResult; fabric: FabricResult }
  | { kind: 'local-tries'; id: number; doc: Doc; roads: RoadResult; fabric: FabricResult; piece: Trigger; /** Only those that move a street that is there. */ shift?: boolean }
  | { kind: 'local-try'; id: number; doc: Doc; roads: RoadResult; fabric: FabricResult; piece: Trigger; try: LocalTry }
  | { kind: 'local-accept'; id: number; doc: Doc; roads: RoadResult; fabric: FabricResult; option: Pick<LocalOption, 'patch' | 'land' | 'laid' | 'title' | 'then' | 'fit'>; chosen: { id: string; date: string } }
  | { kind: 'terrain'; id: number; ground: Ground }
  | ({ kind: 'grading'; id: number } & GradingRequest)
  | { kind: 'turning'; id: number; query: BlockTurningQuery; townId: string | null }
);

export type WorkerResponse =
  | { id: number; ok: true; kind: 'parking'; result: ParkingResult; wallMs: number }
  | { id: number; ok: true; kind: 'roads'; result: RoadResult; wallMs: number }
  | { id: number; ok: true; kind: 'fabric'; result: FabricResult; wallMs: number; partial?: boolean; /** The blocks a finished layout was put together from. */ pieces?: StoredBlock[] }
  | { id: number; ok: true; kind: 'streets'; result: ReturnType<typeof curvedStreets>; wallMs: number }
  | { id: number; ok: true; kind: 'scenario'; result: Measures; notes: string[]; wallMs: number }
  | { id: number; ok: true; kind: 'edge'; result: EdgeTrial; wallMs: number }
  | { id: number; ok: true; kind: 'beside'; result: EdgeFinding[]; wallMs: number }
  | { id: number; ok: true; kind: 'plan-quick'; result: QuickLook | null; wallMs: number }
  | { id: number; ok: true; kind: 'plan-full'; result: PlanOption | PlanRefusal; wallMs: number }
  | { id: number; ok: true; kind: 'local-tries'; result: LocalPlan; wallMs: number }
  | { id: number; ok: true; kind: 'local-try'; result: LocalOption | LocalRefusal; wallMs: number }
  | { id: number; ok: true; kind: 'local-accept'; result: Accepted | null; wallMs: number }
  | { id: number; ok: true; kind: 'terrain'; result: TerrainResult | null; wallMs: number }
  | { id: number; ok: true; kind: 'grading'; result: GradingRun; wallMs: number }
  | { id: number; ok: true; kind: 'turning'; result: BlockTurning; wallMs: number }
  | { id: number; ok: false; error: string }
  /** The worker has begun this request (the runner then knows an earlier one stopped between blocks). */
  | { id: number; started: true }
  /** Lot outlines of blocks finished since the last message, while the first layout is built (SPEC Phase 14). */
  | { id: number; progress: LotStep['lots'] };

/** What a helper sends back: a block it has finished, or that its share is done. */
type HelperMessage = { block: StoredBlock } | { settled: true };

self.onmessage = (e: MessageEvent<WorkerRequest>) => {
  const q = e.data;
  const t0 = performance.now();
  if (q.custom) setCustomEntries(q.custom);
  const send = (m: WorkerResponse) => (self as unknown as Worker).postMessage(m);
  try {
    if (q.kind === 'parking') {
      const rules = loadCombined(q.presetIds);
      const result = generateParking({ boundary: q.boundary, rules, params: q.params, mode: q.mode, resolveOptions: { settings: q.settings }, geometryRef: 'site', exclusions: q.exclusions });
      send({ id: q.id, ok: true, kind: 'parking', result, wallMs: performance.now() - t0 });
    } else if (q.kind === 'roads') {
      send({ id: q.id, ok: true, kind: 'roads', result: computeRoads(q), wallMs: performance.now() - t0 });
    } else if (q.kind === 'streets') {
      const result = curvedStreets(q.doc, findPattern(q.patternId)!, loadCombined(q.presetIds), roadClasses(q.presetIds), q.parentId, q.only);
      send({ id: q.id, ok: true, kind: 'streets', result, wallMs: performance.now() - t0 });
    } else if (q.kind === 'terrain') {
      send({ id: q.id, ok: true, kind: 'terrain', result: computeTerrain(q), wallMs: performance.now() - t0 });
    } else if (q.kind === 'grading') {
      send({ id: q.id, ok: true, kind: 'grading', result: computeGrading(q), wallMs: performance.now() - t0 });
    } else if (q.kind === 'turning') {
      send({ id: q.id, ok: true, kind: 'turning', result: blockTurning(q.query, turnRules(loadTown(q.townId, 'turning'))), wallMs: performance.now() - t0 });
    } else if (q.kind === 'scenario') {
      const r = scenarioOf(q.doc, q.redrawn);
      send({ id: q.id, ok: true, kind: 'scenario', result: r.measures, notes: r.notes, wallMs: performance.now() - t0 });
    } else if (q.kind === 'edge') {
      send({ id: q.id, ok: true, kind: 'edge', result: tryEdge(q.doc, q.at, q.use, q.levels), wallMs: performance.now() - t0 });
    } else if (q.kind === 'beside') {
      send({ id: q.id, ok: true, kind: 'beside', result: edgeFindings(q.doc, q), wallMs: performance.now() - t0 });
    } else if (q.kind === 'plan-quick') {
      send({ id: q.id, ok: true, kind: 'plan-quick', result: quickLook(q.doc, q.try, q.levels), wallMs: performance.now() - t0 });
    } else if (q.kind === 'plan-full') {
      send({ id: q.id, ok: true, kind: 'plan-full', result: fullLook(q.doc, q, q.try, q.patch, q.look), wallMs: performance.now() - t0 });
    } else if (q.kind === 'local-tries') {
      send({ id: q.id, ok: true, kind: 'local-tries', result: q.shift ? shiftTries(q.doc, q, q.piece) : localTries(q.doc, q, q.piece), wallMs: performance.now() - t0 });
    } else if (q.kind === 'local-try') {
      send({ id: q.id, ok: true, kind: 'local-try', result: tryLocal(q.doc, q, q.piece, q.try), wallMs: performance.now() - t0 });
    } else if (q.kind === 'local-accept') {
      send({ id: q.id, ok: true, kind: 'local-accept', result: acceptLocal(q.doc, q, q.option, q.chosen), wallMs: performance.now() - t0 });
    } else if (q.kind === 'settle') {
      settleShare(q);
    } else {
      const { seed, ...ask } = q;
      if (seed) blocksDone.seed(seed);
      void runFabric(ask, t0, send);
    }
  } catch (err) {
    send({ id: q.id, ok: false, error: err instanceof Error ? err.message : String(err) });
  }
};

/**
 * Lot fabric runs a block at a time and gives way between blocks to a newer request, so the store of finished blocks
 * survives the edit (SPEC Phase 14): the next run takes every block it still holds as it stands. First layout at once,
 * then the leftover search behind it; a first layout with nothing pending is the finished one.
 */
const blocksDone = new LotCache();
let latest = 0;
/** Helpers finishing blocks, how many are still at it, whether a block has come in since the last redraw, and what they work on. */
let helpers: Worker[] = [], busy = 0, fresh = false, wake = () => {}, settling = '';
const dismiss = () => { for (const h of helpers) h.terminate(); helpers = []; busy = 0; settling = ''; };
/**
 * What the lots of a request are cut from, as text: all of it but what the blocks of the block list hold. An edit inside
 * a block (its storeys, parking, amenity space) leaves this as it was, so the helpers carry on with the lots. It need
 * not be exact: a finished block is stored by all it was cut from, so one that does not fit the new request is not used.
 */
const lotsFrom = (q: Extract<WorkerRequest, { kind: 'fabric' }>) => JSON.stringify({ ...q, id: 0 }, (k, v) => (k === 'planned' && v && typeof v === 'object' && 'id' in v ? v.id : v));
/** One core is left for the page and one for this worker; more helpers than this gain little, as the largest block takes as long. */
const MOST_HELPERS = 6, helperCount = () => Math.max(1, Math.min(MOST_HELPERS, (self.navigator?.hardwareConcurrency ?? 4) - 1));
/** Shortest time (ms) between two redraws of the plan as blocks come in finished: a drawing setting. */
const REDRAW_MS = 1500;

/** A helper's part: every block of its share, sent back as it is finished. The land and lots around them come from the store it was given. */
function settleShare(q: Extract<WorkerRequest, { kind: 'settle' }>) {
  const { stored, ...request } = q, store = new LotCache(), out = (m: HelperMessage) => (self as unknown as Worker).postMessage(m);
  for (const b of stored) store.put(b.key, b.entry);
  store.onPut = (key, entry) => out({ block: { key, entry } });
  for (const steps = fabricSteps(request, store); !steps.next().done;);
  out({ settled: true });
}

/**
 * The blocks a first layout left to finish, shared out among helpers. Each finished block goes in this worker's store and
 * the plan is drawn again with it, so land fills in as it is settled. A helper that fails leaves its blocks to the last run.
 * A small site has one helper that takes its blocks in turn, as they are then cut in the last run. One large block can take
 * many seconds: cut here, it would keep this worker from a newer request until the page restarted it, store and all.
 */
async function settleTogether(q: Extract<WorkerRequest, { kind: 'fabric' }>, redraw: (r: FabricResult) => void) {
  if (typeof Worker === 'undefined') return;
  const together = finishedSideBySide(q), of = together ? helperCount() : 1, from = lotsFrom(q);
  if (!busy || settling !== from) {
    dismiss();
    settling = from; fresh = false;
    const stored = blocksDone.all();
    for (let part = 0; part < of; part++) {
      const h = new Worker(self.location.href, { type: 'module' });
      const finished = () => { h.terminate(); if (!helpers.includes(h)) return; helpers = helpers.filter((x) => x !== h); busy--; wake(); };
      busy++;
      h.onmessage = (e: MessageEvent<HelperMessage>) => { if ('block' in e.data) { blocksDone.put(e.data.block.key, e.data.block.entry); fresh = true; if (together) wake(); } else finished(); };
      h.onerror = finished;
      helpers.push(h);
      h.postMessage({ ...q, kind: 'settle', share: { part, of }, ...(together ? {} : { leftovers: 'resolve' as const }), stored, custom: customEntries() } satisfies WorkerRequest);
    }
  }
  while (busy && latest === q.id) {
    await Promise.race([new Promise<void>((r) => { wake = r; }), new Promise((r) => setTimeout(r, REDRAW_MS))]);
    if (!together || !fresh || !busy || latest !== q.id) continue;
    fresh = false;
    const t = performance.now(), r = await stepped(fabricSteps({ ...q, leftovers: 'held' }, blocksDone), q.id);
    if (!r) return;
    redraw(r);
    await new Promise((done) => setTimeout(done, Math.max(REDRAW_MS, performance.now() - t)));
  }
  if (latest === q.id) dismiss();
}
const giveWay = () => new Promise<void>((r) => setTimeout(r, 0));
/** Shortest time (ms) between two progress messages: finished blocks are sent in batches, a drawing setting. */
const PROGRESS_MS = 100;
async function stepped<T>(it: Generator<LotStep, T, void>, id: number, progress?: (lots: LotStep['lots']) => void): Promise<T | null> {
  let batch: LotStep['lots'] = [], last = performance.now();
  for (;;) {
    const s = it.next();
    if (s.done) return s.value;
    if (progress) {
      batch.push(...s.value.lots);
      if (batch.length && performance.now() - last >= PROGRESS_MS) { progress(batch); batch = []; last = performance.now(); }
    }
    await giveWay();
    if (latest !== id) return null;
  }
}
/** The finished layout, if every block of it is in the store. */
async function fromStore(q: Extract<WorkerRequest, { kind: 'fabric' }>): Promise<FabricResult | null> {
  try { return await stepped(fabricSteps({ ...q, leftovers: 'resolve' }, blocksDone.view()), q.id); }
  catch (err) { if (err instanceof NotStored) return null; throw err; }
}
async function runFabric(q: Extract<WorkerRequest, { kind: 'fabric' }>, t0: number, send: (m: WorkerResponse) => void) {
  latest = q.id;
  // Chosen layouts are put back on every plan sent, the first as well as the last, so the block does not change and change back.
  // Lots shaped by hand lie over the plan with those on it.
  const { hand: _, ...plain } = q, whole0 = q; if (q.designs?.length) q = plain; const own = (r: FabricResult) => holdDesigns(whole0, r);
  blocksDone.begin();
  if (q.leftovers || settling !== lotsFrom(q)) dismiss();
  send({ id: q.id, started: true });
  try {
    if (q.leftovers) {
      const r = await stepped(fabricSteps(q, blocksDone), q.id, (lots) => send({ id: q.id, progress: lots }));
      if (r) send({ id: q.id, ok: true, kind: 'fabric', result: own(r), wallMs: performance.now() - t0 });
      return;
    }
    // Lots edited by hand lie over the finished plan, not over a first layout of it: laid on that, everything round them
    // would be cut again. So a plan whose blocks are all in the store is put together from them, and only that.
    const whole = await fromStore(q);
    if (latest !== q.id) return;
    if (whole) { send({ id: q.id, ok: true, kind: 'fabric', result: own(whole), wallMs: performance.now() - t0, pieces: blocksDone.usedNow() }); dismiss(); return; }
    const first = await stepped(fabricSteps({ ...q, leftovers: 'defer' }, blocksDone), q.id, (lots) => send({ id: q.id, progress: lots }));
    if (!first) return;
    const pending = first.remnants.some((r) => r.reason === PENDING);
    send({ id: q.id, ok: true, kind: 'fabric', result: own(first), wallMs: performance.now() - t0, ...(pending ? { partial: true } : { pieces: blocksDone.usedNow() }) });
    if (!pending) { dismiss(); return; }
    if (latest !== q.id) return;
    await settleTogether(q, (result) => send({ id: q.id, ok: true, kind: 'fabric', result: own(result), wallMs: performance.now() - t0, partial: true }));
    if (latest !== q.id) return;
    const full = await stepped(fabricSteps({ ...q, leftovers: 'resolve' }, blocksDone), q.id);
    if (full) send({ id: q.id, ok: true, kind: 'fabric', result: own(full), wallMs: performance.now() - t0, pieces: blocksDone.usedNow() });
  } catch (err) {
    if (latest === q.id) send({ id: q.id, ok: false, error: err instanceof Error ? err.message : String(err) });
  }
}
