import { useMemo } from 'react';
import type Konva from 'konva';
import { Circle, Label, Line, Rect, Tag, Text } from 'react-konva';
import { bounds, closestOnSegment, type Pt, type Ring } from '../geometry/index.ts';
import { middleOf, SAME, sharedLine } from '../generators/lots/edit.ts';
import { cellsOfPlan, type LotEdit, type PieceRef } from './lotEdits.ts';
import { useStore, type View } from './store.ts';
import { screenToWorld, worldToScreen } from './draw.ts';

/** The least length of a shared line that gets a handle (m), and the least size on screen of a lot whose corners do (px): drawing settings. */
const LEAST_LINE = 3, LEAST_LOT = 60;
const refOf = (name: string): PieceRef => (name.startsWith('piece-') ? { piece: Number(name.slice(6)) } : { lot: name });

/** Corners and side lines of the selected lot, to drag, and the lots as they would be (SPEC Phase 13). */
export function LotHandles({ view, ink, bg, red }: { view: View; ink: string; bg: string; red: string }) {
  const id = useStore((s) => s.selection.lot), piece = useStore((s) => s.selection.remnant), f = useStore((s) => s.sub.fabric), stale = useStore((s) => s.sub.fabricStale), hand = useStore((s) => s.doc.handLots), live = useStore((s) => s.liveLots);
  const at = useMemo(() => {
    const name = id ?? (piece === undefined ? undefined : `piece-${piece}`), ring = id ? f?.lots.find((l) => l.id === id)?.polygon.outer : piece === undefined ? undefined : f?.remnants[piece]?.polygon.outer;
    if (!f || !name || !ring) return null;
    const b = bounds(ring), cells = cellsOfPlan(f, hand, (r: Ring) => { const q = bounds(r); return q.minX <= b.maxX + 1 && q.maxX >= b.minX - 1 && q.minY <= b.maxY + 1 && q.maxY >= b.minY - 1; }), me = cells.get(name);
    if (!me) return null;
    const others = [...cells].filter(([n]) => n !== name), touches = (r: Ring, p: Pt) => r.some((q, i) => closestOnSegment(p, q, r[(i + 1) % r.length]!).dist <= SAME);
    return {
      size: Math.max(b.maxX - b.minX, b.maxY - b.minY), corners: me.ring.filter((p) => others.some(([, c]) => touches(c.ring, p))),
      lines: others.flatMap(([n, c]) => { const l = sharedLine(me.ring, c.ring), long = l ? l.slice(1).reduce((s, p, i) => s + Math.hypot(p.x - l[i]!.x, p.y - l[i]!.y), 0) : 0; return l && long >= LEAST_LINE ? [{ of: refOf(name), with: refOf(n), mid: middleOf(l) }] : []; }),
    };
  }, [id, piece, f, hand]);
  const cursor = (c: string) => (e: Konva.KonvaEventObject<MouseEvent>) => { e.target.getStage()!.container().style.cursor = c; };
  const st = useStore.getState, show = at && !stale && at.size * view.scale >= LEAST_LOT;
  const hold = (make: (to: Pt) => LotEdit) => ({
    draggable: true, fill: bg, stroke: ink, strokeWidth: 2, hitStrokeWidth: 12, onMouseLeave: cursor('default'),
    onMouseDown: (e: Konva.KonvaEventObject<MouseEvent>) => { e.cancelBubble = true; },
    onDragMove: (e: Konva.KonvaEventObject<DragEvent>) => { st().tryLotEdit(make(screenToWorld(e.target.position(), view))); },
    onDragEnd: (e: Konva.KonvaEventObject<DragEvent>) => { st().editLot(make(screenToWorld(e.target.position(), view))); },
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
      {show && at.corners.map((p, i) => { const c = worldToScreen(p, view); return <Circle key={`c${i}`} name="lot-corner-handle" x={c.x} y={c.y} radius={5} {...hold((to) => ({ kind: 'node', at: p, to }))} onMouseEnter={cursor('move')} />; })}
    </>
  );
}
