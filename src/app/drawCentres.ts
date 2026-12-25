/** The part of the streets and paths within the walk of a centre, as a soft band under the markers. */
import type { Polygon, Pt } from '../geometry/index.ts';
import { worldToScreen } from './draw.ts';
import type { View } from './store.ts';

export function drawWalkArea(g: CanvasRenderingContext2D, lines: readonly (readonly [Pt, Pt])[], v: View, colour: string) {
  g.save();
  g.strokeStyle = colour;
  g.globalAlpha = 0.55;
  g.lineWidth = Math.max(4, 7 * v.scale);
  g.lineCap = 'round';
  // One path, so overlapping parts are no darker.
  g.beginPath();
  for (const [a, b] of lines) { const p = worldToScreen(a, v), q = worldToScreen(b, v); g.moveTo(p.x, p.y); g.lineTo(q.x, q.y); }
  g.stroke();
  g.restore();
}

export const ROUTE = '#1f7a4a';
/** The green route: one continuous line, solid through parks and along paths, dashed where it follows a street with no path of its own.
 * Close in, where the paths beside streets are drawn, `row` is the street land: those paths carry the route there, and the line stops at the street. */
export function drawGreenRoute(g: CanvasRenderingContext2D, parts: readonly { points: readonly Pt[]; kind: string; street?: string }[], v: View, halo: string, row?: readonly Polygon[]) {
  if (row) {
    drawGreenRoute(g, parts.filter((p) => p.kind !== 'path'), v, halo);
    g.save();
    g.beginPath();
    g.rect(-1e5, -1e5, 2e5, 2e5);
    for (const p of row) for (const r of [p.outer, ...p.holes]) { r.forEach((q, i) => { const s = worldToScreen(q, v); if (i) g.lineTo(s.x, s.y); else g.moveTo(s.x, s.y); }); g.closePath(); }
    g.clip('evenodd');
    drawGreenRoute(g, parts.filter((p) => p.kind === 'path' && p.street === undefined), v, halo);
    g.restore();
    return;
  }
  if (!parts.length) return;
  g.save();
  g.lineCap = 'round'; g.lineJoin = 'round';
  const wide = Math.max(2.5, Math.min(6, 3 * v.scale)), trace = (on: (k: string) => boolean) => {
    g.beginPath();
    for (const p of parts) if (on(p.kind)) p.points.forEach((q, i) => { const s = worldToScreen(q, v); if (i) g.lineTo(s.x, s.y); else g.moveTo(s.x, s.y); });
    g.stroke();
  };
  g.strokeStyle = halo; g.lineWidth = wide + 3; g.globalAlpha = 0.85; trace(() => true);
  g.strokeStyle = ROUTE; g.lineWidth = wide; g.globalAlpha = 1; trace((k) => k === 'path');
  g.setLineDash([2.6 * wide, 1.9 * wide]); trace((k) => k !== 'path');
  g.restore();
}
