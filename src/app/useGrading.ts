import { useEffect, useRef } from 'react';
import { polygon } from '../geometry/index.ts';
import { bindingFor } from './docmodel.ts';
import { gradingLayoutFrom, hardSurface, parksOf } from './gradeRun.ts';
import { laneStandard } from './rulesets.ts';
import { createRunner } from './runner.ts';
import { gridBounds } from '../terrain/index.ts';
import { useStore } from './store.ts';
import { useUi } from './uiStore.ts';

/** Existing-ground analysis for the Terrain view: runs in a worker whenever the ground changes. */
export function useTerrain() {
  const ground = useStore((s) => s.doc.ground);
  const runner = useRef(createRunner());
  useEffect(() => {
    const r = runner.current;
    const st = useStore.getState();
    if (!ground) { r.cancel(); st.setTerrain({ status: 'idle', result: undefined, error: undefined }); return; }
    st.setTerrain({ status: 'running' });
    const timer = setTimeout(() => {
      r.run('terrain', { ground }, (res) => {
        const s = useStore.getState();
        s.setTerrain({ status: 'done', result: res.result, error: undefined });
        // Ground with no site yet: the plan is not fitted to anything, so the ground can sit off screen. Frame it.
        if (s.doc.boundary.length === 0 && res.result) {
          const b = gridBounds(res.result.grid);
          s.frameTo([{ x: b.minX, y: b.minY }, { x: b.maxX, y: b.maxY }]);
        }
      },
        (error) => useStore.getState().setTerrain({ status: 'error', error }));
    }, 150);
    return () => clearTimeout(timer);
  }, [ground]);
  useEffect(() => () => runner.current.dispose(), []);
}

/** Preliminary grading: gradeSite in a worker over the layout's lots and streets, debounced, once the person is past the Rules step. */
export function useGrading() {
  const ground = useStore((s) => s.doc.ground);
  const settings = useStore((s) => s.doc.grading);
  const boundary = useStore((s) => s.doc.boundary);
  const mode = useStore((s) => s.doc.mode);
  const fabric = useStore((s) => s.sub.fabric);
  const roads = useStore((s) => s.sub.roads);
  const rev = useStore((s) => s.rulesetRev);
  const step = useUi((s) => s.step);
  const view = useUi((s) => s.view);
  const runner = useRef(createRunner());
  const wanted = step >= 3 || view === 'grading';

  useEffect(() => {
    const r = runner.current;
    const st = useStore.getState();
    if (!ground || mode !== 'subdivision' || !fabric || !roads || boundary.length < 3) {
      r.cancel();
      if (st.grade.status !== 'idle' || st.grade.run) st.setGrade({ status: 'idle', run: undefined, stale: false, error: undefined });
      return;
    }
    if (!wanted) return;
    st.setGrade({ stale: true });
    const timer = setTimeout(() => {
      useStore.getState().setGrade({ status: 'running' });
      r.run('grading', { ground, settings, layout: gradingLayoutFrom(polygon(boundary), fabric, roads, laneStandard(bindingFor(st.doc, st.doc.zones.id).presetIds)?.roadClass, hardSurface(fabric), parksOf(fabric)) },
        (res) => useStore.getState().setGrade({ status: 'done', run: res.result, wallMs: res.wallMs, stale: false, error: undefined }),
        (error) => useStore.getState().setGrade({ status: 'error', error, stale: false }));
    }, 450);
    return () => clearTimeout(timer);
  }, [ground, settings, boundary, mode, fabric, roads, rev, wanted]);

  useEffect(() => () => runner.current.dispose(), []);
}
