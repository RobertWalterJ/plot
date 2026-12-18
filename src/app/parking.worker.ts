/// <reference lib="webworker" />
import type { Polygon } from '../geometry/index.ts';
import { generateParking } from '../generators/parking/index.ts';
import type { ParkingParams, ParkingResult } from '../generators/parking/types.ts';
import type { ComplianceMode } from '../rules/index.ts';
import { loadCombined } from './rulesets.ts';

export interface WorkerRequest {
  id: number;
  boundary: Polygon;
  /** Preset ids; rulesets are loaded inside the worker. */
  presetIds: string[];
  settings: Record<string, string>;
  params: ParkingParams;
  mode: ComplianceMode;
}

export type WorkerResponse =
  | { id: number; ok: true; result: ParkingResult; wallMs: number }
  | { id: number; ok: false; error: string };

self.onmessage = (e: MessageEvent<WorkerRequest>) => {
  const q = e.data;
  const t0 = performance.now();
  try {
    const rules = loadCombined(q.presetIds);
    const result = generateParking({
      boundary: q.boundary,
      rules,
      params: q.params,
      mode: q.mode,
      resolveOptions: { settings: q.settings },
      geometryRef: 'site',
    });
    const msg: WorkerResponse = { id: q.id, ok: true, result, wallMs: performance.now() - t0 };
    (self as unknown as Worker).postMessage(msg);
  } catch (err) {
    const msg: WorkerResponse = { id: q.id, ok: false, error: err instanceof Error ? err.message : String(err) };
    (self as unknown as Worker).postMessage(msg);
  }
};
