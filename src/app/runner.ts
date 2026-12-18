import type { WorkerRequest, WorkerResponse } from './gen.worker.ts';

type Body<K extends WorkerRequest['kind']> = Omit<Extract<WorkerRequest, { kind: K }>, 'id' | 'kind'>;
type Ok<K extends WorkerRequest['kind']> = Extract<WorkerResponse, { ok: true; kind: K }>;

const newWorker = () => new Worker(new URL('./gen.worker.ts', import.meta.url), { type: 'module' });

/**
 * One worker that only ever works on the latest request: a newer request
 * stops the one still running (the worker is restarted), and a stale
 * answer is ignored.
 */
export function createRunner() {
  let worker: Worker | null = null;
  let busy = false;
  let seq = 0;
  return {
    run<K extends WorkerRequest['kind']>(kind: K, body: Body<K>, onOk: (r: Ok<K>) => void, onError: (message: string) => void) {
      const id = ++seq;
      if (busy && worker) { worker.terminate(); worker = null; }
      const w = (worker ??= newWorker());
      busy = true;
      w.onmessage = (e: MessageEvent<WorkerResponse>) => {
        const r = e.data;
        if (r.id !== seq) return;
        busy = false;
        if (r.ok) onOk(r as Ok<K>); else onError(r.error);
      };
      w.onerror = (e) => {
        busy = false;
        if (id === seq) onError(e.message || 'The generator failed.');
      };
      w.postMessage({ ...body, kind, id } as unknown as WorkerRequest);
    },
    /** Ignore any answer still to come. */
    cancel() { seq++; },
    dispose() { worker?.terminate(); worker = null; busy = false; seq++; },
  };
}
