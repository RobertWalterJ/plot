import type { Polygon } from '../geometry/index.ts';
import { ringPath, worldToScreen } from './draw.ts';
import type { RefLayer } from './docmodel.ts';
import type { PreviewCandidate } from './georefTools.ts';
import type { View } from './store.ts';
import { colours } from './theme.ts';

/** Imported survey layers as quiet hairlines under the plan: buildings, lines and points, no fills. */
export function drawReference(g: CanvasRenderingContext2D, layers: readonly RefLayer[], v: View, alpha = 0.5): void {
  if (!layers.length) return;
  const C = colours();
  g.save();
  g.globalAlpha = alpha;
  g.strokeStyle = C.faint;
  g.fillStyle = C.faint;
  g.lineWidth = 1;
  g.lineJoin = 'round';
  for (const l of layers) {
    const dash = l.role === 'building' ? [] : l.role === 'easement' ? [2, 3] : [6, 4];
    g.setLineDash(dash);
    for (const p of l.polygons) { g.beginPath(); ringPath(g, p.outer, v); for (const h of p.holes) ringPath(g, h, v); g.stroke(); }
    for (const line of l.lines) {
      if (line.length < 2) continue;
      g.beginPath();
      line.forEach((p, i) => { const q = worldToScreen(p, v); if (i === 0) g.moveTo(q.x, q.y); else g.lineTo(q.x, q.y); });
      g.stroke();
    }
    g.setLineDash([]);
    for (const p of l.points) { const q = worldToScreen(p, v); g.beginPath(); g.arc(q.x, q.y, 2, 0, Math.PI * 2); g.fill(); }
  }
  g.restore();
}

/** Boundary candidates from an import: dashed ink outlines; the one under the pointer in the list gets the selection outline. */
export function drawCandidates(g: CanvasRenderingContext2D, candidates: readonly PreviewCandidate[], hover: string | null, v: View): void {
  const C = colours();
  g.save();
  g.lineJoin = 'round';
  for (const c of candidates) {
    const on = c.id === hover;
    g.beginPath();
    ringPath(g, c.polygon.outer, v);
    if (on) { g.globalAlpha = 0.18; g.fillStyle = C.ink; g.fill(); g.globalAlpha = 1; }
    g.setLineDash(on ? [] : [6, 4]);
    g.lineWidth = on ? 3 : 1.4;
    g.strokeStyle = on ? C.red : C.ink;
    g.stroke();
  }
  g.restore();
}

export const polygonOf = (c: { polygon: Polygon }) => c.polygon;
