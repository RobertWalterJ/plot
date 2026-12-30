import { useEffect, useMemo, useRef, useState } from 'react';
import { useTurnShown } from './turnRun.ts';
import { Circle, Group, Layer, Line, Shape, Stage, Star, Text } from 'react-konva';
import type Konva from 'konva';
import { labelPoint, pointInRing, polygon, type Pt } from '../geometry/index.ts';
import { bindingFor, moveStreetNode, planTypes } from './docmodel.ts';
import { DEFAULTS } from './defaults.ts';
import { drawScene, screenToWorld, worldToScreen } from './draw.ts';
import { chooseBasemap, drawBasemap, onTileLoaded, visibleTiles } from './basemap.ts';
import { isGeoreferenced } from '../geo/crs.ts';
import { drawCandidates, drawReference } from './drawSurvey.ts';
import { drawConstraints } from './drawConstraints.ts';
import { drawAccessPoints, drawClosures, drawLotLineRoles } from './drawAccess.ts';
import { centreName, planCentres, walkAreas } from './centres.ts';
import { pointFamily, pointLabel } from './planPoints.ts';
import { straightRing } from './drawnBlocks.ts';
import { plansNeighbourhood } from './neighbourhood.ts';
import { centrePlaces, neighbourhoodRule } from '../principles/centres.ts';
import { drawHousesBeside, drawWalkArea } from './drawCentres.ts';
import { parkHa, planParks } from './parksPlan.ts';
import { snapToGraph } from '../principles/network.ts';
import { suggestAccess, keptLand } from './access.ts';
import { effectiveChoice } from '../survey/state.ts';
import { drawDrawing } from './drawDrawing.ts';
import { useFormalSheet } from './useSheet.ts';
import { drawSubdivision, type SubScene } from './drawSub.ts';
import { housesOf } from '../principles/houses.ts';
import { routeStreets, STREET_SCALE, streetPlanOf } from './streetModel.ts';
import { drawTerrain } from './drawTerrain.ts';
import { drawLid } from './drawLid.ts';
import { useLidPlaces } from './panels/LidPanel.tsx';
import { SPOT_SCALE, nearestSpot } from './drawGrading.ts';
import { arcThrough } from './arc.ts';
import { pickZone, snapNodes, snapSegments, snapToSegments } from './streets.ts';
import { closestOnSegment } from './edges.ts';
import { pickStreet } from './contextMenu.ts';
import { LotHandles } from './LotHandles.tsx';
import { blockSitePlan } from './blockSitePlan.ts';
import { drawMeasure } from './drawMeasure.ts';
import { drawingSegments, measureSnap, ringSegments, type MeasureSnap, type MeasureState, type Segment } from './measure.ts';
import { gridStepFor, snapPoint, type SnapResult } from './snap.ts';
import { boundsFit, fitInsets, resolveLotColour, useStore } from './store.ts';
import { colours, typologyFill } from './theme.ts';
import { housesLines } from './siteSides.ts';
import { drawHazards } from './drawHazards.ts';
import { hazardsOf } from './hazards.ts';
import { drawSurroundings } from './drawSurroundings.ts';
import { pointInPolygon } from '../geometry/index.ts';
import { decisionsOf } from './decisions.ts';
import { useUi } from './uiStore.ts';
import { viewById } from './views.ts';

/** Press and hold this long for the menu (ms). */
const HOLD_MS = 500;

const nice = (n: number) => {
  const pow = Math.pow(10, Math.floor(Math.log10(n)));
  for (const m of [1, 2, 5, 10]) if (m * pow >= n) return m * pow;
  return 10 * pow;
};

/** A block with more corners than this is reshaped by drawing it again. */
const MOST_CORNERS = 24;

