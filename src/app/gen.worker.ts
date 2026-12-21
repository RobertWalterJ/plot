/// <reference lib="webworker" />
import type { Polygon } from '../geometry/index.ts';
import { generateParking } from '../generators/parking/index.ts';
import type { ParkingParams, ParkingResult } from '../generators/parking/types.ts';
import type { RoadResult } from '../generators/roads/index.ts';
import type { ComplianceMode } from '../rules/index.ts';
import type { CustomEntry } from './customRulesets.ts';
import { loadCombined, setCustomEntries } from './rulesets.ts';
import type { Measures } from '../core/scenarios.ts';
import type { Doc } from './docmodel.ts';
import { computeGrading, computeTerrain, type GradingRequest, type GradingRun, type TerrainResult } from './gradeRun.ts';
import type { Ground } from './ground.ts';
import { PENDING } from '../generators/lots/index.ts';
import { computeFabric, computeRoads, computeScenario, type FabricRequest, type FabricResult, type RoadsRequest } from './subdivide.ts';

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
  | ({ kind: 'fabric'; id: number } & FabricRequest)
  | { kind: 'scenario'; id: number; doc: Doc }
  | { kind: 'terrain'; id: number; ground: Ground }
  | ({ kind: 'grading'; id: number } & GradingRequest)
);

export type WorkerResponse =
  | { id: number; ok: true; kind: 'parking'; result: ParkingResult; wallMs: number }
  | { id: number; ok: true; kind: 'roads'; result: RoadResult; wallMs: number }
  | { id: number; ok: true; kind: 'fabric'; result: FabricResult; wallMs: number; partial?: boolean }
  | { id: number; ok: true; kind: 'scenario'; result: Measures; wallMs: number }
  | { id: number; ok: true; kind: 'terrain'; result: TerrainResult | null; wallMs: number }
  | { id: number; ok: true; kind: 'grading'; result: GradingRun; wallMs: number }
  | { id: number; ok: false; error: string };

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
    } else if (q.kind === 'terrain') {
      send({ id: q.id, ok: true, kind: 'terrain', result: computeTerrain(q), wallMs: performance.now() - t0 });
    } else if (q.kind === 'grading') {
      send({ id: q.id, ok: true, kind: 'grading', result: computeGrading(q), wallMs: performance.now() - t0 });
    } else if (q.kind === 'scenario') {
      send({ id: q.id, ok: true, kind: 'scenario', result: computeScenario(q.doc), wallMs: performance.now() - t0 });
    } else {
      // First layout at once, then the leftover search behind it (SPEC Phase 14). A first layout with nothing pending is
      // the finished one. A newer request restarts the worker, which stops the search.
      if (q.leftovers) { send({ id: q.id, ok: true, kind: 'fabric', result: computeFabric(q), wallMs: performance.now() - t0 }); return; }
      const first = computeFabric({ ...q, leftovers: 'defer' });
      if (!first.remnants.some((r) => r.reason === PENDING)) { send({ id: q.id, ok: true, kind: 'fabric', result: first, wallMs: performance.now() - t0 }); return; }
      send({ id: q.id, ok: true, kind: 'fabric', result: first, wallMs: performance.now() - t0, partial: true });
      send({ id: q.id, ok: true, kind: 'fabric', result: computeFabric({ ...q, leftovers: 'resolve' }), wallMs: performance.now() - t0 });
    }
  } catch (err) {
    send({ id: q.id, ok: false, error: err instanceof Error ? err.message : String(err) });
  }
};
