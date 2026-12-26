import type { Drawing, Entity } from '../drafting/drawing.ts';
import { worldToScreen } from './draw.ts';
import type { View } from './store.ts';
import { colours, resolvedTheme } from './theme.ts';

const DASH: Record<string, number[]> = { CONTINUOUS: [], DASHED: [6, 3], CENTER: [12, 3, 3, 3] };

/**
 * Render a drafted plan (the Drawing model from src/drafting) over the
 * canvas, in ink on the surface colour: the formal views are black and white.
 * `paper` draws a full sheet as a white page.
 * Coordinates are the drawing's own metres, so the same pan and zoom apply.
 */
export function drawDrawing(g: CanvasRenderingContext2D, d: Drawing, v: View, opts: { paper?: boolean } = {}): void {
  const C = colours();
  // A paper sheet is black on white whatever the theme; line weights are plotted millimetres.
  const ink = opts.paper ? '#000000' : C.ink;
  const pxPerMm = d.page ? (v.scale * d.scale) / 1000 : 0;
  if (opts.paper) {
    const a = worldToScreen(d.extents.min, v), b = worldToScreen(d.extents.max, v);
    g.save();
    g.shadowColor = 'rgba(0,0,0,0.28)'; g.shadowBlur = 14; g.shadowOffsetY = 3;
    g.fillStyle = '#ffffff';
    g.fillRect(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.abs(b.x - a.x), Math.abs(b.y - a.y));
    g.restore();
  }
  // Coloured areas lie under the lines; on a dark surface they are fainter, so that the lines and words still read.
  const light = opts.paper || resolvedTheme() !== 'dark';
  const paint = (over: number | undefined) => {
    for (const f of d.fills ?? []) {
      if (f.over !== over) continue;
      g.save();
      g.globalAlpha = light || over !== undefined ? 1 : 0.35;
      g.beginPath();
      for (const r of [f.polygon.outer, ...(f.polygon.holes ?? [])]) { r.forEach((p, i) => { const q = worldToScreen(p, v); if (i) g.lineTo(q.x, q.y); else g.moveTo(q.x, q.y); }); g.closePath(); }
      g.fillStyle = over === undefined || light ? f.color : C.bg; g.fill('evenodd');
      g.restore();
    }
  };
  paint(undefined);
  const layers = new Map(d.layers.map((l) => [l.name, l]));
  g.save();
  g.strokeStyle = ink;
  g.fillStyle = ink;
  g.lineJoin = 'round';
  g.lineWidth = 1;
  const style = (e: Entity) => {
    const l = layers.get(e.layer);
    g.setLineDash(DASH[l?.linetype ?? 'CONTINUOUS'] ?? []);
    g.lineWidth = pxPerMm > 0 ? Math.min(4, Math.max(0.6, (l?.weight ?? 0.25) * pxPerMm)) : 1;
  };
  const covers = new Set((d.fills ?? []).map((f) => f.over));
  for (const [i, e] of d.entities.entries()) {
    if (covers.has(i)) paint(i);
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
      g.beginPath(); g.arc(c.x, c.y, e.radius * v.scale, 0, Math.PI * 2); if (e.filled) g.fill(); g.stroke();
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
