import type { Drawing, Entity } from '../drafting/drawing.ts';
import { worldToScreen } from './draw.ts';
import type { View } from './store.ts';
import { colours } from './theme.ts';

const DASH: Record<string, number[]> = { CONTINUOUS: [], DASHED: [6, 3], CENTER: [12, 3, 3, 3] };

/**
 * Render a drafted sheet (the Drawing model from src/drafting) over the
 * canvas, in ink on the surface colour: the formal views are black and white.
 * Coordinates are the drawing's own metres, so the same pan and zoom apply.
 */
export function drawDrawing(g: CanvasRenderingContext2D, d: Drawing, v: View): void {
  const C = colours();
  const layers = new Map(d.layers.map((l) => [l.name, l]));
  g.save();
  g.strokeStyle = C.ink;
  g.fillStyle = C.ink;
  g.lineJoin = 'round';
  g.lineWidth = 1;
  const style = (e: Entity) => g.setLineDash(DASH[layers.get(e.layer)?.linetype ?? 'CONTINUOUS'] ?? []);
  for (const e of d.entities) {
    style(e);
    if (e.kind === 'polyline') {
      if (e.points.length < 2) continue;
      g.beginPath();
      e.points.forEach((p, i) => { const q = worldToScreen(p, v); if (i === 0) g.moveTo(q.x, q.y); else g.lineTo(q.x, q.y); });
      if (e.closed) g.closePath();
      g.stroke();
    } else if (e.kind === 'line') {
      const a = worldToScreen(e.a, v), b = worldToScreen(e.b, v);
      g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); g.stroke();
    } else if (e.kind === 'circle') {
      const c = worldToScreen(e.centre, v);
      g.beginPath(); g.arc(c.x, c.y, e.radius * v.scale, 0, Math.PI * 2); g.stroke();
    } else if (e.kind === 'text') {
      const px = e.height * v.scale / 0.718;
      if (px < 4) continue;
      const p = worldToScreen(e.at, v);
      g.save();
      g.translate(p.x, p.y);
      g.rotate((-(e.rotation ?? 0) * Math.PI) / 180);
      g.font = `${px}px "Space Mono", ui-monospace, monospace`;
      g.textAlign = e.align ?? 'left';
      g.textBaseline = 'alphabetic';
      g.setLineDash([]);
      g.fillText(e.text, 0, 0);
      g.restore();
    }
  }
  g.restore();
}
