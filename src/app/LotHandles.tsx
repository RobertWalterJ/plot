import { useMemo, useRef, useState } from 'react';
import type Konva from 'konva';
import { Circle, Label, Line, Rect, Tag, Text } from 'react-konva';
import { bounds, closestOnSegment, type Pt, type Ring } from '../geometry/index.ts';
import { middleOf, SAME, sharedLine } from '../generators/lots/edit.ts';
import { DEFAULTS } from './defaults.ts';
import { cellsOfPlan, snapped, type LotEdit, type PieceRef } from './lotEdits.ts';
import { useStore, type View } from './store.ts';
import { screenToWorld, worldToScreen } from './draw.ts';

/** The least length of a shared line that gets a handle (m), and the least size on screen of a lot whose corners do (px): drawing settings. */
const LEAST_LINE = 3, LEAST_LOT = 60;
/** The least length on screen of a stretch of line that offers a new corner, and how near the middle handle that place may be (px): drawing settings. */
const LEAST_BEND = 56, CLEAR = 16;
const refOf = (name: string): PieceRef => (name.startsWith('piece-') ? { piece: Number(name.slice(6)) } : { lot: name });

/** Corners and side lines of the selected lot, to drag, and the lots as they would be (SPEC Phase 13). */
export function LotHandles({ view, ink, bg, red }: { view: View; ink: string; bg: string; red: string }) {
  const id = useStore((s) => s.selection.lot), piece = useStore((s) => s.selection.remnant), f = useStore((s) => s.sub.fabric), stale = useStore((s) => s.sub.fabricStale), hand = useStore((s) => s.doc.handLots), live = useStore((s) => s.liveLots);
  const [snap, setSnap] = useState<Pt | null>(null), home = useRef<Pt>({ x: 0, y: 0 });
  const at = useMemo(() => {
    const name = id ?? (piece === undefined ? undefined : `piece-${piece}`), ring = id ? f?.lots.find((l) => l.id === id)?.polygon.outer : piece === undefined ? undefined : f?.remnants[piece]?.polygon.outer;
    if (!f || !name || !ring) return null;
    const b = bounds(ring), cells = cellsOfPlan(f, hand, (r: Ring) => { const q = bounds(r); return q.minX <= b.maxX + 1 && q.maxX >= b.minX - 1 && q.minY <= b.maxY + 1 && q.maxY >= b.minY - 1; }), me = cells.get(name);
    if (!me) return null;
    const others = [...cells].filter(([n]) => n !== name), touches = (r: Ring, p: Pt) => r.some((q, i) => closestOnSegment(p, q, r[(i + 1) % r.length]!).dist <= SAME);
    return {
      size: Math.max(b.maxX - b.minX, b.maxY - b.minY), corners: me.ring.filter((p) => others.some(([, c]) => touches(c.ring, p))),
      lines: others.flatMap(([n, c]) => { const l = sharedLine(me.ring, c.ring), long = l ? l.slice(1).reduce((s, p, i) => s + Math.hypot(p.x - l[i]!.x, p.y - l[i]!.y), 0) : 0; return l && long >= LEAST_LINE ? [{ of: refOf(name), with: refOf(n), mid: middleOf(l) }] : []; }),
      // The corners along a shared line, and where a new one can be put in it.
      bends: others.flatMap(([, c]) => { const l = sharedLine(me.ring, c.ring); return l ? [{ mid: middleOf(l), line: l }] : []; }),
    };
  }, [id, piece, f, hand]);
  const cursor = (c: string) => (e: Konva.KonvaEventObject<MouseEvent>) => { e.target.getStage()!.container().style.cursor = c; };
  const st = useStore.getState, show = at && !stale && at.size * view.scale >= LEAST_LOT;
  // A corner or line dropped near another goes exactly on it. Alt places it freely.
  const put = (e: Konva.KonvaEventObject<DragEvent>, make: (to: Pt) => LotEdit) => {
    const edit = make(screenToWorld(e.target.position(), view));
    return e.evt.altKey || !f ? { edit, on: null } : snapped(f, st().doc.handLots, edit, DEFAULTS.snapTolerancePx / view.scale);
  };
  // The handle goes back where it was; the plan drawn again puts it at its new place, or leaves it there where the edit cannot be made.
  
  const hold = (make: (to: Pt) => LotEdit) => ({
    draggable: true, onDragStart: (e: Konva.KonvaEventObject<DragEvent>) => { home.current = e.target.position(); }, fill: bg, stroke: ink, strokeWidth: 2, hitStrokeWidth: 12, onMouseLeave: cursor('default'),
    onMouseDown: (e: Konva.KonvaEventObject<MouseEvent>) => { e.cancelBubble = true; },
    onDragMove: (e: Konva.KonvaEventObject<DragEvent>) => { const r = put(e, make); setSnap(r.on && r.edit.kind === 'node' ? r.edit.to : null); if (st().tryLotEdit(r.edit)) st().clearLiveLots(); },
    onDragEnd: (e: Konva.KonvaEventObject<DragEvent>) => { const r = put(e, make); setSnap(null); e.target.position(home.current); st().editLot(r.edit); },
  });
  return (
    <>
      {live?.map((l) => {
        const pts = l.ring.map((q) => worldToScreen(q, view)), bad = !!l.lot && l.lot.status !== 'pass', front = l.lot?.lines.filter((x) => x.role === 'front').sort((a, b) => Math.hypot(b.a.x - b.b.x, b.a.y - b.b.y) - Math.hypot(a.a.x - a.b.x, a.a.y - a.b.y))[0];
        const m = front && worldToScreen({ x: (front.a.x + front.b.x) / 2, y: (front.a.y + front.b.y) / 2 }, view);
        return (
          <Line key={l.id} points={pts.flatMap((q) => [q.x, q.y])} closed stroke={bad ? red : ink} strokeWidth={2} fill={bg} listening={false} {...(m ? {} : { dash: [6, 4] })} />
        );
      })}
      {live?.map((l) => {
        const front = l.lot?.lines.filter((x) => x.role === 'front').sort((a, b) => Math.hypot(b.a.x - b.b.x, b.a.y - b.b.y) - Math.hypot(a.a.x - a.b.x, a.a.y - a.b.y))[0];
        if (!l.lot || !front) return null;
        const m = worldToScreen({ x: (front.a.x + front.b.x) / 2, y: (front.a.y + front.b.y) / 2 }, view);
        return <Label key={`t${l.id}`} x={m.x} y={m.y} offsetX={24} offsetY={8} listening={false}><Tag fill={bg} stroke={l.lot.status === 'pass' ? ink : red} strokeWidth={1} /><Text text={`${l.lot.frontage.toFixed(2)} m`} fontSize={11} padding={3} fill={l.lot.status === 'pass' ? ink : red} /></Label>;
      })}
      {show && at.lines.map((l, i) => { const c = worldToScreen(l.mid, view); return <Rect key={`l${i}`} name="lot-line-handle" x={c.x} y={c.y} width={10} height={10} offsetX={5} offsetY={5} {...hold((to) => ({ kind: 'line', of: l.of, with: l.with, from: l.mid, to }))} onMouseEnter={cursor('move')} />; })}
      {show && at.bends.flatMap(({ mid, line }, k) => line.slice(1).map((q, i) => {
        const p = line[i]!, a = worldToScreen(p, view), b = worldToScreen(q, view), m = worldToScreen(mid, view), half = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, t = Math.hypot(half.x - m.x, half.y - m.y) < CLEAR ? 0.25 : 0.5;
        if (Math.hypot(b.x - a.x, b.y - a.y) < LEAST_BEND) return null;
        const w = { x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t }, c = worldToScreen(w, view);
        return <Circle key={`b${k}-${i}`} name="lot-bend-handle" x={c.x} y={c.y} radius={3} {...hold((to) => ({ kind: 'node', at: w, to, fresh: true }))} strokeWidth={1} onMouseEnter={cursor('copy')} />;
      }))}
      {show && at.corners.map((p, i) => { const c = worldToScreen(p, view); return <Circle key={`c${i}`} name="lot-corner-handle" x={c.x} y={c.y} radius={5} {...hold((to) => ({ kind: 'node', at: p, to }))} onDblClick={(e: Konva.KonvaEventObject<MouseEvent>) => { e.cancelBubble = true; st().editLot({ kind: 'drop', at: p }); }} onMouseEnter={cursor('move')} />; })}
      {snap && (() => { const c = worldToScreen(snap, view); return <Circle name="lot-snap" x={c.x} y={c.y} radius={9} stroke={ink} strokeWidth={2} listening={false} />; })()}
    </>
  );
}
