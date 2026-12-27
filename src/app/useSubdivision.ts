import { noStreetLand } from './pattern.ts';
import { usable } from './access.ts';
import { asDrawn } from './decisionMarks.ts';
import { useEffect, useMemo, useRef } from 'react';
import { polygon, polygonArea } from '../geometry/index.ts';
import { walk } from '../core/zones.ts';
import { DEFAULTS } from './defaults.ts';
import { bindingFor, blockMixOf, centrelinesOf } from './docmodel.ts';
import { toParkingParams } from './params.ts';
import { createRunner } from './runner.ts';
import { useStore } from './store.ts';
import { buildPrinciples, fixedStreetClass, noCornerLand, surveyGeneratorInputs, type BlockJob } from './subdivide.ts';

/** In Subdivision mode: regenerate roads, then lots and parking per block, in workers. */
export function useSubdivision() {
  const doc = useStore((s) => s.doc);
  const liveStreets = useStore((s) => s.liveStreets);
  const live = useStore((s) => s.live);
  const roads = useStore((s) => s.sub.roads);
  const roadsDue = useStore((s) => !!s.sub.roadsDue);
  const rev = useStore((s) => s.rulesetRev);
  const roadsRunner = useRef(createRunner());
  const fabricRunner = useRef(createRunner({ givesWay: true }));

  const on = doc.mode === 'subdivision';
  const ring = live ?? doc.boundary;
  const streets = liveStreets ?? doc.streets;
  const siteRules = doc.zones.rules;
  // Calling a street, a block or reserved land fixed, preferred or unknown moves nothing, so it does not redraw the plan.
  const streetKey = asDrawn(streets), landKey = asDrawn(doc.openSpace);

  // Roads (and blocks).
  useEffect(() => {
    const r = roadsRunner.current;
    const st = useStore.getState();
    if (!on || ring.length < 3 || polygonArea(polygon(ring)) < 1) {
      r.cancel();
      if (on) st.setSub({ status: 'idle', roads: undefined, fabric: undefined, fabricStatus: 'idle', roadsDue: false });
      return;
    }
    // An answer still to come for the earlier request is out of date from now on: ignore it, so the lots stay marked
    // out of date until this request's answer arrives (not only once the delay below has passed).
    r.cancel();
    st.setSub({ fabricStale: true, roadsDue: true, progress: undefined });
    const timer = setTimeout(() => {
      st.setSub({ status: 'running' });
      const cur = useStore.getState().doc;
      const binding = bindingFor(cur, doc.zones.id);
      const sv = surveyGeneratorInputs(cur.survey, fixedStreetClass(cur));
      r.run('roads', {
        site: polygon(ring),
        streets: [...centrelinesOf(streets), ...sv.fixedStreets],
        binding,
        minBlockArea: DEFAULTS.minBlockArea,
        exclusions: sv.exclusions,
        keepOut: noCornerLand(cur), stopAt: noStreetLand(cur),
        regular: cur.lotMix.regular,
      }, (res) => useStore.getState().applyRoads(res.result, res.wallMs),
      (error) => useStore.getState().setSub({ status: 'error', error }));
    }, DEFAULTS.regenerateDelayMs);
    return () => clearTimeout(timer);
    // The site binding is read inside the timer; its inputs are listed here.
  }, [on, ring, streetKey, doc.zoningId, doc.accessId, doc.engineeringId, doc.settings, siteRules, doc.zones.id, rev, doc.survey, landKey, doc.lotMix.regular]);

  // Lots and parking for the blocks that have those programs.
  const jobs = useMemo<BlockJob[]>(() => {
    if (!on) return [];
    return [...walk(doc.zones)].filter((w) => w.node.kind === 'block').map(({ node }) => ({
      id: node.id,
      name: node.name,
      polygon: node.geometry,
      program: node.program?.kind,
      binding: bindingFor(doc, node.id),
      ...(blockMixOf(node) ? { mix: blockMixOf(node)! } : {}),
    }));
  }, [on, doc]);

  const jobsKey = useMemo(() => JSON.stringify(jobs.map((j) => [j.id, j.polygon, j.program, j.binding, j.mix])), [jobs]);
  const mixKey = useMemo(() => JSON.stringify([doc.lotMix, doc.params, doc.maxLotDepth, doc.principles, doc.lotLineRoles, doc.handLots, doc.acceptedLots, doc.survey, doc.edges, doc.landEdges, doc.planned.map(({ keep: _k, mark: _m, why: _w, ...p }) => p), doc.brief, doc.nearbyHomes, doc.centres.plan]), [doc.lotMix, doc.params, doc.maxLotDepth, doc.principles, doc.lotLineRoles, doc.handLots, doc.acceptedLots, doc.survey, doc.edges, doc.landEdges, doc.planned, doc.brief, doc.nearbyHomes, doc.centres.plan]);

  useEffect(() => {
    const r = fabricRunner.current;
    const st = useStore.getState();
    const relevant = jobs.filter((j) => j.program === 'lot_fabric' || j.program === 'surface_parking' || j.program === 'open_space');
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
    const timer = setTimeout(() => {
      st.setSub({ fabricStatus: 'running', progress: undefined });
      const d = useStore.getState().doc;
      r.run('fabric', {
        blocks: relevant,
        row: roads.row,
        typologies: d.lotMix.typologies,
        mixBasis: d.lotMix.mixBasis,
        parkingParams: toParkingParams(d.params),
        maxLotDepth: d.maxLotDepth ?? undefined,
        lotDepth: DEFAULTS.lotDepth,
        maxDepthRatio: DEFAULTS.maxDepthRatio,
        regular: d.lotMix.regular,
        principles: buildPrinciples(d, roads),
        ...(() => { const sv = surveyGeneratorInputs(d.survey, fixedStreetClass(d)); return { exclusions: sv.exclusions, buildingKeepClear: sv.buildingKeepClear, parkingExclusions: sv.parkingExclusions }; })(),
        lotLineOverrides: d.lotLineRoles, hand: d.handLots, accepted: d.acceptedLots,
        access: usable(d.accessPoints),
      }, (res) => useStore.getState().setSub({ fabric: res.result, fabricStatus: 'done', fabricStale: false, error: undefined, progress: undefined }),
      (error) => useStore.getState().setSub({ fabricStatus: 'error', error, progress: undefined }),
      (res) => useStore.getState().setSub({ fabric: res.result, fabricStatus: 'resolving', fabricStale: false, error: undefined, progress: undefined }),
      (lots) => useStore.getState().setSub({ progress: [...(useStore.getState().sub.progress ?? []), ...lots] }));
    }, DEFAULTS.regenerateDelayMs);
    return () => clearTimeout(timer);
    // jobs and the mix are tracked by content so that unrelated edits do not regenerate.
  }, [on, roads, roadsDue, jobsKey, mixKey, rev]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => () => { roadsRunner.current.dispose(); fabricRunner.current.dispose(); }, []);
}
