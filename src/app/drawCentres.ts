/** The part of the streets and paths within the walk of a centre, as a soft band under the markers. */
import type { Pt } from '../geometry/index.ts';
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
