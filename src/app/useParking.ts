import { useEffect, useRef } from 'react';
import { polygon, polygonArea } from '../geometry/index.ts';
import { outlineProblem } from '../geometry/outline.ts';
import { DEFAULTS } from './defaults.ts';
import { defaultPresetIds } from './docmodel.ts';
import { toParkingParams } from './params.ts';
import { createRunner } from './runner.ts';
import { useStore } from './store.ts';
import { hazardLand } from './hazards.ts';
import { surveyGeneratorInputs } from './subdivide.ts';

/** Parking mode: regenerate the layout (debounced, in a worker) whenever the site or any setting changes. */
export function useParking() {
  const doc = useStore((s) => s.doc);
  const live = useStore((s) => s.live);
  const setGen = useStore((s) => s.setGen);
  const runner = useRef(createRunner());
  /** Counts the changes, so an answer to an earlier one is shown but does not pass for the current layout. */
  const change = useRef(0);

  const ring = live ?? doc.boundary;
  const on = doc.mode === 'parking';
  const rev = useStore((s) => s.rulesetRev);

  useEffect(() => {
    const r = runner.current, mine = ++change.current;
    const wrong = on && ring.length > 2 ? outlineProblem(ring) : null;
    if (wrong) { r.cancel(); setGen({ status: 'error', error: wrong.text }); return; }
    if (!on || ring.length < 3 || polygonArea(polygon(ring)) < 1) {
      r.cancel();
      if (on) setGen({ status: 'idle' });
      return;
    }
    // Out of date from the change itself, not once the delay below has passed: until then an export would save the old layout.
    const prev = useStore.getState().gen;
    if (prev.status !== 'running') setGen({ status: 'running', result: prev.result, wallMs: prev.wallMs });
    const timer = setTimeout(() => {
      r.run('parking', {
        boundary: polygon(ring),
        presetIds: defaultPresetIds({ zoningId: doc.zoningId, accessId: doc.accessId, engineeringId: '' }),
        settings: doc.settings,
        params: toParkingParams(doc.params),
        mode: doc.params.mode,
        exclusions: [...surveyGeneratorInputs(doc.survey, 'local').parkingExclusions, ...hazardLand(doc.openSpace)],
      }, (res) => {
        const st = useStore.getState();
        setGen({ status: mine === change.current ? 'done' : 'running', result: res.result, wallMs: res.wallMs });
        if (st.optionIndex >= res.result.options.length) st.setOptionIndex(0);
      }, (error) => { if (mine === change.current) setGen({ status: 'error', error }); });
    }, DEFAULTS.regenerateDelayMs);
    return () => clearTimeout(timer);
  }, [on, ring, doc.zoningId, doc.accessId, doc.settings, doc.params, doc.survey, doc.openSpace, setGen, rev]);

  useEffect(() => () => runner.current.dispose(), []);
}
