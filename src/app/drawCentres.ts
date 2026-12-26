/** The part of the streets and paths within the walk of a centre, as a soft band under the markers. */
import type { Polygon, Pt } from '../geometry/index.ts';
import { monoFont, worldToScreen } from './draw.ts';
import type { View } from './store.ts';

/** Sides marked as having existing houses beside them: a dashed line outside the site and its name, where no real buildings are loaded to show it. */
export function drawHousesBeside(g: CanvasRenderingContext2D, sides: readonly (readonly [Pt, Pt])[], outside: (m: Pt, n: Pt) => boolean, v: View, ink: string, halo: string) {
  const OFF = 9, TEXT = 'Existing houses';
  g.save();
  g.font = monoFont(11); g.textAlign = 'center'; g.textBaseline = 'middle';
  for (const [a, b] of sides) {
    const l = Math.hypot(b.x - a.x, b.y - a.y), left = { x: -(b.y - a.y) / l, y: (b.x - a.x) / l }, m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, k = outside(m, left) ? 1 : -1;
    const dx = left.x * k * OFF, dy = -left.y * k * OFF, p = worldToScreen(a, v), q = worldToScreen(b, v), at = worldToScreen(m, v);
    g.strokeStyle = ink; g.lineWidth = 1.5; g.setLineDash([6, 4]);
    g.beginPath(); g.moveTo(p.x + dx, p.y + dy); g.lineTo(q.x + dx, q.y + dy); g.stroke(); g.setLineDash([]);
    if (l * v.scale < 90) continue;
    // Clear of the line whichever way the side runs.
    const s = OFF + 8 + (g.measureText(TEXT).width / 2) * Math.abs(left.x) + 7 * Math.abs(left.y), x = at.x + left.x * k * s, y = at.y - left.y * k * s;
    g.lineWidth = 4; g.strokeStyle = halo; g.fillStyle = ink; g.strokeText(TEXT, x, y); g.fillText(TEXT, x, y);
  }
  g.restore();
}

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
