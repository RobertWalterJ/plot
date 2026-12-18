import { useEffect, useMemo, useRef, useState } from 'react';
import { Circle, Layer, Line, Shape, Stage } from 'react-konva';
import type Konva from 'konva';
import type { Pt } from '../geometry/index.ts';
import { DEFAULTS } from './defaults.ts';
import { drawScene, screenToWorld, worldToScreen } from './draw.ts';
import { closestOnSegment } from './edges.ts';
import { gridStepFor, snapPoint, type SnapResult } from './snap.ts';
import { useStore } from './store.ts';

const nice = (n: number) => {
  const pow = Math.pow(10, Math.floor(Math.log10(n)));
  for (const m of [1, 2, 5, 10]) if (m * pow >= n) return m * pow;
  return 10 * pow;
};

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
  const colourBy = useStore((s) => s.colourByCompliance);
  const optionIndex = useStore((s) => s.optionIndex);
  const gen = useStore((s) => s.gen);
  const [hover, setHover] = useState<SnapResult | null>(null);
  const pan = useRef<{ x: number; y: number; ox: number; oy: number; moved: boolean; button: number } | null>(null);

  const ring = live ?? doc.boundary;
  const layout = gen.result?.options[optionIndex] ?? null;
  const gridStep = gridStepFor(view.scale, DEFAULTS.gridTargetPx);

  useEffect(() => {
    const el = box.current!;
    const ro = new ResizeObserver(() => store.getState().setViewport(el.clientWidth, el.clientHeight));
    ro.observe(el);
    store.getState().setViewport(el.clientWidth, el.clientHeight);
    return () => ro.disconnect();
  }, [store]);

  const violated = useMemo(() => {
    const ids = new Set<string>();
    if (colourBy && layout) for (const v of layout.violations) ids.add(v.geometryRef);
    return ids;
  }, [colourBy, layout]);

  const snapCtx = (nodes: readonly Pt[], anchor: Pt | undefined, shift: boolean) => ({
    nodes, scale: view.scale, tolerancePx: DEFAULTS.snapTolerancePx, gridOn, gridStep, shift,
    angleStepDeg: DEFAULTS.angleStepDeg, anchor,
  });

  const pointer = (e: Konva.KonvaEventObject<MouseEvent>) => {
    const p = e.target.getStage()!.getPointerPosition()!;
    return { x: p.x, y: p.y };
  };

  const onMouseDown = (e: Konva.KonvaEventObject<MouseEvent>) => {
    const p = pointer(e);
    pan.current = { x: p.x, y: p.y, ox: view.ox, oy: view.oy, moved: false, button: e.evt.button };
    if (e.evt.button === 1) e.evt.preventDefault();
  };

  const onMouseMove = (e: Konva.KonvaEventObject<MouseEvent>) => {
    const p = pointer(e);
    const d = pan.current;
    if (d) {
      const dx = p.x - d.x, dy = p.y - d.y;
      if (d.moved || Math.hypot(dx, dy) > 4 || d.button === 1) {
        d.moved = true;
        store.getState().setView({ ...view, ox: d.ox + dx, oy: d.oy + dy });
        return;
      }
    }
    if (drawing) {
      const w = screenToWorld(p, view);
      setHover(snapPoint(w, snapCtx(drawing, drawing[drawing.length - 1], e.evt.shiftKey)));
    }
  };

  const onMouseUp = (e: Konva.KonvaEventObject<MouseEvent>) => {
    const d = pan.current;
    pan.current = null;
    if (!d || d.moved || d.button !== 0) return;
    const st = store.getState();
    const w = screenToWorld(pointer(e), view);
    if (st.drawing) {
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
    } else {
      st.select({});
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
  const barLen = nice(120 / view.scale);

  return (
    <div className="canvas" ref={box} data-testid="canvas" onContextMenu={(e) => e.preventDefault()}>
      {viewport.w > 0 && (
        <Stage
          width={viewport.w}
          height={viewport.h}
          onMouseDown={onMouseDown}
          onMouseMove={onMouseMove}
          onMouseUp={onMouseUp}
          onMouseLeave={() => { pan.current = null; setHover(null); }}
          onWheel={onWheel}
          style={{ cursor: drawing || doc.boundary.length === 0 ? 'crosshair' : 'default' }}
        >
          <Layer listening={false}>
            <Shape
              listening={false}
              sceneFunc={(ctx) => {
                const g = (ctx as unknown as { _context: CanvasRenderingContext2D })._context;
                drawScene({ g, w: viewport.w, h: viewport.h, view, gridOn, ring: drawing ? [] : ring, layout: drawing ? null : layout, violatedIds: violated, showEdgeLabels: !drawing });
              }}
            />
          </Layer>
          <Layer>
            {!drawing && ring.length >= 3 && ring.map((a, i) => {
              const sa = screenRing[i]!, sb = screenRing[(i + 1) % ring.length]!;
              const sel = selection.edge === i;
              return (
                <Line
                  key={`e${i}`}
                  points={[sa.x, sa.y, sb.x, sb.y]}
                  stroke={sel ? '#f08c00' : 'transparent'}
                  strokeWidth={sel ? 4 : 1}
                  hitStrokeWidth={12}
                  onMouseDown={(e) => { e.cancelBubble = true; }}
                  onClick={(e) => { e.cancelBubble = true; useStore.getState().select({ edge: i }); }}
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
                  fill={sel ? '#f08c00' : '#ffffff'}
                  stroke="#111111"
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
            {drawing && (() => {
              const pts = drawing.map((p) => worldToScreen(p, view));
              const tail = hover ? [worldToScreen(hover.pt, view)] : [];
              const flat = [...pts, ...tail].flatMap((p) => [p.x, p.y]);
              return (
                <>
                  <Line points={flat} stroke="#111111" strokeWidth={2} dash={[6, 4]} listening={false} />
                  {pts.map((p, i) => (
                    <Circle
                      key={i}
                      x={p.x}
                      y={p.y}
                      radius={i === 0 && hover?.kind === 'node' && hover.nodeIndex === 0 && drawing.length >= 3 ? 8 : 4.5}
                      fill={i === 0 ? '#2f7be5' : '#ffffff'}
                      stroke="#111111"
                      strokeWidth={1.5}
                      listening={false}
                    />
                  ))}
                </>
              );
            })()}
          </Layer>
        </Stage>
      )}
      <div className="scalebar" aria-hidden="true">
        <div className="scalebar-line" style={{ width: barLen * view.scale }} />
        <span>{barLen >= 1000 ? `${barLen / 1000} km` : `${barLen} m`}</span>
      </div>
      {drawing && <div className="hint">Click to add nodes. Click the first node or press Enter to close. Esc cancels. Hold Shift for 15{'\u00b0'} steps.</div>}
      {!drawing && doc.boundary.length === 0 && <div className="hint">Click on the canvas to start the site boundary, or load the sample site.</div>}
    </div>
  );
}