export function Canvas() {
  const box = useRef<HTMLDivElement>(null);
  const store = useStore;
  const doc = useStore((s) => s.doc);
  const live = useStore((s) => s.live);
  const drawing = useStore((s) => s.drawing);
  const selection = useStore((s) => s.selection);
  const view = useStore((s) => s.view);
  const viewport = useStore((s) => s.viewport);
  const gridOn = useStore((s) => s.gridOn);
  const optionIndex = useStore((s) => s.optionIndex);
  const gen = useStore((s) => s.gen);
  const sub = useStore((s) => s.sub);
  const streetDraft = useStore((s) => s.streetDraft);
  const lotTool = useStore((s) => s.lotTool);
  const liveStreets = useStore((s) => s.liveStreets);
  const lotChoice = useStore((s) => s.lotColour);
  const streetVia = useStore((s) => s.streetVia);
  const streetCurve = useStore((s) => s.streetCurve);
  const placingStation = useStore((s) => s.placingStation);
  const placingAccess = useStore((s) => s.placingAccess);
  const placingBlock = useStore((s) => s.placingBlock);
  const showHazards = useUi((s) => s.showHazards), hazards = useMemo(() => (showHazards ? hazardsOf(doc) : null), [showHazards, doc.boundary, doc.hazards, doc.zoningId, doc.principles.planting]);
  const blockDraft = useStore((s) => s.blockDraft), liveBlock = useStore((s) => s.liveBlock);
  const lidPlaces = useLidPlaces();
  const terrain = useStore((s) => s.terrain);
  const grade = useStore((s) => s.grade);
  const terrainView = useUi((s) => s.terrainView);
  const gradingShow = useUi((s) => s.gradingShow);
  const theme = useUi((s) => s.theme);
  const showNumbers = useUi((s) => s.showNumbers);
  const showEnvelopes = useUi((s) => s.showEnvelopes);
  const showCentrelines = useUi((s) => s.showCentrelines);
  const showEdgeDims = useUi((s) => s.showEdgeDims);
  const showBlockLabels = useUi((s) => s.showBlockLabels);
  const showHouses = useUi((s) => s.showHouses);
  const floorShown = useUi((s) => s.floorShown), turnShown = useTurnShown();
  const step = useUi((s) => s.step);
  // Streets and lots draw first. Houses, street parts and landscaping are worked out once that is on screen, and draw right after.
  const [detailFor, setDetailFor] = useState<unknown>(null);
  const close = view.scale >= STREET_SCALE, detailed = close && detailFor === (sub.fabric ?? null) && !!sub.roads;
  useEffect(() => {
    if (!close || !showHouses || detailed || sub.fabricStale || !sub.roads) return;
    let timer = 0;
    const frame = requestAnimationFrame(() => { timer = window.setTimeout(() => {
      const { doc: d, sub: now } = store.getState();
      if (!now.roads) return;
      housesOf(now.fabric?.lots ?? []);
      streetPlanOf(d, now.roads, now.fabric ?? null, planParks(d, now.roads, now.fabric)?.ways);
      setDetailFor(now.fabric ?? null);
    }, 0); });
    return () => { cancelAnimationFrame(frame); clearTimeout(timer); };
  }, [close, showHouses, detailed, sub.fabric, sub.fabricStale, sub.roads]); // eslint-disable-line react-hooks/exhaustive-deps
  const [hoverEdge, setHoverEdge] = useState<number | null>(null);
  const [hoverBlock, setHoverBlock] = useState<string | undefined>(undefined);
  const viewId = useUi((s) => s.view);
  const highlight = useUi((s) => s.highlight);
  const places = useUi((s) => s.places), redesign = useUi((s) => s.redesign);
  const [fontTick, setFontTick] = useState(0);
  const activeView = viewById(viewId);
  const formal = useFormalSheet();
  const sheetDrawing = formal && formal.error === undefined ? formal.screen : null;
  const fullSheet = useUi((s) => s.sheetOptions.fullSheet);
  const measure = useUi((s) => s.measure);
  const fitTick = useUi((s) => s.fitTick);
  // Fit the page to the view when a sheet first shows or changes size; back to the site when it goes.
  const ext = sheetDrawing?.extents;
  const fitKey = ext ? `${viewId}|${fitTick}|${ext.min.x}|${ext.min.y}|${ext.max.x}|${ext.max.y}` : '';
  const lastFit = useRef('');
  useEffect(() => {
    if (!ext || viewport.w === 0) { if (lastFit.current && !ext) { lastFit.current = ''; store.getState().fit(); } return; }
    if (lastFit.current === fitKey) return;
    lastFit.current = fitKey;
    store.getState().setView(boundsFit([ext.min, ext.max, { x: ext.min.x, y: ext.max.y }, { x: ext.max.x, y: ext.min.y }], viewport.w, viewport.h, fitInsets(viewport.w, viewport.h)));
  }, [fitKey, viewport.w, viewport.h]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (fitTick && !ext) store.getState().fit(); }, [fitTick]); // eslint-disable-line react-hooks/exhaustive-deps
  const subMode = doc.mode === 'subdivision';
  const streets = liveStreets ?? doc.streets;
  const closed = useMemo(() => streets.flatMap((s) => { const r = sub.roads?.roads.find((x) => x.id === s.id); return s.closures ? [{ closures: s.closures, points: !liveStreets && r ? r.centreline : s.points, width: r?.width ?? 20 }] : []; }), [streets, liveStreets, sub.roads]);
  const smooth = useMemo(() => new Map((sub.roads?.roads ?? []).map((r) => [r.id, r.centreline])), [sub.roads]);
  const [hover, setHover] = useState<SnapResult | null>(null);
  const pan = useRef<{ x: number; y: number; ox: number; oy: number; moved: boolean; button: number; lx: number; ly: number } | null>(null);
  const gis = useStore((s) => s.gis);
  const placeMap = useStore((s) => s.placeMap);
  const basemap = useUi((s) => s.basemap);
  const showSurroundings = useUi((s) => s.showSurroundings);
  const showReference = useUi((s) => s.showReference);
  const surveyShow = useUi((s) => s.surveyShow);
  const surveyFocus = useUi((s) => s.surveyFocus);
  const [, setTileTick] = useState(0);
  useEffect(() => { onTileLoaded(() => setTileTick((n) => n + 1)); return () => onTileLoaded(null); }, []);

  void theme; void fontTick; void grade; void gradingShow;
  const terrainOverlay = terrainView.on && !!terrain.result && !sheetDrawing;
  const KC = colours();
  const RED = KC.red, INK = KC.ink, BG = KC.bg;
  // Suggestions are drawn only while the Access points section is open (SPEC 4.4).
  const accessOpen = useUi((s) => !!s.more.access);
  const accessSuggestions = useMemo(() => (accessOpen ? suggestAccess(doc.boundary, doc.reference, doc.survey, doc.accessPoints, doc.surroundings, keptLand(doc.openSpace)) : []), [accessOpen, doc.boundary, doc.reference, doc.survey, doc.accessPoints, doc.surroundings, doc.openSpace]);
  // How settled things are is marked only while the Decisions section is open: solid is fixed, dashed preferred, dotted with a question mark unknown.
  const decisionsOpen = useUi((s) => !!s.more.decisions && s.step === 3) && subMode && !sheetDrawing;
  const decisions = useMemo(() => (decisionsOpen ? decisionsOf(doc).filter((r) => r.state !== 'open' && r.kind !== 'point') : []), [decisionsOpen, doc.streets, doc.planned, doc.openSpace, doc.accessPoints]);
  const selectedLot = subMode && selection.lot ? sub.fabric?.lots.find((l) => l.id === selection.lot) : undefined;
  const ring = live ?? doc.boundary;
  const layout = subMode ? null : gen.result?.options[optionIndex] ?? null;
  const blocks = doc.zones.children.filter((c) => c.kind === 'block');
  const needsAttention = subMode
    ? (sub.fabric?.lots.some((l) => l.status === 'relief') ?? false) || blocks.some((b) => bindingFor(doc, b.id).mode === 'flex')
    : (layout?.violations.length ?? 0) > 0;
  const lotColour = resolveLotColour(lotChoice, needsAttention);
  const isolateOn = useUi((s) => s.isolate);
  const isolateSet = useMemo(() => {
    if (!isolateOn || !subMode || !sub.fabric) return null;
    const f = sub.fabric;
    if (selection.lot) { const l = f.lots.find((x) => x.id === selection.lot); return l ? { lots: [l], polys: [], massings: [] } : null; }
    if (selection.massing !== undefined) { const m = f.massings[selection.massing]; return m ? { lots: [], polys: [m.polygon], massings: [m] } : null; }
    if (selection.remnant !== undefined) { const r = f.remnants[selection.remnant]; return r ? { lots: [], polys: [r.polygon], massings: [] } : null; }
    if (selection.zone && selection.zone !== doc.zones.id) {
      const b = blocks.find((x) => x.id === selection.zone);
      return b ? { lots: f.lots.filter((l) => l.blockId === b.id), polys: [], massings: f.massings.filter((m) => m.blockId === b.id) } : null;
    }
    return null;
  }, [isolateOn, subMode, sub.fabric, selection, doc.zones, blocks]);
  const gridStep = gridStepFor(view.scale, DEFAULTS.gridTargetPx);
  const flexLots = useMemo(() => {
    if (!subMode || !sub.fabric) return new Set<string>();
    const flexBlocks = new Set(blocks.filter((b) => bindingFor(doc, b.id).mode === 'flex').map((b) => b.id));
    return new Set(sub.fabric.lots.filter((l) => flexBlocks.has(l.blockId)).map((l) => l.id));
  }, [subMode, sub.fabric, doc]); // eslint-disable-line react-hooks/exhaustive-deps

  // Redraw once the mono font has loaded, so labels measure correctly.
  useEffect(() => {
    if (typeof document === 'undefined' || !document.fonts) return;
    void Promise.all([document.fonts.load('11px "Space Mono"'), document.fonts.load('700 11px "Space Mono"')]).then(() => setFontTick((n) => n + 1));
  }, []);

  useEffect(() => {
    const el = box.current!;
    const ro = new ResizeObserver(() => store.getState().setViewport(el.clientWidth, el.clientHeight));
    ro.observe(el);
    store.getState().setViewport(el.clientWidth, el.clientHeight);
    return () => ro.disconnect();
  }, [store]);

  const violated = useMemo(() => {
    const ids = new Set<string>();
    if (lotColour === 'status' && layout) for (const v of layout.violations) ids.add(v.geometryRef);
    return ids;
  }, [lotColour, layout]);

  const snapCtx = (nodes: readonly Pt[], anchor: Pt | undefined, shift: boolean) => ({
    nodes, scale: view.scale, tolerancePx: DEFAULTS.snapTolerancePx, gridOn, gridStep, shift,
    angleStepDeg: DEFAULTS.angleStepDeg, anchor,
  });

  /** Snap for street nodes: nodes first, then the site edge and other streets. */
  const snapStreet = (w: Pt, skipId: string | undefined, anchor: Pt | undefined, shift: boolean) => {
    const r = snapPoint(w, snapCtx(snapNodes(doc.boundary, doc.streets, skipId), anchor, shift));
    if (r.kind !== 'none') return r.pt;
    return snapToSegments(w, snapSegments(doc.boundary, doc.streets, skipId), DEFAULTS.snapTolerancePx / view.scale) ?? r.pt;
  };

  // What measuring snaps to: the lines of the plan on screen, whichever view that is.
  const measuring = !!measure;
  const segments = useMemo<Segment[]>(() => {
    if (!measuring) return [];
    if (sheetDrawing) return drawingSegments(sheetDrawing);
    const f = subMode ? sub.fabric : undefined, rings: (readonly Pt[])[] = [doc.boundary];
    if (f) {
      rings.push(...f.lots.map((l) => l.polygon.outer), ...f.remnants.map((r) => r.polygon.outer), ...f.massings.map((m) => m.polygon.outer), ...f.openSpace.map((p) => p.outer), ...f.walkways.flatMap((w) => w.polygon.map((p) => p.outer)), ...f.lanes.flatMap((l) => l.polygon.map((p) => p.outer)));
      for (const b of f.placed ?? []) rings.push(...(b.plan || b.town || b.shops || b.flats ? (blockSitePlan(b, []).buildings ?? []).map((x) => x.footprint.outer) : []));
    }
    if (subMode) for (const p of sub.roads?.row ?? []) rings.push(p.outer, ...p.holes);
    if (layout) rings.push(...layout.stalls.map((s) => s.ring));
    return ringSegments(rings);
  }, [measuring, sheetDrawing, subMode, sub.fabric, sub.roads, doc.boundary, layout]);
  const [aim, setAim] = useState<MeasureSnap | null>(null);
  useEffect(() => { if (!measuring) setAim(null); }, [measuring]);
  const snapMeasure = (w: Pt, m: MeasureState): MeasureSnap => measureSnap(w, m.points.length >= 3 ? [...segments, [m.points[0]!, m.points[0]!]] : segments, DEFAULTS.snapTolerancePx / view.scale, m.points[m.points.length - 1]);
  const addMeasurePoint = (w: Pt) => {
    const m = useUi.getState().measure, set = useUi.getState().setMeasure;
    if (!m || m.done) { set({ points: [snapMeasure(w, { points: [], closed: false, done: false }).pt], closed: false, done: false }); return; }
    const p = snapMeasure(w, m).pt, last = m.points[m.points.length - 1], first = m.points[0], same = (a: Pt | undefined) => !!a && Math.hypot(a.x - p.x, a.y - p.y) * view.scale < 1;
    if (same(last)) { if (m.points.length > 1) set({ ...m, done: true }); return; }
    set(m.points.length >= 3 && same(first) ? { ...m, closed: true, done: true } : { ...m, points: [...m.points, p] });
  };

  // Neighbourhood centres, and the walk to them where it is asked for.
  const showWalkArea = useUi((s) => s.showWalkArea);
  const centres = useMemo(() => (step >= 3 && !sub.fabricStale ? planCentres(doc, sub.roads, sub.fabric) : null), [step, doc, sub.roads, sub.fabric, sub.fabricStale]);
  const marks = useMemo(() => centres?.centres ?? (step >= 3 && sub.fabricStale && plansNeighbourhood(doc) ? centrePlaces(doc.planned.map((p) => ({ use: p.use, polygon: { outer: p.ring, holes: [] } })), neighbourhoodRule('park.min').value) : []), [centres, step, doc, sub.fabricStale]);
  const sides = useMemo(() => housesLines({ boundary: ring, besideHouses: doc.besideHouses }), [ring, doc.besideHouses]);
  const walkLines = useMemo(() => (centres && showWalkArea ? walkAreas(centres) : []), [centres, showWalkArea]);
  const showGreenRoute = useUi((s) => s.showGreenRoute), parks = useMemo(() => (step >= 3 && !sub.fabricStale ? planParks(doc, sub.roads, sub.fabric) : null), [step, doc, sub.roads, sub.fabric, sub.fabricStale]);
  // Solid where the route has a path of its own beside the street.
  const routeParts = useMemo(() => { const on = parks?.route && sub.roads ? routeStreets(doc, sub.roads, sub.fabric ?? null, parks.ways)?.streets : undefined; return parks?.route?.parts.map((p) => (p.street !== undefined && on?.get(p.street)?.kind === 'path' ? { ...p, kind: 'path' } : p)); }, [parks, doc, sub.roads, sub.fabric]);
  /** A park is labelled with its type in the municipality and its size. */
  const placedNamed = useMemo(() => (sub.fabric?.placed ?? []).map((b) => { const k = parks?.parks.find((x) => x.polygon === b.polygon); const size = k && parkHa(k.area); return k ? { ...b, names: [...(k.type ? [[k.type.label, size!], [...k.type.label.split(' '), size!]] : []), ['Park', size!], ['Park']] } : b; }), [parks, sub.fabric]);
  const busyTool = !!(drawing || streetDraft || placingStation || placingAccess || placingBlock || blockDraft || lotTool || placeMap || gis);
  // The placed block that is selected can be reshaped by its corners. One with a curved outline has too many to drag.
  const chosen = selection.remnant !== undefined ? sub.fabric?.remnants[selection.remnant]?.planned : undefined, own = doc.planned.find((p) => p.id === chosen);
  const outline = useMemo(() => (own ? straightRing(own.ring) : null), [own]);
  const editing = own && outline && outline.length <= MOST_CORNERS ? { id: own.id, ring: outline } : null;
  /** Right-click or press and hold: pick what is under the pointer and offer what can be done with it. */
  const openMenu = (clientX: number, clientY: number) => {
    const r = box.current!.getBoundingClientRect(), w = screenToWorld({ x: clientX - r.left, y: clientY - r.top }, view), ui = useUi.getState(), st = store.getState();
    pan.current = null;
    if (busyTool) return;
    if (ui.measure && !ui.measure.done && ui.measure.points.length > 1) { ui.setMeasure({ ...ui.measure, done: true }); return; }
    if (subMode) {
      const f = sub.fabric, hit = pickZone(w, f?.lots ?? [], doc.zones.children, f?.remnants ?? [], f?.massings ?? []);
      const street = hit.lot || hit.massing !== undefined || hit.remnant !== undefined ? undefined : pickStreet(w, sub.roads?.roads ?? []);
      st.select(street ? { street } : { lot: hit.lot?.id, zone: hit.block?.id, remnant: hit.remnant, massing: hit.massing });
    } else {
      const stall = layout?.stalls.find((x) => pointInRing(w, x.ring));
      st.select(stall ? { stall: stall.id } : {});
    }
    ui.setContext({ x: clientX, y: clientY, at: w });
  };
  const hold = useRef<{ timer: ReturnType<typeof setTimeout>; x: number; y: number } | null>(null);
  const letGo = () => { if (hold.current) clearTimeout(hold.current.timer); hold.current = null; };

  const pointer = (e: Konva.KonvaEventObject<MouseEvent>) => {
    const p = e.target.getStage()!.getPointerPosition()!;
    return { x: p.x, y: p.y };
  };

  const onMouseDown = (e: Konva.KonvaEventObject<MouseEvent>) => {
    const p = pointer(e);
    pan.current = { x: p.x, y: p.y, ox: view.ox, oy: view.oy, moved: false, button: e.evt.button, lx: p.x, ly: p.y };
    if (e.evt.button === 1) e.evt.preventDefault();
  };

  const onMouseMove = (e: Konva.KonvaEventObject<MouseEvent>) => {
    const p = pointer(e);
    const d = pan.current;
    if (d) {
      const dx = p.x - d.x, dy = p.y - d.y;
      if (d.moved || Math.hypot(dx, dy) > 4 || d.button === 1) {
        d.moved = true;
        if (store.getState().placeMap) {
          // Placing on the map: the drag moves the site over the map instead of panning.
          store.getState().placeMove({ x: (p.x - d.lx) / view.scale, y: -(p.y - d.ly) / view.scale });
          d.lx = p.x; d.ly = p.y;
          return;
        }
        store.getState().setView({ ...view, ox: d.ox + dx, oy: d.oy + dy });
        return;
      }
    }
    if (measure) {
      if (!measure.done) setAim(snapMeasure(screenToWorld(p, view), measure));
    } else if (drawing) {
      const w = screenToWorld(p, view);
      setHover(snapPoint(w, snapCtx(drawing, drawing[drawing.length - 1], e.evt.shiftKey)));
    } else if (streetDraft) {
      const w = screenToWorld(p, view);
      setHover({ pt: snapStreet(w, undefined, streetDraft[streetDraft.length - 1], e.evt.shiftKey), kind: 'none' });
    } else if (blockDraft) {
      setHover({ pt: snapStreet(screenToWorld(p, view), undefined, blockDraft.points[blockDraft.points.length - 1], e.evt.shiftKey), kind: 'none' });
    } else if (!sheetDrawing) {
      // Edge lengths and block labels show under the pointer, so the plan stays quiet.
      let edge: number | null = null;
      if (ring.length >= 3) {
        const sr = ring.map((q) => worldToScreen(q, view));
        let best = 8;
        sr.forEach((a, i) => {
          const b = sr[(i + 1) % sr.length]!;
          const dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy;
          const t = l2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2));
          const dist = Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
          if (dist < best) { best = dist; edge = i; }
        });
      }
      setHoverEdge((cur) => (cur === edge ? cur : edge));
      if (subMode) {
        const w = screenToWorld(p, view);
        const b = blocks.find((x) => pointInRing(w, x.geometry.outer));
        setHoverBlock((cur) => (cur === b?.id ? cur : b?.id));
      }
    }
  };

  const onMouseUp = (e: Konva.KonvaEventObject<MouseEvent>) => {
    const d = pan.current;
    pan.current = null;
    if (!d || d.moved || d.button !== 0) return;
    const st = store.getState();
    const w = screenToWorld(pointer(e), view);
    if (useUi.getState().measure) {
      addMeasurePoint(w);
    } else if (st.placingStation) {
      st.placeStation(w);
    } else if (st.placingAccess) {
      st.placeAccess(w);
    } else if (st.placingBlock) {
      st.placeBlockAt(w);
    } else if (st.lotTool) {
      st.lotToolAt(w);
    } else if (st.blockDraft) {
      const pts = st.blockDraft.points, first = pts[0];
      if (pts.length >= 3 && (e.evt.detail >= 2 || Math.hypot(w.x - first!.x, w.y - first!.y) * view.scale <= DEFAULTS.snapTolerancePx)) { setHover(null); st.finishBlock(); return; }
      st.addBlockPoint(snapStreet(w, undefined, pts[pts.length - 1], e.evt.shiftKey));
    } else if (st.streetDraft) {
      if (e.evt.detail >= 2) { setHover(null); st.finishStreet(); return; }
      const draft = st.streetDraft;
      st.placeStreetPoint(snapStreet(w, undefined, draft[draft.length - 1], e.evt.shiftKey), e.evt.altKey);
    } else if (st.drawing) {
      const s = snapPoint(w, snapCtx(st.drawing, st.drawing[st.drawing.length - 1], e.evt.shiftKey));
      if (s.kind === 'node' && s.nodeIndex === 0 && st.drawing.length >= 3) {
        setHover(null);
        st.closeDrawing();
      } else if (s.kind !== 'node') {
        st.addDrawingPoint(s.pt);
      }
    } else if (st.doc.boundary.length === 0) {
      st.startDrawing();
      const s = snapPoint(w, snapCtx([], undefined, false));
      st.addDrawingPoint(s.pt);
    } else if (st.doc.mode === 'subdivision') {
      const gr = st.grade.run?.result;
      const ui = useUi.getState();
      if (ui.view === 'grading' && gr && ui.gradingShow.spots && view.scale >= SPOT_SCALE) {
        const si = nearestSpot(gr, w, 8 / view.scale);
        if (si >= 0) { st.select({ spot: si }); return; }
      }
      const hit = pickZone(w, st.sub.fabric?.lots ?? [], st.doc.zones.children, st.sub.fabric?.remnants ?? [], st.sub.fabric?.massings ?? []);
      st.select({ lot: hit.lot?.id, zone: hit.block?.id, remnant: hit.remnant, massing: hit.massing });
    } else {
      const lay = st.gen.result?.options[st.optionIndex];
      const stall = lay?.stalls.find((x) => pointInRing(w, x.ring));
      st.select(stall ? { stall: stall.id } : {});
    }
  };

  const onWheel = (e: Konva.KonvaEventObject<WheelEvent>) => {
    e.evt.preventDefault();
    const p = pointer(e as unknown as Konva.KonvaEventObject<MouseEvent>);
    const k = Math.exp(-e.evt.deltaY * 0.0015);
    const scale = Math.max(DEFAULTS.minScale, Math.min(DEFAULTS.maxScale, view.scale * k));
    const r = scale / view.scale;
    store.getState().setView({ scale, ox: p.x - (p.x - view.ox) * r, oy: p.y - (p.y - view.oy) * r });
  };

  const screenRing = ring.map((p) => worldToScreen(p, view));
  // The longest round length that fits beside the results.
  const barLen = nice(150 / view.scale) * view.scale > 150 ? nice(60.001 / view.scale) : nice(150 / view.scale);

  return (
    <div className="canvas" ref={box} data-testid="canvas"
      onContextMenu={(e) => { e.preventDefault(); if (!useUi.getState().context) openMenu(e.clientX, e.clientY); }}
      onTouchStart={(e) => { letGo(); const t = e.touches[0]; if (e.touches.length === 1 && t) hold.current = { x: t.clientX, y: t.clientY, timer: setTimeout(() => { letGo(); if (!useUi.getState().context) openMenu(t.clientX, t.clientY); }, HOLD_MS) }; }}
      onTouchMove={(e) => { const t = e.touches[0]; if (hold.current && t && Math.hypot(t.clientX - hold.current.x, t.clientY - hold.current.y) > 10) letGo(); }}
      onTouchEnd={letGo}
    >
      {viewport.w > 0 && (
        <Stage
          width={viewport.w}
          height={viewport.h}
          onMouseDown={onMouseDown}
          onMouseMove={onMouseMove}
          onMouseUp={onMouseUp}
          onMouseLeave={() => { pan.current = null; setHover(null); setHoverEdge(null); setHoverBlock(undefined); }}
          onWheel={onWheel}
          style={{ cursor: measure || drawing || lotTool || streetDraft || placingStation || placingAccess || placingBlock || blockDraft || doc.boundary.length === 0 ? 'crosshair' : 'default' }}
        >
          <Layer listening={false}>
            <Shape
              listening={false}
              sceneFunc={(ctx) => {
                const g = (ctx as unknown as { _context: CanvasRenderingContext2D })._context;
                const scene: SubScene | null = subMode ? {
                  overMap: basemap.on && isGeoreferenced(doc.georef), marks: marks.map((c) => c.at),
                  w: viewport.w, h: viewport.h,
                  blocks: blocks.map((b) => ({ id: b.id, polygon: b.geometry, program: b.program?.kind, name: b.name })),
                  lots: sub.fabric?.lots ?? [],
                  // While lots are being cut, the parks, pond and other blocks already show where they now go.
                  remnants: sub.fabricStale ? [...(sub.fabric?.remnants ?? []).filter((r) => !r.planned), ...doc.planned.map((p) => ({ polygon: { outer: p.ring, holes: [] }, use: p.use }))] : sub.fabric?.remnants ?? [],
                  placed: sub.fabricStale ? [] : placedNamed,
                  greenRoute: showGreenRoute && !gis && !drawing && !sheetDrawing ? routeParts : undefined,
                  parkPaving: sub.fabricStale ? [] : sub.fabric?.parkPaving ?? [],
                  // Graded, a berm is in the ground's own contours: the planting's outline of it would double them.
                  parkPlanting: viewId === 'grading' && grade.run?.result ? (sub.fabric?.parkPlanting ?? []).map((p) => ({ ...p, berms: [] })) : sub.fabric?.parkPlanting ?? [],
                  liveWork: sub.fabric?.liveWork ?? [],
                  parking: sub.fabric?.parking ?? [],
                  row: sub.roads?.row ?? [],
                  streetPlan: showHouses && sub.roads && !sub.fabricStale && detailed ? streetPlanOf(doc, sub.roads, sub.fabric ?? null, parks?.ways) : undefined,
                  streets,
                  smooth,
                  bulbs: sub.roads?.bulbs,
                  typologyIndex: new Map(planTypes(doc).map((t, i) => [t.id, i])),
                  colourBy: lotColour,
                  selectedLot: selection.lot,
                  selectedRemnant: selection.remnant,
                  selectedMassing: selection.massing,
                  selectedStall: selection.stall,
                  flexLots, highlight: new Set(highlight), isolate: isolateSet,
                  showNumbers: showNumbers && viewId !== 'grading', showEnvelopes, showCentrelines, showBlockLabels, showHouses: showHouses && detailed, hoverBlock, floorShown, turnShown,
                  walkways: sub.fabric?.walkways ?? [],
                  lanes: sub.fabric?.lanes ?? [],
                  openSpace: sub.fabric?.openSpace ?? [],
                  massings: sub.fabric?.massings ?? [],
                  gradient: sub.fabric?.gradient ?? null,
                  station: doc.principles.tod.station,
                  stale: !!sub.fabricStale,
                  progress: sub.fabricStale ? sub.progress : undefined,
                  selectedZone: selection.zone,
                  selectedStreet: selection.street,
                  violatedLots: false,
                } : null;
                const geo = placeMap?.georef ?? doc.georef;
                const chosen = chooseBasemap(basemap);
                const mapOn = (basemap.on || !!placeMap) && isGeoreferenced(geo) && !!chosen.choice;
                if (mapOn) drawBasemap(g, visibleTiles(geo, view, viewport.w, viewport.h, chosen.choice!), view, basemap.opacity);
                const around = placeMap || sheetDrawing || !showSurroundings ? null : doc.surroundings;
                if (around) { if (!mapOn) { g.fillStyle = KC.bg; g.fillRect(0, 0, viewport.w, viewport.h); } drawSurroundings(g, around, view, mapOn); }
                drawScene({
                  g, w: viewport.w, h: viewport.h, view, gridOn, ring: drawing || sheetDrawing ? [] : ring, layout: drawing ? null : layout, violatedIds: violated, underMap: mapOn || !!around, showEdgeLabels: !drawing && !sheetDrawing, edgeLabelFilter: showEdgeDims || step === 1 ? undefined : (i) => i === hoverEdge || i === selection.edge, avoid: subMode ? streets.map((x) => x.points) : undefined,
                  overlay: scene || activeView.draw || sheetDrawing || terrainOverlay ? (c) => {
                    if (scene && !activeView.replaces) drawSubdivision(c, scene, view);
                    if (terrainOverlay && !activeView.replaces) drawTerrain(c, terrain.result!, view, terrainView);
                    activeView.draw?.({ g: c, view, width: viewport.w, height: viewport.h });
                    if (sheetDrawing) {
                      if (activeView.replaces) { c.fillStyle = KC.bg; c.fillRect(0, 0, viewport.w, viewport.h); }
                      drawDrawing(c, sheetDrawing, view, { paper: fullSheet });
                      // The selection shows on a formal view too: an outline only, so the plan stays as drafted.
                      const pick = selectedLot?.polygon.outer ?? (selection.remnant !== undefined ? sub.fabric?.remnants[selection.remnant]?.polygon.outer : undefined) ?? (selection.massing !== undefined ? sub.fabric?.massings[selection.massing]?.polygon.outer : undefined);
                      if (pick) {
                        c.save(); c.strokeStyle = RED; c.lineWidth = 2.5; c.beginPath();
                        pick.forEach((q, i) => { const a = worldToScreen(q, view); if (i) c.lineTo(a.x, a.y); else c.moveTo(a.x, a.y); });
                        c.closePath(); c.stroke(); c.restore();
                      }
                    }
                  } : undefined,
                  selectedStall: selection.stall,
                });
                if (hazards && !drawing && !gis && !sheetDrawing) drawHazards(g, hazards, view);
                if (sides.length && !drawing && !around) drawHousesBeside(g, sides, (m, n) => !pointInPolygon({ x: m.x + n.x, y: m.y + n.y }, { outer: ring, holes: [] }), view, colours().ink, colours().bg);
                if (walkLines.length && !gis && !drawing && !sheetDrawing) drawWalkArea(g, walkLines, view, '#2f8f5b');
                if (showReference && !gis) drawReference(g, doc.reference, view);
                if (closed.length && !gis && !drawing && !sheetDrawing) drawClosures(g, closed, view, { ink: INK, accent: RED, bg: BG });
                if (!gis && !drawing && !sheetDrawing && (doc.accessPoints.length || accessSuggestions.length)) drawAccessPoints(g, doc.accessPoints, accessSuggestions, view, { ink: INK, accent: RED, bg: BG });
                if (subMode && !gis && !drawing && !sheetDrawing && (doc.grading.lid.length || lidPlaces.length)) drawLid(g, doc.grading.lid, lidPlaces, view, { ink: INK, bg: BG, water: '#2f7fa8' });
                if (subMode && selectedLot?.lines.length) drawLotLineRoles(g, selectedLot.lines, view, { ink: INK, bg: BG });
                if (doc.survey && !gis && (surveyShow || surveyFocus)) {
                  const sv = doc.survey;
                  drawConstraints(g, sv.constraints, (c) => effectiveChoice(sv, c).status, view, { all: surveyShow, focus: surveyFocus });
                }
                if (gis?.preview) {
                  drawReference(g, gis.preview.reference, view, 0.7);
                  drawCandidates(g, gis.preview.candidates, gis.hover, view);
                }
              }}
            />
          </Layer>
          <Layer visible={!sheetDrawing} listening={!measure && !blockDraft && !placingBlock && !lotTool}>
            {!drawing && ring.length >= 3 && ring.map((a, i) => {
              const sa = screenRing[i]!, sb = screenRing[(i + 1) % ring.length]!;
              const sel = selection.edge === i;
              return (
                <Line
                  key={`e${i}`}
                  points={[sa.x, sa.y, sb.x, sb.y]}
                  stroke={sel ? RED : 'transparent'}
                  strokeWidth={sel ? 4 : 1}
                  hitStrokeWidth={12}
                  onMouseDown={(e) => { e.cancelBubble = true; }}
                  onClick={(e) => {
                    e.cancelBubble = true;
                    const st = useStore.getState();
                    // Placing an access point: a click on the boundary itself places it there.
                    if (st.placingAccess) st.placeAccess(screenToWorld(pointer(e), view));
                    else st.select({ edge: i });
                  }}
                  onDblClick={(e) => {
                    e.cancelBubble = true;
                    const w = screenToWorld(pointer(e), view);
                    const c = closestOnSegment(w, a, ring[(i + 1) % ring.length]!);
                    useStore.getState().insertAt(i, c.pt);
                  }}
                  onMouseEnter={(e) => { e.target.getStage()!.container().style.cursor = 'pointer'; }}
                  onMouseLeave={(e) => { e.target.getStage()!.container().style.cursor = 'default'; }}
                />
              );
            })}
            {!drawing && ring.map((p, i) => {
              const s = screenRing[i]!;
              const sel = selection.node === i;
              return (
                <Circle
                  key={`n${i}`}
                  x={s.x}
                  y={s.y}
                  radius={sel ? 7 : 5}
                  fill={sel ? RED : BG}
                  stroke={INK}
                  strokeWidth={1.5}
                  draggable
                  onMouseDown={(e) => { e.cancelBubble = true; useStore.getState().select({ node: i }); }}
                  onClick={(e) => { e.cancelBubble = true; useStore.getState().select({ node: i }); }}
                  onDragMove={(e) => {
                    const pos = e.target.position();
                    const w = screenToWorld(pos, view);
                    const base = useStore.getState().live ?? doc.boundary;
                    const others = base.filter((_, k) => k !== i);
                    const prev = base[(i - 1 + base.length) % base.length];
                    const r = snapPoint(w, snapCtx(others, prev, e.evt.shiftKey));
                    const sp = worldToScreen(r.pt, view);
                    e.target.position(sp);
                    useStore.getState().setLive(base.map((q, k) => (k === i ? r.pt : q)));
                  }}
                  onDragEnd={() => {
                    const l = useStore.getState().live;
                    if (l) useStore.getState().commitBoundary('Move node', l);
                  }}
                  onMouseEnter={(e) => { e.target.getStage()!.container().style.cursor = 'move'; }}
                  onMouseLeave={(e) => { e.target.getStage()!.container().style.cursor = 'default'; }}
                />
              );
            })}
            {subMode && !drawing && !streetDraft && !placingStation && !placingBlock && streets.map((st) => {
              const sel = selection.street === st.id;
              const flat = (smooth.get(st.id) ?? st.points).flatMap((p) => { const q = worldToScreen(p, view); return [q.x, q.y]; });
              return (
                <Line
                  key={`st${st.id}`}
                  data-testid="street"
                  points={flat}
                  stroke={sel ? RED : 'transparent'}
                  strokeWidth={sel ? 3 : 1}
                  hitStrokeWidth={14}
                  onMouseDown={(e) => { e.cancelBubble = true; }}
                  onClick={(e) => { e.cancelBubble = true; useStore.getState().select({ street: st.id }); }}
                  onMouseEnter={(e) => { e.target.getStage()!.container().style.cursor = 'pointer'; }}
                  onMouseLeave={(e) => { e.target.getStage()!.container().style.cursor = 'default'; }}
                />
              );
            })}
            {subMode && !drawing && !streetDraft && streets.filter((st) => st.id === selection.street).flatMap((st) => st.points.map((p, i) => {
              // A curved street has a node every couple of metres; show every sixth so the handles stay usable.
              if (st.points.length > 40 && i % 6 !== 0 && i !== st.points.length - 1 && selection.streetNode !== i) return null;
              const q = worldToScreen(p, view);
              const sel = selection.streetNode === i;
              return (
                <Circle
                  key={`sn${st.id}-${i}`}
                  x={q.x}
                  y={q.y}
                  radius={sel ? 7 : 5.5}
                  fill={sel ? RED : BG}
                  stroke={INK}
                  strokeWidth={1.5}
                  draggable
                  onMouseDown={(e) => { e.cancelBubble = true; useStore.getState().select({ street: st.id, streetNode: i }); }}
                  onDragMove={(e) => {
                    const w = screenToWorld(e.target.position(), view);
                    const base = useStore.getState().doc.streets;
                    const own = base.find((x) => x.id === st.id)!;
                    const prev = own.points[i - 1] ?? own.points[i + 1];
                    const r = snapStreet(w, st.id, prev, e.evt.shiftKey);
                    e.target.position(worldToScreen(r, view));
                    useStore.getState().setLiveStreets(moveStreetNode(base, st.id, i, r));
                  }}
                  onDragEnd={() => {
                    const l = useStore.getState().liveStreets;
                    if (l) useStore.getState().commitStreets('Move street node', l);
                  }}
                  onMouseEnter={(e) => { e.target.getStage()!.container().style.cursor = 'move'; }}
                  onMouseLeave={(e) => { e.target.getStage()!.container().style.cursor = 'default'; }}
                />
              );
            }))}
            {!drawing && !busyTool && marks.map((c) => {
              // Dragging a star Plot placed makes it the person's own preferred location, and the plan is drawn again for it.
              const p = worldToScreen(c.at, view), use = c.kind === 'park' ? 'park' as const : 'mixed_use' as const;
              if (doc.points.some((s) => pointFamily(s.use) === pointFamily(use) && Math.hypot(s.at.x - c.at.x, s.at.y - c.at.y) < neighbourhoodRule('walk').value / 2)) return null;
              return (
                <Group key={`c${c.at.x},${c.at.y}`} x={p.x} y={p.y} draggable
                  onMouseDown={(e) => { e.cancelBubble = true; }}
                  onDragEnd={(e) => { const at = screenToWorld(e.target.position(), view); e.target.position(p); useStore.getState().addPoint(use, at); }}
                  onMouseEnter={(e) => { e.target.getStage()!.container().style.cursor = 'move'; }}
                  onMouseLeave={(e) => { e.target.getStage()!.container().style.cursor = 'default'; }}
                >
                  <Circle radius={12} fill={INK} stroke={BG} strokeWidth={2} />
                  <Star numPoints={5} innerRadius={3.2} outerRadius={7.5} fill={BG} />
                  <Text text={centreName(c)} x={16} y={-6} fontSize={12} fontStyle="bold" fill={INK} stroke={BG} strokeWidth={4} fillAfterStrokeEnabled />
                </Group>
              );
            })}
            {!drawing && decisions.map((r) => {
              const p = worldToScreen(r.at, view), flat = (r.ring ?? r.line)?.flatMap((q) => { const c = worldToScreen(q, view); return [c.x, c.y]; });
              const dash = r.state === 'preferred' ? [12, 6] : r.state === 'unknown' ? [2, 6] : [];
              return (
                <Group key={`${r.kind}-${r.id}`} listening={false}>
                  {flat && <Line points={flat} closed={!!r.ring} stroke={BG} strokeWidth={7} />}
                  {flat && <Line points={flat} closed={!!r.ring} stroke={INK} strokeWidth={3} dash={dash} lineCap={r.state === 'unknown' ? 'round' : 'butt'} />}
                  {r.state === 'unknown' && <Circle x={p.x} y={p.y + 24} radius={11} fill={BG} stroke={INK} strokeWidth={2} />}
                  {r.state === 'unknown' && <Text x={p.x - 11} y={p.y + 17} width={22} align="center" text="?" fontSize={15} fontStyle="bold" fill={INK} />}
                </Group>
              );
            })}
            {!drawing && !busyTool && subMode && doc.points.map((s) => {
              const p = worldToScreen(s.at, view);
              return (
                <Group key={s.id} x={p.x} y={p.y} draggable
                  onMouseDown={(e) => { e.cancelBubble = true; }}
                  onDragEnd={(e) => { const at = screenToWorld(e.target.position(), view); e.target.position(p); useStore.getState().updatePoint(s.id, { at }); }}
                  onMouseEnter={(e) => { e.target.getStage()!.container().style.cursor = 'move'; }}
                  onMouseLeave={(e) => { e.target.getStage()!.container().style.cursor = 'default'; }}
                >
                  <Circle radius={12} fill={RED} stroke={BG} strokeWidth={2} />
                  <Star numPoints={5} innerRadius={3.2} outerRadius={7.5} fill={BG} />
                  <Text text={pointLabel(s)} x={16} y={-6} fontSize={12} fontStyle="bold" fill={INK} stroke={BG} strokeWidth={4} fillAfterStrokeEnabled />
                </Group>
              );
            })}
            {!drawing && subMode && (!busyTool || lotTool) && viewId !== 'grading' && <LotHandles view={view} ink={INK} bg={BG} red={RED} />}
            {!drawing && !busyTool && editing && (() => {
              // The handles stand on the outline as it was; the line follows the one being dragged.
              const { id, ring: base } = editing, pts = base.map((q) => worldToScreen(q, view)), cursor = (c: string) => (e: Konva.KonvaEventObject<MouseEvent>) => { e.target.getStage()!.container().style.cursor = c; };
              const drop = () => { const b = useStore.getState().liveBlock; if (b) useStore.getState().reshapeBlock(b.id, b.ring); };
              const drag = (e: Konva.KonvaEventObject<DragEvent>, before: Pt, put: (q: Pt) => Pt[]) => {
                const q = snapStreet(screenToWorld(e.target.position(), view), undefined, before, e.evt.shiftKey);
                e.target.position(worldToScreen(q, view));
                useStore.getState().setLiveBlock({ id, ring: put(q) });
              };
              const live = (liveBlock?.id === id ? liveBlock.ring : base).map((q) => worldToScreen(q, view)), hold = { onMouseDown: (e: Konva.KonvaEventObject<MouseEvent>) => { e.cancelBubble = true; }, onDragEnd: drop, onMouseLeave: cursor('default'), draggable: true, fill: BG, stroke: RED };
              return (
                <>
                  <Line points={live.flatMap((q) => [q.x, q.y])} closed stroke={RED} strokeWidth={2} dash={[6, 4]} listening={false} />
                  {pts.map((q, i) => {
                    const n = pts[(i + 1) % pts.length]!;
                    // Dragging the middle of a side makes a new corner there.
                    return Math.hypot(n.x - q.x, n.y - q.y) < 40 ? null : <Circle key={`bm${id}${i}`} {...hold} x={(q.x + n.x) / 2} y={(q.y + n.y) / 2} radius={3.5} strokeWidth={1} hitStrokeWidth={10} onDragMove={(e) => drag(e, base[i]!, (w) => [...base.slice(0, i + 1), w, ...base.slice(i + 1)])} onMouseEnter={cursor('copy')} />;
                  })}
                  {pts.map((q, i) => (
                    <Circle key={`bn${id}${i}`} {...hold} x={q.x} y={q.y} radius={5.5} strokeWidth={2} onDragMove={(e) => drag(e, base[(i - 1 + base.length) % base.length]!, (w) => base.map((b, k) => (k === i ? w : b)))}
                      onDblClick={(e) => { e.cancelBubble = true; if (base.length > 3) useStore.getState().reshapeBlock(id, base.filter((_, k) => k !== i)); }} onMouseEnter={cursor('move')} />
                  ))}
                </>
              );
            })()}
            {step === 3 && doc.phases.map((ph) => {
              const pts = ph.ring.map((q) => worldToScreen(q, view)), top = pts.reduce((m, q) => (q.y < m.y || (q.y === m.y && q.x < m.x) ? q : m));
              return (
                <Group key={ph.id} listening={false}>
                  <Line points={pts.flatMap((q) => [q.x, q.y])} closed stroke={INK} strokeWidth={2} dash={[14, 7]} />
                  <Text x={top.x + 6} y={top.y + 6} text={ph.name} fontSize={14} fontStyle="bold" fontFamily='"Space Grotesk", sans-serif' fill={INK} />
                </Group>
              );
            })}
            {redesign?.map((r, i) => {
              const pts = r.ring.map((q) => worldToScreen(q, view)), c = r.label ? worldToScreen(labelPoint(polygon(r.ring)), view) : null;
              return (
                <Group key={`redesign${i}`} listening={false}>
                  <Line points={pts.flatMap((q) => [q.x, q.y])} closed fill={r.street || r.label === 'New street' ? KC.road : r.label || r.hole ? KC.remnant : r.home !== undefined ? typologyFill(r.home) : BG} stroke={INK} strokeWidth={r.label === 'New street' ? 2.5 : 1.25} />
                  {c && <Text x={c.x - 60} y={c.y - 6} width={120} align="center" text={r.label} fontSize={12} fontStyle="bold" fontFamily='"Space Grotesk", sans-serif' fill={INK} stroke={BG} strokeWidth={3} fillAfterStrokeEnabled />}
                </Group>
              );
            })}
            {places.map((pl) => {
              const pts = pl.ring.map((q) => worldToScreen(q, view)), c = worldToScreen(labelPoint(polygon(pl.ring)), view);
              return (
                <Group key={pl.label} listening={false}>
                  <Line points={pts.flatMap((q) => [q.x, q.y])} closed stroke={BG} strokeWidth={5} />
                  <Line points={pts.flatMap((q) => [q.x, q.y])} closed stroke={INK} strokeWidth={2} dash={[8, 5]} />
                  <Text x={c.x - 80} y={c.y - 7} width={160} align="center" text={pl.label} fontSize={13} fontStyle="bold" fontFamily='"Space Grotesk", sans-serif' fill={INK} stroke={BG} strokeWidth={3} fillAfterStrokeEnabled />
                </Group>
              );
            })}
            {blockDraft && (() => {
              const pts = [...blockDraft.points, ...(hover ? [hover.pt] : [])].map((q) => worldToScreen(q, view));
              return (
                <>
                  <Line points={pts.flatMap((q) => [q.x, q.y])} closed={pts.length > 2} stroke={RED} strokeWidth={2} dash={[6, 4]} listening={false} />
                  {blockDraft.points.map((q, i) => { const c = worldToScreen(q, view); return <Circle key={i} x={c.x} y={c.y} radius={i === 0 && blockDraft.points.length >= 3 ? 7 : 4.5} fill={BG} stroke={RED} strokeWidth={1.5} listening={false} />; })}
                </>
              );
            })()}
            {streetDraft && (() => {
              const last = streetDraft[streetDraft.length - 1];
              let path = streetDraft;
              if (last && hover) {
                if (streetVia) path = [...streetDraft, ...arcThrough(last, streetVia, hover.pt, DEFAULTS.arcSpacing).slice(1)];
                else path = [...streetDraft, hover.pt];
              }
              const pts = streetDraft.map((p) => worldToScreen(p, view));
              const flat = path.flatMap((p) => { const q = worldToScreen(p, view); return [q.x, q.y]; });
              const via = streetVia ? worldToScreen(streetVia, view) : null;
              return (
                <>
                  <Line points={flat} stroke={INK} strokeWidth={2} dash={[6, 4]} listening={false} />
                  {pts.filter((_, i) => i === 0 || i === pts.length - 1 || i % 8 === 0).map((p, i) => <Circle key={i} x={p.x} y={p.y} radius={4.5} fill={BG} stroke={INK} strokeWidth={1.5} listening={false} />)}
                  {via && <Circle x={via.x} y={via.y} radius={5} fill={RED} listening={false} />}
                </>
              );
            })()}
            {drawing && (() => {
              const pts = drawing.map((p) => worldToScreen(p, view));
              const tail = hover ? [worldToScreen(hover.pt, view)] : [];
              const flat = [...pts, ...tail].flatMap((p) => [p.x, p.y]);
              return (
                <>
                  <Line points={flat} stroke={INK} strokeWidth={2} dash={[6, 4]} listening={false} />
                  {pts.map((p, i) => (
                    <Circle
                      key={i}
                      x={p.x}
                      y={p.y}
                      radius={i === 0 && hover?.kind === 'node' && hover.nodeIndex === 0 && drawing.length >= 3 ? 8 : 4.5}
                      fill={i === 0 ? RED : BG}
                      stroke={INK}
                      strokeWidth={1.5}
                      listening={false}
                    />
                  ))}
                </>
              );
            })()}
          </Layer>
          {measure && <Layer listening={false}>
            <Shape listening={false} sceneFunc={(ctx) => drawMeasure((ctx as unknown as { _context: CanvasRenderingContext2D })._context, measure, measure.done ? null : aim, view, { ink: INK, accent: RED, bg: BG })} />
          </Layer>}
        </Stage>
      )}
      {(!sheetDrawing || !fullSheet) && <div className="scalebar" aria-hidden="true">
        <div className="scalebar-line" style={{ width: barLen * view.scale }} />
        <span>{barLen >= 1000 ? `${barLen / 1000} km` : `${barLen} m`}</span>
      </div>}
      {placingStation && <div className="hint">Click the canvas to place the station. Esc cancels.</div>}
      {placingBlock && <div className="hint">Click {'star' in placingBlock ? 'about where' : 'where'} {'lid' in placingBlock ? 'it' : 'star' in placingBlock ? `${pointLabel({ use: placingBlock.star }).toLowerCase()}` : 'the block'} should go. Esc cancels.</div>}
      {placingAccess && <div className="hint">Click on the site boundary to place an access point. Esc cancels.</div>}
      {lotTool && <div className="hint" data-testid="lot-tool-hint">{lotTool.kind === 'cut' ? (lotTool.from ? 'Click the other end of the line.' : 'Click where the line starts.') : lotTool.kind === 'join' ? 'Click the lot or land to combine it with.' : 'Click the lot that takes its land.'} Esc cancels.</div>}
      {blockDraft && <div className="hint">Click each corner. Enter or a double-click finishes. Esc cancels.</div>}
      {streetDraft && <div className="hint">{streetVia ? 'Click the end of the curve.' : streetCurve ? 'Curve on: click a point the curve passes through, then its end.' : 'Click to add street nodes. Hold Alt for a curve.'} Double-click or press Enter to finish. Esc cancels.</div>}
      {drawing && <div className="hint">Click to add nodes. Click the first node or press Enter to close. Esc cancels. Hold Shift for 15{'\u00b0'} steps.</div>}
    </div>
  );
}
