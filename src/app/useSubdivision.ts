import { asDrawn } from './decisionMarks.ts';
import { useEffect, useMemo, useRef } from 'react';
import { polygon, polygonArea } from '../geometry/index.ts';
import { outlineProblem } from '../geometry/outline.ts';
import { DEFAULTS } from './defaults.ts';
import { createRunner } from './runner.ts';
import { useStore } from './store.ts';
import { blockJobsOf, fabricAsked, LAID_OUT, roadsAsked, type BlockJob, type FabricResult } from './subdivide.ts';
import type { RoadResult } from '../generators/roads/index.ts';
import type { StoredBlock } from '../generators/lots/pieceCache.ts';
import { ENGINE, find, keep, keyOf, piecesOf, type ResultKind } from './finished.ts';

/**
 * The finished result for what is about to be asked, if there is one: the one the plan was saved with, or one already
 * worked out for the same inputs. A plan saved by an earlier Plot is shown as it was saved, and Check says so.
 */
export async function finishedFor(kind: ResultKind, ask: unknown) {
  const key = keyOf(kind, ask), { savedPlan, recalcRev } = useStore.getState();
  // Asked to work it out again: what is kept is passed over, once.
  if (asked[kind] !== recalcRev) { asked[kind] = recalcRev; return { key, had: undefined }; }
  const was = await find(savedPlan?.[kind]), had = was ?? (await find(key));
  if (was && was.key !== key) keep({ ...was, key, from: was.from ?? was.key });
  return { key, had };
}
/** The project has taken in the shares its blocks were cut to, and asks for the same plan by them from now on: it is found under that too. */
function alsoAs(roads: RoadResult, blocks: readonly BlockJob[], from: string, value: FabricResult) {
  const key = keyOf('fabric', fabricAsked(useStore.getState().doc, roads, blocks, value.designs)); if (key !== from) keep({ kind: 'fabric', key, value, from });
}
const asked: Record<ResultKind, number> = { roads: 0, fabric: 0, grading: 0, pieces: 0 };

