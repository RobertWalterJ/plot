import type { WorkerRequest, WorkerResponse } from './gen.worker.ts';
import { customEntries } from './rulesets.ts';

type Body<K extends WorkerRequest['kind']> = Omit<Extract<WorkerRequest, { kind: K }>, 'id' | 'kind'>;
type Ok<K extends WorkerRequest['kind']> = Extract<WorkerResponse, { ok: true; kind: K }>;

const newWorker = () => new Worker(new URL('./gen.worker.ts', import.meta.url), { type: 'module' });

/**
 * How long (ms) a worker that gives way between blocks has to take up a newer request before it is restarted (and
 * loses its store of finished blocks): a responsiveness setting, not a standard.
 */
export const GIVE_WAY_MS = 1500;

/**
 * One worker that only ever works on the latest request: a newer request stops the one still running, and a stale
 * answer is ignored. By default the worker is restarted to stop it. With `givesWay`, the worker is expected to stop
 * between blocks by itself and say it has started the newer request (SPEC Phase 14), so it keeps what it has stored;
 * it is restarted only if it does not do so within GIVE_WAY_MS.
 */
export function createRunner(opts: { givesWay?: boolean } = {}) {
  let worker: Worker | null = null;
  let busy = false;
  let seq = 0;
  let waiting: ReturnType<typeof setTimeout> | null = null;
  const stopWaiting = () => { if (waiting) { clearTimeout(waiting); waiting = null; } };
  return {
    /**
     * onPartial takes an early answer the worker sends before its last one (a first layout, SPEC Phase 14); onProgress
     * takes the lot outlines of blocks finished before that.
     */
    run<K extends WorkerRequest['kind']>(kind: K, body: Body<K>, onOk: (r: Ok<K>) => void, onError: (message: string) => void, onPartial?: (r: Ok<K>) => void, onProgress?: (lots: Extract<WorkerResponse, { progress: unknown }>['progress']) => void) {
      const id = ++seq;
      stopWaiting();
      // The worker has no access to browser storage, so custom rulesets travel with the request.
      const msg = { ...body, kind, id, custom: customEntries() } as unknown as WorkerRequest;
      const wire = (w: Worker) => {
        w.onmessage = (e: MessageEvent<WorkerResponse>) => {
          const r = e.data;
          if (r.id !== seq) return;
          if ('started' in r) { stopWaiting(); return; }
          if ('progress' in r) { onProgress?.(r.progress); return; }
          if (r.ok && 'partial' in r && r.partial) { onPartial?.(r as Ok<K>); return; }
          busy = false;
          if (r.ok) onOk(r as Ok<K>); else onError(r.error);
        };
        w.onerror = (e) => {
          busy = false;
          if (id === seq) onError(e.message || 'The generator failed.');
        };
      };
      const fresh = () => { worker?.terminate(); worker = newWorker(); wire(worker); worker.postMessage(msg); };
      if (busy && worker && !opts.givesWay) { worker.terminate(); worker = null; }
      busy = true;
      if (!worker) { fresh(); return; }
      wire(worker);
      worker.postMessage(msg);
      if (opts.givesWay) waiting = setTimeout(() => { waiting = null; if (id === seq) fresh(); }, GIVE_WAY_MS);
    },
    /** Ignore any answer still to come. */
    cancel() { seq++; stopWaiting(); },
    dispose() { stopWaiting(); worker?.terminate(); worker = null; busy = false; seq++; },
  };
}
