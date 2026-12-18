import { useEffect, useMemo, useRef } from 'react';
import { polygon, polygonArea } from '../geometry/index.ts';
import { effectiveBinding, walk } from '../core/zones.ts';
import { DEFAULTS } from './defaults.ts';
import { defaultPresetIds } from './docmodel.ts';
import { toParkingParams } from './params.ts';
import { createRunner } from './runner.ts';
import { useStore } from './store.ts';
import type { Binding, BlockJob } from './subdivide.ts';

/** The binding a zone runs with, in the plain form the worker takes. */
export function bindingFor(doc: ReturnType<typeof useStore.getState>['doc'], id: string): Binding {
  const e = effectiveBinding(doc.zones, id, { presetIds: defaultPresetIds(doc), mode: 'as-of-right' });
  return { presetIds: e.presetIds, settings: { ...doc.settings, ...e.settings }, overrides: e.overrides, mode: e.mode };
}

/** In Subdivision mode: regenerate roads, then lots and parking per block, in workers. */
export function useSubdivision() {
  const doc = useStore((s) => s.doc);
  const liveStreets = useStore((s) => s.liveStreets);
  const live = useStore((s) => s.live);
  const roads = useStore((s) => s.sub.roads);
  const roadsRunner = useRef(createRunner());
  const fabricRunner = useRef(createRunner());

  const on = doc.mode === 'subdivision';
  const ring = live ?? doc.boundary;
  const streets = liveStreets ?? doc.streets;
  const siteRules = doc.zones.rules;

  // Roads (and blocks).
  useEffect(() => {
    const r = roadsRunner.current;
    const st = useStore.getState();
    if (!on || ring.length < 3 || polygonArea(polygon(ring)) < 1) {
      r.cancel();
      if (on) st.setSub({ status: 'idle', roads: undefined, fabric: undefined, fabricStatus: 'idle' });
      return;
    }
    const timer = setTimeout(() => {
      st.setSub({ status: 'running' });
      const binding = bindingFor(useStore.getState().doc, doc.zones.id);
      r.run('roads', {
        site: polygon(ring),
        streets: streets.map((s) => ({ id: s.id, roadClass: s.roadClass, points: s.points })),
        binding,
        minBlockArea: DEFAULTS.minBlockArea,
      }, (res) => useStore.getState().applyRoads(res.result, res.wallMs),
      (error) => useStore.getState().setSub({ status: 'error', error }));
    }, DEFAULTS.regenerateDelayMs);
    return () => clearTimeout(timer);
    // The site binding is read inside the timer; its inputs are listed here.
  }, [on, ring, streets, doc.zoningId, doc.accessId, doc.engineeringId, doc.settings, siteRules, doc.zones.id]);

  // Lots and parking for the blocks that have those programs.
  const jobs = useMemo<BlockJob[]>(() => {
    if (!on) return [];
    return [...walk(doc.zones)].filter((w) => w.node.kind === 'block').map(({ node }) => ({
      id: node.id,
      name: node.name,
      polygon: node.geometry,
      program: node.program?.kind,
      binding: bindingFor(doc, node.id),
    }));
  }, [on, doc]);

  const jobsKey = useMemo(() => JSON.stringify(jobs.map((j) => [j.id, j.polygon, j.program, j.binding])), [jobs]);
  const mixKey = useMemo(() => JSON.stringify([doc.lotMix, doc.params]), [doc.lotMix, doc.params]);

  useEffect(() => {
    const r = fabricRunner.current;
    const st = useStore.getState();
    const relevant = jobs.filter((j) => j.program === 'lot_fabric' || j.program === 'surface_parking');
    if (!on || !roads) { r.cancel(); return; }
    if (relevant.length === 0) {
      r.cancel();
      st.setSub({ fabric: undefined, fabricStatus: 'idle' });
      return;
    }
    const timer = setTimeout(() => {
      st.setSub({ fabricStatus: 'running' });
      const d = useStore.getState().doc;
      r.run('fabric', {
        blocks: relevant,
        row: roads.row,
        typologies: d.lotMix.typologies,
        mixBasis: d.lotMix.mixBasis,
        parkingParams: toParkingParams(d.params),
      }, (res) => useStore.getState().setSub({ fabric: res.result, fabricStatus: 'done', error: undefined }),
      (error) => useStore.getState().setSub({ fabricStatus: 'error', error }));
    }, DEFAULTS.regenerateDelayMs);
    return () => clearTimeout(timer);
    // jobs and the mix are tracked by content so that unrelated edits do not regenerate.
  }, [on, roads, jobsKey, mixKey]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => () => { roadsRunner.current.dispose(); fabricRunner.current.dispose(); }, []);
}
