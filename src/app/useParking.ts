import { useEffect, useRef } from 'react';
import { polygon, polygonArea } from '../geometry/index.ts';
import { DEFAULTS } from './defaults.ts';
import { toParkingParams } from './params.ts';
import { useStore } from './store.ts';
import type { WorkerRequest, WorkerResponse } from './parking.worker.ts';

const newWorker = () => new Worker(new URL('./parking.worker.ts', import.meta.url), { type: 'module' });

/** Regenerate the layout (debounced, in a worker) whenever the site or any setting changes. */
export function useParking() {
  const doc = useStore((s) => s.doc);
  const live = useStore((s) => s.live);
  const setGen = useStore((s) => s.setGen);
  const worker = useRef<Worker | null>(null);
  const busy = useRef(false);
  const seq = useRef(0);

  const ring = live ?? doc.boundary;

  useEffect(() => {
    if (ring.length < 3 || polygonArea(polygon(ring)) < 1) {
      seq.current++;
      setGen({ status: 'idle' });
      return;
    }
    const timer = setTimeout(() => {
      const id = ++seq.current;
      if (busy.current && worker.current) {
        worker.current.terminate();
        worker.current = null;
      }
      const w = (worker.current ??= newWorker());
      busy.current = true;
      const prev = useStore.getState().gen;
      setGen({ status: 'running', result: prev.result, wallMs: prev.wallMs });
      w.onmessage = (e: MessageEvent<WorkerResponse>) => {
        const r = e.data;
        if (r.id !== seq.current) return;
        busy.current = false;
        if (r.ok) {
          const st = useStore.getState();
          setGen({ status: 'done', result: r.result, wallMs: r.wallMs });
          if (st.optionIndex >= r.result.options.length) st.setOptionIndex(0);
        } else {
          setGen({ status: 'error', error: r.error });
        }
      };
      w.onerror = (e) => {
        busy.current = false;
        setGen({ status: 'error', error: e.message || 'The generator failed.' });
      };
      const req: WorkerRequest = {
        id,
        boundary: polygon(ring),
        presetIds: [doc.zoningId, doc.accessId],
        settings: doc.settings,
        params: toParkingParams(doc.params),
        mode: doc.params.mode,
      };
      w.postMessage(req);
    }, DEFAULTS.regenerateDelayMs);
    return () => clearTimeout(timer);
  }, [ring, doc.zoningId, doc.accessId, doc.settings, doc.params, setGen]);

  useEffect(() => () => { worker.current?.terminate(); }, []);
}