/** In Subdivision mode: regenerate roads, then lots and parking per block, in workers. */
export function useSubdivision() {
  const doc = useStore((s) => s.doc);
  const liveStreets = useStore((s) => s.liveStreets);
  const live = useStore((s) => s.live);
  const roads = useStore((s) => s.sub.roads);
  const roadsDue = useStore((s) => !!s.sub.roadsDue);
  const rev = useStore((s) => s.rulesetRev), again = useStore((s) => s.recalcRev);
  const roadsRunner = useRef(createRunner());
  const fabricRunner = useRef(createRunner({ givesWay: true }));
  // The plan on screen came from what was kept: its finished blocks go to the worker with the next edit.
  const seed = useRef('');

  const on = doc.mode === 'subdivision';
  const ring = live ?? doc.boundary;
  const streets = liveStreets ?? doc.streets;
  const siteRules = doc.zones.rules;
  // Calling a street, a block or reserved land fixed, preferred or unknown moves nothing, so it does not redraw the plan.
  const streetKey = asDrawn(streets), landKey = asDrawn(doc.openSpace);
  // Street corners stay off a fixed block, so a block given another shape redraws the streets beside it.
  const shapes = doc.planned, shapeKey = useMemo(() => JSON.stringify(shapes.map((b) => b.ring)), [shapes]);

  // Roads (and blocks).
  useEffect(() => {
    const r = roadsRunner.current;
    const st = useStore.getState();
    // Nothing is laid out, measured or exported on a site that is not one piece of land. While a corner is being dragged the plan before it stays on show.
    const wrong = on && ring.length > 2 ? outlineProblem(ring) : null;
    if (wrong) {
      r.cancel();
      st.setSub({ status: 'error', error: wrong.text, fabricStatus: 'error', roadsDue: false, progress: undefined, ...(live ? {} : { roads: undefined, fabric: undefined, fabricStale: false, planKeys: {} }) });
      return;
    }
    if (!on || ring.length < 3 || polygonArea(polygon(ring)) < 1) {
      r.cancel();
      if (on) st.setSub({ status: 'idle', roads: undefined, fabric: undefined, fabricStatus: 'idle', roadsDue: false });
      return;
    }
    // An answer still to come for the earlier request is out of date from now on: ignore it, so the lots stay marked
    // out of date until this request's answer arrives (not only once the delay below has passed).
    r.cancel();
    st.setSub({ fabricStale: true, roadsDue: true, progress: undefined });
    let off = false;
    const timer = setTimeout(async () => {
      const ask = roadsAsked(useStore.getState().doc, { boundary: ring, streets });
      // Boundary and streets being dragged pass through many plans nobody asked to keep.
      const dragging = live !== null || liveStreets !== null, { key, had } = dragging ? { key: '', had: undefined } : await finishedFor('roads', ask);
      if (off) return;
      if (had) { useStore.getState().setSub({ planKeys: { roads: had.from ?? had.key } }); useStore.getState().applyRoads(had.value as RoadResult, 0); return; }
      st.setSub({ status: 'running' });
      r.run('roads', ask, (res) => { if (key) { keep({ kind: 'roads', key, value: res.result }); useStore.getState().setSub({ planKeys: { roads: key } }); } else useStore.getState().setSub({ planKeys: {} }); useStore.getState().applyRoads(res.result, res.wallMs); },
      (error) => useStore.getState().setSub({ status: 'error', error }));
    }, DEFAULTS.regenerateDelayMs);
    return () => { off = true; clearTimeout(timer); };
    // The site binding is read inside the timer; its inputs are listed here.
  }, [on, ring, streetKey, doc.zoningId, doc.accessId, doc.engineeringId, doc.settings, siteRules, doc.zones.id, rev, again, doc.survey, landKey, shapeKey, doc.lotMix.regular, doc.blockShares, doc.shapeFirst]);

  // Lots and parking for the blocks that have those programs.
  const jobs = useMemo<BlockJob[]>(() => {
    if (!on) return [];
    return blockJobsOf(doc);
  }, [on, doc]);

  const jobsKey = useMemo(() => JSON.stringify(jobs.map((j) => [j.id, j.polygon, j.program, j.binding, j.mix])), [jobs]);
  const mixKey = useMemo(() => JSON.stringify([doc.lotMix, doc.params, doc.maxLotDepth, doc.depthFixed, doc.oneTolerance, doc.allLand, doc.shapeFirst, doc.principles, doc.lotLineRoles, doc.handLots, doc.acceptedLots, doc.survey, doc.edges, doc.landEdges, doc.planned.map(({ keep: _k, mark: _m, why: _w, round: _r, ...p }) => p), doc.brief, doc.nearbyHomes, doc.centres.plan, doc.areaMixes, doc.designs, doc.programme?.again, doc.blockShares]), [doc.lotMix, doc.params, doc.maxLotDepth, doc.depthFixed, doc.oneTolerance, doc.allLand, doc.shapeFirst, doc.principles, doc.lotLineRoles, doc.handLots, doc.acceptedLots, doc.survey, doc.edges, doc.landEdges, doc.planned, doc.brief, doc.nearbyHomes, doc.centres.plan, doc.areaMixes, doc.designs, doc.programme?.again, doc.blockShares]);

  useEffect(() => {
    const r = fabricRunner.current;
    const st = useStore.getState();
    const relevant = jobs.filter((j) => LAID_OUT.includes(j.program));
    if (!on || !roads) { r.cancel(); return; }
    // One edit can change the streets and the lot settings together (a layout style does). Lots laid on the streets about
    // to be replaced would be drawn under the new ones and marked as finished, so wait, and drop any answer on its way.
    if (useStore.getState().sub.roadsDue) { r.cancel(); return; }
    if (relevant.length === 0) {
      r.cancel();
      st.setSub({ fabric: undefined, fabricStatus: 'idle', fabricStale: false });
      return;
    }
    st.setSub({ fabricStale: true });
    let off = false;
    const timer = setTimeout(async () => {
      const d = useStore.getState().doc;
      const ask = fabricAsked(d, roads, relevant, useStore.getState().sub.fabric?.designs);
      const { key, had } = await finishedFor('fabric', ask), planKeys = () => ({ ...useStore.getState().sub.planKeys, fabric: key });
      if (off) return;
      // An answer still to come for the layout this replaces would be drawn over it.
      if (had) { r.cancel(); if (had.by === ENGINE) seed.current = piecesOf(had.from ?? had.key); useStore.getState().setSub({ fabric: had.value as FabricResult, fabricStatus: 'done', fabricStale: false, error: undefined, progress: undefined, planKeys: { ...planKeys(), fabric: had.from ?? had.key }, laidOutBy: had.by }); return; }
      st.setSub({ fabricStatus: 'running', progress: undefined });
      const from = seed.current ? await find(seed.current) : undefined; seed.current = '';
      if (off) return;
      r.run('fabric', from?.by === ENGINE ? { ...ask, seed: from.value as StoredBlock[] } : ask, (res) => { keep({ kind: 'fabric', key, value: res.result }); if (res.pieces) keep({ kind: 'pieces', key: piecesOf(key), value: res.pieces }); useStore.getState().setSub({ fabric: res.result, fabricStatus: 'done', fabricStale: false, error: undefined, progress: undefined, planKeys: planKeys(), laidOutBy: ENGINE }); alsoAs(roads, relevant, key, res.result); },
      (error) => useStore.getState().setSub({ fabricStatus: 'error', error, progress: undefined }),
      (res) => useStore.getState().setSub({ fabric: res.result, fabricStatus: 'resolving', fabricStale: false, error: undefined, progress: undefined }),
      (lots) => useStore.getState().setSub({ progress: [...(useStore.getState().sub.progress ?? []), ...lots] }));
    }, DEFAULTS.regenerateDelayMs);
    return () => { off = true; clearTimeout(timer); };
    // jobs and the mix are tracked by content so that unrelated edits do not regenerate.
  }, [on, roads, roadsDue, jobsKey, mixKey, rev, again]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => () => { roadsRunner.current.dispose(); fabricRunner.current.dispose(); }, []);
}
